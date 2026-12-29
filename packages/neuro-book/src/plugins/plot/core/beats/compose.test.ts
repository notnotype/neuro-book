/**
 * 拍、一场戏、视角与标签的写入组合合同测试（docs/specs/plot/beats.md 输出 2–15、18、21、23、25 与验收 1–5、8、9）。
 *
 * 全部走真实内存内核 `PlotWorld`（真实验证、真实发布与真实还原），验证组合出的请求可发布且发布后世界满足 Spec。
 */

import {describe, expect, it} from "bun:test";
import type {Decision, PluginRecord, StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";
import {timeGroups} from "@notnotype/nb-canon/schema";

import {MARK_IDS, PALETTE_COLORS, RECORD_IDS} from "../../shared/declarations";
import {signAuthorization} from "../../testing/authorization";
import {PlotWorld} from "../../testing/world";
import {
    composeAddCause,
    composeCreateBeat,
    composeCreateFork,
    composeUpdateFork,
    composeCreateLabelAndAttach,
    composeDeleteBeat,
    composeRemoveCause,
    composeReorderBeat,
    composeReorderScene,
    composeSetBeatBooked,
    composeSetBeatCast,
    composeSetBeatCertainty,
    composeSetBeatDescription,
    composeSetBeatFlags,
    composeSetBeatLabels,
    composeSetBeatPatches,
    composeSetBeatPlace,
    composeSetBeatText,
    composeSetBeatWhen,
    composeSetCauseNote,
    composeSetSimultaneous,
    previewForkUntold,
} from "./beats";
import {
    composeCreateLabel,
    composeCreatePerspective,
    composeDeleteLabel,
    composeDeletePerspective,
    composeMergeLabel,
    composeMergePerspective,
    composeReorderPerspectives,
    composeUpdateLabel,
    composeUpdatePerspective,
} from "./catalog";
import {beatSceneIdOf, sceneSpanBroken} from "./checks";
import {beatCardColor, beatLabels, beatLook, chapterTellingsView, listPerspectives, resolvePerspective} from "./read";
import {composeAddToScene, composeJoinScene, composeRemoveFromScene, composeUpdateScene, previewRemoveFromScene} from "./scenes";
import {composeCreateBeatInChapter, composeMoveTellings, composeSetTellingPerspective, composeTellInChapter, composeToggleSceneBreak, composeUntell} from "./tellings";
import type {BeatComposeOk, BeatComposeResult, BeatPreviewer, BeatWriteContext} from "./types";

let reqSeq = 0;

function ctxOf(world: PlotWorld, line?: string): BeatWriteContext {
    const main = world.view();
    if (line === undefined || line === main.line) return {view: main};
    const sub = main.onLine(line);
    if ("code" in sub) throw new Error(sub.code);
    return {view: sub};
}

/** 进程内内核 preview 回调。 */
function kernelPreview(world: PlotWorld): BeatPreviewer {
    return (request) => world.world.preview(request, "2026-01-01T00:00:00Z");
}

/** 模拟远程 `canonClient.call("preview")` 的返回形态（验证 `normalizePreview` 同时兼容内核与远程）。 */
function remoteShapePreview(world: PlotWorld): BeatPreviewer {
    return async (request) => {
        const res = world.world.preview(request, "2026-01-01T00:00:00Z");
        if (!res.ok) return {ok: false, failure: res.failure};
        return {ok: true, value: {revision: res.revision, ids: res.ids, ...(res.blast === undefined ? {} : {blast: res.blast})}};
    };
}

function mustOk(result: BeatComposeResult): BeatComposeOk {
    if (!result.ok) throw new Error(`expected ok, got failure: ${JSON.stringify(result)}`);
    return result;
}

/** 把组合结果发布到真实内核，返回修订 id 与临时 id 映射。 */
function apply(world: PlotWorld, result: BeatComposeResult, title = "操作"): {readonly revision: string; readonly ids: Readonly<Record<string, string>>; readonly ok: BeatComposeOk} {
    const ok = mustOk(result);
    const req: WriteRequest = {
        requestId: `beats-test-${String(++reqSeq)}`,
        by: {kind: "author"},
        what: "edit",
        title,
        baseVersion: world.world.version,
        puts: ok.puts,
        ...(ok.adjust === undefined ? {} : {adjust: ok.adjust}),
    };
    const published = world.world.publish(req, "2026-01-01T00:00:00Z");
    if (!published.ok) throw new Error(`kernel rejected composed request: ${JSON.stringify(published.failure)}`);
    world.world = published.world;
    return {revision: published.revision.id, ids: published.ids, ok};
}

function revert(world: PlotWorld, revisionId: string): void {
    const res = world.world.revert(revisionId, false, {requestId: `revert-${String(++reqSeq)}`, by: {kind: "author"}, title: "撤销"}, "2026-01-01T00:00:00Z");
    if (!res.ok) throw new Error(`revert failed: ${JSON.stringify(res.failure)}`);
    world.world = res.world;
}

function getBeat(world: PlotWorld, id: string): StoryChange {
    return world.world.data.changes.get(id)!;
}

describe("plot.beats 验收场景 1–5、8、9 与完整写入组合", () => {
    it("验收 1：从设想到写了（同 id 演变、讲进章自动排先后、已记账改设想被拒 invalid-certainty、撤回已发生后可改）", async () => {
        const w = new PlotWorld(["1", "2", "3", "4"]);
        w.texts.set("4", "风信子病倒在床。\n");

        // 新建一拍“风信子病倒”（定了、没先后、未讲）
        const created = apply(w, composeCreateBeat(ctxOf(w), {text: "风信子病倒"}));
        const beatId = created.ids[created.ok.createdId!]!;
        expect(beatLook(w.view(), getBeat(w, beatId))).toEqual({look: "untold", held: false, toldCount: 0});
        expect(getBeat(w, beatId).at).toBeUndefined();

        // 改设想再改回定了
        apply(w, composeSetBeatCertainty(ctxOf(w), beatId, "idea"));
        expect(beatLook(w.view(), getBeat(w, beatId)).look).toBe("idea");
        apply(w, composeSetBeatCertainty(ctxOf(w), beatId, "settled"));
        expect(beatLook(w.view(), getBeat(w, beatId)).look).toBe("untold");

        // 讲进第 4 章（细纲）：内核排先后，样子是未写
        apply(w, await composeTellInChapter(ctxOf(w), {beatId, chapter: "4", anchor: "病倒"}, kernelPreview(w)));
        expect(getBeat(w, beatId).at).toBeDefined();
        expect(beatLook(w.view(), getBeat(w, beatId))).toEqual({look: "unwritten", held: false, toldCount: 1});

        // 记账写进第 4 章正文（同一条变更、同一个 id）：样子已写、已记账
        const existing = getBeat(w, beatId);
        w.publish([{
            ref: {kind: "change", id: beatId},
            after: {
                ...existing,
                booked: true,
                told: [{id: existing.told[0]!.id, source: "chapter", chapter: "4", order: existing.told[0]!.order, quote: "风信子病倒在床"}],
            },
        }]);
        expect(beatLook(w.view(), getBeat(w, beatId))).toEqual({look: "written", held: false, toldCount: 1});
        expect(getBeat(w, beatId).booked).toBe(true);

        // 已记账改成设想：内核拒收 invalid-certainty
        const toIdea = mustOk(composeSetBeatCertainty(ctxOf(w), beatId, "idea"));
        const rejected = w.world.publish({requestId: "bad-cert", by: {kind: "author"}, what: "edit", title: "改设想", baseVersion: w.world.version, puts: toIdea.puts}, "t");
        expect(rejected.ok).toBe(false);
        if (!rejected.ok) expect(JSON.stringify(rejected.failure)).toContain("invalid-certainty");

        // 撤回“已发生”以后才能改设想
        apply(w, composeSetBeatBooked(ctxOf(w), beatId, false));
        apply(w, composeSetBeatCertainty(ctxOf(w), beatId, "idea"));
        expect(beatLook(w.view(), getBeat(w, beatId)).look).toBe("idea");
    });

    it("在一章里记一拍：新拍与它的细纲讲述是一次修订，排在这一章的末尾；撤销一步都没了；章不存在时拒绝", () => {
        const w = new PlotWorld(["1", "2"]);
        const first = apply(w, composeCreateBeatInChapter(ctxOf(w), {text: "推开钟楼的门", chapter: "2", perspective: null}));
        const firstId = first.ids[first.ok.createdId!]!;
        const next = apply(w, composeCreateBeatInChapter(ctxOf(w), {text: "翻出旧账本", chapter: "2"}));
        const nextId = next.ids[next.ok.createdId!]!;

        const [a, b] = [getBeat(w, firstId), getBeat(w, nextId)];
        expect([a.told.length, b.told.length]).toEqual([1, 1]);
        expect(b.told[0]).toMatchObject({source: "outline", chapter: "2", anchor: "翻出旧账本"});
        expect(b.told[0]!.order!).toBeGreaterThan(a.told[0]!.order!);
        expect(b.at! > a.at!).toBe(true);
        expect(beatLook(w.view(), b)).toEqual({look: "unwritten", held: false, toldCount: 1});

        revert(w, next.revision);
        expect(w.world.data.changes.has(nextId)).toBe(false);
        expect(composeCreateBeatInChapter(ctxOf(w), {text: "没有这一章", chapter: "9"})).toMatchObject({ok: false, code: "not-found"});
    });

    it("验收 2：接前因并调整与一场戏（多轮 preview、B2 离场 S 不散、B 与 B2 避开 T 挪到 T 后、一次修订、撤销复原）", async () => {
        const w = new PlotWorld(["1", "2"]);
        // 主线上顺序：B -> B2（属 S）-> B3（属 S）-> B4（属 S）-> T1（属 T）-> A（属 T）-> T3（属 T）
        const b = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "B"});
        const b2 = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "B2", causedBy: [{change: b}]});
        const b3 = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "B3"});
        const b4 = w.change({kind: "chapter", chapter: "1", key: 4}, {text: "B4"});
        const t1 = w.change({kind: "chapter", chapter: "1", key: 5}, {text: "T1"});
        const a = w.change({kind: "chapter", chapter: "1", key: 6}, {text: "A"});
        const t3 = w.change({kind: "chapter", chapter: "1", key: 7}, {text: "T3"});

        const sId = w.publish([{ref: {kind: "record", id: "tmp:s"}, after: {id: "tmp:s", kind: RECORD_IDS.beatScene, version: 1, data: {title: "场 S"}} satisfies PluginRecord}])["tmp:s"]!;
        const tId = w.publish([{ref: {kind: "record", id: "tmp:t"}, after: {id: "tmp:t", kind: RECORD_IDS.beatScene, version: 1, data: {title: "场 T"}} satisfies PluginRecord}])["tmp:t"]!;
        const putScene = (ids: string[], sc: string) => w.publish(ids.map((id) => ({
            ref: {kind: "change" as const, id},
            after: {...getBeat(w, id), marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}]},
        })));
        putScene([b2, b3, b4], sId);
        putScene([t1, a, t3], tId);

        const beforeAtB = getBeat(w, b).at!;
        const beforeAtB2 = getBeat(w, b2).at!;

        // 使用远程形态 preview 验证兼容两种返回
        const composed = await composeAddCause(ctxOf(w), {effectId: b, causeId: a, note: "因为 A"}, remoteShapePreview(w));
        const ok = mustOk(composed);
        expect(ok.receipt.leftScenes).toEqual([{change: b2, scene: sId}]);
        expect(ok.receipt.dissolvedScenes).toBeUndefined();
        expect(ok.adjust?.follow?.length).toBeGreaterThan(0);

        const applied = apply(w, ok, "B 接前因 A 并调整");
        // B、B2 在 T 最后一拍 T3 之后
        const atT3 = getBeat(w, t3).at!;
        expect(getBeat(w, b).at! > atT3).toBe(true);
        expect(getBeat(w, b2).at! > getBeat(w, b).at!).toBe(true);
        // B2 已离开 S，S 剩 B3、B4 照旧是一场
        expect(beatSceneIdOf(getBeat(w, b2))).toBeNull();
        expect(beatSceneIdOf(getBeat(w, b3))).toBe(sId);
        expect(beatSceneIdOf(getBeat(w, b4))).toBe(sId);
        expect(w.world.data.records.get(sId)?.deleted).not.toBe(true);
        // T 的跨度里没有夹进别的拍
        expect(sceneSpanBroken(w.view(), {kind: "chapter", chapter: "2", edge: "end"}, "planned")).toEqual([]);

        // 撤销一次修订：完全回到接之前
        revert(w, applied.revision);
        expect(getBeat(w, b).at).toBe(beforeAtB);
        expect(getBeat(w, b2).at).toBe(beforeAtB2);
        expect(beatSceneIdOf(getBeat(w, b2))).toBe(sId);
        expect(getBeat(w, b).causedBy ?? []).toEqual([]);
    });

    it("验收 3：拿出与断开（三拍串连拿出中间拍断开并双段散掉、撤销复原；5 拍场断开产生截断 200 码元加“（续）”新场）", () => {
        const w = new PlotWorld(["1"]);
        const p1 = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "p1"});
        const p2 = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "p2", causedBy: [{change: p1}]});
        const p3 = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "p3", causedBy: [{change: p2}]});
        const joined = apply(w, composeJoinScene(ctxOf(w), {beatIds: [p1, p2, p3], title: "三拍场"}));
        const sId = joined.ids[joined.ok.createdId!]!;

        expect(previewRemoveFromScene(ctxOf(w), p2)).toEqual({mode: "split", newSceneTitle: "三拍场（续）"});
        const removed = apply(w, composeRemoveFromScene(ctxOf(w), p2));
        expect(removed.ok.receipt.sceneRemoval).toEqual({mode: "split"});
        expect(removed.ok.receipt.dissolvedScenes).toEqual([sId]);
        expect(w.world.data.records.get(sId)?.deleted).toBe(true);
        expect(beatSceneIdOf(getBeat(w, p1))).toBeNull();
        expect(beatSceneIdOf(getBeat(w, p2))).toBeNull();
        expect(beatSceneIdOf(getBeat(w, p3))).toBeNull();

        // 撤销后 S 与三拍回来
        revert(w, removed.revision);
        expect(w.world.data.records.get(sId)?.deleted).not.toBe(true);
        expect([p1, p2, p3].map((id) => beatSceneIdOf(getBeat(w, id)))).toEqual([sId, sId, sId]);

        // 5 拍串连且原场名 200 码元：拿出中间第 3 拍断开，前 2 拍留原场，后 2 拍成新场且场名截断加“（续）”恰好 200 码元
        const q1 = w.change({kind: "chapter", chapter: "1", key: 10}, {text: "q1"});
        const q2 = w.change({kind: "chapter", chapter: "1", key: 11}, {text: "q2", causedBy: [{change: q1}]});
        const q3 = w.change({kind: "chapter", chapter: "1", key: 12}, {text: "q3", causedBy: [{change: q2}]});
        const q4 = w.change({kind: "chapter", chapter: "1", key: 13}, {text: "q4", causedBy: [{change: q3}]});
        const q5 = w.change({kind: "chapter", chapter: "1", key: 14}, {text: "q5", causedBy: [{change: q4}]});
        const longTitle = "场".repeat(200);
        const longJoined = apply(w, composeJoinScene(ctxOf(w), {beatIds: [q1, q2, q3, q4, q5], title: longTitle}));
        const longSceneId = longJoined.ids[longJoined.ok.createdId!]!;

        const split = apply(w, composeRemoveFromScene(ctxOf(w), q3));
        const newSceneId = split.ids[split.ok.createdId!]!;
        const newTitle = (w.world.data.records.get(newSceneId)!.data as {title: string}).title;
        expect(newTitle.length).toBe(200);
        expect(newTitle.endsWith("（续）")).toBe(true);
        expect([q1, q2].map((id) => beatSceneIdOf(getBeat(w, id)))).toEqual([longSceneId, longSceneId]);
        expect(beatSceneIdOf(getBeat(w, q3))).toBeNull();
        expect([q4, q5].map((id) => beatSceneIdOf(getBeat(w, id)))).toEqual([newSceneId, newSceneId]);
    });

    it("验收 4：同时组的改指（X 挪走后 Z 改指 Y 原话不动、Y 去掉自身同时说法、Y 与 Z 仍同时）；与上下游同时拒成 simultaneous-linked", () => {
        const w = new PlotWorld(["1"]);
        const anchor = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "别处"});
        const x = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "X"});
        const y = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "Y"});
        const z = w.change({kind: "chapter", chapter: "1", key: 4}, {text: "Z"});

        apply(w, composeSetSimultaneous(ctxOf(w), y, x, "与 X 同时的 Y 原话"));
        apply(w, composeSetSimultaneous(ctxOf(w), z, x, "与 X 同时的 Z 原话"));

        // 挪走 X 到 anchor 之前
        const moved = apply(w, composeReorderBeat(ctxOf(w), x, {kind: "before", beatId: anchor}));
        expect(moved.ok.receipt.simultaneous).toEqual([
            {change: y, action: "removed"},
            {change: z, action: "retargeted", to: y},
        ]);
        expect(getBeat(w, y).when ?? []).toEqual([]);
        expect(getBeat(w, z).when).toEqual([expect.objectContaining({kind: "after", of: y, quote: "与 X 同时的 Z 原话"})]);

        const groups = timeGroups(w.world.data.changes);
        expect(groups.groupOf(x)).toBeUndefined();
        expect(groups.groupOf(y)).toBeDefined();
        expect(groups.groupOf(z)).toBe(groups.groupOf(y));

        // 与上下游同时拒收 simultaneous-linked
        const cause = w.change({kind: "chapter", chapter: "1", key: 10}, {text: "因"});
        const eff = w.change({kind: "chapter", chapter: "1", key: 11}, {text: "果", causedBy: [{change: cause}]});
        expect(composeSetSimultaneous(ctxOf(w), eff, cause)).toMatchObject({ok: false, code: "simultaneous-linked", params: {linkedWith: cause}});
    });

    it("验收 5：视角并进并删除（有 3 段讲述含撤销拍拒成 perspective-in-use；并进只改 1 条记录、讲述读出新视角、撤销复原）", async () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const lin = apply(w, composeCreatePerspective(ctxOf(w), {name: "林间"}));
        const linId = lin.ids[lin.ok.createdId!]!;
        const cheng = apply(w, composeCreatePerspective(ctxOf(w), {name: "城中"}));
        const chengId = cheng.ids[cheng.ok.createdId!]!;

        // 3 段讲述（第 2 章两段、第 3 章一段且第 3 章那拍随后撤销，照样算用着）
        const b1 = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "一", told: []});
        const b2 = w.change({kind: "chapter", chapter: "2", key: 2}, {text: "二", told: []});
        const b3 = w.change({kind: "chapter", chapter: "3", key: 1}, {text: "三", told: []});
        apply(w, await composeTellInChapter(ctxOf(w), {beatId: b1, chapter: "2", perspective: linId}));
        apply(w, await composeTellInChapter(ctxOf(w), {beatId: b2, chapter: "2", perspective: linId}));
        apply(w, await composeTellInChapter(ctxOf(w), {beatId: b3, chapter: "3", perspective: linId}));
        apply(w, composeDeleteBeat(ctxOf(w), b3));

        // 删除被拒，带最早章号 2 与总段数 3
        expect(composeDeletePerspective(ctxOf(w), linId)).toMatchObject({
            ok: false,
            code: "perspective-in-use",
            params: {count: 3, earliestChapter: "2"},
        });

        // 并进“城中”并删除：这次修订 puts 只有 1 项（只改“林间”记录）
        const mergeCmd = mustOk(composeMergePerspective(ctxOf(w), linId, chengId));
        expect(mergeCmd.puts).toHaveLength(1);
        expect(mergeCmd.puts[0]!.ref).toEqual({kind: "record", id: linId});
        const merged = apply(w, mergeCmd);
        expect(w.world.data.records.get(linId)?.deleted).toBe(true);
        expect(w.world.data.records.get(linId)?.mergedInto).toBe(chengId);
        expect(resolvePerspective(w.view(), linId)?.id).toBe(chengId);
        expect(chapterTellingsView(w.view(), "2").map((t) => t.perspectiveId)).toEqual([chengId, chengId]);

        // 并进后在旁边讲进一章（走缺省视角）：自动解析成“城中”，不撞 ref-invalid
        const b4 = w.change({kind: "chapter", chapter: "2", key: 3}, {text: "四", told: []});
        const beside = apply(w, await composeTellInChapter(ctxOf(w), {beatId: b4, chapter: "2"}));
        expect(getBeat(w, b4).told[0]!.marks).toEqual([{kind: MARK_IDS.tellingPerspective, version: 1, perspective: chengId}]);
        revert(w, beside.revision);

        // 撤销后都回来
        revert(w, merged.revision);
        expect(w.world.data.records.get(linId)?.deleted).not.toBe(true);
        expect(chapterTellingsView(w.view(), "2").map((t) => t.perspectiveId)).toEqual([linId, linId]);
    });

    it("验收 8：作者的操作守住一场戏（p1 后另起一场建后果排在 p3 后；无先后拍 Q 讲进章避开 S 排在 p3 后；无 spanBroken）", async () => {
        const w = new PlotWorld(["1", "2"]);
        const p1 = w.change({kind: "chapter", chapter: "1", key: 1}, {
            text: "p1",
            told: [{source: "outline", chapter: "1", order: 1, anchor: "p1"}],
        });
        const p2 = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "p2",
            causedBy: [{change: p1}],
            told: [{source: "outline", chapter: "1", order: 3, anchor: "p2"}],
        });
        const p3 = w.change({kind: "chapter", chapter: "1", key: 3}, {
            text: "p3",
            causedBy: [{change: p2}],
            told: [{source: "outline", chapter: "1", order: 4, anchor: "p3"}],
        });
        apply(w, composeJoinScene(ctxOf(w), {beatIds: [p1, p2, p3], title: "场 S"}));

        // 在 p1 后面另起一场建后果 -> 新拍排在 p3 之后
        const created = apply(w, composeCreateBeat(ctxOf(w), {
            text: "另起一场的后果",
            relativeTo: {beatId: p1, direction: "after", joinScene: false},
            causedBy: [{change: p1}],
        }));
        const newBeatId = created.ids[created.ok.createdId!]!;
        expect(created.ok.receipt.avoidedScene?.direction).toBe("after");
        expect(getBeat(w, newBeatId).at! > getBeat(w, p3).at!).toBe(true);

        // 无先后拍 Q 讲在第 1 章 p1 与 p2 之间（内核首选落点落在 p1 紧后面即 S 跨度内）-> 自动排在 p3 之后
        const q = w.change({kind: "unscheduled"}, {text: "Q", told: []});
        const told = apply(w, await composeTellInChapter(ctxOf(w), {beatId: q, chapter: "1", insertIndex: 1, anchor: "Q"}, kernelPreview(w)));
        expect(told.ok.receipt.avoidedScene?.direction).toBe("after");
        expect(getBeat(w, q).at! > getBeat(w, p3).at!).toBe(true);
        expect(sceneSpanBroken(w.view(), {kind: "chapter", chapter: "2", edge: "end"}, "planned")).toEqual([]);
    });

    it("验收 9 与输出 12–15：失联正文讲述不讲了成功、生效正文讲述拒成 telling-written、跨章挪正文讲述内核拒成 written-telling-moved、接缝清 sceneBreak", async () => {
        const w = new PlotWorld(["1", "2", "4"]);
        w.texts.set("4", "这一句还在正文里。\n");
        const sc = w.publish([{ref: {kind: "record", id: "tmp:sc"}, after: {id: "tmp:sc", kind: RECORD_IDS.beatScene, version: 1, data: {title: "一"}} satisfies PluginRecord}])["tmp:sc"]!;
        const pId = apply(w, composeCreatePerspective(ctxOf(w), {name: "主视角"})).ids["tmp:perspective"]!;

        const writtenBeat = w.change({kind: "chapter", chapter: "4", key: 1}, {
            text: "正文拍",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "chapter", chapter: "4", order: 1, quote: "这一句还在正文里", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pId}]}],
        });
        const secondBeat = w.change({kind: "chapter", chapter: "4", key: 2}, {
            text: "第二拍",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "outline", chapter: "4", order: 2, anchor: "二", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pId}]}],
        });
        const t1 = getBeat(w, writtenBeat).told[0]!.id;
        const t2 = getBeat(w, secondBeat).told[0]!.id;

        // 切换显式分场
        apply(w, composeToggleSceneBreak(ctxOf(w), "4", secondBeat, t2, true));
        expect(chapterTellingsView(w.view(), "4")[1]!.effectiveBreak).toBe(true);

        // 生效正文讲述“不讲了”被拒 telling-written
        expect(composeUntell(ctxOf(w), writtenBeat, t1)).toMatchObject({ok: false, code: "telling-written"});

        // 正文删掉那一句 -> 讲述失联、样子未写
        w.texts.set("4", "正文全换了别的字。\n");
        expect(beatLook(w.view(), getBeat(w, writtenBeat)).look).toBe("unwritten");

        // 跨章挪失联正文讲述 -> 内核拒成 written-telling-moved
        const crossMove = mustOk(composeMoveTellings(ctxOf(w), {items: [{changeId: writtenBeat, tellingId: t1}], toChapter: "2"}));
        const movedRes = w.world.publish({requestId: "cross-written", by: {kind: "author"}, what: "edit", title: "跨章", baseVersion: w.world.version, puts: crossMove.puts}, "t");
        expect(movedRes.ok).toBe(false);
        if (!movedRes.ok) expect(JSON.stringify(movedRes.failure)).toContain("written-telling-moved");

        // 失联正文讲述“不讲了”成功，且原处下一条 t2 的 sceneBreak 被清掉
        apply(w, composeUntell(ctxOf(w), writtenBeat, t1));
        expect(getBeat(w, writtenBeat).told).toEqual([]);
        expect(beatLook(w.view(), getBeat(w, writtenBeat)).look).toBe("untold");
        expect((getBeat(w, secondBeat).told[0]!.marks ?? []).some((m) => m.kind === MARK_IDS.sceneBreak)).toBe(false);

        // 细纲讲述挪章 + 换视角
        apply(w, composeMoveTellings(ctxOf(w), {items: [{changeId: secondBeat, tellingId: t2}], toChapter: "1", perspective: null}));
        expect(getBeat(w, secondBeat).told[0]!.chapter).toBe("1");
        apply(w, composeSetTellingPerspective(ctxOf(w), secondBeat, t2, pId));
        expect(chapterTellingsView(w.view(), "1")[0]!.perspectiveId).toBe(pId);
    });
});

