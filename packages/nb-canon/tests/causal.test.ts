/**
 * 剧情变更因果边（`causedBy`）、独立拍（`standalone`）、补偿还原 DAG 护栏与受限视图裁剪
 * （docs/specs/canon/model.md 输出 39 与验收 11、components.md 输出 18、revisions.md 输出 3）。
 * “因只能早于果”的写入拒收（`causal-inverted`）与作者显式的“接前因并调整”见 `causal-order.test.ts`。
 */

import {createHash} from "node:crypto";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, ChapterOrder, World, type Entry, type StoryChange, type WriteRequest} from "../src/index";
import {nodeFiles, WorldService} from "../src/node/index";
import {changeItem} from "../src/service/reads";
import {TellingLocator} from "../src/world/tellings";
import {memoryLock} from "./fixtures/faulty-files";
import {chapter, PANEL, PERSON, placedFields, type Placed} from "./fixtures/world";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const registry = buildRegistry([PANEL, PERSON]);
const order = new ChapterOrder(["ch1", "ch2", "ch3"]);

function freshWorld(): World {
    return World.empty({order, registry, chapterText: () => "", digest, reductions: () => undefined});
}

let seq = 0;
function req(baseVersion: number, puts: WriteRequest["puts"], title = "改动"): WriteRequest {
    return {requestId: `causal-${String(++seq)}`, by: {kind: "author"}, what: "edit", title, baseVersion, puts};
}

/** 定了、已记账的变更；位置写成“第几章、章内序号”，换成先后键与这一章的细纲讲述（读取位置“这一章末尾”靠讲述换算）。 */
function makeChange(id: string, at: Placed, extra: Partial<StoryChange> = {}): StoryChange {
    const placed = placedFields(id, at);
    return {
        id,
        text: id,
        booked: true,
        ...placed,
        // 新讲述不带 id，写入时发。
        told: placed.told.map(({id: _told, ...told}) => told) as StoryChange["told"],
        involves: [],
        patches: [],
        status: "active",
        by: {kind: "author"},
        ...extra,
    };
}

function mustPublish(world: World, request: WriteRequest) {
    const result = world.publish(request, "2026-12-07T00:00:00.000Z");
    if (!result.ok) throw new Error(`unexpected publish failure: ${JSON.stringify(result.failure)}`);
    return result;
}

describe("canon.model 输出 39 / 验收 11(a)：同批 tmp: 互引", () => {
    test("同一请求新建前因与后果，tmp: 自动替换为正式 id，“为什么”照存", () => {
        const w0 = freshWorld();
        const r = mustPublish(w0, req(0, [
            {ref: {kind: "change", id: "tmp:cause"}, after: makeChange("tmp:cause", {kind: "chapter", chapter: "ch1", key: 10})},
            {ref: {kind: "change", id: "tmp:effect"}, after: makeChange("tmp:effect", {kind: "chapter", chapter: "ch3", key: 10}, {causedBy: [{change: "tmp:cause", note: "因为她丢了钥匙"}]})},
        ]));
        const causeId = r.ids["tmp:cause"]!;
        const effectId = r.ids["tmp:effect"]!;
        const stored = r.world.object({kind: "change", id: effectId}) as StoryChange;
        expect(stored.causedBy).toEqual([{change: causeId, note: "因为她丢了钥匙"}]);
        expect(r.revision.refs).toContainEqual({path: "causedBy[0].change", target: {kind: "change", id: causeId}});
    });

    test("同批 tmp: 互引成环被拒收，报错码 invalid-causal 且带 ref 与 path", () => {
        const w0 = freshWorld();
        const r = w0.publish(req(0, [
            {ref: {kind: "change", id: "tmp:a"}, after: makeChange("tmp:a", chapter("ch1", 1), {causedBy: [{change: "tmp:b"}]})},
            {ref: {kind: "change", id: "tmp:b"}, after: makeChange("tmp:b", {kind: "chapter", chapter: "ch2", key: 1}, {causedBy: [{change: "tmp:a"}]})},
        ]), "2026-12-07T00:00:00.000Z");
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.failure.code).toBe("validation-failed");
        if (r.failure.code !== "validation-failed") return;
        expect(r.failure.problems.some((p) => p.code === "invalid-causal" && p.path === "causedBy[0]" && p.ref?.kind === "change")).toBe(true);
    });
});

