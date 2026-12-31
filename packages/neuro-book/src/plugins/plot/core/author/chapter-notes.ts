/**
 * 一章正文的行下提醒（docs/specs/plot/author-ui.md 的“正文里的提醒”）：哪一句话碰到了在场的人还不知道、信错或忘了的事，哪一句是伏笔的节点。
 *
 * 只认作者或记账标过的原句：讲述上的揭示与伏笔节点，以及让某件事的知情起了变化的那一拍在这一章第一次讲到的句子。没标过的不猜；
 * 原句在当前正文里找不到（失联）的不给。原句是源文里的字，界面画在看得见的正文上，所以在这里换成看得见的字再交出去。
 */

import type {CanonReadView, Mark, Mode, ReadPosition, StoryChange, TellingItem} from "@notnotype/nb-canon/schema";

import {extractProseDocument} from "nbook/shared/prose-spans";
import type {ProseDocument} from "nbook/shared/prose-spans";

import {ENTRY_TYPES, MARK_IDS} from "../../shared/declarations";
import {ANCHOR_CONTEXT, placesOf} from "../../shared/note-anchor";
import type {NoteAnchor} from "../../shared/note-anchor";
import {positionKeyOf} from "../change-index";
import {foreshadowIndex} from "../foreshadowing";
import type {ForeshadowIndex, Role} from "../foreshadowing";
import {knowingChangesOf, knowingIndex, readerTellings, toldSegments} from "../knowledge";
import {perViewCache} from "../view-cache";
import {authorPeople, bodyOf, isSecret, secrecyOf} from "./knowing";

/** 几个人对同一件事一样不知道、一样忘了时并成一条；信错了的各信各的，一人一条。 */
export interface KnowingNote {
    readonly anchor: NoteAnchor;
    readonly point: string;
    readonly degree: "unaware" | "forgot" | "misbelieves";
    readonly people: readonly string[];
    /** 信错了的：他以为的是什么。 */
    readonly belief: string | null;
}

export interface ForeshadowNote {
    readonly anchor: NoteAnchor;
    readonly foreshadow: string;
    readonly role: Role;
    readonly dropped: boolean;
    /** 接下来最要紧的一处：有回收说回收，没有才说别的；`chapter` 是第几章（从 1 起），`written` 是已经写进正文。 */
    readonly next: {readonly role: Role; readonly chapter: number; readonly written: boolean} | null;
    /** 第一次埋下在第几章；就在这一章时为 null。 */
    readonly planted: number | null;
    /** 最早埋下的那一处：第几章、写成什么句子（看得见的字）；还没有埋下时为 null。 */
    readonly origin: {readonly chapter: number; readonly quote: string | null} | null;
    /** 打算或已经在哪一章回收；没安排时为 null。 */
    readonly payoff: {readonly chapter: number; readonly written: boolean} | null;
    /** 条目自己的一句简介。 */
    readonly summary: string | null;
    /** 写给写手的指示。 */
    readonly note: string | null;
}

export interface ChapterNotes {
    readonly knowing: readonly KnowingNote[];
    readonly foreshadows: readonly ForeshadowNote[];
}

const cache = perViewCache<ChapterNotes>();

export function chapterNotes(view: CanonReadView, chapter: string): ChapterNotes {
    return cache(view, chapter, () => {
        const text = view.chapterText(chapter);
        if (text === undefined) return {knowing: [], foreshadows: []};
        const told = readerTellings(view).filter((item) => item.located.kind === "found" && item.located.occurrence.chapter === chapter);
        const anchors = new Anchors(text);
        return {knowing: knowingNotes(view, chapter, told, anchors), foreshadows: foreshadowNotes(view, chapter, told, anchors)};
    });
}

/** 这一段按活页夹讲的是哪条线；那条线读不到时用手上的视图。 */
function viewAt(view: CanonReadView, chapter: string, item: TellingItem): CanonReadView {
    if (item.located.kind !== "found") return view;
    const {paragraph} = item.located.occurrence;
    const line = toldSegments(view, chapter).findLast((segment) => segment.from <= paragraph)?.line ?? view.line;
    if (line === view.line) return view;
    const on = view.onLine(line);
    return "code" in on ? view : on;
}

// ── 知情 ──

const changeOf = (view: CanonReadView, item: TellingItem): StoryChange | null =>
    (item.owner.kind === "change" ? (view.object({kind: "change", id: item.owner.id}) as StoryChange | undefined) ?? null : null);

const pointsOf = (marks: readonly Mark[] | undefined, kind: string): string[] =>
    (marks ?? []).flatMap((mark) => (mark.kind === kind && mark.version === 1 && typeof mark.point === "string" ? [mark.point] : []));

/** 这一拍动了谁的知情：揭示给在场的人，或直接改了某人的知情行。 */
function pointsLearnt(view: CanonReadView, change: StoryChange): readonly string[] {
    const people = new Set(change.patches.filter((patch) => patch.at.path.startsWith("know.知情")).map((patch) => patch.at.entry));
    return [...pointsOf(change.marks, MARK_IDS.presentLearns), ...[...people].flatMap((person) => knowingChangesOf(view, "actual", person, change.id).map((item) => item.point))];
}

