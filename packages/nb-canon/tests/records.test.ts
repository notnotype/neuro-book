import {createHash} from "node:crypto";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildMarkRegistry, buildRecordRegistry, buildRegistry, ChapterOrder, MAX_MERGE_STEPS, resolveRecord, type MarkDeclaration, type PluginRecord, type RecordDeclaration, type RecordRegistry, type StoryChangeDraft, type TellingDraft, type WriteRequest} from "../src/index";
import type {WorldService} from "../src/node/index";
import {World, type WorldOptions, type WriteResult} from "../src/world/world";
import {openTestService} from "./fixtures/service";
import {chapter, PERSON, written} from "./fixtures/world";

/** 仿剧情插件的“标签”：只有名字。 */
const TAG: RecordDeclaration = {
    id: "nbook.plot.tag",
    version: 1,
    label: "标签",
    schema: {type: "object", properties: {name: {type: "string"}}, required: ["name"], additionalProperties: false},
};
/** 仿“视角”：载荷里引用一个标签。 */
const LENS: RecordDeclaration = {
    id: "nbook.plot.lens",
    version: 1,
    label: "视角",
    schema: {type: "object", properties: {name: {type: "string"}, tag: {type: "string"}}, required: ["name"], additionalProperties: false},
    refs: [{path: "tag", kind: "record", recordKinds: [TAG.id]}],
};
/** 挂在讲述上，引用一个标签。 */
const TAGGED: MarkDeclaration = {
    id: "nbook.plot.tagged",
    version: 1,
    label: "打标签",
    attachTo: ["telling"],
    schema: {type: "object", properties: {tag: {type: "string"}}, required: ["tag"], additionalProperties: false},
    refs: [{path: "tag", kind: "record", recordKinds: [TAG.id]}],
};
const plot = <T>(declaration: T) => ({plugin: "nbook.plot", declaration});
const records = (...declarations: RecordDeclaration[]) => buildRecordRegistry(declarations.map(plot));

function options(registry: RecordRegistry = records(TAG, LENS)): WorldOptions {
    return {
        order: new ChapterOrder(["ch1", "ch2"]),
        registry: buildRegistry([PERSON]),
        marks: buildMarkRegistry([plot(TAGGED)]),
        records: registry,
        reductions: () => undefined,
        chapterText: () => "她把钟拨慢了一刻。",
        digest: (text) => createHash("sha256").update(text).digest("hex"),
    };
}

