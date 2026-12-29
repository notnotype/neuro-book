/**
 * 日志存储（docs/specs/harness/session.md）：会话目录上的 JSONL 存储与内存存储。
 * 测试名里的编号是 Spec 的输出条目与验收场景。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {chmod, mkdir, readdir, readFile, rm, truncate, writeFile} from "node:fs/promises";
import {basename, dirname, join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {JsonValue, LogEvent, LogStore, SessionHeader} from "../api/index.js";
import {DirectorySyncError, nodeFiles, type FilePort} from "./files.js";
import {jsonProblem} from "./json.js";
import {createJsonlStore} from "./jsonl-store.js";
import {createMemoryStore} from "./memory-store.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-log");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let counter = 0;
const nextId = () => `s${(counter += 1)}`;
const header = (id: string): SessionHeader => ({format: 1, id, createdAt: 1_000, profile: "builtin.test", questions: "user"});

/** 一串合法的事件：session 事件没有父节点，path 事件接在上一条 path 事件下。 */
function eventsFrom(startSeq: number, specs: readonly {type: string; data?: unknown; scope?: "path" | "session"; kind?: "conv" | "ext" | "ctrl"; source?: string}[], parentOf: {last: string | null}): LogEvent[] {
    return specs.map((spec, index) => {
        const scope = spec.scope ?? "path";
        const seq = startSeq + index;
        const event: LogEvent = {
            id: `e${seq}`,
            seq,
            at: 2_000 + seq,
            parent: scope === "path" ? parentOf.last : null,
            scope,
            kind: spec.kind ?? "ctrl",
            type: spec.type,
            version: 1,
            source: spec.source ?? "kernel",
            data: spec.data ?? {},
        };
        if (scope === "path") parentOf.last = event.id;
        return event;
    });
}

/** 三个批：开轮、一条回复、收口。 */
function threeBatches(): LogEvent[][] {
    const parent = {last: null as string | null};
    return [
        eventsFrom(1, [{type: "runStarted", data: {runId: "r1", kind: "chat"}}, {type: "turnStarted", data: {turnId: "t1", inputId: null}}], parent),
        eventsFrom(3, [{type: "titleChanged", scope: "session", data: {title: "第一章", by: "user"}}], parent),
        eventsFrom(4, [{type: "turnEnded", data: {turnId: "t1", reason: "completed"}}, {type: "runEnded", data: {runId: "r1", reason: "completed"}}], parent),
    ];
}

/** 只有一条 sessionCreated 的第一批：不关心事件内容的用例拿它建会话。 */
const firstBatch = (): LogEvent[] => eventsFrom(1, [{type: "sessionCreated", data: {initial: {}}}], {last: null});

/** 第一批随会话头一起写下（输出 29），其余逐批追加；不给批时用 `firstBatch`。 */
async function writeSession(store: LogStore, id: string, batches: readonly LogEvent[][]): Promise<void> {
    const [first, ...rest] = batches.length === 0 ? [firstBatch()] : batches;
    const created = await store.create(header(id), first!);
    if (!created.ok) throw new Error(created.code);
    for (const batch of rest) expect(await store.append(created.value, batch)).toEqual({ok: true, value: undefined});
    await store.close(created.value);
}

const stores: [string, () => LogStore][] = [
    ["JSONL", () => createJsonlStore({root, now: () => 9_000})],
    ["内存", createMemoryStore],
];

