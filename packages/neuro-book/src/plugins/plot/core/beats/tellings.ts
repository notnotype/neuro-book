/**
 * 讲述的写入组合（docs/specs/plot/beats.md 输出 12–15）。
 *
 * 覆盖：讲进一章 / 再讲一次（含缺省视角、接缝清 `sceneBreak`、无先后拍经 `preview` 避开跨度排先后）、
 * 挪讲述与换视角（含一次挪多条保留段内分场标注）、不讲了（生效正文讲述拒成 `telling-written`，失联正文与细纲允许）、
 * 切换分场（只在缺省不断开处写/去 `{before: true}`）。
 */

import {resolveRecord} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mark, RelativeAt, StoryChange, StoryChangeDraft, TellingDraft} from "@notnotype/nb-canon/schema";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {effectiveTellings} from "../change-index";
import {carryOutlineNotes} from "../outline/note-writes";
import {composeCreateBeat} from "./beats";
import {beatSceneIdOf} from "./checks";
import {
    changeAtFromRevision,
    chaptersOf,
    cleanTellingMarksForWrite,
    clearTellingSceneBreak,
    failCompose,
    getChange,
    replaceMark,
    resolveLiveRecordId,
    truncateUtf16,
    WriteStage,
} from "./helpers";
import {chapterTellingsView, findOuterChain, listPerspectives, recordMapOf, sceneSpansOnLine} from "./read";
import {buildPreviewRequest, normalizePreview} from "./types";
import type {BeatComposeResult, BeatPreviewer, BeatWriteContext} from "./types";

/** 选取插入处的缺省视角（输出 13）：前一条讲述 -> 后一条讲述 -> 全书 order 最小的视角 -> null（不因退役跳过）。 */
function defaultPerspectiveForInsert(
    ctx: BeatWriteContext,
    chapterList: ReturnType<typeof chapterTellingsView>,
    insertIndex: number,
): string | null {
    const prev = insertIndex > 0 ? chapterList[insertIndex - 1] : undefined;
    if (prev?.perspectiveId !== null && prev?.perspectiveId !== undefined) return prev.perspectiveId;
    const next = chapterList[insertIndex];
    if (next?.perspectiveId !== null && next?.perspectiveId !== undefined) return next.perspectiveId;
    const all = listPerspectives(ctx.view);
    return all[0]?.id ?? null;
}

/** 计算插入到 `chapterList` 第 `insertIndex` 位应写的 `order`（靠内核 S2 顺延后面讲述）。 */
function orderForInsert(chapterList: ReturnType<typeof chapterTellingsView>, insertIndex: number): number {
    if (chapterList.length === 0) return 1;
    if (insertIndex >= chapterList.length) {
        const lastOrder = chapterList.at(-1)!.telling.order ?? chapterList.length;
        return lastOrder + 1;
    }
    const target = chapterList[Math.max(0, insertIndex)]!;
    return target.telling.order ?? Math.max(1, insertIndex + 1);
}

/**
 * 在一章末尾记一拍：新建一拍并排进这一章的细纲，合成一次写入，撤销也是一步。先后排在这一章最后一条讲述的那一拍后面；
 * 章里还没有拍时不排先后，由内核按讲述落点。视角不传时照 `composeTellInChapter` 的缺省。
 */
export function composeCreateBeatInChapter(
    ctx: BeatWriteContext,
    cmd: {readonly text: string; readonly chapter: string; readonly perspective?: string | null},
): BeatComposeResult {
    if (!chaptersOf(ctx).includes(cmd.chapter)) return failCompose("not-found", {chapter: cmd.chapter});
    const chapterList = chapterTellingsView(ctx.view, cmd.chapter);
    const last = chapterList.at(-1);
    const built = composeCreateBeat(ctx, {text: cmd.text, ...(last === undefined ? {} : {relativeTo: {beatId: last.changeId, direction: "after" as const}})});
    if (!built.ok || built.createdId === undefined) return built;
    const perspective = cmd.perspective === undefined
        ? defaultPerspectiveForInsert(ctx, chapterList, chapterList.length)
        : cmd.perspective === null ? null : resolveLiveRecordId(ctx.view, RECORD_IDS.perspective, cmd.perspective);
    const telling: TellingDraft = {
        source: "outline",
        chapter: cmd.chapter,
        order: orderForInsert(chapterList, chapterList.length),
        anchor: truncateUtf16(cmd.text.trim(), 80),
        ...(perspective === null ? {} : {marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective}]}),
    };
    return {...built, puts: built.puts.map((put) => (put.ref.id === built.createdId ? {...put, after: {...(put.after as StoryChange), told: [telling]}} : put))};
}

