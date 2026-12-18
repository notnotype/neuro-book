/**
 * 因只能早于果，接前因并调整（docs/specs/canon/revisions.md 输出 28、场景 9；model.md 输出 39 的硬规则）：
 * 倒置的写入整次拒收；带 `adjust` 的写入把要挪的后果整体挪到前因紧后面。
 */

import {createHash} from "node:crypto";

import {generateKeyBetween} from "fractional-indexing";
import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type StoryChange, type WriteRequest} from "../src/index";
import {World, type Problem, type WriteResult} from "../src/world/world";
import {chapter, PANEL, PERSON, placedFields, type Placed} from "./fixtures/world";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const registry = buildRegistry([PANEL, PERSON]);

function freshWorld(): World {
    return World.empty({order: new ChapterOrder(["ch1", "ch2", "ch3"]), registry, chapterText: () => "", digest, reductions: () => undefined});
}

let seq = 0;
function req(world: World, puts: WriteRequest["puts"], extra: Partial<WriteRequest> = {}): WriteRequest {
    return {requestId: `co-${String(++seq)}`, by: {kind: "author"}, what: "edit", title: "改动", baseVersion: world.version, puts, ...extra};
}

function beat(id: string, at: Placed, extra: Partial<StoryChange> = {}): StoryChange {
    const placed = placedFields(id, at);
    return {id, text: id, booked: true, ...placed, told: placed.told.map(({id: _told, ...told}) => told) as StoryChange["told"], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra};
}

const put = (change: StoryChange) => ({ref: {kind: "change" as const, id: change.id}, after: change});

function publish(world: World, request: WriteRequest) {
    const result = world.publish(request, "2026-12-16T00:00:00.000Z");
    if (!result.ok) throw new Error(`unexpected publish failure: ${JSON.stringify(result.failure)}`);
    return result;
}

const problemsOf = (result: WriteResult): Problem[] => {
    if (result.ok || result.failure.code !== "validation-failed") throw new Error(`expected validation-failed, got ${JSON.stringify(result)}`);
    return [...result.failure.problems];
};

const simultaneous = (of: string) => ({when: [{kind: "after" as const, of, gap: {min: 0, max: 0, unit: "day" as const}, basis: {kind: "author" as const}}]});

/** 场景 9 的世界：A 在第 2 章；B、B2（以 B 为前因）、同时于 B 的 B′ 都在第 1 章，先后都早于 A；D 也在第 1 章。 */
function scenario() {
    let world = freshWorld();
    const first = publish(world, req(world, [
        put(beat("tmp:b", chapter("ch1", 1))),
        put(beat("tmp:a", chapter("ch2", 1))),
        put(beat("tmp:x", chapter("ch2", 2))),
    ]));
    world = first.world;
    const [b, a, x] = [first.ids["tmp:b"]!, first.ids["tmp:a"]!, first.ids["tmp:x"]!];
    const second = publish(world, req(world, [
        put(beat("tmp:b2", chapter("ch1", 2), {causedBy: [{change: b}]})),
        put(beat("tmp:bp", chapter("ch1", 3), simultaneous(b))),
        put(beat("tmp:d", chapter("ch1", 4))),
    ]));
    world = second.world;
    return {world, b, a, x, b2: second.ids["tmp:b2"]!, bp: second.ids["tmp:bp"]!, d: second.ids["tmp:d"]!};
}

const keyOf = (world: World, id: string): string => world.data.changes.get(id)!.at!;
const withCause = (world: World, id: string, cause: string): StoryChange => ({...world.data.changes.get(id)!, causedBy: [...(world.data.changes.get(id)!.causedBy ?? []), {change: cause}]});