describe("canon.model 验收 11(b)：跨修订依赖与补偿还原 DAG 护栏", () => {
    test("单独还原被 causedBy 引用的前因修订报 has-dependents；withDependents: true 一起还原", () => {
        const r1 = mustPublish(freshWorld(), req(0, [{ref: {kind: "change", id: "tmp:a"}, after: makeChange("tmp:a", chapter("ch1", 1))}]));
        const aId = r1.ids["tmp:a"]!;
        const r2 = mustPublish(r1.world, req(r1.world.version, [{ref: {kind: "change", id: "tmp:b"}, after: makeChange("tmp:b", {kind: "chapter", chapter: "ch2", key: 1}, {causedBy: [{change: aId}]})}]));
        const blocked = r2.world.revert(r1.revision.id, false, {requestId: "rev-block", by: {kind: "author"}}, "2026-12-07T00:00:01.000Z");
        expect(blocked).toEqual({ok: false, failure: {code: "has-dependents", dependents: [r2.revision.id]}});

        const both = r2.world.revert(r1.revision.id, true, {requestId: "rev-both", by: {kind: "author"}}, "2026-12-07T00:00:02.000Z");
        expect(both.ok).toBe(true);
        if (!both.ok) return;
        expect(both.world.object({kind: "change", id: aId})).toBeUndefined();
        expect(both.world.object({kind: "change", id: r2.ids["tmp:b"]!})).toBeUndefined();
    });

    test("A→B 被修订 R 移除，后续修订 S 加 B→A，单独还原 R 恢复 A→B 会成环：previewRevert 与 revert 均拒收 invalid-causal", () => {
        const r0 = mustPublish(freshWorld(), req(0, [
            {ref: {kind: "change", id: "tmp:a"}, after: makeChange("tmp:a", chapter("ch1", 1))},
            {ref: {kind: "change", id: "tmp:b"}, after: makeChange("tmp:b", {kind: "chapter", chapter: "ch2", key: 1}, {causedBy: [{change: "tmp:a"}]})},
        ]));
        const aId = r0.ids["tmp:a"]!;
        const bId = r0.ids["tmp:b"]!;
        const a0 = r0.world.object({kind: "change", id: aId}) as StoryChange;
        const b0 = r0.world.object({kind: "change", id: bId}) as StoryChange;
        // 修订 R：去掉 B 的前因 A。
        const rDrop = mustPublish(r0.world, req(r0.world.version, [{ref: {kind: "change", id: bId}, after: {...b0, causedBy: []}}]));
        // 修订 S：只改 A，让 A.causedBy = [B]（与 R 不共享修改对象，R 无后续依赖）。B 排在 A 后面，所以带 `adjust` 把 A 挪到 B 之后（输出 28）。
        const rFlip = mustPublish(rDrop.world, {...req(rDrop.world.version, [{ref: {kind: "change", id: aId}, after: {...a0, causedBy: [{change: bId}]}}]), adjust: {moves: [aId]}});

        const preview = rFlip.world.previewRevert(rDrop.revision.id, false, {requestId: "prev-cyc", by: {kind: "author"}}, "2026-12-07T00:00:03.000Z");
        expect("ok" in preview && preview.ok === false && preview.failure.code === "validation-failed").toBe(true);
        if ("ok" in preview && !preview.ok && preview.failure.code === "validation-failed") {
            expect(preview.failure.problems.some((p) => p.code === "invalid-causal")).toBe(true);
        }

        const reverted = rFlip.world.revert(rDrop.revision.id, false, {requestId: "rev-cyc", by: {kind: "author"}}, "2026-12-07T00:00:03.000Z");
        expect(reverted.ok).toBe(false);
        if (reverted.ok) return;
        expect(reverted.failure.code).toBe("validation-failed");
        if (reverted.failure.code !== "validation-failed") return;
        expect(reverted.failure.problems.some((p) => p.code === "invalid-causal")).toBe(true);
    });
});