/** 讲进一章 / 再讲一次（输出 12、13）。 */
export async function composeTellInChapter(
    ctx: BeatWriteContext,
    cmd: {
        readonly beatId: string;
        readonly chapter: string;
        /** 插入到该章第几条讲述之前（从 0 起）；缺省排在章末。 */
        readonly insertIndex?: number;
        /** 显式视角 id（传 null 表示无视角；不传按输出 13 选缺省视角）。 */
        readonly perspective?: string | null;
        readonly anchor?: string;
    },
    preview?: BeatPreviewer,
): Promise<BeatComposeResult> {
    const {view} = ctx;
    const chapters = chaptersOf(ctx);
    if (!chapters.includes(cmd.chapter)) return failCompose("not-found", {chapter: cmd.chapter});

    const beat = getChange(view, cmd.beatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: cmd.beatId});

    const chapterList = chapterTellingsView(view, cmd.chapter);
    const insertIndex = cmd.insertIndex === undefined
        ? chapterList.length
        : Math.max(0, Math.min(chapterList.length, cmd.insertIndex));
    const order = orderForInsert(chapterList, insertIndex);

    // 视角解析（沿 mergedInto，已删丢弃）
    let perspectiveId: string | null;
    if (cmd.perspective === undefined) {
        perspectiveId = defaultPerspectiveForInsert(ctx, chapterList, insertIndex);
    } else if (cmd.perspective === null) {
        perspectiveId = null;
    } else {
        perspectiveId = resolveLiveRecordId(view, RECORD_IDS.perspective, cmd.perspective);
    }

    const tellingMarks: Mark[] = perspectiveId === null
        ? []
        : [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: perspectiveId}];

    const anchor = cmd.anchor !== undefined && cmd.anchor.trim() !== ""
        ? cmd.anchor.trim()
        : truncateUtf16(beat.text.trim() || "细纲", 80);

    const newTelling: TellingDraft = {
        source: "outline",
        chapter: cmd.chapter,
        order,
        anchor,
        ...(tellingMarks.length === 0 ? {} : {marks: tellingMarks}),
    };

    const nextAfterInsert = chapterList[insertIndex];

    const buildStage = (overrideAt?: RelativeAt) => {
        const stage = new WriteStage(view);
        const draft = stage.change(cmd.beatId)!;
        draft.told = [...draft.told, newTelling];
        if (overrideAt !== undefined) draft.at = overrideAt;
        // 接缝（输出 12）：新处紧跟在插入段后面的那一条去掉 sceneBreak 回到缺省
        if (nextAfterInsert !== undefined) {
            clearTellingSceneBreak(stage, nextAfterInsert.changeId, nextAfterInsert.telling.id);
        }
        return stage;
    };

    // 已有先后：不改先后（“再讲一次”或已排先后的拍）
    if (beat.at !== undefined) {
        return {ok: true, puts: buildStage().puts(), receipt: {}};
    }

    // 还没先后（输出 13）：
    // 1. 若属于某场且那场有跨度 -> 排在场末紧后面
    const rawSceneId = beatSceneIdOf(beat);
    const liveScene = rawSceneId === null ? null : resolveRecord(recordMapOf(view, RECORD_IDS.beatScene), rawSceneId);
    if (liveScene !== null && liveScene.state !== "deleted") {
        const span = sceneSpansOnLine(view, view.line).find((item) => item.sceneId === liveScene.record.id);
        if (span !== undefined) {
            return {ok: true, puts: buildStage({after: span.lastBeatId}).puts(), receipt: {}};
        }
    }

    // 2. 不归场（或所在场还没跨度）：用 preview 读内核首选落点；落进某场跨度时挪整串后 -> 不合法试整串前 -> 仍不合法留内核自排
    const basePuts = buildStage().puts();
    if (preview === undefined) {
        return {ok: true, puts: basePuts, receipt: {}};
    }
    const tried = normalizePreview(await preview(buildPreviewRequest(ctx, basePuts, undefined, "讲进一章")));
    if (!tried.ok) {
        return failCompose(tried.failure.code, undefined, tried.failure);
    }

    const unplaced = ((tried.revision.impact as {unplaced?: readonly {change: string; reason: string}[]}).unplaced ?? [])
        .filter((item) => item.change === cmd.beatId);
    if (unplaced.length > 0) {
        return {ok: true, puts: basePuts, receipt: {unplaced}};
    }

    const preferredKey = changeAtFromRevision(tried.revision, cmd.beatId);
    if (preferredKey === undefined) {
        return {ok: true, puts: basePuts, receipt: {}};
    }

    const spans = sceneSpansOnLine(view, view.line);
    const afterChain = findOuterChain(spans, preferredKey, "after");
    if (afterChain === null) {
        return {ok: true, puts: basePuts, receipt: {}};
    }

    // 落进某场跨度：先试整串之后
    const afterPuts = buildStage({after: afterChain.anchorBeatId}).puts();
    const afterPreview = normalizePreview(await preview(buildPreviewRequest(ctx, afterPuts, undefined, "讲进一章避场")));
    if (afterPreview.ok) {
        return {
            ok: true,
            puts: afterPuts,
            receipt: {avoidedScene: {anchor: afterChain.anchorBeatId, scene: afterChain.firstScene.sceneId, direction: "after"}},
        };
    }

    // 不合法再试整串之前
    const beforeChain = findOuterChain(spans, preferredKey, "before")!;
    const beforePuts = buildStage({before: beforeChain.anchorBeatId}).puts();
    const beforePreview = normalizePreview(await preview(buildPreviewRequest(ctx, beforePuts, undefined, "讲进一章避场")));
    if (beforePreview.ok) {
        return {
            ok: true,
            puts: beforePuts,
            receipt: {avoidedScene: {anchor: beforeChain.anchorBeatId, scene: beforeChain.firstScene.sceneId, direction: "before"}},
        };
    }

    // 仍不合法：不给 at，交由内核自排（落进跨度由检查报出）
    return {ok: true, puts: basePuts, receipt: {}};
}

