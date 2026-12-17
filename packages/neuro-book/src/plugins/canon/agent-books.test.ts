/**
 * 设定工具指明一本书（docs/specs/canon/agent-tools.md 输出 27 到 30、失败表与验收 7 到 15）：不绑作品的会话靠 `project` 读写，绑着
 * 作品的会话靠它读写别的书；写与不写的落点、作品标注、找不到书的回话、版本串不绑作品的已知限制、给审批的判定对象。
 *
 * 场地见 `testing/agent-scene.ts`：两部真实的作品（短名 `book` 书名“长夜”，短名 `other` 书名“雾港”），世界服务在各自的项目子进程里。
 * 这里直接调产品的工具实现，不过内核：参数声明的校验（空串与非字符串被拒收）与审批在 `nbook.agent` 里，见 `agent-books-session.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {Value} from "typebox/value";

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {killSpawnedProjects} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {BOOK_PARAMETER} from "nbook/shared/book-ref";

import type {CanonClient} from "./shared/contracts";

import {CANON_OBJECT_CONTRIBUTIONS, canonObjectMethods, OBJECT_TOOL_IDS} from "./backend/agent-object";
import {AGENT_TOOL_IDS, CANON_AGENT_TOOL_CONTRIBUTIONS, canonAgentTools} from "./backend/agent-tools";
import {agentScene} from "./testing/agent-scene";
import {until} from "./testing/harness";

let tmp = "";
const harnesses: ProjectHarness[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "agent-books");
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

/** 绑着 `book` 的会话：会话头里是项目 id（与产品一样），要先起场地才知道 id，所以先以无作品的会话起，再换一个带 id 的会话。 */
async function bound() {
    const scene = await agentScene(tmp, harnesses, null);
    return {...scene, run: scene.runAs(scene.book.id)};
}

/** 这本书的改动记录里 Agent 写的修订（场地建库时作者那边另有一条系统的“章序调整”）：标题与写入的会话。 */
async function agentRevisions(window: {readonly canon: CanonClient}): Promise<Array<{title: string; session: string}>> {
    const read = await window.canon.call("revisions", {});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    return read.value.items.flatMap((item) => (item.by.kind === "agent" ? [{title: item.title, session: item.by.session}] : []));
}

const firstLine = (result: ToolResult): string => result.text.split("\n")[0]!;
const versionIn = (result: ToolResult): string => /版本：(\S+)/u.exec(result.text)?.[1] ?? "";
const idOf = (result: ToolResult, key: string): string => (result.details as {ids: Record<string, string>}).ids[`tmp:${key}`] ?? (result.details as {ids: Record<string, string>}).ids[key]!;

const NO_SERVICES = {projects: null, remote: null as never, entryKinds: () => [], causalChecks: async () => null};