function knowingNotes(view: CanonReadView, chapter: string, told: readonly TellingItem[], anchors: Anchors): readonly KnowingNote[] {
    const present = [...new Set(told.flatMap((item) => (changeOf(view, item)?.cast ?? []).flatMap((member) => (member.role === "present" && member.who !== undefined ? [bodyOf(view, member.who)] : []))))];
    const notes: KnowingNote[] = [];
    // 同一拍动了的知情只写在它第一次讲到的那一句下面，不把它的每一句都标一遍。
    const seen = new Set<string>();
    for (const item of told) {
        const on = viewAt(view, chapter, item);
        const change = changeOf(on, item);
        const revealed = pointsOf(item.telling.marks, MARK_IDS.reveal);
        const learnt = change === null ? [] : pointsLearnt(on, change).filter((point) => !seen.has(`${change.id}|${point}`));
        const points = new Set([...revealed, ...learnt]);
        if (points.size === 0) continue;
        if (change !== null) for (const point of points) seen.add(`${change.id}|${point}`);
        const anchor = anchors.of(item);
        if (anchor === null) continue;
        const at = positionOf(on, change, chapter);
        const people = new Set(authorPeople(on, at));
        for (const point of points) notes.push(...gapsOf(on, at, point, present.filter((person) => people.has(person))).map((gap) => ({anchor, point, ...gap})));
    }
    return notes;
}

/** 这一拍之后；没记账、没有先后的拍按这一章末尾。 */
function positionOf(view: CanonReadView, change: StoryChange | null, chapter: string): ReadPosition {
    const after: ReadPosition | null = change === null ? null : {kind: "after", change: change.id};
    return after !== null && positionKeyOf(view, after) !== null ? after : {kind: "chapter", chapter, edge: "end"};
}

function gapsOf(view: CanonReadView, at: ReadPosition, point: string, people: readonly string[]): readonly Pick<KnowingNote, "degree" | "people" | "belief">[] {
    const stored = view.object({kind: "entry", id: point}) as {readonly type?: string; readonly deleted?: boolean} | undefined;
    if (stored?.type !== ENTRY_TYPES.point || stored.deleted === true) return [];
    const mode: Mode = "actual";
    const index = knowingIndex(view, mode, at);
    // 没有记录的人，只有保密的事才算不知道（knowledge.md 输出 13）。
    const secret = isSecret(secrecyOf(view, point, at, mode));
    const unaware: string[] = [];
    const forgot: string[] = [];
    const wrong: {readonly person: string; readonly belief: string}[] = [];
    for (const person of people) {
        const row = index.effective(person, point);
        const belief = row?.他以为的?.trim() ?? "";
        if (row === null ? secret : row.程度 === "unaware" || (row.程度 === "misbelieves" && belief === "")) unaware.push(person);
        else if (row?.程度 === "forgot") forgot.push(person);
        else if (row?.程度 === "misbelieves") wrong.push({person, belief});
    }
    return [
        ...wrong.map(({person, belief}) => ({degree: "misbelieves" as const, people: [person], belief})),
        ...(unaware.length === 0 ? [] : [{degree: "unaware" as const, people: unaware, belief: null}]),
        ...(forgot.length === 0 ? [] : [{degree: "forgot" as const, people: forgot, belief: null}]),
    ];
}

// ── 伏笔 ──

function foreshadowNotes(view: CanonReadView, chapter: string, told: readonly TellingItem[], anchors: Anchors): readonly ForeshadowNote[] {
    const index = foreshadowIndex(view, {kind: "chapter", chapter, edge: "end"}, "actual");
    const order = new Map(view.chapters.map((id, at) => [id, at + 1]));
    const here = order.get(chapter) ?? 0;
    const items = new Map(told.map((item) => [item.telling.id, item]));
    return index.nodes.flatMap((node): ForeshadowNote[] => {
        const item = items.get(node.telling);
        const foreshadow = index.foreshadows.find((entry) => entry.id === node.foreshadow);
        const anchor = item === undefined || foreshadow === undefined ? null : anchors.of(item);
        if (foreshadow === undefined || anchor === null) return [];
        const planted = index.nodes.find((other) => other.foreshadow === node.foreshadow && other.role === "plant");
        const first = planted === undefined ? here : (order.get(planted.occurrence.chapter) ?? here);
        const dropped = foreshadow.intent === "dropped";
        const origin = planted === undefined ? null : {chapter: first, quote: planted.occurrence.chapter === chapter && planted.telling === node.telling ? anchor.quote : quoteOf(view, planted.telling)};
        return [{anchor, foreshadow: node.foreshadow, role: node.role, dropped, next: dropped ? null : nextOf(index, node.foreshadow, order, here), planted: first < here ? first : null, origin, payoff: dropped ? null : payoffOf(index, node.foreshadow, order), summary: summaryOf(view, node.foreshadow, foreshadow.name), note: node.note ?? null}];
    });
}

