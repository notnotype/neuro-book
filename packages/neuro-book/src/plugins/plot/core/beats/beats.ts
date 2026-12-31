/**
 * 拍的写入组合（docs/specs/plot/beats.md 输出 2–8、11、21、23）。
 *
 * 所有函数只读 `CanonReadView` 与输入命令，产出 `{puts, adjust?, receipt}` 或拒收码，不做任何持久化或网络 I/O。
 */

import {changeLine, MAIN_LINE, resolveRecord, sameJson, timeGroups} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mark, Patch, PluginRecord, RelativeAt, StoryChange, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {carryOutlineNotes} from "../outline/note-writes";
import {beatSceneIdOf, discardedBeatIds} from "./checks";
import {
    applyLeaveScenes,
    applyLeaveSimultaneous,
    causalClosure,
    changeAtFromRevision,
    cleanBeatMarksForWrite,
    cleanLabelIdsForWrite,
    cleanPlaceForWrite,
    clone,
    crossedForkCuts,
    failCompose,
    getChange,
    isForkAnchorBeat,
    isLiveEntry,
    isRecordNameTaken,
    isSimultaneousStatement,
    lineCutKey,
    lineForNewBeat,
    liveViewBeats,
    nextPaletteColor,
    orderBlockedBy,
    ordinaryNeighbors,
    replaceMark,
    resolveAvoidingScene,
    setDraftMarks,
    simultaneousStatement,
    truncateUtf16,
    WriteStage,
} from "./helpers";
import {compareBeats, findOuterChain, listLabels, rawBeatLabelIdsOf, recordMapOf, sceneSpansOnLine, writtenBeatIdSet} from "./read";
import type {SceneSpan} from "./read";
import {buildPreviewRequest, normalizePreview} from "./types";
import type {
    BeatComposeOk,
    BeatComposeResult,
    BeatPlace,
    BeatPreviewer,
    BeatReceipt,
    BeatStatement,
    BeatWriteContext,
    NormalizedPreview,
} from "./types";

const MAX_ADJUST_ROUNDS = 16;

/* ---------- 输出 2：新建一拍 ---------- */

export interface CreateBeatCommand {
    /** 临时 id 后缀或完整 `tmp:...`；缺省 `tmp:beat`。 */
    readonly id?: string;
    readonly text: string;
    readonly description?: string;
    readonly certainty?: "settled" | "idea";
    readonly booked?: boolean;
    readonly standalone?: boolean;
    readonly nature?: "event" | "narration";
    /** 相对位置；不给则无先后。 */
    readonly at?: RelativeAt;
    /** 若是紧接在某拍前/后建拍且不进它的场（另起一场 / 避开跨度），写明参照拍与方向。 */
    readonly relativeTo?: {readonly beatId: string; readonly direction: "after" | "before"; readonly joinScene?: boolean};
    readonly causedBy?: readonly {readonly change: string; readonly note?: string}[];
    readonly place?: BeatPlace;
    readonly labels?: readonly string[];
    readonly opening?: boolean;
    readonly ending?: boolean;
    readonly cast?: StoryChangeDraft["cast"];
    readonly involves?: readonly string[];
}

/** 一拍的一句话最多多少 UTF-16 码元；输入框的上限也用它。 */
export const BEAT_TEXT_MAX = 200;

export function composeCreateBeat(ctx: BeatWriteContext, cmd: CreateBeatCommand): BeatComposeResult {
    const trimmed = cmd.text.trim();
    if (trimmed === "") {
        return {ok: true, puts: [], receipt: {noop: true}};
    }
    if (trimmed.length > BEAT_TEXT_MAX) {
        return failCompose("invalid-input", {field: "text", max: BEAT_TEXT_MAX});
    }
    if (cmd.description !== undefined && cmd.description.length > 20_000) {
        return failCompose("invalid-input", {field: "description", max: 20_000});
    }

    const {view} = ctx;
    const id = cmd.id === undefined ? "tmp:beat" : cmd.id.startsWith("tmp:") ? cmd.id : `tmp:${cmd.id}`;
    const by = ctx.by ?? {kind: "author"};

    let anchorBeat: StoryChange | null = null;
    let relation: "after" | "before" | "none" = "none";
    let at: RelativeAt | undefined = cmd.at;
    let sceneToJoin: string | null = null;
    let avoidedScene: BeatReceipt["avoidedScene"];

    if (cmd.relativeTo !== undefined) {
        anchorBeat = getChange(view, cmd.relativeTo.beatId);
        if (anchorBeat === null || anchorBeat.status === "undone") {
            return failCompose("not-found", {change: cmd.relativeTo.beatId});
        }
        relation = cmd.relativeTo.direction;
        if (anchorBeat.at !== undefined) {
            if (cmd.relativeTo.joinScene === true) {
                const anchorScene = beatSceneIdOf(anchorBeat);
                const liveScene = anchorScene === null ? null : resolveRecord(recordMapOf(view, RECORD_IDS.beatScene), anchorScene);
                if (liveScene !== null && liveScene.state !== "deleted") sceneToJoin = liveScene.record.id;
                at = cmd.relativeTo.direction === "after" ? {after: anchorBeat.id} : {before: anchorBeat.id};
            } else {
                const resolved = resolveAvoidingScene(view, anchorBeat, cmd.relativeTo.direction);
                at = cmd.relativeTo.direction === "after" ? {after: resolved.anchorId} : {before: resolved.anchorId};
                if (resolved.avoidedScene !== undefined) avoidedScene = resolved.avoidedScene;
            }
        }
    } else if (cmd.at !== undefined && ("after" in cmd.at || "before" in cmd.at)) {
        const refId = "after" in cmd.at ? cmd.at.after : cmd.at.before;
        const dir = "after" in cmd.at ? "after" : "before";
        const refBeat = getChange(view, refId);
        if (refBeat !== null) {
            anchorBeat = refBeat;
            relation = dir;
            if (refBeat.at !== undefined) {
                const resolved = resolveAvoidingScene(view, refBeat, dir);
                at = dir === "after" ? {after: resolved.anchorId} : {before: resolved.anchorId};
                if (resolved.avoidedScene !== undefined) avoidedScene = resolved.avoidedScene;
            }
        }
    }

    const line = lineForNewBeat(view, anchorBeat, relation);

    // 若给了前因，校验避开整串后的落点有没有越过普通前因（输出 2）。
    if (at !== undefined && cmd.causedBy !== undefined && cmd.causedBy.length > 0) {
        const causeBeats = cmd.causedBy
            .map((item) => getChange(view, item.change))
            .filter((item): item is StoryChange => item !== null && item.status !== "undone" && changeLine(item) === line);
        const placement =
            "edge" in at ? {kind: "edge" as const, edge: at.edge}
            : "after" in at ? {kind: "after" as const, key: getChange(view, at.after)?.at ?? ""}
            : {kind: "before" as const, key: getChange(view, at.before)?.at ?? ""};
        if (placement.kind === "edge" || placement.key !== "") {
            const blocked = orderBlockedBy(causeBeats, [], placement, []);
            if (blocked !== null) return failCompose("order-blocked", {blockedBy: blocked});
        }
    }

    // 检查标签是否存在且未删除（输出 21）
    const marks: Mark[] = [];
    if (sceneToJoin !== null) marks.push({kind: MARK_IDS.inScene, version: 1, scene: sceneToJoin});
    if (cmd.place !== undefined) {
        const cleaned = cleanPlaceForWrite(view, cmd.place);
        if (cleaned !== null) marks.push({kind: MARK_IDS.where, version: 1, ...cleaned});
    }
    if (cmd.labels !== undefined && cmd.labels.length > 0) {
        const checked = validateLabelsForWrite(view, cmd.labels);
        if (!checked.ok) return checked;
        if (checked.labels.length > 0) marks.push({kind: MARK_IDS.labels, version: 1, labels: checked.labels});
    }
    if (cmd.opening === true) marks.push({kind: MARK_IDS.opening, version: 1});
    if (cmd.ending === true) marks.push({kind: MARK_IDS.ending, version: 1});

    const draft: StoryChangeDraft = {
        id,
        text: trimmed,
        ...(cmd.description === undefined || cmd.description === "" ? {} : {description: cmd.description}),
        ...(cmd.certainty === "idea" ? {certainty: "idea" as const} : {}),
        ...(cmd.booked === true ? {booked: true as const} : {}),
        ...(cmd.standalone === true ? {standalone: true} : {}),
        ...(cmd.nature === "narration" ? {nature: "narration" as const} : {}),
        ...(line === MAIN_LINE ? {} : {line}),
        ...(at === undefined ? {} : {at}),
        ...(cmd.causedBy === undefined || cmd.causedBy.length === 0 ? {} : {causedBy: cmd.causedBy.map((item) => ({change: item.change, ...(item.note === undefined ? {} : {note: item.note})}))}),
        ...(cmd.cast === undefined ? {} : {cast: [...cmd.cast]}),
        ...(marks.length === 0 ? {} : {marks}),
        told: [],
        involves: [...(cmd.involves ?? [])],
        patches: [],
        status: "active",
        by,
    };

    return {
        ok: true,
        createdId: id,
        puts: [{ref: {kind: "change", id}, after: draft}],
        receipt: {...(avoidedScene === undefined ? {} : {avoidedScene})},
    };
}

