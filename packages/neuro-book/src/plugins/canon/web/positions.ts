/**
 * 条目页上“在哪”的几种写法（docs/specs/canon/author-ui.md 输出 7、10、11、15）：位置选择的选项、一条变更写成它“一拍的章”、
 * 先后上的点写成“「一句话」之后”、字段最近一次改动写成“第 N 章改过”。章的序号来自章表（`chapters`），不来自章 id。
 */

import type {ChangedAt, Point, ReadPosition, StoryChange} from "@notnotype/nb-canon";

import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import {MAIN_LINE} from "../shared/reads";

export type CanonBoundText = BoundText<typeof zhCN>;

/** 章表里的一章；`index` 从 1 起；`lines` 是这一章各段讲的线（从第几段起），没给时按主线。 */
export interface ChapterRef {
    readonly id: string;
    readonly index: number;
    readonly title: string | null;
    readonly lines?: readonly {readonly from: number; readonly line: string}[];
}


/**
 * 一个读取位置实际读的线（canon.worldlines 输出 12）：写了线就是它；没写时初值读主线，章的开头读第一段讲的线，末尾读最后一段的。
 * 活页夹的一段讲计划线时，实际模式里服务按它最近的实际祖先线读，这里不追（页头只用来写“此刻：线名”，认不出的线写主线）。
 */
export function chapterLine(position: ReadPosition, chapters: readonly ChapterRef[]): string {
    if (position.line !== undefined) return position.line;
    if (position.kind === "initial" || position.kind === "before" || position.kind === "after") return MAIN_LINE;
    const lines = chapters.find((chapter) => chapter.id === position.chapter)?.lines ?? [];
    const segment = position.edge === "start" ? lines[0] : lines.at(-1);
    return segment?.line ?? MAIN_LINE;
}

/**
 * 把一处“在哪”写成给作者看的一句；条目页按章表给，数据分页界面经 context 拿到同一个。参数是一条剧情变更的 id（写成它一拍的章，
 * `beatLabel`）或先后上的点（`pointLabel`）；要读的变更还没读到时写空串，读到以后宿主重算。
 */
export type PlaceLabel = (at: string | Point) => string;

/** 位置选择能选的两种：初值、第 N 章的开头或末尾（某一拍之前、之后在界面上不提供，author-ui.md 输出 7）。 */
export type PickedPosition = Extract<ReadPosition, {readonly kind: "initial" | "chapter"}>;

export interface PositionOption {
    readonly value: string;
    readonly label: string;
}

/** 位置选择里“最初”的值。 */
export const INITIAL_POSITION = "initial";

/** “在看”菜单里剧情进度的一章：序号、标题与开头、末尾两个位置的值（输出 7）。 */
export interface PositionChapter {
    readonly chapter: string;
    readonly index: number;
    readonly title: string | null;
    readonly start: string;
    readonly end: string;
}

/** 章表折成“在看”菜单的章：一章一行，开头与末尾的值同 `positionValue`。 */
export function positionChapters(chapters: readonly ChapterRef[]): PositionChapter[] {
    return chapters.map((chapter) => ({chapter: chapter.id, index: chapter.index, title: chapter.title, start: `${chapter.id}:start`, end: `${chapter.id}:end`}));
}

/** 位置选择的值：“初值”是 `initial`，章的开头、末尾是 `<章 id>:start`、`<章 id>:end`。 */
export function positionValue(position: ReadPosition): string {
    if (position.kind === "initial") return INITIAL_POSITION;
    return position.kind === "chapter" ? `${position.chapter}:${position.edge}` : `${position.kind}:${position.change}`;
}

/** `positionValue` 的反面；认不出的值得 null。 */
export function positionFromValue(value: string): PickedPosition | null {
    if (value === INITIAL_POSITION) return {kind: "initial"};
    const split = value.lastIndexOf(":");
    const edge = value.slice(split + 1);
    if (split <= 0 || (edge !== "start" && edge !== "end")) return null;
    return {kind: "chapter", chapter: value.slice(0, split), edge};
}

/** 缺省的读取位置：最新一章末尾，没有章时是初值（canon.model 输出 21）。 */
export function defaultPosition(chapters: readonly {readonly id: string}[] | undefined): PickedPosition {
    const last = chapters?.at(-1);
    return last === undefined ? {kind: "initial"} : {kind: "chapter", chapter: last.id, edge: "end"};
}

/** 位置还在章表里吗：选着的那一章被删掉以后，条目页回到缺省位置（输出 7）。 */
export function positionExists(position: ReadPosition, chapters: readonly ChapterRef[]): boolean {
    return position.kind !== "chapter" || chapters.some((chapter) => chapter.id === position.chapter);
}

