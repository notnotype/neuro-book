/**
 * 章节目录的微摘来源（canon 的 `chapterDigestsKey`）：每章讲了几拍、正文里找得到几拍、各拍连成一行。数据来自窗口共用的拍商店，
 * 目录第一次看得见时才读，之后跟着商店的数据版本重算。
 */

import {computed} from "vue";

import type {ChapterDigest, ChapterDigestSource} from "nbook/plugins/canon/shared/contracts";

import type {PlotBeatsSharedStore} from "./shared-store";
import type {BeatState} from "./story-beat-model";

/** 一行微摘最多取几拍：目录里只露得出一行，长章不把几十拍都拼进去。 */
const LINE_BEATS = 4;

export function chapterDigests(state: Pick<BeatState, "beats" | "tellings">): ReadonlyMap<string, ChapterDigest> {
    const textOf = new Map(state.beats.map((beat) => [beat.id, beat.text]));
    const byChapter = new Map<string, Array<{readonly order: number; readonly id: string; readonly text: string; readonly written: boolean}>>();
    for (const telling of state.tellings) {
        const text = textOf.get(telling.beatId);
        if (text === undefined) continue;
        const list = byChapter.get(telling.chapterId) ?? [];
        list.push({order: telling.order, id: telling.id, text: text.trim(), written: telling.writtenEffective === true});
        byChapter.set(telling.chapterId, list);
    }
    return new Map([...byChapter].map(([chapter, list]) => {
        list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
        const line = list.map((item) => item.text).filter((text) => text !== "").slice(0, LINE_BEATS).join("；");
        return [chapter, {beats: list.length, written: list.filter((item) => item.written).length, line}];
    }));
}

const NONE: ReadonlyMap<string, ChapterDigest> = new Map();

export function chapterDigestSource(store: Pick<PlotBeatsSharedStore, "beatState" | "dataRevision" | "ensureLoaded" | "snapshot">): ChapterDigestSource {
    const digests = computed(() => {
        void store.dataRevision.value;
        const state = store.snapshot.value === null ? null : store.beatState();
        return state === null ? NONE : chapterDigests(state);
    });
    return {
        digests: () => digests.value,
        want: () => void store.ensureLoaded(),
    };
}
