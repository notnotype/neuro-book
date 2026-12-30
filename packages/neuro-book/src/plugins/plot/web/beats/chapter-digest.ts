/**
 * 章节目录的微摘来源（canon 的 `chapterDigestsKey`）：每章讲了几拍、正文里找得到几拍、各拍连成一行。数据来自窗口共用的拍商店，
 * 目录第一次看得见时才读，之后跟着商店的数据版本重算。
 */

import {computed} from "vue";

import type {ChapterBeat, ChapterDigest, ChapterDigestSource} from "nbook/plugins/canon/shared/contracts";

import type {PlotBeatsSharedStore} from "./shared-store";
import type {WorldBeatsSnapshot} from "./canon-bridge";
import type {BeatState} from "./story-beat-model";

/** 一行微摘最多取几拍：目录里只露得出一行，长章不把几十拍都拼进去。 */
const LINE_BEATS = 4;

/** 各次讲述在正文里的原句，键是讲述 id；只有此刻在正文里找得到的才有。 */
export function beatSpots(tellings: WorldBeatsSnapshot["tellings"]): ReadonlyMap<string, NonNullable<ChapterBeat["spot"]>> {
    return new Map(tellings.flatMap(({telling, located}) => (located.kind === "found" && telling.quote !== undefined
        ? [[telling.id, {paragraph: located.occurrence.paragraph, offset: located.occurrence.offset, quote: telling.quote}] as const]
        : [])));
}

export function chapterDigests(state: Pick<BeatState, "beats" | "tellings">, spots: ReturnType<typeof beatSpots> = new Map()): ReadonlyMap<string, ChapterDigest> {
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
        const beats = list.map(({id, text, written}): ChapterBeat => {
            const spot = written ? spots.get(id) : undefined;
            return {id, text, written, ...(spot === undefined ? {} : {spot})};
        });
        return [chapter, {beats: list.length, written: list.filter((item) => item.written).length, line, list: beats}];
    }));
}

const NONE: ReadonlyMap<string, ChapterDigest> = new Map();

export function chapterDigestSource(store: Pick<PlotBeatsSharedStore, "beatState" | "dataRevision" | "ensureLoaded" | "snapshot">): ChapterDigestSource {
    const digests = computed(() => {
        void store.dataRevision.value;
        const snapshot = store.snapshot.value;
        const state = snapshot === null ? null : store.beatState();
        return snapshot === null || state === null ? NONE : chapterDigests(state, beatSpots(snapshot.tellings));
    });
    return {
        digests: () => digests.value,
        want: () => void store.ensureLoaded(),
    };
}
