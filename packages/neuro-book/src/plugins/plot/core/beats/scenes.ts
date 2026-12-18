/**
 * 一场戏的写入组合（docs/specs/plot/beats.md 输出 9、11）。
 *
 * 覆盖：合成一场（重判 `scene-join`）、加进一场（`scene-line`/`order-blocked`/遇后果倒置走输出 6 调整）、
 * 拿出一场（首尾直接离场，中间试左右落点或断开并在 200 码元内截短原名加“（续）”）、改场名与场地点。
 */

import {changeLine, resolveRecord} from "@notnotype/nb-canon/schema";
import type {Entry, PluginRecord, RelativeAt, StoryChange} from "@notnotype/nb-canon/schema";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {beatSceneIdOf} from "./checks";
import {resolveCausalAdjustLoop} from "./beats";
import {
    applyLeaveScenes,
    applyLeaveSimultaneous,
    cleanPlaceForWrite,
    failCompose,
    getChange,
    lineCutKey,
    orderBlockedBy,
    ordinaryNeighbors,
    replaceMark,
    setDraftMarks,
    truncateUtf16,
    WriteStage,
} from "./helpers";
import {compareBeats, explicitBeatPlaceOf, findOuterChain, joinPairProblem, lineChainIndex, recordMapOf, sceneSpansOnLine} from "./read";
import type {BeatComposeResult, BeatPlace, BeatPreviewer, BeatSceneData, BeatWriteContext} from "./types";

const CONT_SUFFIX = "（续）";
const SCENE_TITLE_MAX = 200;

function defaultSceneTitle(view: BeatWriteContext["view"], firstBeat: StoryChange): string {
    const place = explicitBeatPlaceOf(firstBeat);
    if (place !== null) {
        if ("label" in place) return truncateUtf16(place.label, SCENE_TITLE_MAX);
        const entry = view.object({kind: "entry", id: place.entry}) as Entry | undefined;
        if (entry !== undefined && entry.init.name.trim() !== "") return truncateUtf16(entry.init.name.trim(), SCENE_TITLE_MAX);
    }
    return truncateUtf16(firstBeat.text.trim() || "一场戏", SCENE_TITLE_MAX);
}

/** 合成一场（输出 9）：按当前版本重判全部条件，任一不满足拒成 `scene-join`。 */
export function composeJoinScene(
    ctx: BeatWriteContext,
    cmd: {readonly beatIds: readonly string[]; readonly title?: string; readonly id?: string},
): BeatComposeResult {
    const {view} = ctx;
    const uniqueIds = [...new Set(cmd.beatIds)];
    if (uniqueIds.length < 2) {
        return failCompose("scene-join", {reason: "too-few", count: uniqueIds.length});
    }

    const beats: StoryChange[] = [];
    for (const id of uniqueIds) {
        const beat = getChange(view, id);
        if (beat === null || beat.status === "undone") {
            return failCompose("scene-join", {reason: "not-found", change: id});
        }
        if (beat.at === undefined) {
            return failCompose("scene-join", {reason: "unordered", change: id});
        }
        beats.push(beat);
    }
    beats.sort(compareBeats);

    const {orderedOnLine, indexById, groups, effectsByBeat, liveSceneIds} = lineChainIndex(view);
    for (const beat of beats) {
        const existingScene = beatSceneIdOf(beat);
        if (existingScene !== null && liveSceneIds.has(existingScene)) {
            return failCompose("scene-join", {reason: "already-in-scene", change: beat.id, scene: existingScene});
        }
    }
    const line = changeLine(beats[0]!);
    for (const beat of beats.slice(1)) {
        if (changeLine(beat) !== line) {
            return failCompose("scene-join", {reason: "different-line", change: beat.id});
        }
    }
    for (let i = 0; i < beats.length - 1; i += 1) {
        const prev = beats[i]!;
        const next = beats[i + 1]!;
        const problem = joinPairProblem(view, prev, next, orderedOnLine, indexById, groups, effectsByBeat, liveSceneIds, {checkHintFilters: false});
        if (problem !== null) {
            return failCompose("scene-join", {reason: problem, change: next.id, prev: prev.id});
        }
    }

    const rawTitle = cmd.title !== undefined && cmd.title.trim() !== "" ? cmd.title.trim() : defaultSceneTitle(view, beats[0]!);
    const title = truncateUtf16(rawTitle, SCENE_TITLE_MAX);
    const sceneId = cmd.id === undefined ? "tmp:scene" : cmd.id.startsWith("tmp:") ? cmd.id : `tmp:${cmd.id}`;

    const stage = new WriteStage(view);
    stage.putRecord(sceneId, {id: sceneId, kind: RECORD_IDS.beatScene, version: 1, data: {title} satisfies BeatSceneData});
    for (const beat of beats) {
        const draft = stage.change(beat.id)!;
        setDraftMarks(draft, replaceMark(draft.marks, MARK_IDS.inScene, {kind: MARK_IDS.inScene, version: 1, scene: sceneId}));
    }

    return {ok: true, createdId: sceneId, puts: stage.puts(), receipt: {}};
}

