/**
 * 章节目录（canon 的 `chapterEditsKey`）的写入：与章节编排走同一份拍商店，同一条写入队列、同一个撤销栈，两处看到的次序总是一样
 * （docs/specs/plot/beats.md 输出 17）。
 */

import type {ChapterEditOutcome, ChapterEditSource, ChapterPlace, VolumePlace} from "nbook/plugins/canon/shared/contracts";

import type {BinderWriteOutcome, BinderWriteRequest, PlotBeatsSharedStore} from "./shared-store";
import {bt} from "./beat-text";

const ORIGIN = "chapter-outline";

/** 商店的卷 id 是 `vol-<从 1 起的序号>`，目录按从 0 起的序号认卷。 */
function outcomeOf(result: BinderWriteOutcome): ChapterEditOutcome {
    if (!result.ok) return {ok: false, reason: result.reason};
    const volume = /^vol-(\d+)$/u.exec(result.volumeId ?? "")?.[1];
    return {
        ok: true,
        ...(result.chapterId === undefined ? {} : {chapter: result.chapterId}),
        ...(volume === undefined ? {} : {volume: Number(volume) - 1}),
    };
}

function placeInput(place: ChapterPlace): {beforeChapterId: string} | {afterChapterId: string} | {volumeIndex: number} {
    if ("before" in place) return {beforeChapterId: place.before};
    if ("after" in place) return {afterChapterId: place.after};
    return {volumeIndex: place.volume};
}

const volumeInput = (place: VolumePlace): {beforeVolumeIndex: number | null; afterVolumeIndex: number | null} => ({
    beforeVolumeIndex: place !== null && "before" in place ? place.before : null,
    afterVolumeIndex: place !== null && "after" in place ? place.after : null,
});

export function chapterEditSource(store: Pick<PlotBeatsSharedStore, "runBinderWrite" | "deleteChapterPaired">): ChapterEditSource {
    const write = async (label: string, run: BinderWriteRequest["run"], chapterId?: string): Promise<ChapterEditOutcome> =>
        outcomeOf(await store.runBinderWrite({label, origin: ORIGIN, ...(chapterId === undefined ? {} : {chapterId}), run}));
    const titled = (title: string): {title?: string} => (title.trim() === "" ? {} : {title: title.trim()});
    return {
        want: () => undefined,
        createChapter: (title, place) => write(bt("newChapter"), (client) => client.beats("createChapter", {...titled(title), ...(place === null ? {} : placeInput(place))})),
        renameChapter: (chapterId, title) => write(bt("renameChapter"), (client) => client.beats("renameChapter", {chapterId, title}), chapterId),
        moveChapter: (chapterId, place) => write(bt("reorderChapters"), (client) => client.beats("moveChapter", {chapterId, ...placeInput(place)}), chapterId),
        deleteChapter: async (chapterId) => outcomeOf(await store.deleteChapterPaired(chapterId, ORIGIN)),
        createVolume: (title, place) => write(bt("newVolume"), (client) => client.beats("createVolume", {...titled(title), ...volumeInput(place)})),
        renameVolume: (volumeIndex, title) => write(bt("renameVolume"), (client) => client.beats("renameVolume", {volumeIndex, title})),
        moveVolume: (volumeIndex, place) => write(bt("reorderVolumes"), (client) => client.beats("moveVolume", {volumeIndex, ...volumeInput(place)})),
        deleteVolume: (volumeIndex) => write(bt("deleteVolume"), (client) => client.beats("deleteVolume", {volumeIndex})),
    };
}