describe("canon.revisions 输出 28、场景 9：接前因并调整", () => {
    test("给先后更早的 B 接上前因 A 的普通写入整次拒收：详情列出倒置的边 A→B 与要挪的 B、同时的 B′、以 B 为前因的 B2", () => {
        const {world, a, b, b2, bp} = scenario();
        const problems = problemsOf(world.publish(req(world, [put(withCause(world, b, a))]), "t"));
        expect(problems.map((problem) => problem.code)).toEqual(["causal-inverted"]);
        const detail = problems[0]!.detail as {inversions: {cause: string; effect: string}[]; moves: string[]};
        expect(detail.inversions).toEqual([{cause: a, effect: b}]);
        expect([...detail.moves].sort()).toEqual([b, b2, bp].sort());
        // 世界没有变。
        expect(world.data.changes.get(b)!.causedBy).toBeUndefined();
    });

    test("带 adjust 的写入：三条整体挪到 A 紧后面、相对先后不变，impact.moved 列出它们；还要给 B 加后果 B3 时同样的 adjust 得到 adjust-mismatch", () => {
        const {world, a, b, b2, bp, x} = scenario();
        const request = req(world, [put(withCause(world, b, a))], {adjust: {moves: [b, b2, bp]}});
        const preview = world.preview(request, "t");
        const result = publish(world, request);
        expect(result.revision.impact.moved?.map((item) => item.change).sort()).toEqual([b, b2, bp].sort());
        const next = result.world;
        expect(keyOf(next, a) < keyOf(next, b)).toBe(true);
        expect(keyOf(next, b) < keyOf(next, b2)).toBe(true);
        expect(keyOf(next, b2) < keyOf(next, bp)).toBe(true);
        expect(keyOf(next, bp) < keyOf(next, x)).toBe(true);
        // 预览与发布给出同样的挪动。
        expect(preview.ok && preview.revision.impact.moved).toEqual(result.revision.impact.moved);
        // B 的改动（前因）与它的挪动在同一项里，别的操作没有被覆盖。
        const bOps = result.revision.ops.filter((op) => op.kind !== "chapters" && op.ref.id === b);
        expect(bOps).toHaveLength(1);

        // 之间别的修订给 B 加了后果 B3（先后也早于 A）：同样的 adjust 过期。
        const withB3 = publish(world, req(world, [put(beat("tmp:b3", chapter("ch1", 5), {causedBy: [{change: b}]}))]));
        const stale = withB3.world.publish(req(withB3.world, [put(withCause(withB3.world, b, a))], {adjust: {moves: [b, b2, bp]}}), "t");
        expect(stale.ok).toBe(false);
        if (stale.ok || stale.failure.code !== "adjust-mismatch") throw new Error("expected adjust-mismatch");
        expect([...stale.failure.moves].sort()).toEqual([b, b2, bp, withB3.ids["tmp:b3"]!].sort());
        expect(stale.failure.inversions).toEqual([{cause: a, effect: b}]);
    });

    test("两条边共用一个前因：B、B′、B2、D 按原来的先后一起挪到 A 紧后面，与两条边在请求里的先后无关", () => {
        const {world, a, b, b2, bp, d} = scenario();
        const puts = [put(withCause(world, d, a)), put(withCause(world, b, a))];
        const result = publish(world, req(world, puts, {adjust: {moves: [b, b2, bp, d]}}));
        const keys = [b, b2, bp, d].map((id) => keyOf(result.world, id));
        expect(keys).toEqual([...keys].sort());
        expect(keys.every((key) => key > keyOf(result.world, a))).toBe(true);
        expect(result.revision.impact.moved).toHaveLength(4);
    });

    test("follow：剧情插件把一场戏的两拍排到 B2 之后，S1 的后果 S3 因此要跟着挪（第二次本能力的挪动）；照预览抄的 moves 才写得进去", () => {
        let world = freshWorld();
        const first = publish(world, req(world, [
            put(beat("tmp:a", chapter("ch2", 1))),
            put(beat("tmp:b", chapter("ch1", 1))),
            put(beat("tmp:s1", chapter("ch1", 5))),
            put(beat("tmp:s2", chapter("ch1", 6))),
        ]));
        world = first.world;
        const [a, b, s1, s2] = [first.ids["tmp:a"]!, first.ids["tmp:b"]!, first.ids["tmp:s1"]!, first.ids["tmp:s2"]!];
        const second = publish(world, req(world, [put(beat("tmp:b2", chapter("ch1", 2), {causedBy: [{change: b}]})), put(beat("tmp:s3", chapter("ch1", 7), {causedBy: [{change: s1}]}))]));
        world = second.world;
        const [b2, s3] = [second.ids["tmp:b2"]!, second.ids["tmp:s3"]!];
        const follow = [{changes: [s1, s2], after: b2}];

        // 只列 B、B2 的 adjust 过期：第二次挪动要多挪 S3。
        const short = world.publish(req(world, [put(withCause(world, b, a))], {adjust: {moves: [b, b2], follow}}), "t");
        if (short.ok || short.failure.code !== "adjust-mismatch") throw new Error("expected adjust-mismatch");
        expect([...short.failure.moves].sort()).toEqual([b, b2, s3].sort());

        const result = publish(world, req(world, [put(withCause(world, b, a))], {adjust: {moves: [b, b2, s3], follow}}));
        const next = result.world;
        const order = [a, b, b2, s1, s3, s2].map((id) => keyOf(next, id));
        expect(order).toEqual([...order].sort());
        expect(new Set(order).size).toBe(order.length);
        expect(result.revision.impact.moved?.map((item) => item.change).sort()).toEqual([b, b2, s1, s2, s3].sort());
    });

    test("follow 写错：after 在自己的 changes 里、changes 有重复、对象不存在，都是 invalid-at", () => {
        const {world, a, b, b2} = scenario();
        const attempt = (follow: {changes: string[]; after: string}[]) => problemsOf(world.publish(req(world, [put(withCause(world, b, a))], {adjust: {moves: [b, b2, ...[]], follow}}), "t"));
        expect(attempt([{changes: [b2], after: b2}]).map((problem) => problem.code)).toContain("invalid-at");
        expect(attempt([{changes: [b2, b2], after: a}]).map((problem) => problem.code)).toContain("invalid-at");
        expect(attempt([{changes: ["c9999"], after: a}]).map((problem) => problem.code)).toContain("invalid-at");
    });

    test("要挪的变更里有分叉的切口：整次拒收，原因 fork-anchor", () => {
        const {world, a, b} = scenario();
        const forked = publish(world, req(world, [
            put(beat("tmp:f", chapter("ch3", 1), {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: b, type: "branch"}} as Partial<StoryChange>)),
        ]));
        const problems = problemsOf(forked.world.publish(req(forked.world, [put(withCause(forked.world, b, a))], {adjust: {moves: [b]}}), "t"));
        expect(problems.some((problem) => problem.code === "causal-inverted" && problem.reason === "fork-anchor")).toBe(true);
    });

    test("挪到的变更不在请求里时，按输出 7 判版本冲突；请求写的与挪的之间没有别的冲突", () => {
        const {world, a, b, b2, bp} = scenario();
        const stale = world.version;
        const touched = publish(world, req(world, [put({...world.data.changes.get(b2)!, text: "B2 改了字"})]));
        const result = touched.world.publish(req(touched.world, [put(withCause(touched.world, b, a))], {adjust: {moves: [b, b2, bp]}, baseVersion: stale}), "t");
        expect(result.ok).toBe(false);
        if (result.ok || result.failure.code !== "version-conflict") throw new Error(`expected version-conflict, got ${JSON.stringify(result)}`);
        expect(result.failure.objects.find((object) => object.ref.id === b2)?.changed).toBe(true);
    });

    test("端点都被局部重键换了键的边不算倒置：先后没变，不查、不挪", () => {
        const longKey = (length: number): string => {
            let key = "a0";
            while (key.length < length) key = generateKeyBetween(key, "a1");
            return key;
        };
        const left = longKey(24);
        const right = generateKeyBetween(left, "a1");
        let world = freshWorld();
        const first = publish(world, req(world, [
            put(beat("tmp:x", chapter("ch1", 1), {at: left})),
            put(beat("tmp:y", chapter("ch1", 2), {at: right})),
        ]));
        world = first.world;
        const [x, y] = [first.ids["tmp:x"]!, first.ids["tmp:y"]!];
        world = publish(world, req(world, [put({...world.data.changes.get(y)!, causedBy: [{change: x}]})])).world;
        // 总在 X 紧后面插新的一拍：键越来越长，超过 24 个字符时 X、Y 一带重键。
        let rekeyed: readonly {change: string}[] | undefined;
        for (let round = 0; round < 40 && rekeyed === undefined; round += 1) {
            const inserted = publish(world, req(world, [put({...beat(`tmp:m${String(round)}`, chapter("ch1", 3), {causedBy: [{change: x}]}), at: {after: x}} as unknown as StoryChange)]));
            world = inserted.world;
            rekeyed = inserted.revision.impact.rekeyed;
            expect(inserted.revision.impact.moved).toBeUndefined();
        }
        // X 与以它为前因的几拍都换了键，先后没变，也没有当倒置挪。
        expect(rekeyed?.map((item) => item.change)).toContain(x);
        expect(rekeyed!.length).toBeGreaterThan(1);
        for (const effect of [...world.data.changes.values()].filter((change) => change.causedBy?.some((cause) => cause.change === x))) expect(keyOf(world, x) < effect.at!).toBe(true);
    });

    test("因果边的写入校验带原因：自指、重复、不存在、同一同时组内有因果路径（缩点后自环）、前因在子孙线上够不着", () => {
        const {world, b, bp, a} = scenario();
        const reasons = (puts: StoryChange[]) => problemsOf(world.publish(req(world, puts.map(put)), "t")).filter((problem) => problem.code === "invalid-causal").map((problem) => problem.reason);
        const base = world.data.changes.get(a)!;
        expect(reasons([{...base, causedBy: [{change: a}]}])).toEqual(["self"]);
        expect(reasons([{...base, causedBy: [{change: b}, {change: b}]}])).toEqual(["duplicate"]);
        expect(reasons([{...base, causedBy: [{change: "c9999"}]}])).toEqual(["missing"]);
        // B′ 与 B 同时：B′ 以 B 为前因，在判环时是组内两拍之间的因果路径。
        expect(reasons([{...world.data.changes.get(bp)!, causedBy: [{change: b}]}])).toEqual(["cycle"]);

        // 子线上的记录不能当主线变更的前因。
        const forked = publish(world, req(world, [
            put(beat("tmp:f", chapter("ch3", 1), {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: b, type: "branch"}} as Partial<StoryChange>)),
            put(beat("tmp:own", {kind: "chapter", chapter: "ch3", key: 2, line: "tmp:l"})),
        ]));
        const own = forked.ids["tmp:own"]!;
        const onMain = problemsOf(forked.world.publish(req(forked.world, [put({...forked.world.data.changes.get(a)!, causedBy: [{change: own}]})]), "t"));
        expect(onMain.filter((problem) => problem.code === "invalid-causal").map((problem) => problem.reason)).toEqual(["line-unreachable"]);
    });
});

