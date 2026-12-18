/**
 * 视角与标签的写入组合（docs/specs/plot/beats.md 输出 18、21）。
 *
 * 覆盖：视角的新建、修改、调次序、删除（`perspective-in-use` 扫全书含撤销/落选沿 `mergedInto` 解析）、并进并删（只改被并记录）；
 * 标签的新建（缺省取未用第一格调色板）、修改（改名/改色/隐藏）、删除（留墓碑不动拍）、合并。
 */

import {resolveRecord} from "@notnotype/nb-canon/schema";
import type {PluginRecord} from "@notnotype/nb-canon/schema";

import {RECORD_IDS} from "../../shared/declarations";
import {
    chaptersOf,
    failCompose,
    isLiveEntry,
    isRecordNameTaken,
    nextPaletteColor,
    tellingsUsingPerspective,
    truncateUtf16,
    WriteStage,
} from "./helpers";
import {listLabels, listPerspectives, recordMapOf} from "./read";
import type {BeatComposeResult, BeatWriteContext, LabelData, PerspectiveData, PerspectiveLink} from "./types";

const NAME_MAX = 100;

function validatePerspectiveChapters(chapters: readonly string[], start?: string, retired?: string): ReturnType<typeof failCompose> | null {
    const startIdx = start === undefined ? -1 : chapters.indexOf(start);
    const retiredIdx = retired === undefined ? -1 : chapters.indexOf(retired);
    if (start !== undefined && startIdx < 0) {
        return failCompose("perspective-chapters", {reason: "start-not-found", chapter: start});
    }
    if (retired !== undefined && retiredIdx < 0) {
        return failCompose("perspective-chapters", {reason: "retired-not-found", chapter: retired});
    }
    if (start !== undefined && retired !== undefined && retiredIdx < startIdx) {
        return failCompose("perspective-chapters", {reason: "retired-before-start", start, retired});
    }
    return null;
}

function cleanLink(ctx: BeatWriteContext, link: PerspectiveLink | null | undefined): PerspectiveLink | undefined {
    if (link === null || link === undefined) return undefined;
    if (link.kind === "theme") {
        const text = link.text.trim();
        return text === "" ? undefined : {kind: "theme", text: truncateUtf16(text, 200)};
    }
    return isLiveEntry(ctx.view, link.entry) ? {kind: link.kind, entry: link.entry} : undefined;
}

/* ---------- 视角（输出 18） ---------- */

export function composeCreatePerspective(
    ctx: BeatWriteContext,
    cmd: {
        readonly id?: string;
        readonly name: string;
        readonly color?: string;
        readonly link?: PerspectiveLink;
        readonly start?: string;
        readonly retired?: string;
    },
): BeatComposeResult {
    const trimmed = cmd.name.trim();
    if (trimmed === "" || trimmed.length > NAME_MAX) {
        return failCompose("invalid-input", {field: "name", max: NAME_MAX});
    }
    if (isRecordNameTaken(ctx.view, RECORD_IDS.perspective, trimmed)) {
        return failCompose("name-taken", {kind: "perspective", name: trimmed});
    }
    const chapterErr = validatePerspectiveChapters(chaptersOf(ctx), cmd.start, cmd.retired);
    if (chapterErr !== null) return chapterErr;

    const existing = listPerspectives(ctx.view);
    const usedColors = new Set(existing.map((item) => item.data.color));
    const color = cmd.color !== undefined && cmd.color.trim() !== "" ? cmd.color.trim() : nextPaletteColor(usedColors);
    const order = existing.length === 0 ? 0 : Math.max(...existing.map((item) => item.data.order)) + 1;
    const link = cleanLink(ctx, cmd.link);
    const id = cmd.id === undefined ? "tmp:perspective" : cmd.id.startsWith("tmp:") ? cmd.id : `tmp:${cmd.id}`;

    const data: PerspectiveData = {
        name: trimmed,
        color,
        order,
        ...(link === undefined ? {} : {link}),
        ...(cmd.start === undefined ? {} : {start: cmd.start}),
        ...(cmd.retired === undefined ? {} : {retired: cmd.retired}),
    };
    return {
        ok: true,
        createdId: id,
        puts: [{ref: {kind: "record", id}, after: {id, kind: RECORD_IDS.perspective, version: 1, data} satisfies PluginRecord}],
        receipt: {},
    };
}

