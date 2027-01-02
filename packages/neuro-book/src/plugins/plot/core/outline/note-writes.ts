/**
 * 细纲注释的写入组合（docs/specs/plot/outline.md 输出 9 到 11）。文字是作者打出来的，写不进去也不能悄悄丢：写下时挂的东西刚被别处
 * 改掉照样写；改与删先核对作者看到的那一版，别人改过就不覆盖，失败里带现在的文字。
 */

import type {CanonReadView, PluginRecord, StoryChange, StoryChangeDraft} from "@notnotype/nb-canon/schema";

import {OUTLINE_NOTE_MAX, RECORD_IDS} from "../../shared/declarations";
import {failCompose, getChange, resolveLiveRecordId, WriteStage} from "../beats/helpers";
import type {BeatComposeResult, BeatWriteContext} from "../beats/types";
import {noteHome, outlineNotes, toldChapters} from "./notes";
import type {OutlineNoteData} from "./notes";

/** 挂在哪：一组照细纲里那一组的 `scene` 与各拍给。 */
export type NoteTarget =
    | {readonly kind: "chapter"}
    | {readonly kind: "beat"; readonly beat: string}
    | {readonly kind: "group"; readonly scene: string | null; readonly beats: readonly string[]};

const cleanText = (text: string): string | null => {
    const trimmed = text.trim();
    return trimmed === "" || trimmed.length > OUTLINE_NOTE_MAX ? null : trimmed;
};
const badText = (): BeatComposeResult => failCompose("invalid-input", {field: "text", max: OUTLINE_NOTE_MAX});

/** 写一条。同一处可以有几条。 */
export function composeAddOutlineNote(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly on: NoteTarget; readonly text: string}): BeatComposeResult {
    const {view} = ctx;
    const text = cleanText(cmd.text);
    if (text === null) return badText();
    // 打字的工夫里场可能散了：不再指它，跟着当时那几拍。拍删了、章删了照样写下，读的时候列进“没处挂”。
    const scene = cmd.on.kind === "group" ? resolveLiveRecordId(view, RECORD_IDS.beatScene, cmd.on.scene) : null;
    const beats = (cmd.on.kind === "group" ? cmd.on.beats : cmd.on.kind === "beat" ? [cmd.on.beat] : []).filter((beat) => getChange(view, beat) !== null);
    if (cmd.on.kind !== "chapter" && beats.length === 0) return failCompose("not-found", {change: cmd.on.kind === "beat" ? cmd.on.beat : cmd.on.beats[0]});
    const data: OutlineNoteData = {
        text,
        chapter: cmd.chapter,
        ...(cmd.on.kind === "beat" ? {beat: beats[0]!} : {}),
        ...(cmd.on.kind === "group" ? {beats, ...(scene === null ? {} : {scene})} : {}),
    };
    const id = "tmp:note";
    return {ok: true, createdId: id, puts: [{ref: {kind: "record", id}, after: {id, kind: RECORD_IDS.outlineNote, version: 1, data} satisfies PluginRecord}], receipt: {}};
}

/** 要改的那一条；`seen` 是作者动手时看到的文字，与存着的不同就是别人先改了。 */
function openNote(ctx: BeatWriteContext, id: string, seen: string): {readonly stage: WriteStage; readonly record: PluginRecord; readonly data: OutlineNoteData} | Extract<BeatComposeResult, {readonly ok: false}> {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(id);
    if (record === null || record.kind !== RECORD_IDS.outlineNote || record.deleted === true) return failCompose("not-found", {record: id});
    const data = record.data as OutlineNoteData;
    return data.text === seen ? {stage, record, data} : failCompose("note-changed", {record: id, text: data.text});
}

/** 改字。`seen` 传开始改时看到的文字。 */
export function composeEditOutlineNote(ctx: BeatWriteContext, cmd: {readonly id: string; readonly seen: string; readonly text: string}): BeatComposeResult {
    const text = cleanText(cmd.text);
    if (text === null) return badText();
    const open = openNote(ctx, cmd.id, cmd.seen);
    if ("ok" in open) return open;
    if (text === open.data.text) return {ok: true, puts: [], receipt: {noop: true}};
    open.stage.putRecord(cmd.id, {...open.record, data: {...open.data, text}});
    return {ok: true, puts: open.stage.puts(), receipt: {}};
}

/** 删掉一条。`seen` 传删的时候看到的文字：别人刚添的话不会跟着没了。 */
export function composeDeleteOutlineNote(ctx: BeatWriteContext, cmd: {readonly id: string; readonly seen: string}): BeatComposeResult {
    const open = openNote(ctx, cmd.id, cmd.seen);
    if ("ok" in open) return open;
    open.stage.putRecord(cmd.id, {...open.record, deleted: true});
    return {ok: true, puts: open.stage.puts(), receipt: {}};
}

/**
 * 讲述挪走、不讲了、删拍时一起调用：注释记着的章跟着拍走，拍哪一章都不讲了就记住它最后在的那一章。不记的话，拍先挪到第 3 章、再先收起，
 * 注释会落回当初写下的第 1 章，作者在第 3 章找不到它。`stage` 里已经是改完的拍。
 */
export function carryOutlineNotes(view: CanonReadView, stage: WriteStage): void {
    const after = new Map(stage.puts().flatMap((put) => (put.ref.kind === "change" && put.after !== null ? [[put.ref.id, put.after as StoryChangeDraft] as const] : [])));
    const toldBefore = (beat: string): readonly string[] => toldChapters(view, getChange(view, beat) ?? undefined);
    const toldAfter = (beat: string): readonly string[] => {
        const draft = after.get(beat);
        return draft === undefined ? toldBefore(beat) : toldChapters(view, draft as unknown as Pick<StoryChange, "status" | "told">);
    };
    if ([...after.keys()].every((beat) => toldBefore(beat).join("\n") === toldAfter(beat).join("\n"))) return;
    for (const {id, data} of outlineNotes(view)) {
        const before = noteHome(view, data, toldBefore)?.chapter;
        // 一拍讲在几章时，挪的是注释所在的那一处：跟到新去的章，不退回别处。
        const moved = data.beat !== undefined && before !== undefined && !toldAfter(data.beat).includes(before)
            ? toldAfter(data.beat).find((chapter) => !toldBefore(data.beat!).includes(chapter))
            : undefined;
        const home = moved ?? noteHome(view, data, toldAfter)?.chapter;
        const next = home ?? before;
        // 还在原来那一章看得到的不动：少写一条，就少一处和别人撞上。
        if (home === before || next === undefined || next === data.chapter) continue;
        const record = stage.record(id)!;
        stage.putRecord(id, {...record, data: {...data, chapter: next}});
    }
}