describe("plot.beats 失败码、整场拖动、标签/视角管理与建分叉复制（输出 2、4、5、7、9、18、21、23）", () => {
    it("删拍拒收 fork-beat / beat-written / decision-beat；删待定决策组拍清掉空组", () => {
        const w = new PlotWorld(["1", "2"]);
        w.texts.set("1", "写进正文的话。\n");
        const cut = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "切口"});
        apply(w, composeCreateFork(ctxOf(w), {text: "分叉", name: "子线", cut, type: "branch"}));
        expect(composeDeleteBeat(ctxOf(w), cut)).toMatchObject({ok: false, code: "fork-beat"});

        const written = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "写了", told: [{source: "chapter", chapter: "1", quote: "写进正文的话"}]});
        expect(composeDeleteBeat(ctxOf(w), written)).toMatchObject({ok: false, code: "beat-written", params: {chapter: "1"}});

        // 已定决策选中的拍 -> decision-beat；待定决策组里唯一一拍删掉后空组清掉
        const chosen = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "选中", certainty: "idea"});
        const pendingCand = w.change({kind: "chapter", chapter: "1", key: 4}, {text: "待定候选", certainty: "idea"});
        const decDecided = w.publish([{
            ref: {kind: "decision", id: "tmp:dd"},
            after: {id: "tmp:dd", text: "已定", status: "pending", about: [], groups: [{id: "g1", label: "甲", changes: [chosen]}], hints: []} satisfies Decision,
        }])["tmp:dd"]!;
        const decPending = w.publish([{
            ref: {kind: "decision", id: "tmp:dp"},
            after: {id: "tmp:dp", text: "待定", status: "pending", about: [], groups: [{id: "g1", label: "乙", changes: [pendingCand]}], hints: []} satisfies Decision,
        }])["tmp:dp"]!;
        const storedD = w.world.data.decisions.get(decDecided)!;
        const authReq: WriteRequest = {
            requestId: "auth-dec",
            by: {kind: "author"},
            what: "edit",
            title: "拍板",
            baseVersion: w.world.version,
            puts: [{ref: {kind: "decision", id: decDecided}, after: {...storedD, status: "decided", chosen: "g1", conclusion: "定甲"}}],
        };
        const res = w.world.publish({...authReq, authorizations: [signAuthorization(authReq, decDecided, "pending→decided")]}, "t");
        if (!res.ok) throw new Error(JSON.stringify(res.failure));
        w.world = res.world;

        expect(composeDeleteBeat(ctxOf(w), chosen)).toMatchObject({ok: false, code: "decision-beat", params: {decision: decDecided}});
        apply(w, composeDeleteBeat(ctxOf(w), pendingCand));
        expect(w.world.data.decisions.get(decPending)?.groups).toBeUndefined();
    });

    it("改先后与整场拖动：order-blocked、fork-cut、跨切口回执 crossedForkCuts、整场保持相对顺序", async () => {
        const w = new PlotWorld(["1", "2"]);
        const a = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "A"});
        const cut = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "切口"});
        const fork = apply(w, composeCreateFork(ctxOf(w), {text: "分叉", name: "子线", cut, type: "branch"}));
        const subLine = fork.ids["tmp:line"]!;

        const subBeat = w.change({kind: "chapter", chapter: "2", key: 1, line: subLine}, {text: "子线拍", line: subLine});
        // 子线拍不能排到切口之前 -> fork-cut
        expect(composeReorderBeat(ctxOf(w, subLine), subBeat, {kind: "before", beatId: cut})).toMatchObject({ok: false, code: "fork-cut"});

        // 主线因果链越界 -> order-blocked
        const c1 = w.change({kind: "chapter", chapter: "1", key: 5}, {text: "C1"});
        const c2 = w.change({kind: "chapter", chapter: "1", key: 6}, {text: "C2", causedBy: [{change: c1}]});
        expect(composeReorderBeat(ctxOf(w), c2, {kind: "before", beatId: c1})).toMatchObject({ok: false, code: "order-blocked", params: {blockedBy: c1}});

        // 父线拍挪过子线切口 -> 成功且回执提示 entered
        const cross = apply(w, composeReorderBeat(ctxOf(w), c1, {kind: "before", beatId: a}));
        expect(cross.ok.receipt.crossedForkCuts).toEqual([{line: subLine, direction: "entered"}]);

        // 整场改先后 + 加进一场跨线拒成 scene-line
        const s1 = w.change({kind: "chapter", chapter: "2", key: 10}, {text: "场拍1"});
        const s2 = w.change({kind: "chapter", chapter: "2", key: 11}, {text: "场拍2", causedBy: [{change: s1}]});
        const sc = apply(w, composeJoinScene(ctxOf(w), {beatIds: [s1, s2], title: "整场"})).ids["tmp:scene"]!;
        expect(await composeAddToScene(ctxOf(w, subLine), {beatId: subBeat, sceneId: sc, position: {after: s1}}, kernelPreview(w))).toMatchObject({ok: false, code: "scene-line"});
        apply(w, composeReorderScene(ctxOf(w), sc, {kind: "after", beatId: a}));
        expect(getBeat(w, s1).at! > getBeat(w, a).at!).toBe(true);
        expect(getBeat(w, s2).at! > getBeat(w, s1).at!).toBe(true);

        // 辅助方法：改场名/地点、前因 note、删除前因、标志与地点
        apply(w, composeUpdateScene(ctxOf(w), sc, {title: "改名", place: {label: "山顶"}}));
        apply(w, composeSetCauseNote(ctxOf(w), s2, s1, "顺承"));
        apply(w, composeRemoveCause(ctxOf(w), s2, s1));
        apply(w, composeSetBeatFlags(ctxOf(w), s1, {standalone: true, opening: true, ending: true}));
        apply(w, composeSetBeatPlace(ctxOf(w), s1, {label: "山腰"}));
        expect(getBeat(w, s1).standalone).toBe(true);
    });

    it("视角与标签目录：name-taken、perspective-chapters、调色板自动挑未用格、label-unknown、排序与合并", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const p1 = apply(w, composeCreatePerspective(ctxOf(w), {name: "甲", start: "1", retired: "3"})).ids["tmp:perspective"]!;
        const p2 = apply(w, composeCreatePerspective(ctxOf(w), {name: "乙"})).ids["tmp:perspective"]!;
        expect(composeCreatePerspective(ctxOf(w), {name: " 甲 "})).toMatchObject({ok: false, code: "name-taken"});
        expect(composeCreatePerspective(ctxOf(w), {name: "丙", start: "99"})).toMatchObject({ok: false, code: "perspective-chapters"});
        expect(composeCreatePerspective(ctxOf(w), {name: "丙", start: "3", retired: "1"})).toMatchObject({ok: false, code: "perspective-chapters"});
        apply(w, composeUpdatePerspective(ctxOf(w), p1, {retired: "2"}));
        apply(w, composeReorderPerspectives(ctxOf(w), [p2, p1]));
        expect(listPerspectives(w.view()).map((p) => p.id)).toEqual([p2, p1]);

        const l1 = apply(w, composeCreateLabel(ctxOf(w), {name: "主线"})).ids["tmp:label"]!;
        const l2 = apply(w, composeCreateLabel(ctxOf(w), {name: "支线"})).ids["tmp:label"]!;
        expect((w.world.data.records.get(l1)!.data as {color: string}).color).toBe(PALETTE_COLORS[0]);
        expect((w.world.data.records.get(l2)!.data as {color: string}).color).toBe(PALETTE_COLORS[1]);
        expect(composeCreateLabel(ctxOf(w), {name: "主线"})).toMatchObject({ok: false, code: "name-taken"});

        const beat = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "打标签"});
        apply(w, composeSetBeatLabels(ctxOf(w), beat, [l1, l2]));
        apply(w, composeUpdateLabel(ctxOf(w), l1, {hidden: true}));
        expect(beatCardColor(w.view(), getBeat(w, beat))).toBe(PALETTE_COLORS[1]);

        // 合并标签 + 删除标签，拍上写已删标签拒成 label-unknown
        apply(w, composeMergeLabel(ctxOf(w), l2, l1));
        expect(composeSetBeatLabels(ctxOf(w), beat, [l2])).toMatchObject({ok: false, code: "label-unknown"});
        expect(beatLabels(w.view(), getBeat(w, beat)).map((item) => item.id)).toEqual([l1]);
        apply(w, composeDeleteLabel(ctxOf(w), l1));
        expect(beatLabels(w.view(), getBeat(w, beat))).toEqual([]);
    });

    it("输出 23：建分叉预览未讲拍并同批复制成子线设想拍（重写 when、保留共同过去 when、降级不可见 when、去 inScene、沿 mergedInto 解析标签）", async () => {
        const w = new PlotWorld(["1", "2"]);
        const lTarget = apply(w, composeCreateLabel(ctxOf(w), {name: "现标签"})).ids["tmp:label"]!;
        const lOld = apply(w, composeCreateLabel(ctxOf(w), {name: "旧标签"})).ids["tmp:label"]!;
        const sc = w.publish([{ref: {kind: "record", id: "tmp:sc"}, after: {id: "tmp:sc", kind: RECORD_IDS.beatScene, version: 1, data: {title: "旧场"}} satisfies PluginRecord}])["tmp:sc"]!;

        const past = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "共同过去"});
        const cut = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "切口"});
        const skipped = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "不复制的拍", told: []});
        const untold1 = w.change({kind: "chapter", chapter: "1", key: 4}, {
            text: "未讲拍 1",
            told: [],
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}, {kind: MARK_IDS.labels, version: 1, labels: [lOld]}],
            when: [
                {kind: "after", of: past, gap: {min: 1, max: 1, unit: "hour"}, basis: {kind: "author"}},
                {kind: "after", of: skipped, quote: "在那件不复制的事之后", basis: {kind: "author"}},
            ],
        });
        const untold2 = w.change({kind: "chapter", chapter: "1", key: 5}, {
            text: "未讲拍 2",
            told: [],
            when: [{kind: "after", of: untold1, gap: {min: 2, max: 2, unit: "hour"}, basis: {kind: "author"}}],
        });
        // 合并 lOld -> lTarget，复制时应沿 mergedInto 写成 lTarget 而不撞 ref-invalid
        apply(w, composeMergeLabel(ctxOf(w), lOld, lTarget));

        // 预览父线切口后未讲拍
        const previewed = await previewForkUntold(ctxOf(w), {text: "建分叉", name: "如果线", cut, type: "branch"}, kernelPreview(w));
        expect(previewed.ok).toBe(true);
        if (previewed.ok) expect(previewed.untold).toEqual(expect.arrayContaining([skipped, untold1, untold2]));

        // 只选 untold1、untold2 复制到子线
        const forked = apply(w, composeCreateFork(ctxOf(w), {text: "建分叉", name: "如果线", cut, type: "branch", copyBeatIds: [untold1, untold2]}));
        const subLine = forked.ids["tmp:line"]!;
        const copy1Id = forked.ids[forked.ok.receipt.copiedBeats![untold1]!]!;
        const copy2Id = forked.ids[forked.ok.receipt.copiedBeats![untold2]!]!;
        const copy1 = getBeat(w, copy1Id);
        const copy2 = getBeat(w, copy2Id);

        expect(copy1.certainty).toBe("idea");
        expect(copy1.line).toBe(subLine);
        expect(copy1.at).toBeUndefined();
        expect(beatSceneIdOf(copy1)).toBeNull();
        expect(copy1.marks).toEqual([{kind: MARK_IDS.labels, version: 1, labels: [lTarget]}]);
        // past 在共同过去里照指；skipped 不可见且有 quote 降级为 quote
        expect(copy1.when).toEqual([
            expect.objectContaining({kind: "after", of: past}),
            expect.objectContaining({kind: "quote", quote: "在那件不复制的事之后"}),
        ]);
        // untold2 指 untold1 改指 copy1Id
        expect(copy2.when).toEqual([expect.objectContaining({kind: "after", of: copy1Id})]);
    });

    it("回溯分叉：带倒回多久与带回字段，缺省紧跟触发处；改名、换种类、收尾与触发处；内核都收", () => {
        const w = new PlotWorld(["1", "2"]);
        const cut = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "平常的一天"});
        const later = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "雪停了"});
        const trigger = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "钟响"});
        const lastly = w.change({kind: "chapter", chapter: "2", key: 2}, {text: "钟又响"});
        const order = (id: string) => getBeat(w, id).at!;

        const made = apply(w, composeCreateFork(ctxOf(w), {text: "倒回去", name: "第二遍", cut, trigger, type: "rollback", back: {min: 3, max: 3, unit: "day"}, carry: []}));
        const fork = made.ids["tmp:fork"]!;
        const line = made.ids["tmp:line"]!;
        expect(getBeat(w, fork).fork).toMatchObject({cut, trigger, back: {min: 3, max: 3, unit: "day"}, carry: []});
        expect(order(fork) > order(trigger)).toBe(true);
        expect(order(fork) < order(lastly)).toBe(true);
        expect(order(fork) > order(later)).toBe(true);

        // 触发处挪到更晚：分叉跟过去，仍排在它后面
        apply(w, composeUpdateFork(ctxOf(w), {fork, name: "  第三遍 ", trigger: lastly, back: {word: "几天"}}));
        expect(getBeat(w, fork).fork).toMatchObject({line, name: "第三遍", trigger: lastly, back: {word: "几天"}});
        expect(order(fork) > order(lastly)).toBe(true);

        // 收尾要写明在哪一拍；写了就记下，改回接着走时一起去掉
        const finale = w.change({kind: "chapter", chapter: "2", key: 3}, {text: "新线的尾声", line});
        expect(composeUpdateFork(ctxOf(w), {fork, end: "stop"})).toMatchObject({ok: false, code: "invalid-input", params: {field: "endAt"}});
        apply(w, composeUpdateFork(ctxOf(w), {fork, end: "stop", endAt: finale}));
        expect(getBeat(w, fork).fork).toMatchObject({end: "stop", endAt: finale});
        apply(w, composeUpdateFork(ctxOf(w), {fork, end: "continue"}));
        expect(getBeat(w, fork).fork).not.toHaveProperty("endAt");

        // 换成别的种类：触发处与倒回多久一起去掉，内核才收
        apply(w, composeUpdateFork(ctxOf(w), {fork, type: "dream"}));
        expect(getBeat(w, fork).fork).toMatchObject({type: "dream", cut});
        expect(getBeat(w, fork).fork).not.toHaveProperty("trigger");
        expect(getBeat(w, fork).fork).not.toHaveProperty("back");

        expect(composeUpdateFork(ctxOf(w), {fork, name: "第三遍"})).toMatchObject({ok: true, puts: [], receipt: {noop: true}});
        expect(composeUpdateFork(ctxOf(w), {fork, name: " "})).toMatchObject({ok: false, code: "invalid-input"});
        expect(composeUpdateFork(ctxOf(w), {fork: cut, name: "x"})).toMatchObject({ok: false, code: "not-found"});
    });

    it("改分叉的带过去的值：没给就不动，空列表是一样都不带、不再补上缺省的，null 才交给内核照声明补", () => {
        const w = new PlotWorld(["1", "2"]);
        const xia = w.person("星瑕");
        const jin = w.person("星瑾");
        const cut = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "平常的一天"});
        const trigger = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "钟响"});
        const know = (entry: string) => ({entry, path: "know.知情"});
        const made = apply(w, composeCreateFork(ctxOf(w), {text: "倒回去", name: "第二遍", cut, trigger, type: "rollback", who: xia}));
        const fork = made.ids["tmp:fork"]!;
        const carried = () => getBeat(w, fork).fork!.carry;
        expect(carried()).toEqual([know(xia)]);

        apply(w, composeUpdateFork(ctxOf(w), {fork, carry: []}));
        expect(carried()).toEqual([]);
        apply(w, composeUpdateFork(ctxOf(w), {fork, name: "第三遍", who: undefined, back: undefined, carry: undefined}));
        expect(getBeat(w, fork).fork).toMatchObject({name: "第三遍", who: xia, carry: []});
        apply(w, composeUpdateFork(ctxOf(w), {fork, carry: [know(jin)]}));
        apply(w, composeUpdateFork(ctxOf(w), {fork, name: "第四遍"}));
        expect(carried()).toEqual([know(jin)]);
        apply(w, composeUpdateFork(ctxOf(w), {fork, carry: null}));
        expect(carried()).toEqual([know(xia)]);
    });

    it("合成一场 scene-join：各种非法条件逐一拒收", () => {
        const w = new PlotWorld(["1"]);
        const u = w.change({kind: "unscheduled"}, {text: "没先后"});
        const a = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "A"});
        const b = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "B（没连因果）"});

        expect(composeJoinScene(ctxOf(w), {beatIds: [a]})).toMatchObject({ok: false, code: "scene-join", params: {reason: "too-few"}});
        expect(composeJoinScene(ctxOf(w), {beatIds: [a, u]})).toMatchObject({ok: false, code: "scene-join", params: {reason: "unordered"}});
        expect(composeJoinScene(ctxOf(w), {beatIds: [a, b]})).toMatchObject({ok: false, code: "scene-join", params: {reason: "not-linear-chain"}});
    });

    it("编辑一拍各字段组合与新建并附加标签一次写入、撤销一次全回", () => {
        const w = new PlotWorld(["1"]);
        const xia = w.person("星瑕");
        const a = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "拍 A"});
        const b = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "拍 B"});

        // 建立同时组
        apply(w, composeSetSimultaneous(ctxOf(w), b, a));
        expect(getBeat(w, b).when?.length).toBe(1);

        // 改一句话（空串拒收、相同 noop、合法写入）
        expect(composeSetBeatText(ctxOf(w), b, "   ")).toMatchObject({ok: false, code: "invalid-input"});
        expect(mustOk(composeSetBeatText(ctxOf(w), b, "拍 B")).receipt.noop).toBe(true);
        apply(w, composeSetBeatText(ctxOf(w), b, "拍 B（改）"));
        expect(getBeat(w, b).text).toBe("拍 B（改）");

        // 改描述、参与者、时间（保留原有同时说法）、设定变化
        apply(w, composeSetBeatDescription(ctxOf(w), b, "补充描述"));
        apply(w, composeSetBeatCast(ctxOf(w), b, [{who: xia, role: "present"}]));
        apply(w, composeSetBeatWhen(ctxOf(w), b, [{kind: "quote", quote: "傍晚", basis: {kind: "author"}}]));
        apply(w, composeSetBeatPatches(ctxOf(w), b, []));
        const updated = getBeat(w, b);
        expect(updated.description).toBe("补充描述");
        expect(updated.cast).toEqual([{who: xia, role: "present"}]);
        expect(updated.when?.length).toBe(2);
        expect(updated.when?.some((stmt) => stmt.kind === "quote" && stmt.quote === "傍晚")).toBe(true);

        // 新建标签并加到这一拍上：一次修订同时建标签并挂标注，撤销一次两样都回去
        const attached = apply(w, composeCreateLabelAndAttach(ctxOf(w), b, "暗线"));
        const labelId = attached.ids[attached.ok.createdId!]!;
        expect(beatLabels(w.view(), getBeat(w, b)).map((item) => item.id)).toEqual([labelId]);
        expect(composeCreateLabelAndAttach(ctxOf(w), b, "暗线")).toMatchObject({ok: false, code: "name-taken"});

        revert(w, attached.revision);
        expect(beatLabels(w.view(), getBeat(w, b))).toEqual([]);
    });
});