describe.each(stores)("%s 存储", (_name, makeStore) => {
    test("输出 1、2、13：新建、追加、重开读回同样的事件；目录已存在得 session-exists", async () => {
        const store = makeStore();
        const id = nextId();
        const batches = threeBatches();
        await writeSession(store, id, batches);
        expect((await store.create(header(id), firstBatch())).ok ? "created" : "exists").toBe("exists");
        const opened = await store.open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.header).toEqual(header(id));
        expect(opened.value.events).toEqual(batches.flat());
        await store.close(opened.value);
    });

    test("输出 25、26：会话头的 owner 照写进索引；header 只读会话头，会话开着时也读得到；不在的得 session-not-found", async () => {
        const store = makeStore();
        const id = nextId();
        const owned: SessionHeader = {...header(id), owner: {plugin: "nbook.bots", id: "lyra"}};
        const created = await store.create(owned, firstBatch());
        if (!created.ok) throw new Error(created.code);
        expect(await store.header(id)).toEqual({ok: true, value: owned});
        const entry = await store.entry(id);
        expect(entry.ok && entry.value.owner).toEqual({plugin: "nbook.bots", id: "lyra"});
        await store.close(created.value);
        expect(await store.header(nextId())).toMatchObject({ok: false, code: "session-not-found"});
    });

    test("输出 11：同一会话不能同时打开两次；关闭后能再打开", async () => {
        const store = makeStore();
        const id = nextId();
        await writeSession(store, id, []);
        const first = await store.open(id);
        if (!first.ok) throw new Error(first.code);
        const second = await store.open(id);
        expect(second.ok ? "opened" : second.code).toBe("session-busy");
        await store.close(first.value);
        const third = await store.open(id);
        expect(third.ok).toBe(true);
        if (third.ok) await store.close(third.value);
    });

    test("输出 9：超过 16 KB 的字符串另存为大块内容，读回原样；相同内容只存一份", async () => {
        const store = makeStore();
        const id = nextId();
        const big = "长".repeat(6_000);
        const parent = {last: null as string | null};
        const batch = eventsFrom(1, [
            {type: "toolResult", kind: "conv", data: {callId: "c1", tool: "builtin.read", text: big, status: "ok"}},
            {type: "toolResult", kind: "conv", data: {callId: "c2", tool: "builtin.read", text: big, status: "ok", details: {copy: big}}},
        ], parent);
        await writeSession(store, id, [batch]);
        const opened = await store.open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.events).toEqual(batch);
        await store.close(opened.value);
    });

    test("输出 19：list 读索引，按最后活动时刻排，能按归档筛", async () => {
        const store = makeStore();
        const first = nextId();
        const second = nextId();
        await writeSession(store, first, threeBatches());
        const parent = {last: null as string | null};
        await writeSession(store, second, [eventsFrom(1, [{type: "archived", scope: "session", data: {archived: true}}], parent)]);
        const listed = await store.list();
        if (!listed.ok) throw new Error(`${listed.code} ${JSON.stringify(listed.detail)}`);
        const mine = listed.value.filter((entry) => entry.id === first || entry.id === second);
        expect(mine.map((entry) => [entry.id, entry.title, entry.turns, entry.archived])).toEqual([
            [first, "第一章", 1, false],
            [second, null, 0, true],
        ]);
        const archived = await store.list({archived: true});
        expect(archived.ok && archived.value.some((entry) => entry.id === first)).toBe(false);
    });

    test("session.md 输出 22：子会话的条目带调用方，fork 出来的带来源；花费与运行的收口随事件累计", async () => {
        const store = makeStore();
        const id = nextId();
        const caller = {kind: "session", id: "parent", callId: "c1", invocation: "inv-1"} as const;
        const usage = (cost: number | null) => ({input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost});
        const parent = {last: null as string | null};
        const batch = eventsFrom(1, [
            {type: "assistant", kind: "conv", data: {request: 1, content: [], toolCalls: [], stopReason: "stop", usage: usage(0.02)}},
            {type: "modelEnded", data: {request: 2, usage: usage(null)}},
            {type: "modelFailed", data: {request: 3, usage: usage(0.01)}},
            // 没有用量记录的不数。
            {type: "modelFailed", data: {request: 4, usage: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: false}}},
            {type: "runEnded", data: {runId: "r1", reason: "completed"}},
        ], parent);
        const created = await store.create({...header(id), caller, origin: {session: "source", entry: null}}, batch);
        if (!created.ok) throw new Error(created.code);
        await store.close(created.value);
        const listed = await store.list();
        const entry = listed.ok ? listed.value.find((item) => item.id === id) : undefined;
        expect(entry).toMatchObject({caller, origin: "source", runs: [{runId: "r1", reason: "completed", endedAt: 2_005}]});
        expect(entry?.spend?.unpriced).toBe(1);
        expect(entry?.spend?.cost).toBeCloseTo(0.03);
    });

    test("session.md 输出 22：运行的收口带交给调用方的一行（最后一条回复的首句，没有文字时取结构化结果），回复与收口不在一批也算；重开会话之后照样算", async () => {
        const store = makeStore();
        const id = nextId();
        const usage = {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0};
        const reply = (text: string) => ({type: "assistant", kind: "conv" as const, data: {request: 1, content: text === "" ? [] : [{kind: "text", text}], toolCalls: [], stopReason: "stop", usage}});
        const started = (runId: string) => ({type: "runStarted", data: {runId, kind: "chat"}});
        const ended = (runId: string, extra: Record<string, unknown> = {}) => ({type: "runEnded", data: {runId, reason: "completed", ...extra}});
        const parent = {last: null as string | null};
        // r1：回复与收口在两批里；回复那一批随会话头一起写下。
        const created = await store.create(header(id), eventsFrom(1, [started("r1"), reply("\n找到 4 处称谓前后不一致。细节如下")], parent));
        if (!created.ok) throw new Error(created.code);
        const append = async (handle: typeof created.value, batch: LogEvent[]) => expect(await store.append(handle, batch)).toEqual({ok: true, value: undefined});
        await append(created.value, eventsFrom(3, [ended("r1")], parent));
        // r2：没有回复。
        await append(created.value, eventsFrom(4, [started("r2"), {type: "runEnded", data: {runId: "r2", reason: "aborted"}}], parent));
        // r3：以收尾工具结束，最后一条回复没有文字：取结构化结果，不取中途那句旁白。
        await append(created.value, eventsFrom(6, [started("r3"), reply("我先看看第二章。"), reply(""), ended("r3", {reason: "finished", result: {via: "tool", tool: "yield", value: {title: "雨夜"}, valid: true}})], parent));
        // r4：最后一条回复没有文字、也没有结果：不带。
        await append(created.value, eventsFrom(10, [started("r4"), reply("先读一下。"), reply(""), ended("r4")], parent));
        // r5：回退到运行中途接着跑（runResumed）之前的回复不算。
        await append(created.value, eventsFrom(14, [started("r5"), reply("旧回复。"), {type: "runResumed", scope: "session", data: {runId: "r5"}}, ended("r5", {reason: "error"})], parent));
        // r6：回复写下之后关掉、重开，收口在重开之后；超长的按码点截短，不切开表情。
        await append(created.value, eventsFrom(18, [started("r6"), reply(`${"长".repeat(119)}😀${"长".repeat(100)}`)], parent));
        await store.close(created.value);
        const reopened = await store.open(id);
        if (!reopened.ok) throw new Error(reopened.code);
        await append(reopened.value, eventsFrom(20, [ended("r6")], parent));
        await store.close(reopened.value);
        const entry = await store.entry(id);
        if (!entry.ok) throw new Error(entry.code);
        expect(entry.value.runs!.map((run) => run.line)).toEqual(["找到 4 处称谓前后不一致。", undefined, '{"title":"雨夜"}', undefined, undefined, `${"长".repeat(119)}😀…`]);
        // 最后一条回复的 seq：r2 没有回复；r3、r4 取最后那条（没有文字也算回复）；r5 接着跑之前的不算；r6 跨批、跨重开。
        expect(entry.value.runs!.map((run) => run.seq)).toEqual([2, undefined, 8, 12, undefined, 19]);
    });

    test("session.md 输出 23：entry 只读一个会话的索引，与 list 的条目相同；没有的得 session-not-found", async () => {
        const store = makeStore();
        const id = nextId();
        await writeSession(store, id, threeBatches());
        const listed = await store.list();
        const fromList = listed.ok ? listed.value.find((item) => item.id === id) : undefined;
        expect(await store.entry(id)).toEqual({ok: true, value: fromList!});
        expect(await store.entry(nextId())).toMatchObject({ok: false, code: "session-not-found"});
        expect(await store.entry("../x")).toMatchObject({ok: false, code: "session-not-found"});
    });

    test("输出 19：后台会话的会话头带 background，列表条目跟着带、能按它筛", async () => {
        const store = makeStore();
        const front = nextId();
        const back = nextId();
        await writeSession(store, front, []);
        const created = await store.create({...header(back), background: true}, firstBatch());
        if (!created.ok) throw new Error(created.code);
        await store.close(created.value);
        const only = async (filter: {background: boolean}) => {
            const listed = await store.list(filter);
            if (!listed.ok) throw new Error(listed.code);
            return listed.value.filter((entry) => entry.id === front || entry.id === back).map((entry) => [entry.id, entry.background]);
        };
        expect(await only({background: true})).toEqual([[back, true]]);
        expect(await only({background: false})).toEqual([[front, false]]);
    });
});