describe("canon.model 验收 11(c)：差分校验、保留边与互斥", () => {
    test("自环、重复前因报 invalid-causal；standalone 与非空 causedBy 不互斥", () => {
        const r0 = mustPublish(freshWorld(), req(0, [{ref: {kind: "change", id: "tmp:a"}, after: makeChange("tmp:a", chapter("ch1", 1))}]));
        const aId = r0.ids["tmp:a"]!;
        const a0 = r0.world.object({kind: "change", id: aId}) as StoryChange;

        const selfLoop = r0.world.publish(req(r0.world.version, [{ref: {kind: "change", id: aId}, after: {...a0, causedBy: [{change: aId}]}}]), "2026-12-07T00:00:00.000Z");
        expect(selfLoop.ok).toBe(false);
        if (!selfLoop.ok && selfLoop.failure.code === "validation-failed") {
            expect(selfLoop.failure.problems[0]).toMatchObject({code: "invalid-causal", ref: {kind: "change", id: aId}, path: "causedBy[0]"});
        }

        const dup = r0.world.publish(req(r0.world.version, [{ref: {kind: "change", id: "tmp:b"}, after: makeChange("tmp:b", {kind: "chapter", chapter: "ch2", key: 1}, {causedBy: [{change: aId}, {change: aId}]})}]), "2026-12-07T00:00:00.000Z");
        expect(dup.ok).toBe(false);
        if (!dup.ok && dup.failure.code === "validation-failed") {
            expect(dup.failure.problems).toContainEqual(expect.objectContaining({code: "invalid-causal", path: "causedBy[1]"}));
        }

        // 日常拍与前因不互斥：带着前因的日常拍照常通过，也能再当别人的前因。
        const standalone = mustPublish(r0.world, req(r0.world.version, [{ref: {kind: "change", id: "tmp:c"}, after: makeChange("tmp:c", {kind: "chapter", chapter: "ch2", key: 2}, {standalone: true, causedBy: [{change: aId}]})}]));
        const cId = standalone.ids["tmp:c"]!;
        const downstream = standalone.world.publish(req(standalone.world.version, [{ref: {kind: "change", id: "tmp:d"}, after: makeChange("tmp:d", {kind: "chapter", chapter: "ch3", key: 1}, {causedBy: [{change: cId}]})}]), "2026-12-07T00:00:01.000Z");
        expect(downstream.ok).toBe(true);
    });

    test("前因已撤销后：下游改无关字段且原样保留旧边放行；新增指向 undone 或不存在目标的边拒收", () => {
        const r0 = mustPublish(freshWorld(), req(0, [
            {ref: {kind: "change", id: "tmp:a"}, after: makeChange("tmp:a", chapter("ch1", 1))},
            {ref: {kind: "change", id: "tmp:b"}, after: makeChange("tmp:b", {kind: "chapter", chapter: "ch2", key: 1}, {causedBy: [{change: "tmp:a"}]})},
        ]));
        const aId = r0.ids["tmp:a"]!;
        const bId = r0.ids["tmp:b"]!;
        const a0 = r0.world.object({kind: "change", id: aId}) as StoryChange;
        const b0 = r0.world.object({kind: "change", id: bId}) as StoryChange;
        const rUndone = mustPublish(r0.world, req(r0.world.version, [{ref: {kind: "change", id: aId}, after: {...a0, status: "undone"}}]));

        // 保留旧边，只改 text：必须放行。
        const keepOld = rUndone.world.publish(req(rUndone.world.version, [{ref: {kind: "change", id: bId}, after: {...b0, text: "润色文字"}}]), "2026-12-07T00:00:01.000Z");
        expect(keepOld.ok).toBe(true);

        // 新增一条指向 undone 的边：必须拒收。
        const addUndone = rUndone.world.publish(req(rUndone.world.version, [{ref: {kind: "change", id: "tmp:c"}, after: makeChange("tmp:c", {kind: "chapter", chapter: "ch3", key: 1}, {causedBy: [{change: aId}]})}]), "2026-12-07T00:00:02.000Z");
        expect(addUndone.ok).toBe(false);
        if (!addUndone.ok && addUndone.failure.code === "validation-failed") {
            expect(addUndone.failure.problems).toContainEqual(expect.objectContaining({code: "invalid-causal", path: "causedBy[0]"}));
        }

        // 新增一条指向不存在变更的边：必须拒收。
        const addMissing = rUndone.world.publish(req(rUndone.world.version, [{ref: {kind: "change", id: "tmp:d"}, after: makeChange("tmp:d", {kind: "chapter", chapter: "ch3", key: 2}, {causedBy: [{change: "ch-missing"}]})}]), "2026-12-07T00:00:03.000Z");
        expect(addMissing.ok).toBe(false);
        if (!addMissing.ok && addMissing.failure.code === "validation-failed") {
            expect(addMissing.failure.problems).toContainEqual(expect.objectContaining({code: "invalid-causal", path: "causedBy[0]"}));
        }
    });
});