describe("canon.revisions 输出 11、场景 13：还原被后来的写入挡住", () => {
    /** H 在第 1 章序号 10：在 B2 的旧位置（第 1 章序号 2）与新位置（A 之后）之间。R1 把 B、B2、B′ 挪到 A 之后。 */
    function afterAdjust() {
        const base = scenario();
        const h = publish(base.world, req(base.world, [put(beat("tmp:h", chapter("ch1", 10)))]));
        const adjusted = publish(h.world, req(h.world, [put(withCause(h.world, base.b, base.a))], {adjust: {moves: [base.b, base.b2, base.bp]}}));
        return {...base, h: h.ids["tmp:h"]!, world: adjusted.world, r1: adjusted.revision.id};
    }
    let revertSeq = 0;
    const revert = (world: World, revision: string) => world.revert(revision, false, {requestId: `rv-${String(++revertSeq)}`, by: {kind: "author"}}, "2026-12-16T00:00:00.000Z");
    const blockers = (result: ReturnType<typeof revert>) => {
        if (result.ok || result.failure.code !== "validation-failed") throw new Error(`expected validation-failed, got ${JSON.stringify(result)}`);
        return result.failure.problems.map((problem) => ({code: problem.code, blockedBy: problem.blockedBy}));
    };

    test("R1 挪了 B2，R3 给 B2 接上前因 H：单独还原 R1 整次拒收（causal-inverted），blockedBy 列出 R3；先还原 R3 再还原 R1 成功", () => {
        const {world, b2, h, r1} = afterAdjust();
        const r3 = publish(world, req(world, [put(withCause(world, b2, h))]));
        const blocked = blockers(revert(r3.world, r1));
        expect(blocked).toEqual([{code: "causal-inverted", blockedBy: [r3.revision.id]}]);

        const undoneR3 = revert(r3.world, r3.revision.id);
        if (!undoneR3.ok) throw new Error(JSON.stringify(undoneR3.failure));
        const undoneR1 = revert(undoneR3.world, r1);
        expect(undoneR1.ok).toBe(true);
    });

    test("另一端 H 被改过两次：blockedBy 两个修订都列，最新的在前", () => {
        const {world, b2, h, r1} = afterAdjust();
        const r3 = publish(world, req(world, [put(withCause(world, b2, h))]));
        const r4 = publish(r3.world, req(r3.world, [put({...r3.world.data.changes.get(h)!, text: "改了一次"})]));
        const r5 = publish(r4.world, req(r4.world, [put({...r4.world.data.changes.get(h)!, text: "改了两次"})]));
        expect(blockers(revert(r5.world, r1))).toEqual([{code: "causal-inverted", blockedBy: [r5.revision.id, r4.revision.id, r3.revision.id]}]);
    });

    test("R1 挪走的旧先后键被后来新写的一拍占了：还原 R1 得到 order-taken，blockedBy 是新写那次修订", () => {
        const {world, b, r1} = afterAdjust();
        const oldKey = keyOf(freshBefore(), b);
        const taken = publish(world, req(world, [put(beat("tmp:n", chapter("ch1", 1)))]));
        expect(taken.world.data.changes.get(taken.ids["tmp:n"]!)!.at).toBe(oldKey);
        expect(blockers(revert(taken.world, r1))).toEqual([{code: "order-taken", blockedBy: [taken.revision.id]}]);

        function freshBefore(): World {
            // 与 R1 之前相同的世界：同一套写入重放一遍，取 B 原来的键。
            return scenario().world;
        }
    });
});
