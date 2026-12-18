/**
 * 问答服务的推送（docs/specs/story/qa.md 的“网页”）：进程内的服务加脚本化的内核模型，真实的书库与会话。
 * 真实 `serve` 进程里的端到端在 qa.test.ts；这里测的是几个订阅者各自收到什么，那需要把模型停在一次回复的中间，
 * 本机的 HTTP 端点做不到。
 */

import {afterEach, describe, expect, test} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {QaFrame} from "../contract/contract";
import {newQaRecordId, QaRecords} from "../core/qa-records";
import {migrateQaLogs} from "../migrate/qa-logs";
import {LEGACY_LOG_PROBLEM} from "../qa/session-log";
import {call, scriptedModel, testConfig, TEST_KEY_ENV} from "../../testing/qa";
import {openTestBook, type TestBook} from "../../testing/api";
import {createQaService, type QaService} from "./qa-service";

const cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/**
 * 把第 `index` 次模型请求的增量攥在手里：整次回复先算完，只放出第一块，等 `joined` 再放出其余，
 * 让一个订阅者能在同一次回复的中途加入。
 */
function pausedMidReply(port: ModelPort, index: number): {models: ModelPort; paused: Promise<void>; resume(): void} {
    let started = 0;
    let resume!: () => void;
    let markPaused!: () => void;
    const joined = new Promise<void>(resolve => (resume = resolve));
    const paused = new Promise<void>(resolve => (markPaused = resolve));
    const models: ModelPort = {
        resolve(query) {
            const resolved = port.resolve(query);
            if (!resolved.ok) return resolved;
            return {
                ...resolved,
                call: async (request, signal, onDelta, meta) => {
                    const mine = started;
                    started += 1;
                    if (mine !== index) return resolved.call(request, signal, onDelta, meta);
                    const held: Parameters<typeof onDelta>[0][] = [];
                    const response = await resolved.call(request, signal, delta => void held.push(delta), meta);
                    const [first, ...rest] = held;
                    if (first !== undefined) onDelta(first);
                    markPaused();
                    await joined;
                    for (const delta of rest) onDelta(delta);
                    return response;
                },
            };
        },
    };
    return {models, paused, resume};
}

interface Watch {
    frames: QaFrame[];
}

function watch(service: QaService, conversation: string): Watch {
    const frames: QaFrame[] = [];
    const subscription = service.subscribe("fox", conversation, frame => void frames.push(frame));
    cleanups.push(() => subscription.close());
    return {frames};
}

async function setup(book: TestBook, models: ModelPort): Promise<QaService> {
    process.env[TEST_KEY_ENV] ??= "scripted-model-placeholder";
    const configPath = join(book.root, "qa-config.json");
    await writeFile(configPath, JSON.stringify(testConfig({answer: "markdown"})));
    const service = createQaService({api: book.api, configPath, models, env: {...process.env, [TEST_KEY_ENV]: "scripted-model-placeholder"}});
    cleanups.push(() => service.close());
    return service;
}

const ended = (watched: Watch) => watched.frames.some(frame => frame.type === "ended");

