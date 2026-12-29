/**
 * eval 的全局对象 `canon`（docs/specs/canon/agent-tools.md 的“eval 里的 canon 对象”）：六个方法直接按工具 id 调（场地见
 * `testing/agent-scene.ts`），交回的值按各自声明的 `returns`、失败的 `details` 按声明的 `errors` 校验，同 eval 交给代码之前做的
 * （`agent/backend/eval/tool.ts`）。eval 的内核、文档地址与审批在 e2e `canon-write.e2e.ts` 里走真实的会话。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {Value} from "typebox/value";

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {killSpawnedProjects} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";

import {CANON_OBJECT, CANON_OBJECT_CONTRIBUTIONS, OBJECT_TOOL_IDS} from "./backend/agent-object";
import {OBJECT_VOICE, failureText} from "./backend/agent-text";
import {AGENT_TOOL_IDS} from "./backend/agent-tools";
import {descriptor} from "./plugin";
import {agentScene} from "./testing/agent-scene";

let tmp = "";
const harnesses: ProjectHarness[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "agent-object");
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

type Declared = {readonly returns: object; readonly errors: Readonly<Record<string, object>>; readonly global: {readonly object: string; readonly method: string}; readonly effect: string; readonly description: string; readonly providerName?: string};
const declared = (id: string): Declared => CANON_OBJECT_CONTRIBUTIONS.find((item) => item.id === id)!.declaration as unknown as Declared;

/** 调一个方法：成功的值要合它的 `returns`，失败的 `details` 要合它的 `errors`（eval 不合格就不交）。 */
async function call(run: Awaited<ReturnType<typeof agentScene>>["run"], id: string, args: Readonly<Record<string, unknown>>, invocation?: string): Promise<ToolResult & {details: Record<string, unknown>}> {
    const result = await run(id, args, invocation === undefined ? {} : {invocation});
    const declaration = declared(id);
    if (result.status === "error") {
        const schema = declaration.errors[result.code ?? ""];
        expect(schema, `码 ${String(result.code)} 不在 errors 声明里`).toBeDefined();
        expect(Value.Check(schema as never, result.details), JSON.stringify(result.details)).toBe(true);
    } else expect(Value.Check(declaration.returns as never, result.details), JSON.stringify(result.details)).toBe(true);
    return result as ToolResult & {details: Record<string, unknown>};
}

const scene = (project: string | null = "book") => agentScene(tmp, harnesses, project);