let sequence = 0;
const request = (puts: WriteRequest["puts"], baseVersion: number): WriteRequest => ({requestId: `record-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "记录", baseVersion, puts});
const tag = (id: string, name: string, extra: Partial<PluginRecord> = {}): PluginRecord => ({id, kind: TAG.id, version: 1, data: {name}, ...extra});
const lens = (id: string, name: string, tagId?: string): PluginRecord => ({id, kind: LENS.id, version: 1, data: tagId === undefined ? {name} : {name, tag: tagId}});
const putRecord = (record: PluginRecord) => ({ref: {kind: "record" as const, id: record.id}, after: record});
const telling = (tagId: string): TellingDraft => ({source: "chapter", chapter: "ch1", quote: "拨慢了一刻", marks: [{kind: TAGGED.id, version: 1, tag: tagId}]});
const taggedChange = (tagId: string, at = chapter("ch1", 0)): StoryChangeDraft => written("tmp:c", at, [], {text: "讲到", told: [telling(tagId)]});
const putChange = (draft: StoryChangeDraft) => ({ref: {kind: "change" as const, id: draft.id}, after: draft});

function ok(result: WriteResult | ReturnType<World["revert"]>): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}
type Failed = {readonly ok: false; readonly failure: {readonly code: string; readonly problems?: readonly {readonly code: string; readonly path?: string; readonly reason?: string}[]}};
/** 校验不过的详情：`[码, 位置, 细分原因]`。 */
const problems = (result: {readonly ok: true} | Failed) => (!result.ok && result.failure.code === "validation-failed" ? (result.failure.problems ?? []).map((problem) => [problem.code, problem.path, problem.reason].filter((part) => part !== undefined)) : []);
const resolve = (world: World, id: string) => resolveRecord(world.data.records, id);
/** 在世界当前版本上写。 */
const write = (world: World, puts: WriteRequest["puts"]) => world.publish(request(puts, world.version), "t");

/** 标签 p1、p2。 */
function start(registry?: RecordRegistry): World {
    return ok(World.empty(options(registry)).publish(request([putRecord(tag("tmp:a", "悬念")), putRecord(tag("tmp:b", "伏笔"))], 0), "t")).world;
}

describe("canon.model 输出 47：记录的写入", () => {
    test("新建：临时 id 换成正式 id；载荷与种类按登记校验", () => {
        const created = ok(World.empty(options()).publish(request([putRecord(tag("tmp:a", "悬念"))], 0), "t"));
        expect(created.ids["tmp:a"]).toBe("p1");
        expect(created.world.data.records.get("p1")).toEqual(tag("p1", "悬念"));
        expect(created.revision.ops.map((op) => (op.kind === "chapters" ? null : op.ref))).toEqual([{kind: "record", id: "p1"}]);

        const world = start();
        const bad = (record: PluginRecord) => problems(write(world, [putRecord(record)]));
        expect(bad({id: "tmp:x", kind: "nbook.plot.nothing", version: 1, data: {}})).toEqual([["record-kind-unknown", "kind"]]);
        expect(bad({...tag("tmp:x", "x"), version: 2})).toEqual([["record-version-unsupported", "version"]]);
        expect(bad({...tag("tmp:x", "x"), data: {}})).toEqual([["record-invalid", "data"]]);
        expect(bad({...tag("tmp:x", "x"), data: {name: "x", extra: 1}})).toEqual([["record-invalid", "data"]]);
        expect(bad({...tag("tmp:x", "x"), data: {name: "字".repeat(30000)}})).toEqual([["record-invalid", "data"]]);
    });

    test("改已有的记录：改载荷可以，改种类拒收；删除（after 为 null）拒收 not-deletable", () => {
        const world = start();
        const renamed = ok(write(world, [putRecord(tag("p1", "悬念二"))]));
        expect(renamed.world.data.records.get("p1")).toEqual(tag("p1", "悬念二"));
        expect(problems(write(world, [putRecord({...lens("p1", "x")})]))).toEqual([["record-invalid", "kind"]]);
        const deleted = write(world, [{ref: {kind: "record", id: "p1"}, after: null}]);
        expect(deleted).toMatchObject({ok: false, failure: {code: "not-deletable", ref: {kind: "record", id: "p1"}}});
    });

    test("墓碑：留着 id 与载荷；没有 deleted 的 mergedInto 拒收", () => {
        const world = start();
        const tombstoned = ok(write(world, [putRecord(tag("p1", "悬念", {deleted: true}))])).world;
        expect(tombstoned.data.records.get("p1")).toEqual(tag("p1", "悬念", {deleted: true}));
        expect(problems(write(world, [putRecord(tag("p1", "悬念", {mergedInto: "p2"}))]))).toEqual([["record-invalid", "mergedInto"]]);
    });

    test("mergedInto 只能指向存在、同种类、没删的另一条记录", () => {
        const world = start();
        const withLens = ok(write(world, [putRecord(lens("tmp:l", "视角"))])).world;
        const merge = (target: string) => problems(write(withLens, [putRecord(tag("p1", "悬念", {deleted: true, mergedInto: target}))]));
        expect(merge("p1")).toEqual([["record-invalid", "mergedInto"]]);
        expect(merge("p9")).toEqual([["record-invalid", "mergedInto"]]);
        expect(merge("p3")).toEqual([["record-invalid", "mergedInto"]]);
        expect(merge("p2")).toEqual([]);
        const deletedTarget = ok(write(withLens, [putRecord(tag("p2", "伏笔", {deleted: true}))])).world;
        expect(problems(write(deletedTarget, [putRecord(tag("p1", "悬念", {deleted: true, mergedInto: "p2"}))]))).toEqual([["record-invalid", "mergedInto"]]);
    });
});

describe("canon.model 验收场景 15：插件记录的引用与墓碑", () => {
    test("同一请求新建标签并在标注里引用：临时 id 换成正式 id，修订的引用里带它；还原新建它的修订牵连写标注的修订", () => {
        const created = ok(World.empty(options()).publish(request([putRecord(tag("tmp:a", "悬念")), putChange(taggedChange("tmp:a"))], 0), "t"));
        const id = created.ids["tmp:a"]!;
        expect(created.world.data.changes.get(created.ids["tmp:c"]!)!.told[0]!.marks).toEqual([{kind: TAGGED.id, version: 1, tag: id}]);
        expect(created.revision.refs).toContainEqual(expect.objectContaining({target: {kind: "record", id}}));

        const another = ok(write(created.world, [putRecord(tag("tmp:b", "伏笔"))]));
        const b = another.ids["tmp:b"]!;
        const marked = ok(write(another.world, [putChange(taggedChange(b, chapter("ch1", 1)))]));
        expect(marked.world.dependents(another.revision.id)).toEqual([another.revision.id, marked.revision.id]);
        expect(marked.world.revert(another.revision.id, false, {requestId: "r1", by: {kind: "author"}}, "t")).toMatchObject({ok: false, failure: {code: "has-dependents", dependents: [marked.revision.id]}});
    });

    test("合并与记录载荷里的引用也算依赖：还原被指向的那条的新建，牵连合并它的修订与引用它的修订", () => {
        const first = ok(World.empty(options()).publish(request([putRecord(tag("tmp:a", "悬念"))], 0), "t"));
        const second = ok(write(first.world, [putRecord(tag("tmp:b", "伏笔"))]));
        const [a, b] = [first.ids["tmp:a"]!, second.ids["tmp:b"]!];
        const merged = ok(write(second.world, [putRecord(tag(a, "悬念", {deleted: true, mergedInto: b}))]));
        const viewed = ok(write(merged.world, [putRecord(lens("tmp:l", "视角", b))]));
        expect(viewed.world.dependents(second.revision.id)).toEqual([second.revision.id, merged.revision.id, viewed.revision.id]);
        expect(viewed.world.revert(second.revision.id, false, {requestId: "r4", by: {kind: "author"}}, "t")).toMatchObject({ok: false, failure: {code: "has-dependents", dependents: [viewed.revision.id, merged.revision.id]}});
        const onlyMerge = ok(write(second.world, [putRecord(tag(a, "悬念", {deleted: true, mergedInto: b}))]));
        expect(onlyMerge.world.dependents(second.revision.id)).toEqual([second.revision.id, onlyMerge.revision.id]);
    });

    test("标注与别的记录引用记录：不存在、种类不对、已是墓碑都拒收", () => {
        const world = ok(write(start(), [putRecord(lens("tmp:l", "视角")), putRecord(tag("p2", "伏笔", {deleted: true}))])).world;
        const marked = (tagId: string) => problems(write(world, [putChange(taggedChange(tagId))]));
        expect(marked("p9")).toEqual([["ref-invalid", "told[t1].marks[0].tag", "record-missing"]]);
        expect(marked("p2")).toEqual([["ref-invalid", "told[t1].marks[0].tag", "record-deleted"]]);
        expect(marked("p3")).toEqual([["ref-invalid", "told[t1].marks[0].tag", "record-kind-mismatch"]]);
        expect(marked("p1")).toEqual([]);
        expect(problems(write(world, [putRecord(lens("tmp:m", "另一个", "p2"))]))).toEqual([["ref-invalid", "data.tag", "record-deleted"]]);
        expect(write(world, [putRecord(lens("tmp:m", "另一个", "p1"))]).ok).toBe(true);
    });

    test("删除是墓碑：引用留着，其余不变；还原删除让它回来", () => {
        const base = ok(World.empty(options()).publish(request([putRecord(tag("tmp:a", "悬念")), putChange(taggedChange("tmp:a"))], 0), "t"));
        const id = base.ids["tmp:a"]!;
        const deleted = ok(write(base.world, [putRecord(tag(id, "悬念", {deleted: true}))]));
        expect(resolve(deleted.world, id)).toMatchObject({state: "deleted"});
        expect(deleted.world.data.changes.get(base.ids["tmp:c"]!)).toEqual(base.world.data.changes.get(base.ids["tmp:c"]!));
        expect(deleted.world.data.records.get(id)).toEqual(tag(id, "悬念", {deleted: true}));

        const restored = ok(deleted.world.revert(deleted.revision.id, false, {requestId: "r2", by: {kind: "author"}}, "t"));
        expect(restored.world.data.records.get(id)).toEqual(tag(id, "悬念"));
        expect(resolve(restored.world, id)).toMatchObject({state: "live"});
    });

    test("合并：解析到目标；沿链走，成环或超过 100 步按已删除", () => {
        const world = start();
        expect(resolve(world, "p1")).toMatchObject({state: "live"});
        expect(resolve(world, "p404")).toMatchObject({state: "deleted"});
        const merged = ok(write(world, [putRecord(tag("p1", "悬念", {deleted: true, mergedInto: "p2"}))])).world;
        expect(resolve(merged, "p1")).toMatchObject({state: "merged", via: ["p1"]});
        expect(resolve(merged, "p1")).toMatchObject({record: {id: "p2"}});
        expect(resolve(merged, "p2")).toMatchObject({state: "live"});

        const cycle = new Map<string, PluginRecord>([["p1", tag("p1", "a", {deleted: true, mergedInto: "p2"})], ["p2", tag("p2", "b", {deleted: true, mergedInto: "p1"})]]);
        expect(resolveRecord(cycle, "p1")).toMatchObject({state: "deleted"});
        const chain = new Map<string, PluginRecord>();
        for (let index = 1; index <= MAX_MERGE_STEPS + 2; index++) chain.set(`p${String(index)}`, tag(`p${String(index)}`, "x", {deleted: true, mergedInto: `p${String(index + 1)}`}));
        chain.set(`p${String(MAX_MERGE_STEPS + 3)}`, tag(`p${String(MAX_MERGE_STEPS + 3)}`, "终点"));
        expect(resolveRecord(chain, "p1")).toMatchObject({state: "deleted"});
        expect(resolveRecord(chain, `p${String(MAX_MERGE_STEPS)}`)).toMatchObject({state: "merged"});
    });

    test("种类的登记换掉后：已存的还在，写它被拒收，还原新建它的修订仍牵连引用它的修订", () => {
        const base = ok(World.empty(options()).publish(request([putRecord(tag("tmp:a", "悬念"))], 0), "t"));
        const id = base.ids["tmp:a"]!;
        const world = ok(write(base.world, [putChange(taggedChange(id))])).world.withOptions(options(records()));
        expect(world.data.records.get(id)).toEqual(tag(id, "悬念"));
        expect(problems(write(world, [putRecord(tag(id, "改名"))]))).toEqual([["record-kind-unknown", "kind"]]);
        expect(world.revert(base.revision.id, false, {requestId: "r3", by: {kind: "author"}}, "t")).toMatchObject({ok: false, failure: {code: "has-dependents"}});
    });
});

/* ---------- 登记（components.md 输出 26、场景 7） ---------- */

describe("canon.components 输出 26：记录种类的登记", () => {
    const rejected = (declaration: Record<string, unknown>) => buildRecordRegistry([plot({...TAG, ...declaration} as RecordDeclaration)]).diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path]);

    test("合规的登记，版本表按 id 排；前缀不是声明者的与重复声明的不登记", () => {
        const registry = records(LENS, TAG);
        expect(registry.diagnostics).toEqual([]);
        expect(registry.versions).toEqual([[LENS.id, 1], [TAG.id, 1]]);
        const borrowed = buildRecordRegistry([plot(TAG), {plugin: "acme.other", declaration: TAG}]);
        expect(borrowed.byKind(TAG.id)?.version).toBe(1);
        expect(borrowed.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.plugin, diagnostic.path])).toEqual([["record-declaration-invalid", "acme.other", "id"]]);
        const twice = buildRecordRegistry([plot(TAG), plot({...TAG, version: 2})]);
        expect(twice.byKind(TAG.id)).toBeUndefined();
        expect(twice.diagnostics).toHaveLength(2);
    });

    test("schema 只收白名单关键字；refs 路径指到字符串、同一路径一次；recordKinds 只与 kind: record 同用，不合的整条不登记", () => {
        expect(rejected({schema: {type: "object", properties: {name: {type: "string", pattern: "^e"}}}})).toEqual([["record-declaration-invalid", "schema.properties.name.pattern"]]);
        expect(rejected({refs: [{path: "name"}, {path: "name"}]})).toEqual([["record-declaration-invalid", "refs[1].path"]]);
        expect(rejected({refs: [{path: "name", kind: "record", recordKinds: [TAG.id]}]})).toEqual([]);
        expect(rejected({refs: [{path: "name", kind: "entry", recordKinds: [TAG.id]}]})).toEqual([["record-declaration-invalid", "refs[0].recordKinds"]]);
        expect(buildRecordRegistry([plot({...TAG, refs: [{path: "name", kind: "entry", recordKinds: [TAG.id]}]})]).byKind(TAG.id)).toBeUndefined();
        const mark = buildMarkRegistry([plot({...TAGGED, refs: [{path: "tag", kind: "entry", recordKinds: [TAG.id]}]})]);
        expect(mark.byKind(TAGGED.id)).toBeUndefined();
        expect(mark.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([["mark-declaration-invalid", "refs[0].recordKinds"]]);
    });
});

/* ---------- 经世界服务的读取与停用（components.md 验收场景 7） ---------- */

let root = "";
let services: WorldService[] = [];
beforeEach(async () => {
    root = await createTestTmpRoot("nb-canon-records");
});
afterEach(async () => {
    for (const service of services) await service.stop();
    services = [];
    await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
});

describe("canon.components 验收场景 7：记录种类的停用与版本", () => {
    test("列出与读取；停用后照常读到、带 record-kind-unknown，写被拒收；以版本 2 回来后只读；登记变了发 inputChanged 的 records、摘要跟着变", async () => {
        const service = await openTestService(root, {texts: new Map([["ch1", "她把钟拨慢了一刻。"]]), chapters: ["ch1", "ch2"], registry: buildRegistry([PERSON]), marks: buildMarkRegistry([plot(TAGGED)]), records: records(TAG)});
        services.push(service);
        const seen: string[] = [];
        service.subscribe((event) => {
            if (event.kind === "inputChanged") seen.push(event.what);
        });
        const publish = async (puts: WriteRequest["puts"]) => service.publish(request(puts, service.status().version));
        const created = await publish([putRecord(tag("tmp:a", "悬念")), putRecord(tag("tmp:b", "伏笔"))]);
        if (!created.ok) throw new Error(JSON.stringify(created.failure));
        const [a, b] = [created.ids["tmp:a"]!, created.ids["tmp:b"]!];
        expect((await publish([putRecord(tag(b, "伏笔", {deleted: true}))])).ok).toBe(true);

        const listed = (includeDeleted?: boolean) => {
            const page = service.records(TAG.id, includeDeleted);
            if (page === "cursor-stale") throw new Error("cursor-stale");
            return page.items.map((item) => [item.record.id, item.diagnostic].filter((part) => part !== undefined));
        };
        expect(listed()).toEqual([[a]]);
        expect(listed(true)).toEqual([[a], [b]]);
        expect(service.records(LENS.id)).toMatchObject({items: []});
        expect(service.object({kind: "record", id: a})).toMatchObject({object: tag(a, "悬念")});

        const before = service.status().inputDigest;
        await service.setRegistries({records: records()});
        expect(seen.splice(0)).toEqual(["records"]);
        expect(service.status().inputDigest).not.toBe(before);
        expect(service.object({kind: "record", id: a})).toMatchObject({object: tag(a, "悬念"), diagnostic: "record-kind-unknown"});
        expect(listed()).toEqual([[a, "record-kind-unknown"]]);
        expect(problems(await publish([putRecord(tag(a, "改名"))]))).toEqual([["record-kind-unknown", "kind"]]);
        expect(service.status().diagnostics).toEqual([]);
        const hints = service.pending({group: "hints"});
        if (typeof hints === "string") throw new Error(hints);
        expect(hints.items.map((item) => (item.kind === "hint" ? item.hint : item))).toContainEqual({code: "record-kind-unknown", record: a, kind: TAG.id});

        await service.setRegistries({records: records({...TAG, version: 2})});
        expect(seen.splice(0)).toEqual(["records"]);
        expect(listed()).toEqual([[a, "record-version-unsupported"]]);
        expect(problems(await publish([putRecord(tag(a, "改名"))]))).toEqual([["record-version-unsupported", "version"]]);
        await service.setRegistries({records: records({...TAG, version: 2})});
        expect(seen.splice(0)).toEqual([]);
    });
});