/** 挪一条（或连续多条）讲述与换视角（输出 12、14）。正文讲述跨章留给内核拒成 `written-telling-moved`。 */
export function composeMoveTellings(
    ctx: BeatWriteContext,
    cmd: {
        readonly items: readonly {readonly changeId: string; readonly tellingId: string}[];
        readonly toChapter: string;
        /** 目标章里插入到第几条讲述之前（按排除本批移动项后的次序计）；缺省排在目标章末。 */
        readonly insertIndex?: number;
        /** 换视角（传 null 去掉视角；不传保持各条原视角）。 */
        readonly perspective?: string | null;
    },
): BeatComposeResult {
    const {view} = ctx;
    if (cmd.items.length === 0) return {ok: true, puts: [], receipt: {noop: true}};
    if (!chaptersOf(ctx).includes(cmd.toChapter)) return failCompose("not-found", {chapter: cmd.toChapter});

    const movingKeys = new Set(cmd.items.map((item) => `${item.changeId}:${item.tellingId}`));
    const sourceChapters = new Set<string>();
    const resolvedItems: {changeId: string; tellingId: string; oldChapter: string}[] = [];

    for (const item of cmd.items) {
        const beat = getChange(view, item.changeId);
        if (beat === null || beat.status === "undone") return failCompose("not-found", {change: item.changeId});
        const telling = beat.told.find((t) => t.id === item.tellingId);
        if (telling === undefined || telling.chapter === undefined) return failCompose("not-found", {telling: item.tellingId});
        sourceChapters.add(telling.chapter);
        resolvedItems.push({changeId: item.changeId, tellingId: item.tellingId, oldChapter: telling.chapter});
    }

    const stage = new WriteStage(view);

    // 1. 接缝清理：原处紧跟在被挪走段后面的那一条去掉 sceneBreak
    for (const chapter of sourceChapters) {
        const list = chapterTellingsView(view, chapter);
        for (let i = 0; i < list.length; i += 1) {
            const cur = list[i]!;
            if (!movingKeys.has(`${cur.changeId}:${cur.telling.id}`)) continue;
            const next = list[i + 1];
            if (next !== undefined && !movingKeys.has(`${next.changeId}:${next.telling.id}`)) {
                clearTellingSceneBreak(stage, next.changeId, next.telling.id);
            }
        }
    }

    // 2. 计算目标章插入处 order 与新处下一条接缝
    const targetAll = chapterTellingsView(view, cmd.toChapter);
    const targetRemaining = targetAll.filter((entry) => !movingKeys.has(`${entry.changeId}:${entry.telling.id}`));
    const insertIndex = cmd.insertIndex === undefined
        ? targetRemaining.length
        : Math.max(0, Math.min(targetRemaining.length, cmd.insertIndex));
    const baseOrder = orderForInsert(targetRemaining, insertIndex);
    const nextAtTarget = targetRemaining[insertIndex];
    if (nextAtTarget !== undefined) {
        clearTellingSceneBreak(stage, nextAtTarget.changeId, nextAtTarget.telling.id);
    }

    // 视角解析
    const nextPerspective = cmd.perspective === undefined
        ? undefined
        : cmd.perspective === null
            ? null
            : resolveLiveRecordId(view, RECORD_IDS.perspective, cmd.perspective);

    // 3. 更新每条讲述的 chapter、order、视角与接缝分场（第一条去 sceneBreak，其余段内保留）
    for (let i = 0; i < resolvedItems.length; i += 1) {
        const item = resolvedItems[i]!;
        const draft = stage.change(item.changeId)!;
        const idx = draft.told.findIndex((t) => t.id === item.tellingId);
        if (idx < 0) continue;
        const orig = draft.told[idx]!;
        let marks = cleanTellingMarksForWrite(view, orig.marks);
        if (i === 0) {
            marks = replaceMark(marks, MARK_IDS.sceneBreak, null);
        }
        if (nextPerspective !== undefined) {
            marks = replaceMark(
                marks,
                MARK_IDS.tellingPerspective,
                nextPerspective === null ? null : {kind: MARK_IDS.tellingPerspective, version: 1, perspective: nextPerspective},
            );
        }
        const updated: TellingDraft = {
            ...orig,
            chapter: cmd.toChapter,
            order: baseOrder + i,
        };
        if (marks.length === 0) delete updated.marks;
        else updated.marks = marks;
        draft.told = draft.told.map((t, j) => (j === idx ? updated : t));
    }

    carryOutlineNotes(view, stage);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 仅给单条讲述换视角（不挪位置；输出 14）。 */
export function composeSetTellingPerspective(
    ctx: BeatWriteContext,
    changeId: string,
    tellingId: string,
    perspectiveId: string | null,
): BeatComposeResult {
    const {view} = ctx;
    const beat = getChange(view, changeId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: changeId});
    const idx = beat.told.findIndex((t) => t.id === tellingId);
    if (idx < 0) return failCompose("not-found", {telling: tellingId});

    const resolved = perspectiveId === null ? null : resolveLiveRecordId(view, RECORD_IDS.perspective, perspectiveId);
    const stage = new WriteStage(view);
    const draft = stage.change(changeId)!;
    const orig = draft.told[idx]!;
    let marks = cleanTellingMarksForWrite(view, orig.marks);
    marks = replaceMark(
        marks,
        MARK_IDS.tellingPerspective,
        resolved === null ? null : {kind: MARK_IDS.tellingPerspective, version: 1, perspective: resolved},
    );
    const updated: TellingDraft = {...orig};
    if (marks.length === 0) delete updated.marks;
    else updated.marks = marks;
    draft.told = draft.told.map((t, j) => (j === idx ? updated : t));

    return {ok: true, puts: stage.puts(), receipt: {}};
}