describe("设定工具的 project 参数（canon/agent-tools.md 输出 27、30）", () => {
    it("声明：四个工具都有可选参数 project，六个方法也有；声明的 version 各升一位", () => {
        for (const contribution of CANON_AGENT_TOOL_CONTRIBUTIONS) {
            const parameters = contribution.declaration.parameters as {properties: Record<string, unknown>; required?: string[]};
            expect(parameters.properties["project"], contribution.id).toEqual(BOOK_PARAMETER);
            expect(parameters.required ?? [], contribution.id).not.toContain("project");
            // 没有所属作品的会话里 project 必填（permissions.md 输出 29）靠这个标记；漏标的工具模型漏写时要到批准之后才失败。
            expect((contribution.declaration as {book?: true}).book, contribution.id).toBe(true);
        }
        expect(CANON_AGENT_TOOL_CONTRIBUTIONS.map((item) => [item.id, item.declaration.version])).toEqual([
            [AGENT_TOOL_IDS.lookup, "2"],
            [AGENT_TOOL_IDS.tree, "2"],
            [AGENT_TOOL_IDS.read, "3"],
            [AGENT_TOOL_IDS.write, "4"],
        ]);
        const valid: Record<string, {readonly args: Record<string, unknown>; readonly version: string}> = {
            [OBJECT_TOOL_IDS.query]: {args: {}, version: "2"},
            [OBJECT_TOOL_IDS.get]: {args: {entry: "x"}, version: "2"},
            [OBJECT_TOOL_IDS.schema]: {args: {}, version: "2"},
            [OBJECT_TOOL_IDS.history]: {args: {}, version: "2"},
            [OBJECT_TOOL_IDS.edit]: {args: {title: "t", edits: [{op: "set"}]}, version: "2"},
            [OBJECT_TOOL_IDS.revert]: {args: {revision: "r"}, version: "2"},
            [OBJECT_TOOL_IDS.chapters]: {args: {}, version: "1"},
            [OBJECT_TOOL_IDS.changes]: {args: {}, version: "1"},
            [OBJECT_TOOL_IDS.writeChanges]: {args: {title: "t", version: 1, ops: [{op: "create"}]}, version: "1"},
            [OBJECT_TOOL_IDS.records]: {args: {kind: "x"}, version: "1"},
            [OBJECT_TOOL_IDS.decisions]: {args: {}, version: "1"},
            [OBJECT_TOOL_IDS.writeDecisions]: {args: {title: "t", version: 1, ops: [{op: "create"}]}, version: "1"},
        };
        for (const contribution of CANON_OBJECT_CONTRIBUTIONS) {
            const parameters = contribution.declaration.parameters as never;
            const spec = valid[contribution.id]!;
            expect(Value.Check(parameters, spec.args), contribution.id).toBe(true);
            expect(Value.Check(parameters, {...spec.args, project: "other"}), contribution.id).toBe(true);
            expect(Value.Check(parameters, {...spec.args, project: ""}), contribution.id).toBe(false);
            expect(Value.Check(parameters, {...spec.args, project: 3}), contribution.id).toBe(false);
            expect(contribution.declaration.version, contribution.id).toBe(spec.version);
            expect((contribution.declaration as {book?: true}).book, contribution.id).toBe(true);
        }
    });

    it("审批对象：十六个工具与方法写了 project 时交出 {kind: project, value}，没写交空", () => {
        const implementations = {...canonAgentTools(NO_SERVICES), ...canonObjectMethods(NO_SERVICES)};
        expect(Object.keys(implementations)).toHaveLength(16);
        for (const [id, implementation] of Object.entries(implementations)) {
            expect(implementation.subjects?.({project: "other"}), id).toEqual([{kind: "project", value: "other"}]);
            expect(implementation.subjects?.({}), id).toEqual([]);
        }
    });

    it("不绑作品的会话：不写 project 得 no-project，文字列出短名与书名、没有项目 id；写短名建条目，写 id 读到同一条，读取第一行标作品；改动落在那本书、写入者是这个会话", async () => {
        const {run, book, other, author, authorOf, close} = await agentScene(tmp, harnesses, null);
        const refused = await run(AGENT_TOOL_IDS.lookup, {names: ["星瑕"]});
        expect(refused).toMatchObject({status: "error", code: "no-project"});
        expect(refused.text).toContain("project 参数");
        expect(refused.text).toContain("book（长夜）");
        expect(refused.text).toContain("other（雾港）");
        expect(refused.text).not.toContain(book.id);
        expect(refused.text).not.toContain(other.id);

        const created = await run(AGENT_TOOL_IDS.write, {project: other.name, title: "建人物", edits: [{op: "create", name: "星瑕", kind: "人物"}]});
        expect(created.status).not.toBe("error");
        expect(created.text).toStartWith("作品：other｜已写入：");
        const xia = idOf(created, "#1");
        expect(created.text).not.toContain(other.id);

        const read = await run(AGENT_TOOL_IDS.read, {project: other.id, entry: "星瑕"});
        expect(read.status).not.toBe("error");
        expect(firstLine(read)).toStartWith("作品：other｜位置：");
        expect(firstLine(read)).toMatch(/版本：\d+·[0-9a-f]{12}$/u);
        expect(read.text).toContain(xia);
        expect(read.text).not.toContain(other.id);

        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建人物", session: "s1"}]);
        expect(await agentRevisions(author)).toEqual([]);
        await close();
    }, 90_000);

    it("绑作品的会话：不写 project 读写所属的书且读取第一行不标作品；写别的书的短名落在那本书；写所属的书自己的短名行为同不写，只是读取第一行多一段标注", async () => {
        const {run, other, author, authorOf, close} = await bound();
        const mine = await run(AGENT_TOOL_IDS.write, {title: "建甲", edits: [{op: "create", name: "甲", kind: "人物"}]});
        expect(mine.status).not.toBe("error");
        expect(mine.text).toStartWith("作品：book｜已写入：");
        const plain = await run(AGENT_TOOL_IDS.read, {entry: "甲"});
        expect(firstLine(plain)).toStartWith("位置：");
        expect(plain.text).not.toContain("作品：");

        const theirs = await run(AGENT_TOOL_IDS.write, {project: other.name, title: "建乙", edits: [{op: "create", name: "乙", kind: "人物"}]});
        expect(theirs.text).toStartWith("作品：other｜已写入：");
        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建乙", session: "s1"}]);
        expect(await agentRevisions(author)).toEqual([{title: "建甲", session: "s1"}]);

        const same = await run(AGENT_TOOL_IDS.read, {project: "book", entry: "甲"});
        expect(firstLine(same)).toStartWith("作品：book｜位置：");
        expect(same.text.split("\n").slice(1)).toEqual(plain.text.split("\n").slice(1));

        // 看树、查名字同样可以指别的书；不写 project 的看不到别的书的条目。
        expect((await run(AGENT_TOOL_IDS.tree, {project: other.name})).text).toContain("乙 [人物]");
        expect(firstLine(await run(AGENT_TOOL_IDS.tree, {project: other.name}))).toStartWith("作品：other｜位置：");
        expect((await run(AGENT_TOOL_IDS.tree, {})).text).not.toContain("乙");
        const looked = await run(AGENT_TOOL_IDS.lookup, {project: other.name, names: ["乙", "甲"]});
        expect(firstLine(looked)).toStartWith("作品：other｜位置：");
        expect(looked.text).toContain("「乙」");
        expect(looked.text).toContain("“甲”：没有这个名字的条目");
        await close();
    }, 90_000);

    it("漏写 project 回落所属的书：读了别的书再写，改动落在所属的书，回话行首标的是所属的书（写入与还原无论写没写 project 都标）", async () => {
        const {run, other, authorOf, close} = await bound();
        const seen = await run(AGENT_TOOL_IDS.read, {project: other.name, entry: "不存在"});
        expect(seen.status).toBe("error");
        const forgot = await run(AGENT_TOOL_IDS.write, {title: "本想写乙书", edits: [{op: "create", name: "漏写", kind: "人物"}]});
        expect(forgot.text).toStartWith("作品：book｜已写入：");
        expect((await run(AGENT_TOOL_IDS.lookup, {names: ["漏写"]})).text).toContain("「漏写」");
        expect((await run(AGENT_TOOL_IDS.lookup, {project: other.name, names: ["漏写"]})).text).toContain("“漏写”：没有这个名字的条目");
        expect(await agentRevisions(await authorOf(other.name))).toEqual([]);

        const reverted = await run(AGENT_TOOL_IDS.write, {title: "撤回", revert: {revision: (forgot.details as {revision: string}).revision}});
        expect(reverted.text).toStartWith("作品：book｜已还原：");
        const revertedOther = await (async () => {
            const made = await run(AGENT_TOOL_IDS.write, {project: other.name, title: "建", edits: [{op: "create", name: "丙", kind: "人物"}]});
            return run(AGENT_TOOL_IDS.write, {project: other.name, title: "撤", revert: {revision: (made.details as {revision: string}).revision}});
        })();
        expect(revertedOther.text).toStartWith("作品：other｜已还原：");
        await close();
    }, 90_000);

    it("作品标注按效果（输出 29）：十六处调用点（四个工具、十二个 eval 方法）逐个核对，写入与还原不写 project 也标、成功与世界侧失败都标，读取只在写了 project 时标；取书失败不标", async () => {
        const {run, other, close} = await bound();
        // 表要覆盖全部十六处，且各行的效果与声明表一致：声明的效果与调用点传给 withWorld 的各写一份，两头不对就会在这里露出来。
        const declaredEffects = Object.fromEntries([...CANON_AGENT_TOOL_CONTRIBUTIONS, ...CANON_OBJECT_CONTRIBUTIONS].map((item) => [item.id, (item.declaration as unknown as {effect: string}).effect]));
        let serial = 0;
        const create = (): Record<string, unknown> => ({title: "建", edits: [{op: "create", name: `新${String(++serial)}`, kind: "物品"}]});
        /** `revision` 是同一本书里刚写的一条修订（还原用）；`version` 是同一本书当前版本串（编排写用）。 */
        const rows: ReadonlyArray<{id: string; effect: "read" | "write"; args: (revision: string, version: string) => Record<string, unknown>}> = [
            {id: AGENT_TOOL_IDS.lookup, effect: "read", args: () => ({names: ["甲"]})},
            {id: AGENT_TOOL_IDS.tree, effect: "read", args: () => ({})},
            {id: AGENT_TOOL_IDS.read, effect: "read", args: () => ({entry: "甲"})},
            {id: AGENT_TOOL_IDS.write, effect: "write", args: create},
            {id: OBJECT_TOOL_IDS.query, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.get, effect: "read", args: () => ({entry: "甲"})},
            {id: OBJECT_TOOL_IDS.schema, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.history, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.edit, effect: "write", args: create},
            {id: OBJECT_TOOL_IDS.revert, effect: "write", args: (revision) => ({revision})},
            {id: OBJECT_TOOL_IDS.chapters, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.changes, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.writeChanges, effect: "write", args: (_r, version) => ({title: "记拍", version, ops: [{op: "create", id: `tmp:c${String(++serial)}`, certainty: "idea", text: `想法${String(serial)}`}]})},
            {id: OBJECT_TOOL_IDS.records, effect: "read", args: () => ({kind: "x"})},
            {id: OBJECT_TOOL_IDS.decisions, effect: "read", args: () => ({})},
            {id: OBJECT_TOOL_IDS.writeDecisions, effect: "write", args: (_r, version) => ({title: "记待定", version, ops: [{op: "create", id: `tmp:d${String(++serial)}`, text: `待定${String(serial)}`}]})},
        ];
        expect(rows.map((row) => row.id).toSorted()).toEqual(Object.keys(declaredEffects).toSorted());
        expect(rows.map((row) => [row.id, row.effect])).toEqual(rows.map((row) => [row.id, declaredEffects[row.id]]));

        // 两本书里都先有“甲”，读取才有成功的结果可标。
        for (const project of [{}, {project: other.name}]) expect((await run(AGENT_TOOL_IDS.write, {...project, title: "建甲", edits: [{op: "create", name: "甲", kind: "物品"}]})).status).not.toBe("error");
        for (const row of rows) {
            for (const mode of [{label: "不写 project", project: {}, book: "book", writtenProject: false}, {label: "写别的书", project: {project: other.name}, book: "other", writtenProject: true}]) {
                const made = row.id === OBJECT_TOOL_IDS.revert ? await run(AGENT_TOOL_IDS.write, {...mode.project, ...create()}) : null;
                const snap = row.id === OBJECT_TOOL_IDS.writeChanges || row.id === OBJECT_TOOL_IDS.writeDecisions ? await run(OBJECT_TOOL_IDS.chapters, {...mode.project}) : null;
                const version = snap === null ? "" : (snap.details as {version: string}).version;
                const result = await run(row.id, {...mode.project, ...row.args(made === null ? "" : (made.details as {revision: string}).revision, version)});
                const label = `${row.id}（${mode.label}）`;
                expect(result.status, `${label}：${result.text}`).not.toBe("error");
                const marked = row.effect === "write" || mode.writtenProject;
                expect(result.text.startsWith(`作品：${mode.book}｜`), label).toBe(marked);
                if (!marked) expect(result.text.startsWith("作品："), label).toBe(false);
            }
        }
        // 世界侧的写入失败也标：漏写 project 时最先露出来的常是回落的那本书里找不到条目，书名是模型发现落错书的线索。
        const missing = {title: "挂在不存在的上级下", edits: [{op: "create", name: "孤儿", kind: "物品", parent: "不存在的上级"}]};
        for (const id of [AGENT_TOOL_IDS.write, OBJECT_TOOL_IDS.edit]) {
            const mine = await run(id, missing);
            expect(mine.status, id).toBe("error");
            expect(mine.text.startsWith("作品：book｜"), `${id}：${mine.text}`).toBe(true);
            const theirs = await run(id, {project: other.name, ...missing});
            expect(theirs.status, id).toBe("error");
            expect(theirs.text.startsWith("作品：other｜"), `${id}：${theirs.text}`).toBe(true);
        }
        const noRevision = await run(OBJECT_TOOL_IDS.revert, {revision: "r-没有这条"});
        expect(noRevision.status).toBe("error");
        expect(noRevision.text.startsWith("作品：book｜"), noRevision.text).toBe(true);

        // 取书失败（文字自带书的信息）不标。
        for (const id of [AGENT_TOOL_IDS.write, OBJECT_TOOL_IDS.edit, OBJECT_TOOL_IDS.revert]) {
            const refused = await run(id, {project: "没有这本", ...(id === OBJECT_TOOL_IDS.revert ? {revision: "x"} : create())});
            expect(refused, id).toMatchObject({status: "error", code: "unknown-project"});
            expect(refused.text.startsWith("作品："), id).toBe(false);
        }
        await close();
    }, 240_000);

    it("找不到书：写没登记的名字、写地址、所属的作品已不在书架上，回话各按来源说，不含项目 id", async () => {
        const {run, runAs, book, other, close} = await bound();
        const unknown = await run(AGENT_TOOL_IDS.lookup, {project: "没有这本", names: ["星瑕"]});
        expect(unknown).toMatchObject({status: "error", code: "unknown-project"});
        expect(unknown.text).toContain("没有叫“没有这本”的作品");
        expect(unknown.text).toContain("project 写作品的短名，不是书名");
        expect(unknown.text).toContain("book（长夜）");
        expect(unknown.text).toContain("other（雾港）");
        for (const id of [book.id, other.id]) expect(unknown.text).not.toContain(id);

        for (const address of ["project://", "projects://other/a.md"]) {
            const rejected = await run(AGENT_TOOL_IDS.tree, {project: address});
            expect(rejected, address).toMatchObject({status: "error", code: "unknown-project"});
            expect(rejected.text, address).toContain("project 只写作品的短名，不带地址");
            expect(rejected.text, address).toContain("要用本书时不写这个参数");
        }

        // 会话头里的作品不在登记表里（被移出了书架）：走同一条取租约的路径，会话头里的 id 不交给模型，也不叫它改 project。
        const removed = "5c1f3a7e-0000-4000-8000-000000000000";
        const goneRun = runAs(removed);
        const lost = await goneRun(AGENT_TOOL_IDS.lookup, {names: ["星瑕"]});
        expect(lost).toMatchObject({status: "error", code: "unknown-project"});
        expect(lost.text).toContain("已经不在书架上");
        expect(lost.text).not.toContain(removed);
        expect(lost.text).not.toContain("project");
        expect((await goneRun(AGENT_TOOL_IDS.lookup, {project: other.name, names: ["星瑕"]})).status).not.toBe("error");

        // 不绑作品的会话写了地址：没有本书，不说“不写这个参数”。
        const refused = await runAs(null)(AGENT_TOOL_IDS.lookup, {project: "project://", names: ["星瑕"]});
        expect(refused).toMatchObject({status: "error", code: "unknown-project"});
        expect(refused.text).not.toContain("要用本书时不写");
        await close();
    }, 120_000);

    it("project 写成空串或非字符串（不经内核校验时的兜底）：unknown-project，不回落所属的书，没有写入", async () => {
        const {run, author, close} = await bound();
        for (const given of ["", 3, null]) {
            const result = await run(AGENT_TOOL_IDS.write, {project: given, title: "不该写", edits: [{op: "create", name: "不该有", kind: "人物"}]});
            expect(result, String(given)).toMatchObject({status: "error", code: "unknown-project"});
        }
        expect(await agentRevisions(author)).toEqual([]);
        await close();
    }, 90_000);

    it("版本串不绑作品（已知限制）：两本书世界版本号与读取输入摘要都相同时，拿一本书的版本串写另一本通过", async () => {
        const {run, other, authorOf, close} = await bound();
        // 两本书的建库步骤要一样：other 的项目第一次用到才起，先等它把两章读进来，免得它的“章序调整”修订排在 Agent 的写入之后。
        const otherWindow = await authorOf(other.name);
        await until(async () => {
            const chapters = await otherWindow.canon.call("chapters", {});
            return chapters.ok && chapters.value.items.length === 2;
        });
        const edits = [{op: "create", name: "同名", kind: "人物"}];
        await run(AGENT_TOOL_IDS.write, {title: "建", edits});
        await run(AGENT_TOOL_IDS.write, {project: other.name, title: "建", edits});
        const mine = versionIn(await run(AGENT_TOOL_IDS.read, {entry: "同名"}));
        const theirs = versionIn(await run(AGENT_TOOL_IDS.read, {project: other.name, entry: "同名"}));
        // 前提：两个版本串相等。不成立时这里先红，免得下面的断言空过。
        expect(mine).not.toBe("");
        expect(theirs).toBe(mine);
        const written = await run(AGENT_TOOL_IDS.write, {project: other.name, title: "拿本书的版本串写别的书", version: mine, edits: [{op: "set", entry: "同名", field: "简介", value: "串用"}]});
        expect(written.status).not.toBe("error");
        expect(written.text).toStartWith("作品：other｜已写入：");
        await close();
    }, 90_000);
});