/** 加进一场（输出 9）：排在场内指定一拍之后（或之前）；后果倒置时按输出 6 预览调整。 */
export async function composeAddToScene(
    ctx: BeatWriteContext,
    cmd: {readonly beatId: string; readonly sceneId: string; readonly position: {readonly after: string} | {readonly before: string}},
    preview: BeatPreviewer,
): Promise<BeatComposeResult> {
    const {view} = ctx;
    const beat = getChange(view, cmd.beatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: cmd.beatId});
    const sceneMap = recordMapOf(view, RECORD_IDS.beatScene);
    const resolvedScene = resolveRecord(sceneMap, cmd.sceneId);
    if (resolvedScene.state === "deleted") return failCompose("not-found", {record: cmd.sceneId});
    const sceneId = resolvedScene.record.id;

    // 先从全书活拍定位这场戏的归属线，跨线时准确拒成 scene-line（而不因场不在子线视图里回 not-found）。
    const sceneMembers = view.allChanges()
        .filter((item) => item.status !== "undone" && beatSceneIdOf(item) === sceneId)
        .sort(compareBeats);
    if (sceneMembers.length === 0) return failCompose("not-found", {record: sceneId});
    const sceneLine = changeLine(sceneMembers[0]!);
    const beatLine = changeLine(beat);
    if (beatLine !== sceneLine) {
        return failCompose("scene-line", {change: cmd.beatId, scene: sceneId, beatLine, sceneLine});
    }

    const span = sceneSpansOnLine(view, view.line).find((item) => item.sceneId === sceneId);
    if (span === undefined) return failCompose("not-found", {record: sceneId});

    const anchorId = "after" in cmd.position ? cmd.position.after : cmd.position.before;
    const anchor = span.ordered.find((item) => item.id === anchorId);
    if (anchor === undefined || anchor.at === undefined) {
        return failCompose("not-found", {change: anchorId});
    }

    const placement = "after" in cmd.position
        ? {kind: "after" as const, key: anchor.at}
        : {kind: "before" as const, key: anchor.at};

    // 前因排在新位置后面直接拒成 order-blocked；后果排在新位置前面交给输出 6 的预览调整。
    const {causes} = ordinaryNeighbors(view, new Set([cmd.beatId]), beatLine);
    const blocked = orderBlockedBy(causes, [], placement, []);
    if (blocked !== null) {
        return failCompose("order-blocked", {change: cmd.beatId, blockedBy: blocked});
    }

    const cutKey = lineCutKey(view, beatLine);
    if (cutKey !== null && ((placement.kind === "before" && placement.key <= cutKey) || (placement.kind === "after" && placement.key < cutKey))) {
        return failCompose("fork-cut", {change: cmd.beatId, line: beatLine});
    }

    const relativeAt: RelativeAt = "after" in cmd.position ? {after: anchor.id} : {before: anchor.id};
    const leaving = new Set([cmd.beatId]);
    const oldScene = beatSceneIdOf(beat);

    let baseLeft: {readonly change: string; readonly scene: string}[] = [];
    let baseDissolved: string[] = [];
    let baseSimultaneous: ReturnType<typeof applyLeaveSimultaneous> = [];

    const buildStage = () => {
        const stage = new WriteStage(view);
        if (oldScene !== null && oldScene !== sceneId) {
            const left = applyLeaveScenes(view, stage, leaving);
            baseLeft = left.leftScenes;
            baseDissolved = left.dissolvedScenes;
        }
        baseSimultaneous = applyLeaveSimultaneous(view, stage, leaving);
        const draft = stage.change(cmd.beatId)!;
        draft.at = relativeAt;
        setDraftMarks(draft, replaceMark(draft.marks, MARK_IDS.inScene, {kind: MARK_IDS.inScene, version: 1, scene: sceneId}));
        return stage;
    };

    // 预跑一次收集离场/同时回执，供最终回执合并
    buildStage();

    return resolveCausalAdjustLoop(ctx, buildStage, preview, {
        title: "加进一场",
        explicitSceneOverride: new Map([[cmd.beatId, sceneId]]),
        baseReceipt: {
            ...(baseLeft.length === 0 ? {} : {leftScenes: baseLeft}),
            ...(baseDissolved.length === 0 ? {} : {dissolvedScenes: baseDissolved}),
            ...(baseSimultaneous.length === 0 ? {} : {simultaneous: baseSimultaneous}),
        },
    });
}

