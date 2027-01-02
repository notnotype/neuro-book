/**
 * 章节目录（canon 的 `chapterEditsKey`）的写入：与章节编排走同一份拍商店，同一条写入队列、同一个撤销栈，两处看到的次序总是一样
 * （docs/specs/plot/beats.md 输出 17）。
 */

import type {ChapterEditOutcome, ChapterEditSource, ChapterPlace, VolumePlace} from "nbook/plugins/canon/shared/contracts";

import type {BinderWriteOutcome, BinderWriteRequest, PlotBeatsSharedStore, UndoStep} from "./shared-store";
import {bt} from "./beat-text";

const ORIGIN = "chapter-outline";

/** 商店的卷 id 是 `vol-<从 1 起的序号>`，目录按从 0 起的序号认卷。 */
function outcomeOf(result: BinderWriteOutcome): ChapterEditOutcome {
    if (!result.ok) return {ok: false, reason: result.reason};
    const volume = /^vol-(\d+)$/u.exec(result.volumeId ?? "")?.[1];
    return {
        ok: true,
        ...(result.noop === true ? {noop: true} : {}),
        ...(result.chapterId === undefined ? {} : {chapter: result.chapterId}),
        ...(result.chapterIds === undefined ? {} : {chapters: result.chapterIds}),
        ...(volume === undefined ? {} : {volume: Number(volume) - 1}),
    };
}

/** `createChapter` 与 `moveChapter` 的远程 schema 声明了 `additionalProperties: false` 且不含 `appendRoot`（无位置字段时单章挪动即追加到根末）。 */
function singlePlaceInput(place: ChapterPlace): {beforeChapterId: string} | {afterChapterId: string} | {volumeIndex: number} | Record<string, never> {
    if ("before" in place) return {beforeChapterId: place.before};
    if ("after" in place) return {afterChapterId: place.after};
    if ("volume" in place) return {volumeIndex: place.volume};
    return {};
}

function batchPlaceInput(place: ChapterPlace): {beforeChapterId: string} | {afterChapterId: string} | {volumeIndex: number} | {appendRoot: true} {
    if ("before" in place) return {beforeChapterId: place.before};
    if ("after" in place) return {afterChapterId: place.after};
    if ("volume" in place) return {volumeIndex: place.volume};
    return {appendRoot: true};
}

const volumeInput = (place: VolumePlace): {beforeVolumeIndex: number | null; afterVolumeIndex: number | null} => ({
    beforeVolumeIndex: place !== null && "before" in place ? place.before : null,
    afterVolumeIndex: place !== null && "after" in place ? place.after : null,
});

function stepOutcome(step: UndoStep | null): ChapterEditOutcome {
    const detail = step?.detail;
    if (detail !== null && typeof detail === "object") {
        const chapters = (detail as {readonly chapters?: unknown}).chapters;
        const chapter = (detail as {readonly chapter?: unknown}).chapter;
        if (Array.isArray(chapters) && chapters.every((id): id is string => typeof id === "string")) {
            return {ok: true, chapters, ...(chapters.length === 1 ? {chapter: chapters[0]!} : {})};
        }
        if (typeof chapter === "string") {
            return {ok: true, chapter, chapters: [chapter]};
        }
    }
    return {ok: true};
}

export type ChapterEditStorePort = Pick<
    PlotBeatsSharedStore,
    "runBinderWrite" | "deleteChapterPaired" | "notice" | "undo" | "redo" | "onHistory"
>;

/** `onCreated` 在新建一章写成以后调用：“本章剧情”据此在打开它时把光标放进粗纲。 */
export function chapterEditSource(store: ChapterEditStorePort, onCreated: (chapter: string) => void = () => undefined): ChapterEditSource {
    const write = async (label: string, run: BinderWriteRequest["run"], chapterId?: string, chapterIds?: readonly string[]): Promise<ChapterEditOutcome> =>
        outcomeOf(await store.runBinderWrite({
            label,
            origin: ORIGIN,
            ...(chapterId === undefined ? {} : {chapterId}),
            ...(chapterIds === undefined ? {} : {chapterIds}),
            ...(chapterIds !== undefined ? {detail: {chapters: chapterIds}} : chapterId !== undefined ? {detail: {chapter: chapterId}} : {}),
            run,
        }));
    const runHistory = async (kind: "undo" | "redo"): Promise<ChapterEditOutcome> => {
        const prevNoticeId = store.notice.value?.id ?? -1;
        let handled: UndoStep | null = null;
        const off = store.onHistory((eventKind, step) => {
            if (eventKind === kind) handled = step;
        });
        try {
            const ok = kind === "undo" ? await store.undo(ORIGIN) : await store.redo(ORIGIN);
            if (ok) return stepOutcome(handled);
            const currentNotice = store.notice.value;
            if (currentNotice !== null && currentNotice.id !== prevNoticeId && currentNotice.tone === "warn") {
                return {ok: false, reason: currentNotice.text};
            }
            return {ok: true, noop: true};
        } finally {
            off();
        }
    };
    const titled = (title: string): {title?: string} => (title.trim() === "" ? {} : {title: title.trim()});
    return {
        want: () => undefined,
        createChapter: async (title, place) => {
            const made = await write(bt("newChapter"), (client) => client.beats("createChapter", {...titled(title), ...(place === null ? {} : singlePlaceInput(place))}));
            if (made.ok && made.chapter !== undefined) onCreated(made.chapter);
            return made;
        },
        renameChapter: (chapterId, title) => write(bt("renameChapter"), (client) => client.beats("renameChapter", {chapterId, title}), chapterId),
        moveChapter: (chapterId, place) => write(bt("reorderChapters"), (client) => client.beats("moveChapter", {chapterId, ...singlePlaceInput(place)}), chapterId),
        moveChapters: (chapterIds, place) => write(bt("reorderChapters"), (client) => client.beats("moveChapters", {chapterIds: [...chapterIds], ...batchPlaceInput(place)}), undefined, chapterIds),
        deleteChapter: async (chapterId) => outcomeOf(await store.deleteChapterPaired(chapterId, ORIGIN, {chapter: chapterId})),
        createVolume: (title, place) => write(bt("newVolume"), (client) => client.beats("createVolume", {...titled(title), ...volumeInput(place)})),
        renameVolume: (volumeIndex, title) => write(bt("renameVolume"), (client) => client.beats("renameVolume", {volumeIndex, title})),
        moveVolume: (volumeIndex, place) => write(bt("reorderVolumes"), (client) => client.beats("moveVolume", {volumeIndex, ...volumeInput(place)})),
        deleteVolume: (volumeIndex) => write(bt("deleteVolume"), (client) => client.beats("deleteVolume", {volumeIndex})),
        undo: () => runHistory("undo"),
        redo: () => runHistory("redo"),
    };
}
