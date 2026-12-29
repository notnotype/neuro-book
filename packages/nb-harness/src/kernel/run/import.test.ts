/**
 * 迁入历史（docs/specs/harness/runtime.md 输出 147）。真实内核、真实日志，模型是脚本。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {AnyProfile, ImportedEntry, Issuer, LogEvent} from "../api/index.js";
import {defineExtension} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {summarizingCompaction} from "../testing/compaction.js";
import {createTestSession, type TestSession, type TestTool} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-import");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let commands = 0;
const id = () => `m-${(commands += 1)}`;
const HOST: Issuer = {kind: "host", source: {plugin: "lab.owner", label: "聊天"}};
const START = 1_000_000;
const events = async (session: TestSession): Promise<readonly LogEvent[]> => (await session.raw.log({afterSeq: 0, limit: 2000})).events;

const TURN: ImportedEntry = {
    kind: "turn", at: START + 10, endedAt: START + 40, input: {text: "把第三章读一遍"},
    steps: [
        {at: START + 20, model: "external:codex/gpt-6", text: "先读。", thinking: "要看结尾", calls: [{call: {id: "c1", tool: "lab.read", args: {path: "第三章.md"}}, result: {text: "雨下了一夜。", status: "ok", images: [{data: "aGk=", mime: "image/png"}]}}]},
        {at: START + 30, model: "external:codex/gpt-6", text: "结尾太急了。"},
    ],
};
const lateClock = {startAt: START + 1000};

describe("输出 147：迁入历史", () => {
    test("迁入的轮原样进下一次请求与路径，时刻是原来的；不调模型；标记不进请求；重开后一样", async () => {
        const session = await createTestSession({store: {root}, ...lateClock});
        session.model.script("你好");
        await session.say("在吗");
        const calls = session.model.requests.length;
        expect(await session.raw.as(HOST).importHistory({commandId: id(), entries: [{kind: "mark", at: START + 5, data: {to: "codex"}}, TURN], patch: {core: {effort: "high"}}})).toMatchObject({ok: true, value: {}});
        expect(session.model.requests.length).toBe(calls);
        expect((await session.raw.snapshot()).status.state).toBe("idle");
        // 来源的时刻早于这里已有的话：不倒着走。
        const mark = (await events(session)).find((event) => event.type === "hostMarked")!;
        expect(mark.data).toEqual({data: {to: "codex"}});
        expect(mark.at).toBeGreaterThanOrEqual(START + 1000);

        await session.reopen();
        session.model.script("好，改慢一点");
        await session.say("那就改");
        const sent = JSON.stringify(session.model.requests.at(-1)!.messages);
        for (const part of ["在吗", "你好", "把第三章读一遍", "先读。", "雨下了一夜。", "aGk=", "结尾太急了。", "那就改"]) expect(sent).toContain(part);
        expect(sent.indexOf("结尾太急了。")).toBeLessThan(sent.indexOf("那就改"));
        expect(sent).not.toContain("\"to\":\"codex\"");
        expect(session.model.requests.at(-1)!.effort).toBe("high");
        await session.close();
    });

    test("空会话里迁入：时刻照来源，晚于现在的收到现在；能回退到迁入的话之前", async () => {
        const session = await createTestSession({store: {root}, startAt: START + 25});
        // 建会话写下的事件已经占着“现在”，更早的来源时刻收到它之后。
        await session.raw.as(HOST).importHistory({commandId: id(), entries: [TURN]});
        const path = (await events(session)).filter((event) => event.scope === "path" && event.type !== "sessionCreated");
        const times = path.map((event) => event.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(times.at(-1)).toBeLessThanOrEqual(START + 25);
        const targets = await session.raw.rewindTargets();
        expect(targets.length).toBeGreaterThan(0);
        expect(await session.raw.start({commandId: id()})).toMatchObject({ok: false, code: "nothing-to-continue"});
        await session.close();
    });

    test("扩展的状态照样归约，但不对迁入的话反应", async () => {
        const reacted: string[] = [];
        const watcher = defineExtension({
            id: "lab.watch", version: "1", uses: [],
            on: {input: (event: {data: {text: string}}) => {
                reacted.push(event.data.text);
            }},
        } as never);
        const session = await createTestSession({extensions: [watcher], ...lateClock});
        await session.raw.as(HOST).importHistory({commandId: id(), entries: [TURN]});
        expect(reacted).toEqual([]);
        session.model.script("好");
        await session.say("新的话");
        expect(reacted).toEqual(["新的话"]);
        await session.close();
    });

    test("拒绝时一个字都不写：运行中、只读、会话身份、设置不合法", async () => {
        let open!: () => void;
        let begun!: () => void;
        const held = new Promise<void>((resolve) => {
            open = resolve;
        });
        const started = new Promise<void>((resolve) => {
            begun = resolve;
        });
        const block: TestTool = {id: "lab.block", execute: async () => {
            begun();
            await held;
            return "放行了";
        }};
        const session = await createTestSession({tools: [block], ...lateClock});
        session.model.script({tools: [{tool: "lab.block"}]}, "完");
        const sent = await session.raw.send({commandId: id(), input: {text: "跑"}});
        await started;
        const host = session.raw.as(HOST);
        expect(await host.importHistory({commandId: id(), entries: [TURN]})).toMatchObject({ok: false, code: "running"});
        open();
        if (sent.ok) await session.raw.waitRun(sent.value.runId!);
        const before = (await events(session)).length;
        expect(await session.raw.as({kind: "session", id: "other"}).importHistory({commandId: id(), entries: [TURN]})).toMatchObject({ok: false, code: "not-allowed"});
        expect(await host.importHistory({commandId: id(), entries: [TURN], patch: {core: {effort: 3}}})).toMatchObject({ok: false, code: "invalid-value"});
        expect((await events(session)).length).toBe(before);
        await session.close();
    });

    test("迁入的历史没有用量：上下文照内容估，长历史接着说第一句话前照阈值压缩；不计进单价未知的次数", async () => {
        const profile = defineProfile({id: "lab.compact", version: "1", name: "压缩", description: "压缩测试", system: "系统", compaction: {onThreshold: ["summarize"]}}) as AnyProfile;
        const session = await createTestSession({...lateClock, store: {root}, profile, compaction: {methods: {summarize: summarizingCompaction}}, modelInfo: {id: "test/small", contextWindow: 100_000, compactAt: 5_000, capabilities: {vision: false, thinking: false}, efforts: []}});
        session.model.script({text: "你好", usage: {input: 100, output: 1, cost: 1}});
        await session.say("在吗");
        const long: ImportedEntry = {...TURN, steps: [{at: START + 20, model: "external:codex/gpt-6", text: "很长的一段。".repeat(2_000)}, {at: START + 30, model: "external:codex/gpt-6", text: "说完了。"}]};
        await session.raw.as(HOST).importHistory({commandId: id(), entries: [long]});
        expect((await session.raw.snapshot()).usage).toMatchObject({cost: 1, unpriced: 0});
        session.model.script({text: "摘要", usage: {cost: 1}}, {text: "好", usage: {cost: 1}});
        expect((await session.say("接着说")).events.map((event) => event.type)).toContain("compaction");
        await session.close();
        await using reopened = await createTestSession({store: {root}, open: session.id, profile, compaction: {methods: {summarize: summarizingCompaction}}});
        expect((await reopened.raw.snapshot()).usage.unpriced).toBe(0);
    });

    test("同一个 commandId 重发只写一次", async () => {
        const session = await createTestSession(lateClock);
        const command = {commandId: id(), entries: [TURN]};
        await session.raw.as(HOST).importHistory(command);
        const before = (await events(session)).length;
        expect(await session.raw.as(HOST).importHistory(command)).toMatchObject({ok: true, replayed: true});
        expect((await events(session)).length).toBe(before);
        await session.close();
    });
});