/* ---------- 输出 3、4、11、21：确定度、已记账、日常/开端/结尾、地点、标签 ---------- */

export function composeSetBeatCertainty(ctx: BeatWriteContext, beatId: string, certainty: "settled" | "idea"): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    if (certainty === "idea") draft.certainty = "idea";
    else delete draft.certainty;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

export function composeSetBeatBooked(ctx: BeatWriteContext, beatId: string, booked: boolean): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    if (booked) draft.booked = true;
    else delete draft.booked;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

export function composeSetBeatFlags(
    ctx: BeatWriteContext,
    beatId: string,
    flags: {readonly standalone?: boolean; readonly opening?: boolean; readonly ending?: boolean},
): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    if (flags.standalone !== undefined) {
        if (flags.standalone) draft.standalone = true;
        else delete draft.standalone;
    }
    let marks = [...(draft.marks ?? [])];
    if (flags.opening !== undefined) {
        marks = replaceMark(marks, MARK_IDS.opening, flags.opening ? {kind: MARK_IDS.opening, version: 1} : null);
    }
    if (flags.ending !== undefined) {
        marks = replaceMark(marks, MARK_IDS.ending, flags.ending ? {kind: MARK_IDS.ending, version: 1} : null);
    }
    setDraftMarks(draft, marks);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

export function composeSetBeatPlace(ctx: BeatWriteContext, beatId: string, place: BeatPlace | null): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    const cleaned = cleanPlaceForWrite(ctx.view, place);
    const marks = replaceMark(draft.marks, MARK_IDS.where, cleaned === null ? null : {kind: MARK_IDS.where, version: 1, ...cleaned});
    setDraftMarks(draft, marks);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 校验显式写入拍的标签列表（输出 21：不存在或已删除含已并进别处时拒成 `label-unknown`）。 */
function validateLabelsForWrite(view: CanonReadView, labelIds: readonly string[]): {readonly ok: true; readonly labels: string[]} | ReturnType<typeof failCompose> {
    const map = recordMapOf(view, RECORD_IDS.label);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of labelIds) {
        const raw = map.get(id);
        if (raw === undefined || raw.deleted === true) {
            return failCompose("label-unknown", {label: id});
        }
        if (!seen.has(raw.id)) {
            seen.add(raw.id);
            out.push(raw.id);
        }
    }
    return {ok: true, labels: out};
}