describe("几个订阅者各收各的", () => {
    test("中途加入的订阅者：增量从 1 起编，快照加之后的日志帧正好是存下的这一轮；没被攥住时就订阅的那位增量连续、拼起来是整条回复", async () => {
        const book = await openTestBook("qa-service-subscribers");
        cleanups.push(() => book.close());
        const reply = "结论：她就是地狱猫（38.55）。";
        const scripted = scriptedModel([[call("read", {from: {chapter: 38, paragraph: 55}, to: {chapter: 38, paragraph: 55}})], reply]);
        const gate = pausedMidReply(scripted.models, 1);
        const service = await setup(book, gate.models);

        const started = await service.call("qa.start", {book: "fox", question: "地狱猫是谁？", at: {chapter: 38}});
        if (!started.ok) throw new Error(started.error.message);
        const {conversation, runId} = started.value;
        const early = watch(service, conversation);
        await gate.paused;
        // 第一块经内核送到订阅者要过几个微任务：等先到的那位真收到了，再让另一位加入。
        await waitUntil("先到的订阅者收到第一块增量", () => early.frames.some(frame => frame.type === "frame" && frame.frame.type === "delta"));
        const late = watch(service, conversation);
        gate.resume();
        await waitUntil("两位都收到结束帧", () => ended(early) && ended(late));

        const deltas = (watched: Watch) => watched.frames.flatMap(frame => (frame.type === "frame" && frame.frame.type === "delta" && frame.frame.part === "text" ? [frame.frame] : []));
        const earlyDeltas = deltas(early);
        const lateDeltas = deltas(late);
        // 回复分成不止一块：中途加入的才有“少收了前面”可言。
        expect(earlyDeltas.length).toBeGreaterThan(1);
        expect(earlyDeltas.map(delta => delta.n)).toEqual(earlyDeltas.map((_, index) => index + 1));
        expect(earlyDeltas.map(delta => delta.text).join("")).toBe(reply);
        // 中途加入的从它收到的第一块起编 1，收到的是回复的后半段。
        expect(lateDeltas.length).toBe(earlyDeltas.length - 1);
        expect(lateDeltas.map(delta => delta.n)).toEqual(lateDeltas.map((_, index) => index + 1));
        expect(reply.endsWith(lateDeltas.map(delta => delta.text).join(""))).toBe(true);
        expect(lateDeltas.map(delta => delta.text).join("")).not.toBe(reply);

        // 每位订阅者的快照加之后的日志帧，没有重复也没有空洞，正好覆盖存下的这一轮。
        const got = await service.call("qa.get", {book: "fox", id: conversation});
        if (!got.ok) throw new Error(got.error.message);
        const stored = got.value.log.ok ? got.value.log.events.map(event => event.seq) : [];
        expect(stored.length).toBeGreaterThan(0);
        for (const watched of [early, late]) {
            const [snapshot, ...rest] = watched.frames;
            expect(snapshot).toMatchObject({type: "snapshot", run: {runId, state: "running"}});
            const seqs = [...(snapshot as Extract<QaFrame, {type: "snapshot"}>).events, ...rest.flatMap(frame => (frame.type === "log" ? frame.events : []))].map(event => event.seq);
            expect(seqs).toEqual(stored);
        }
        // 晚到的快照里已经有这一轮前半段写下的事件，之后的日志帧不重复送它们。
        const lateSnapshot = late.frames[0] as Extract<QaFrame, {type: "snapshot"}>;
        expect(lateSnapshot.events.length).toBeGreaterThan(0);
        const lateLogSeqs = late.frames.flatMap(frame => (frame.type === "log" ? frame.events.map(event => event.seq) : []));
        expect(Math.min(...lateLogSeqs)).toBeGreaterThan(lateSnapshot.events.at(-1)!.seq);
    });
});

