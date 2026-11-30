/**
 * 模块版式的稿在窗口里的登记（web/layout-drafts.ts，会话引擎是 web/draft-sessions.ts；w00055 t08 的编辑版式）：暂存、提交、冲突、
 * 被拒与结局不明。服务端实例、路由与项目子进程是真实的（世界服务在项目子进程里、Storage 落在真实的 SQLite），窗口是本进程里的
 * 浏览器内核实例，装 `nbook.canon` 与 `nbook.storage` 的浏览器入口。
 *
 * “回复丢了”同主文字稿的测试：包在真实写入外面的一层，照常把请求交给真实的世界客户端（或者不交），再把结果换成 `unknown-outcome`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import type {EntryOp} from "@notnotype/nb-canon";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {killSpawnedProjects, leaseOf, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import type {StorageService} from "nbook/shared/storage";

import {LOOK_COMPONENT, PERSON_COMPONENT} from "./shared/components";
import type {CanonClient} from "./shared/contracts";
import {serverPlugins, windowOf} from "./testing/harness";
import {beginLayout, createLayoutDrafts, LAYOUT_DRAFTS_RECORD} from "./web/layout-drafts";
import type {LayoutBlocker, LayoutDrafts} from "./web/layout-drafts";
import {createCanonWorld} from "./web/world";
import type {CanonWorld} from "./web/world";

let tmp = "";

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "layout-drafts");
});

afterEach(() => {
    killSpawnedProjects();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const by = {kind: "author"} as const;
let sequence = 0;
const id = () => `req-${String(++sequence)}`;

interface Faults {
    lose: "before" | "after" | null;
}

interface Desk {
    readonly canon: CanonClient;
    readonly storage: StorageService;
    readonly drafts: LayoutDrafts;
    readonly faults: Faults;
    readonly scheduled: Array<() => void>;
    close(): Promise<void>;
}

async function desk(h: ProjectHarness, windowId: string, client = "profile-1"): Promise<Desk> {
    let storage: StorageService | null = null;
    const window = await windowOf(h, windowId, client, [
        storageBrowserPlugin,
        {id: "test.desk", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: storageKey}], activate: (context) => {
            storage = context.services.require(storageKey);
            return {};
        }}]},
    ]);
    const real = createCanonWorld(window.canon);
    const faults: Faults = {lose: null};
    const world: CanonWorld = {
        ...real,
        write: (async (method: never, input: never) => {
            const lose = faults.lose;
            faults.lose = null;
            if (lose === "before") return {ok: false, failure: {code: "unknown-outcome"}};
            const result = await real.write(method, input);
            return lose === "after" ? {ok: false, failure: {code: "unknown-outcome"}} : result;
        }) as CanonWorld["write"],
    };
    const scheduled: Array<() => void> = [];
    const drafts = createLayoutDrafts({
        storage: storage!,
        world: () => world,
        call: window.canon.call,
        schedule: (run) => {
            scheduled.push(run);
            return () => void scheduled.splice(scheduled.indexOf(run), 1);
        },
    });
    return {canon: window.canon, storage: storage!, drafts, faults, scheduled, close: async () => {
        real.dispose();
        await window.close();
    }};
}

async function harness(): Promise<{readonly h: ProjectHarness; release(): void}> {
    const h = await projectHarness(tmp, {plugins: serverPlugins()});
    const keep = leaseOf(await h.manager.acquire("book", "test"));
    await h.ready(1);
    return {h, release: () => keep.release()};
}

/** 一个带人物与形象两个模块的人物（模块存下内置的默认版式）。 */
async function createPerson(canon: CanonClient): Promise<string> {
    const created = await canon.call("editEntries", {input: {requestId: id(), by, what: "edit", title: "建人物", ops: [{op: "create", id: "tmp:p", entry: {name: `人物 ${String(sequence)}`, kind: "人物", components: [{type: PERSON_COMPONENT}, {type: LOOK_COMPONENT}]}}]}});
    if (!created.ok) throw new Error(JSON.stringify(created.failure));
    return created.value.ids["tmp:p"]!;
}

async function edit(canon: CanonClient, ops: EntryOp[], title = "别处的改动"): Promise<void> {
    const status = await canon.call("status", {});
    if (!status.ok) throw new Error("status");
    const result = await canon.call("editEntries", {input: {requestId: id(), by, what: "edit", title, baseVersion: status.value.version, ops}});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
}

async function layoutOf(canon: CanonClient, entry: string, namespace = "character"): Promise<string> {
    const read = await canon.call("layoutSource", {entry, namespace});
    if (!read.ok || read.value === null || "unavailable" in read.value) throw new Error(JSON.stringify(read));
    return read.value.source;
}

async function stored(storage: StorageService, entry: string) {
    const opened = await storage.open(LAYOUT_DRAFTS_RECORD, entry);
    if (!opened.ok) throw new Error(opened.code);
    return opened.handle.read();
}

