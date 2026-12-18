/**
 * eval 的 `canon.changes`、`canon.writeChanges` 与 `canon.records`（docs/specs/canon/agent-tools.md 输出 23b、23c、23g）：按工具 id 直接调
 * （场地见 `testing/agent-scene.ts`），世界是真实的项目子进程。写进去的先后、确定度与前因都用 `changes` 读回来对，不看内部形状。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {Value} from "typebox/value";

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {killSpawnedProjects} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";

import {CANON_OBJECT_CONTRIBUTIONS, OBJECT_TOOL_IDS} from "./backend/agent-object";
import type {AgentSceneOptions} from "./testing/agent-scene";
import {agentScene} from "./testing/agent-scene";
import type {CausalCheckKind} from "./shared/contracts";
import {CANON_PROBE_ID, PROBE_RECORD} from "./testing/probe-plugin";

let tmp = "";
const harnesses: ProjectHarness[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "agent-orchestration");
});
afterEach(async () => {
    try {
        for (const harness of harnesses.splice(0)) await harness.parent.stop();
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

type Declared = {readonly returns: object; readonly errors: Readonly<Record<string, object>>};
type Run = Awaited<ReturnType<typeof agentScene>>["run"];
type Item = {id: string; text: string; certainty: string; booked: boolean; status: string; orderKey: string | null; line: string; causedBy: {change: string; note?: string; kind: string}[]; told: {id: string; chapter?: string; order?: number}[]; standalone: boolean; written: boolean};

/** 调一个方法：成功的值要合它的 `returns`，失败的 `details` 要合它的 `errors`（eval 不合格就不交）。 */
async function call(run: Run, id: string, args: Readonly<Record<string, unknown>>): Promise<ToolResult & {details: Record<string, unknown>}> {
    const result = await run(id, args);
    const declaration = CANON_OBJECT_CONTRIBUTIONS.find((item) => item.id === id)!.declaration as unknown as Declared;
    if (result.status === "error") {
        const schema = declaration.errors[result.code ?? ""];
        expect(schema, `码 ${String(result.code)} 不在 errors 声明里`).toBeDefined();
        expect(Value.Check(schema as never, result.details), JSON.stringify(result.details)).toBe(true);
    } else expect(Value.Check(declaration.returns as never, result.details), JSON.stringify(result.details)).toBe(true);
    return result as ToolResult & {details: Record<string, unknown>};
}

const scene = (options: AgentSceneOptions = {}) => agentScene(tmp, harnesses, "book", options);

/** 最新的基线版本串：读什么都带它，这里取章序的。 */
async function versionOf(run: Run): Promise<string> {
    return (await call(run, OBJECT_TOOL_IDS.chapters, {})).details.version as string;
}

async function write(run: Run, ops: readonly Record<string, unknown>[], extra: Record<string, unknown> = {}) {
    return call(run, OBJECT_TOOL_IDS.writeChanges, {title: "编排", version: await versionOf(run), ops, ...extra});
}

async function read(run: Run, filter: Record<string, unknown> = {}): Promise<{items: Item[]; total: number; truncated: boolean; position: unknown}> {
    const result = await call(run, OBJECT_TOOL_IDS.changes, filter);
    expect(result.status, result.text).not.toBe("error");
    return result.details as never;
}

const ids = (items: readonly Item[]) => items.map((item) => item.id);

/** 起手的三条：旧约（已记账、最前）、提起旧约（设想、在旧约后、讲述在第 2 章细纲）、晨练（日常、最后）。写进去以后的 id 是 c1、c2、c3。 */
const OPENING = [
    {op: "create", id: "tmp:bg", booked: true, at: {edge: "start"}, text: "旧约"},
    {op: "create", id: "tmp:c2", certainty: "idea", at: {after: "tmp:bg"}, text: "提起", causedBy: [{change: "tmp:bg", note: "立过约"}], told: [{source: "outline", chapter: 2, anchor: "细纲第二点"}]},
    {op: "create", id: "tmp:daily", at: {edge: "end"}, text: "晨练", standalone: true},
];