export function composeSetBeatLabels(ctx: BeatWriteContext, beatId: string, labelIds: readonly string[]): BeatComposeResult {
    const checked = validateLabelsForWrite(ctx.view, labelIds);
    if (!checked.ok) return checked;
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    const marks = replaceMark(draft.marks, MARK_IDS.labels, checked.labels.length === 0 ? null : {kind: MARK_IDS.labels, version: 1, labels: checked.labels});
    setDraftMarks(draft, marks);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 改一拍的一句话（1 到 200 UTF-16 码元；空串拒收）。 */
export function composeSetBeatText(ctx: BeatWriteContext, beatId: string, text: string): BeatComposeResult {
    const trimmed = text.trim();
    if (trimmed === "" || trimmed.length > BEAT_TEXT_MAX) {
        return failCompose("invalid-input", {field: "text", max: BEAT_TEXT_MAX});
    }
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    if (draft.text === trimmed) return {ok: true, puts: [], receipt: {noop: true}};
    draft.text = trimmed;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 改一拍的描述（可空，不超过 20 000 UTF-16 码元）。 */
export function composeSetBeatDescription(ctx: BeatWriteContext, beatId: string, description: string): BeatComposeResult {
    if (description.length > 20_000) {
        return failCompose("invalid-input", {field: "description", max: 20_000});
    }
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    const next = description.trim() === "" ? undefined : description;
    if (draft.description === next) return {ok: true, puts: [], receipt: {noop: true}};
    if (next === undefined) delete draft.description;
    else draft.description = next;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 改一拍的参与者。 */
export function composeSetBeatCast(ctx: BeatWriteContext, beatId: string, cast: NonNullable<StoryChangeDraft["cast"]>): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    if (cast.length === 0) delete draft.cast;
    else draft.cast = clone([...cast]);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/**
 * 改一拍的非“同时”时间说法（plot.beat-editor 输出 8）：默认保留已有的“同时”说法以免误拆同时组。
 */
export function composeSetBeatWhen(
    ctx: BeatWriteContext,
    beatId: string,
    ownStatements: readonly BeatStatement[],
    options: {readonly keepSimultaneous?: boolean} = {},
): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    const keepSim = options.keepSimultaneous !== false;
    const existingSim = keepSim ? (draft.when ?? []).filter((stmt) => isSimultaneousStatement(stmt)) : [];
    const merged = [...existingSim, ...ownStatements.map((stmt) => clone(stmt))];
    if (merged.length === 0) delete draft.when;
    else draft.when = merged;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 改一拍的设定变化补丁列表（plot.beat-editor 输出 6）。 */
export function composeSetBeatPatches(ctx: BeatWriteContext, beatId: string, patches: readonly Patch[]): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(beatId);
    if (draft === null) return failCompose("not-found", {change: beatId});
    draft.patches = clone([...patches]);
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 一次写入新建标签并加到这一拍上（plot.beat-editor 输出 13：撤销一次两样都回去）。 */
export function composeCreateLabelAndAttach(
    ctx: BeatWriteContext,
    beatId: string,
    name: string,
    options: {readonly id?: string; readonly color?: string} = {},
): BeatComposeResult {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed.length > 100) {
        return failCompose("invalid-input", {field: "name", max: 100});
    }
    if (isRecordNameTaken(ctx.view, RECORD_IDS.label, trimmed)) {
        return failCompose("name-taken", {kind: "label", name: trimmed});
    }
    const stored = getChange(ctx.view, beatId);
    if (stored === null) return failCompose("not-found", {change: beatId});
    const currentLabels = cleanLabelIdsForWrite(ctx.view, rawBeatLabelIdsOf(stored));
    if (currentLabels.length >= 20) {
        return failCompose("invalid-input", {field: "labels", max: 20});
    }
    const usedColors = new Set(listLabels(ctx.view).map((item) => item.data.color));
    const color = options.color !== undefined && options.color.trim() !== "" ? options.color.trim() : nextPaletteColor(usedColors);
    const labelId = options.id === undefined ? "tmp:label" : options.id.startsWith("tmp:") ? options.id : `tmp:${options.id}`;
    const labelRecord: PluginRecord = {
        id: labelId,
        kind: RECORD_IDS.label,
        version: 1,
        data: {name: trimmed, color, hidden: false},
    };
    const stage = new WriteStage(ctx.view);
    stage.putRecord(labelId, labelRecord);
    const draft = stage.change(beatId)!;
    setDraftMarks(draft, replaceMark(draft.marks, MARK_IDS.labels, {kind: MARK_IDS.labels, version: 1, labels: [...currentLabels, labelId]}));
    return {ok: true, createdId: labelId, puts: stage.puts(), receipt: {}};
}

/* ---------- 输出 5：删一拍 ---------- */

export function composeDeleteBeat(ctx: BeatWriteContext, beatId: string): BeatComposeResult {
    const {view} = ctx;
    const beat = getChange(view, beatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: beatId});

    // 1. 切口、触发处或结束点：拒收 fork-beat
    if (isForkAnchorBeat(view, beatId)) {
        return failCompose("fork-beat", {change: beatId});
    }

    // 2. 有写了的正文讲述：拒收 beat-written（带章序最早的那一章）
    const written = writtenBeatIdSet(view);
    if (written.has(beatId)) {
        const chapterOrder = new Map(view.chapters.map((chapter, index) => [chapter, index] as const));
        const writtenChapters = beat.told
            .filter((telling) => telling.source === "chapter" && telling.chapter !== undefined)
            .map((telling) => telling.chapter!)
            .sort((a, b) => (chapterOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (chapterOrder.get(b) ?? Number.MAX_SAFE_INTEGER));
        return failCompose("beat-written", {change: beatId, chapter: writtenChapters[0] ?? null});
    }

    // 3. 已定或被取代决策选中那一组里的拍：拒收 decision-beat
    for (const decision of view.decisions()) {
        if ((decision.status === "decided" || decision.status === "superseded") && decision.groups !== undefined && decision.chosen !== undefined) {
            const chosenGroup = decision.groups.find((group) => group.id === decision.chosen);
            if (chosenGroup?.changes.includes(beatId) === true) {
                return failCompose("decision-beat", {change: beatId, decision: decision.id});
            }
        }
    }

    const stage = new WriteStage(view);
    const draft = stage.change(beatId)!;
    draft.status = "undone";
    draft.undoneReason = "作者删掉";

    // 同步散场与离场（输出 5、9）
    const leaving = new Set([beatId]);
    const {leftScenes, dissolvedScenes} = applyLeaveScenes(view, stage, leaving, {alsoRemovedBeatIds: leaving});

    // 同步退同时组（输出 5、8）
    const simultaneous = applyLeaveSimultaneous(view, stage, leaving);

    // 若在待定决策某一组里，从那一组去掉；组空了去掉那一组（输出 5）
    for (const decision of view.decisions({status: "pending"})) {
        if (decision.groups === undefined) continue;
        if (!decision.groups.some((group) => group.changes.includes(beatId))) continue;
        const copy = stage.decision(decision.id)!;
        const nextGroups = (copy.groups ?? [])
            .map((group) => ({...group, changes: group.changes.filter((id) => id !== beatId)}))
            .filter((group) => group.changes.length > 0);
        if (nextGroups.length === 0) delete copy.groups;
        else copy.groups = nextGroups;
    }

    carryOutlineNotes(view, stage);
    return {
        ok: true,
        puts: stage.puts(),
        receipt: {
            ...(leftScenes.length === 0 ? {} : {leftScenes}),
            ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
            ...(simultaneous.length === 0 ? {} : {simultaneous}),
        },
    };
}

/* ---------- 输出 6：前因、“为什么”与接前因并调整（共用多轮 preview 循环） ---------- */

interface CausalInvertedDetail {
    readonly inversions?: readonly {readonly cause: string; readonly effect: string}[];
    readonly moves?: readonly string[];
}

function extractCausalMoves(failure: {readonly code: string; readonly [key: string]: unknown}): {readonly moves: string[]} | null {
    if (failure.code === "adjust-mismatch" && Array.isArray(failure.moves)) {
        return {moves: (failure.moves as unknown[]).filter((item): item is string => typeof item === "string")};
    }
    if (failure.code !== "validation-failed" || !Array.isArray(failure.problems)) return null;
    const problems = failure.problems as Array<{code?: string; reason?: string; detail?: CausalInvertedDetail}>;
    if (problems.some((problem) => problem.code !== "causal-inverted" || problem.reason === "fork-anchor")) return null;
    const detail = problems.find((problem) => problem.detail?.moves !== undefined)?.detail;
    if (detail?.moves === undefined || detail.moves.length === 0) return null;
    return {moves: [...detail.moves]};
}

/** 从成功预览的 `revision` 提取各拍的最终先后键与内核挪动列表。 */
function extractFinalKeys(view: CanonReadView, preview: Extract<NormalizedPreview, {ok: true}>): {
    readonly finalKeys: Map<string, string>;
    readonly moved: {readonly change: string; readonly from?: string; readonly to: string}[];
} {
    const finalKeys = new Map<string, string>();
    for (const beat of view.allChanges()) {
        if (beat.at !== undefined) finalKeys.set(beat.id, beat.at);
    }
    for (const op of preview.revision.ops) {
        if (op.kind === "chapters" || op.ref.kind !== "change") continue;
        const at = changeAtFromRevision(preview.revision, op.ref.id);
        if (at !== undefined) finalKeys.set(op.ref.id, at);
    }
    const impact = preview.revision.impact as {
        moved?: readonly {change: string; from?: string; to: string}[];
        rekeyed?: readonly {id: string; from?: string; to: string}[];
    };
    for (const item of impact.moved ?? []) finalKeys.set(item.change, item.to);
    for (const item of impact.rekeyed ?? []) finalKeys.set(item.id, item.to);
    const moved = (impact.moved ?? []).map((item) => ({
        change: item.change,
        ...(item.from === undefined ? {} : {from: item.from}),
        to: finalKeys.get(item.change) ?? item.to,
    }));
    return {finalKeys, moved};
}

/** 用预览后的先后键与当前离场/散场状态重新计算线上各场的跨度。 */
function recomputeSpansAfterPreview(
    view: CanonReadView,
    finalKeys: ReadonlyMap<string, string>,
    leftSceneByBeat: ReadonlyMap<string, string>,
    dissolvedScenes: ReadonlySet<string>,
    explicitSceneOverride?: ReadonlyMap<string, string | null>,
): SceneSpan[] {
    const discarded = discardedBeatIds(view);
    const liveScenes = view.records(RECORD_IDS.beatScene, false).filter((record) => !dissolvedScenes.has(record.id));
    const liveIds = new Set(liveScenes.map((record) => record.id));
    const byScene = new Map<string, StoryChange[]>();
    for (const beat of view.changes({inView: view.line, discarded: false})) {
        if (beat.status === "undone" || discarded.has(beat.id)) continue;
        let sceneId = beatSceneIdOf(beat);
        if (explicitSceneOverride?.has(beat.id) === true) sceneId = explicitSceneOverride.get(beat.id) ?? null;
        if (leftSceneByBeat.has(beat.id)) sceneId = null;
        if (sceneId === null || !liveIds.has(sceneId)) continue;
        const nextAt = finalKeys.get(beat.id) ?? beat.at;
        const projected: StoryChange = nextAt === undefined ? beat : {...beat, at: nextAt};
        const list = byScene.get(sceneId);
        if (list === undefined) byScene.set(sceneId, [projected]);
        else list.push(projected);
    }
    const spans: SceneSpan[] = [];
    for (const record of liveScenes) {
        const members = (byScene.get(record.id) ?? []).sort(compareBeats);
        const ordered = members.filter((beat) => beat.at !== undefined);
        if (ordered.length === 0) continue;
        const data = record.data as {title: string; place?: BeatPlace};
        spans.push({
            sceneId: record.id,
            title: data.title,
            ...(data.place === undefined ? {} : {place: data.place}),
            line: changeLine(members[0]!),
            members,
            ordered,
            minAt: ordered[0]!.at!,
            maxAt: ordered.at(-1)!.at!,
            firstBeatId: ordered[0]!.id,
            lastBeatId: ordered.at(-1)!.id,
        });
    }
    return spans;
}

/**
 * 输出 6 / 输出 9 共用的“接前因并调整”多轮预览循环：
 * 1. 先不带 `adjust` 预览；无倒置则直接返回；
 * 2. 遇到倒置取出 `moves`，带 `adjust` 预览出成功结果取最终先后键；
 * 3. 检查挪动拍中部分离场的一场戏与落进别场跨度的拍，补 `inScene` 移除、散场与 `adjust.follow`；
 * 4. 重复预览直到不再新增离场、散场或更靠后的 `follow`。
 */
export async function resolveCausalAdjustLoop(
    ctx: BeatWriteContext,
    buildBaseStage: () => WriteStage,
    preview: BeatPreviewer,
    options: {
        readonly title?: string;
        readonly baseReceipt?: BeatReceipt;
        readonly explicitSceneOverride?: ReadonlyMap<string, string | null>;
    } = {},
): Promise<BeatComposeResult> {
    const {view} = ctx;
    const initialStage = buildBaseStage();
    const initialPuts = initialStage.puts();
    const first = normalizePreview(await preview(buildPreviewRequest(ctx, initialPuts, undefined, options.title ?? "接前因")));
    if (first.ok) {
        return {ok: true, puts: initialPuts, receipt: options.baseReceipt ?? {}};
    }
    const extracted = extractCausalMoves(first.failure);
    if (extracted === null) {
        return failCompose(first.failure.code, undefined, first.failure);
    }

    let moves = extracted.moves;
    const leftSceneByBeat = new Map<string, string>();
    const dissolvedSet = new Set<string>();
    let follow: {after: string; changes: string[]}[] = [];

    for (let round = 0; round < MAX_ADJUST_ROUNDS; round += 1) {
        const stage = buildBaseStage();
        const leaving = new Set(leftSceneByBeat.keys());
        const sceneResult = leaving.size > 0 ? applyLeaveScenes(view, stage, leaving) : {leftScenes: [], dissolvedScenes: []};
        for (const id of sceneResult.dissolvedScenes) dissolvedSet.add(id);

        const puts = stage.puts();
        const adjust: NonNullable<WriteRequest["adjust"]> = {
            moves,
            ...(follow.length === 0 ? {} : {follow}),
        };
        const tried = normalizePreview(await preview(buildPreviewRequest(ctx, puts, adjust, options.title ?? "接前因并调整")));
        if (!tried.ok) {
            const retried = extractCausalMoves(tried.failure);
            if (retried !== null) {
                moves = retried.moves;
                continue;
            }
            return failCompose(tried.failure.code, undefined, tried.failure);
        }

        // 成功预览：取所有被挪拍的最终先后键
        const {finalKeys, moved} = extractFinalKeys(view, tried);
        const movedIds = new Set<string>([...moves, ...moved.map((item) => item.change)]);
        const spans = recomputeSpansAfterPreview(view, finalKeys, leftSceneByBeat, dissolvedSet, options.explicitSceneOverride);

        let changedThisRound = false;

        // (i) 挪的拍里有一场戏的成员、而这一场别的成员没挪时，挪的拍离场
        for (const span of spans) {
            const inMoved = span.members.filter((member) => movedIds.has(member.id));
            if (inMoved.length === 0 || inMoved.length === span.members.length) continue;
            for (const member of inMoved) {
                if (!leftSceneByBeat.has(member.id)) {
                    leftSceneByBeat.set(member.id, span.sceneId);
                    changedThisRound = true;
                }
            }
        }

        // 如果有新离场，用更新后的跨度再判 (ii)
        const spansAfterLeave = changedThisRound
            ? recomputeSpansAfterPreview(view, finalKeys, leftSceneByBeat, dissolvedSet, options.explicitSceneOverride)
            : spans;

        // (ii) 挪过来的拍（含刚离场的）落进某一场的跨度、又不是那一场的成员时，整体追加挪到整串之后
        const orderedMoved = [...movedIds]
            .map((id) => ({id, key: finalKeys.get(id)}))
            .filter((item): item is {id: string; key: string} => item.key !== undefined)
            .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id.localeCompare(b.id)));

        const pendingFollow = new Map<string, string[]>();
        for (const item of orderedMoved) {
            const ownScene = leftSceneByBeat.has(item.id)
                ? null
                : (options.explicitSceneOverride?.has(item.id) === true
                    ? (options.explicitSceneOverride.get(item.id) ?? null)
                    : beatSceneIdOf(getChange(view, item.id)!));
            const exclude = ownScene === null ? new Set<string>() : new Set([ownScene]);
            const chain = findOuterChain(spansAfterLeave, item.key, "after", exclude);
            if (chain === null) continue;
            const list = pendingFollow.get(chain.anchorBeatId);
            if (list === undefined) pendingFollow.set(chain.anchorBeatId, [item.id]);
            else if (!list.includes(item.id)) list.push(item.id);
        }

        if (pendingFollow.size > 0) {
            // 如果同一组拍已排过 follow，且这次整串更靠后，更新它的 after；否则追加新项。
            const nextFollow: {after: string; changes: string[]}[] = [];
            const reassigned = new Set<string>();
            for (const list of pendingFollow.values()) for (const id of list) reassigned.add(id);
            for (const existing of follow) {
                const kept = existing.changes.filter((id) => !reassigned.has(id));
                if (kept.length > 0) nextFollow.push({after: existing.after, changes: kept});
            }
            for (const [after, changes] of pendingFollow) {
                // 避免原地重复 follow（若与上一轮完全相同则不再触发新一轮）
                nextFollow.push({after, changes});
            }
            if (JSON.stringify(nextFollow) !== JSON.stringify(follow)) {
                follow = nextFollow;
                changedThisRound = true;
            }
        }

        if (!changedThisRound) {
            const leftScenes = [...leftSceneByBeat.entries()].map(([change, scene]) => ({change, scene}));
            const dissolvedScenes = [...dissolvedSet];
            return {
                ok: true,
                puts,
                adjust,
                receipt: {
                    ...(options.baseReceipt ?? {}),
                    ...(moved.length === 0 ? {} : {moved}),
                    ...(leftScenes.length === 0 ? {} : {leftScenes}),
                    ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
                },
            };
        }
    }

    return failCompose("invalid-input", {reason: "adjust-loop-limit"});
}

