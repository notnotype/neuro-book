/**
 * 会话树与换 Profile（t20 第 6 片）。测试名里的编号是 docs/specs/harness/runtime.md 的输出条目，
 * “extensions 输出”“profile 输出”“session 输出”指同目录下的另几份 Spec。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {chmod, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {AnyProfile, LogEvent, LogStore} from "../api/index.js";
import {defineExtension, ext, slice} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {createTestSession, defaultTestProfile, type TestSession} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-tree");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let commands = 0;
const id = () => `t-${(commands += 1)}`;
const types = (events: readonly LogEvent[]) => events.map((event) => event.type);
const texts = (events: readonly LogEvent[], type: string) => events.filter((event) => event.type === type).map((event) => (event.data as {text: string}).text);
const replies = (events: readonly LogEvent[]) => events.filter((event) => event.type === "assistant").map((event) => (event.data as {content: {text?: string}[]}).content.map((block) => block.text ?? "").join(""));

/** 数输入：path 片跟着对话走，session 片不随回退。 */
const counter = defineExtension({id: "lab.count", state: {onPath: slice.path(0), inSession: slice.session(0)}, reduce: {
    input: (_event, state) => ({onPath: state.onPath + 1}),
    inputQueued: (_event, state) => ({inSession: state.inSession + 1}),
}});

/** 包一层存储：第一次遇到满足条件的写入批时失败（之后照常），测写失败时内存不领先日志。 */
function failOnce(match: (events: readonly LogEvent[]) => boolean) {
    let failed = false;
    return (store: LogStore): LogStore => ({
        ...store,
        append: async (handle, events) => {
            if (!failed && match(events)) {
                failed = true;
                return {ok: false, code: "storage-failed", detail: {message: "injected failure"}};
            }
            return store.append(handle, events);
        },
    });
}
const accepting = (name: string) => (events: readonly LogEvent[]) => events.some((event) => event.type === "commandAccepted" && (event.data as {name: string}).name === name);

/** 两轮对话：第二轮先调一次工具。 */
async function twoTurns(session: TestSession) {
    session.model.script("答一", {tools: [{tool: "lab.read"}]}, "答二");
    await session.say("第一问");
    await session.say("第二问");
}

const readTool = {id: "lab.read", execute: () => "读到了"};