describe("canon.writeChanges 与 canon.changes：先后、确定度与已记账（输出 23b、23c）", () => {
    it("相对位置排出全书先后，同批 tmp 互引；读回的确定度、已记账、前因、讲述与先后键的次序都对", async () => {
        const {run, close} = await scene();
        const written = await write(run, OPENING);
        expect(written.status, written.text).not.toBe("error");
        expect(written.details.idMap).toEqual({"tmp:bg": "c1", "tmp:c2": "c2", "tmp:daily": "c3"});

        const all = await read(run);
        expect(all.total).toBe(3);
        const [bg, c2, daily] = all.items as [Item, Item, Item];
        expect([bg.certainty, bg.booked, c2.certainty, c2.booked, daily.certainty]).toEqual(["settled", true, "idea", false, "settled"]);
        expect(c2.causedBy).toEqual([{change: "c1", note: "立过约", kind: "ordinary"}]);
        expect(c2.told).toMatchObject([{chapter: "2"}]);
        expect(daily.standalone).toBe(true);
        // 先后键只读：按字符串比较就是先后的次序（旧约、提起、晨练）。
        expect([bg.orderKey!, c2.orderKey!, daily.orderKey!].toSorted()).toEqual([bg.orderKey!, c2.orderKey!, daily.orderKey!]);
        expect(new Set([bg.orderKey, c2.orderKey, daily.orderKey]).size).toBe(3);

        // 再插一条在旧约之前：键排在最前，别的键不变。
        await write(run, [{op: "create", id: "tmp:early", at: {before: "c1"}, text: "更早"}]);
        const again = await read(run, {order: undefined});
        const early = again.items.find((item) => item.text === "更早")!;
        expect(early.orderKey! < bg.orderKey!).toBe(true);
        expect(again.items.find((item) => item.id === "c1")!.orderKey).toBe(bg.orderKey);
        await close();
    }, 60_000);

    it("changes 的筛选：确定度、已记账、有没有先后、讲述状态、先后范围、条目与章；total 是筛出的总数，limit 截断写 truncated", async () => {
        const {run, close} = await scene();
        await write(run, [...OPENING, {op: "create", id: "tmp:loose", text: "还没排"}]);
        expect(ids((await read(run, {certainty: "idea"})).items)).toEqual(["c2"]);
        expect(ids((await read(run, {certainty: "settled", booked: true})).items)).toEqual(["c1"]);
        expect(ids((await read(run, {booked: false, certainty: "settled"})).items).toSorted()).toEqual(["c3", "c4"]);
        expect(ids((await read(run, {ordered: false})).items)).toEqual(["c4"]);
        expect(ids((await read(run, {told: "unwritten"})).items)).toEqual(["c2"]);
        expect(ids((await read(run, {told: "none"})).items).toSorted()).toEqual(["c1", "c3", "c4"]);
        expect(ids((await read(run, {told: "written"})).items)).toEqual([]);
        expect(ids((await read(run, {chapter: 2})).items)).toEqual(["c2"]);
        // 范围的两头写变更 id、按它们的先后比：after 不含、through 含；没有先后的不在任何范围里。
        expect(ids((await read(run, {range: {after: "c1", through: "c3"}})).items)).toEqual(["c2", "c3"]);
        expect(ids((await read(run, {range: {through: "c1"}})).items)).toEqual(["c1"]);

        const limited = await read(run, {limit: 2});
        expect(limited).toMatchObject({total: 4, truncated: true});
        expect(limited.items).toHaveLength(2);
        expect(await read(run, {worldline: "no-such-line"})).toMatchObject({total: 0, items: []});
        await close();
    }, 60_000);

    it("读取位置 at 写 {before} 或 {after}（可带 line）并回显在 position；指的变更不存在得 position-invalid", async () => {
        const {run, close} = await scene();
        await write(run, OPENING);
        const placed = await read(run, {at: {after: "c1"}});
        expect(placed.position).toEqual({kind: "after", change: "c1"});
        expect((await read(run, {at: {before: "c2", line: "main"}})).position).toEqual({kind: "before", change: "c2", line: "main"});
        const missing = await call(run, OBJECT_TOOL_IDS.changes, {at: {after: "c404"}});
        expect(missing).toMatchObject({status: "error", code: "position-invalid"});
        expect(missing.text).toContain("c404");
        const both = await call(run, OBJECT_TOOL_IDS.changes, {at: {after: "c1", before: "c2"}});
        expect(both).toMatchObject({status: "error", code: "bad-position"});
        await close();
    }, 60_000);

    it("update 与 undo：改一句话与确定度、取消先后、改前因；撤销以后状态是 undone", async () => {
        const {run, close} = await scene();
        await write(run, OPENING);
        await write(run, [
            {op: "update", id: "c2", text: "提起旧约", certainty: "settled", booked: true, causedBy: []},
            {op: "update", id: "c3", at: null},
            {op: "undo", id: "c1"},
        ]);
        const items = (await read(run)).items;
        const c1 = items.find((item) => item.id === "c1")!;
        const c2 = items.find((item) => item.id === "c2")!;
        const c3 = items.find((item) => item.id === "c3")!;
        expect([c1.status, c2.text, c2.certainty, c2.booked, c2.causedBy, c3.orderKey]).toEqual(["undone", "提起旧约", "settled", true, [], null]);
        expect(ids((await read(run, {status: "undone"})).items)).toEqual(["c1"]);
        await close();
    }, 60_000);

    it("Agent 不能写先后键本身、adjust 与第一版的字段：整批拒收、没有写入，文字说明改成什么", async () => {
        const {run, close} = await scene();
        const before = await versionOf(run);
        const key = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "键", version: before, ops: [{op: "create", text: "x", at: "a0"}]});
        expect(key).toMatchObject({status: "error", code: "bad-edit"});
        expect(key.text).toContain("after");
        const adjust = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "调", version: before, ops: [{op: "create", text: "x", adjust: {moves: []}}]});
        expect(adjust).toMatchObject({status: "error", code: "bad-edit"});
        expect(adjust.text).toContain("adjust");
        // 第一版的字段不收，文字指向第二版的写法。
        for (const [field, instead] of [["kind", "certainty"], ["links", "causedBy"], ["lines", "line"]] as const) {
            const old = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "旧", version: before, ops: [{op: "create", text: "x", [field]: field === "kind" ? "plan" : []}]});
            expect(old, field).toMatchObject({status: "error", code: "bad-edit"});
            expect(old.text, field).toContain(instead);
        }
        const strings = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "前因", version: before, ops: [{op: "create", text: "x", causedBy: ["c1"]}]});
        expect(strings).toMatchObject({status: "error", code: "bad-edit"});
        expect(strings.text).toContain("causedBy");
        expect((await read(run)).total).toBe(0);
        expect(await versionOf(run)).toBe(before);
        await close();
    }, 60_000);

    it("果排在因之前：整批拒收，说明里列倒置的因果边与要挪的拍，世界没有变化；改对以后能写", async () => {
        const {run, close} = await scene();
        await write(run, [{op: "create", id: "tmp:cause", booked: true, at: {edge: "end"}, text: "因"}]);
        const before = await versionOf(run);
        const inverted = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "倒置", version: before, ops: [{op: "create", id: "tmp:effect", at: {before: "c1"}, text: "果", causedBy: [{change: "c1"}]}]});
        expect(inverted).toMatchObject({status: "error", code: "validation-failed"});
        expect(inverted.text).toContain("c1");
        expect(inverted.text).toContain("整批没有写入");
        expect((await read(run)).total).toBe(1);
        expect(await versionOf(run)).toBe(before);

        const fixed = await write(run, [{op: "create", id: "tmp:effect", at: {after: "c1"}, text: "果", causedBy: [{change: "c1"}]}]);
        expect(fixed.status, fixed.text).not.toBe("error");
        await close();
    }, 60_000);

    it("causal 筛选：没有剧情插件的判断时 bad-edit；有时按它交回的 id 留下", async () => {
        const without = await scene();
        await write(without.run, OPENING);
        const refused = await call(without.run, OBJECT_TOOL_IDS.changes, {causal: "isolated"});
        expect(refused).toMatchObject({status: "error", code: "bad-edit"});
        expect(refused.text).toContain("剧情插件");
        // 第一版的三类名字不在参数里：参数校验（工具层，不在 run 里）就拒。
        const parameters = (CANON_OBJECT_CONTRIBUTIONS.find((item) => item.id === OBJECT_TOOL_IDS.changes)!.declaration as unknown as {parameters: object}).parameters;
        for (const kind of ["isolated", "rootless", "danglingWritten"]) expect(Value.Check(parameters as never, {causal: kind}), kind).toBe(true);
        for (const kind of ["unlinked", "dangling", "inverted"]) expect(Value.Check(parameters as never, {causal: kind}), kind).toBe(false);
        await without.close();

        const asked: {kind: CausalCheckKind; line: string; position: unknown}[] = [];
        const {run, close} = await scene({causalChecks: {matching: async (kind, scope) => {
            asked.push({kind, line: scope.line, position: scope.position});
            return new Set(["c2", "c3"]);
        }}});
        await write(run, OPENING);
        const filtered = await read(run, {causal: "rootless"});
        expect(ids(filtered.items)).toEqual(["c2", "c3"]);
        expect(filtered.total).toBe(2);
        expect(asked).toMatchObject([{kind: "rootless", line: "main"}]);
        await close();
    }, 60_000);
});