/** 接前因并调整（输出 6）。 */
export async function composeAddCause(
    ctx: BeatWriteContext,
    cmd: {readonly effectId: string; readonly causeId: string; readonly note?: string},
    preview: BeatPreviewer,
): Promise<BeatComposeResult> {
    if (cmd.note !== undefined && cmd.note.length > 1000) {
        return failCompose("invalid-input", {field: "note", max: 1000});
    }
    const effect = getChange(ctx.view, cmd.effectId);
    if (effect === null || effect.status === "undone") return failCompose("not-found", {change: cmd.effectId});

    return resolveCausalAdjustLoop(
        ctx,
        () => {
            const stage = new WriteStage(ctx.view);
            const draft = stage.change(cmd.effectId)!;
            const prev = draft.causedBy ?? [];
            draft.causedBy = [...prev, {change: cmd.causeId, ...(cmd.note === undefined || cmd.note === "" ? {} : {note: cmd.note})}];
            return stage;
        },
        preview,
        {title: "接前因"},
    );
}

/** 解除一条前因（输出 6）。 */
export function composeRemoveCause(ctx: BeatWriteContext, effectId: string, causeId: string): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(effectId);
    if (draft === null) return failCompose("not-found", {change: effectId});
    const next = (draft.causedBy ?? []).filter((item) => item.change !== causeId);
    if (next.length === 0) delete draft.causedBy;
    else draft.causedBy = next;
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 修改某条前因的“为什么”（输出 6）。 */
export function composeSetCauseNote(ctx: BeatWriteContext, effectId: string, causeId: string, note: string | null): BeatComposeResult {
    if (note !== null && note.length > 1000) return failCompose("invalid-input", {field: "note", max: 1000});
    const stage = new WriteStage(ctx.view);
    const draft = stage.change(effectId);
    if (draft === null) return failCompose("not-found", {change: effectId});
    const list = draft.causedBy ?? [];
    if (!list.some((item) => item.change === causeId)) return failCompose("not-found", {cause: causeId});
    draft.causedBy = list.map((item) => {
        if (item.change !== causeId) return item;
        return note === null || note === "" ? {change: item.change} : {change: item.change, note};
    });
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/* ---------- 输出 7：改先后与整场改先后 ---------- */

export type ReorderTarget =
    | {readonly kind: "after"; readonly beatId: string}
    | {readonly kind: "before"; readonly beatId: string}
    | {readonly kind: "start"}
    | {readonly kind: "end"}
    | {readonly kind: "unplaced"};

/** 改单拍先后（输出 7）：离场/散场、退同时组、判 `order-blocked` / `fork-cut`、跨切口提示、避开整串。 */
export function composeReorderBeat(ctx: BeatWriteContext, beatId: string, target: ReorderTarget): BeatComposeResult {
    const {view} = ctx;
    const beat = getChange(view, beatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: beatId});

    const beatLine = changeLine(beat);
    const currentScene = beatSceneIdOf(beat);
    const stage = new WriteStage(view);
    const leaving = new Set([beatId]);

    // 设为没先后
    if (target.kind === "unplaced") {
        const draft = stage.change(beatId)!;
        delete draft.at;
        const {leftScenes, dissolvedScenes} = applyLeaveScenes(view, stage, leaving);
        const simultaneous = applyLeaveSimultaneous(view, stage, leaving);
        return {
            ok: true,
            puts: stage.puts(),
            receipt: {
                ...(leftScenes.length === 0 ? {} : {leftScenes}),
                ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
                ...(simultaneous.length === 0 ? {} : {simultaneous}),
            },
        };
    }

    // 同一场内调序时不必离场（输出 7 第一条）
    let sameSceneReorder = false;
    let relativeAt: RelativeAt;
    let placement: {readonly kind: "after"; readonly key: string} | {readonly kind: "before"; readonly key: string} | {readonly kind: "edge"; readonly edge: "start" | "end"};
    let avoidedScene: BeatReceipt["avoidedScene"];
    let approxNewKey: string | undefined;

    if (target.kind === "start" || target.kind === "end") {
        relativeAt = {edge: target.kind};
        placement = {kind: "edge", edge: target.kind};
        const ordered = liveViewBeats(view).list.filter((item) => item.at !== undefined).sort(compareBeats);
        approxNewKey = target.kind === "start" ? "" : "\uffff";
        if (ordered.length > 0 && target.kind === "start") approxNewKey = "";
    } else {
        const anchor = getChange(view, target.beatId);
        if (anchor === null || anchor.status === "undone" || anchor.at === undefined) {
            return failCompose("not-found", {change: target.beatId});
        }
        const anchorScene = beatSceneIdOf(anchor);
        if (currentScene !== null && anchorScene === currentScene) {
            sameSceneReorder = true;
            relativeAt = target.kind === "after" ? {after: anchor.id} : {before: anchor.id};
            placement = {kind: target.kind, key: anchor.at};
            approxNewKey = target.kind === "after" ? `${anchor.at}\u0001` : anchor.at.slice(0, -1);
        } else {
            const exclude = currentScene === null ? new Set<string>() : new Set([currentScene]);
            const resolved = resolveAvoidingScene(view, anchor, target.kind, exclude);
            relativeAt = target.kind === "after" ? {after: resolved.anchorId} : {before: resolved.anchorId};
            placement = {kind: target.kind, key: resolved.anchorKey};
            avoidedScene = resolved.avoidedScene;
            approxNewKey = target.kind === "after" ? `${resolved.anchorKey}\u0001` : `${resolved.anchorKey.slice(0, -1)}`;
        }
    }

    // 判子线切口（fork-cut，输出 7）
    const cutKey = lineCutKey(view, beatLine);
    if (cutKey !== null) {
        if (placement.kind === "edge" && placement.edge === "start") {
            return failCompose("fork-cut", {change: beatId, line: beatLine});
        }
        if (placement.kind === "before" && placement.key <= cutKey) {
            return failCompose("fork-cut", {change: beatId, line: beatLine});
        }
        if (placement.kind === "after" && placement.key < cutKey) {
            return failCompose("fork-cut", {change: beatId, line: beatLine});
        }
    }

    // 判普通前因与后果（order-blocked，输出 7；不越过前因也不越过后果）
    const {causes, effects} = ordinaryNeighbors(view, leaving, beatLine);
    const blocked = orderBlockedBy(causes, effects, placement, []);
    if (blocked !== null) {
        return failCompose("order-blocked", {change: beatId, blockedBy: blocked});
    }

    // 检查父线拍是否挪过某条子线切口（输出 7 回执）
    const approxKey = placement.kind === "edge"
        ? (placement.edge === "start" ? "\u0000" : "\uffff")
        : (placement.kind === "after" ? `${placement.key}\uffff` : (approxNewKey ?? placement.key));
    const crossed = crossedForkCuts(view, beatLine, beat.at, approxKey);

    const draft = stage.change(beatId)!;
    draft.at = relativeAt;
    const {leftScenes, dissolvedScenes} = sameSceneReorder ? {leftScenes: [], dissolvedScenes: []} : applyLeaveScenes(view, stage, leaving);
    const simultaneous = applyLeaveSimultaneous(view, stage, leaving);

    return {
        ok: true,
        puts: stage.puts(),
        receipt: {
            ...(avoidedScene === undefined ? {} : {avoidedScene}),
            ...(crossed.length === 0 ? {} : {crossedForkCuts: crossed}),
            ...(leftScenes.length === 0 ? {} : {leftScenes}),
            ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
            ...(simultaneous.length === 0 ? {} : {simultaneous}),
        },
    };
}

