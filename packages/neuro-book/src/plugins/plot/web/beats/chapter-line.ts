/**
 * 一章按哪条线算（docs/specs/plot/author-ui.md 输出 33、34）：“本章剧情”、章节目录的进度与正文里的 AI 共用，免得几处数出来的拍不一样。
 *
 * 看得到哪些拍取 `CanonReadView` 的线视图，与写入组合（`core/beats`）用的是同一个判断：列得出来的，就改得动。
 */

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import type {WorldBeatsSnapshot} from "./canon-bridge";
import type {PlotBeatsSharedStore} from "./shared-store";
import type {BeatState} from "./story-beat-model";

/** 窗口选了线用选的；跟着当前章时是这一章讲的线（一章分几段讲几条线时取最后一段的，与章末的读取位置一致）。线不在了用主线。 */
export function chapterLineOf(snapshot: Pick<WorldBeatsSnapshot, "lines" | "chapters">, chapter: string, picked: string): string {
    const own = snapshot.chapters.find((item) => item.id === chapter)?.lines.at(-1)?.line ?? "";
    return [picked, own].find((line) => line === MAIN_LINE || snapshot.lines.some((item) => item.id === line && item.exists)) ?? MAIN_LINE;
}

/** 这条线上看得到的拍：它自己的，加上从父线继承的切口之前的；撤销的与落选的不算。 */
export function beatsSeen(view: CanonReadView): ReadonlySet<string> {
    return new Set(view.changes({inView: view.line, discarded: false}).filter((change) => change.status !== "undone").map((change) => change.id));
}

/** 只留看得到的拍与讲它们的讲述；全看得到时原样交回。 */
export function stateSeen(state: BeatState, seen: ReadonlySet<string>): BeatState {
    if (state.beats.every((beat) => seen.has(beat.id))) return state;
    return {...state, beats: state.beats.filter((beat) => seen.has(beat.id)), tellings: state.tellings.filter((telling) => seen.has(telling.beatId))};
}

const NONE: ReadonlySet<string> = new Set();
/** 按章问“这一拍在这一章按的那条线上看不看得到”；同一条线只算一次。 */
export function chapterBeatFilter(store: Pick<PlotBeatsSharedStore, "snapshot" | "canonView">, picked: string): (chapter: string, beat: string) => boolean {
    const snapshot = store.snapshot.value;
    const lineOf = new Map<string, string>();
    const seen = new Map<string, ReadonlySet<string>>();
    return (chapter, beat) => {
        if (snapshot === null) return false;
        const line = lineOf.get(chapter) ?? chapterLineOf(snapshot, chapter, picked);
        lineOf.set(chapter, line);
        if (!seen.has(line)) {
            const view = store.canonView(line);
            seen.set(line, view === null ? NONE : beatsSeen(view));
        }
        return seen.get(line)!.has(beat);
    };
}