/** 预览拿出一场的结果（供界面在操作前写清会挪到之后、之前或在这里断开；输出 9）。 */
export interface RemoveFromScenePlan {
    readonly mode: "stay" | "after" | "before" | "split";
    readonly anchorId?: string;
    readonly newSceneTitle?: string;
}

export function previewRemoveFromScene(ctx: BeatWriteContext, beatId: string): RemoveFromScenePlan | null {
    const {view} = ctx;
    const beat = getChange(view, beatId);
    if (beat === null || beat.status === "undone") return null;
    const sceneId = beatSceneIdOf(beat);
    if (sceneId === null) return null;
    const spans = sceneSpansOnLine(view, view.line);
    const span = spans.find((item) => item.sceneId === sceneId);
    if (span === undefined) return {mode: "stay"};

    const index = span.ordered.findIndex((item) => item.id === beatId);
    // 没先后、首拍、尾拍：留在原位
    if (beat.at === undefined || index <= 0 || index >= span.ordered.length - 1) {
        return {mode: "stay"};
    }

    // 中间一拍：计算剩余拍的跨度与整串之后、整串之前
    const remainingOrdered = span.ordered.filter((item) => item.id !== beatId);
    const remMin = remainingOrdered[0]!.at!;
    const remMax = remainingOrdered.at(-1)!.at!;
    const updatedSpans = spans.map((item) => (item.sceneId !== sceneId ? item : {
        ...item,
        ordered: remainingOrdered,
        members: item.members.filter((m) => m.id !== beatId),
        minAt: remMin,
        maxAt: remMax,
        firstBeatId: remainingOrdered[0]!.id,
        lastBeatId: remainingOrdered.at(-1)!.id,
    }));

    const afterChain = findOuterChain(updatedSpans, remMax, "after")!;
    const beforeChain = findOuterChain(updatedSpans, remMin, "before")!;

    const beatLine = changeLine(beat);
    const cutKey = lineCutKey(view, beatLine);
    const {causes, effects} = ordinaryNeighbors(view, new Set([beatId]), beatLine);

    const afterValid = orderBlockedBy(causes, effects, {kind: "after", key: afterChain.boundaryKey}, []) === null
        && (cutKey === null || afterChain.boundaryKey >= cutKey);
    const beforeValid = orderBlockedBy(causes, effects, {kind: "before", key: beforeChain.boundaryKey}, []) === null
        && (cutKey === null || beforeChain.boundaryKey > cutKey);

    if (afterValid && beforeValid) {
        const distBefore = index;
        const distAfter = span.ordered.length - 1 - index;
        return distBefore < distAfter
            ? {mode: "before", anchorId: beforeChain.anchorBeatId}
            : {mode: "after", anchorId: afterChain.anchorBeatId};
    }
    if (afterValid) return {mode: "after", anchorId: afterChain.anchorBeatId};
    if (beforeValid) return {mode: "before", anchorId: beforeChain.anchorBeatId};

    const maxPrefix = SCENE_TITLE_MAX - CONT_SUFFIX.length;
    const newSceneTitle = `${truncateUtf16(span.title, maxPrefix)}${CONT_SUFFIX}`;
    return {mode: "split", newSceneTitle};
}