/** 整场改先后（输出 7）：保持相对先后一起挪，按整场判前因/后果/切口，解除与场外拍的同时关系。 */
export function composeReorderScene(
    ctx: BeatWriteContext,
    sceneId: string,
    target: Exclude<ReorderTarget, {readonly kind: "unplaced"}>,
): BeatComposeResult {
    const {view} = ctx;
    const span = sceneSpansOnLine(view, view.line).find((item) => item.sceneId === sceneId);
    if (span === undefined || span.ordered.length === 0) return failCompose("not-found", {record: sceneId});

    const memberIds = new Set(span.ordered.map((beat) => beat.id));
    const sceneLine = span.line;
    const exclude = new Set([sceneId]);

    let firstAt: RelativeAt;
    let placement: {readonly kind: "after"; readonly key: string} | {readonly kind: "before"; readonly key: string} | {readonly kind: "edge"; readonly edge: "start" | "end"};
    let avoidedScene: BeatReceipt["avoidedScene"];

    if (target.kind === "start" || target.kind === "end") {
        firstAt = {edge: target.kind};
        placement = {kind: "edge", edge: target.kind};
    } else {
        const anchor = getChange(view, target.beatId);
        if (anchor === null || anchor.status === "undone" || anchor.at === undefined) {
            return failCompose("not-found", {change: target.beatId});
        }
        const resolved = resolveAvoidingScene(view, anchor, target.kind, exclude);
        firstAt = target.kind === "after" ? {after: resolved.anchorId} : {before: resolved.anchorId};
        placement = {kind: target.kind, key: resolved.anchorKey};
        avoidedScene = resolved.avoidedScene;
    }

    const cutKey = lineCutKey(view, sceneLine);
    if (cutKey !== null) {
        if ((placement.kind === "edge" && placement.edge === "start")
            || (placement.kind === "before" && placement.key <= cutKey)
            || (placement.kind === "after" && placement.key < cutKey)) {
            return failCompose("fork-cut", {record: sceneId, line: sceneLine});
        }
    }

    const {causes, effects} = ordinaryNeighbors(view, memberIds, sceneLine);
    const blocked = orderBlockedBy(causes, effects, placement, []);
    if (blocked !== null) return failCompose("order-blocked", {record: sceneId, blockedBy: blocked});

    const stage = new WriteStage(view);
    // 按场内相对顺序排：
    // - before(anchor) 或 start 时，从后往前放或第一拍放 firstAt 后面依次 {after: prev}（内核按 puts 顺序解析相对位置！）
    for (let i = 0; i < span.ordered.length; i += 1) {
        const beat = span.ordered[i]!;
        const draft = stage.change(beat.id)!;
        draft.at = i === 0 ? firstAt : {after: span.ordered[i - 1]!.id};
    }

    // 场里拍原来与场外拍同时的不再同时，场内彼此同时的保留（输出 7）
    const simultaneous = applyLeaveSimultaneous(view, stage, memberIds, {keepInternal: true});

    return {
        ok: true,
        puts: stage.puts(),
        receipt: {
            ...(avoidedScene === undefined ? {} : {avoidedScene}),
            ...(simultaneous.length === 0 ? {} : {simultaneous}),
        },
    };
}

