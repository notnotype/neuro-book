/** “本章剧情”与单独摆着的草稿怎么定看哪一章、怎么认人和名字：两块同一套，不会各看各的。 */

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import {computed, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import {ENTRY_TYPES, RECORD_IDS} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import {swatchHueOf} from "./canon-bridge";
import {parseBinderChapterId} from "./chapter-address";
import {cheatSessionOf} from "./chapter-cheat-session";
import {knownNames} from "./chapter-items";
import {sealsOf, tintsOf, UNKNOWN_TINT} from "./chapter-people";
import type {PlotPerson} from "./chapter-people";
import type {PlotBeatsSharedStore} from "./shared-store";
import {buildBeatIndex} from "./story-beat-model";
import type {BeatState} from "./story-beat-model";

export const EMPTY_BEAT_STATE: BeatState = {
    bookTitle: "",
    worlds: [{id: MAIN_LINE, name: "主线", parentId: null, forkBeatId: null}],
    volumes: [],
    chapters: [],
    perspectives: [],
    tags: [],
    scenes: [],
    beats: [],
    tellings: [],
    decisions: [],
    time: {calendar: GREGORIAN},
};

export interface ChapterFocusInput {
    readonly client: PlotAuthorClient;
    readonly beatsStore: PlotBeatsSharedStore;
    readonly activeDocument: Readonly<Ref<string>>;
    /** 编辑区此刻画在眼前的几章，按从左到右；不给时当作没有分屏。 */
    readonly visibleChapters?: Readonly<Ref<readonly string[]>> | undefined;
    /** 跟着别处的当前章走（编排景的右岛），不看编辑器。 */
    readonly follow: (() => string | null) | null;
}

/**
 * 跟着正文：光标所在那一栏开着哪一章就是哪一章。那一栏换成设定或别的文件时留着刚才那一章：作者多半是写到一半去查一眼，查的时候还要对着这一章的
 * 剧情。一章都没看过（刚打开作品、停在设定上）时，眼前别的栏里有章就用它，没有就是 null。
 */
export function useChapterFocus({client, beatsStore, activeDocument, visibleChapters, follow}: ChapterFocusInput) {
    const {pinned} = cheatSessionOf(client);
    const activeChapter = computed(() => (follow === null ? parseBinderChapterId(activeDocument.value) : follow()));
    watch(activeChapter, (next) => {
        if (next !== null) pinned.value = next;
    }, {immediate: true});

    const loaded = computed(() => beatsStore.snapshot.value !== null);
    const beatState = computed<BeatState>(() => {
        void beatsStore.dataRevision.value;
        return beatsStore.beatState(MAIN_LINE) ?? EMPTY_BEAT_STATE;
    });
    const idx = computed(() => buildBeatIndex(beatState.value));

    const exists = (id: string): boolean => !loaded.value || idx.value.chapterById.has(id);
    // 刚看过的章被删掉后清掉记住的章号，让它继续退到眼前别栏还开着的章，不一直拿失效引用挡在前面。
    watch([loaded, idx, pinned], ([isLoaded, index, current]) => {
        if (isLoaded && current !== null && !index.chapterById.has(current)) pinned.value = null;
    }, {immediate: true, flush: "sync"});

    const chapterId = computed<string | null>(() => {
        if (activeChapter.value !== null) return exists(activeChapter.value) ? activeChapter.value : null;
        if (pinned.value !== null && exists(pinned.value)) return pinned.value;
        return visibleChapters?.value.find(exists) ?? null;
    });
    const chapter = computed(() => (chapterId.value === null ? null : (idx.value.chapterById.get(chapterId.value) ?? null)));
    const titleOf = (id: string): string => {
        const found = idx.value.chapterById.get(id);
        if (found === undefined) return id;
        const title = found.title.trim();
        return title === "" || title === found.label ? found.label : `${String(found.order).padStart(2, "0")} ${title}`;
    };
    /** 卡头上要不要写章名：眼前开着两章以上时才分不清说的是哪一章。 */
    const named = computed(() => follow === null && (visibleChapters?.value.length ?? 0) > 1);
    return {pinned, loaded, beatState, idx, chapterId, chapter, titleOf, named};
}

/** 名册：印章、颜色、句子里认得出的名字。 */
export function usePlotRoster(beatsStore: PlotBeatsSharedStore): {readonly people: ComputedRef<ReadonlyMap<string, PlotPerson>>; readonly names: ComputedRef<ReturnType<typeof knownNames>>} {
    const snapshot = computed(() => beatsStore.snapshot.value);
    const hues = computed(() => new Map((snapshot.value?.recordsByKind[RECORD_IDS.perspective] ?? []).flatMap((record) => {
        const {link, color} = record.data as {readonly link?: {readonly kind?: string; readonly entry?: string}; readonly color?: string};
        const hue = swatchHueOf(color);
        return record.deleted !== true && link?.kind === "person" && link.entry !== undefined && hue !== null ? [[link.entry, hue] as const] : [];
    })));
    const people = computed<ReadonlyMap<string, PlotPerson>>(() => {
        const all = (snapshot.value?.entries ?? []).filter((entry) => entry.kind === ENTRY_TYPES.person || entry.kind === ENTRY_TYPES.organization);
        const seals = sealsOf(all);
        const tints = tintsOf(all.filter((entry) => !hues.value.has(entry.id)).map((entry) => entry.id));
        return new Map(all.map((entry) => [entry.id, {id: entry.id, name: entry.name, seal: seals.get(entry.id)!, tint: tints.get(entry.id) ?? UNKNOWN_TINT, hue: hues.value.get(entry.id) ?? null}]));
    });
    const names = computed(() => knownNames(snapshot.value?.entries ?? []));
    return {people, names};
}
