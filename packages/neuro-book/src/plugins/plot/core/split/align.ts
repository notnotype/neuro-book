/**
 * 粗纲与它拆出来的节拍怎么对上（docs/specs/plot/split.md 输出 4、5）：原话还在的那几句不再拆，对应的节拍身份不变；剩下的才是要拆的。
 *
 * 对应关系存在节拍自己身上（`nbook.plot.fromDraft` 标注），不另存一张表：撤回那次拆分时它跟着没了，重做时又在；节拍挪到别的章也带着；
 * 作者删掉的节拍留着墓碑，墓碑上还有它，所以不会又拆一遍。
 */

import {canonicalJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mark, StoryChange, StoryChangeDraft} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../../shared/declarations";
import {discardedBeatIds} from "../beats/checks";
import {chapterTellingsView, explicitBeatPlaceOf, writtenBeatIdSet} from "../beats/read";
import {likeness, plainText} from "./clauses";
import type {DraftText} from "./clauses";
import {barePatch} from "./settings";

export interface DraftMark {
    readonly chapter: string;
    readonly quote: string;
    /** 同一句话写了几遍时，各遍拆出来的号码不同；只用来分开，不表示先后。没有就是 0。 */
    readonly copy?: number;
    readonly wrote?: string;
    /** 作者从这一拍里去掉过的设定（`settingKey`）：再拆也不写回来。 */
    readonly without?: readonly string[];
    /** 拆的时候标上的伏笔。 */
    readonly seeds?: readonly string[];
}

export function draftMarkOf(change: Pick<StoryChange, "marks">): DraftMark | null {
    const mark = (change.marks ?? []).find((item) => item.kind === MARK_IDS.fromDraft);
    if (mark === undefined || typeof mark.chapter !== "string" || typeof mark.quote !== "string") return null;
    const words = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
    const [without, seeds] = [words(mark.without), words(mark.seeds)];
    return {chapter: mark.chapter, quote: mark.quote, ...(typeof mark.copy === "number" && mark.copy > 0 ? {copy: mark.copy} : {}), ...(typeof mark.wrote === "string" ? {wrote: mark.wrote} : {}), ...(without.length === 0 ? {} : {without}), ...(seeds.length === 0 ? {} : {seeds})};
}
export const draftMark = ({chapter, quote, copy = 0, wrote, without = [], seeds = []}: DraftMark): Mark => ({
    kind: MARK_IDS.fromDraft, version: 1, chapter, quote,
    ...(copy === 0 ? {} : {copy}),
    ...(wrote === undefined ? {} : {wrote}),
    ...(without.length === 0 ? {} : {without: [...without]}),
    ...(seeds.length === 0 ? {} : {seeds: [...seeds]}),
});

/**
 * 拆的时候会写的几项的摘要。前因与伏笔节点不算：再拆只往里加、从不去掉，作者改没改过都不会丢。补丁只取 `barePatch` 的三项。
 */
export function wroteDigest(change: Pick<StoryChangeDraft, "text" | "cast" | "patches" | "marks">): string {
    const source = canonicalJson({
        text: change.text,
        cast: (change.cast ?? []).map(({who, label, role}) => ({who: who ?? null, label: label ?? null, role})),
        place: explicitBeatPlaceOf(change as StoryChange),
        patches: change.patches.map(barePatch),
    });
    // 只用来认“还是不是那时的样子”，不防伪造；浏览器里要同步算，所以不用 SHA。
    let [high, low] = [0xdeadbeef, 0x41c6ce57];
    for (let index = 0; index < source.length; index += 1) {
        const code = source.charCodeAt(index);
        high = Math.imul(high ^ code, 2654435761);
        low = Math.imul(low ^ code, 1597334677);
    }
    return `${(high >>> 0).toString(36)}${(low >>> 0).toString(36)}`;
}

/** 一条认得出是哪句粗纲的节拍。 */
export interface DraftBeat {
    readonly change: StoryChange;
    readonly mark: DraftMark;
    /**
     * - `fresh`：在这一章里，拆出来以后没人动过；
     * - `own`：在这一章里，作者改过、是作者自己记的，或已写进正文：内容不许改；
     * - `away`：挪到别的章讲了；
     * - `dropped`：作者删掉了，或在决策里落选了：不许再拆出来。
     */
    readonly state: "fresh" | "own" | "away" | "dropped";
    readonly written: boolean;
    /** 在这一章里排第几；不在这一章时为 null。 */
    readonly place: number | null;
}

/** 这一章的粗纲拆出过的、认过的节拍，含删掉的。 */
export function draftBeats(view: CanonReadView, chapter: string): DraftBeat[] {
    const written = writtenBeatIdSet(view);
    const discarded = discardedBeatIds(view);
    const seen = new Set(view.changes({inView: view.line}).map((change) => change.id));
    const placeOf = new Map(chapterTellingsView(view, chapter).map((told, index) => [told.changeId, index] as const).reverse());
    return view.allChanges().flatMap((change) => {
        const mark = draftMarkOf(change);
        if (mark === null || mark.chapter !== chapter) return [];
        const undone = change.status === "undone";
        if (!undone && !seen.has(change.id)) return [];
        const chapters = new Set(change.told.map((telling) => telling.chapter));
        const state = undone || chapters.size === 0 || discarded.has(change.id) ? "dropped"
            : !chapters.has(chapter) ? "away"
            : written.has(change.id) || change.certainty === "idea" || mark.wrote !== wroteDigest(change as StoryChangeDraft) ? "own" : "fresh";
        return [{change, mark, state, written: written.has(change.id), place: placeOf.get(change.id) ?? null}];
    });
}