describe("编辑版式：暂存与提交", () => {
    it("改了就暂存，同一份浏览器配置再开一个窗口读得到；提交成一条修订、请求不带位置、暂存删掉；删空了存成空串", async () => {
        const {h, release} = await harness();
        const first = await desk(h, "browser-1");
        const entry = await createPerson(first.canon);
        const original = await layoutOf(first.canon, entry);
        const session = first.drafts.session(entry);
        expect(await beginLayout(session, {namespace: "character"})).toBeNull();
        expect([session.state.draft?.base, session.state.draft?.type, first.drafts.uncommitted(entry), (await stored(first.storage, entry)).status]).toEqual([original, PERSON_COMPONENT, false, "missing"]);

        session.edit((draft) => ({...draft, text: "<PersonFacts />\n\n### 性格\n\n<V of=\"character.性格\" />"}));
        await session.flush();
        expect([session.state.saved, first.drafts.uncommitted(entry)]).toEqual(["saved", true]);
        const second = await desk(h, "browser-2");
        const other = second.drafts.session(entry);
        await other.load();
        expect(other.state.draft).toMatchObject({namespace: "character", text: "<PersonFacts />\n\n### 性格\n\n<V of=\"character.性格\" />"});
        await second.close();

        expect((await session.submit("改人物的版式")).status).toBe("published");
        expect(await layoutOf(first.canon, entry)).toBe("<PersonFacts />\n\n### 性格\n\n<V of=\"character.性格\" />");
        expect([session.state.draft, first.drafts.uncommitted(entry), (await stored(first.storage, entry)).status]).toEqual([null, false, "missing"]);
        const page = await first.canon.call("revisions", {filter: {entry}});
        expect(page.ok && page.value.items[0]!.title).toBe("改人物的版式");

        // 删空：存成空串（不是恢复默认）。
        expect(await beginLayout(session, {namespace: "character"})).toBeNull();
        session.edit((draft) => ({...draft, text: ""}));
        expect((await session.submit("清空")).status).toBe("published");
        const read = await first.canon.call("layoutSource", {entry, namespace: "character"});
        expect(read.ok && read.value !== null && !("unavailable" in read.value) && [read.value.source, read.value.isDefault]).toEqual(["", false]);
        await first.close();
        release();
    }, 60_000);

    it("别处也改了版式：提交时出一条整篇冲突；选“我的”以我的为准，选“现在的”放弃我的；别处改的是字段、自己还没改时都不问", async () => {
        const {h, release} = await harness();
        const mine = await desk(h, "browser-1");
        const entry = await createPerson(mine.canon);
        const session = mine.drafts.session(entry);
        await beginLayout(session, {namespace: "character"});
        session.edit((draft) => ({...draft, text: "我的版式"}));
        await edit(mine.canon, [{op: "set", at: {entry, path: "character.性格"}, value: "倔"} as EntryOp]);
        expect((await session.submit("改版式")).status).toBe("published");
        expect(await layoutOf(mine.canon, entry)).toBe("我的版式");

        await beginLayout(session, {namespace: "character"});
        session.edit((draft) => ({...draft, text: "我的第二版"}));
        await edit(mine.canon, [{op: "layout", entry, type: PERSON_COMPONENT, source: "别处的版式"} as EntryOp]);
        expect((await session.submit("再改")).status).toBe("conflicts");
        expect(session.state.conflicts).toEqual([{kind: "whole", mine: "我的第二版", theirs: "别处的版式"}]);
        session.choose(session.state.conflicts[0]!, "mine");
        expect((await session.submit("再改")).status).toBe("published");
        expect(await layoutOf(mine.canon, entry)).toBe("我的第二版");

        // 开始编辑还没改：别处改了版式，不问、跟着读到的走，没有要发的。
        await beginLayout(session, {namespace: "character"});
        await edit(mine.canon, [{op: "layout", entry, type: PERSON_COMPONENT, source: "别处先改"} as EntryOp]);
        expect([(await session.submit("没改")).status, session.state.conflicts]).toEqual(["nothing", []]);

        await beginLayout(session, {namespace: "character"});
        session.edit((draft) => ({...draft, text: "第三版"}));
        await edit(mine.canon, [{op: "layout", entry, type: PERSON_COMPONENT, source: "别处又改"} as EntryOp]);
        expect((await session.submit("三改")).status).toBe("conflicts");
        session.choose(session.state.conflicts[0]!, "theirs");
        // 放弃了自己的改动：稿与读到的相同，没有要发的。
        expect((await session.submit("三改")).status).toBe("nothing");
        expect(await layoutOf(mine.canon, entry)).toBe("别处又改");
        await mine.close();
        release();
    }, 60_000);

    it("写坏的版式被拒：几条问题都写在这一份稿下面、带行号；稿留着能接着改", async () => {
        const {h, release} = await harness();
        const mine = await desk(h, "browser-1");
        const entry = await createPerson(mine.canon);
        const session = mine.drafts.session(entry);
        await beginLayout(session, {namespace: "character"});
        session.edit((draft) => ({...draft, text: "第一段\n\n<div>坏</div>\n\n<Plot of=\"character.性格\" />"}));
        expect((await session.submit("坏的")).status).toBe("problems");
        const problems = session.state.problems.layout ?? [];
        expect(problems.map((problem) => problem.code)).toEqual(["unsupported-markdown", "unknown-tag"]);
        expect(problems[0]!.message).toContain("(3:1)");
        expect([session.state.phase, session.state.draft?.text]).toEqual(["idle", "第一段\n\n<div>坏</div>\n\n<Plot of=\"character.性格\" />"]);
        await mine.close();
        release();
    }, 60_000);
});

