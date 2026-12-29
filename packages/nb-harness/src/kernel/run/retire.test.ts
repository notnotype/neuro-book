/**
 * 退役（docs/specs/harness/runtime.md 输出 145、session.md 输出 33）。真实内核、真实日志，模型是脚本。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readFile, rm} from "node:fs/promises";
import {join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {Issuer, LogEvent, SessionApi} from "../api/index.js";
import {commandErrors} from "../api/codes.js";
import {defineExtension, ext} from "../extension/define.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {createTestSession, type TestSession, type TestTool} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-retire");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let commands = 0;
const id = () => `x-${(commands += 1)}`;
const HOST: Issuer = {kind: "host", source: {plugin: "lab.owner", label: "聊天"}};

const allEvents = async (session: TestSession): Promise<readonly LogEvent[]> => (await session.raw.log({afterSeq: 0, limit: 2000})).events;
const dataOf = <T = Record<string, unknown>>(events: readonly LogEvent[], type: string): T[] => events.filter((event) => event.type === type).map((event) => event.data as T);
const logText = (session: TestSession): Promise<string> => readFile(join(root, session.id, "session.jsonl"), "utf8");
const retire = async (session: TestSession, as: Issuer = HOST): Promise<void> => expect(await session.raw.as(as).retire({commandId: id()})).toMatchObject({ok: true, value: {}, replayed: false});

/** 提一个异步提问再结束这一步。 */
const asker: TestTool = {id: "lab.later", execute: async (_args, context) => {
    await context.ask!({question: "要几章？"}, {async: true});
    return "先写着";
}};

/** 每条会改动会话的指令各发一次，参数都取会话还能受理时会成功的。 */
const everyCommand = (view: SessionApi, questionId: string): Record<string, () => Promise<{readonly ok: boolean; readonly code?: string}>> => ({
    send: () => view.send({commandId: id(), input: {text: "再来"}}),
    enqueue: () => view.enqueue({commandId: id(), input: {text: "再来"}, mode: "followup"}),
    edit: () => view.edit({commandId: id(), inputId: "没有", input: {text: "改"}}),
    remove: () => view.remove({commandId: id(), inputId: "没有"}),
    notice: () => view.as(HOST).notice({commandId: id(), text: "后台任务结束了", wake: true}),
    removeNotice: () => view.removeNotice({commandId: id(), noticeId: "没有"}),
    resolve: () => view.resolve({commandId: id(), id: questionId, decision: "answer", answer: {text: "三章"}}),
    start: () => view.start({commandId: id()}),
    resume: () => view.resume({commandId: id()}),
    release: () => view.release({commandId: id(), inputIds: ["没有"]} as never),
    rewind: () => view.rewind({commandId: id(), to: null}),
    switchBranch: () => view.switchBranch({commandId: id(), node: "没有"}),
    compact: () => view.compact({commandId: id()}),
    reload: () => view.reload({commandId: id()}),
    clear: () => view.clear({commandId: id()}),
    changeSettings: () => view.changeSettings({commandId: id(), patch: {core: {readOnly: true}}}),
    changeProfile: () => view.changeProfile({commandId: id(), profile: "test.profile"}),
    setTitle: () => view.setTitle({commandId: id(), title: "新标题"}),
    archive: () => view.archive({commandId: id(), archived: true}),
    setGeneratedMeta: () => view.setGeneratedMeta({commandId: id(), title: "自动"}),
    importHistory: () => view.as(HOST).importHistory({commandId: id(), entries: [{kind: "mark", at: 1, data: {}}]}),
});