interface Place {
    readonly from: number;
    readonly to: number;
}

/**
 * 每条节拍的原话此刻在粗纲的哪一处；找不到的不在里面。一句话拆成的几条在同一处。
 *
 * 同一句话写了几遍时各遍占一处，按节拍在章里的先后认：排在“她走了”后面的那条，认“她走了”后面那一遍。删掉了一遍，多出来的那条就是
 * 找不到了，不能两条都算在剩下的那一遍上，不然它既不更新也没人问留不留。
 */
function locate(draft: DraftText, beats: readonly DraftBeat[]): Map<string, Place> {
    const found = new Map<string, Place>();
    const sentences = new Map<string, Map<number, DraftBeat[]>>();
    for (const beat of beats) {
        const copies = sentences.get(plainText(beat.mark.quote)) ?? new Map<number, DraftBeat[]>();
        sentences.set(plainText(beat.mark.quote), copies);
        copies.set(beat.mark.copy ?? 0, [...(copies.get(beat.mark.copy ?? 0) ?? []), beat]);
    }
    const several: {readonly copies: readonly (readonly DraftBeat[])[]; readonly places: readonly Place[]}[] = [];
    /** 只写了一遍的句子不会认错，拿来定别的先后。 */
    const sure: {readonly order: number; readonly from: number}[] = [];
    for (const [quote, copies] of sentences) {
        const places = draft.find(quote);
        if (copies.size > 1 || places.length !== 1) {
            several.push({copies: [...copies.values()], places});
            continue;
        }
        for (const beat of [...copies.values()].flat()) {
            found.set(beat.change.id, places[0]!);
            if (beat.place !== null) sure.push({order: beat.place, from: places[0]!.from});
        }
    }
    for (const {copies, places} of several) {
        const pairs = copies.flatMap((copy) => {
            const orders = copy.flatMap((beat) => (beat.place === null ? [] : [beat.place]));
            const order = orders.length === 0 ? null : Math.min(...orders);
            return places.map((place) => ({copy, place, order: order ?? Number.POSITIVE_INFINITY, fit: order === null ? 0 : sure.filter((known) => known.order < order === known.from < place.from).length}));
        }).sort((a, b) => b.fit - a.fit || (a.order === b.order ? 0 : a.order - b.order) || a.place.from - b.place.from);
        const used = new Set<Place>();
        const settled = new Set<readonly DraftBeat[]>();
        for (const {copy, place} of pairs) {
            if (used.has(place) || settled.has(copy)) continue;
            used.add(place);
            settled.add(copy);
            for (const beat of copy) found.set(beat.change.id, place);
        }
    }
    return found;
}

/** 两句原话像到这个程度，是同一句改过的。 */
const SAME_SENTENCE = 0.8;

export interface Alignment {
    /** 原话还在的：在第几段到第几段。 */
    readonly found: ReadonlyMap<string, Place>;
    /** 原话找不到了的。 */
    readonly lost: readonly DraftBeat[];
    /** 还没拆的几段。 */
    readonly pending: readonly number[];
    /** 上次看过、没拆出东西的几段。 */
    readonly passed: readonly number[];
}

/**
 * `passed` 是上次没拆出东西的几段，只留字的写法。`again` 是作者点了“再拆一遍”：看过的也算没拆；拆出来的一条都不剩时，删掉过的那几句
 * 也算没拆，不然这一章再也拆不出东西。还剩着几条时，作者一条条删掉的仍然不回来。
 */
export function alignDraft(draft: DraftText, all: readonly DraftBeat[], passed: readonly string[], again = false): Alignment {
    const beats = again && all.every((beat) => beat.state === "dropped") ? [] : all;
    const found = locate(draft, beats);
    const lost = beats.filter((beat) => !found.has(beat.change.id));
    const byId = new Map(beats.map((beat) => [beat.change.id, beat] as const));
    // 作者删掉了一句话的几条里的一条，那句话改过又改回原样：删掉的那条原话对上了，还在的几条却停在改过的说法上。这句要重新拆，
    // 删掉的那条照旧不回来（配对时认得出它）。
    for (const beat of beats) {
        if (beat.state !== "dropped" || !found.has(beat.change.id) || !lost.some((other) => other.state === "fresh" && likeness(other.mark.quote, beat.mark.quote) >= SAME_SENTENCE)) continue;
        const {from, to} = found.get(beat.change.id)!;
        if ([...found].some(([id, place]) => id !== beat.change.id && byId.get(id)!.state !== "dropped" && place.from === from && place.to === to)) continue;
        found.delete(beat.change.id);
        lost.push(beat);
    }
    const covered = new Set([...found.values()].flatMap(({from, to}) => Array.from({length: to - from + 1}, (_none, step) => from + step)));
    const seen = new Set(again ? [] : passed);
    const open = draft.clauses.flatMap((_clause, index) => (covered.has(index) ? [] : [index]));
    return {
        found,
        lost,
        pending: open.filter((index) => !seen.has(draft.plain(index))),
        passed: open.filter((index) => seen.has(draft.plain(index))),
    };
}