/**
 * 讲述拿掉以后，引着那句话的数没有了出处：校验按原话找，找不到就整次拒掉（docs/specs/canon/revisions.md 输出 3）。数是对的、只是不讲了，
 * 依据改记成作者给的。留下的讲述里还有那句话，或还写在别的章的正文里时不改。
 */
function keepNumbers(view: CanonReadView, changeId: string, draft: StoryChangeDraft): void {
    const left = new Set(draft.told.map((telling) => telling.id));
    if (effectiveTellings(view).some((item) => item.owner.kind === "change" && item.owner.id === changeId && item.telling.source === "chapter" && item.located.kind === "found" && left.has(item.telling.id))) return;
    draft.patches = draft.patches.map((patch) => {
        const basis = patch.basis;
        return basis?.kind !== "quote" || draft.told.some((telling) => telling.quote?.includes(basis.quote) === true) ? patch : {...patch, basis: {kind: "author"}};
    });
}

/** 不讲了（输出 15）：去掉细纲或失联正文讲述；生效正文讲述拒成 `telling-written`。不改先后，清理接缝分场。 */
export function composeUntell(ctx: BeatWriteContext, changeId: string, tellingId: string): BeatComposeResult {
    const {view} = ctx;
    const beat = getChange(view, changeId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: changeId});
    const telling = beat.told.find((t) => t.id === tellingId);
    if (telling === undefined) return failCompose("not-found", {telling: tellingId});

    if (telling.source === "chapter") {
        const isEffective = effectiveTellings(view).some(
            (item) => item.owner.kind === "change" && item.owner.id === changeId && item.telling.id === tellingId && item.located.kind === "found",
        );
        if (isEffective) {
            return failCompose("telling-written", {change: changeId, telling: tellingId, chapter: telling.chapter ?? null});
        }
    }

    const stage = new WriteStage(view);
    if (telling.chapter !== undefined) {
        const list = chapterTellingsView(view, telling.chapter);
        const pos = list.findIndex((entry) => entry.changeId === changeId && entry.telling.id === tellingId);
        const next = pos >= 0 ? list[pos + 1] : undefined;
        if (next !== undefined) clearTellingSceneBreak(stage, next.changeId, next.telling.id);
    }

    const draft = stage.change(changeId)!;
    draft.told = draft.told.filter((t) => t.id !== tellingId);
    keepNumbers(view, changeId, draft);

    carryOutlineNotes(view, stage);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 切换讲述的分场（输出 12）：只在缺省不断开处写 `{before: true}`，改回缺省时去掉标注。 */
