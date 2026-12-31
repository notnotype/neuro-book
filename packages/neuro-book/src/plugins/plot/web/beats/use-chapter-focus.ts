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
    /** 跟着别处的当前章走（编排景的右岛），不看编辑器。 */
    readonly follow: (() => string | null) | null;
}

/** 正在编辑的章；编辑的不是章时留着上一次的，或跟着别处选中的那一拍。 */
export function useChapterFocus({client, beatsStore, activeDocument, follow}: ChapterFocusInput) {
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

    watch(() => beatsStore.selection.value.tellingId, (id) => {
        if (id === null || activeChapter.value !== null) return;
        const chapter = beatState.value.tellings.find((telling) => telling.id === id)?.chapterId;
        if (chapter !== undefined) pinned.value = chapter;
    });

    const chapterId = computed<string | null>(() => {
        const candidate = activeChapter.value ?? pinned.value;
        return candidate === null || (loaded.value && !idx.value.chapterById.has(candidate)) ? null : candidate;
    });
    const chapter = computed(() => (chapterId.value === null ? null : (idx.value.chapterById.get(chapterId.value) ?? null)));
    const titleOf = (id: string): string => {
        const found = idx.value.chapterById.get(id);
        if (found === undefined) return id;
        const title = found.title.trim();
        return title === "" || title === found.label ? found.label : `${String(found.order).padStart(2, "0")} ${title}`;
    };
    return {pinned, activeChapter, loaded, beatState, idx, chapterId, chapter, titleOf};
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