/* ---------- 输出 8：设为同时 ---------- */

export function composeSetSimultaneous(ctx: BeatWriteContext, beatId: string, targetBeatId: string, quote?: string): BeatComposeResult {
    const {view} = ctx;
    if (beatId === targetBeatId) return failCompose("simultaneous-linked", {change: beatId, linkedWith: targetBeatId});
    const beat = getChange(view, beatId);
    const target = getChange(view, targetBeatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: beatId});
    if (target === null || target.status === "undone" || target.at === undefined) return failCompose("not-found", {change: targetBeatId});

    const {list} = liveViewBeats(view);
    const ordered = list.filter((item) => item.at !== undefined).sort(compareBeats);
    const groups = timeGroups(new Map(ordered.map((item) => [item.id, item] as const)));
    const targetGroup = groups.groupOf(targetBeatId);
    const targetMembers = targetGroup === undefined
        ? [target]
        : ordered.filter((item) => groups.groupOf(item.id) === targetGroup);

    // 检查 target 及 target 所在同时组里是否有 beatId 的上游或下游（simultaneous-linked，输出 8）
    const upstream = causalClosure(view, new Set([beatId]), "upstream");
    const downstream = causalClosure(view, new Set([beatId]), "downstream");
    for (const member of targetMembers) {
        if (upstream.has(member.id) || downstream.has(member.id)) {
            return failCompose("simultaneous-linked", {change: beatId, linkedWith: member.id});
        }
    }

    const latestInGroup = targetMembers.at(-1)!;
    const beatLine = changeLine(beat);
    const cutKey = lineCutKey(view, beatLine);
    if (cutKey !== null && latestInGroup.at! < cutKey) {
        return failCompose("fork-cut", {change: beatId, line: beatLine});
    }

    const stage = new WriteStage(view);
    const leaving = new Set([beatId]);
    const {leftScenes, dissolvedScenes} = applyLeaveScenes(view, stage, leaving);
    const simultaneous = applyLeaveSimultaneous(view, stage, leaving);

    const draft = stage.change(beatId)!;
    draft.at = {after: latestInGroup.id};
    draft.when = [...(draft.when ?? []), simultaneousStatement(targetBeatId, quote)];

    return {
        ok: true,
        puts: stage.puts(),
        receipt: {
            ...(leftScenes.length === 0 ? {} : {leftScenes}),
            ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
            ...(simultaneous.length === 0 ? {} : {simultaneous}),
        },
    };
}