/** 这一章之后的节点，写了的与打算写的一起看：先找回收，再找别的，都取最早的一处。 */
function nextOf(index: ForeshadowIndex, foreshadow: string, order: ReadonlyMap<string, number>, here: number): ForeshadowNote["next"] {
    const later = [
        ...index.nodes.map((node) => ({foreshadow: node.foreshadow, role: node.role, chapter: order.get(node.occurrence.chapter) ?? 0, written: true})),
        ...index.planned.map((node) => ({foreshadow: node.foreshadow, role: node.role, chapter: order.get(node.chapter) ?? 0, written: false})),
    ].filter((node) => node.foreshadow === foreshadow && node.chapter > here).sort((a, b) => a.chapter - b.chapter);
    const found = later.find((node) => node.role === "payoff") ?? later[0];
    return found === undefined ? null : {role: found.role, chapter: found.chapter, written: found.written};
}

/** 最早的一处回收，写了的与打算写的一起看。 */
function payoffOf(index: ForeshadowIndex, foreshadow: string, order: ReadonlyMap<string, number>): ForeshadowNote["payoff"] {
    const found = [
        ...index.nodes.map((node) => ({foreshadow: node.foreshadow, role: node.role, chapter: order.get(node.occurrence.chapter) ?? 0, written: true})),
        ...index.planned.map((node) => ({foreshadow: node.foreshadow, role: node.role, chapter: order.get(node.chapter) ?? 0, written: false})),
    ].filter((node) => node.foreshadow === foreshadow && node.role === "payoff" && node.chapter > 0).sort((a, b) => a.chapter - b.chapter)[0];
    return found === undefined ? null : {chapter: found.chapter, written: found.written};
}

/** 讲述的原句，去掉源文里的标签与强调记号。 */
function quoteOf(view: CanonReadView, telling: string): string | null {
    const quote = readerTellings(view).find((item) => item.telling.id === telling)?.telling.quote;
    return quote?.replace(/<[^>]*>|\*+|~~/gu, "").replace(/\s+/gu, " ").trim() || null;
}

/** 简介只是把名字再写一遍的不算。 */
function summaryOf(view: CanonReadView, id: string, name: string): string | null {
    const stored = view.object({kind: "entry", id}) as {readonly init?: {readonly summary?: string}} | undefined;
    const summary = stored?.init?.summary?.trim() ?? "";
    return summary === "" || summary === name ? null : summary;
}

// ── 原句换成看得见的字 ──

/** 一章正文里各句的位置：源文只解析一次。 */
class Anchors {
    readonly #document: ProseDocument;
    /** 各段在源文里从哪里起；段的切法同讲述的定位（canon.model 输出 24）。 */
    readonly #paragraphs: readonly number[];

    constructor(text: string) {
        this.#document = extractProseDocument(text);
        const starts: number[] = [];
        let at = 0;
        for (const line of text.split("\n")) {
            const body = line.trim();
            if (body !== "") starts.push(at + line.indexOf(body));
            at += line.length + 1;
        }
        this.#paragraphs = starts;
    }

    of(item: TellingItem): NoteAnchor | null {
        if (item.located.kind !== "found" || item.telling.quote === undefined) return null;
        const {paragraph, offset} = item.located.occurrence;
        const start = this.#paragraphs[paragraph - 1];
        if (start === undefined) return null;
        const from = start + offset;
        const to = from + item.telling.quote.length;
        const block = this.#document.blocks.find((candidate) => candidate.kind === "paragraph" && candidate.rawStart <= from && to <= candidate.rawEnd);
        if (block === undefined) return null;
        const parts = block.segments.filter((segment) => segment.rawEnd > from && segment.rawStart < to);
        const [first, last] = [parts[0], parts.at(-1)];
        if (first === undefined || last === undefined) return null;
        const begin = first.literal ? first.visibleStart + Math.max(0, from - first.rawStart) : first.visibleStart;
        const end = last.literal ? Math.min(last.visibleEnd, last.visibleStart + to - last.rawStart) : last.visibleEnd;
        const quote = block.visibleText.slice(begin, end);
        if (quote.trim() === "") return null;
        const plain: NoteAnchor = {quote, context: null};
        if (this.#count(plain) === 1) return plain;
        const text = block.visibleText;
        const placed: NoteAnchor = {quote, context: {before: text.slice(Math.max(0, begin - ANCHOR_CONTEXT), begin), after: text.slice(end, end + ANCHOR_CONTEXT)}};
        // 连前后的字都一样：分不清是哪一处，不标。
        return this.#count(placed) === 1 ? placed : null;
    }

    #count(anchor: NoteAnchor): number {
        return this.#document.blocks.reduce((sum, block) => sum + placesOf(block.visibleText, anchor).length, 0);
    }
}