export function composeUpdatePerspective(
    ctx: BeatWriteContext,
    perspectiveId: string,
    patch: {
        readonly name?: string;
        readonly color?: string;
        readonly link?: PerspectiveLink | null;
        readonly start?: string | null;
        readonly retired?: string | null;
    },
): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(perspectiveId);
    if (record === null || record.kind !== RECORD_IDS.perspective || record.deleted === true) {
        return failCompose("not-found", {record: perspectiveId});
    }
    const prev = record.data as PerspectiveData;
    const chapters = chaptersOf(ctx);

    let name = prev.name;
    if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (trimmed === "" || trimmed.length > NAME_MAX) return failCompose("invalid-input", {field: "name", max: NAME_MAX});
        if (isRecordNameTaken(ctx.view, RECORD_IDS.perspective, trimmed, perspectiveId)) {
            return failCompose("name-taken", {kind: "perspective", name: trimmed});
        }
        name = trimmed;
    }

    const color = patch.color !== undefined && patch.color.trim() !== "" ? patch.color.trim() : prev.color;
    const link = patch.link === undefined ? cleanLink(ctx, prev.link) : cleanLink(ctx, patch.link);
    // 已删掉的旧章当作没写（输出 18）
    const existingStart = prev.start !== undefined && chapters.includes(prev.start) ? prev.start : undefined;
    const existingRetired = prev.retired !== undefined && chapters.includes(prev.retired) ? prev.retired : undefined;
    const start = patch.start === undefined ? existingStart : (patch.start ?? undefined);
    const retired = patch.retired === undefined ? existingRetired : (patch.retired ?? undefined);

    const chapterErr = validatePerspectiveChapters(chapters, start, retired);
    if (chapterErr !== null) return chapterErr;

    const nextData: PerspectiveData = {
        name,
        color,
        order: prev.order,
        ...(link === undefined ? {} : {link}),
        ...(start === undefined ? {} : {start}),
        ...(retired === undefined ? {} : {retired}),
    };
    stage.putRecord(perspectiveId, {...record, data: nextData});
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 调整视角次序（输出 18）：同一次修订只改 order 变了的视角记录。 */
export function composeReorderPerspectives(ctx: BeatWriteContext, orderedIds: readonly string[]): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const live = new Map(listPerspectives(ctx.view).map((item) => [item.id, item] as const));
    const seen = new Set<string>();
    const sequence: string[] = [];
    for (const id of orderedIds) {
        if (!live.has(id) || seen.has(id)) continue;
        seen.add(id);
        sequence.push(id);
    }
    for (const id of live.keys()) {
        if (!seen.has(id)) sequence.push(id);
    }
    for (let i = 0; i < sequence.length; i += 1) {
        const id = sequence[i]!;
        const current = live.get(id)!;
        if (current.data.order === i) continue;
        const record = stage.record(id)!;
        stage.putRecord(id, {...record, data: {...(record.data as PerspectiveData), order: i}});
    }
    return {ok: true, puts: stage.puts(), receipt: stage.puts().length === 0 ? {noop: true} : {}};
}

