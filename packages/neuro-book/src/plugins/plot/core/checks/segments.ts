/**
 * 检查的单位：章里的一段线（docs/specs/plot/checks.md 输出 11）。一章按活页夹分段，段的身份是“这条线在本章里第几次出现”（`main#2`），
 * 只在本章段的线序变了时才变。候选读段的故事位置（输出 2）：普通章是章末，补叙段是声明的那一拍之前（读不出时退回本章开头），与写手上下文同一个口径（`framesOf`）。
 */

import {paragraphsOf} from "@notnotype/nb-canon/schema";
import type {CanonReadView, EntryView, Mode, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import type {InstructionSnapshot} from "../../shared/instructions";
import {framesOf, type Frame} from "../brief/context";
import {effectiveTellingsByChapter, isPositionFailure} from "../change-index";

export interface CheckSegment {
    /** 段的身份，例如 `main#2`。 */
    readonly id: string;
    readonly line: string;
    readonly view: CanonReadView;
    /** 段的第一段落与最后一段落（从 1 起，含）；这一段没有正文时 `to < from`。 */
    readonly from: number;
    readonly to: number;
    /** 这一段的正文，按段落。 */
    readonly paragraphs: readonly string[];
    /** 候选读有效知情的位置。 */
    readonly position: ReadPosition;
    /** 拼“写之前的集合”用的框架（章首或补叙的那一拍之前；写完以后条目的值按实际模式读）。 */
    readonly frame: Frame;
}

/** 这一章的段。章或线读不到时给码。 */
export function segmentsOf(view: CanonReadView, chapter: string, instruction: InstructionSnapshot | undefined): CheckSegment[] | "chapter-not-found" | "line-not-found" {
    const frames = framesOf(view, chapter, instruction);
    if (typeof frames === "string") return frames;
    const told = view.chapterLines(chapter);
    const paragraphs = paragraphsOf(view.chapterText(chapter) ?? "").map((paragraph) => paragraph.text);
    const timeMode = instruction?.timeMode;
    const flashback = timeMode !== undefined && typeof timeMode !== "string" && "flashback" in timeMode;
    const seen = new Map<string, number>();
    return frames.map((frame, index) => {
        const nth = (seen.get(frame.line) ?? 0) + 1;
        seen.set(frame.line, nth);
        const from = told[index]!.from;
        const to = told[index + 1] === undefined ? paragraphs.length : told[index + 1]!.from - 1;
        return {
            id: `${frame.line}#${String(nth)}`,
            line: frame.line,
            view: frame.view,
            from,
            to,
            paragraphs: paragraphs.slice(from - 1, Math.max(to, from - 1)),
            position: flashback ? frame.position : {kind: "chapter", chapter, edge: "end"},
            frame,
        };
    });
}

/** 补叙的那一拍 id（依赖摘要要算到它所在章）；不是补叙时没有。 */
export function flashbackOf(instruction: InstructionSnapshot | undefined): string | undefined {
    const timeMode = instruction?.timeMode;
    return timeMode !== undefined && typeof timeMode !== "string" && "flashback" in timeMode ? timeMode.flashback : undefined;
}

function positionKeyText(position: ReadPosition): string {
    if (position.kind === "chapter") return `chapter|${position.chapter}|${position.edge}`;
    if (position.kind === "before" || position.kind === "after") return `${position.kind}|${position.change}`;
    return "initial";
}

/**
 * 读条目，没出场当没有。检查的路径上读条目都经它：出场晚于这一章的条目不影响题面，所以依赖摘要可以按出场分桶（`dependencies.ts`），
 * 之后才建的条目不会让这一章的记录过期。
 */
export function readAppeared(view: CanonReadView, id: string, position: ReadPosition, mode: Mode = "actual"): EntryView | null {
    let positions = readCache.get(view);
    if (positions === undefined) {
        positions = new Map();
        readCache.set(view, positions);
    }
    const key = `${mode}|${positionKeyText(position)}`;
    let reads = positions.get(key);
    if (reads === undefined) {
        reads = new Map();
        positions.set(key, reads);
        if (positions.size > READ_POSITIONS) positions.delete(positions.keys().next().value!);
    }
    const known = reads.get(id);
    if (known !== undefined) return known;
    const read = view.entry(id, position, mode);
    const found = read === null || isPositionFailure(read) || read.deleted || !read.appeared ? null : read;
    reads.set(id, found);
    return found;
}

/**
 * 同一章里同一个条目同一个位置要读很多遍，而读一次要几十微秒。检查按章往后走，一个位置读完就不再读，所以每张视图只留最近几个位置。
 * 归纳补上时视图不换，语义档的值会变：检查只读名字、别名、简介与精确档的字段，不受影响。
 */
const readCache = new WeakMap<CanonReadView, Map<string, Map<string, EntryView | null>>>();
const READ_POSITIONS = 4;

/**
 * 一条引文落在这一段里吗（输出 6）：含换行的逐行核对，每行都要在同一段里；至少要有一行不短于 `MIN_QUOTE` 个码点，否则把一句话拆成单字就能混过去。短的一行（一声“嗯”）
 * 夹在里面不算错。
 */
export const MIN_QUOTE = 4;
const quoteLines = (quote: string) => quote.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "");
export function quoteIn(paragraphs: readonly string[], quote: string): boolean {
    const lines = quoteLines(quote);
    if (!lines.some((line) => [...line].length >= MIN_QUOTE)) return false;
    return lines.every((line) => paragraphs.some((paragraph) => paragraph.includes(line)));
}

/** 引文从哪一段开始（输出 3 的“第一处引文所在的段”）：看第一行，后面的行可以落在别的段。 */
export function segmentOfQuote<S extends {readonly paragraphs: readonly string[]}>(segments: readonly S[], quote: string): S | undefined {
    const first = quoteLines(quote)[0];
    return first === undefined ? undefined : segments.find((segment) => segment.paragraphs.some((paragraph) => paragraph.includes(first)));
}

/**
 * 这一段涉及的已记账的拍（checks.md 输出 2）：正文讲述的发生点落在这一段的（含补叙讲述），
 * 加在本章只有读取位置讲述（`edge !== undefined`）、没有正文讲述发生点的已记账的拍。
 */
export function writtenIn(segment: CheckSegment, chapter: string): StoryChange[] {
    const view = segment.view;
    const told = new Map<string, number[]>();
    for (const item of effectiveTellingsByChapter(view).get(chapter) ?? []) {
        if (item.owner.kind !== "change" || item.located.kind !== "found") continue;
        told.set(item.owner.id, [...(told.get(item.owner.id) ?? []), item.located.occurrence.paragraph]);
    }
    const visible = new Map(view.changes({booked: true, status: "active", discarded: false}).map((change) => [change.id, change] as const));
    const counts = (change: StoryChange | undefined): change is StoryChange =>
        change !== undefined && change.booked === true && change.certainty !== "idea" && change.status === "active" && change.nature !== "fork" && (change.patches.length === 0 || view.outcome(change.id)?.applied === true);
    const inHere = (paragraphs: readonly number[]) => paragraphs.some((paragraph) => paragraph >= segment.from && paragraph <= segment.to);
    const found = new Map<string, StoryChange>();
    for (const change of visible.values()) {
        if (!counts(change)) continue;
        const paragraphs = told.get(change.id);
        if (paragraphs !== undefined) {
            if (inHere(paragraphs)) found.set(change.id, change);
            continue;
        }
        if (change.told.some((telling) => telling.edge !== undefined && telling.chapter === chapter)) found.set(change.id, change);
    }
    return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