describe("eval 的全局对象 canon（canon/agent-tools.md）", () => {
    it("声明：插件描述登记对象 canon（可扩展）；十二个方法都是它的方法、只从代码里调；查是读、改是写；改法说明里没有剧情意图与 canon_read", () => {
        const object = descriptor.contributions!.find((item) => item.capability === "agent.evalObjects") as {declaration: {name: string; docs: string; extensible?: boolean}} | undefined;
        expect(object?.declaration.name).toBe(CANON_OBJECT);
        expect(object?.declaration.extensible).toBe(true);
        expect(object?.declaration.docs).toContain("version");
        const methods = CANON_OBJECT_CONTRIBUTIONS.map((item) => item.declaration as unknown as Declared);
        expect(methods.map((method) => [method.global.object, method.global.method, method.effect])).toEqual([
            ["canon", "query", "read"], ["canon", "get", "read"], ["canon", "schema", "read"], ["canon", "history", "read"], ["canon", "edit", "write"], ["canon", "revert", "write"],
            ["canon", "chapters", "read"], ["canon", "changes", "read"], ["canon", "writeChanges", "write"], ["canon", "records", "read"], ["canon", "decisions", "read"], ["canon", "writeDecisions", "write"],
        ]);
        expect(methods.every((method) => method.providerName === undefined)).toBe(true);
        // 工具 id、并发、组与给所有会话：读的方法可以并发，写的方法独占。
        expect(CANON_OBJECT_CONTRIBUTIONS.map((item) => {
            const declaration = item.declaration as unknown as {concurrency: string; group: string; defaultForAll: boolean};
            return [item.id, declaration.concurrency, declaration.group, declaration.defaultForAll];
        })).toEqual([
            ["nbook.canon.query", "shared", "设定", true], ["nbook.canon.get", "shared", "设定", true], ["nbook.canon.schema", "shared", "设定", true],
            ["nbook.canon.history", "shared", "设定", true], ["nbook.canon.edit", "exclusive", "设定", true], ["nbook.canon.revert", "exclusive", "设定", true],
            ["nbook.canon.chapters", "shared", "设定", true], ["nbook.canon.changes", "shared", "设定", true], ["nbook.canon.writeChanges", "exclusive", "设定", true],
            ["nbook.canon.records", "shared", "设定", true], ["nbook.canon.decisions", "shared", "设定", true], ["nbook.canon.writeDecisions", "exclusive", "设定", true],
        ]);
        const edit = declared(OBJECT_TOOL_IDS.edit).description;
        expect(edit).toContain("listAdd");
        expect(edit).not.toContain("canon_read");
        expect(edit).not.toMatch(/^add（/mu);
    });

    it("读的失败回话不说“写入”：一页页读的中途世界变了请它重新 query", () => {
        expect(failureText({code: "cursor-stale"}, OBJECT_VOICE)).toBe("cursor-stale：一页页读的中途世界变了。重新 get 或 query。");
        expect(failureText({code: "line-not-found"}, OBJECT_VOICE)).toBe("line-not-found：没有成功");
    });

    it("一次建一批（带数值初值与互相的引用），按种类查一批、带字段；get 读到的键与值原样写回；连着两次 edit 都用上一次交回的 version", async () => {
        const {run, close} = await scene();
        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "开书", edits: [
            {op: "create", key: "land", name: "大陆", kind: "组织"},
            {op: "create", key: "hall", name: "学院", kind: "组织", parent: "$land"},
            {op: "create", key: "xia", name: "星瑕", kind: "人物", parent: "$hall", aliases: ["小瑕", "Xia"], declare: {数值: [{label: "魔力", kind: "number"}]}, fields: {"数值.魔力": 1200, "人物.所属": "$hall"}},
            {op: "create", key: "jin", name: "星瑾", kind: "人物", parent: "$hall", declare: {数值: [{label: "魔力", kind: "number"}]}, fields: {"数值.魔力": 300}},
        ]});
        expect(built.status).not.toBe("error");
        expect(built.details.results).toHaveLength(4);
        const ids = built.details.ids as Record<string, string>;
        expect(Object.keys(ids).sort()).toEqual(["hall", "jin", "land", "xia"]);

        const people = await call(run, OBJECT_TOOL_IDS.query, {kind: "人物", include: {fields: ["数值.魔力"]}});
        const items = people.details.items as Array<{name: string; fields: Record<string, unknown>}>;
        expect(items.map((item) => [item.name, item.fields])).toEqual([["星瑕", {"数值.魔力": 1200}], ["星瑾", {"数值.魔力": 300}]]);
        expect(people.text).toStartWith("读到 2 条（共 2 条）｜位置：");
        expect(people.text).toEndWith(`｜版本：${String(people.details.version)}`);
        // 名字不分大小写；fields: true 是全部字段；query 里的引用只有 ref。
        expect((await call(run, OBJECT_TOOL_IDS.query, {name: "xIA"})).details.items).toMatchObject([{id: ids.xia}]);
        const all = (await call(run, OBJECT_TOOL_IDS.query, {name: "星瑕", include: {fields: true}})).details.items as Array<{fields: Record<string, unknown>}>;
        expect(all[0]!.fields).toMatchObject({"数值.魔力": 1200});
        expect(all[0]!.fields["人物.所属"]).toEqual({ref: ids.hall});
        expect((await call(run, OBJECT_TOOL_IDS.query, {under: "学院"})).details.total).toBe(2);
        expect((await call(run, OBJECT_TOOL_IDS.query, {name: "小瑕"})).details.items).toMatchObject([{id: ids.xia}]);
        expect((await call(run, OBJECT_TOOL_IDS.query, {kind: ["人物", "组织"]})).details.total).toBe(4);
        expect(((await call(run, OBJECT_TOOL_IDS.query, {module: "数值"})).details.items as Array<{name: string}>).map((item) => item.name)).toEqual(["星瑕", "星瑾"]);

        const xia = await call(run, OBJECT_TOOL_IDS.get, {entry: "星瑕"});
        // 上级是直接上级（学院），不是最上层的大陆。
        expect(xia.details).toMatchObject({id: ids.xia, name: "星瑕", kind: "人物", parent: {id: ids.hall, name: "学院"}, folder: "人物", aliases: ["小瑕", "Xia"], summary: "", deleted: false, appeared: true});
        expect(xia.text).toBe(`${ids.xia!}「星瑕」｜位置：${String(xia.details.position)}｜版本：${String(xia.details.version)}`);
        expect(xia.details.modules).toEqual(expect.arrayContaining(["人物", "数值"]));
        const fields = xia.details.fields as Record<string, unknown>;
        expect(fields["数值.魔力"]).toBe(1200);
        expect(fields["人物.所属"]).toEqual({ref: ids.hall, name: "学院"});
        // 读到的键与值原样写回：引用带着名字也收；值没变的项照样过校验。
        const echoed = await call(run, OBJECT_TOOL_IDS.edit, {title: "原样写回", version: xia.details.version, edits: [
            {op: "set", entry: ids.xia, field: "人物.所属", value: fields["人物.所属"]},
            {op: "set", entry: ids.xia, field: "数值.魔力", value: 1500},
        ]});
        expect(echoed.status).not.toBe("error");
        expect(echoed.details.results).toMatchObject([{item: 1, wroteTo: {kind: "init"}}, {item: 2, wroteTo: {kind: "init"}, before: 1200, after: 1500}]);
        // 接着改：带上一次 edit 交回的 version，不用重读。
        const chained = await call(run, OBJECT_TOOL_IDS.edit, {title: "再改", version: echoed.details.version, edits: [{op: "set", entry: ids.jin, field: "数值.魔力", value: 900}]});
        expect(chained.status).not.toBe("error");
        // 之前 get 交回的 version 已经作废。
        const stale = await call(run, OBJECT_TOOL_IDS.edit, {title: "旧版本", version: xia.details.version, edits: [{op: "set", entry: ids.jin, field: "数值.魔力", value: 1}]});
        expect(stale).toMatchObject({status: "error", code: "stale-read"});
        expect(stale.text).not.toContain("canon_read");
        expect(stale.text).toContain("get 或 query");
        await close();
    }, 90_000);

    it("位置与写回同作者：缺省在最新一章末尾，剧情里改过的字段改设定写回那一笔、写明哪一章；at 给最初时改初值；预览不发布", async () => {
        const {run, close} = await scene();
        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "建", edits: [{op: "create", key: "xia", name: "星瑕", kind: "人物", fields: {"人物.身份": "学生"}}]});
        const xia = (built.details.ids as Record<string, string>).xia!;
        // 第 2 章里身份变了（剧情，用工具记）。
        const read = await run(AGENT_TOOL_IDS.read, {entry: xia});
        const version = /版本：(\S+)/u.exec(read.text)![1]!;
        const story = await run(AGENT_TOOL_IDS.write, {title: "入学考试", version, intent: "story", at: {chapter: 2}, edits: [{op: "set", entry: xia, field: "人物.身份", value: "新生"}]});
        expect(story.status).not.toBe("error");

        const now = await call(run, OBJECT_TOOL_IDS.get, {entry: xia, text: false});
        expect((now.details.fields as Record<string, unknown>)["人物.身份"]).toBe("新生");
        expect(now.details.text).toBeUndefined();
        const previewed = await call(run, OBJECT_TOOL_IDS.edit, {title: "改身份", version: now.details.version, preview: true, edits: [{op: "set", entry: xia, field: "人物.身份", value: "插班生"}]});
        expect(previewed.details).toMatchObject({preview: true, version: now.details.version, results: [{wroteTo: {kind: "change", text: "入学考试"}, before: "新生", after: "插班生"}]});
        expect(previewed.details.revision).toBeUndefined();
        expect((await call(run, OBJECT_TOOL_IDS.get, {entry: xia, text: false})).details.fields).toMatchObject({"人物.身份": "新生"});

        const written = await call(run, OBJECT_TOOL_IDS.edit, {title: "改身份", version: now.details.version, edits: [{op: "set", entry: xia, field: "人物.身份", value: "插班生"}]});
        expect(written.details.results).toMatchObject([{wroteTo: {kind: "change", text: "入学考试", chapter: "第 2 章（2）"}}]);
        // 结果文字带修订号与版本（嵌套调用的日志只存前 2 KB）。
        // 预览不比读取戳：之后世界里别处变了（这个条目没变），写入整批 stale-read，预览照样出结果，version 照旧。
        expect((await call(run, OBJECT_TOOL_IDS.edit, {title: "别处", edits: [{op: "create", name: "路人", kind: "人物"}]})).status).not.toBe("error");
        const late = {title: "再看", version: written.details.version, edits: [{op: "set", entry: xia, field: "人物.身份", value: "转学生"}]};
        expect(await call(run, OBJECT_TOOL_IDS.edit, late)).toMatchObject({status: "error", code: "stale-read"});
        expect((await call(run, OBJECT_TOOL_IDS.edit, {...late, preview: true})).details).toMatchObject({preview: true, version: written.details.version});
        expect(written.text).toStartWith(`作品：book｜已写入：修订 ${String(written.details.revision)}，版本 ${String(written.details.version)}。`);
        const initial = await call(run, OBJECT_TOOL_IDS.get, {entry: xia, at: "initial", text: false});
        expect((initial.details.fields as Record<string, unknown>)["人物.身份"]).toBe("学生");
        const first = await call(run, OBJECT_TOOL_IDS.edit, {title: "改最初", version: initial.details.version, at: "initial", edits: [{op: "set", entry: xia, field: "人物.身份", value: "旁听生"}]});
        // 改了初值，最新一章末尾的值仍由第 2 章那一笔给出：带来的变化里没有这一处，结果不写改前改后。
        expect(first.details.results).toEqual([{item: 1, op: "set", field: "人物.身份", entry: xia, wroteTo: {kind: "init"}}]);
        expect(first.details.impact).toEqual({broken: 0, pendingAdded: 0, pendingResolved: 0, laterRecords: 1});
        expect((await call(run, OBJECT_TOOL_IDS.get, {entry: xia, at: "initial", text: false})).details.fields).toMatchObject({"人物.身份": "旁听生"});
        await close();
    }, 90_000);

    it("失败交给代码码与 details：第几项、问题；剧情里的变化指向 canon_write，不提 canon_read；主文字照 get 读到的写法 replace 能找到", async () => {
        const {run, close} = await scene();
        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "建", edits: [
            {op: "create", key: "xia", name: "星瑕", kind: "人物", text: "她是学生。"},
            {op: "create", key: "jin", name: "星瑾", kind: "人物", declare: {数值: [{label: "魔力", kind: "number"}]}, fields: {"数值.魔力": 1}},
        ]});
        const {xia, jin} = built.details.ids as Record<string, string>;
        const got = await call(run, OBJECT_TOOL_IDS.get, {entry: xia!});
        const block = (got.details.text as Array<{block: string; text: string}>)[0]!;
        const replaced = await call(run, OBJECT_TOOL_IDS.edit, {title: "补一句", version: got.details.version, edits: [{op: "replace", entry: xia, field: `text[${block.block}]`, find: "她是学生。", with: "她是学院的学生。"}]});
        expect(replaced.status).not.toBe("error");

        const wrong = await call(run, OBJECT_TOOL_IDS.edit, {title: "改错", version: replaced.details.version, edits: [{op: "set", entry: xia, field: "人物.不存在", value: "x"}]});
        expect(wrong).toMatchObject({status: "error", code: "bad-edit"});
        expect(wrong.text).toContain("第 1 项");
        expect(wrong.details.item).toBe(1);
        const story = await call(run, OBJECT_TOOL_IDS.edit, {title: "记一笔", version: replaced.details.version, edits: [{op: "set", entry: xia, field: "简介", value: "学生"}, {op: "add", entry: jin, field: "数值.魔力", delta: 1}]});
        expect(story).toMatchObject({status: "error", code: "validation-failed"});
        expect((story.details.problems as Array<{code: string; item?: number}>)[0]).toMatchObject({code: "op-not-in-intent", item: 2});
        expect(story.text).toContain("canon_write");
        const many = await call(run, OBJECT_TOOL_IDS.edit, {title: "太多", edits: Array.from({length: 51}, (_, index) => ({op: "create", name: `多${String(index)}`, kind: "人物"}))});
        expect(many).toMatchObject({status: "error", code: "too-large"});
        // 第 1 章里记了一笔（剧情，用工具），最新一章末尾的魔力是累出来的：改它指向 canon_write，不提 canon_read。
        const read = await run(AGENT_TOOL_IDS.read, {entry: jin!});
        const added = await run(AGENT_TOOL_IDS.write, {title: "修炼", version: /版本：(\S+)/u.exec(read.text)![1]!, intent: "story", at: {chapter: 1}, edits: [{op: "add", entry: jin, field: "数值.魔力", delta: 2}]});
        expect(added.status).not.toBe("error");
        const now = await call(run, OBJECT_TOOL_IDS.get, {entry: jin!, text: false});
        const accumulated = await call(run, OBJECT_TOOL_IDS.edit, {title: "改魔力", version: now.details.version, edits: [{op: "set", entry: jin, field: "数值.魔力", value: 9}]});
        expect(accumulated).toMatchObject({status: "error", code: "accumulated-value", details: {item: 1}});
        expect(accumulated.text).toContain("canon_write");
        expect(accumulated.text).not.toContain("canon_read");
        const missing = await call(run, OBJECT_TOOL_IDS.get, {entry: "没有这个人"});
        expect(missing).toMatchObject({status: "error", code: "not-found"});
        const noVersion = await call(run, OBJECT_TOOL_IDS.edit, {title: "不带版本", edits: [{op: "set", entry: xia, field: "简介", value: "x"}]});
        expect(noVersion.text).toContain("query、get 或上一次 edit 交回的 version");
        await close();
    }, 90_000);

    it("带主文字一页至多 100 条，对象拼成一批；超过 limit 标 truncated；显示名撞上别的字段的 id 时键写 id，写回落在同一个字段上；长块整段写回不受 8000 字限制", async () => {
        const {run, author, close} = await scene();
        for (let start = 0; start < 120; start += 50) {
            const edits = Array.from({length: Math.min(50, 120 - start)}, (_, index) => ({op: "create", name: `路人${String(start + index)}`, kind: "人物", text: `第 ${String(start + index)} 个路人。`}));
            expect((await call(run, OBJECT_TOOL_IDS.edit, {title: "建路人", edits})).status).not.toBe("error");
        }
        const all = await call(run, OBJECT_TOOL_IDS.query, {include: {text: true}});
        expect(all.details).toMatchObject({total: 120, truncated: false});
        expect((all.details.items as Array<{text: Array<{text: string}>}>).map((item) => item.text[0]!.text).at(-1)).toBe("第 119 个路人。");
        expect((await call(run, OBJECT_TOOL_IDS.query, {limit: 30})).details).toMatchObject({total: 120, truncated: true});
        // 世界服务带主文字一页至多 100 条，多要的截下来。
        const page = await author.canon.call("entries", {include: {text: true}, limit: 500});
        if (!page.ok) throw new Error(JSON.stringify(page.failure));
        expect(page.value.items).toHaveLength(100);
        expect(page.value.cursor).toBeDefined();

        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "建", edits: [{op: "create", key: "xia", name: "星瑕", kind: "人物", declare: {数值: [{id: "power", label: "魔力", kind: "number"}, {label: "power", kind: "number"}]}, fields: {"数值.魔力": 1}}]});
        const xia = (built.details.ids as Record<string, string>).xia!;
        const got = await call(run, OBJECT_TOOL_IDS.get, {entry: xia, text: false});
        const fields = got.details.fields as Record<string, unknown>;
        const other = Object.keys(fields).find((key) => key.startsWith("数值.") && key !== "数值.魔力")!;
        expect(fields["数值.魔力"]).toBe(1);
        // 第二个字段的显示名是 power，与“魔力”的 id 相同：写 “数值.power” 会解析到“魔力”（id 优先），所以键写它自己的 id。
        expect(other).not.toBe("数值.power");
        expect(fields[other]).toBeNull();
        const written = await call(run, OBJECT_TOOL_IDS.edit, {title: "改", version: got.details.version, edits: [{op: "set", entry: xia, field: other, value: 5}]});
        expect(written.status).not.toBe("error");
        expect((await call(run, OBJECT_TOOL_IDS.get, {entry: xia, text: false})).details.fields).toMatchObject({"数值.魔力": 1, [other]: 5});

        // get 不分页：超过 8000 字的块整段读到，改一个字整段写回（工具那边这样写会被拒，只能 replace）。
        const long = await call(run, OBJECT_TOOL_IDS.edit, {title: "长块", edits: [{op: "create", key: "long", name: "长卷", kind: "人物", text: `${"长".repeat(9000)}结尾`}]});
        const scroll = (long.details.ids as Record<string, string>).long!;
        const read = await call(run, OBJECT_TOOL_IDS.get, {entry: scroll});
        const block = (read.details.text as Array<{block: string; text: string}>)[0]!;
        expect(block.text).toEndWith("结尾");
        const whole = await call(run, OBJECT_TOOL_IDS.edit, {title: "整段写回", version: read.details.version, edits: [{op: "set", entry: scroll, field: `text[${block.block}]`, value: block.text.replace("结尾", "完")}]});
        expect(whole.status).not.toBe("error");
        expect(((await call(run, OBJECT_TOOL_IDS.get, {entry: scroll})).details.text as Array<{text: string}>)[0]!.text).toBe(`${"长".repeat(9000)}完`);
        await close();
    }, 120_000);

    it("细节：问题带第几项；显示名里有点号时键写 id；没有改动的项与写了的项混在一批，全都没有改动时不发布；没写代号的新条目是 #第几项；重发同一次调用；query 的 version 能直接改；引用写成对象时也认代号", async () => {
        const {run, close} = await scene();
        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "建", edits: [
            {op: "create", key: "hall", name: "学院", kind: "组织"},
            {op: "create", name: "星瑕", kind: "人物", text: "她是学生。", declare: {数值: [{label: "Lv.上限", kind: "number"}]}, fields: {"人物.所属": {ref: "$hall"}}},
        ]}, "inv-built");
        const ids = built.details.ids as Record<string, string>;
        expect(Object.keys(ids).sort()).toEqual(["#2", "hall"]);
        const again = await call(run, OBJECT_TOOL_IDS.edit, {title: "建", edits: [{op: "create", name: "不会建", kind: "人物"}]}, "inv-built");
        expect(again.details).toMatchObject({repeated: true, revision: built.details.revision});

        const xia = ids["#2"]!;
        const got = await call(run, OBJECT_TOOL_IDS.get, {entry: xia});
        const fields = got.details.fields as Record<string, unknown>;
        expect(fields["人物.所属"]).toEqual({ref: ids.hall, name: "学院"});
        const level = Object.keys(fields).find((key) => key.startsWith("数值."))!;
        expect(level).not.toContain("Lv.上限");
        const block = (got.details.text as Array<{block: string; text: string}>)[0]!;
        // 同一批里两项改同一处：内核报在第二项上。
        const twice = await call(run, OBJECT_TOOL_IDS.edit, {title: "改两次", version: got.details.version, edits: [{op: "set", entry: xia, field: "简介", value: "甲"}, {op: "set", entry: xia, field: "简介", value: "乙"}]});
        expect(twice).toMatchObject({status: "error", code: "validation-failed"});
        expect((twice.details.problems as Array<{code: string; item?: number}>)[0]).toMatchObject({code: "duplicate-address", item: 2});
        const listed = await call(run, OBJECT_TOOL_IDS.query, {kind: "人物"});
        const mixed = await call(run, OBJECT_TOOL_IDS.edit, {title: "混在一批", version: listed.details.version, edits: [
            {op: "set", entry: xia, field: `text[${block.block}]`, value: block.text},
            {op: "set", entry: xia, field: level, value: 9},
        ]});
        expect(mixed.details.results).toMatchObject([{item: 1, unchanged: true}, {item: 2, wroteTo: {kind: "init"}, after: 9}]);
        // 全部项都没有改动：不发布，没有修订。
        const same = await call(run, OBJECT_TOOL_IDS.edit, {title: "原样", version: mixed.details.version, edits: [{op: "set", entry: xia, field: `text[${block.block}]`, value: block.text}]});
        expect(same.details.results).toEqual([{item: 1, op: "set", field: `text[${block.block}]`, unchanged: true}]);
        expect(same.details.revision).toBeUndefined();
        expect(((await call(run, OBJECT_TOOL_IDS.get, {entry: xia, text: false})).details.fields as Record<string, unknown>)[level]).toBe(9);
        await close();
    }, 90_000);

    it("schema 列出种类与默认模块、模块的键与字段；history 列出修订，revert 还原", async () => {
        const {run, close} = await scene();
        const schema = await call(run, OBJECT_TOOL_IDS.schema, {tags: true});
        const kinds = schema.details.kinds as Array<{kind: string; modules: string[]}>;
        expect(kinds.find((kind) => kind.kind === "人物")?.modules).toContain("人物");
        const modules = schema.details.modules as Array<{key: string; namespace: string; ownFields: boolean}>;
        expect(modules.find((module) => module.namespace === "character")).toMatchObject({key: "人物"});
        expect(Array.isArray(schema.details.tags)).toBe(true);

        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "建一个", edits: [{op: "create", name: "星瑕", kind: "人物"}]});
        const history = await call(run, OBJECT_TOOL_IDS.history, {limit: 5});
        expect((history.details.revisions as Array<{revision: string; by: string; title: string}>)[0]).toMatchObject({revision: built.details.revision, by: "agent", title: "建一个"});
        const reverted = await call(run, OBJECT_TOOL_IDS.revert, {revision: built.details.revision});
        expect(reverted.status).not.toBe("error");
        expect((await call(run, OBJECT_TOOL_IDS.query, {})).details.total).toBe(0);
        await close();
    }, 90_000);

    it("带 project：不绑作品的会话读写别的书（query、get、schema、history、edit、revert），读取文字行首标作品、写入与还原总标；写没登记的名字抛 unknown-project，details 交得到", async () => {
        const {run, other, authorOf, close} = await scene(null);
        const none = await call(run, OBJECT_TOOL_IDS.query, {});
        expect(none).toMatchObject({status: "error", code: "no-project"});
        expect(none.text).toContain("other（雾港）");
        expect(none.details).toEqual({code: "no-project"});

        const built = await call(run, OBJECT_TOOL_IDS.edit, {project: other.name, title: "建", edits: [{op: "create", key: "xia", name: "星瑕", kind: "人物", fields: {"人物.身份": "学生"}}]});
        expect(built.text).toStartWith("作品：other｜已写入：");
        const xia = (built.details.ids as Record<string, string>).xia!;

        const queried = await call(run, OBJECT_TOOL_IDS.query, {project: other.id});
        expect(queried.text).toStartWith("作品：other｜读到 1 条（共 1 条）｜位置：");
        expect((queried.details.items as Array<{name: string}>).map((item) => item.name)).toEqual(["星瑕"]);
        const got = await call(run, OBJECT_TOOL_IDS.get, {project: other.name, entry: xia});
        expect(got.text).toStartWith(`作品：other｜${xia}「星瑕」｜位置：`);
        expect(got.text).toMatch(/版本：\S+$/u);
        expect(got.details.version).toMatch(/^\d+·[0-9a-f]{12}$/u);
        expect((await call(run, OBJECT_TOOL_IDS.schema, {project: other.name})).details.kinds).toBeDefined();
        const history = await call(run, OBJECT_TOOL_IDS.history, {project: other.name});
        expect((history.details.revisions as Array<{title: string; by: string}>).filter((item) => item.by === "agent").map((item) => item.title)).toEqual(["建"]);

        const edited = await call(run, OBJECT_TOOL_IDS.edit, {project: other.name, title: "改身份", version: got.details.version, edits: [{op: "set", entry: xia, field: "人物.身份", value: "老师"}]});
        expect(edited.text).toStartWith("作品：other｜已写入：");
        const reverted = await call(run, OBJECT_TOOL_IDS.revert, {project: other.name, revision: String(edited.details.revision)});
        expect(reverted.text).toStartWith("作品：other｜已还原：");
        expect((await call(run, OBJECT_TOOL_IDS.get, {project: other.name, entry: xia, text: false})).details.fields).toMatchObject({"人物.身份": "学生"});
        // 改动落在 other：它自己的作者窗口里查得到。
        const window = await authorOf(other.name);
        const names = await window.canon.call("findEntries", {query: "星瑕", position: {kind: "initial"}, limit: 5});
        expect(names.ok && names.value.items.map((item) => item.name)).toEqual(["星瑕"]);

        const missing = await call(run, OBJECT_TOOL_IDS.query, {project: "没有这本"});
        expect(missing).toMatchObject({status: "error", code: "unknown-project"});
        expect(missing.details).toEqual({code: "unknown-project"});
        const refused = await call(run, OBJECT_TOOL_IDS.edit, {project: "没有这本", title: "不该写", edits: [{op: "create", name: "不该有", kind: "人物"}]});
        expect(refused).toMatchObject({status: "error", code: "unknown-project"});
        await close();
    }, 90_000);

    it("绑作品的会话：不写 project 读写所属的书，读取文字不标作品；写了所属的书自己的短名则标", async () => {
        const {run, close} = await scene();
        const plain = await call(run, OBJECT_TOOL_IDS.query, {});
        expect(plain.text).toStartWith("读到 ");
        const same = await call(run, OBJECT_TOOL_IDS.query, {project: "book"});
        expect(same.text).toStartWith("作品：book｜读到 ");
        expect(same.details).toEqual(plain.details);
        await close();
    }, 90_000);

    it("同批 create 支持主文字与字段的前向引用与双向互引；重复 key 或不存在的 $代号 被拒（输出 7）", async () => {
        const {run, close} = await scene();
        // 1. 前向引用（父索引在子条目之前，主文字引用后面的子条目）+ 双向互引（A 与 B 在主文字和字段上互相引用）。
        const built = await call(run, OBJECT_TOOL_IDS.edit, {title: "前向与互引", edits: [
            {op: "create", key: "index", name: "学院索引", kind: "组织", text: '成员：<Ref id="$alice" />、<Ref id="$bob" />。'},
            {op: "create", key: "alice", name: "星瑕", kind: "人物", parent: "$index", fields: {"人物.所属": "$index"}, text: '搭档是 <Ref id="$bob" />。'},
            {op: "create", key: "bob", name: "星瑾", kind: "人物", parent: "$index", fields: {"人物.所属": "$index"}, text: '搭档是 <Ref id="$alice" />。'},
        ]});
        expect(built.status).not.toBe("error");
        const ids = built.details.ids as Record<string, string>;
        const [indexId, aliceId, bobId] = [ids.index!, ids.alice!, ids.bob!];

        const indexEntry = await call(run, OBJECT_TOOL_IDS.get, {entry: indexId});
        const aliceEntry = await call(run, OBJECT_TOOL_IDS.get, {entry: aliceId});
        const bobEntry = await call(run, OBJECT_TOOL_IDS.get, {entry: bobId});
        expect((indexEntry.details.text as Array<{text: string}>)[0]?.text).toContain(`<Ref id="${aliceId}"`);
        expect((indexEntry.details.text as Array<{text: string}>)[0]?.text).toContain(`<Ref id="${bobId}"`);
        expect((aliceEntry.details.text as Array<{text: string}>)[0]?.text).toContain(`<Ref id="${bobId}"`);
        expect((bobEntry.details.text as Array<{text: string}>)[0]?.text).toContain(`<Ref id="${aliceId}"`);

        // 2. 重复 key 在预扫描阶段即拒收。
        const dup = await call(run, OBJECT_TOOL_IDS.edit, {title: "重复代号", version: bobEntry.details.version, edits: [
            {op: "create", key: "dup", name: "甲", kind: "人物"},
            {op: "create", key: "dup", name: "乙", kind: "人物"},
        ]});
        expect(dup).toMatchObject({status: "error", code: "bad-edit", details: {item: 2}});
        expect(dup.text).toContain("已经用过");

        // 3. 引用不存在的 $代号 被拒收并说明是同批 create 的代号。
        const missing = await call(run, OBJECT_TOOL_IDS.edit, {title: "缺失代号", version: bobEntry.details.version, edits: [
            {op: "create", key: "only", name: "丙", kind: "人物", text: '引用 <Ref id="$nobody" />'},
        ]});
        expect(missing).toMatchObject({status: "error", code: "bad-edit", details: {item: 1}});
        expect(missing.text).toContain("$nobody 不是这一批 create 的代号");

        // 4. 非法 key（以 $ 或 # 开头、空串/含首尾空白）直接被拒收；未写 key 的匿名 create 不可被 "$#1" 暗中引用。
        const dollarKey = await call(run, OBJECT_TOOL_IDS.edit, {title: "带美元符key", version: bobEntry.details.version, edits: [
            {op: "create", key: "$bad", name: "丁", kind: "人物"},
        ]});
        expect(dollarKey).toMatchObject({status: "error", code: "bad-edit", details: {item: 1}});
        expect(dollarKey.text).toContain('key 不带开头的 "$"');

        const hashKey = await call(run, OBJECT_TOOL_IDS.edit, {title: "带井号key", version: bobEntry.details.version, edits: [
            {op: "create", key: "#1", name: "戊", kind: "人物"},
        ]});
        expect(hashKey).toMatchObject({status: "error", code: "bad-edit", details: {item: 1}});
        expect(hashKey.text).toContain('不能以 "#" 开头');

        const blankKey = await call(run, OBJECT_TOOL_IDS.edit, {title: "空白key", version: bobEntry.details.version, edits: [
            {op: "create", key: " a ", name: "己", kind: "人物"},
        ]});
        expect(blankKey).toMatchObject({status: "error", code: "bad-edit", details: {item: 1}});

        const anonRef = await call(run, OBJECT_TOOL_IDS.edit, {title: "暗引匿名项", version: bobEntry.details.version, edits: [
            {op: "create", name: "匿名项", kind: "人物"},
            {op: "create", key: "refAnon", name: "引用方", kind: "人物", text: '尝试引用 <Ref id="$#1" />'},
        ]});
        expect(anonRef).toMatchObject({status: "error", code: "bad-edit", details: {item: 2}});
        expect(anonRef.text).toContain("$#1 不是这一批 create 的代号");

        // 5. move.after 拦截同批新建的 $代号，直接回明确的 bad-edit（不落到内核误报 order-exhausted）。
        const moveAfterTmp = await call(run, OBJECT_TOOL_IDS.edit, {title: "move.after写代号", version: bobEntry.details.version, edits: [
            {op: "create", key: "newSib", name: "新兄弟", kind: "人物", parent: indexId},
            {op: "move", entry: aliceId, after: "$newSib"},
        ]});
        expect(moveAfterTmp).toMatchObject({status: "error", code: "bad-edit", details: {item: 2}});
        expect(moveAfterTmp.text).toContain("move 的 after 只能填已有的兄弟条目");
        await close();
    }, 90_000);
});