describe("输出 145：退役之后不再开运行", () => {
    test("空闲时退役：缓冲区、待发提醒、异步提问一起清掉；别的指令逐条得 session-retired、不写日志；重开后仍是，日志只多退役那一批", async () => {
        const session = await createTestSession({store: {root}, tools: [asker]});
        session.model.script({tools: [{tool: "lab.later"}]}, "好");
        const {events} = await session.say("开始");
        const [question] = dataOf<{id: string}>(events, "interactionRequested");
        const asUser = id();
        expect(await session.raw.setTitle({commandId: asUser, title: "旧标题"})).toMatchObject({ok: true});
        expect(await session.raw.as(HOST).notice({commandId: id(), text: "只在下次带上"})).toMatchObject({ok: true});
        const before = await logText(session);

        const command = id();
        const retired = await session.raw.as(HOST).retire({commandId: command});
        expect(retired).toMatchObject({ok: true, value: {}, replayed: false});
        const after = await logText(session);
        expect(after.startsWith(before)).toBe(true);
        const added = after.slice(before.length).trimEnd().split("\n").map((line) => JSON.parse(line) as LogEvent);
        expect(added.map((event) => event.type)).toEqual(["noticeRemoved", "interactionResolved", "retired", "commandAccepted"]);
        expect(added[0]!.data).toMatchObject({by: HOST, reason: "withdrawn"});
        expect(added[1]!.data).toEqual({id: question!.id, decision: "aborted", by: {kind: "kernel"}, code: "session-retired"});
        expect(added[2]!.data).toEqual({by: HOST});
        expect(await session.raw.as(HOST).retire({commandId: command})).toEqual({...retired, replayed: true} as never);

        for (const state of ["开着", "重开"]) {
            if (state === "重开") await session.reopen();
            const tried = everyCommand(session.raw, question!.id);
            // 指令表里新加了指令、而这里没跟上时先失败。
            expect(Object.keys(tried).sort()).toEqual(Object.keys(commandErrors).filter((name) => !["abort", "fork", "retire"].includes(name)).sort());
            for (const [name, run] of Object.entries(tried)) expect({state, name, result: await run()}).toEqual({state, name, result: {ok: false, code: "session-retired"}});
            expect(await session.raw.runSlashCommand({commandId: id(), name: "compact", argsText: ""})).toEqual({ok: false, code: "session-retired"});
            // 退役之前受理过的照旧交回第一次的结果。
            expect(await session.raw.setTitle({commandId: asUser, title: "旧标题"})).toMatchObject({ok: true, replayed: true});
            expect(await session.raw.abort({commandId: id()})).toMatchObject({ok: true, value: {aborted: false}});
            const snapshot = await session.raw.snapshot();
            expect([snapshot.readOnly, snapshot.buffer, snapshot.notices, snapshot.status]).toEqual([{code: "session-retired"}, [], [], {state: "idle"}]);
        }
        expect(await logText(session)).toBe(after);
        // 再退役一次照样成功，只多一条受理记录。
        await retire(session, {kind: "user"});
        expect((await logText(session)).slice(after.length).trimEnd().split("\n").map((line) => (JSON.parse(line) as LogEvent).type)).toEqual(["commandAccepted"]);
        expect(dataOf(await allEvents(session), "runStarted")).toHaveLength(1);
        await session.close();
    });

    test("在跑（等审批）时退役：以发出者的身份停下，收口后才交回；排着的话与唤起的提醒不再开下一次；会话身份发不得", async () => {
        const writer: TestTool = {id: "lab.write", effect: "write", execute: () => "写了"};
        await using session = await createTestSession({store: {root}, tools: [writer], approve: async () => ({verdict: "ask"})});
        session.model.script({tools: [{tool: "lab.write"}]}, "不该跑到");
        const sent = await session.raw.send({commandId: id(), input: {text: "写"}});
        if (!sent.ok) throw new Error(sent.code);
        await waitUntil("等审批", async () => (await session.raw.snapshot()).status.state === "waiting");
        expect(await session.raw.enqueue({commandId: id(), input: {text: "接着"}, mode: "followup"})).toMatchObject({ok: true});
        expect(await session.raw.as(HOST).notice({commandId: id(), text: "后台任务结束了", wake: true})).toMatchObject({ok: true});
        expect(await session.raw.as({kind: "session", id: "parent"}).retire({commandId: id()})).toEqual({ok: false, code: "not-allowed"});

        await retire(session);
        expect((await session.raw.snapshot()).status).toEqual({state: "idle"});
        const events = await allEvents(session);
        expect(dataOf(events, "runStarted")).toHaveLength(1);
        expect(dataOf(events, "runEnded")).toEqual([expect.objectContaining({reason: "aborted", stoppedBy: HOST})]);
        expect(dataOf(events, "interactionResolved")).toEqual([expect.objectContaining({decision: "aborted", code: "aborted"})]);
        expect(dataOf(events, "inputRemoved")).toEqual([expect.objectContaining({reason: "aborted", by: HOST})]);
        expect(dataOf(events, "toolResult")).toEqual([expect.objectContaining({status: "denied"})]);
        expect(session.model.requests).toHaveLength(1);
    });

    test("重发在途的退役也等收口：两次都交回时会话已空闲，日志里只有一条 retired", async () => {
        const writer: TestTool = {id: "lab.write", effect: "write", execute: () => "写了"};
        await using session = await createTestSession({tools: [writer], approve: async () => ({verdict: "ask"})});
        session.model.script({tools: [{tool: "lab.write"}]});
        await session.raw.send({commandId: id(), input: {text: "写"}});
        await waitUntil("等审批", async () => (await session.raw.snapshot()).status.state === "waiting");
        const command = id();
        const idle = async (): Promise<string> => {
            expect(await session.raw.as(HOST).retire({commandId: command})).toMatchObject({ok: true});
            return (await session.raw.snapshot()).status.state;
        };
        expect(await Promise.all([idle(), idle()])).toEqual(["idle", "idle"]);
        expect(dataOf(await allEvents(session), "retired")).toHaveLength(1);
    });

    test("回退到运行中途再退役：暂停的运行开着、重开后都不接着跑", async () => {
        await using session = await createTestSession({store: {root}, tools: [asker]});
        session.model.script("第一轮", {tools: [{tool: "lab.later"}]}, "第二轮");
        await session.say("一");
        await session.say("二");
        const target = (await session.raw.rewindTargets()).find((item) => item.kind === "after-step" && item.inputText === "二");
        if (target === undefined) throw new Error("no step boundary to rewind to");
        expect(await session.raw.rewind({commandId: id(), to: target.id})).toMatchObject({ok: true});
        await retire(session);
        expect(await session.raw.start({commandId: id()})).toEqual({ok: false, code: "session-retired"});
        await session.reopen();
        expect(await session.raw.start({commandId: id()})).toEqual({ok: false, code: "session-retired"});
        expect(dataOf(await allEvents(session), "runStarted")).toHaveLength(2);
    });
});