export function composeToggleSceneBreak(
    ctx: BeatWriteContext,
    chapter: string,
    changeId: string,
    tellingId: string,
    broken: boolean,
): BeatComposeResult {
    const list = chapterTellingsView(ctx.view, chapter);
    const idx = list.findIndex((entry) => entry.changeId === changeId && entry.telling.id === tellingId);
    if (idx < 0) return failCompose("not-found", {telling: tellingId});
    const item = list[idx]!;
    // 章首或本来缺省就断开的地方：标注写了也不起作用，直接 noop
    if (idx === 0 || item.defaultBreak) {
        return {ok: true, puts: [], receipt: {noop: true}};
    }

    const stage = new WriteStage(ctx.view);
    const draft = stage.change(changeId)!;
    const tIdx = draft.told.findIndex((t) => t.id === tellingId);
    if (tIdx < 0) return failCompose("not-found", {telling: tellingId});
    const orig = draft.told[tIdx]!;
    const marks = replaceMark(
        cleanTellingMarksForWrite(ctx.view, orig.marks),
        MARK_IDS.sceneBreak,
        broken ? {kind: MARK_IDS.sceneBreak, version: 1, before: true} : null,
    );
    const updated: TellingDraft = {...orig};
    if (marks.length === 0) delete updated.marks;
    else updated.marks = marks;
    draft.told = draft.told.map((t, j) => (j === tIdx ? updated : t));

    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 批量给同一张卡的几条讲述换视角（一次原子修订、一步撤销；输出 14）。 */
export function composeSetTellingsPerspective(
    ctx: BeatWriteContext,
    items: readonly {readonly changeId: string; readonly tellingId: string}[],
    perspectiveId: string | null,
): BeatComposeResult {
    if (items.length === 0) return {ok: true, puts: [], receipt: {noop: true}};
    const {view} = ctx;
    const resolved = perspectiveId === null ? null : resolveLiveRecordId(view, RECORD_IDS.perspective, perspectiveId);
    const stage = new WriteStage(view);
    for (const item of items) {
        const beat = getChange(view, item.changeId);
        if (beat === null || beat.status === "undone") return failCompose("not-found", {change: item.changeId});
        const draft = stage.change(item.changeId)!;
        const idx = draft.told.findIndex((t) => t.id === item.tellingId);
        if (idx < 0) return failCompose("not-found", {telling: item.tellingId});
        const orig = draft.told[idx]!;
        let marks = cleanTellingMarksForWrite(view, orig.marks);
        marks = replaceMark(
            marks,
            MARK_IDS.tellingPerspective,
            resolved === null ? null : {kind: MARK_IDS.tellingPerspective, version: 1, perspective: resolved},
        );
        const updated: TellingDraft = {...orig};
        if (marks.length === 0) delete updated.marks;
        else updated.marks = marks;
        draft.told = draft.told.map((t, j) => (j === idx ? updated : t));
    }
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 批量“不讲了”（整张卡一起撤回，一次原子修订；只要含生效正文讲述即整次拒成 `telling-written`）。 */
export function composeUntellMany(
    ctx: BeatWriteContext,
    items: readonly {readonly changeId: string; readonly tellingId: string}[],
): BeatComposeResult {
    if (items.length === 0) return {ok: true, puts: [], receipt: {noop: true}};
    if (items.length === 1) return composeUntell(ctx, items[0]!.changeId, items[0]!.tellingId);
    const {view} = ctx;
    const effectiveSet = new Set(
        effectiveTellings(view)
            .filter((item) => item.owner.kind === "change" && item.located.kind === "found")
            .map((item) => `${item.owner.id}:${item.telling.id}`),
    );
    const removingKeys = new Set(items.map((i) => `${i.changeId}:${i.tellingId}`));
    const chapters = new Set<string>();
    for (const item of items) {
        const beat = getChange(view, item.changeId);
        if (beat === null || beat.status === "undone") return failCompose("not-found", {change: item.changeId});
        const telling = beat.told.find((t) => t.id === item.tellingId);
        if (telling === undefined) return failCompose("not-found", {telling: item.tellingId});
        if (telling.source === "chapter" && effectiveSet.has(`${item.changeId}:${item.tellingId}`)) {
            return failCompose("telling-written", {change: item.changeId, telling: item.tellingId, chapter: telling.chapter ?? null});
        }
        if (telling.chapter !== undefined) chapters.add(telling.chapter);
    }

    const stage = new WriteStage(view);
    for (const ch of chapters) {
        const list = chapterTellingsView(view, ch);
        for (let i = 0; i < list.length; i += 1) {
            const cur = list[i]!;
            if (!removingKeys.has(`${cur.changeId}:${cur.telling.id}`)) continue;
            const next = list[i + 1];
            if (next !== undefined && !removingKeys.has(`${next.changeId}:${next.telling.id}`)) {
                clearTellingSceneBreak(stage, next.changeId, next.telling.id);
            }
        }
    }
    for (const item of items) {
        const draft = stage.change(item.changeId)!;
        draft.told = draft.told.filter((t) => t.id !== item.tellingId);
        keepNumbers(view, item.changeId, draft);
    }
    carryOutlineNotes(view, stage);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 批量再讲一次（整张卡一次原子复制进目标章，不改先后；输出 12、13）。 */
export function composeRetellMany(
    ctx: BeatWriteContext,
    cmd: {
        readonly items: readonly {readonly changeId: string; readonly perspectiveId?: string | null}[];
        readonly chapter: string;
        readonly insertIndex?: number;
        readonly perspective?: string | null;
    },
): BeatComposeResult {
    const {view} = ctx;
    if (cmd.items.length === 0) return {ok: true, puts: [], receipt: {noop: true}};
    if (!chaptersOf(ctx).includes(cmd.chapter)) return failCompose("not-found", {chapter: cmd.chapter});

    const chapterList = chapterTellingsView(view, cmd.chapter);
    const insertIndex = cmd.insertIndex === undefined
        ? chapterList.length
        : Math.max(0, Math.min(chapterList.length, cmd.insertIndex));
    const baseOrder = orderForInsert(chapterList, insertIndex);
    const nextAfterInsert = chapterList[insertIndex];

    const overridePov = cmd.perspective === undefined
        ? undefined
        : cmd.perspective === null
            ? null
            : resolveLiveRecordId(view, RECORD_IDS.perspective, cmd.perspective);

    const stage = new WriteStage(view);
    if (nextAfterInsert !== undefined) {
        clearTellingSceneBreak(stage, nextAfterInsert.changeId, nextAfterInsert.telling.id);
    }

    for (let i = 0; i < cmd.items.length; i += 1) {
        const item = cmd.items[i]!;
        const beat = getChange(view, item.changeId);
        if (beat === null || beat.status === "undone") return failCompose("not-found", {change: item.changeId});
        const povId = overridePov !== undefined
            ? overridePov
            : item.perspectiveId
                ? resolveLiveRecordId(view, RECORD_IDS.perspective, item.perspectiveId)
                : defaultPerspectiveForInsert(ctx, chapterList, insertIndex);
        const marks: Mark[] = povId === null ? [] : [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: povId}];
        const draft = stage.change(item.changeId)!;
        draft.told = [
            ...draft.told,
            {
                source: "outline",
                chapter: cmd.chapter,
                order: baseOrder + i,
                anchor: truncateUtf16(beat.text.trim() || "细纲", 80),
                ...(marks.length === 0 ? {} : {marks}),
            },
        ];
    }
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/**
 * 删章前的世界侧清理（docs/specs/plot/beats.md 输出 17、验收 6、验收 9）：
 * - 只要该章存在任一条生效的正文讲述（`source === "chapter"` 且 `located.kind === "found"`），拒收 `chapter-not-empty`；
 * - 否则在同一次原子修订里移除该章上全部细纲讲述与失联的正文讲述（不改拍的先后 `at`）；
 * - 若该章在世界里本来就没有讲述，返回 `noop: true`（调用方跳过世界写入，直接删除活页夹中的章）。
 */
export function composeClearChapterTellings(ctx: BeatWriteContext, chapter: string): BeatComposeResult {
    const {view} = ctx;
    const effectiveSet = new Set(
        effectiveTellings(view)
            .filter((item) => item.owner.kind === "change" && item.located.kind === "found")
            .map((item) => `${item.owner.id}:${item.telling.id}`),
    );

    const removals = new Map<string, Set<string>>();
    for (const change of view.allChanges()) {
        if (change.status === "undone") continue;
        for (const t of change.told) {
            if (t.edge !== undefined || t.chapter !== chapter) continue;
            if (t.source !== "chapter" && t.source !== "outline") continue;
            if (t.source === "chapter" && effectiveSet.has(`${change.id}:${t.id}`)) {
                return failCompose("chapter-not-empty", {chapter, reason: "has-written-telling", change: change.id, telling: t.id});
            }
            let set = removals.get(change.id);
            if (set === undefined) {
                set = new Set();
                removals.set(change.id, set);
            }
            set.add(t.id);
        }
    }

    if (removals.size === 0) {
        return {ok: true, puts: [], receipt: {noop: true}};
    }

    const stage = new WriteStage(view);
    for (const [changeId, removeIds] of removals) {
        const draft = stage.change(changeId);
        if (draft === null) continue;
        draft.told = draft.told.filter((t) => t.id === undefined || !removeIds.has(t.id));
        keepNumbers(view, changeId, draft);
    }

    carryOutlineNotes(view, stage);
    return {ok: true, puts: stage.puts(), receipt: {}};
}