/** 拿出一场（输出 9）。 */
export function composeRemoveFromScene(ctx: BeatWriteContext, beatId: string, splitSceneId = "tmp:scene-cont"): BeatComposeResult {
    const {view} = ctx;
    const beat = getChange(view, beatId);
    if (beat === null || beat.status === "undone") return failCompose("not-found", {change: beatId});
    const sceneId = beatSceneIdOf(beat);
    if (sceneId === null) return failCompose("not-found", {change: beatId});

    const plan = previewRemoveFromScene(ctx, beatId);
    if (plan === null) return failCompose("not-found", {change: beatId});

    const stage = new WriteStage(view);
    const leaving = new Set([beatId]);

    if (plan.mode === "stay") {
        const {leftScenes, dissolvedScenes} = applyLeaveScenes(view, stage, leaving);
        return {
            ok: true,
            puts: stage.puts(),
            receipt: {
                sceneRemoval: {mode: "stay"},
                ...(leftScenes.length === 0 ? {} : {leftScenes}),
                ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
            },
        };
    }

    if (plan.mode === "after" || plan.mode === "before") {
        const draft = stage.change(beatId)!;
        draft.at = plan.mode === "after" ? {after: plan.anchorId!} : {before: plan.anchorId!};
        const {leftScenes, dissolvedScenes} = applyLeaveScenes(view, stage, leaving);
        const simultaneous = applyLeaveSimultaneous(view, stage, leaving);
        return {
            ok: true,
            puts: stage.puts(),
            receipt: {
                sceneRemoval: {mode: plan.mode},
                ...(leftScenes.length === 0 ? {} : {leftScenes}),
                ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
                ...(simultaneous.length === 0 ? {} : {simultaneous}),
            },
        };
    }

    // 断开：前段留原场，后段新建原名加“（续）”，不到两拍的段散掉（输出 9）
    const span = sceneSpansOnLine(view, view.line).find((item) => item.sceneId === sceneId);
    if (span === undefined) return failCompose("not-found", {record: sceneId});
    const index = span.ordered.findIndex((item) => item.id === beatId);
    const front = span.ordered.slice(0, index);
    const back = span.ordered.slice(index + 1);
    const unorderedMembers = span.members.filter((item) => item.at === undefined && item.id !== beatId);
    const frontAll = [...front, ...unorderedMembers];

    // 当前拍离场、留在原位
    const targetDraft = stage.change(beatId)!;
    setDraftMarks(targetDraft, replaceMark(targetDraft.marks, MARK_IDS.inScene, null));

    const dissolvedScenes: string[] = [];
    // 前段不到 2 拍：原场散掉
    if (frontAll.length < 2) {
        const origRecord = stage.record(sceneId);
        if (origRecord !== null && origRecord.deleted !== true) {
            stage.putRecord(sceneId, {...origRecord, deleted: true});
            dissolvedScenes.push(sceneId);
        }
        for (const member of frontAll) {
            const d = stage.change(member.id)!;
            setDraftMarks(d, replaceMark(d.marks, MARK_IDS.inScene, null));
        }
    }

    // 后段 >= 2 拍：建新场，沿用地点（清理已删条目）；< 2 拍：散掉
    let createdNewSceneId: string | undefined;
    if (back.length >= 2) {
        createdNewSceneId = splitSceneId.startsWith("tmp:") ? splitSceneId : `tmp:${splitSceneId}`;
        const cleanedPlace = cleanPlaceForWrite(view, span.place);
        const newData: BeatSceneData = {
            title: plan.newSceneTitle!,
            ...(cleanedPlace === null ? {} : {place: cleanedPlace}),
        };
        stage.putRecord(createdNewSceneId, {id: createdNewSceneId, kind: RECORD_IDS.beatScene, version: 1, data: newData} satisfies PluginRecord);
        for (const member of back) {
            const d = stage.change(member.id)!;
            setDraftMarks(d, replaceMark(d.marks, MARK_IDS.inScene, {kind: MARK_IDS.inScene, version: 1, scene: createdNewSceneId}));
        }
    } else {
        for (const member of back) {
            const d = stage.change(member.id)!;
            setDraftMarks(d, replaceMark(d.marks, MARK_IDS.inScene, null));
        }
    }

    return {
        ok: true,
        ...(createdNewSceneId === undefined ? {} : {createdId: createdNewSceneId}),
        puts: stage.puts(),
        receipt: {
            leftScenes: [{change: beatId, scene: sceneId}],
            ...(dissolvedScenes.length === 0 ? {} : {dissolvedScenes}),
            sceneRemoval: {
                mode: "split",
                ...(createdNewSceneId === undefined ? {} : {newSceneId: createdNewSceneId, newSceneTitle: plan.newSceneTitle}),
            },
        },
    };
}

/** 改一场戏的场名或地点（输出 9、11；改场的地点不改拍上写了的地点）。 */
export function composeUpdateScene(
    ctx: BeatWriteContext,
    sceneId: string,
    patch: {readonly title?: string; readonly place?: BeatPlace | null},
): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const record = stage.record(sceneId);
    if (record === null || record.kind !== RECORD_IDS.beatScene || record.deleted === true) {
        return failCompose("not-found", {record: sceneId});
    }
    const prev = record.data as BeatSceneData;
    let title = prev.title;
    if (patch.title !== undefined) {
        const trimmed = patch.title.trim();
        if (trimmed === "" || trimmed.length > SCENE_TITLE_MAX) {
            return failCompose("invalid-input", {field: "title", max: SCENE_TITLE_MAX});
        }
        title = trimmed;
    }
    let place: BeatPlace | undefined = prev.place;
    if (patch.place !== undefined) {
        const cleaned = cleanPlaceForWrite(ctx.view, patch.place);
        place = cleaned ?? undefined;
    }
    const nextData: BeatSceneData = {title, ...(place === undefined ? {} : {place})};
    stage.putRecord(sceneId, {...record, data: nextData});
    return {ok: true, puts: stage.puts(), receipt: {}};
}