/* ---------- 输出 23：建分叉与复制切口后未讲拍 ---------- */

export interface CreateForkCommand {
    readonly id?: string;
    readonly lineId?: string;
    readonly text: string;
    readonly name: string;
    readonly parent?: string;
    readonly cut: string;
    readonly trigger?: string;
    readonly type: NonNullable<StoryChangeDraft["fork"]>["type"];
    readonly who?: string;
    /** 倒回多久：触发处的开始到切口的结束隔多久；要有 `trigger`。 */
    readonly back?: NonNullable<StoryChangeDraft["fork"]>["back"];
    /** 带到新线上的字段（切口处的值换成触发处的）；不给时内核按字段的声明补，给空数组是一个都不带。 */
    readonly carry?: NonNullable<StoryChangeDraft["fork"]>["carry"];
    /** 分叉这件事排在父线哪里；缺省回溯紧跟触发处，其余紧跟切口。 */
    readonly at?: RelativeAt;
    /** 作者选中要复制到子线上的未讲拍 id 列表。 */
    readonly copyBeatIds?: readonly string[];
}

/** 预览建分叉时父线切口之后还没讲的拍（输出 23；由 `preview` 的 `blast.untold` 给出）。 */
export async function previewForkUntold(
    ctx: BeatWriteContext,
    cmd: Omit<CreateForkCommand, "copyBeatIds">,
    preview: BeatPreviewer,
): Promise<{readonly ok: true; readonly untold: readonly string[]} | ReturnType<typeof failCompose>> {
    const base = composeCreateFork(ctx, {...cmd, copyBeatIds: []});
    if (!base.ok) return base;
    const res = normalizePreview(await preview(buildPreviewRequest(ctx, base.puts, undefined, "预览分叉")));
    if (!res.ok) return failCompose(res.failure.code, undefined, res.failure);
    const tmpLineId = cmd.lineId === undefined ? "tmp:line" : cmd.lineId.startsWith("tmp:") ? cmd.lineId : `tmp:${cmd.lineId}`;
    const resolvedLineId = res.ids[tmpLineId];
    const matched = (res.blast?.untold ?? []).find((item) => item.line === resolvedLineId) ?? res.blast?.untold?.[0];
    return {ok: true, untold: matched?.changes ?? []};
}

