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
import {explicitBeatPlaceOf, writtenBeatIdSet} from "../beats/read";
import {plainText} from "./clauses";
import type {DraftText} from "./clauses";

export interface DraftMark {
    readonly chapter: string;
    readonly quote: string;
    readonly wrote?: string;
}

export function draftMarkOf(change: Pick<StoryChange, "marks">): DraftMark | null {
    const mark = (change.marks ?? []).find((item) => item.kind === MARK_IDS.fromDraft);
    return mark === undefined || typeof mark.chapter !== "string" || typeof mark.quote !== "string" ? null : {chapter: mark.chapter, quote: mark.quote, ...(typeof mark.wrote === "string" ? {wrote: mark.wrote} : {})};
}
export const draftMark = (mark: DraftMark): Mark => ({kind: MARK_IDS.fromDraft, version: 1, ...mark});

/**
 * 拆的时候会写的几项的摘要。前因与伏笔节点不算：再拆只往里加、从不去掉，作者改没改过都不会丢。补丁只取写入时给的三项，别的由内核补。
 */
export function wroteDigest(change: Pick<StoryChangeDraft, "text" | "cast" | "patches" | "marks">): string {
    const source = canonicalJson({
        text: change.text,
        cast: (change.cast ?? []).map(({who, label, role}) => ({who: who ?? null, label: label ?? null, role})),
        place: explicitBeatPlaceOf(change as StoryChange),
        patches: change.patches.map(({op, at, value}) => ({op, at, value: value ?? null})),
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
}

/** 这一章的粗纲拆出过的、认过的节拍，含删掉的。 */
export function draftBeats(view: CanonReadView, chapter: string): DraftBeat[] {
    const written = writtenBeatIdSet(view);
    const discarded = discardedBeatIds(view);
    const seen = new Set(view.changes({inView: view.line}).map((change) => change.id));
    return view.allChanges().flatMap((change) => {
        const mark = draftMarkOf(change);
        if (mark === null || mark.chapter !== chapter) return [];
        const undone = change.status === "undone";
        if (!undone && !seen.has(change.id)) return [];
        const chapters = new Set(change.told.map((telling) => telling.chapter));
        const state = undone || chapters.size === 0 || discarded.has(change.id) ? "dropped"
            : !chapters.has(chapter) ? "away"
            : written.has(change.id) || change.certainty === "idea" || mark.wrote !== wroteDigest(change as StoryChangeDraft) ? "own" : "fresh";
        return [{change, mark, state, written: written.has(change.id)}];
    });
}

export interface Alignment {
    /** 原话还在的：在第几段到第几段。 */
    readonly found: ReadonlyMap<string, {readonly from: number; readonly to: number}>;
    /** 原话找不到了的。 */
    readonly lost: readonly DraftBeat[];
    /** 还没拆的几段。 */
    readonly pending: readonly number[];
    /** 上次看过、没拆出东西的几段。 */
    readonly passed: readonly number[];
}

/** `passed` 是上次没拆出东西的几段，只留字的写法。 */
export function alignDraft(draft: DraftText, beats: readonly DraftBeat[], passed: readonly string[]): Alignment {
    const found = new Map<string, {readonly from: number; readonly to: number}>();
    const taken = new Set<string>();
    const lost: DraftBeat[] = [];
    // 同一句话写了两遍、拆成两条时各认各的；一句话拆成几条的认同一处。
    for (const beat of beats) {
        const places = draft.find(beat.mark.quote);
        const place = places.find((item) => !taken.has(`${String(item.from)}:${String(item.to)}`)) ?? places[0];
        if (place === undefined) {
            lost.push(beat);
            continue;
        }
        taken.add(`${String(place.from)}:${String(place.to)}`);
        found.set(beat.change.id, place);
    }
    const covered = new Set([...found.values()].flatMap(({from, to}) => Array.from({length: to - from + 1}, (_none, step) => from + step)));
    const seen = new Set(passed);
    const open = draft.clauses.flatMap((_clause, index) => (covered.has(index) ? [] : [index]));
    return {
        found,
        lost,
        pending: open.filter((index) => !seen.has(plainText(draft.quote(index, index)))),
        passed: open.filter((index) => seen.has(plainText(draft.quote(index, index)))),
    };
}