describe("canon.model 输出 39：受限视图裁剪 causedBy 不可见端点", () => {
    let root = "";
    let service: WorldService | null = null;
    beforeEach(async () => {
        root = await createTestTmpRoot("nb-canon-causal-view");
    });
    afterEach(async () => {
        await service?.stop();
        service = null;
        await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
    });

    test("viewed().changes() 与 viewed().presence() 只保留截止位置内可见的前因 id", async () => {
        const opened = await WorldService.open({
            files: nodeFiles,
            lock: memoryLock(),
            logDir: join(root, ".nbook", "world", "log"),
            sideDir: join(root, ".nbook", "world"),
            cachePath: join(root, ".nbook", "cache", "reductions.jsonl"),
            chapterText: () => "",
            digest,
            clock: () => 0,
            now: () => "2026-12-07T00:00:00.000Z",
        }, {chapters: ["ch1", "ch2", "ch3"], registry});
        if ("code" in opened) throw new Error(opened.code);
        service = opened;

        const person: Entry = {id: "tmp:p", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {}}};
        const pub = await service.publish(req(service.status().version, [
            {ref: {kind: "entry", id: "tmp:p"}, after: person},
            {ref: {kind: "change", id: "tmp:past"}, after: makeChange("tmp:past", chapter("ch1", 1))},
            {ref: {kind: "change", id: "tmp:future"}, after: makeChange("tmp:future", {kind: "unscheduled"})},
            {ref: {kind: "change", id: "tmp:now"}, after: makeChange("tmp:now", {kind: "chapter", chapter: "ch1", key: 2}, {causedBy: [{change: "tmp:past"}, {change: "tmp:future"}], cast: [{who: "tmp:p", role: "present"}]})},
        ]));
        if (!pub.ok) throw new Error(JSON.stringify(pub.failure));
        const pastId = pub.ids["tmp:past"]!;
        const nowId = pub.ids["tmp:now"]!;
        const personId = pub.ids["tmp:p"]!;

        const grant = service.openView({viewer: null, line: "main", until: {kind: "chapter", chapter: "ch1", edge: "end"}, purpose: "test"});
        if (typeof grant === "string" || !("token" in grant)) throw new Error(JSON.stringify(grant));
        const viewed = service.viewed(grant.token);

        const changesRead = viewed.changes();
        if (typeof changesRead === "string") throw new Error(changesRead);
        const nowItem = changesRead.items.find((item) => item.change.id === nowId);
        expect(nowItem?.change.causedBy).toEqual([{change: pastId}]);

        const presenceRead = viewed.presence(personId);
        if (typeof presenceRead === "string") throw new Error(presenceRead);
        expect(presenceRead.items[0]?.change.causedBy).toEqual([{change: pastId}]);
    });
});

describe("canon.model 输出 39：读取时前因的分类", () => {
    /** 主线 M1、M2（M2 在第 3 章）；从 M1 分出的分支上，X 以 M1 与 M2 为前因：M1 在分支的视图里是普通前因，M2 在切口之后、是祖先线上跨世界线的。 */
    function branched() {
        const base = mustPublish(freshWorld(), req(0, [
            {ref: {kind: "change", id: "tmp:m1"}, after: makeChange("tmp:m1", chapter("ch1", 1))},
            {ref: {kind: "change", id: "tmp:m2"}, after: makeChange("tmp:m2", chapter("ch3", 1))},
            {ref: {kind: "change", id: "tmp:q"}, after: makeChange("tmp:q", chapter("ch3", 5), {causedBy: [{change: "tmp:m2"}]})},
        ]));
        const [m1, m2, q] = [base.ids["tmp:m1"]!, base.ids["tmp:m2"]!, base.ids["tmp:q"]!];
        const forked = mustPublish(base.world, req(base.world.version, [
            {ref: {kind: "change", id: "tmp:f"}, after: makeChange("tmp:f", chapter("ch1", 5), {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: m1, type: "branch"}})},
            {ref: {kind: "change", id: "tmp:x"}, after: makeChange("tmp:x", chapter("ch2", 1), {line: "tmp:l", causedBy: [{change: m1}, {change: m2}]})},
        ]));
        return {world: forked.world, m1, m2, q, x: forked.ids["tmp:x"]!, line: forked.ids["tmp:l"]!};
    }
    const locator = (world: World) => new TellingLocator(() => "", () => world.options.order);
    const kinds = (world: World, id: string) => changeItem(world, world.data.changes.get(id)!, "main", locator(world)).causes?.map((cause) => [cause.change, cause.kind]);

    test("同线或在视图里的前因是普通的；在祖先线上、切口之后的是跨世界线的；没有前因的变更不带这一项", () => {
        const {world, m1, m2, q, x} = branched();
        expect(kinds(world, x)).toEqual([[m1, "ordinary"], [m2, "cross-line"]]);
        expect(kinds(world, q)).toEqual([[m2, "ordinary"]]);
        expect(kinds(world, m1)).toBeUndefined();
    });

    test("在子孙线或旁支线上的前因（旧数据里才有，写入时已拒收）是够不着的；按当前的线树算，改线树后分类跟着变", () => {
        const {world, m2, q, line} = branched();
        // 把 M2 移到分支线上：主线上的 Q 的前因成了子孙线上的变更。
        const moved = World.replay([...world.revisions, {...world.revisions.at(-1)!, id: "r99", version: world.version + 1, requestId: "legacy", ops: [{ref: {kind: "change" as const, id: m2}, kind: "modify" as const, fields: [{path: "line", after: line}]}]} as never], world.options);
        expect(kinds(moved, q)).toEqual([[m2, "unreachable"]]);
    });
});