describe("输出 145：退役之后仍可用的", () => {
    test("log、path、预览照常；fork 出来的没有退役、能接着聊；来源只多一条受理记录；索引带 retired，重开后一致", async () => {
        const session = await createTestSession({store: {root}});
        session.model.script("答");
        await session.say("问");
        const store = createJsonlStore({root});
        const entry = async (sessionId: string) => {
            const listed = await store.list({});
            if (!listed.ok) throw new Error(listed.code);
            return listed.value.find((item) => item.id === sessionId);
        };
        expect((await entry(session.id))!.retired).toBeUndefined();
        await retire(session);
        expect((await entry(session.id))!.retired).toBe(true);
        const before = await allEvents(session);
        expect((await session.raw.path()).some((event) => event.type === "assistant")).toBe(true);
        expect((await session.raw.preview({} as never)) as object).toBeDefined();
        const forked = await session.raw.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        expect((await allEvents(session)).slice(before.length).map((event) => event.type)).toEqual(["commandAccepted"]);
        expect((await entry(forked.value.sessionId))!.retired).toBeUndefined();
        await using copy = await createTestSession({store: {root}, open: forked.value.sessionId});
        copy.model.script("接着答");
        expect((await copy.say("接着问")).result.reason).toBe("completed");
        expect((await copy.raw.snapshot()).readOnly).toBeNull();
        await session.reopen();
        expect((await entry(session.id))!.retired).toBe(true);
        await session.close();
    });

    test("扩展：退役之后写的外部事实丢掉、留诊断；重开不装上、Profile 变了也不写日志", async () => {
        let mounts = 0;
        const pings: (() => void)[] = [];
        const make = (version: string) => defineExtension({id: "lab.watch", version, events: {ping: ext()}, mount: (ctx) => {
            mounts += 1;
            pings.push(() => ctx.emit("ping"));
        }});
        const session = await createTestSession({store: {root}, extensions: [make("1")]});
        expect(mounts).toBe(1);
        // 退役之前排进队列的照常写下，排在退役后面的丢掉。
        pings[0]!();
        const retiring = session.raw.as(HOST).retire({commandId: id()});
        pings[0]!();
        expect(await retiring).toMatchObject({ok: true});
        pings[0]!();
        await waitUntil("两条都丢了", async () => (await session.raw.diagnostics()).some((item) => item.code === "late-result-dropped" && item.count === 2));
        const text = await logText(session);
        await session.close();
        await using reopened = await createTestSession({store: {root}, open: session.id, extensions: [make("2")]});
        expect(mounts).toBe(1);
        expect(await logText(reopened)).toBe(text);
        expect((await reopened.raw.snapshot()).readOnly).toEqual({code: "session-retired"});
    });

    test("写受理批时存储坏了：得 log-broken，重开以文件为准，没有退役", async () => {
        const session = await createTestSession({store: {root}, wrapStore: (store) => ({...store, append: async (handle, events) => (events.some((event) => event.type === "retired") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))})});
        expect(await session.raw.as(HOST).retire({commandId: id()})).toEqual({ok: false, code: "log-broken"});
        await session.close();
        await using reopened = await createTestSession({store: {root}, open: session.id});
        expect((await reopened.raw.snapshot()).readOnly).toBeNull();
        reopened.model.script("照常");
        expect((await reopened.say("还能聊")).result.reason).toBe("completed");
    });
});