describe("回退", () => {
    test("输出 35：回退目标按路径顺序列出 before-turn、after-step、after-turn", async () => {
        await using session = await createTestSession({tools: [readTool]});
        await twoTurns(session);
        const targets = await session.raw.rewindTargets();
        expect(targets.map((target) => [target.kind, target.inputText])).toEqual([
            ["before-turn", "第一问"], ["after-step", "第一问"], ["after-turn", "第一问"],
            ["before-turn", "第二问"], ["after-step", "第二问"], ["after-step", "第二问"], ["after-turn", "第二问"],
        ]);
        const events = await session.events();
        const byId = new Map(events.map((event) => [event.id, event]));
        expect(byId.get(targets[2]!.id)!.type).toBe("runEnded");
        expect(targets[3]!.id).toBe(targets[2]!.id);
        expect(byId.get(targets[5]!.id)!.type).toBe("toolResult");
    });

    test("输出 35、extensions 输出 10：回退到某一轮之前再发，开出新分支；path 片回到目标处，session 片与缓冲区不变", async () => {
        await using session = await createTestSession({tools: [readTool], extensions: [counter]});
        await twoTurns(session);
        expect(await session.state(counter)).toEqual({onPath: 2, inSession: 2});
        const before = (await session.raw.rewindTargets()).find((target) => target.kind === "before-turn" && target.inputText === "第二问")!;
        // 会话身份在空闲时排的话留着（runtime.md 输出 3）：回退不动它，之后用户发话时放行、先跑（输出 105）。
        await session.raw.as({kind: "session", id: "parent"}).enqueue({commandId: id(), input: {text: "排着的"}, mode: "followup"});
        const rewound = await session.raw.rewind({commandId: id(), to: before.id});
        expect(rewound).toMatchObject({ok: true, value: {leaf: before.id}});
        expect(await session.state(counter)).toEqual({onPath: 1, inSession: 3});
        expect(texts(await session.events(), "input")).toEqual(["第一问"]);
        expect((await session.raw.snapshot()).buffer.map((item) => item.input.text)).toEqual(["排着的"]);
        session.model.script("答排着的", "另一个答二");
        const sent = await session.say("改过的第二问");
        expect(texts(await session.events(), "input")).toEqual(["第一问", "排着的", "改过的第二问"]);
        expect(sent.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: event:input", "assistant: event:assistant", "user: event:input"]);
        const runStarts = (await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "runStarted");
        expect(await session.raw.siblings({node: runStarts[1]!.id})).toHaveLength(2);
    });

    test("输出 36：回退到回复之前、start 接着跑，新回复与旧回复是兄弟（重试）；暂停时重开不当崩溃", async () => {
        await using session = await createTestSession({tools: [readTool], store: {root}});
        await twoTurns(session);
        const lastStep = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
        await session.raw.rewind({commandId: id(), to: lastStep.id});
        expect((await session.raw.snapshot()).status).toEqual({state: "idle"});
        await session.reopen();
        expect(types(await session.events()).at(-1)).toBe("toolResult");
        session.model.script("重试的答二");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        const result = await session.raw.waitRun(started.value.runId);
        expect(result.text).toBe("重试的答二");
        const events = await session.events();
        expect(replies(events)).toEqual(["答一", "", "重试的答二"]);
        const all = (await session.raw.log({afterSeq: 0})).events;
        const oldReply = all.filter((event) => event.type === "assistant").find((event) => replies([event])[0] === "答二")!;
        // 分叉点在模型请求上：新的 modelStarted 与旧回复的 modelStarted 是兄弟，两条回复各挂在自己那次请求下面。
        const siblings = await session.raw.siblings({node: oldReply.parent!});
        expect(siblings.map((item) => item.node)).toContain(events.filter((event) => event.type === "modelStarted").at(-1)!.id);
        expect(siblings).toHaveLength(2);
    });

    test("输出 36：rewind{resend} 回退后入队并开始；目标在运行中途时让暂停的运行接着跑", async () => {
        await using session = await createTestSession({tools: [readTool]});
        await twoTurns(session);
        const targets = await session.raw.rewindTargets();
        session.model.script("新答二");
        const resent = await session.raw.rewind({commandId: id(), to: targets.find((target) => target.kind === "before-turn" && target.inputText === "第二问")!.id, resend: {text: "重写的第二问"}});
        if (!resent.ok || resent.value.runId === undefined) throw new Error("resend did not start");
        expect((await session.raw.waitRun(resent.value.runId)).text).toBe("新答二");
        expect(texts(await session.events(), "input")).toEqual(["第一问", "重写的第二问"]);
    });

    test("输出 36：回退到同一次运行里第二轮之前（运行中途），send 入队并接着跑这次运行，先取这条开一轮", async () => {
        await using session = await createTestSession();
        session.model.script("答一", "答二", "新答二");
        // 两轮在同一次运行里：第二问在运行中入队（空闲时用户入队等于发送）。
        const first = await session.raw.send({commandId: id(), input: {text: "第一问"}});
        if (!first.ok || first.value.runId === null) throw new Error("send did not start a run");
        await session.raw.enqueue({commandId: id(), input: {text: "第二问"}, mode: "followup"});
        await session.raw.waitRun(first.value.runId);
        expect(texts(await session.events(), "input")).toEqual(["第一问", "第二问"]);
        const before = (await session.raw.rewindTargets()).find((target) => target.kind === "before-turn" && target.inputText === "第二问")!;
        await session.raw.rewind({commandId: id(), to: before.id});
        const sent = await session.raw.send({commandId: id(), input: {text: "新的第二问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not resume");
        expect(await session.raw.waitRun(sent.value.runId)).toMatchObject({reason: "completed", text: "新答二"});
        expect(session.requests).toHaveLength(3);
        expect(session.requests[2]!.raw.messages.at(-1)!.content).toMatchObject([{kind: "text", text: "新的第二问"}]);
        const events = await session.events();
        expect(texts(events, "input")).toEqual(["第一问", "新的第二问"]);
        expect(types(events).filter((type) => type === "runStarted")).toHaveLength(1);
    });

    test("输出 80、81：结构查询不读全文；分叉一次查到，孩子各带分支的末端", async () => {
        await using session = await createTestSession({tools: [readTool], store: {root}});
        await twoTurns(session);
        expect(await session.raw.branchPoints()).toEqual([]);
        const lastStep = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
        await session.raw.rewind({commandId: id(), to: lastStep.id});
        session.model.script("重试的答二");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        await session.raw.waitRun(started.value.runId);

        const points = await session.raw.branchPoints();
        expect(points).toHaveLength(1);
        expect(points[0]!.parent).toBe(lastStep.id);
        expect(points[0]!.children).toHaveLength(2);
        const all = (await session.raw.log({afterSeq: 0})).events;
        const pathEvents = all.filter((event) => event.scope === "path");
        const ends = points[0]!.children.map((child) => child.latestLeaf);
        // 第一条分支的末端写得早，第二条是最后写的。
        expect(ends[1]).toBe(pathEvents.at(-1)!.id);
        expect(pathEvents.findIndex((event) => event.id === ends[0])).toBeLessThan(pathEvents.length - 1);

        const first = await session.raw.treeNodes({limit: 3});
        expect(first.nodes).toHaveLength(3);
        expect(first.more).toBe(true);
        const rest = await session.raw.treeNodes({afterSeq: first.through});
        expect(rest.more).toBe(false);
        const nodes = [...first.nodes, ...rest.nodes];
        expect(nodes.map((node) => node.id)).toEqual(pathEvents.map((event) => event.id));
        expect(nodes.find((node) => node.type === "input")?.label).toBe(texts(all, "input")[0]);
        expect(nodes.filter((node) => node.type === "assistant").map((node) => node.label)).toContain("重试的答二");
        expect(nodes.every((node) => !("data" in node))).toBe(true);
        // 不合法的 limit 不会卡住游标，也不会取消上限。
        for (const limit of [0, -1, 1.5, Number.NaN]) {
            const page = await session.raw.treeNodes({limit});
            expect(page.nodes.length).toBeGreaterThan(0);
            expect(page.through).toBeGreaterThan(0);
        }
    });

    test("输出 35：运行中得 running；不是节点得 unknown-node；不是目标得 invalid-target", async () => {
        await using session = await createTestSession({tools: [readTool]});
        await twoTurns(session);
        const events = await session.events();
        expect(await session.raw.rewind({commandId: id(), to: "nope"})).toEqual({ok: false, code: "unknown-node"});
        expect(await session.raw.rewind({commandId: id(), to: events.find((event) => event.type === "assistant")!.id})).toEqual({ok: false, code: "invalid-target"});
        expect(await session.raw.rewind({commandId: id(), to: null})).toEqual({ok: false, code: "invalid-target"});
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        await using busy = await createTestSession({tools: [{id: "lab.hold", execute: async () => {
            await held;
            return "放行";
        }}]});
        busy.model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await busy.raw.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        const anyNode = (await busy.events())[0]!.id;
        expect(await busy.raw.rewind({commandId: id(), to: anyNode})).toEqual({ok: false, code: "running", detail: {runId: sent.value.runId}});
        expect(await busy.raw.switchBranch({commandId: id(), node: anyNode})).toEqual({ok: false, code: "running", detail: {runId: sent.value.runId}});
        release();
        await busy.raw.waitRun(sent.value.runId);
    });

    test("输出 35、36、session 输出 27：回退后扩展对 leafChanged 起反应写了一条 path 事件，运行仍是暂停的；重开不按中断收口，start 接着跑同一次运行", async () => {
        // 扩展跟着叶子移动记一笔：这条 path 事件挂在回退目标下面、成为新叶子，但它不是“接着跑了这次运行”。
        const marker = defineExtension({id: "lab.mark", events: {moved: ext()}, on: {leafChanged: (_event, ctx) => ctx.emit("moved")}});
        await using session = await createTestSession({tools: [readTool], extensions: [marker], store: {root}});
        await twoTurns(session);
        const paused = (await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "runStarted").at(-1)!;
        const pausedRunId = (paused.data as {runId: string}).runId;
        const lastStep = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
        await session.raw.rewind({commandId: id(), to: lastStep.id});
        expect(types(await session.events()).at(-1)).toBe("lab.mark/moved");
        const head = (await session.raw.snapshot()).head;
        await session.reopen();
        const reopened = (await session.raw.log({afterSeq: head})).events;
        expect(reopened.filter((event) => event.type === "runEnded")).toEqual([]);
        session.model.script("重试的答二");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        expect(started.value.runId).toBe(pausedRunId);
        expect((await session.raw.waitRun(started.value.runId)).text).toBe("重试的答二");
    });
});

describe("分支与 fork", () => {
    test("输出 37：switchBranch 落到那条分支最近写入的末端", async () => {
        await using session = await createTestSession({tools: [readTool]});
        await twoTurns(session);
        const oldLeaf = (await session.raw.snapshot()).leaf!;
        const before = (await session.raw.rewindTargets()).find((target) => target.kind === "before-turn" && target.inputText === "第二问")!;
        await session.raw.rewind({commandId: id(), to: before.id});
        session.model.script("别的答案");
        await session.say("别的问题");
        const runStarts = (await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "runStarted");
        expect(await session.raw.switchBranch({commandId: id(), node: runStarts[1]!.id})).toMatchObject({ok: true, value: {leaf: oldLeaf}});
        expect(texts(await session.events(), "input")).toEqual(["第一问", "第二问"]);
        expect(await session.raw.switchBranch({commandId: id(), node: "nope"})).toEqual({ok: false, code: "unknown-node"});
    });

    test("输出 37、session 输出 20：fork 复制到叶子为止的路径成新会话，带上 Profile 与设置，原会话不变", async () => {
        await using session = await createTestSession({tools: [readTool], store: {root}});
        await twoTurns(session);
        await session.raw.changeSettings({commandId: id(), patch: {core: {effort: "high"}}});
        const afterFirst = (await session.raw.rewindTargets()).find((target) => target.kind === "after-turn" && target.inputText === "第一问")!;
        const forked = await session.raw.fork({commandId: id(), leaf: afterFirst.id});
        if (!forked.ok) throw new Error(forked.code);
        expect(texts(await session.events(), "input")).toEqual(["第一问", "第二问"]);
        await using copy = await createTestSession({store: {root}, open: forked.value.sessionId, tools: [readTool]});
        const snapshot = await copy.raw.snapshot();
        expect(snapshot.header.origin).toEqual({session: session.id, entry: afterFirst.id});
        expect(snapshot.settings.effort).toBe("high");
        expect(texts(await copy.events(), "input")).toEqual(["第一问"]);
        expect(types((await copy.raw.log({afterSeq: 0})).events).filter((type) => type === "profileChanged")).toHaveLength(1);
        const listed = await createJsonlStore({root}).list({});
        expect(listed.ok && listed.value.some((entry) => entry.id === forked.value.sessionId)).toBe(true);
    });
});

describe("fork 的幂等", () => {
    test("输出 74：fork 出的会话不带说明，也不带“用户改过”的记录", async () => {
        await using session = await createTestSession({store: {root}});
        session.model.script("好");
        await session.say("开始");
        await session.raw.setTitle({commandId: id(), title: "我的书"});
        await session.raw.setGeneratedMeta({commandId: id(), description: "说明"});
        const forked = await session.raw.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        await using copy = await createTestSession({store: {root}, open: forked.value.sessionId});
        const snapshot = await copy.raw.snapshot();
        expect([snapshot.title, snapshot.description]).toEqual([null, null]);
        expect(await copy.raw.setGeneratedMeta({commandId: id(), title: "新标题"})).toMatchObject({value: {titleApplied: true}});
    });

    test("输出 37、session 输出 17：原会话受理批写失败后重开，用同一个 commandId 重发得到同一个 fork，不多建", async () => {
        await using session = await createTestSession({store: {root}, wrapStore: failOnce(accepting("fork"))});
        session.model.script("答一");
        await session.say("第一问");
        expect(await session.raw.fork({commandId: "fork-once"})).toMatchObject({ok: false, code: "log-broken"});
        await session.reopen();
        const again = await session.raw.fork({commandId: "fork-once"});
        if (!again.ok) throw new Error(again.code);
        const listed = await createJsonlStore({root}).list({});
        if (!listed.ok) throw new Error(listed.code);
        expect(listed.value.filter((entry) => entry.id.startsWith("fork-")).map((entry) => entry.id)).toContain(again.value.sessionId);
        expect(await session.raw.fork({commandId: "fork-once"})).toMatchObject({ok: true, replayed: true, value: {sessionId: again.value.sessionId}});
    });
});

describe("fork 撞到已有的目标（session 输出 31）", () => {
    /**
     * 在单独的根里 fork 一次而原会话的受理批写失败：目标已经建好，原会话没记下这次受理，重发同一个 commandId
     * 会再走一遍建目标、撞到它。交回重开后的原会话与目标的 id、日志路径。
     */
    async function unacknowledgedFork(name: string, question = "第一问") {
        const forkRoot = join(root, name);
        const session = await createTestSession({store: {root: forkRoot}, wrapStore: failOnce(accepting("fork"))});
        session.model.script("答一", "答二");
        await session.say(question);
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "log-broken"});
        await session.reopen();
        const listed = await createJsonlStore({root: forkRoot}).list({});
        if (!listed.ok) throw new Error(listed.code);
        const target = listed.value.find((entry) => entry.id.startsWith("fork-"))?.id;
        if (target === undefined) throw new Error("the fork target was not created");
        return {session, forkRoot, target, log: join(forkRoot, target, "session.jsonl")};
    }

    /** 退回只有会话头的样子：目标的日志只剩第一行。 */
    async function keepHeaderOnly(log: string): Promise<string> {
        const headerOnly = `${(await readFile(log, "utf8")).split("\n")[0]!}\n`;
        await writeFile(log, headerOnly);
        return headerOnly;
    }

    /** 另一个进程持有目标：`lock` 只占锁（别处正在建或补它），否则打开它。打出 held 之后才交回。 */
    async function holdElsewhere(forkRoot: string, target: string, mode?: "lock") {
        const child = Bun.spawn(["bun", join(import.meta.dir, "../../../tests/kernel/fixtures/hold-session.ts"), forkRoot, target, ...(mode === undefined ? [] : [mode])], {stdout: "pipe", stderr: "inherit"});
        const {value} = await child.stdout.getReader().read();
        expect(new TextDecoder().decode(value).trim()).toBe("held");
        return {
            async [Symbol.asyncDispose]() {
                child.kill(9);
                await child.exited;
            },
        };
    }

    test("同一个 commandId、起点不同得 command-id-conflict：目标完整或只有会话头都一样，目标的文件不变", async () => {
        const made = await unacknowledgedFork("fork-conflict");
        await using session = made.session;
        // 当前叶子往前走了一轮：同一个 commandId 这次的起点与目标记下的不同。
        await session.say("第二问");
        const complete = await readFile(made.log, "utf8");
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "command-id-conflict"});
        expect(await readFile(made.log, "utf8")).toBe(complete);
        const headerOnly = await keepHeaderOnly(made.log);
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "command-id-conflict"});
        expect(await readFile(made.log, "utf8")).toBe(headerOnly);
    });

    test("目标只有会话头、起点对上：锁被别的进程占着得 session-busy、文件不变；放掉后重发补成完整的会话", async () => {
        const made = await unacknowledgedFork("fork-complete-header-only");
        await using session = made.session;
        const headerOnly = await keepHeaderOnly(made.log);
        {
            await using _held = await holdElsewhere(made.forkRoot, made.target, "lock");
            expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "session-busy"});
            expect(await readFile(made.log, "utf8")).toBe(headerOnly);
        }
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: true, value: {sessionId: made.target}});
        await using copy = await createTestSession({store: {root: made.forkRoot}, open: made.target});
        expect(texts(await copy.events(), "input")).toEqual(["第一问"]);
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: true, replayed: true, value: {sessionId: made.target}});
    });

    test("新建目标时锁被别的进程占着得 session-busy；放掉后重发建成", async () => {
        const made = await unacknowledgedFork("fork-busy-new");
        await using session = made.session;
        // 目录还在、日志不在：等于别处刚建了目录、正拿着锁写。
        await rm(made.log);
        {
            await using _held = await holdElsewhere(made.forkRoot, made.target, "lock");
            expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "session-busy"});
        }
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: true, value: {sessionId: made.target}});
        await using copy = await createTestSession({store: {root: made.forkRoot}, open: made.target});
        expect(texts(await copy.events(), "input")).toEqual(["第一问"]);
    });

    test("目标的第一批读不懂、或第一批引用的大块内容缺失：同一起点重发得与打开相同的 log-corrupt，不记成交回；再发仍是它，目标文件不变", async () => {
        // 超过 16 KB 的输入另存为大块内容，复制批引用它。
        for (const [label, damage, question] of [
            ["第一批读不懂", async (made: {log: string}) => {
                await writeFile(made.log, `${(await readFile(made.log, "utf8")).split("\n")[0]!}\n{not json\n`);
            }, "第一问"],
            ["大块内容缺失", async (made: {forkRoot: string; target: string}) => {
                const blobs = join(made.forkRoot, made.target, "blobs");
                const names = await readdir(blobs);
                expect(names.length).toBeGreaterThan(0);
                for (const name of names) await rm(join(blobs, name));
            }, "长".repeat(6_000)],
        ] as const) {
            const made = await unacknowledgedFork(`fork-damaged-${label}`, question);
            await using session = made.session;
            await damage(made);
            const before = await readFile(made.log);
            const opened = await createJsonlStore({root: made.forkRoot}).open(made.target);
            expect([label, opened.ok ? "opened" : opened.code]).toEqual([label, "log-corrupt"]);
            expect([label, await session.raw.fork({commandId: "again"})]).toMatchObject([label, {ok: false, code: "log-corrupt"}]);
            expect([label, await session.raw.fork({commandId: "again"})]).toMatchObject([label, {ok: false, code: "log-corrupt"}]);
            expect([label, (await readFile(made.log)).equals(before)]).toEqual([label, true]);
        }
    });

    // 大块内容的文件不可读（EACCES）：root 不受权限限制，Windows 的 chmod 不收读权限。
    test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("目标第一批的大块内容读不了：同一起点重发失败、不记成交回，目标文件不变；能读之后重发交回它", async () => {
        const made = await unacknowledgedFork("fork-unreadable-blob", "长".repeat(6_000));
        await using session = made.session;
        const blobs = join(made.forkRoot, made.target, "blobs");
        const names = await readdir(blobs);
        expect(names.length).toBeGreaterThan(0);
        const before = await readFile(made.log);
        for (const name of names) await chmod(join(blobs, name), 0o000);
        try {
            // 新建撞到它得 session-exists（不读大块内容），inspect 读大块内容出错得 storage-failed，与打开同码；fork 的码表里没有
            // storage-failed，按 log-broken 交回（实现现状，session.md 输出 31 没写读文件出错的情形）。
            expect(await createJsonlStore({root: made.forkRoot}).inspect(made.target)).toMatchObject({ok: false, code: "storage-failed"});
            expect(await createJsonlStore({root: made.forkRoot}).open(made.target)).toMatchObject({ok: false, code: "storage-failed"});
            expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: false, code: "log-broken"});
        } finally {
            for (const name of names) await chmod(join(blobs, name), 0o644);
        }
        expect((await readFile(made.log)).equals(before)).toBe(true);
        // 失败没有记成受理：能读之后同一个 commandId 重发按目标的会话头交回它，不是重放失败。
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: true, replayed: false, value: {sessionId: made.target}});
    });

    test("目标完整、正被别的进程开着：只读会话头，同一起点照样交回它", async () => {
        const made = await unacknowledgedFork("fork-open-elsewhere");
        await using session = made.session;
        await using _held = await holdElsewhere(made.forkRoot, made.target);
        expect(await session.raw.fork({commandId: "again"})).toMatchObject({ok: true, value: {sessionId: made.target}});
    });
});