describe("编辑版式：每个条目一份稿", () => {
    it("另一个模块的稿有改动时开不了，没有改动的丢掉重开；别的窗口留下的另一个模块的稿同样（读进来再判）", async () => {
        const {h, release} = await harness();
        const first = await desk(h, "browser-1");
        const entry = await createPerson(first.canon);
        const session = first.drafts.session(entry);
        expect(await beginLayout(session, {namespace: "character"})).toBeNull();
        // 人物的稿还没改：换去形象就丢掉它、开形象的。
        expect(await beginLayout(session, {namespace: "look"})).toBeNull();
        expect(session.state.draft?.namespace).toBe("look");
        session.edit((draft) => ({...draft, text: "形象改了"}));
        await session.flush();
        // 形象的稿有改动：开不了人物的，稿还是形象的。
        expect(await beginLayout(session, {namespace: "character"})).toBe("other-module");
        expect(session.state.draft).toMatchObject({namespace: "look", text: "形象改了"});

        // 同一份浏览器配置的另一个窗口：存储里是形象那份有改动的稿，开人物的同样被挡。
        const second = await desk(h, "browser-2");
        const other = second.drafts.session(entry);
        expect(await beginLayout(other, {namespace: "character"})).toBe("other-module");
        expect(other.state.draft?.namespace).toBe("look");
        // 那边放弃以后再开就是人物的。
        expect(await other.discard()).toBe(true);
        expect(await beginLayout(other, {namespace: "character"})).toBeNull();
        expect(other.state.draft?.namespace).toBe("character");
        await second.close();
        await first.close();
        release();
    }, 60_000);
});

describe("编辑版式：提交的结局", () => {
    it("回执丢了：稿留着冻结的请求，确认时原样重发，只发布一次；请求根本没到的也一样", async () => {
        const {h, release} = await harness();
        const mine = await desk(h, "browser-1");
        const entry = await createPerson(mine.canon);
        const session = mine.drafts.session(entry);
        for (const lose of ["after", "before"] as const) {
            await beginLayout(session, {namespace: "character"});
            session.edit((draft) => ({...draft, text: `版式 ${lose}`}));
            mine.faults.lose = lose;
            expect((await session.submit(`改 ${lose}`)).status).toBe("unknown");
            expect([session.state.phase, mine.drafts.uncommitted(entry), (await stored(mine.storage, entry)).status]).toEqual(["confirming", true, "ok"]);
            expect((await session.confirm()).status).toBe("published");
            expect(await layoutOf(mine.canon, entry)).toBe(`版式 ${lose}`);
        }
        const page = await mine.canon.call("revisions", {filter: {entry}});
        expect(page.ok && page.value.items.map((item) => item.title).filter((title) => title.startsWith("改 "))).toEqual(["改 before", "改 after"]);
        await mine.close();
        release();
    }, 60_000);

    it("结局不明期间模块在别处被去掉、条目被删：重发得到确定的拒收（读取戳过期），不卡在“正在确认”；再提交被挡、写明原因", async () => {
        const {h, release} = await harness();
        const mine = await desk(h, "browser-1");
        const cases: Array<[string, (entry: string) => EntryOp, LayoutBlocker]> = [
            ["去掉模块", (entry) => ({op: "component", entry, type: PERSON_COMPONENT, action: "remove"}) as EntryOp, "component-missing"],
            ["删条目", (entry) => ({op: "delete", entry}) as EntryOp, "deleted"],
        ];
        for (const [name, op, blocker] of cases) {
            const entry = await createPerson(mine.canon);
            const session = mine.drafts.session(entry);
            await beginLayout(session, {namespace: "character"});
            session.edit((draft) => ({...draft, text: name}));
            mine.faults.lose = "before";
            expect((await session.submit(name)).status).toBe("unknown");
            await edit(mine.canon, [op(entry)]);
            const result = await session.confirm();
            expect([name, result.status, session.state.phase, session.state.draft?.pending]).toEqual([name, "not-published", "idle", undefined]);
            expect(await session.submit(name)).toEqual({status: "blocked", reason: blocker});
            expect(session.state.blocker).toBe(blocker);
        }
        await mine.close();
        release();
    }, 60_000);
});