describe("JSONL 存储的文件", () => {
    const store = () => createJsonlStore({root, now: () => 9_000});

    test("输出 2、3：每条事件一行，同批的行连续、带同一个批标记", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const lines = (await readFile(join(root, id, "session.jsonl"), "utf8")).trimEnd().split("\n").map((line) => JSON.parse(line));
        expect(lines[0]).toEqual(header(id));
        expect(lines.slice(1).map((line) => [line.seq, line.batch.n, line.batch.of])).toEqual([[1, 1, 2], [2, 2, 2], [3, 1, 1], [4, 1, 2], [5, 2, 2]]);
        expect(new Set(lines.slice(1, 3).map((line) => line.batch.id)).size).toBe(1);
    });

    test("输出 2、6：按块读时行跨块、批跨块都照样读回；尾部照样截下", async () => {
        const id = nextId();
        const batches = threeBatches();
        const big = "跨".repeat(7_000);
        batches.push(eventsFrom(6, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: big, status: "ok"}}], {last: batches.flat().filter((event) => event.scope === "path").at(-1)!.id}));
        await writeSession(store(), id, batches);
        const tiny = createJsonlStore({root, now: () => 9_000, readChunkBytes: 7});
        const opened = await tiny.open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.events).toEqual(batches.flat());
        await tiny.close(opened.value);
        const path = join(root, id, "session.jsonl");
        const full = await readFile(path);
        await truncate(path, full.length - 5);
        const cut = await tiny.open(id);
        if (!cut.ok) throw new Error(cut.code);
        expect(cut.value.events).toEqual(batches.slice(0, 3).flat());
        expect(cut.value.notices[0]).toMatchObject({code: "log-tail-truncated"});
        await tiny.close(cut.value);
    });

    test("输出 9：大块内容在 blobs/ 下按哈希存，日志里只留引用", async () => {
        const id = nextId();
        const big = "x".repeat(16 * 1024 + 1);
        const parent = {last: null as string | null};
        await writeSession(store(), id, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: big, status: "ok"}}], parent)]);
        const line = JSON.parse((await readFile(join(root, id, "session.jsonl"), "utf8")).trimEnd().split("\n")[1]!);
        expect(line.data.text).toEqual({$blob: expect.stringMatching(/^[0-9a-f]{64}$/u), size: big.length});
        expect(await readFile(join(root, id, "blobs", line.data.text.$blob), "utf8")).toBe(big);
        // 刚好 16 KB 的不另存。
        const exact = nextId();
        await writeSession(store(), exact, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: "y".repeat(16 * 1024), status: "ok"}}], {last: null})]);
        expect(await readdir(join(root, exact, "blobs"))).toEqual([]);
    });

    test("输出 7：大块内容缺失、被改动或引用的长度不符得 log-corrupt", async () => {
        const id = nextId();
        await writeSession(store(), id, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: "z".repeat(20_000), status: "ok"}}], {last: null})]);
        const [hash] = await readdir(join(root, id, "blobs"));
        await writeFile(join(root, id, "blobs", hash!), "被改过");
        const opened = await store().open(id);
        expect(opened.ok ? "opened" : opened.code).toBe("log-corrupt");

        const sized = nextId();
        await writeSession(store(), sized, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: "z".repeat(20_000), status: "ok"}}], {last: null})]);
        const log = join(root, sized, "session.jsonl");
        await writeFile(log, (await readFile(log, "utf8")).replace('"size":20000', '"size":20001'));
        const resized = await store().open(sized);
        expect(resized.ok ? "opened" : resized.code).toBe("log-corrupt");
    });

    test("场景 1、输出 6：最后一批截在任何一个字节处，打开都丢掉这一批、另存截下的字节，之后能接着写", async () => {
        const id = nextId();
        const batches = threeBatches();
        await writeSession(store(), id, batches);
        const full = await readFile(join(root, id, "session.jsonl"));
        const lastBatchStart = full.length - Buffer.byteLength(`${full.toString("utf8").trimEnd().split("\n").slice(-2).join("\n")}\n`);
        for (let cut = lastBatchStart + 1; cut < full.length; cut += 1) {
            const copy = nextId();
            await mkdir(join(root, copy, "blobs"), {recursive: true});
            await writeFile(join(root, copy, "session.jsonl"), Buffer.concat([Buffer.from(`${JSON.stringify(header(copy))}\n`), full.subarray(full.indexOf(0x0a) + 1, cut)]));
            const headerShift = Buffer.byteLength(`${JSON.stringify(header(copy))}\n`) - (full.indexOf(0x0a) + 1);
            const opened = await store().open(copy);
            if (!opened.ok) throw new Error(`cut at ${cut}: ${opened.code}`);
            expect(opened.value.events).toEqual(batches.slice(0, 2).flat());
            expect(opened.value.notices[0]).toEqual({code: "log-tail-truncated", detail: {bytes: cut - lastBatchStart, savedAs: "session.jsonl.tail-9000"}});
            expect(await readFile(join(root, copy, "session.jsonl.tail-9000"))).toEqual(full.subarray(lastBatchStart, cut));
            expect((await readFile(join(root, copy, "session.jsonl"))).length).toBe(lastBatchStart + headerShift);
            expect(await store().append(opened.value, batches[2]!)).toEqual({ok: true, value: undefined});
            await store().close(opened.value);
            const reopened = await store().open(copy);
            expect(reopened.ok && reopened.value.events).toEqual(batches.flat());
            if (reopened.ok) await store().close(reopened.value);
        }
    });

    test("输出 6：末尾一整行不是合法 JSON，或不完整的批后面还有行，得 log-corrupt", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const path = join(root, id, "session.jsonl");
        const original = await readFile(path, "utf8");
        await writeFile(path, `${original}{not json}\n`);
        expect(await store().open(id).then((result) => (result.ok ? "opened" : result.code))).toBe("log-corrupt");
        // 去掉第一批的第二行：中间出现不完整的批。
        const lines = original.trimEnd().split("\n");
        await writeFile(path, `${[lines[0], lines[1], ...lines.slice(3)].join("\n")}\n`);
        expect(await store().open(id).then((result) => (result.ok ? "opened" : result.code))).toBe("log-corrupt");
    });

    test("输出 7、8：校验不过得 log-corrupt，不认识的格式得 needs-migration，文件都不改", async () => {
        const cases: [string, (lines: Record<string, unknown>[]) => void, string][] = [
            ["重复的事件 id", (lines) => (lines[2]!.id = lines[1]!.id), "log-corrupt"],
            ["seq 不递增", (lines) => (lines[2]!.seq = 1), "log-corrupt"],
            ["不认识的内核事件", (lines) => (lines[1]!.type = "runStartd"), "log-corrupt"],
            ["内核事件不是内核写的", (lines) => (lines[1]!.source = "nbook.x"), "log-corrupt"],
            ["扩展事件不是拥有者写的", (lines) => Object.assign(lines[1]!, {type: "nbook.a/x", kind: "ext", source: "nbook.b"}), "log-corrupt"],
            ["父节点没有先出现", (lines) => (lines[2]!.parent = "nowhere"), "log-corrupt"],
            ["格式版本", (lines) => (lines[0]!.format = 2), "needs-migration"],
        ];
        for (const [label, mutate, code] of cases) {
            const id = nextId();
            await writeSession(store(), id, threeBatches());
            const path = join(root, id, "session.jsonl");
            const lines = (await readFile(path, "utf8")).trimEnd().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
            mutate(lines);
            const text = `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
            await writeFile(path, text);
            const opened = await store().open(id);
            expect([label, opened.ok ? "opened" : opened.code]).toEqual([label, code]);
            expect(await readFile(path, "utf8")).toBe(text);
        }
    });

    test("输出 12：写失败后句柄损坏、之后的写都得 log-broken；关闭释放锁；重开以文件为准", async () => {
        const id = nextId();
        const batches = threeBatches();
        let failNextWrite = false;
        const failing: FilePort = {
            ...nodeFiles,
            async openAppend(path) {
                const file = await nodeFiles.openAppend(path);
                return {
                    ...file,
                    async write(data, position) {
                        if (failNextWrite) throw Object.assign(new Error("ENOSPC: no space left on device"), {code: "ENOSPC"});
                        await file.write(data, position);
                    },
                };
            },
        };
        const broken = createJsonlStore({root, files: failing});
        const created = await broken.create(header(id), batches[0]!);
        if (!created.ok) throw new Error(created.code);
        failNextWrite = true;
        expect(await broken.append(created.value, batches[1]!)).toMatchObject({ok: false, code: "log-broken"});
        failNextWrite = false;
        expect(await broken.append(created.value, batches[1]!)).toMatchObject({ok: false, code: "log-broken"});
        expect(created.value.broken).toBe(true);
        await broken.close(created.value);
        const reopened = await store().open(id);
        expect(reopened.ok && reopened.value.events).toEqual(batches[0]);
        if (reopened.ok) await store().close(reopened.value);
    });

    /** 只在第一次写 session.jsonl 时改由 `fail` 处理的文件操作，其余照常：输出 29 的三个注入点。 */
    function failingLogWrite(fail: (path: string, data: Uint8Array) => Promise<void>): FilePort {
        let armed = true;
        return {
            ...nodeFiles,
            async writeAtomic(path, data, options) {
                if (armed && basename(path) === "session.jsonl") {
                    armed = false;
                    return fail(path, data);
                }
                return nodeFiles.writeAtomic(path, data, options);
            },
        };
    }
    // 进程在写临时文件时被杀：临时文件只写了一半、留在目录里，没有改名。
    const midway = async (path: string, data: Uint8Array) => {
        await writeFile(join(dirname(path), ".killed-midway.tmp"), data.subarray(0, data.length >> 1));
        throw Object.assign(new Error("ENOSPC: no space left on device"), {code: "ENOSPC"});
    };
    // 临时文件写完并同步，改名之前失败。
    const beforeRename = async (path: string, data: Uint8Array) => {
        await writeFile(join(dirname(path), ".before-rename.tmp"), data);
        throw Object.assign(new Error("EIO: i/o error"), {code: "EIO"});
    };
    // 改名已做，同步所在目录失败。
    const afterRename = async (path: string, data: Uint8Array) => {
        await nodeFiles.writeAtomic(path, data, {sync: false});
        throw new DirectorySyncError(dirname(path), Object.assign(new Error("EIO: i/o error"), {code: "EIO"}));
    };

    test("输出 29、验收 7：新建在写临时文件中途、改名之前失败：得 storage-failed，日志不在；同一个 id 再建成功、第一批完整", async () => {
        for (const [label, fail] of [["写临时文件中途", midway], ["改名之前", beforeRename]] as const) {
            const id = nextId();
            const batch = threeBatches()[0]!;
            const failed = await createJsonlStore({root, files: failingLogWrite(fail)}).create(header(id), batch);
            expect([label, failed.ok ? "created" : failed.code]).toEqual([label, "storage-failed"]);
            expect([label, (await readdir(join(root, id))).includes("session.jsonl")]).toEqual([label, false]);
            expect([label, await store().header(id)]).toMatchObject([label, {ok: false, code: "session-not-found"}]);
            expect([label, await store().open(id)]).toMatchObject([label, {ok: false, code: "session-not-found"}]);
            const again = await store().create(header(id), batch);
            if (!again.ok) throw new Error(`${label}: ${again.code}`);
            expect(again.value.events).toEqual(batch);
            await store().close(again.value);
            const opened = await store().open(id);
            expect([label, opened.ok && opened.value.events]).toEqual([label, batch]);
            if (opened.ok) await store().close(opened.value);
        }
    });

    test("输出 29、已知限制：新建时改名之后同步目录失败得 log-broken、放锁；文件留着，打开以文件为准，再建得 session-exists", async () => {
        const id = nextId();
        const batch = threeBatches()[0]!;
        expect(await createJsonlStore({root, files: failingLogWrite(afterRename)}).create(header(id), batch)).toMatchObject({ok: false, code: "log-broken"});
        const opened = await store().open(id);
        expect(opened.ok && opened.value.events).toEqual(batch);
        if (opened.ok) await store().close(opened.value);
        expect(await store().create(header(id), batch)).toMatchObject({ok: false, code: "session-exists"});
    });

    test("输出 29：日志文件一出现在盘上就已带着完整的第一批，中间没有只有会话头的时刻", async () => {
        const id = nextId();
        const batch = threeBatches()[0]!;
        // 日志第一次出现在目录里那一刻的内容：进程若在这之后、create 交回之前被杀，盘上留下的就是它。
        const seen: string[] = [];
        const watching: FilePort = {
            ...nodeFiles,
            async writeAtomic(path, data, options) {
                await nodeFiles.writeAtomic(path, data, options);
                if (seen.length === 0 && basename(path) === "session.jsonl") seen.push(await readFile(path, "utf8"));
            },
        };
        const created = await createJsonlStore({root, files: watching}).create(header(id), batch);
        if (!created.ok) throw new Error(created.code);
        await store().close(created.value);
        expect(seen).toEqual([await readFile(join(root, id, "session.jsonl"), "utf8")]);
        const lines = (seen[0] ?? "").trimEnd().split("\n");
        expect(lines.length).toBe(1 + batch.length);
    });

    test("输出 29：临时文件改名失败时删掉临时文件，不算改名之后的失败", async () => {
        const directory = join(root, nextId());
        // 目标是一个非空目录：改名必然失败。
        await mkdir(join(directory, "target", "inner"), {recursive: true});
        const error = await nodeFiles.writeAtomic(join(directory, "target"), new TextEncoder().encode("x"), {sync: true}).then(() => null, (reason: unknown) => reason);
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(DirectorySyncError);
        expect(await readdir(directory)).toEqual(["target"]);
    });

    // 会话目录可写、可进入，但不可读：改名能做，以只读打开目录去同步得 EACCES。root 不受权限限制，Windows 不同步目录。
    test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("输出 29、已知限制：真实的目录同步失败：新建得 log-broken、放锁，日志已带着完整的第一批", async () => {
        const id = nextId();
        const batch = threeBatches()[0]!;
        const directory = join(root, id);
        // 写日志之前才收走读权限：前面的步骤（列目录清残留、写 owner）照常；日志的写入走真实的 nodeFiles.writeAtomic。
        const files: FilePort = {
            ...nodeFiles,
            async writeAtomic(path, data, options) {
                if (basename(path) === "session.jsonl") await chmod(directory, 0o300);
                return nodeFiles.writeAtomic(path, data, options);
            },
        };
        try {
            expect(await createJsonlStore({root, files}).create(header(id), batch)).toMatchObject({ok: false, code: "log-broken"});
        } finally {
            await chmod(directory, 0o700);
        }
        expect(await readdir(directory)).not.toContainEqual(expect.stringMatching(/\.tmp$/u));
        const opened = await store().open(id);
        expect(opened.ok && opened.value.events).toEqual(batch);
        if (opened.ok) await store().close(opened.value);
    });

    test("输出 29：第一批折不进索引（公开类型放得过、内容不合事件约定）时在动文件之前抛出：不留日志、不占锁，同一个 id 照常新建", async () => {
        const id = nextId();
        // assistant 没有 content：编码照常，算索引里的回复首句时抛错。
        const unfoldable = eventsFrom(1, [{type: "assistant", kind: "conv", data: {}}], {last: null});
        await expect(store().create(header(id), unfoldable)).rejects.toThrow();
        expect(await store().header(id)).toMatchObject({ok: false, code: "session-not-found"});
        const created = await store().create(header(id), firstBatch());
        if (!created.ok) throw new Error(created.code);
        await store().close(created.value);
    });

    test("输出 29：被杀的新建留在会话目录与 blobs/ 里的临时文件，下次持锁新建时删掉；别的文件不动", async () => {
        const fresh = nextId();
        const [headerOnly] = await incompleteLogs();
        for (const id of [fresh, headerOnly!]) {
            const directory = join(root, id);
            await mkdir(join(directory, "blobs"), {recursive: true});
            // 进程在改名之前被杀时留下的：日志与大块内容的临时文件（`.<pid>.<序号>.tmp`）。
            await writeFile(join(directory, ".4242.2.tmp"), "会话头与第一批");
            await writeFile(join(directory, "blobs", ".4242.1.tmp"), "大块内容的一半");
            await writeFile(join(directory, "notes.tmp"), "不是存储写的");
            await writeFile(join(directory, ".draft.tmp"), "不是存储写的");
            const created = await store().create({...header(id), createdAt: 2_000}, firstBatch(), {replaces: header(id)});
            if (!created.ok) throw new Error(`${id}: ${created.code}`);
            await store().close(created.value);
            expect([id, (await readdir(directory)).filter((name) => name.endsWith(".tmp")).sort()]).toEqual([id, [".draft.tmp", "notes.tmp"]]);
            expect([id, await readdir(join(directory, "blobs"))]).toEqual([id, []]);
        }
    });

    test("输出 1、30、31：inspect 只读看已有的日志：不在、只有会话头、完整；读不懂、第一批的大块内容缺失得与打开相同的码；别处持锁也读，不改文件", async () => {
        expect(await store().inspect("a/b")).toEqual({ok: false, code: "invalid-session-id"});
        expect(await store().inspect(nextId())).toEqual({ok: false, code: "session-not-found"});
        for (const id of await incompleteLogs()) {
            const before = await directoryContents(id);
            expect(await store().inspect(id)).toEqual({ok: true, value: {header: header(id), complete: false}});
            expect(await directoryContents(id)).toEqual(before);
        }
        const complete = nextId();
        await writeSession(store(), complete, threeBatches());
        const held = await store().open(complete);
        if (!held.ok) throw new Error(held.code);
        expect(await store().inspect(complete)).toEqual({ok: true, value: {header: header(complete), complete: true}});
        await store().close(held.value);

        const big = nextId();
        await writeSession(store(), big, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: "z".repeat(20_000), status: "ok"}}], {last: null})]);
        const [hash] = await readdir(join(root, big, "blobs"));
        await rm(join(root, big, "blobs", hash!));
        expect(await store().inspect(big)).toMatchObject({ok: false, code: "log-corrupt"});
        expect(await store().open(big)).toMatchObject({ok: false, code: "log-corrupt"});

        const badLine = nextId();
        await writeSession(store(), badLine, threeBatches());
        const path = join(root, badLine, "session.jsonl");
        const [headerLine] = (await readFile(path, "utf8")).split("\n");
        await writeFile(path, `${headerLine!}\n{not json\n`);
        expect(await store().inspect(badLine)).toMatchObject({ok: false, code: "log-corrupt"});
        await writeFile(path, `${JSON.stringify({...JSON.parse(headerLine!), format: 2})}\n`);
        expect(await store().inspect(badLine)).toMatchObject({ok: false, code: "needs-migration"});
        // 新建撞到读不懂的已有日志仍得 session-exists、不覆盖（输出 1）。
        expect(await store().create(header(badLine), firstBatch())).toMatchObject({ok: false, code: "session-exists"});
    });

    test("输出 30、31：inspect 只看第一批：第一批完整、后面一批有坏行时交 complete: true，打开得 log-corrupt", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const path = join(root, id, "session.jsonl");
        const lines = (await readFile(path, "utf8")).split("\n");
        // 会话头一行、第一批两行；坏行插在第二批之前，与第一批落在同一个读块里。
        await writeFile(path, [...lines.slice(0, 3), "{not json", ...lines.slice(3)].join("\n"));
        expect(await store().inspect(id)).toEqual({ok: true, value: {header: header(id), complete: true}});
        expect(await store().open(id)).toMatchObject({ok: false, code: "log-corrupt"});
    });

    // 大块内容的文件不可读（EACCES）：root 不受权限限制，Windows 的 chmod 不收读权限。
    test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("输出 1、31：第一批的大块内容读不了时，同 id 新建仍得 session-exists、文件不动；inspect 与打开读文件出错，同得 storage-failed", async () => {
        const id = nextId();
        await writeSession(store(), id, [eventsFrom(1, [{type: "toolResult", kind: "conv", data: {callId: "c", tool: "t", text: "z".repeat(20_000), status: "ok"}}], {last: null})]);
        const blobs = join(root, id, "blobs");
        const names = await readdir(blobs);
        expect(names.length).toBeGreaterThan(0);
        const log = join(root, id, "session.jsonl");
        const before = await readFile(log, "utf8");
        for (const name of names) await chmod(join(blobs, name), 0o000);
        try {
            // 新建只要知道已有完整的第一批，不读大块内容（输出 1）。
            expect(await store().create(header(id), firstBatch())).toMatchObject({ok: false, code: "session-exists"});
            expect(await store().inspect(id)).toMatchObject({ok: false, code: "storage-failed"});
            expect(await store().open(id)).toMatchObject({ok: false, code: "storage-failed"});
        } finally {
            for (const name of names) await chmod(join(blobs, name), 0o644);
        }
        expect(await readFile(log, "utf8")).toBe(before);
        expect(await readdir(blobs)).toEqual(names);
    });

    test("输出 1、30：新建与 inspect 看已有的日志只读到判断得出为止：会话头不认识、第一批读不懂时不往后读，完整的读完第一批就停", async () => {
        const chunk = 256;
        // 读日志读到的最远位置：只看 session.jsonl。
        let farthest = 0;
        const files: FilePort = {
            ...nodeFiles,
            async openRead(path) {
                const file = await nodeFiles.openRead(path);
                if (file === null || basename(path) !== "session.jsonl") return file;
                return {size: file.size, close: () => file.close(), read: async (buffer, position) => {
                    const read = await file.read(buffer, position);
                    farthest = Math.max(farthest, position + read);
                    return read;
                }};
            },
        };
        const counting = createJsonlStore({root, files, readChunkBytes: chunk});
        // 第一批之后跟着几十 KB 的批：读完第一批就能判断，后面的不该读。
        const parent = {last: null as string | null};
        const later = Array.from({length: 40}, (_, index) => eventsFrom(2 + index, [{type: "titleChanged", scope: "session", data: {title: "长".repeat(400), by: "user"}}], parent));
        const id = nextId();
        await writeSession(store(), id, [firstBatch(), ...later]);
        const path = join(root, id, "session.jsonl");
        const text = await readFile(path, "utf8");
        const lines = text.split("\n");
        const firstBatchEnd = Buffer.byteLength(`${lines[0]!}\n${lines[1]!}\n`);
        expect(Buffer.byteLength(text)).toBeGreaterThan(firstBatchEnd + 10 * chunk);

        for (const [label, content, within] of [
            ["完整", text, firstBatchEnd + chunk],
            ["会话头不认识", [JSON.stringify({...JSON.parse(lines[0]!), format: 2}), ...lines.slice(1)].join("\n"), Buffer.byteLength(lines[0]!) + chunk + 16],
            ["第一批读不懂", [lines[0]!, "{not json", ...lines.slice(2)].join("\n"), Buffer.byteLength(`${lines[0]!}\n{not json\n`) + chunk],
        ] as const) {
            await writeFile(path, content);
            farthest = 0;
            await counting.inspect(id);
            expect([label, "inspect", farthest <= within]).toEqual([label, "inspect", true]);
            farthest = 0;
            expect(await counting.create(header(id), firstBatch())).toMatchObject({ok: false, code: "session-exists"});
            expect([label, "create", farthest <= within]).toEqual([label, "create", true]);
        }
    });

    /** 两份存量日志：只有会话头的，与第一批只写了一行（两行的批）的。没有索引、owner 与截下的尾部。 */
    async function incompleteLogs(): Promise<string[]> {
        const headerOnly = nextId();
        const half = nextId();
        await mkdir(join(root, headerOnly), {recursive: true});
        await writeFile(join(root, headerOnly, "session.jsonl"), `${JSON.stringify(header(headerOnly))}\n`);
        const [first] = threeBatches()[0]!;
        await mkdir(join(root, half), {recursive: true});
        await writeFile(join(root, half, "session.jsonl"), `${JSON.stringify(header(half))}\n${JSON.stringify({...first, batch: {id: first!.id, n: 1, of: 2}})}\n`);
        return [headerOnly, half];
    }
    /** 会话目录里除了锁文件之外的全部文件与内容：锁文件第一次取锁时建出来、之后不删（会话目录一节）。 */
    async function directoryContents(id: string): Promise<[string, string][]> {
        const names = (await readdir(join(root, id))).filter((name) => name !== "session.lock").sort();
        return Promise.all(names.map(async (name): Promise<[string, string]> => [name, await readFile(join(root, id, name), "utf8")]));
    }
    /** `session-incomplete` 带着已有的会话头（输出 30）。 */
    const incompleteWith = (id: string) => ({ok: false as const, code: "session-incomplete" as const, detail: {header: header(id) as unknown as JsonValue}});
    const holdLock = (id: string) => Bun.spawn(["bun", join(import.meta.dir, "../../../tests/kernel/fixtures/hold-session.ts"), root, id, "lock"], {stdout: "pipe", stderr: "inherit"});

    test("输出 30、验收 8：只有会话头、第一批写了一半的日志：open 得 session-incomplete，带会话头；文件一个字节不改，锁已放", async () => {
        for (const id of await incompleteLogs()) {
            const before = await directoryContents(id);
            expect(await store().open(id)).toEqual(incompleteWith(id));
            expect(await directoryContents(id)).toEqual(before);
            // 锁已放：同一进程再开仍得 session-incomplete（不是 session-busy），另一个进程也取得到锁。
            expect(await store().open(id)).toMatchObject({ok: false, code: "session-incomplete"});
            const child = holdLock(id);
            try {
                const {value} = await child.stdout.getReader().read();
                expect(new TextDecoder().decode(value).trim()).toBe("held");
            } finally {
                child.kill(9);
                await child.exited;
            }
            expect(await store().header(id)).toEqual({ok: true, value: header(id)});
        }
    });

    test("输出 30、验收 8：只有会话头时新建：不带 replaces 或会话头对不上得 session-incomplete、锁被占得 session-busy，文件都不变；对上了整个换成这次的第一批", async () => {
        for (const id of await incompleteLogs()) {
            const path = join(root, id, "session.jsonl");
            const before = await readFile(path, "utf8");
            const batch = firstBatch();
            expect(await store().create(header(id), batch)).toEqual(incompleteWith(id));
            expect(await store().create(header(id), batch, {replaces: {...header(id), profile: "builtin.other"}})).toEqual(incompleteWith(id));
            const lock = nodeFiles.lock(join(root, id, "session.lock"));
            if (lock === null) throw new Error("lock is taken");
            try {
                expect(await store().create(header(id), batch, {replaces: header(id)})).toMatchObject({ok: false, code: "session-busy"});
            } finally {
                lock.release();
            }
            expect(await readFile(path, "utf8")).toBe(before);
            const replaced = await store().create({...header(id), createdAt: 2_000}, batch, {replaces: header(id)});
            if (!replaced.ok) throw new Error(replaced.code);
            expect(replaced.value.events).toEqual(batch);
            await store().close(replaced.value);
            const opened = await store().open(id);
            expect(opened.ok && [opened.value.header.createdAt, opened.value.events]).toEqual([2_000, batch]);
            if (opened.ok) await store().close(opened.value);
            // 补好之后再拿旧会话头来换：已经是完整的会话。
            expect(await store().create(header(id), batch, {replaces: header(id)})).toMatchObject({ok: false, code: "session-exists"});
        }
    });

    test("输出 29、30：两个进程同时新建同一个 id，恰好一个建成；同时补同一份只有会话头的日志，恰好一个补上；第一批是建成的那个写的", async () => {
        const fixture = join(import.meta.dir, "../../../tests/kernel/fixtures/create-session.ts");
        const race = async (id: string, extra: readonly string[]) => {
            const children = [0, 1].map(() => Bun.spawn(["bun", fixture, root, id, ...extra], {stdout: "pipe", stderr: "inherit"}));
            try {
                return await Promise.all(children.map(async (child) => (await new Response(child.stdout).text()).trim()));
            } finally {
                for (const child of children) child.kill(9);
                await Promise.all(children.map((child) => child.exited));
            }
        };
        const fresh = nextId();
        const [headerOnly] = await incompleteLogs();
        for (const [id, extra] of [[fresh, []], [headerOnly!, ["replace"]]] as const) {
            const outputs = await race(id, extra);
            const winners = outputs.filter((output) => output.startsWith("created "));
            expect([id, winners.length]).toEqual([id, 1]);
            expect(outputs.filter((output) => !output.startsWith("created ")).map((output) => ["session-exists", "session-busy"].includes(output))).toEqual([true]);
            const opened = await store().open(id);
            if (!opened.ok) throw new Error(`${id}: ${opened.code}`);
            expect(opened.value.events.map((event) => [event.type, (event.data as {initial: {by: number}}).initial.by])).toEqual([["sessionCreated", Number(winners[0]!.split(" ")[1])]]);
            await store().close(opened.value);
        }
    });

    test("输出 26：header 只读第一行：不截尾部、不改文件；第一行读不懂得 log-corrupt，格式不认识得 needs-migration", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const path = join(root, id, "session.jsonl");
        const text = `${await readFile(path, "utf8")}{"half":`;
        await writeFile(path, text);
        expect(await store().header(id)).toEqual({ok: true, value: header(id)});
        expect(await readFile(path, "utf8")).toBe(text);
        const lines = text.split("\n");
        await writeFile(path, [JSON.stringify({...JSON.parse(lines[0]!), format: 2}), ...lines.slice(1)].join("\n"));
        expect(await store().header(id)).toMatchObject({ok: false, code: "needs-migration"});
        await writeFile(path, ["{not json", ...lines.slice(1)].join("\n"));
        expect(await store().header(id)).toMatchObject({ok: false, code: "log-corrupt"});
        await writeFile(path, JSON.stringify({...JSON.parse(lines[0]!), owner: {plugin: "nbook.bots", id: "a/b"}}));
        expect(await store().header(id)).toMatchObject({ok: false, code: "log-corrupt"});
    });

    test("输出 1：建会话在拿到锁之后再查一次日志：先查时还没有、拿锁前别人已经建好又关了，得 session-exists，不覆盖", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const path = join(root, id, "session.jsonl");
        const before = await readFile(path, "utf8");
        let raced = false;
        const files: FilePort = {
            ...nodeFiles,
            // 第一次查日志在不在时，别人还没写下：等于“查过之后、拿锁之前别人建好又关了”。
            async openRead(target) {
                if (!raced && target === path) {
                    raced = true;
                    return null;
                }
                return nodeFiles.openRead(target);
            },
        };
        expect(await createJsonlStore({root, files}).create(header(id), firstBatch())).toMatchObject({ok: false, code: "session-exists"});
        expect(raced).toBe(true);
        expect(await readFile(path, "utf8")).toBe(before);
    });

    test("场景 3、输出 26：别的进程持有会话时 header 照样读得到", async () => {
        const id = nextId();
        await writeSession(store(), id, []);
        const child = Bun.spawn(["bun", join(import.meta.dir, "../../../tests/kernel/fixtures/hold-session.ts"), root, id], {stdout: "pipe", stderr: "inherit"});
        try {
            const {value} = await child.stdout.getReader().read();
            expect(new TextDecoder().decode(value).trim()).toBe("held");
            expect(await store().header(id)).toEqual({ok: true, value: header(id)});
        } finally {
            child.kill(9);
            await child.exited;
        }
    });

    test("输出 12：同步到盘失败时这一批的结果不确定，重开以文件为准", async () => {
        const id = nextId();
        const batches = threeBatches();
        let failSync = false;
        const failing: FilePort = {
            ...nodeFiles,
            async openAppend(path) {
                const file = await nodeFiles.openAppend(path);
                return {
                    ...file,
                    async sync() {
                        if (failSync) throw Object.assign(new Error("EIO: i/o error"), {code: "EIO"});
                        await file.sync();
                    },
                };
            },
        };
        const flaky = createJsonlStore({root, files: failing});
        const created = await flaky.create(header(id), batches[0]!);
        if (!created.ok) throw new Error(created.code);
        failSync = true;
        expect(await flaky.append(created.value, batches[1]!)).toMatchObject({ok: false, code: "log-broken"});
        await flaky.close(created.value);
        // 写已经进了文件、只是没确认同步：重开时它在文件里，就算已提交。
        const reopened = await store().open(id);
        expect(reopened.ok && reopened.value.events).toEqual(batches.slice(0, 2).flat());
        if (reopened.ok) await store().close(reopened.value);
    });

    test("输出 19：索引与日志对不上时打开会重建，并留下通知", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        await truncate(join(root, id, "index.json"), 0);
        const opened = await store().open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.notices).toEqual([{code: "index-rebuilt", detail: {from: -1, to: 5}}]);
        expect(JSON.parse(await readFile(join(root, id, "index.json"), "utf8"))).toMatchObject({title: "第一章", throughSeq: 5});
        await store().close(opened.value);
    });

    test("输出 19：加 background 之前写下的索引没有这个字段，不打开也列得出来、算前台", async () => {
        const id = nextId();
        await writeSession(store(), id, []);
        const path = join(root, id, "index.json");
        const {background: _dropped, ...old} = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
        await writeFile(path, JSON.stringify(old));
        const listed = await store().list({background: false});
        expect(listed.ok && listed.value.filter((entry) => entry.id === id).map((entry) => entry.background)).toEqual([false]);
    });

    test("输出 19：加 description 之前写下的索引没有这个字段，不打开也列得出来、读作 null", async () => {
        const id = nextId();
        await writeSession(store(), id, []);
        const path = join(root, id, "index.json");
        const {description: _dropped, ...old} = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
        await writeFile(path, JSON.stringify(old));
        const listed = await store().list();
        expect(listed.ok && listed.value.filter((entry) => entry.id === id).map((entry) => entry.description)).toEqual([null]);
    });

    test("输出 19：索引与会话头对不上时（旧索引、后台会话）打开时按日志重建、从会话头读回", async () => {
        const id = nextId();
        const created = await store().create({...header(id), background: true}, firstBatch());
        if (!created.ok) throw new Error(created.code);
        await store().close(created.value);
        const path = join(root, id, "index.json");
        const {background: _dropped, ...old} = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
        await writeFile(path, JSON.stringify(old));
        const opened = await store().open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.notices.map((notice) => notice.code)).toEqual(["index-rebuilt"]);
        expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({background: true});
        await store().close(opened.value);
    });

    test("session.md 输出 22：加花费与运行之前写下的索引读作没有，打开时按日志补上", async () => {
        const id = nextId();
        await writeSession(store(), id, threeBatches());
        const path = join(root, id, "index.json");
        const {spend: _spend, runs: _runs, ...old} = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
        await writeFile(path, JSON.stringify(old));
        const listed = await store().list();
        expect(listed.ok && listed.value.filter((entry) => entry.id === id).map((entry) => [entry.spend, entry.runs])).toEqual([[undefined, undefined]]);
        const opened = await store().open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.notices.map((notice) => notice.code)).toEqual(["index-rebuilt"]);
        expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({spend: {cost: 0, unpriced: 0}, runs: [{runId: "r1", reason: "completed"}]});
        await store().close(opened.value);
    });

    test("session.md 输出 22：加回复首句之前写下的索引，运行的收口没有 line；打开时按日志补上", async () => {
        const id = nextId();
        const parent = {last: null as string | null};
        const usage = {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0};
        await writeSession(store(), id, [eventsFrom(1, [{type: "runStarted", data: {runId: "r1", kind: "chat"}}, {type: "assistant", kind: "conv", data: {request: 1, content: [{kind: "text", text: "改好了。"}], toolCalls: [], stopReason: "stop", usage}}, {type: "runEnded", data: {runId: "r1", reason: "completed"}}], parent)]);
        const path = join(root, id, "index.json");
        const stored = JSON.parse(await readFile(path, "utf8")) as {runs: {line?: string}[]};
        await writeFile(path, JSON.stringify({...stored, runs: stored.runs.map(({line: _line, ...run}) => run)}));
        const opened = await store().open(id);
        if (!opened.ok) throw new Error(opened.code);
        expect(opened.value.notices.map((notice) => notice.code)).toEqual(["index-rebuilt"]);
        expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({runs: [{runId: "r1", line: "改好了。"}]});
        await store().close(opened.value);
    });

    test("session.md 输出 22：加回复 seq 之前写下的索引读作没有 seq，不算读不懂；打开时按日志补上", async () => {
        const id = nextId();
        const parent = {last: null as string | null};
        const usage = {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0};
        await writeSession(store(), id, [eventsFrom(1, [{type: "runStarted", data: {runId: "r1", kind: "chat"}}, {type: "assistant", kind: "conv", data: {request: 1, content: [{kind: "text", text: "改好了。"}], toolCalls: [], stopReason: "stop", usage}}, {type: "runEnded", data: {runId: "r1", reason: "completed"}}], parent)]);
        const path = join(root, id, "index.json");
        const stored = JSON.parse(await readFile(path, "utf8")) as {runs: {seq?: number}[]};
        await writeFile(path, JSON.stringify({...stored, runs: stored.runs.map(({seq: _seq, ...run}) => run)}));
        const before = await store().entry(id);
        expect(before.ok && before.value.runs).toEqual([{runId: "r1", reason: "completed", endedAt: expect.any(Number), line: "改好了。"}]);
        const opened = await store().open(id);
        if (!opened.ok) throw new Error(opened.code);
        await store().close(opened.value);
        const after = await store().entry(id);
        expect(after.ok && after.value.runs![0]!.seq).toBe(2);
    });

    test("场景 3、输出 11：别的进程持有时得 session-busy（带持有者）；持有者被 kill -9 后立即能打开", async () => {
        const id = nextId();
        await writeSession(store(), id, []);
        const child = Bun.spawn(["bun", join(import.meta.dir, "../../../tests/kernel/fixtures/hold-session.ts"), root, id], {stdout: "pipe", stderr: "inherit"});
        try {
            const reader = child.stdout.getReader();
            const {value} = await reader.read();
            expect(new TextDecoder().decode(value).trim()).toBe("held");
            const busy = await store().open(id);
            expect(busy).toEqual({ok: false, code: "session-busy", detail: {pid: child.pid, since: expect.any(Number)}});
            child.kill(9);
            await child.exited;
            const opened = await store().open(id);
            expect(opened.ok).toBe(true);
            if (opened.ok) await store().close(opened.value);
        } finally {
            child.kill(9);
            await child.exited;
        }
    });

    test("场景 3：两个进程同时打开同一会话，恰好一个成功", async () => {
        const id = nextId();
        await writeSession(store(), id, []);
        const fixture = join(import.meta.dir, "../../../tests/kernel/fixtures/hold-session.ts");
        const children = [0, 1].map(() => Bun.spawn(["bun", fixture, root, id], {stdout: "pipe", stderr: "inherit"}));
        try {
            const outputs = await Promise.all(children.map(async (child) => new TextDecoder().decode((await child.stdout.getReader().read()).value).trim()));
            expect(outputs.sort()).toEqual(["held", "session-busy"]);
        } finally {
            for (const child of children) child.kill(9);
            await Promise.all(children.map((child) => child.exited));
        }
    });
});

describe("日志里的值", () => {
    test("能被 JSON 如实表示，键 $blob 留给大块内容", () => {
        expect(jsonProblem({a: [1, "x", null, {b: true}]})).toBeNull();
        expect(jsonProblem({a: undefined})).toContain("/a");
        expect(jsonProblem({at: new Date(0)})).toContain("Date");
        expect(jsonProblem({n: Number.NaN})).toContain("/n");
        expect(jsonProblem({m: new Map()})).toContain("Map");
        expect(jsonProblem({nested: {$blob: "x"}})).toContain("reserved");
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        expect(jsonProblem(cyclic)).toContain("circular");
        const shared = {x: 1};
        expect(jsonProblem({a: shared, b: shared})).toBeNull();
    });
});