/** 建分叉并把选中的未讲拍复制成子线上的设想拍（输出 23）。 */
export function composeCreateFork(ctx: BeatWriteContext, cmd: CreateForkCommand): BeatComposeResult {
    const {view} = ctx;
    const trimmed = cmd.text.trim();
    if (trimmed === "") return {ok: true, puts: [], receipt: {noop: true}};

    const parent = cmd.parent ?? view.line;
    const cutBeat = getChange(view, cmd.cut);
    if (cutBeat === null || cutBeat.status === "undone" || cutBeat.at === undefined) {
        return failCompose("not-found", {change: cmd.cut});
    }

    const forkId = cmd.id === undefined ? "tmp:fork" : cmd.id.startsWith("tmp:") ? cmd.id : `tmp:${cmd.id}`;
    const lineId = cmd.lineId === undefined ? "tmp:line" : cmd.lineId.startsWith("tmp:") ? cmd.lineId : `tmp:${cmd.lineId}`;
    const by = ctx.by ?? {kind: "author"};

    const forkDraft: StoryChangeDraft = {
        id: forkId,
        text: truncateUtf16(trimmed, 200),
        ...(parent === MAIN_LINE ? {} : {line: parent}),
        // 回溯发生在触发之后：排在切口后面会早于触发处，内核拒收
        at: cmd.at ?? {after: cmd.trigger ?? cmd.cut},
        told: [],
        involves: [],
        patches: [],
        status: "active",
        nature: "fork",
        fork: {
            line: lineId,
            name: cmd.name,
            parent,
            cut: cmd.cut,
            ...(cmd.trigger === undefined ? {} : {trigger: cmd.trigger}),
            type: cmd.type,
            ...(cmd.who === undefined ? {} : {who: cmd.who}),
            ...(cmd.back === undefined ? {} : {back: clone(cmd.back)}),
            ...(cmd.carry === undefined ? {} : {carry: clone(cmd.carry)}),
        },
        by,
    };

    const puts: {ref: WriteRequest["puts"][number]["ref"]; after: unknown}[] = [
        {ref: {kind: "change", id: forkId}, after: forkDraft},
    ];

    const copyIds = [...new Set(cmd.copyBeatIds ?? [])];
    const copiedBeats: Record<string, string> = {};
    for (let i = 0; i < copyIds.length; i += 1) {
        copiedBeats[copyIds[i]!] = `tmp:copy-${String(i + 1)}`;
    }

    // 子线视图里看得到的共同过去拍（父线及祖先线上先后不晚于切口的拍）
    const parentView = parent === view.line ? view : view.onLine(parent);
    const sharedPastIds = new Set<string>();
    if (!("code" in parentView)) {
        for (const beat of parentView.changes({inView: parent, discarded: false})) {
            if (beat.status !== "undone" && beat.at !== undefined && beat.at <= cutBeat.at) {
                sharedPastIds.add(beat.id);
            }
        }
    }

    for (const sourceId of copyIds) {
        const source = getChange(view, sourceId);
        if (source === null || source.status === "undone") continue;
        const tmpId = copiedBeats[sourceId]!;

        // 重写时间说法中指向别的拍的引用（输出 23）
        const nextWhen: BeatStatement[] = [];
        for (const stmt of source.when ?? []) {
            if (stmt.kind === "after" || stmt.kind === "before") {
                const remapped = copiedBeats[stmt.of];
                if (remapped !== undefined) {
                    nextWhen.push({...clone(stmt), of: remapped});
                } else if (sharedPastIds.has(stmt.of)) {
                    nextWhen.push(clone(stmt));
                } else if (typeof stmt.quote === "string" && stmt.quote.trim() !== "") {
                    nextWhen.push({kind: "quote", quote: stmt.quote, basis: clone(stmt.basis)});
                }
                continue;
            }
            nextWhen.push(clone(stmt));
        }

        // 照抄 cast / involves / patches（过滤已删条目免撞 ref-invalid），标注不抄 inScene 且沿 mergedInto 解析
        const cast = source.cast?.filter((member) => (member.who === undefined || isLiveEntry(view, member.who)) && (member.as === undefined || isLiveEntry(view, member.as)));
        const involves = source.involves.filter((entryId) => isLiveEntry(view, entryId));
        const patches = source.patches.filter((patch) => isLiveEntry(view, patch.at.entry));
        const marks = cleanBeatMarksForWrite(view, source.marks, {dropInScene: true});

        const copiedDraft: StoryChangeDraft = {
            id: tmpId,
            text: source.text,
            ...(source.description === undefined ? {} : {description: source.description}),
            certainty: "idea",
            line: lineId,
            ...(nextWhen.length === 0 ? {} : {when: nextWhen}),
            ...(cast === undefined || cast.length === 0 ? {} : {cast: clone(cast)}),
            involves,
            patches: clone(patches),
            ...(marks.length === 0 ? {} : {marks}),
            told: [],
            status: "active",
            by,
        };
        puts.push({ref: {kind: "change", id: tmpId}, after: copiedDraft});
    }

    return {
        ok: true,
        createdId: forkId,
        puts,
        receipt: {
            ...(Object.keys(copiedBeats).length === 0 ? {} : {copiedBeats}),
        },
    };
}

/** 改分叉：没给的字段不动，`null` 是去掉。切口与父线不在这里改：它们一变，新线的共同过去整个换掉，是另一条线。 */
export interface UpdateForkCommand {
    /** 定义这条线的那一拍（分叉记录）。 */
    readonly fork: string;
    readonly text?: string;
    readonly name?: string;
    readonly type?: NonNullable<StoryChangeDraft["fork"]>["type"];
    readonly who?: string | null | undefined;
    readonly trigger?: string | null | undefined;
    readonly back?: NonNullable<NonNullable<StoryChangeDraft["fork"]>["back"]> | null | undefined;
    /** 缺省不动；空列表是一样都不带；`null` 去掉这一项，写入时内核照字段的声明补上缺省的几样。 */
    readonly carry?: NonNullable<NonNullable<StoryChangeDraft["fork"]>["carry"]> | null | undefined;
    /** 怎么收尾：接着走（缺省）、回到父线、到此为止；后两种要给 `endAt`（本线上有先后的一拍）。 */
    readonly end?: "continue" | "return" | "stop";
    readonly endAt?: string | null;
}

/** 改一条线的分叉（输出 27）。只有回溯有触发处与倒回多久，换成别的种类时一起去掉；触发处挪到分叉之后时分叉跟到它后面。 */
export function composeUpdateFork(ctx: BeatWriteContext, cmd: UpdateForkCommand): BeatComposeResult {
    const {view} = ctx;
    const current = getChange(view, cmd.fork);
    if (current === null || current.status === "undone" || current.fork === undefined) return failCompose("not-found", {change: cmd.fork});
    const name = cmd.name?.trim();
    if (name === "") return failCompose("invalid-input", {field: "name"});
    const stage = new WriteStage(view);
    const draft = stage.change(cmd.fork)!;
    const fork = {...clone(current.fork)};
    const assign = <K extends "who" | "trigger" | "back" | "carry" | "endAt">(key: K, value: (typeof fork)[K] | null | undefined): void => {
        if (value === undefined) return;
        if (value === null) delete fork[key];
        else fork[key] = clone(value);
    };
    if (name !== undefined) fork.name = name;
    if (cmd.type !== undefined) fork.type = cmd.type;
    assign("who", cmd.who);
    assign("trigger", cmd.trigger);
    assign("back", cmd.back);
    assign("carry", cmd.carry);
    if (cmd.end !== undefined) fork.end = cmd.end;
    assign("endAt", cmd.endAt);
    if (fork.type !== "rollback") delete fork.trigger;
    if (fork.trigger === undefined) delete fork.back;
    if (fork.end === undefined || fork.end === "continue") {
        delete fork.end;
        delete fork.endAt;
    } else if (fork.endAt === undefined) return failCompose("invalid-input", {field: "endAt"});
    if (cmd.text !== undefined && cmd.text.trim() !== "") draft.text = truncateUtf16(cmd.text.trim(), 200);
    draft.fork = fork;
    const trigger = fork.trigger === undefined ? null : getChange(view, fork.trigger);
    if (trigger?.at !== undefined && current.at !== undefined && compareBeats(current, trigger) < 0) draft.at = {after: trigger.id};
    if (sameJson(fork, current.fork) && draft.text === current.text) return {ok: true, puts: [], receipt: {noop: true}};
    return {ok: true, puts: stage.puts(), receipt: {}};
}

export {cleanLabelIdsForWrite};
export type {BeatComposeOk};