/** 依次是“初值”，然后每一章的开头、末尾。 */
export function positionOptions(chapters: readonly ChapterRef[], text: CanonBoundText): PositionOption[] {
    const options: PositionOption[] = [{value: INITIAL_POSITION, label: text("position.initial")}];
    for (const chapter of chapters) {
        for (const edge of ["start", "end"] as const) {
            const label = chapter.title === null || chapter.title === ""
                ? text(edge === "start" ? "position.start" : "position.end", {index: chapter.index})
                : text(edge === "start" ? "position.startTitled" : "position.endTitled", {index: chapter.index, title: chapter.title});
            options.push({value: `${chapter.id}:${edge}`, label});
        }
    }
    return options;
}

/** 选项的文字；章已经不在章表里时退回“初值”以外的原样 id，不会发生在正常的界面上。 */
export function positionLabel(position: ReadPosition, chapters: readonly ChapterRef[], text: CanonBoundText): string {
    const value = positionValue(position);
    return positionOptions(chapters, text).find((option) => option.value === value)?.label ?? value;
}

/** 一章写在界面上：“第 N 章”；不在章表里时写“未安放”。 */
export function chapterLabel(id: string, chapters: readonly ChapterRef[], text: CanonBoundText): string {
    const chapter = chapters.find((item) => item.id === id);
    return chapter === undefined ? text("place.unscheduled") : text("place.chapter", {index: chapter.index});
}

/** 「一句话」里的一句话最多写这么多字，再长的截断。 */
const SENTENCE_MAX = 16;

/** 一条变更的一句话，截断，加上引号：“「一句话」”。 */
export function sentenceLabel(change: Pick<StoryChange, "text">, text: CanonBoundText): string {
    const chars = [...change.text.replace(/\s+/gu, " ").trim()];
    return text("place.sentence", {text: chars.length > SENTENCE_MAX ? `${chars.slice(0, SENTENCE_MAX).join("")}…` : chars.join("")});
}

/**
 * 一拍的章（author-ui.md 术语“一拍的章”）：这一拍被讲到的各章里章序最前的那一章，章要在章表里（含读取位置的讲述）。没有讲述、或
 * 讲到的章都不在章表里时为 undefined。按讲述主序判断要读 `tellings` 的主序、补叙与预叙，这里不逐条读，只取章序最前的一章：补叙
 * 先讲到它时与主序上的结论可能差一章。
 */
export function beatChapter(change: Pick<StoryChange, "told">, chapters: readonly ChapterRef[]): ChapterRef | undefined {
    let first: ChapterRef | undefined;
    for (const telling of change.told) {
        const chapter = telling.chapter === undefined ? undefined : chapters.find((item) => item.id === telling.chapter);
        if (chapter !== undefined && (first === undefined || chapter.index < first.index)) first = chapter;
    }
    return first;
}

/** 一条变更写在界面上：它一拍的章“第 N 章”；没讲过、讲到的章不在章表里的写“「一句话」”。 */
export function beatLabel(change: Pick<StoryChange, "told" | "text">, chapters: readonly ChapterRef[], text: CanonBoundText): string {
    const chapter = beatChapter(change, chapters);
    return chapter === undefined ? sentenceLabel(change, text) : text("place.chapter", {index: chapter.index});
}

/**
 * 先后上的点写在界面上：初值写“最初”，某一拍之前、之后写“「一句话」之前”“「一句话」之后”，那一拍能写出章时前面加“第 N 章 · ”。
 * 所指的变更还没读到（`undefined`）或已经不存在（`null`）时写空串。
 */
export function pointLabel(point: Point, beat: StoryChange | null | undefined, chapters: readonly ChapterRef[], text: CanonBoundText): string {
    if (point.kind === "initial") return text("position.initial");
    if (beat === undefined || beat === null) return "";
    const sentence = text(point.kind === "before" ? "place.before" : "place.after", {sentence: sentenceLabel(beat, text)});
    const chapter = beatChapter(beat, chapters);
    return chapter === undefined ? sentence : text("place.chapterPoint", {chapter: text("place.chapter", {index: chapter.index}), point: sentence});
}

/** 字段旁的“第 N 章改过”“第 N 章核对过”（输出 10）。没有最近一次改动（只有初值），或位置还没读到时为 null。 */
export function changedMark(changedAt: ChangedAt | undefined, place: PlaceLabel, text: CanonBoundText): string | null {
    if (changedAt === undefined) return null;
    const where = place(changedAt.by === "check" ? changedAt.place : changedAt.id);
    return where === "" ? null : text(changedAt.by === "check" ? "mark.checked" : "mark.changed", {place: where});
}