/** 删除视角（输出 18）：有讲述用着时拒成 `perspective-in-use`（带最早章号与总段数）。 */
export function composeDeletePerspective(ctx: BeatWriteContext, perspectiveId: string): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(perspectiveId);
    if (record === null || record.kind !== RECORD_IDS.perspective || record.deleted === true) {
        return failCompose("not-found", {record: perspectiveId});
    }
    const usage = tellingsUsingPerspective(ctx.view, perspectiveId, chaptersOf(ctx));
    if (usage.count > 0) {
        return failCompose("perspective-in-use", {
            record: perspectiveId,
            count: usage.count,
            earliestChapter: usage.earliestChapter,
        });
    }
    stage.putRecord(perspectiveId, {...record, deleted: true});
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 并进另一个视角并删除（输出 18）：只改被并这一条记录，留墓碑并记 `mergedInto`，不动任何讲述。 */
export function composeMergePerspective(ctx: BeatWriteContext, fromId: string, intoId: string): BeatComposeResult {
    if (fromId === intoId) return failCompose("invalid-input", {reason: "merge-self"});
    const map = recordMapOf(ctx.view, RECORD_IDS.perspective);
    const from = map.get(fromId);
    if (from === undefined || from.deleted === true) return failCompose("not-found", {record: fromId});
    const resolvedInto = resolveRecord(map, intoId);
    if (resolvedInto.state === "deleted" || resolvedInto.record.id === fromId) {
        return failCompose("not-found", {record: intoId});
    }
    const stage = new WriteStage(ctx.view);
    const copy = stage.record(fromId)!;
    stage.putRecord(fromId, {...copy, deleted: true, mergedInto: resolvedInto.record.id});
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/* ---------- 标签（输出 21） ---------- */

export function composeCreateLabel(
    ctx: BeatWriteContext,
    cmd: {readonly id?: string; readonly name: string; readonly color?: string; readonly hidden?: boolean},
): BeatComposeResult {
    const trimmed = cmd.name.trim();
    if (trimmed === "" || trimmed.length > NAME_MAX) {
        return failCompose("invalid-input", {field: "name", max: NAME_MAX});
    }
    if (isRecordNameTaken(ctx.view, RECORD_IDS.label, trimmed)) {
        return failCompose("name-taken", {kind: "label", name: trimmed});
    }
    const existing = listLabels(ctx.view);
    const usedColors = new Set(existing.map((item) => item.data.color));
    const color = cmd.color !== undefined && cmd.color.trim() !== "" ? cmd.color.trim() : nextPaletteColor(usedColors);
    const id = cmd.id === undefined ? "tmp:label" : cmd.id.startsWith("tmp:") ? cmd.id : `tmp:${cmd.id}`;
    const data: LabelData = {name: trimmed, color, hidden: cmd.hidden === true};
    return {
        ok: true,
        createdId: id,
        puts: [{ref: {kind: "record", id}, after: {id, kind: RECORD_IDS.label, version: 1, data} satisfies PluginRecord}],
        receipt: {},
    };
}

export function composeUpdateLabel(
    ctx: BeatWriteContext,
    labelId: string,
    patch: {readonly name?: string; readonly color?: string; readonly hidden?: boolean},
): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(labelId);
    if (record === null || record.kind !== RECORD_IDS.label || record.deleted === true) {
        return failCompose("not-found", {record: labelId});
    }
    const prev = record.data as LabelData;
    let name = prev.name;
    if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (trimmed === "" || trimmed.length > NAME_MAX) return failCompose("invalid-input", {field: "name", max: NAME_MAX});
        if (isRecordNameTaken(ctx.view, RECORD_IDS.label, trimmed, labelId)) {
            return failCompose("name-taken", {kind: "label", name: trimmed});
        }
        name = trimmed;
    }
    const color = patch.color !== undefined && patch.color.trim() !== "" ? patch.color.trim() : prev.color;
    const hidden = patch.hidden ?? prev.hidden;
    stage.putRecord(labelId, {...record, data: {name, color, hidden} satisfies LabelData});
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 删标签（输出 21）：只删这条记录留墓碑，不动任何拍。 */
export function composeDeleteLabel(ctx: BeatWriteContext, labelId: string): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(labelId);
    if (record === null || record.kind !== RECORD_IDS.label || record.deleted === true) {
        return failCompose("not-found", {record: labelId});
    }
    stage.putRecord(labelId, {...record, deleted: true});
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 合并两个标签（输出 21）：只给被并标签加墓碑并记 `mergedInto`，不动任何拍。 */
export function composeMergeLabel(ctx: BeatWriteContext, fromId: string, intoId: string): BeatComposeResult {
    if (fromId === intoId) return failCompose("invalid-input", {reason: "merge-self"});
    const map = recordMapOf(ctx.view, RECORD_IDS.label);
    const from = map.get(fromId);
    if (from === undefined || from.deleted === true) return failCompose("not-found", {record: fromId});
    const resolvedInto = resolveRecord(map, intoId);
    if (resolvedInto.state === "deleted" || resolvedInto.record.id === fromId) {
        return failCompose("not-found", {record: intoId});
    }
    const stage = new WriteStage(ctx.view);
    const copy = stage.record(fromId)!;
    stage.putRecord(fromId, {...copy, deleted: true, mergedInto: resolvedInto.record.id});
    return {ok: true, puts: stage.puts(), receipt: {}};
}