describe("canon.records 与记录操作（输出 23g）", () => {
    it("createRecord、setRecord、deleteRecord、restoreRecord：写了读得到、墓碑要 includeDeleted、载荷不合登记的格式整批拒收", async () => {
        const {run, close} = await scene({env: {NBOOK_TEST_PLUGINS: CANON_PROBE_ID}});
        const created = await write(run, [{op: "createRecord", id: "tmp:n", kind: PROBE_RECORD, data: {text: "钟要拨慢"}}]);
        expect(created.status, created.text).not.toBe("error");
        const id = (created.details.idMap as Record<string, string>)["tmp:n"]!;

        const recordsOf = async (extra: Record<string, unknown> = {}) => (await call(run, OBJECT_TOOL_IDS.records, {kind: PROBE_RECORD, ...extra})).details as {items: {id: string; data: unknown; deleted: boolean; version: number}[]};
        expect((await recordsOf()).items).toMatchObject([{id, data: {text: "钟要拨慢"}, deleted: false, version: 1}]);

        expect((await write(run, [{op: "setRecord", record: id, data: {text: "钟要拨快"}}])).status).not.toBe("error");
        expect((await recordsOf()).items[0]!.data).toEqual({text: "钟要拨快"});

        expect((await write(run, [{op: "deleteRecord", record: id}])).status).not.toBe("error");
        expect((await recordsOf()).items).toEqual([]);
        expect((await recordsOf({includeDeleted: true})).items).toMatchObject([{id, deleted: true}]);
        expect((await write(run, [{op: "restoreRecord", record: id}])).status).not.toBe("error");
        expect((await recordsOf()).items).toMatchObject([{id, deleted: false}]);

        const bad = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "坏载荷", version: await versionOf(run), ops: [{op: "createRecord", id: "tmp:b", kind: PROBE_RECORD, data: {}}]});
        expect(bad).toMatchObject({status: "error", code: "validation-failed"});
        const unknown = await call(run, OBJECT_TOOL_IDS.writeChanges, {title: "没登记", version: await versionOf(run), ops: [{op: "createRecord", id: "tmp:u", kind: "no.such.kind", data: {}}]});
        expect(unknown).toMatchObject({status: "error", code: "validation-failed"});
        expect(unknown.text).toContain("record-kind-unknown");
        await close();
    }, 60_000);
});