describe("qa.get 的日志与能否续问", () => {
    test("内核格式的日志给事件；Profile 版本不是现在的日志能看、不能续问", async () => {
        const book = await openTestBook("qa-service-get");
        cleanups.push(() => book.close());
        const scripted = scriptedModel(["你好，我能回答这本书的问题。"]);
        const service = await setup(book, scripted.models);
        const started = await service.call("qa.start", {book: "fox", question: "你好", at: {chapter: 38}});
        if (!started.ok) throw new Error(started.error.message);
        const {conversation} = started.value;
        await waitUntil("这一轮保存", async () => {
            const got = await service.call("qa.get", {book: "fox", id: conversation});
            return got.ok && got.value.run?.saved?.ok === true;
        });
        const got = await service.call("qa.get", {book: "fox", id: conversation});
        if (!got.ok) throw new Error(got.error.message);
        expect(got.value.log).toMatchObject({ok: true});
        expect(got.value.log.ok && got.value.log.events.map(event => event.type)).toContain("input");
        expect(got.value.continuable).toEqual({ok: true});

        // 同一份日志把清单里的版本改成 4（摘要随记录一起重算）：照常能看，续问被拒，原因说是早先版本。
        const generation = (await book.api.openBook("fox")).generation;
        const records = new QaRecords(book.api.library, "fox");
        const {conversation: record, log} = await records.getWithLog(conversation, generation);
        if (!log.ok) throw new Error("日志该读得出");
        const older = log.jsonl.replace(/"version":"5"/u, '"version":"4"');
        expect(older).not.toBe(log.jsonl);
        const olderId = newQaRecordId(new Date("2026-10-16T10:00:00Z"));
        const {log: _log, ...fixed} = record;
        expect((await records.save({...fixed, id: olderId}, older, {expectTurns: 0, expectChanges: 0})).saved).toBe(true);
        const olderGot = await service.call("qa.get", {book: "fox", id: olderId});
        if (!olderGot.ok) throw new Error(olderGot.error.message);
        expect(olderGot.value.log).toMatchObject({ok: true});
        expect(olderGot.value.continuable).toMatchObject({ok: false, reason: expect.stringContaining("早先版本")});
        const refused = await service.call("qa.start", {book: "fox", question: "接着问", conversation: olderId});
        expect(refused).toMatchObject({ok: false, error: {code: "qa_not_continuable"}});

        // 换引擎之前的旧格式日志：qa.get 的日志给读不成的原因（指向迁移命令），续问的说明同样是早先版本。
        const legacyId = newQaRecordId(new Date("2026-10-17T10:00:00Z"));
        const at = new Date().toISOString();
        const legacyLine = `${JSON.stringify({kind: "session_snapshot", seq: 1, at, profile: {key: "story-qa", version: "3"}, initial: {}, tools: []})}\n`;
        expect((await records.save({...fixed, id: legacyId}, legacyLine, {expectTurns: 0, expectChanges: 0})).saved).toBe(true);
        const legacyGot = await service.call("qa.get", {book: "fox", id: legacyId});
        if (!legacyGot.ok) throw new Error(legacyGot.error.message);
        expect(legacyGot.value.log).toEqual({ok: false, problem: LEGACY_LOG_PROBLEM});
        expect(legacyGot.value.continuable).toMatchObject({ok: false, reason: expect.stringContaining("早先版本")});
    });

    test("一问一条的旧记录（没有会话日志）：旁边即使有旧格式日志也不读、不提示迁移，迁移也报无日志，不会形成“照提示迁移、提示照旧”的死循环", async () => {
        const book = await openTestBook("qa-service-one-question");
        cleanups.push(() => book.close());
        const service = await setup(book, scriptedModel([]).models);
        const {generation} = await book.api.openBook("fox");
        const id = newQaRecordId(new Date("2026-10-01T10:00:00Z"));
        const at = new Date().toISOString();
        const qaDir = join(book.library, "fox", "qa");
        await mkdir(qaDir, {recursive: true});
        // 一问一条的形状：对话记录去掉 reply 与 logFrom，字段直接摊在记录上（qa.md 输出 15）。
        const dir = join(import.meta.dir, "..", "..", "tests", "fixtures", "legacy-qa-logs", "graph-structured");
        const recordFile = readdirSync(dir).find(name => name.endsWith(".json") && name !== "scenario.json")!;
        const fixture = JSON.parse(readFileSync(join(dir, recordFile), "utf8")) as {at: unknown; mode: string; turns: {reply?: unknown; logFrom?: unknown}[]};
        const {reply: _reply, logFrom: _logFrom, ...turn} = fixture.turns[0]!;
        await writeFile(join(qaDir, `${id}.json`), JSON.stringify({id, book: "fox", generation, at: fixture.at, mode: fixture.mode, ...turn}));
        await writeFile(join(qaDir, `${id}.session.jsonl`), `${JSON.stringify({kind: "session_snapshot", seq: 1, at, profile: {key: "story-qa", version: "1"}, initial: {}, tools: []})}\n`);

        const got = await service.call("qa.get", {book: "fox", id});
        if (!got.ok) throw new Error(got.error.message);
        expect(got.value.record).toMatchObject({turns: [{question: expect.any(String)}]});
        expect(got.value.log).toMatchObject({ok: false, problem: expect.stringContaining("没有会话日志")});
        expect(JSON.stringify(got.value.log)).not.toContain("qa migrate");
        expect(got.value.continuable).toMatchObject({ok: false, reason: expect.stringContaining("只能查看")});

        const report = await migrateQaLogs({library: book.api.library, apply: true});
        expect(report.books.flatMap(item => item.conversations)).toEqual([{id, status: "no-log"}]);
    });
});