describe("换 Profile", () => {
    const tally = defineExtension({id: "lab.tally.count", state: {inputs: slice.path(0)}, reduce: {input: (_event, state) => ({inputs: state.inputs + 1})}});
    const other = defineProfile({
        id: "lab.tally", version: "1", name: "另一个", description: "换过去的 Profile",
        extensions: [tally],
        render: {assistant: () => "（旧回答）"},
    }) as AnyProfile;

    test("输出 38、profile 输出 11：换 Profile 后按新装配重新归约、已提交的轮按新 Profile 渲染；重开沿用新 Profile", async () => {
        await using session = await createTestSession({store: {root}, profiles: [other]});
        session.model.script("答一", "答二", "答三");
        await session.say("第一问");
        await session.say("第二问");
        const changed = await session.raw.changeProfile({commandId: id(), profile: "lab.tally"});
        expect(session.model.queries.at(-1)!.profile).toBe("test.profile");
        expect(changed).toMatchObject({ok: true, value: {changed: true}});
        expect(await session.state(tally)).toEqual({inputs: 2});
        const third = await session.say("第三问");
        // 模型端口按会话当前的 Profile 解析（宿主据此取 Profile 设置里的模型或角色，docs/specs/harness/models.md）。
        expect(session.model.queries.at(-1)!.profile).toBe("lab.tally");
        expect(third.requests[0]!.raw.messages.filter((message) => message.role === "assistant").map((message) => (message.content[0] as {text: string}).text)).toEqual(["（旧回答）", "（旧回答）"]);
        const changes = (await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "profileChanged").map((event) => (event.data as {reason: string; profile: string}));
        expect(changes.map((change) => [change.reason, change.profile])).toEqual([["created", "test.profile"], ["user", "lab.tally"]]);
        await session.reopen();
        expect((await session.raw.snapshot()).profile.id).toBe("lab.tally");
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.tally"})).toMatchObject({ok: true, value: {changed: false}});
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.nope"})).toEqual({ok: false, code: "unknown-profile"});
        expect(await session.raw.changeProfile({commandId: id(), profile: defaultTestProfile.id})).toMatchObject({ok: true, value: {changed: true}});
    });

    test("输出 38：受理批写失败时内存里的装配不变", async () => {
        await using session = await createTestSession({profiles: [other], wrapStore: failOnce(accepting("changeProfile"))});
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.tally"})).toMatchObject({ok: false, code: "log-broken"});
        expect((await session.raw.snapshot()).profile.id).toBe(defaultTestProfile.id);
    });

    test("输出 38：换过 Profile 后宿主拿到的上下文、fork 的会话头都是新 Profile", async () => {
        await using session = await createTestSession({store: {root}, profiles: [other], tools: [readTool]});
        await session.raw.changeProfile({commandId: id(), profile: "lab.tally"});
        session.model.script({tools: [{tool: "lab.read"}]}, "完成");
        await session.say("问");
        expect(session.hostContexts.at(-1)?.profile).toBe("lab.tally");
        expect(session.hostContexts.some((context) => context.profile === "lab.tally")).toBe(true);
        const forked = await session.raw.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        await using copy = await createTestSession({store: {root}, open: forked.value.sessionId, profiles: [other]});
        const snapshot = await copy.raw.snapshot();
        expect([snapshot.header.profile, snapshot.profile.id]).toEqual(["lab.tally", "lab.tally"]);
    });

    test("输出 38：新装配重新判定 mount 失败；装上新扩展写的外部事实在 changeProfile 返回前落盘", async () => {
        const broken = defineExtension({id: "lab.same", mount: () => {
            throw new Error("旧的坏了");
        }});
        // ping 的反应让出几次事件循环才写：changeProfile 不等装上写的事实落盘就返回的话，返回时还看不到 pong。
        const yieldTurns = async () => {
            for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        };
        const fixed = defineExtension({
            id: "lab.same",
            events: {ping: ext(), pong: ext()},
            state: {seen: slice.path(0)},
            reduce: {ping: (_event, state) => ({seen: state.seen + 1})},
            mount: (ctx) => ctx.emit("ping"),
            on: {
                ping: async (_event, ctx) => {
                    await yieldTurns();
                    ctx.emit("pong");
                },
                input: (_event, ctx) => ctx.set("seen", 100),
            },
        });
        const before = defineProfile({id: "lab.before", version: "1", name: "前", description: "前", extensions: [broken]}) as AnyProfile;
        const after = defineProfile({id: "lab.after", version: "1", name: "后", description: "后", extensions: [fixed]}) as AnyProfile;
        await using session = await createTestSession({profile: before, profiles: [after]});
        await session.raw.changeProfile({commandId: id(), profile: "lab.after"});
        const types = (await session.raw.log({afterSeq: 0})).events.map((event) => event.type);
        expect(types).toContain("lab.same/ping");
        expect(types).toContain("lab.same/pong");
        session.model.script("好");
        await session.say("问");
        expect(await session.state(fixed)).toEqual({seen: 100});
    });

    test("输出 38、session 输出 12：装上前一个扩展时日志坏了，后面的扩展不再装上", async () => {
        let brokenSeen!: () => void;
        const broken = new Promise<void>((resolve) => {
            brokenSeen = resolve;
        });
        // 前一个扩展装上时写一条外部事实，这一批写失败、句柄坏掉；它等看到会话坏了才返回。
        const first = defineExtension({id: "lab.first", events: {ping: ext()}, mount: async (ctx) => {
            ctx.emit("ping");
            await broken;
        }});
        let secondMounts = 0;
        const second = defineExtension({id: "lab.second", mount: () => {
            secondMounts += 1;
        }});
        const after = defineProfile({id: "lab.two", version: "1", name: "两个", description: "两个扩展", extensions: [first, second]}) as AnyProfile;
        await using session = await createTestSession({profiles: [after], wrapStore: failOnce((events) => events.some((event) => event.type === "lab.first/ping"))});
        session.raw.subscribe((frame) => {
            if (frame.type === "status" && frame.status.state === "broken") brokenSeen();
        });
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.two"})).toEqual({ok: false, code: "log-broken"});
        expect((await session.raw.snapshot()).status.state).toBe("broken");
        expect(secondMounts).toBe(0);
    });

    test("输出 38、session 输出 12：前一个扩展 emit 之后立即返回、存储过一会儿才报写失败：后面的扩展同样不再装上", async () => {
        // 扩展最常见的写法：mount 里 emit 一下就返回，不等写的结果。存储让出几次事件循环才报失败（真实文件存储的 I/O 延迟），
        // mount 返回时写入还在途、句柄还没坏。
        const first = defineExtension({id: "lab.first", events: {ping: ext()}, mount: (ctx) => {
            ctx.emit("ping");
        }});
        let secondMounts = 0;
        const second = defineExtension({id: "lab.second", mount: () => {
            secondMounts += 1;
        }});
        const after = defineProfile({id: "lab.two", version: "1", name: "两个", description: "两个扩展", extensions: [first, second]}) as AnyProfile;
        let failed = false;
        const slowFailure = (store: LogStore): LogStore => ({
            ...store,
            append: async (handle, events) => {
                if (!failed && events.some((event) => event.type === "lab.first/ping")) {
                    failed = true;
                    for (let turn = 0; turn < 3; turn += 1) await new Promise<void>((resolve) => setImmediate(resolve));
                    return {ok: false, code: "storage-failed", detail: {message: "injected failure"}};
                }
                return store.append(handle, events);
            },
        });
        await using session = await createTestSession({profiles: [after], wrapStore: slowFailure});
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.two"})).toEqual({ok: false, code: "log-broken"});
        expect(failed).toBe(true);
        expect((await session.raw.snapshot()).status.state).toBe("broken");
        expect(secondMounts).toBe(0);
    });

    test("输出 38、session 输出 12：扩展写坏日志之后自己的 mount 又抛错：换 Profile 以 log-broken 交回、不抛给调用方，装不上只进诊断", async () => {
        let brokenSeen!: () => void;
        const broken = new Promise<void>((resolve) => {
            brokenSeen = resolve;
        });
        const first = defineExtension({id: "lab.first", events: {ping: ext()}, mount: async (ctx) => {
            ctx.emit("ping");
            await broken;
            throw new Error("装不上");
        }});
        const after = defineProfile({id: "lab.one", version: "1", name: "一个", description: "一个扩展", extensions: [first]}) as AnyProfile;
        await using session = await createTestSession({profiles: [after], wrapStore: failOnce((events) => events.some((event) => event.type === "lab.first/ping"))});
        session.raw.subscribe((frame) => {
            if (frame.type === "status" && frame.status.state === "broken") brokenSeen();
        });
        const head = (await session.raw.snapshot()).head;
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.one"})).toEqual({ok: false, code: "log-broken"});
        expect((await session.raw.snapshot()).status.state).toBe("broken");
        expect(types((await session.raw.log({afterSeq: head})).events)).not.toContain("extensionFailed");
        expect((await session.raw.diagnostics({extension: "lab.first"})).map((item) => [item.code, item.persisted])).toContainEqual(["mount-failed", false]);
    });

    test("输出 38、53：换 Profile 正在装上某个扩展时关闭会话：关闭等它装完再摘下，它的清理与信号照常触发，后面的扩展不再装上", async () => {
        const entered = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const calls: string[] = [];
        let signal: AbortSignal | undefined;
        const slow = defineExtension({id: "lab.slow", mount: async (ctx) => {
            signal = ctx.signal;
            entered.resolve();
            await release.promise;
            calls.push("slow-mounted");
            return () => {
                calls.push("slow-cleanup");
            };
        }});
        // 装配序按 id 排：它排在 lab.slow 之后。
        const later = defineExtension({id: "lab.zlater", mount: () => {
            calls.push("later-mounted");
        }});
        const after = defineProfile({id: "lab.slow-two", version: "1", name: "慢", description: "慢", extensions: [slow, later]}) as AnyProfile;
        await using session = await createTestSession({profiles: [after]});
        const changing = session.raw.changeProfile({commandId: id(), profile: "lab.slow-two"});
        await entered.promise;
        let closed = false;
        const closing = session.close().then(() => {
            closed = true;
        });
        // 关闭开始后放行在途的 mount；关闭完成时它的清理已经调过、信号已经触发。
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(closed).toBe(false);
        release.resolve();
        await closing;
        await changing;
        expect(calls).toEqual(["slow-mounted", "slow-cleanup"]);
        expect(signal?.aborted).toBe(true);
    });

    /** 换 Profile 时装上停在闸门上的扩展。 */
    function gatedProfile() {
        const entered = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const slow = defineExtension({id: "lab.gated", mount: async () => {
            entered.resolve();
            await release.promise;
        }});
        const profile = defineProfile({id: "lab.gated-profile", version: "1", name: "闸", description: "闸", extensions: [slow]}) as AnyProfile;
        return {entered, release, profile, releasedOnExit: (): AsyncDisposable => ({[Symbol.asyncDispose]: async () => release.resolve()})};
    }

    test("输出 38、extensions 输出 19：换 Profile 正在装上时到达的 send 等装完才受理、开运行", async () => {
        const gated = gatedProfile();
        await using session = await createTestSession({profiles: [gated.profile]});
        // 断言失败时先放开闸门再关会话：关闭要等这次装上，不放开就挂到用例超时。
        await using _released = gated.releasedOnExit();
        session.model.script("答");
        const changing = session.raw.changeProfile({commandId: id(), profile: gated.profile.id});
        await gated.entered.promise;
        let sent: Awaited<ReturnType<typeof session.raw.send>> | undefined;
        const sending = session.raw.send({commandId: id(), input: {text: "问"}}).then((result) => {
            sent = result;
        });
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        expect(sent).toBeUndefined();
        expect(session.model.requests).toHaveLength(0);
        gated.release.resolve();
        expect(await changing).toMatchObject({ok: true});
        await sending;
        expect(sent).toMatchObject({ok: true, value: {runId: expect.any(String)}});
    });

    test("输出 38、extensions 输出 19：与换 Profile 同时发出、排在它后面的 send 同样等装完才受理", async () => {
        const gated = gatedProfile();
        await using session = await createTestSession({profiles: [gated.profile]});
        // 断言失败时先放开闸门再关会话：关闭要等这次装上，不放开就挂到用例超时。
        await using _released = gated.releasedOnExit();
        session.model.script("答");
        const changing = session.raw.changeProfile({commandId: id(), profile: gated.profile.id});
        let sent: Awaited<ReturnType<typeof session.raw.send>> | undefined;
        const sending = session.raw.send({commandId: id(), input: {text: "问"}}).then((result) => {
            sent = result;
        });
        await gated.entered.promise;
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        expect(sent).toBeUndefined();
        expect(session.model.requests).toHaveLength(0);
        gated.release.resolve();
        expect(await changing).toMatchObject({ok: true});
        await sending;
        expect(sent).toMatchObject({ok: true, value: {runId: expect.any(String)}});
    });

    test("输出 38、53：换 Profile 正在装上时 send、随后关闭：send 得 session-closed，不开运行", async () => {
        const gated = gatedProfile();
        await using session = await createTestSession({profiles: [gated.profile]});
        // 断言失败时先放开闸门再关会话：关闭要等这次装上，不放开就挂到用例超时。
        await using _released = gated.releasedOnExit();
        session.model.script("答");
        const changing = session.raw.changeProfile({commandId: id(), profile: gated.profile.id});
        await gated.entered.promise;
        const sending = session.raw.send({commandId: id(), input: {text: "问"}});
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        const closing = session.close();
        gated.release.resolve();
        await closing;
        await changing;
        expect(await sending).toEqual({ok: false, code: "session-closed"});
        expect(session.model.requests).toHaveLength(0);
    });

    test("输出 53：与换 Profile 同时发出的 send 让出之后会话关了：重新受理时不再跑输入拦截，直接得 session-closed", async () => {
        const release = Promise.withResolvers<void>();
        const entered = Promise.withResolvers<void>();
        const intercepted: string[] = [];
        const gated = defineExtension({
            id: "lab.gated-intercept",
            mount: async () => {
                entered.resolve();
                await release.promise;
            },
            intercept: {input: async (input, next) => {
                intercepted.push("input");
                return next(input);
            }},
        });
        const profile = defineProfile({id: "lab.gated-intercept-profile", version: "1", name: "闸", description: "闸", extensions: [gated]}) as AnyProfile;
        await using session = await createTestSession({profiles: [profile]});
        session.model.script("答");
        const changing = session.raw.changeProfile({commandId: id(), profile: profile.id});
        const sending = session.raw.send({commandId: id(), input: {text: "问"}});
        await entered.promise;
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        const closing = session.close();
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        release.resolve();
        await closing;
        await changing;
        expect(await sending).toEqual({ok: false, code: "session-closed"});
        expect(intercepted).toEqual([]);
        expect(session.model.requests).toHaveLength(0);
    });

    test("输出 38、53：第一个扩展的 mount 一开始就同步发起关闭本会话：关闭同样等它装完再摘下，它的清理与信号照常触发", async () => {
        const release = Promise.withResolvers<void>();
        const calls: string[] = [];
        let signal: AbortSignal | undefined;
        let closing: Promise<void> | undefined;
        let closed = false;
        // 关闭在 mount 的同步段里发起（例如 mount 同步调用了会关掉本会话的宿主接口）；mount 不等关闭，免得与关闭互等到时限。
        const closer = defineExtension({id: "lab.closer", mount: async (ctx) => {
            signal = ctx.signal;
            closing = session.close().then(() => {
                closed = true;
            });
            await release.promise;
            calls.push("closer-mounted");
            return () => {
                calls.push("closer-cleanup");
            };
        }});
        const profile = defineProfile({id: "lab.closer-profile", version: "1", name: "关", description: "关", extensions: [closer]}) as AnyProfile;
        await using session = await createTestSession({profiles: [profile]});
        const changing = session.raw.changeProfile({commandId: id(), profile: profile.id});
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        expect(closing).toBeDefined();
        expect(closed).toBe(false);
        release.resolve();
        await closing;
        await changing;
        expect(calls).toEqual(["closer-mounted", "closer-cleanup"]);
        expect(signal?.aborted).toBe(true);
    });

    test("输出 38：新扩展的 mount 抛错、它的失败标记写不下：换 Profile 以 log-broken 交回，诊断记为没落盘", async () => {
        const bad = defineExtension({id: "lab.bad", mount: () => {
            throw new Error("装不上");
        }});
        const after = defineProfile({id: "lab.bad-one", version: "1", name: "坏", description: "坏", extensions: [bad]}) as AnyProfile;
        const markFails = failOnce((events) => events.some((event) => event.type === "extensionFailed"));
        await using session = await createTestSession({profiles: [after], wrapStore: markFails});
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.bad-one"})).toEqual({ok: false, code: "log-broken"});
        expect((await session.raw.snapshot()).status.state).toBe("broken");
        expect((await session.raw.diagnostics({extension: "lab.bad"})).map((item) => [item.code, item.persisted])).toContainEqual(["mount-failed", false]);
    });

    test("输出 38：装配缺依赖时带出缺的是哪个", async () => {
        const needed = defineExtension({id: "lab.needed"});
        const needs = defineProfile({id: "lab.needs", version: "1", name: "n", description: "n", dependsOn: [needed]}) as AnyProfile;
        await using session = await createTestSession({profiles: [needs]});
        expect(await session.raw.changeProfile({commandId: id(), profile: "lab.needs"})).toEqual({ok: false, code: "dependency-missing", detail: {extension: "lab.needs", dependency: "lab.needed"}});
    });
});
