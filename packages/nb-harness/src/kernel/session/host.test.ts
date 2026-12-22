/**
 * 宿主面（t20 第 9 片）：关闭与迟到的写入、出站过滤、进程收尾、单次请求。测试名里的编号是 docs/specs/harness/runtime.md
 * 的输出条目，“session 输出”指 session.md。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";
import {Type} from "typebox";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {AnyProfile, LogEvent, LogStore, SessionEnv} from "../api/index.js";
import {defineExtension, ext} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {createTestClock} from "../testing/clock.js";
import {createTestModel} from "../testing/model.js";
import {heldCompaction} from "../testing/compaction.js";
import {createTestSession, type TestSession} from "../testing/test-session.js";
import {ABORT_GRACE_MS} from "../run/tools.js";
import {createMemoryStore} from "../log/memory-store.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {createAgentHost, ExtensionRejected} from "./agent-host.js";
import {complete} from "./complete.js";
import {closeSession} from "./session.js";
import {mapEventContent} from "../helpers/content.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-host");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let commands = 0;
const id = () => `h-${(commands += 1)}`;
const types = (events: readonly LogEvent[]) => events.map((event) => event.type);
const dataOf = <T = Record<string, unknown>>(events: readonly LogEvent[], type: string) => events.filter((event) => event.type === type).map((event) => event.data as T);
/** 带 `titleChanged` 的写入批写失败：用 `setTitle` 在任何时候（运行中也行，它不等运行）让句柄坏掉。 */
const failTitles = (store: LogStore): LogStore => ({...store, append: async (handle, events) => (events.some((event) => event.type === "titleChanged") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))});

function gate() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => {
        open = resolve;
    });
    return {promise, open};
}

async function sendRaw(session: TestSession, text: string): Promise<string> {
    const sent = await session.raw.send({commandId: id(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
    return sent.value.runId;
}

describe("关闭", () => {
    test("输出 53：关闭时中止在跑的运行、等收口；之后的指令得 session-closed；摘下后再写的外部事实只写诊断", async () => {
        let late: ((name: "ping") => void) | null = null;
        const watcher = defineExtension({id: "lab.watch", events: {ping: ext()}, mount: (ctx) => {
            late = (name) => ctx.emit(name);
            return () => undefined;
        }});
        const clock = createTestClock();
        const started = gate();
        const session = await createTestSession({store: {root}, clock, extensions: [watcher], tools: [{id: "lab.hold", execute: async () => {
            started.open();
            return new Promise<string>(() => undefined);
        }}]});
        session.model.script({tools: [{tool: "lab.hold"}]});
        await sendRaw(session, "问");
        await started.promise;
        const closing = closeSession(session.raw);
        await clock.advance(0);
        await clock.advance(ABORT_GRACE_MS);
        await closing;
        expect(await session.raw.send({commandId: id(), input: {text: "再来"}})).toEqual({ok: false, code: "session-closed"});
        late!("ping");
        expect((await session.raw.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.watch")).toBe(true);
        await using reopened = await createTestSession({store: {root}, open: session.id, extensions: [watcher]});
        const events = await reopened.events();
        expect(types(events)).not.toContain("lab.watch/ping");
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "aborted"});
        expect(dataOf(events, "toolResult").at(-1)).toMatchObject({status: "unknown", code: "aborted"});
    });

    test("session 输出 16：进程收尾按 interrupted 收口，与重开时的恢复一致（含等审批的调用）", async () => {
        const clock = createTestClock();
        const asked = gate();
        const session = await createTestSession({
            store: {root},
            clock,
            tools: [{id: "lab.write", effect: "write", execute: () => "写了"}],
            approve: async () => {
                asked.open();
                return {verdict: "ask"};
            },
        });
        session.model.script({tools: [{tool: "lab.write"}]});
        await sendRaw(session, "写");
        await asked.promise;
        await new Promise<void>((resolve) => {
            const stop = session.raw.subscribe((frame) => {
                if (frame.type === "status" && frame.status.state === "waiting") {
                    stop();
                    resolve();
                }
            });
        });
        // 等中断的结算写下再推过宽限期：结算要经过一次真实的文件写入，注入的时钟不等 I/O。
        const settled = new Promise<void>((resolve) => {
            const stop = session.raw.subscribe((frame) => {
                if (frame.type === "log" && frame.event.type === "interactionResolved") {
                    stop();
                    resolve();
                }
            });
        });
        const closing = closeSession(session.raw, {reason: "interrupted"});
        await settled;
        // 帧在写入途中推出：先让写入的后续（交回拒绝的结果）跑完，再推过宽限期。
        await clock.advance(0);
        await clock.advance(ABORT_GRACE_MS);
        await closing;
        await using reopened = await createTestSession({store: {root}, open: session.id});
        const events = await reopened.events();
        expect(dataOf(events, "interactionResolved")).toEqual([expect.objectContaining({decision: "interrupted", code: "interrupted-before-approval"})]);
        expect(dataOf(events, "toolResult").at(-1)).toMatchObject({status: "denied", code: "interrupted-before-approval"});
        expect(dataOf(events, "turnEnded").at(-1)).toMatchObject({reason: "interrupted"});
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        expect(types(events).filter((type) => type === "runEnded")).toHaveLength(1);
    });
});

describe("关闭的竞态", () => {
    test("输出 53：关闭开始时还在受理的指令得 session-closed、不开运行；并发的关闭等同一个，摘下的清理照样等到", async () => {
        const entered = gate();
        const held = gate();
        const slowInput = defineExtension({id: "lab.slow-input", intercept: {input: async (input, next) => {
            entered.open();
            await held.promise;
            return next(input);
        }}});
        const cleaning = gate();
        let cleaned = 0;
        const watcher = defineExtension({id: "lab.watch", mount: () => async () => {
            await cleaning.promise;
            cleaned += 1;
        }});
        const session = await createTestSession({store: {root}, extensions: [slowInput, watcher]});
        session.model.script("答");
        const sending = session.raw.send({commandId: id(), input: {text: "问"}});
        await entered.promise;
        const first = closeSession(session.raw);
        const second = closeSession(session.raw);
        held.open();
        expect(await sending).toEqual({ok: false, code: "session-closed"});
        let secondDone = false;
        void second.then(() => {
            secondDone = true;
        });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(secondDone).toBe(false);
        cleaning.open();
        await second;
        expect(cleaned).toBe(1);
        await first;
        await using reopened = await createTestSession({store: {root}, open: session.id, extensions: [slowInput, watcher]});
        expect(types(await reopened.events())).not.toContain("runStarted");
        expect(session.model.requests).toHaveLength(0);
    });

    test("输出 53、34：进程收尾时开始了的工具得 unknown/interrupted，还没开始的得 denied/interrupted-before-approval，与重开的恢复一致", async () => {
        const clock = createTestClock();
        const started = gate();
        let secondRan = false;
        const session = await createTestSession({store: {root}, clock, tools: [
            {id: "lab.first", execute: async () => {
                started.open();
                return new Promise<string>(() => undefined);
            }},
            {id: "lab.second", execute: () => {
                secondRan = true;
                return "第二个";
            }},
        ]});
        session.model.script({tools: [{tool: "lab.first"}, {tool: "lab.second"}]});
        await sendRaw(session, "问");
        await started.promise;
        const closing = closeSession(session.raw, {reason: "interrupted"});
        await clock.advance(0);
        await clock.advance(ABORT_GRACE_MS);
        await closing;
        await using reopened = await createTestSession({store: {root}, open: session.id});
        const events = await reopened.events();
        expect(dataOf(events, "toolResult").map((data) => [data.tool, data.status, data.code])).toEqual([["lab.first", "unknown", "interrupted"], ["lab.second", "denied", "interrupted-before-approval"]]);
        expect(dataOf(events, "toolStarted").map((data) => data.tool)).toEqual(["lab.first"]);
        expect(secondRan).toBe(false);
    });
});

describe("出站过滤", () => {
    test("输出 54：按视图的发出者过滤帧、日志查询与路径；过滤抛错时不给看并诊断", async () => {
        let broken = false;
        const outbound: SessionEnv["outbound"] = {
            event: (event, reader) => {
                if (broken && event.type === "assistant") throw new Error("坏了");
                if (reader.kind === "session" && event.type === "assistant" && JSON.stringify(event.data).includes("剧透")) return null;
                return event;
            },
            delta: (frame, reader) => (reader.kind === "session" && frame.text.includes("剧透") ? null : frame),
        };
        await using session = await createTestSession({outbound});
        const reader = session.raw.as({kind: "session", id: "child"});
        const seen: string[] = [];
        const stop = reader.subscribe((frame) => {
            if (frame.type === "log") seen.push(frame.event.type);
        });
        session.model.script("结局是剧透");
        await session.say("结局是什么");
        stop();
        expect(seen).toContain("input");
        expect(seen).not.toContain("assistant");
        expect(types((await reader.log({afterSeq: 0})).events)).not.toContain("assistant");
        expect(types(await reader.path())).not.toContain("assistant");
        expect(types(await session.raw.path())).toContain("assistant");
        broken = true;
        expect(types(await session.raw.path())).not.toContain("assistant");
        expect((await session.raw.diagnostics()).some((item) => item.code === "outbound-filter-threw")).toBe(true);
    });
});

describe("出站过滤（按内容换）", () => {
    test("输出 54：mapEventContent 换掉内核事件里每个带内容的字段；过滤上下文按调用查实际执行的参数，增量带此前的原文", async () => {
        const scrub = (text: string) => text.replaceAll("秘密", "＊＊");
        const seenArgs: string[] = [];
        const befores: string[] = [];
        const outbound: SessionEnv["outbound"] = {
            event: (event, reader, context) => {
                if (reader.kind !== "session") return event;
                if (event.type === "toolResult") seenArgs.push(JSON.stringify(context.toolCall((event.data as {callId: string}).callId)?.args));
                return mapEventContent(event, {text: scrub});
            },
            delta: (frame, reader, context) => {
                if (reader.kind !== "session") return frame;
                befores.push(context.before);
                return (context.before + frame.text).includes("秘密") ? null : frame;
            },
        };
        const answer = {id: "lab.answer", finish: true, execute: () => "收到"};
        const search = {id: "lab.search", execute: (args: Readonly<Record<string, unknown>>) => `找到了${String(args.query)}`};
        await using session = await createTestSession({outbound, tools: [search, answer]});
        const reader = session.raw.as({kind: "session", id: "child"});
        const delivered = gate();
        reader.subscribe((frame) => {
            if (frame.type === "log" && frame.event.type === "runEnded") delivered.open();
        });
        await session.raw.setTitle({commandId: "title", title: "秘密的标题"});
        await session.raw.setGeneratedMeta({commandId: "meta", description: "秘密的说明"});
        session.model.script({text: "我去查秘密", tools: [{tool: "lab.search", args: {query: "秘密"}}]}, {tools: [{tool: "lab.answer", args: {answer: "秘密在此"}}]});
        await session.say("告诉我秘密");
        await delivered.promise;
        const shown = JSON.stringify((await reader.log({afterSeq: 0})).events);
        expect(shown).not.toContain("秘密");
        expect(shown).toContain("＊＊");
        expect(JSON.stringify((await session.raw.log({afterSeq: 0})).events)).toContain("秘密");
        expect(seenArgs).toContain(JSON.stringify({query: "秘密"}));
        // 文字“我去查秘密”拆成“我去查”“秘密”两块：第二块看得到前一块。
        expect(befores).toContain("我去查");
    });
});

describe("出站过滤（增量编号）", () => {
    test("输出 54：过滤掉的增量不占号，每个订阅者收到的 n 在一次请求里从 1 起连续", async () => {
        const outbound: SessionEnv["outbound"] = {event: (event) => event, delta: (frame, reader) => (reader.kind === "session" && frame.part === "thinking" ? null : frame)};
        await using session = await createTestSession({outbound});
        const numbers = (reader: Pick<typeof session.raw, "subscribe">) => {
            const seen: string[] = [];
            reader.subscribe((frame) => {
                if (frame.type === "delta") seen.push(`${frame.request}.${frame.n}:${frame.part}`);
            });
            return seen;
        };
        const owner = numbers(session.raw);
        const child = numbers(session.raw.as({kind: "session", id: "child"}));
        session.model.script({thinking: "先想想", text: "回答"}, "再答");
        await session.say("问");
        await session.say("再问");
        expect(owner).toEqual(["1.1:thinking", "1.2:thinking", "1.3:text", "1.4:text", "2.1:text", "2.2:text"]);
        expect(child).toEqual(["1.1:text", "1.2:text", "2.1:text", "2.2:text"]);
    });
});

describe("出站过滤（异步）", () => {
    test("输出 54：过滤是异步的、后到的先过滤完，订阅者看到的先后仍与日志一致；日志查询逐条按顺序", async () => {
        const order: string[] = [];
        const outbound: SessionEnv["outbound"] = {
            // 越早的事件让出越多次事件循环：不排队的话后面的会先到。
            event: async (event) => {
                for (let turn = 0; turn < Math.max(0, 12 - event.seq); turn += 1) await new Promise<void>((resolve) => setImmediate(resolve));
                order.push(event.type);
                return event.type === "assistant" ? {...event, data: {...(event.data as object), content: [{kind: "text", text: "（已过滤）"}]}} : event;
            },
        };
        await using session = await createTestSession({outbound});
        const seen: string[] = [];
        const done = new Promise<void>((resolve) => {
            session.raw.subscribe((frame) => {
                if (frame.type !== "log") return;
                seen.push(frame.event.type);
                if (frame.event.type === "runEnded") resolve();
            });
        });
        session.model.script("原文");
        await session.say("问");
        await done;
        const logged = (await session.raw.log({afterSeq: 0})).events;
        // 订阅是会话建好之后开始的：看到的应当正好是日志的最后几条，先后一致。
        expect(seen).toEqual(logged.slice(logged.length - seen.length).map((event) => event.type));
        expect(seen.length).toBeGreaterThan(5);
        expect((logged.find((event) => event.type === "assistant")!.data as {content: {text: string}[]}).content[0]!.text).toBe("（已过滤）");
    });
});

describe("出站过滤的订阅与分页", () => {
    test("输出 53、54：取消订阅或关闭会话之后，已排进过滤队列的帧不再交出", async () => {
        // 第一帧的过滤挂在 held 上，后面的帧排在它后面；放开之后它返回（released），排着的帧随即被丢掉。
        let held = gate();
        let holding = true;
        let released = gate();
        const outbound: SessionEnv["outbound"] = {
            event: async (event) => {
                if (holding) {
                    await held.promise;
                    released.open();
                }
                return event;
            },
        };
        const session = await createTestSession({outbound});
        const seen: string[] = [];
        const stop = session.raw.subscribe((frame) => seen.push(frame.type));
        session.model.script("答一", "答二");
        await session.raw.waitRun(await sendRaw(session, "问一"));
        stop();
        holding = false;
        held.open();
        await released.promise;
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(seen).toEqual([]);

        held = gate();
        holding = true;
        released = gate();
        const afterClose: string[] = [];
        session.raw.subscribe((frame) => afterClose.push(frame.type));
        await session.raw.waitRun(await sendRaw(session, "问二"));
        await closeSession(session.raw);
        holding = false;
        held.open();
        await released.promise;
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(afterClose).toEqual([]);
    });

    test("输出 54：订阅者抛错只写诊断，不打断提交，后面的订阅者与帧照常；有没有出站过滤都一样", async () => {
        for (const outbound of [undefined, {event: async (event: LogEvent) => event}]) {
            await using session = await createTestSession(outbound === undefined ? {} : {outbound});
            // 在每一帧上都抛，包括诊断帧：诊断帧上抛错不再写诊断，否则会一直循环。
            session.raw.subscribe(() => {
                throw new Error("订阅者坏了");
            });
            const seen: string[] = [];
            const ended = gate();
            session.raw.subscribe((frame) => {
                if (frame.type !== "log") return;
                seen.push(frame.event.type);
                if (frame.event.type === "runEnded") ended.open();
            });
            session.model.script("答");
            const runId = await sendRaw(session, "问");
            expect((await session.raw.waitRun(runId)).reason).toBe("completed");
            await ended.promise;
            expect(seen.slice(-2)).toEqual(["turnEnded", "runEnded"]);
            expect((await session.raw.snapshot()).head).toBe((await session.raw.log({afterSeq: 0})).events.at(-1)!.seq);
            expect((await session.raw.diagnostics()).some((item) => item.code === "subscriber-threw")).toBe(true);
        }
    });

    test("输出 54：被过滤掉的事件在订阅里推 progress 帧，等指令的 seq 追得到", async () => {
        const outbound: SessionEnv["outbound"] = {event: (event) => (event.type === "inputQueued" || event.type === "commandAccepted" ? null : event)};
        await using session = await createTestSession({outbound});
        // 帧可能在指令返回之前就交出：记下扫到的最大 seq，指令返回之后再比。
        let scanned = 0;
        let waiting: {target: number; open: () => void} | null = null;
        const frames: string[] = [];
        session.raw.subscribe((frame) => {
            const at = frame.type === "log" ? frame.event.seq : frame.type === "progress" ? frame.through : null;
            if (at === null) return;
            frames.push(frame.type === "log" ? frame.event.type : `progress:${at}`);
            scanned = at;
            if (waiting !== null && scanned >= waiting.target) waiting.open();
        });
        // 会话身份在空闲时排的话只写 inputQueued 与受理记录（用户的入队等于发送，runtime.md 输出 3）。
        const queued = await session.raw.as({kind: "session", id: "parent"}).enqueue({commandId: id(), input: {text: "排着"}, mode: "followup"});
        if (!queued.ok) throw new Error(queued.code);
        if (scanned < queued.seq) {
            const reached = gate();
            waiting = {target: queued.seq, open: reached.open};
            await reached.promise;
        }
        expect(frames).toEqual([`progress:${queued.seq - 1}`, `progress:${queued.seq}`]);
    });

    test("输出 54：日志分页的边界在读取开始时定下；整页被过滤时 through 照样前进；limit 不合法时夹到范围内", async () => {
        let hold: Promise<void> | null = null;
        const outbound: SessionEnv["outbound"] = {
            event: async (event) => {
                if (hold !== null) await hold;
                return event.type === "inputQueued" || event.type === "commandAccepted" ? null : event;
            },
        };
        await using session = await createTestSession({outbound});
        for (const text of ["一", "二", "三"]) await session.raw.as({kind: "session", id: "parent"}).enqueue({commandId: id(), input: {text}, mode: "followup"});
        const head = (await session.raw.snapshot()).head;
        // 三次入队各写 inputQueued 与 commandAccepted，全被过滤掉。
        expect(await session.raw.log({afterSeq: head - 6, limit: 2})).toEqual({events: [], head, more: true, through: head - 4});
        expect(await session.raw.log({afterSeq: head - 4})).toEqual({events: [], head, more: false, through: head});
        // 不合法的 limit 夹到 1 到 2000：每页至少扫描一条，through 不会越过没读到的事件。
        for (const limit of [0, -1, 0.5]) expect(await session.raw.log({afterSeq: head - 6, limit})).toEqual({events: [], head, more: true, through: head - 5});

        const held = gate();
        hold = held.promise;
        const reading = session.raw.log({afterSeq: 0});
        await session.raw.setTitle({commandId: id(), title: "新标题"});
        hold = null;
        held.open();
        const page = await reading;
        expect([page.head, page.through, page.more]).toEqual([head, head, false]);
        expect(types((await session.raw.log({afterSeq: page.through})).events)).toContain("titleChanged");
    });
});

describe("单次请求", () => {
    const plain = defineProfile({id: "lab.plain", version: "1", name: "p", description: "p", system: "你是校对。", prompt: () => null as never}) as AnyProfile;
    const withTools = defineProfile({id: "lab.tools", version: "1", name: "t", description: "t", tools: {required: ["lab.read"]}}) as AnyProfile;

    test("输出 56：只用系统提示词与这一条输入，purpose 为 background；声明了工具的 Profile 得 profile-has-tools", async () => {
        const model = createTestModel();
        const env = {models: model.port, resources: () => ({read: async () => undefined, resolve: (uri: string) => uri}), clock: createTestClock(), profiles: {resolve: (key: string) => [plain, withTools].find((profile) => profile.id === key)}};
        model.script("改好了");
        const done = await complete(env, {profile: "lab.plain", input: {text: "改这句"}});
        expect(done).toMatchObject({ok: true, result: {reason: "completed", stopReason: "stop", text: "改好了", error: null}});
        const request = model.requests[0]!;
        expect(request.purpose).toBe("background");
        expect(request.system.map((block) => (block as {text: string}).text)).toEqual(["你是校对。"]);
        expect(request.messages.map((message) => [message.role, (message.content[0] as {text: string}).text])).toEqual([["user", "改这句"]]);
        expect(await complete(env, {profile: "lab.tools", input: {text: "x"}})).toEqual({ok: false, code: "profile-has-tools"});
        expect(await complete(env, {profile: "lab.nope", input: {text: "x"}})).toEqual({ok: false, code: "unknown-profile"});
        model.script({fail: "rate_limit"});
        expect(await complete(env, {profile: "lab.plain", input: {text: "再改"}})).toMatchObject({ok: true, result: {reason: "error", error: {kind: "rate_limit"}}});
        expect(model.queries.at(-1)).toMatchObject({purpose: "background", profile: "lab.plain"});
        model.unavailable.set("background", "role-unbound");
        expect(await complete(env, {profile: "lab.plain", input: {text: "x"}})).toEqual({ok: false, code: "role-unbound"});
    });

    test("models 输出：解析失败的码原样交回（send、start、预览），不再压成 no-model", async () => {
        await using session = await createTestSession({});
        session.model.unavailable.set("turn", "role-unbound");
        expect(await session.raw.send({commandId: id(), input: {text: "问"}})).toEqual({ok: false, code: "role-unbound"});
        await expect(session.raw.preview()).rejects.toMatchObject({code: "role-unbound"});
        session.model.unavailable.set("turn", "unknown-model");
        expect(await session.raw.send({commandId: id(), input: {text: "问"}})).toEqual({ok: false, code: "unknown-model"});
    });
});

describe("预览", () => {
    test("输出 55：跑视图与模型拦截链但不发请求、不写日志；给出拦截前后、改动、槽、各区 token", async () => {
        const phases: string[] = [];
        const router = defineExtension({id: "lab.router", intercept: {model: async (request, next, ctx) => {
            phases.push(ctx.phase);
            return next({...request, headers: {...request.headers, "x-route": "fast"}});
        }}});
        const notes = defineExtension({id: "lab.notes", contribute: {notes: {value: () => "笔记"}, stray: {value: () => "没人摆"}}});
        await using session = await createTestSession({extensions: [router, notes]});
        session.model.script("答一");
        await session.say("第一问");
        const head = (await session.raw.snapshot()).head;
        const preview = await session.raw.preview();
        expect(preview.fidelity).toBe("next");
        expect(preview.original.headers).toEqual({});
        expect(preview.request.headers).toEqual({"x-route": "fast"});
        expect(preview.changes).toEqual([{extension: "lab.router", path: {area: "headers", key: "x-route"}, op: "insert", after: "fast"}]);
        expect(preview.slots.map((slot) => [slot.name, slot.placed])).toEqual([["notes", true], ["stray", true]]);
        expect(preview.tokens.byArea.history).toBeGreaterThan(0);
        expect(preview.tokens.threshold).toBe(83_616);
        expect(phases).toEqual(["run", "preview"]);
        expect((await session.raw.snapshot()).head).toBe(head);
        expect(session.model.requests).toHaveLength(1);
        await expect(session.raw.preview({atRequest: 1})).rejects.toMatchObject({code: "past-request-unsupported"});
    });

    test("输出 130、验收 21：坏会话上的预览照算：不跑拦截、不拼扩展的槽（含 Profile 的），Profile 的模板照用；没参与的扩展全部列为 broken", async () => {
        let intercepted = 0;
        const router = defineExtension({id: "lab.router", intercept: {model: async (request, next) => {
            intercepted += 1;
            return next({...request, headers: {...request.headers, "x-route": "fast"}});
        }}, contribute: {notes: {value: () => "笔记"}}});
        const failed = defineExtension({id: "lab.failed", mount: () => {
            throw new Error("no service");
        }, contribute: {left: {value: () => "装上失败的槽"}}});
        const profile = defineProfile({id: "test.previewed", version: "1", name: "p", description: "p", system: "系统", contribute: {own: {value: () => "Profile 的槽"}}}) as AnyProfile;
        await using session = await createTestSession({profile, extensions: [router, failed], wrapStore: failTitles});
        session.model.script("答一");
        await session.say("第一问");
        const healthy = await session.raw.preview();
        // mount 失败的扩展不跑拦截，它的槽照旧拼（这一行为不随日志坏了的闸门改变）。
        expect(healthy.slots.map((slot) => slot.name).sort()).toEqual(["left", "notes", "own"]);
        expect(healthy.skipped).toEqual([{extension: "lab.failed", reason: "failed"}]);
        const before = intercepted;
        expect(await session.raw.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
        const broken = await session.raw.preview();
        expect(intercepted).toBe(before);
        expect(broken.request).toEqual(broken.original);
        expect(broken.changes).toEqual([]);
        expect(broken.slots).toEqual([]);
        expect(broken.request.system.some((block) => (block as {text?: string}).text === "系统")).toBe(true);
        expect([...broken.skipped].sort((a, b) => a.extension.localeCompare(b.extension))).toEqual([
            {extension: "lab.failed", reason: "broken"},
            {extension: "lab.router", reason: "broken"},
            {extension: "test.previewed", reason: "broken"},
        ]);
    });

    test("输出 55：预览里原地改请求按这一层失败、不改坏之后的真实请求；拦截失败交在 diagnostics；改动覆盖消息的插入、字段与顶层字段", async () => {
        let mode: "off" | "mutate" | "throw" | "rewrite" = "off";
        const meddle = defineExtension({id: "lab.meddle", intercept: {model: async (request, next, ctx) => {
            if (ctx.phase !== "preview" || mode === "off") return next(request);
            if (mode === "mutate") {
                (request.messages[0]!.content[0] as {text: string}).text = "预览改坏了";
                return next(request);
            }
            if (mode === "throw") throw new Error("坏了");
            const [first, ...rest] = request.messages;
            return next({...request, model: "other/model", effort: "high", messages: [{...first!, role: "assistant"}, {role: "user", content: [{kind: "text", text: "插进来的", origin: first!.content[0]!.origin}]}, ...rest]});
        }}});
        await using session = await createTestSession({extensions: [meddle]});
        session.model.script("答一", "答二");
        await session.say("第一问");
        const head = (await session.raw.snapshot()).head;

        mode = "mutate";
        const mutated = await session.raw.preview();
        expect(mutated.diagnostics.map((item) => [item.code, item.extension, item.persisted])).toEqual([["intercept-threw", "lab.meddle", false]]);
        expect(mutated.changes).toEqual([]);
        mode = "throw";
        expect((await session.raw.preview()).diagnostics.map((item) => [item.code, item.extension])).toEqual([["intercept-threw", "lab.meddle"]]);
        mode = "rewrite";
        const rewritten = await session.raw.preview();
        expect(rewritten.changes.map((change): [unknown, string] => [change.path, change.op])).toEqual([
            [{area: "messages", message: 0, field: "role"}, "replace"],
            [{area: "messages", message: 1}, "insert"],
            [{area: "request", key: "model"}, "replace"],
            [{area: "request", key: "effort"}, "insert"],
        ]);
        expect((await session.raw.snapshot()).head).toBe(head);

        mode = "off";
        await session.say("第二问");
        expect((session.model.requests[1]!.messages[0]!.content[0] as {text: string}).text).toBe("第一问");
    });

    test("输出 55：工具调用的参数算进 token；预览与随后真实的请求一致", async () => {
        await using session = await createTestSession({tools: [{id: "lab.search", execute: () => "结果"}]});
        const query = "查".repeat(3000);
        session.model.script({tools: [{tool: "lab.search", args: {query}}]}, "答一", "答二");
        await session.say("第一问");
        const preview = await session.raw.preview();
        expect(preview.tokens.byArea.history).toBeGreaterThan(3000);
        await session.say("下一问");
        expect(session.model.requests.at(-1)!.messages.slice(0, preview.request.messages.length)).toEqual(preview.request.messages.map((message) => expect.objectContaining({role: message.role})));
    });
});

describe("插件宿主", () => {
    const counter = defineExtension({id: "lab.count", events: {seen: ext()}, on: {toolResult: (_event, ctx) => ctx.emit("seen")}, contribute: {count: {value: () => "计数器在"}}});
    const handleOf = (extension: ReturnType<typeof defineExtension>, plugin = "lab", dependsOn: string[] = []) => ({id: extension.id, plugin, declaration: {dependsOn}, implementation: () => extension as never});

    function hostEnv(model = createTestModel(), tools: {id: string; execute: () => Promise<string> | string}[] = []): Omit<SessionEnv, "extensions"> {
        return {
            store: createMemoryStore(),
            profiles: {resolve: (key) => [defaultProfile, dependent].find((profile) => profile.id === key)},
            models: model.port,
            tools: {declarations: () => tools.map((tool) => ({id: tool.id, description: tool.id, parameters: {type: "object"}, provider: "test", version: "1", finish: false, concurrency: "exclusive" as const, strict: false, effect: "read" as const})), create: (toolId) => ({execute: async () => tools.find((tool) => tool.id === toolId)!.execute()})},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: () => Promise.reject(new Error("no sessions"))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        };
    }

    test("输出 57：prepare 否决不合规则、重名与成环的贡献", () => {
        const host = createAgentHost(hostEnv());
        expect(() => host.extensions.prepare(handleOf(counter, "other"))).toThrow(ExtensionRejected);
        host.extensions.prepare(handleOf(counter));
        expect(() => host.extensions.prepare(handleOf(counter))).toThrow(expect.objectContaining({code: "duplicate-extension-id"}));
        const a = defineExtension({id: "lab.a"});
        const b = defineExtension({id: "lab.b"});
        host.extensions.prepare(handleOf(a, "lab", ["lab.b"]));
        expect(() => host.extensions.prepare(handleOf(b, "lab", ["lab.a"]))).toThrow(expect.objectContaining({code: "dependency-cycle"}));
        expect(host.diagnostics().map((item) => item.code)).toEqual(["bad-extension-id", "duplicate-extension-id", "dependency-cycle"]);
    });

    test("输出 57：发布后空闲的会话立刻装上；运行中撤回的这次运行跳过它，运行结束后重新装配", async () => {
        const model = createTestModel();
        const started = gate();
        const release = gate();
        const host = createAgentHost(hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]));
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        await waitIdleWrites(session);
        const added = (await session.log({afterSeq: 0})).events.filter((event) => event.type === "profileChanged").map((event) => (event.data as {reason: string}).reason);
        expect(added).toEqual(["created", "plugin-added"]);
        expect((await session.snapshot()).extensions.map((item) => [item.id, item.status])).toEqual([["lab.count", "active"]]);

        model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await session.send({commandId: "s1", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        host.extensions.revoke(handle, "deactivated");
        const during = await session.snapshot();
        expect(during.extensions.map((item) => [item.id, item.status])).toEqual([["lab.count", "revoked"]]);
        expect(during.pendingReassembly).toEqual({added: [], removed: ["lab.count"]});
        release.open();
        await session.waitRun(sent.value.runId);
        await waitIdleWrites(session);
        const events = (await session.log({afterSeq: 0})).events;
        expect(events.some((event) => event.type === "lab.count/seen")).toBe(false);
        expect(events.filter((event) => event.type === "profileChanged").map((event) => (event.data as {reason: string}).reason)).toEqual(["created", "plugin-added", "plugin-removed"]);
        const after = await session.snapshot();
        expect([after.extensions, after.pendingReassembly]).toEqual([[], null]);
        expect((await session.diagnostics()).some((item) => item.code === "extension-revoked")).toBe(true);
        expect(model.requests[1]!.system.some((block) => (block as {text: string}).text === "计数器在")).toBe(false);
        await host.close(session.id);
    });

    test("输出 145：已退役的会话上插件增减不重新装配、不写日志；撤回的扩展照样清理，撤回等它清理完", async () => {
        const host = createAgentHost(hostEnv());
        let cleaned = 0;
        const watcher = defineExtension({id: "lab.watched", mount: () => () => {
            cleaned += 1;
        }});
        const handle = handleOf(watcher);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        expect(await session.retire({commandId: "retire"})).toMatchObject({ok: true});
        const {head} = await session.snapshot();
        const added = handleOf(counter);
        host.extensions.prepare(added);
        host.extensions.published(added);
        await host.extensions.revoke(handle, "deactivated");
        expect(cleaned).toBe(1);
        await waitIdleWrites(session);
        const after = await session.snapshot();
        expect([after.head, after.pendingReassembly, after.readOnly]).toEqual([head, null, {code: "session-retired"}]);
        expect(after.extensions.map((item) => [item.id, item.status])).toEqual([["lab.watched", "revoked"]]);
        await host.close(session.id);
        expect(cleaned).toBe(1);
    });

    test("extensions 输出 20、26：运行中排着的外部事实，写它的扩展在写出之前被撤回时丢掉、留诊断", async () => {
        const model = createTestModel();
        const started = gate();
        const release = gate();
        let notify: ((uri: string) => void) | null = null;
        const watcher = defineExtension({
            id: "lab.watcher",
            events: {fileChanged: ext.session<{uri: string}>()},
            mount: (ctx) => {
                notify = ctx.callback((uri: string) => ctx.emit("fileChanged", {uri}));
            },
        });
        const host = createAgentHost(hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]));
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const handle = handleOf(watcher);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        await waitIdleWrites(session);
        model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await session.send({commandId: "s1", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        notify!("project://撤回前.md");
        host.extensions.revoke(handle, "deactivated");
        release.open();
        await session.waitRun(sent.value.runId);
        await waitIdleWrites(session);
        expect((await session.log({afterSeq: 0})).events.some((event) => event.type === "lab.watcher/fileChanged")).toBe(false);
        expect((await session.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.watcher")).toBe(true);
        await host.close(session.id);
    });

    test("runtime 验收 14：收口时有待做的重新装配，推迟的话不开运行、留着带 reassembly-pending；之后的话等重新装配做完", async () => {
        const model = createTestModel();
        const started = gate();
        const release = gate();
        const host = createAgentHost(hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]));
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        await waitIdleWrites(session);
        model.script({tools: [{tool: "lab.hold"}]}, "新话的回答");
        const sent = await session.send({commandId: "s1", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        host.extensions.revoke(handle, "deactivated");
        const stopping = session.abort({commandId: "stop", keepQueue: true});
        const late = await session.send({commandId: "late", input: {text: "停止中发的"}});
        expect(late).toMatchObject({ok: true, value: {placement: "later"}});
        release.open();
        await stopping;
        await session.waitRun(sent.value.runId);
        const next = await session.send({commandId: "next", input: {text: "之后发的"}});
        if (!next.ok || next.value.runId === null) throw new Error("the next send did not start a run");
        await session.waitRun(next.value.runId);
        const events = (await session.log({afterSeq: 0})).events;
        const held = events.find((event) => event.type === "inputHeld" && (event.data as {cause: {code?: string}}).cause.code === "reassembly-pending");
        expect(held?.data).toMatchObject({cause: {end: "aborted", code: "reassembly-pending"}});
        const order = events.filter((event) => event.type === "profileChanged" || event.type === "runStarted").map((event) => event.type);
        expect(order.slice(-2)).toEqual(["profileChanged", "runStarted"]);
        expect((await session.diagnostics()).some((item) => item.code === "deferred-start-skipped")).toBe(true);
        await host.close(session.id);
    });

    test("runtime 输出 116：收口时有待做的重新装配不唤起；装好之后再判一次，开唤起的运行", async () => {
        const model = createTestModel();
        const {method: slow, entered, release} = heldCompaction();
        const compacting = defineProfile({id: "test.host-compact", version: "1", name: "c", description: "c", system: "系统", compaction: {onThreshold: ["slow"]}}) as AnyProfile;
        const host = createAgentHost({...hostEnv(model), profiles: {resolve: (key) => (key === compacting.id ? compacting : undefined)}, compaction: {order: {onThreshold: ["slow"], onOverflow: ["slow"]}, methods: {slow}}});
        const created = await host.create({profile: compacting.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        await waitIdleWrites(session);
        model.script("答一", "处理了提醒");
        const first = await session.send({commandId: "s1", input: {text: "第一问"}});
        if (!first.ok || first.value.runId === null) throw new Error("no run");
        await session.waitRun(first.value.runId);

        // 只压缩的运行不取提醒、不改门；它进行中撤回扩展，收口时有待做的重新装配。
        const compacted = await session.compact({commandId: "c1"});
        if (!compacted.ok || compacted.value.runId === undefined) throw new Error("compact did not start");
        await entered;
        host.extensions.revoke(handle, "deactivated");
        expect((await session.as({kind: "host", source: {plugin: "lab.jobs", label: "后台任务"}}).notice({commandId: "n1", text: "压缩期间结束的", wake: true})).ok).toBe(true);
        release();
        await session.waitRun(compacted.value.runId);
        const runIdOf = (event: LogEvent) => (event.data as {runId: string}).runId;
        const woken = await waitUntil("唤起的运行", async () => (await session.log({afterSeq: 0})).events.find((event) => event.type === "runStarted" && (event.data as {wake?: true}).wake === true));
        await session.waitRun(runIdOf(woken));
        const events = (await session.log({afterSeq: 0})).events;
        const order = events.filter((event) => ["runStarted", "runEnded", "profileChanged"].includes(event.type)).map((event) => {
            const data = event.data as {kind?: string; reason?: string; wake?: true};
            return `${event.type}:${data.kind ?? data.reason ?? ""}${data.wake === true ? ":wake" : ""}`;
        });
        // 压缩收口时没唤起（重新装配还没做）；装好（plugin-removed）之后开唤起的运行。
        expect(order.slice(-5)).toEqual(["runStarted:compact", "runEnded:completed", "profileChanged:plugin-removed", "runStarted:chat:wake", "runEnded:completed"]);
        expect(JSON.stringify(model.requests.at(-1)!.messages.at(-1))).toContain("压缩期间结束的");
        await host.close(session.id);
    });

    test("runtime 输出 104：受理批的反应期间关闭开始，不开运行、不留下未处理的错误", async () => {
        const entered = gate();
        const hold = gate();
        const stall = defineExtension({id: "lab.stall", on: {runStarted: async () => {
            entered.open();
            await hold.promise;
        }}});
        await using session = await createTestSession({extensions: [stall]});
        session.model.script("不该被请求");
        const sending = session.raw.send({commandId: "s", input: {text: "问"}});
        await entered.promise;
        const closing = closeSession(session.raw, {reason: "interrupted"});
        hold.open();
        await sending;
        await closing;
        expect(session.model.requests).toHaveLength(0);
    });

    test("输出 57：运行中撤回的扩展也不进压缩前的请求", async () => {
        const model = createTestModel();
        const started = gate();
        const release = gate();
        const systems: string[] = [];
        const host = createAgentHost({
            ...hostEnv(model, [{id: "lab.hold", execute: async () => {
                started.open();
                await release.promise;
                return "好了";
            }}]),
            compaction: {
                order: {onThreshold: ["record"]},
                methods: {record: async (job) => {
                    systems.push(JSON.stringify(job.request.system));
                    return {failed: "recorded"};
                }},
            },
        });
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        // 这条回复的用量超过触发点：同一次运行的下一个边界压缩，这时扩展已经撤回。
        model.script({tools: [{tool: "lab.hold"}], usage: {cacheRead: 90_000}}, "完成");
        const sent = await session.send({commandId: "c1", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        expect(JSON.stringify(model.requests[0]!.system)).toContain("计数器在");
        host.extensions.revoke(handle, "deactivated");
        release.open();
        await session.waitRun(sent.value.runId);
        expect(systems).toHaveLength(1);
        expect(systems[0]).not.toContain("计数器在");
        await host.close(session.id);
    });

    test("输出 57：撤回后重新装配失败（依赖没了）时会话进只读", async () => {
        const host = createAgentHost(hostEnv());
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        const created = await host.create({profile: dependent.id});
        if (!created.ok) throw new Error(created.code);
        host.extensions.revoke(handle, "uninstalled");
        await waitIdleWrites(created.value);
        expect((await created.value.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        expect(await created.value.send({commandId: "x", input: {text: "问"}})).toMatchObject({ok: false, code: "read-only"});
        await host.close(created.value.id);
    });

    test("输出 57、extensions 输出 19：重新装配装上扩展之前不受理指令；关闭等它做完，迟到装上的清理照样调用", async () => {
        const model = createTestModel();
        const host = createAgentHost(hostEnv(model));
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const slowMount = (extensionId: string, entered: ReturnType<typeof gate>, release: ReturnType<typeof gate>, cleaned: {count: number}) => defineExtension({id: extensionId, mount: async () => {
            entered.open();
            await release.promise;
            return () => {
                cleaned.count += 1;
            };
        }});
        const entered = gate();
        const release = gate();
        const cleaned = {count: 0};
        const handle = handleOf(slowMount("lab.slow", entered, release, cleaned));
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        await entered.promise;
        expect((await session.snapshot()).pendingReassembly).toEqual({added: ["lab.slow"], removed: []});
        model.script("答");
        let answered = false;
        const sending = session.send({commandId: "s1", input: {text: "问"}}).then((result) => {
            answered = true;
            return result;
        });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(answered).toBe(false);
        release.open();
        const sent = await sending;
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await session.waitRun(sent.value.runId);

        const entered2 = gate();
        const release2 = gate();
        const cleaned2 = {count: 0};
        const handle2 = handleOf(slowMount("lab.slow2", entered2, release2, cleaned2));
        host.extensions.prepare(handle2);
        host.extensions.published(handle2);
        await entered2.promise;
        const closing = host.close(session.id);
        let closed = false;
        void closing.then(() => {
            closed = true;
        });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(closed).toBe(false);
        release2.open();
        await closing;
        // lab.slow 的清理调用两次：第二次重新装配先摘下全部再装回，关闭时又摘下一次。
        expect([cleaned.count, cleaned2.count]).toEqual([2, 1]);
    });

    test("输出 57：依赖补回、重新装配成功后解除只读；旧代次的句柄重复撤回不影响同 id 的新代次", async () => {
        const host = createAgentHost(hostEnv());
        const first = handleOf(counter);
        host.extensions.prepare(first);
        host.extensions.published(first);
        const created = await host.create({profile: dependent.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        host.extensions.revoke(first, "uninstalled");
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        const second = handleOf(counter);
        host.extensions.prepare(second);
        host.extensions.published(second);
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toBeNull();
        host.extensions.revoke(first, "uninstalled");
        await waitIdleWrites(session);
        expect(host.list().map((item) => item.id)).toEqual(["lab.count"]);
        expect((await session.snapshot()).readOnly).toBeNull();
        await host.close(session.id);
    });

    test("输出 57：开着的会话换上的新版 Profile 引用了还没提供的扩展：只读；提供方晚到后装上新版（不拿旧版解除只读）", async () => {
        const model = createTestModel();
        const onRequest = () => ({id: counter.id, plugin: "lab", declaration: {install: "on-request" as const}, implementation: () => counter as never});
        let profile = defineProfile({id: "test.growing", version: "1", name: "g", description: "g", system: "旧版"}) as AnyProfile;
        const host = createAgentHost({...hostEnv(model), profiles: {resolve: (key: string) => (key === profile.id ? profile : undefined)}});
        const created = await host.create({profile: profile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        profile = defineProfile({id: "test.growing", version: "2", name: "g", description: "g", system: "新版", referencedExtensions: ["lab.count"]}) as AnyProfile;
        await host.profilesChanged([profile.id]);
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        const late = onRequest();
        host.extensions.prepare(late);
        host.extensions.published(late);
        await waitIdleWrites(session);
        const snapshot = await session.snapshot();
        expect(snapshot.readOnly).toBeNull();
        expect(snapshot.extensions.map((item) => item.id)).toContain("lab.count");
        model.script("答");
        const sent = await session.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await session.waitRun(sent.value.runId);
        expect(JSON.stringify(model.requests.at(-1)?.system)).toContain("新版");
        await host.close(session.id);
    });

    test("输出 57：冷打开时宿主解析 Profile 抛错：打开失败、放掉会话锁，修好后能重开", async () => {
        const store = createJsonlStore({root: join(root, `throwing-${String((commands += 1))}`)});
        let broken = false;
        const profile = defineProfile({id: "test.sometimes", version: "1", name: "s", description: "s"}) as AnyProfile;
        const env = {...hostEnv(), store, profiles: {resolve: (key: string) => {
            if (broken) throw new Error("profile code threw");
            return key === profile.id ? profile : undefined;
        }}};
        const first = createAgentHost(env);
        const created = await first.create({profile: profile.id});
        if (!created.ok) throw new Error(created.code);
        await first.close(created.value.id);
        broken = true;
        const second = createAgentHost(env);
        await expect(second.open(created.value.id)).rejects.toThrow("profile code threw");
        broken = false;
        const reopened = await second.open(created.value.id);
        expect(reopened.ok).toBe(true);
        if (reopened.ok) await second.close(reopened.value.id);
    });

    test("输出 57、session 输出 11、12、29：新建会话时宿主建资源抛错：新建失败、不留会话也不占锁，修好后能用同一个 id 建成", async () => {
        // 内存存储的锁与文件上的一样排他；用它免得泄漏的文件句柄在别的用例里被回收时报错。
        let broken = true;
        const env = {...hostEnv(), resources: () => {
            if (broken) throw new Error("resources threw");
            return {read: async () => undefined, resolve: (uri: string) => uri};
        }};
        const host = createAgentHost(env);
        const sessionId = "s-resources-throw";
        await expect(host.create({profile: defaultProfile.id, id: sessionId})).rejects.toThrow("resources threw");
        broken = false;
        // 会话头与第一批一起写下，建资源在那之前：失败时什么都没写下，修好后同一个 id 照常新建（不得 session-exists 或 session-busy）。
        const second = createAgentHost(env);
        expect(await second.open(sessionId)).toMatchObject({ok: false, code: "session-not-found"});
        const created = await second.create({profile: defaultProfile.id, id: sessionId});
        expect(created).toMatchObject({ok: true});
        if (created.ok) await second.close(created.value.id);
    });

    test("输出 57：打开时缺依赖、之后 Profile 也解析不到，再来插件发布不把占位写进日志；Profile 换了版本回来后写一条 code-updated", async () => {
        const model = createTestModel();
        let real: AnyProfile | undefined = defineProfile({id: "test.flaky", version: "1", name: "f", description: "f", system: "第一版", dependsOn: [counter]}) as AnyProfile;
        const env = {...hostEnv(model), profiles: {resolve: (key: string) => (key === "test.flaky" ? real : undefined)}};
        const before = createAgentHost(env);
        const handle = handleOf(counter);
        before.extensions.prepare(handle);
        before.extensions.published(handle);
        const created = await before.create({profile: "test.flaky"});
        if (!created.ok) throw new Error(created.code);
        await waitIdleWrites(created.value);
        await before.close(created.value.id);

        const after = createAgentHost(env);
        const opened = await after.open(created.value.id);
        if (!opened.ok) throw new Error(opened.code);
        const session = opened.value;
        expect((await session.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        // Profile 不见了、同时提供方来了：留在只读，日志不写占位。
        real = undefined;
        after.profilesChanged(["test.flaky"]);
        const late = handleOf(counter);
        after.extensions.prepare(late);
        after.extensions.published(late);
        await waitIdleWrites(session);
        const changes = async () => dataOf<{reason: string; manifest: readonly {version: string}[]}>((await session.log({afterSeq: 0})).events, "profileChanged");
        expect((await session.snapshot()).readOnly).not.toBeNull();
        expect((await changes()).flatMap((change) => change.manifest).some((item) => item.version === "unknown")).toBe(false);
        expect(await changes()).toHaveLength(1);
        // 回来的是新版本：哈希与日志里记的不同，写一条 code-updated，解除只读，跑新版本。
        real = defineProfile({id: "test.flaky", version: "2", name: "f", description: "f", system: "第二版", dependsOn: [counter]}) as AnyProfile;
        await after.profilesChanged(["test.flaky"]);
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toBeNull();
        expect((await changes()).map((change) => change.reason)).toEqual(["created", "code-updated"]);
        model.script("答");
        const sent = await session.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await session.waitRun(sent.value.runId);
        expect(JSON.stringify(model.requests.at(-1)?.system)).toContain("第二版");
        await after.close(session.id);
    });

    test("输出 57：打开时就缺依赖进只读；提供方晚到后解除，跑的是真的 Profile（系统提示词还在、日志不记占位）", async () => {
        const model = createTestModel();
        const real = defineProfile({id: "test.dependent-real", version: "1", name: "d", description: "d", system: "我是真的 Profile", dependsOn: [counter]}) as AnyProfile;
        const env = {...hostEnv(model), profiles: {resolve: (key: string) => (key === real.id ? real : undefined)}};
        const before = createAgentHost(env);
        const handle = handleOf(counter);
        before.extensions.prepare(handle);
        before.extensions.published(handle);
        const created = await before.create({profile: real.id});
        if (!created.ok) throw new Error(created.code);
        await waitIdleWrites(created.value);
        await before.close(created.value.id);

        // 换一个宿主（例如重启后）打开：这时提供方还没交出扩展。
        const after = createAgentHost(env);
        const opened = await after.open(created.value.id);
        if (!opened.ok) throw new Error(opened.code);
        const session = opened.value;
        expect((await session.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        const late = handleOf(counter);
        after.extensions.prepare(late);
        after.extensions.published(late);
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toBeNull();
        // 装配与打开前那次相同：不写 profileChanged，更不会写版本为 unknown 的占位。
        const changes = dataOf<{manifest: readonly {id: string; version: string}[]}>((await session.log({afterSeq: 0})).events, "profileChanged");
        expect(changes).toHaveLength(1);
        expect(changes.flatMap((change) => change.manifest).some((item) => item.version === "unknown")).toBe(false);
        model.script("答");
        const sent = await session.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await session.waitRun(sent.value.runId);
        expect(JSON.stringify(model.requests.at(-1)?.system)).toContain("我是真的 Profile");
        await after.close(session.id);
    });

    test("输出 57、extensions 的“按需扩展”：声明 install: on-request 的贡献只装到引用它的 Profile；引用缺失时新建 profile-invalid、打开只读，晚到后装上", async () => {
        const model = createTestModel();
        const plain = defineProfile({id: "test.plain", version: "1", name: "p", description: "p"}) as AnyProfile;
        const modal = defineProfile({id: "test.modal", version: "1", name: "m", description: "m", referencedExtensions: ["lab.count"]}) as AnyProfile;
        const env = {...hostEnv(model), profiles: {resolve: (key: string) => [plain, modal].find((profile) => profile.id === key)}};
        const onRequest = () => ({id: counter.id, plugin: "lab", declaration: {install: "on-request" as const}, implementation: () => counter as never});
        const installed = async (session: import("../api/index.js").SessionApi) => (await session.snapshot()).extensions.map((item) => item.id);

        const first = createAgentHost(env);
        expect(await first.create({profile: modal.id})).toMatchObject({ok: false, code: "profile-invalid", detail: {problems: [{code: "referenced-extension-missing", dependency: "lab.count"}]}});
        const handle = onRequest();
        first.extensions.prepare(handle);
        first.extensions.published(handle);
        const without = await first.create({profile: plain.id});
        const withIt = await first.create({profile: modal.id});
        if (!without.ok || !withIt.ok) throw new Error("create failed");
        expect(await installed(without.value)).not.toContain("lab.count");
        expect(await installed(withIt.value)).toContain("lab.count");
        await first.close(without.value.id);
        await first.close(withIt.value.id);

        const second = createAgentHost(env);
        const opened = await second.open(withIt.value.id);
        if (!opened.ok) throw new Error(opened.code);
        expect((await opened.value.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        const late = onRequest();
        second.extensions.prepare(late);
        second.extensions.published(late);
        await waitIdleWrites(opened.value);
        expect((await opened.value.snapshot()).readOnly).toBeNull();
        expect(await installed(opened.value)).toContain("lab.count");
        await second.close(opened.value.id);
    });

    test("extensions 的“按需扩展”：扩展从 Profile 自带改成按需贡献、Profile 改为按 id 引用，旧会话重开后扩展设置还在，写一次 code-updated", async () => {
        const modes = defineExtension({id: "lab.modes", settings: Type.Object({mode: Type.String({default: "normal"})})});
        let profile = defineProfile({id: "test.moved", version: "1", name: "m", description: "m", extensions: [modes]}) as AnyProfile;
        const env = {...hostEnv(), profiles: {resolve: (key: string) => (key === profile.id ? profile : undefined)}};
        const before = createAgentHost(env);
        const created = await before.create({profile: profile.id});
        if (!created.ok) throw new Error(created.code);
        expect(await created.value.changeSettings({commandId: id(), patch: {"lab.modes": {mode: "plan"}}})).toMatchObject({ok: true});
        await before.close(created.value.id);

        profile = defineProfile({id: "test.moved", version: "2", name: "m", description: "m", referencedExtensions: ["lab.modes"]}) as AnyProfile;
        const after = createAgentHost(env);
        const handle = {id: modes.id, plugin: "lab", declaration: {install: "on-request" as const}, implementation: () => modes as never};
        after.extensions.prepare(handle);
        after.extensions.published(handle);
        const opened = await after.open(created.value.id);
        if (!opened.ok) throw new Error(opened.code);
        const snapshot = await opened.value.snapshot();
        expect(snapshot.readOnly).toBeNull();
        expect(snapshot.extensionSettings["lab.modes"]).toEqual({mode: "plan"});
        expect(dataOf<{reason: string}>((await opened.value.log({afterSeq: 0})).events, "profileChanged").map((change) => change.reason)).toEqual(["created", "code-updated"]);
        await after.close(opened.value.id);
        // 迁移只记一次：再重开，装配与上次记的相同，不再写 profileChanged。
        const again = await after.open(created.value.id);
        if (!again.ok) throw new Error(again.code);
        expect(dataOf<{reason: string}>((await again.value.log({afterSeq: 0})).events, "profileChanged").map((change) => change.reason)).toEqual(["created", "code-updated"]);
        expect((await again.value.snapshot()).extensionSettings["lab.modes"]).toEqual({mode: "plan"});
        await after.close(again.value.id);
    });

    test("输出 57：revoke 交回的 Promise 在各会话摘下扩展、清理函数跑完之后完成；运行中的会话等这次运行结束", async () => {
        const log: string[] = [];
        const watcher = defineExtension({id: "lab.watcher", mount: () => () => void log.push("cleanup")});
        const started = gate();
        const release = gate();
        const model = createTestModel();
        const host = createAgentHost(hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]));
        const idle = handleOf(watcher);
        host.extensions.prepare(idle);
        host.extensions.published(idle);
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        await host.extensions.revoke(idle, "uninstalled");
        expect(log).toEqual(["cleanup"]);

        const busy = handleOf(watcher);
        host.extensions.prepare(busy);
        host.extensions.published(busy);
        await waitIdleWrites(created.value);
        const session = created.value;
        model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await session.send({commandId: "run", input: {text: "问"}});
        if (!sent.ok) throw new Error(sent.code);
        await started.promise;
        let revoked = false;
        const revoking = host.extensions.revoke(busy, "uninstalled").then(() => void (revoked = true));
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(revoked).toBe(false);
        release.open();
        await revoking;
        expect(log).toEqual(["cleanup", "cleanup"]);
        await host.close(session.id);
    });

    test("输出 75：关闭时放日志抛错：错误交给调用方，等这个会话的撤回照样完成；底层已放掉的锁不留下", async () => {
        const started = gate();
        const release = gate();
        const model = createTestModel();
        const base = hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]);
        const store: SessionEnv["store"] = {...base.store, close: async (handle) => {
            await base.store.close(handle);
            throw new Error("store-close-error");
        }};
        const host = createAgentHost({...base, store});
        const handle = handleOf(defineExtension({id: "lab.watcher", mount: () => () => undefined}));
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        await waitIdleWrites(created.value);
        model.script({tools: [{tool: "lab.hold"}]});
        const sent = await created.value.send({commandId: "run", input: {text: "问"}});
        if (!sent.ok) throw new Error(sent.code);
        await started.promise;
        const revoking = host.extensions.revoke(handle, "uninstalled");
        const closing = host.close(created.value.id);
        release.open();
        await expect(closing).rejects.toThrow("store-close-error");
        await revoking;
        const reopened = await base.store.open(created.value.id);
        if (!reopened.ok) throw new Error(reopened.code);
        await base.store.close(reopened.value);
    });

    test("输出 57：重新装配中途失败——写日志失败时依赖缺失的只读不解除；宿主建资源失败进只读 reassembly-failed，不抛出、能关闭", async () => {
        const base = hostEnv();
        let failWrites = false;
        const store: SessionEnv["store"] = {...base.store, append: async (handle, events) => (failWrites ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : base.store.append(handle, events))};
        const host = createAgentHost({...base, store});
        const first = handleOf(counter);
        host.extensions.prepare(first);
        host.extensions.published(first);
        const created = await host.create({profile: dependent.id});
        if (!created.ok) throw new Error(created.code);
        host.extensions.revoke(first, "uninstalled");
        await waitIdleWrites(created.value);
        failWrites = true;
        // 补回的是新版本：装配哈希变了，要写 profileChanged（哈希不变时不写日志、直接解除只读）。
        const second = handleOf(defineExtension({...counter, version: "2"}));
        host.extensions.prepare(second);
        host.extensions.published(second);
        await waitIdleWrites(created.value);
        expect((await created.value.snapshot()).readOnly).toEqual({code: "dependency-missing"});

        // 打开时缺依赖、提供方晚到：装配哈希与日志里的相同（不写 profileChanged），装上时扩展写的外部事实写失败，同样不解除。
        const mounting = defineExtension({...counter, mount: (ctx) => ctx.emit("seen")});
        const lateBase = createMemoryStore();
        const before = createAgentHost({...hostEnv(), store: lateBase});
        const plain = handleOf(counter);
        before.extensions.prepare(plain);
        before.extensions.published(plain);
        const kept = await before.create({profile: dependent.id});
        if (!kept.ok) throw new Error(kept.code);
        await waitIdleWrites(kept.value);
        await before.close(kept.value.id);
        let failLate = false;
        const lateStore: SessionEnv["store"] = {...lateBase, append: async (handle, events) => (failLate ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : lateBase.append(handle, events))};
        const reopened = createAgentHost({...hostEnv(), store: lateStore});
        const placeholder = await reopened.open(kept.value.id);
        if (!placeholder.ok) throw new Error(placeholder.code);
        expect((await placeholder.value.snapshot()).readOnly).toEqual({code: "dependency-missing"});
        failLate = true;
        const late = handleOf(mounting);
        reopened.extensions.prepare(late);
        reopened.extensions.published(late);
        await waitIdleWrites(placeholder.value);
        const afterLate = await placeholder.value.snapshot();
        expect(afterLate.status.state).toBe("broken");
        expect(afterLate.readOnly).toEqual({code: "dependency-missing"});
        await reopened.close(kept.value.id);

        let failResources = false;
        const other = createAgentHost({...hostEnv(), resources: () => {
            if (failResources) throw new Error("建资源失败");
            return {read: async () => undefined, resolve: (uri) => uri};
        }});
        const opened = await other.create({profile: defaultProfile.id});
        if (!opened.ok) throw new Error(opened.code);
        failResources = true;
        const handle = handleOf(counter);
        other.extensions.prepare(handle);
        other.extensions.published(handle);
        await waitIdleWrites(opened.value);
        expect((await opened.value.snapshot()).readOnly).toEqual({code: "reassembly-failed"});
        expect((await opened.value.diagnostics()).some((item) => item.code === "reassembly-failed")).toBe(true);
        await other.close((await opened.value.snapshot()).header.id);
    });

    test("输出 57：运行中撤回时，链里还没走到的那层拦截跳过、mount 里拿着的回调不再执行；进行中的反应的输出丢掉", async () => {
        const model = createTestModel();
        const host = createAgentHost(hostEnv(model));
        const outerEntered = gate();
        const outerRelease = gate();
        let innerCalls = 0;
        let callbackRuns = 0;
        let later: (() => void) | null = null;
        // 拦截序按 id：lab.a-outer 在外层，lab.b-inner 在里层。
        const outer = defineExtension({id: "lab.a-outer", intercept: {model: async (request, next) => {
            outerEntered.open();
            await outerRelease.promise;
            return next(request);
        }}});
        const inner = defineExtension({id: "lab.b-inner", intercept: {model: async (request, next) => {
            innerCalls += 1;
            return next(request);
        }}, mount: (ctx) => {
            later = ctx.callback(() => {
                callbackRuns += 1;
            });
        }});
        const handles = [handleOf(outer), handleOf(inner)];
        for (const handle of handles) host.extensions.prepare(handle);
        for (const handle of handles) host.extensions.published(handle);
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        model.script("答");
        const sent = await session.send({commandId: "s1", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await outerEntered.promise;
        host.extensions.revoke(handles[1]!, "deactivated");
        later!();
        outerRelease.open();
        expect((await session.waitRun(sent.value.runId)).reason).toBe("completed");
        expect([innerCalls, callbackRuns]).toEqual([0, 0]);
        await host.close(session.id);

        const reactEntered = gate();
        const reactRelease = gate();
        const reacting = defineExtension({id: "lab.react", events: {leak: ext()}, on: {assistant: async (_event, ctx) => {
            reactEntered.open();
            await reactRelease.promise;
            ctx.emit("leak");
        }}});
        const host2 = createAgentHost(hostEnv(model));
        const reactHandle = handleOf(reacting);
        host2.extensions.prepare(reactHandle);
        host2.extensions.published(reactHandle);
        const created2 = await host2.create({profile: defaultProfile.id});
        if (!created2.ok) throw new Error(created2.code);
        model.script("答");
        const sent2 = await created2.value.send({commandId: "s2", input: {text: "问"}});
        if (!sent2.ok || sent2.value.runId === null) throw new Error("no run");
        await reactEntered.promise;
        host2.extensions.revoke(reactHandle, "deactivated");
        reactRelease.open();
        await created2.value.waitRun(sent2.value.runId);
        expect(types((await created2.value.log({afterSeq: 0})).events)).not.toContain("lab.react/leak");
        expect((await created2.value.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.react")).toBe(true);
        await host2.close(created2.value.id);
    });

    test("输出 57：profilesChanged 让用这个 Profile 的会话重新解析；同哈希也换上新对象，哈希变了写 code-updated；解析不到只读、回来后解除；别的 Profile 的会话不动", async () => {
        const model = createTestModel();
        const live = new Map<string, AnyProfile>([["test.live", defineProfile({id: "test.live", version: "1", name: "l", description: "l", system: "旧的说明"}) as AnyProfile]]);
        const env = hostEnv(model);
        const host = createAgentHost({...env, profiles: {resolve: (key) => live.get(key) ?? env.profiles.resolve(key)}});
        const created = await host.create({profile: "test.live"});
        const other = await host.create({profile: defaultProfile.id});
        if (!created.ok || !other.ok) throw new Error("create failed");
        const session = created.value;
        const reasons = async (target = session) => dataOf<{reason: string}>((await target.log({afterSeq: 0})).events, "profileChanged").map((data) => data.reason);
        const systemOfLast = () => model.requests.at(-1)!.system.map((block) => (block as {text: string}).text).join("");
        const ask = async (text: string) => {
            model.script("好");
            const sent = await session.send({commandId: id(), input: {text}});
            if (!sent.ok || sent.value.runId === null) throw new Error(sent.ok ? "no run" : sent.code);
            await session.waitRun(sent.value.runId);
        };

        // 改了提示词、没升 version：哈希不变，不写日志，下一次请求已用新对象。
        live.set("test.live", defineProfile({id: "test.live", version: "1", name: "l", description: "l", system: "新的说明"}) as AnyProfile);
        await host.profilesChanged(["test.live"]);
        await ask("一");
        expect(systemOfLast()).toContain("新的说明");
        expect(await reasons()).toEqual(["created"]);

        live.set("test.live", defineProfile({id: "test.live", version: "2", name: "l", description: "l", system: "第二版"}) as AnyProfile);
        await host.profilesChanged(["test.live"]);
        expect(await reasons()).toEqual(["created", "code-updated"]);

        live.delete("test.live");
        await host.profilesChanged(["test.live"]);
        expect((await session.snapshot()).readOnly).toEqual({code: "unknown-profile"});
        expect(await session.send({commandId: id(), input: {text: "二"}})).toMatchObject({ok: false, code: "read-only"});

        live.set("test.live", defineProfile({id: "test.live", version: "2", name: "l", description: "l", system: "第二版"}) as AnyProfile);
        await host.profilesChanged(["test.live"]);
        expect((await session.snapshot()).readOnly).toBeNull();
        await ask("三");
        expect(systemOfLast()).toContain("第二版");
        expect(await reasons(other.value)).toEqual(["created"]);
        await host.close(session.id);
        await host.close(other.value.id);
    });

    test("输出 57：运行中 profilesChanged 不换这次运行的 Profile，运行结束后才重新装配，交回的 Promise 等到那时", async () => {
        const model = createTestModel();
        const started = gate();
        const release = gate();
        const live = new Map<string, AnyProfile>([["test.live", defineProfile({id: "test.live", version: "1", name: "l", description: "l", system: "第一版"}) as AnyProfile]]);
        const env = hostEnv(model, [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]);
        const host = createAgentHost({...env, profiles: {resolve: (key) => live.get(key)}});
        const created = await host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await session.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        live.set("test.live", defineProfile({id: "test.live", version: "2", name: "l", description: "l", system: "第二版"}) as AnyProfile);
        let settled = false;
        const changed = host.profilesChanged(["test.live"]).then(() => {
            settled = true;
        });
        expect((await session.snapshot()).pendingReassembly).toEqual({added: [], removed: [], profile: true});
        release.open();
        await session.waitRun(sent.value.runId);
        await changed;
        expect(settled).toBe(true);
        expect(model.requests.at(-1)!.system.map((block) => (block as {text: string}).text).join("")).toContain("第一版");
        expect(dataOf<{reason: string}>((await session.log({afterSeq: 0})).events, "profileChanged").map((data) => data.reason)).toEqual(["created", "code-updated"]);
        await host.close(session.id);
    });

    /** 可改的 Profile 表与按它解析的宿主；`gateResolve` 让下一次解析停在门口，看并发。 */
    function liveHost(model = createTestModel(), tools: {id: string; execute: () => Promise<string> | string}[] = [], disposed = {count: 0}) {
        const live = new Map<string, AnyProfile>();
        let gated: {entered: () => void; release: Promise<void>} | null = null;
        let failNext = false;
        const env = hostEnv(model, tools);
        const host = createAgentHost({
            ...env,
            tools: {...env.tools, create: (toolId) => ({execute: async () => tools.find((tool) => tool.id === toolId)!.execute(), dispose: () => {
                disposed.count += 1;
            }})},
            profiles: {resolve: async (key) => {
                const waiting = gated;
                gated = null;
                if (waiting !== null) {
                    waiting.entered();
                    await waiting.release;
                }
                if (failNext) {
                    failNext = false;
                    throw new Error("resolver unavailable");
                }
                return live.get(key) ?? (await env.profiles.resolve(key));
            }},
        });
        return {
            host, live, model, store: env.store,
            gateResolve() {
                const entered = gate();
                const release = gate();
                gated = {entered: entered.open, release: release.promise};
                return {entered: entered.promise, release: release.open};
            },
            failNextResolve() {
                failNext = true;
            },
        };
    }
    const profileV = (version: string, system: string, extra: Record<string, unknown> = {}) => defineProfile({id: "test.live", version, name: "l", description: "l", system, ...extra}) as AnyProfile;
    const reasonsOf = async (session: import("../api/index.js").SessionApi) => dataOf<{reason: string}>((await session.log({afterSeq: 0})).events, "profileChanged").map((data) => data.reason);

    test("输出 57：重新解析 Profile 时宿主抛错，会话进只读 reassembly-failed 并写诊断，不留未处理的拒绝；期间关闭照样释放会话锁", async () => {
        const t = liveHost();
        t.live.set("test.live", profileV("1", "一"));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        t.failNextResolve();
        await t.host.profilesChanged(["test.live"]);
        expect((await created.value.snapshot()).readOnly).toEqual({code: "reassembly-failed"});
        expect((await created.value.diagnostics()).some((item) => item.code === "reassembly-failed")).toBe(true);
        await t.host.close(created.value.id);

        const again = await t.host.create({profile: "test.live"});
        if (!again.ok) throw new Error(again.code);
        const held = t.gateResolve();
        t.failNextResolve();
        const changing = t.host.profilesChanged(["test.live"]);
        await held.entered;
        const closing = t.host.close(again.value.id);
        held.release();
        await Promise.all([changing, closing]);
        const reopened = await t.store.open(again.value.id);
        expect(reopened.ok).toBe(true);
        if (reopened.ok) await t.store.close(reopened.value);
    });

    test("输出 57：Profile 解析不到、同时撤回一个扩展时，扩展照样摘下，撤回的 Promise 在清理之后完成", async () => {
        const started = gate();
        const release = gate();
        const t = liveHost(createTestModel(), [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]);
        const cleaned = {count: 0};
        const watcher = defineExtension({id: "lab.watch", mount: () => () => {
            cleaned.count += 1;
        }});
        const handle = handleOf(watcher);
        t.host.extensions.prepare(handle);
        t.host.extensions.published(handle);
        t.live.set("test.live", profileV("1", "一"));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        t.model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await created.value.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        t.live.delete("test.live");
        const lost = t.host.profilesChanged(["test.live"]);
        let cleanedAtRevoke = -1;
        const revoked = t.host.extensions.revoke(handle, "deactivated").then(() => {
            cleanedAtRevoke = cleaned.count;
        });
        release.open();
        await created.value.waitRun(sent.value.runId);
        await Promise.all([lost, revoked]);
        expect(cleanedAtRevoke).toBe(1);
        const snapshot = await created.value.snapshot();
        expect([snapshot.readOnly, snapshot.extensions]).toEqual([{code: "unknown-profile"}, []]);
        await t.host.close(created.value.id);
    });

    test("输出 57：用户的 changeProfile 与旧 Profile 的 profilesChanged 交错时，用户的切换不被改回", async () => {
        const t = liveHost();
        t.live.set("test.live", profileV("1", "旧的"));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        // 用户先换 Profile、停在解析新 Profile 上；这时旧 Profile 的代码变了，通知开始重新解析旧的。
        const held = t.gateResolve();
        const switched = created.value.changeProfile({commandId: id(), profile: defaultProfile.id});
        await held.entered;
        t.live.set("test.live", profileV("2", "旧的新版"));
        const changing = t.host.profilesChanged(["test.live"]);
        held.release();
        await Promise.all([changing, switched]);
        expect(await switched).toMatchObject({ok: true});
        await waitIdleWrites(created.value);
        expect((await created.value.snapshot()).profile.id).toBe(defaultProfile.id);
        await t.host.close(created.value.id);
    });

    test("输出 57：Profile 丢了以后，无关扩展的发布不解除只读；回来后回到丢之前的只读原因（例如 tools-missing），不变成可写", async () => {
        const t = liveHost();
        t.live.set("test.live", profileV("1", "一", {tools: {required: ["lab.absent"]}}));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const ran = await session.send({commandId: id(), input: {text: "问"}});
        if (!ran.ok || ran.value.runId === null) throw new Error("no run");
        await session.waitRun(ran.value.runId);
        expect((await session.snapshot()).readOnly).toEqual({code: "tools-missing"});

        t.live.delete("test.live");
        await t.host.profilesChanged(["test.live"]);
        expect((await session.snapshot()).readOnly).toEqual({code: "unknown-profile"});
        const unrelated = handleOf(defineExtension({id: "lab.unrelated"}));
        t.host.extensions.prepare(unrelated);
        t.host.extensions.published(unrelated);
        await waitIdleWrites(session);
        expect((await session.snapshot()).readOnly).toEqual({code: "unknown-profile"});

        t.live.set("test.live", profileV("1", "一", {tools: {required: ["lab.absent"]}}));
        await t.host.profilesChanged(["test.live"]);
        expect((await session.snapshot()).readOnly).toEqual({code: "tools-missing"});
        await t.host.close(session.id);
    });

    test("输出 57：Profile 换了版本、同时有扩展撤回，攒在一起做时原因写 code-updated", async () => {
        const started = gate();
        const release = gate();
        const t = liveHost(createTestModel(), [{id: "lab.hold", execute: async () => {
            started.open();
            await release.promise;
            return "好了";
        }}]);
        const handle = handleOf(counter);
        t.host.extensions.prepare(handle);
        t.host.extensions.published(handle);
        t.live.set("test.live", profileV("1", "一"));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        t.model.script({tools: [{tool: "lab.hold"}]}, "完成");
        const sent = await created.value.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await started.promise;
        t.live.set("test.live", profileV("2", "二"));
        const both = Promise.all([t.host.profilesChanged(["test.live"]), t.host.extensions.revoke(handle, "deactivated")]);
        release.open();
        await created.value.waitRun(sent.value.runId);
        await both;
        expect(await reasonsOf(created.value)).toEqual(["created", "code-updated"]);
        await t.host.close(created.value.id);
    });

    test("输出 57、38：同哈希换对象时卸下旧 Profile 的挂载、换上新的；建过的工具实现释放，下一次调用按新上下文重建", async () => {
        const disposed = {count: 0};
        const t = liveHost(createTestModel(), [{id: "lab.read", execute: () => "读到了"}], disposed);
        const log: string[] = [];
        const withMount = (label: string) => profileV("1", label, {mount: () => {
            log.push(`mount:${label}`);
            return () => log.push(`cleanup:${label}`);
        }});
        t.live.set("test.live", withMount("旧"));
        const created = await t.host.create({profile: "test.live"});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        t.model.script({tools: [{tool: "lab.read"}]}, "好");
        const first = await session.send({commandId: id(), input: {text: "读"}});
        if (!first.ok || first.value.runId === null) throw new Error("no run");
        await session.waitRun(first.value.runId);
        expect(disposed.count).toBe(0);

        t.live.set("test.live", withMount("新"));
        await t.host.profilesChanged(["test.live"]);
        expect(log).toEqual(["mount:旧", "cleanup:旧", "mount:新"]);
        expect(disposed.count).toBe(1);
        expect(await reasonsOf(session)).toEqual(["created"]);
        t.model.script({tools: [{tool: "lab.read"}]}, "好");
        const second = await session.send({commandId: id(), input: {text: "再读"}});
        if (!second.ok || second.value.runId === null) throw new Error("no run");
        await session.waitRun(second.value.runId);
        expect(t.model.requests.at(-1)!.system.map((block) => (block as {text: string}).text).join("")).toContain("新");
        await t.host.close(session.id);
    });

    test("输出 57：会话还在建时到达的 profilesChanged 与扩展发布，建好后补上，不会漏", async () => {
        const live = new Map<string, AnyProfile>([["test.live", profileV("1", "建的时候的")]]);
        const entered = gate();
        const release = gate();
        let first = true;
        const env = hostEnv();
        const host = createAgentHost({...env, profiles: {resolve: async (key) => {
            // 建会话时解析到的是那一刻的 Profile，然后停在门口。
            const now = live.get(key);
            if (first) {
                first = false;
                entered.open();
                await release.promise;
            }
            return now;
        }}});
        const creating = host.create({profile: "test.live"});
        await entered.promise;
        live.set("test.live", profileV("2", "建好之后的"));
        await host.profilesChanged(["test.live"]);
        const handle = handleOf(counter);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        release.open();
        const created = await creating;
        if (!created.ok) throw new Error(created.code);
        await waitIdleWrites(created.value);
        const snapshot = await created.value.snapshot();
        expect(snapshot.extensions.map((item) => item.id)).toEqual(["lab.count"]);
        expect(await reasonsOf(created.value)).toContain("code-updated");
        await host.close(created.value.id);
    });

    test("诊断查询按 afterSeq、extension、level 过滤", async () => {
        const host = createAgentHost(hostEnv());
        const failing = (extensionId: string) => handleOf(defineExtension({id: extensionId, mount: () => {
            throw new Error(`${extensionId} failed`);
        }}));
        for (const handle of [failing("lab.one"), failing("lab.two")]) {
            host.extensions.prepare(handle);
            host.extensions.published(handle);
        }
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const all = await created.value.diagnostics();
        const failed = all.filter((item) => item.extension === "lab.one" || item.extension === "lab.two");
        expect(failed.length).toBe(2);
        expect((await created.value.diagnostics({extension: "lab.two"})).map((item) => item.extension)).toEqual(["lab.two"]);
        const level = failed[0]!.level;
        expect((await created.value.diagnostics({level})).every((item) => item.level === level)).toBe(true);
        const latest = Math.max(...all.map((item) => item.lastSeq));
        expect(await created.value.diagnostics({afterSeq: latest})).toEqual([]);
        await host.close(created.value.id);
    });

    test("session 输出 19：后台会话写进会话头与列表；fork 出来的不继承", async () => {
        const env = hostEnv();
        const host = createAgentHost(env);
        const created = await host.create({profile: defaultProfile.id, background: true});
        if (!created.ok) throw new Error(created.code);
        const forked = await created.value.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        const listed = await env.store.list();
        if (!listed.ok) throw new Error(listed.code);
        expect(listed.value.map((entry) => [entry.id, entry.background]).sort()).toEqual([[created.value.id, true], [forked.value.sessionId, false]].sort());
        expect((await created.value.snapshot()).header.background).toBe(true);
        await host.close(created.value.id);
    });

    test("session 输出 25、26：owner 写进会话头与索引；不合规则得 invalid-owner、不落盘；fork 不继承；会话头改不动；header 不打开会话", async () => {
        const env = hostEnv();
        const host = createAgentHost(env);
        for (const owner of [{plugin: "", id: "lyra"}, {plugin: "nbook.bots", id: "x".repeat(129)}, {plugin: "nbook.bots", id: "a/b"}]) {
            expect(await host.create({profile: defaultProfile.id, id: "bot-bad", owner})).toMatchObject({ok: false, code: "invalid-owner"});
        }
        expect(await env.store.header("bot-bad")).toMatchObject({ok: false, code: "session-not-found"});
        const owner = {plugin: "nbook.bots", id: "x".repeat(128)};
        const result = {mode: "optional" as const, schema: {type: "object", properties: {answer: {type: "string"}}}};
        const created = await host.create({profile: defaultProfile.id, id: "bot-lyra", owner, result});
        if (!created.ok) throw new Error(created.code);
        // 调用方之后改自己的参数、改快照里交出的会话头，都影响不到会话。
        owner.id = "changed";
        result.schema.properties.answer.type = "number";
        const header = (await created.value.snapshot()).header;
        expect(header.owner).toEqual({plugin: "nbook.bots", id: "x".repeat(128)});
        expect(() => Object.assign(header.owner!, {id: "forged"})).toThrow(TypeError);
        expect(() => Object.assign((header.result!.schema as {properties: {answer: object}}).properties.answer, {type: "number"})).toThrow(TypeError);
        expect((header.result!.schema as {properties: {answer: {type: string}}}).properties.answer.type).toBe("string");
        const forked = await created.value.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        const listed = await env.store.list();
        if (!listed.ok) throw new Error(listed.code);
        expect(Object.fromEntries(listed.value.map((entry) => [entry.id, entry.owner ?? null]))).toEqual({"bot-lyra": {plugin: "nbook.bots", id: "x".repeat(128)}, [forked.value.sessionId]: null});
        await host.close(created.value.id);
        // header 不打开会话：读完之后照样能打开（没人拿着锁），读到的与打开后的会话头相同。
        const read = await host.header("bot-lyra");
        expect(read).toEqual({ok: true, value: header});
        expect(() => Object.assign((read as {value: typeof header}).value.owner!, {id: "forged"})).toThrow(TypeError);
        const reopened = await host.open("bot-lyra");
        if (!reopened.ok) throw new Error(reopened.code);
        expect((await reopened.value.snapshot()).header).toEqual(header);
        await host.close("bot-lyra");
    });

    /** 换 Profile 时装上的慢扩展：第一份装上停在闸门上；记下每一份的进出，`live` 是装上了还没清理的份数。 */
    function slowMount() {
        const entered = gate();
        const release = gate();
        const calls: string[] = [];
        const signals: AbortSignal[] = [];
        let count = 0;
        let live = 0;
        let maxLive = 0;
        const extension = defineExtension({id: "lab.slow", mount: async (ctx) => {
            const n = (count += 1);
            signals.push(ctx.signal);
            live += 1;
            maxLive = Math.max(maxLive, live);
            calls.push(`slow#${n}-enter`);
            if (n === 1) {
                entered.open();
                await release.promise;
            }
            calls.push(`slow#${n}-mounted`);
            return () => {
                live -= 1;
                calls.push(`slow#${n}-cleanup`);
            };
        }});
        const profile = defineProfile({id: "test.slow", version: "1", name: "s", description: "s", extensions: [extension]}) as AnyProfile;
        const plug = defineExtension({id: "lab.plug", mount: () => {
            calls.push("plug-mounted");
            return () => {
                calls.push("plug-cleanup");
            };
        }});
        return {entered, release, calls, signals, profile, plug, maxLive: () => maxLive};
    }

    test("输出 57、38：换 Profile 正在装上时发布插件：重新装配等这次装上做完再摘下、重装，同一个扩展不会同时装着两份，先装上的那份照样清理", async () => {
        const slow = slowMount();
        const host = createAgentHost({...hostEnv(), profiles: {resolve: (key) => [defaultProfile, slow.profile].find((profile) => profile.id === key)}});
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const changing = session.changeProfile({commandId: id(), profile: slow.profile.id});
        await slow.entered.promise;
        const handle = handleOf(slow.plug);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        slow.release.open();
        expect(await changing).toMatchObject({ok: true, value: {changed: true}});
        await waitIdleWrites(session);
        expect((await session.snapshot()).extensions.map((item) => [item.id, item.status])).toEqual([["lab.plug", "active"], ["lab.slow", "active"]]);
        await host.close(session.id);
        expect(slow.maxLive()).toBe(1);
        expect(slow.calls).toEqual(["slow#1-enter", "slow#1-mounted", "slow#1-cleanup", "plug-mounted", "slow#2-enter", "slow#2-mounted", "slow#2-cleanup", "plug-cleanup"]);
        expect(slow.signals.map((signal) => signal.aborted)).toEqual([true, true]);
    });

    test("输出 53、57：换 Profile 正在装上、发布插件排下的重新装配还在等它时关闭：关闭等这次装上做完再摘下，它的清理与信号照常触发，重新装配不再做", async () => {
        const slow = slowMount();
        const host = createAgentHost({...hostEnv(), profiles: {resolve: (key) => [defaultProfile, slow.profile].find((profile) => profile.id === key)}});
        const created = await host.create({profile: defaultProfile.id});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;
        const changing = session.changeProfile({commandId: id(), profile: slow.profile.id});
        await slow.entered.promise;
        const handle = handleOf(slow.plug);
        host.extensions.prepare(handle);
        host.extensions.published(handle);
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        let closed = false;
        const closing = host.close(session.id).then(() => {
            closed = true;
        });
        for (let i = 0; i < 10; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
        expect(closed).toBe(false);
        slow.release.open();
        await closing;
        await changing;
        expect(slow.calls).toEqual(["slow#1-enter", "slow#1-mounted", "slow#1-cleanup"]);
        expect(slow.signals.map((signal) => signal.aborted)).toEqual([true]);
    });

    describe("日志坏了之后的扩展（runtime.md 输出 128）", () => {
        test("坏的那一刻扩展先全部失效、再发 broken 状态帧：状态帧的订阅者与别的扩展的中止监听都调不到回调，外部写入写诊断 late-result-dropped", async () => {
            const calls: string[] = [];
            const second = {signal: null as AbortSignal | null, callback: (): void => undefined, emit: (): void => undefined};
            // 装配序 lab.a 在前：句柄坏时它的信号先触发，监听里调 lab.b 的回调、替它写外部事实，这时 lab.b 的信号还没轮到。
            const first = defineExtension({id: "lab.a", mount: (ctx) => {
                ctx.signal.addEventListener("abort", () => {
                    second.callback();
                    second.emit();
                });
            }});
            const other = defineExtension({id: "lab.b", events: {bang: ext()}, mount: (ctx) => {
                second.signal = ctx.signal;
                second.callback = ctx.callback(() => void calls.push("lab.b 的回调"));
                second.emit = () => ctx.emit("bang");
            }});
            const host = createAgentHost({...hostEnv(), store: failTitles(createMemoryStore())});
            for (const extension of [first, other]) {
                const handle = handleOf(extension);
                host.extensions.prepare(handle);
                host.extensions.published(handle);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            session.subscribe((frame) => {
                if (frame.type !== "status" || frame.status.state !== "broken") return;
                calls.push(`状态帧：lab.b 的信号${second.signal!.aborted ? "已" : "未"}触发`);
                second.callback();
            });
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            expect(calls).toEqual(["状态帧：lab.b 的信号已触发"]);
            expect((await session.diagnostics({extension: "lab.b"})).map((item) => item.code)).toContain("late-result-dropped");
            await host.close(session.id);
        });

        test("输出 51、128：压缩拦截在坏了之后才调 next：还没进的拦截层不进入，压缩方法不开始", async () => {
            const model = createTestModel();
            const calls: string[] = [];
            const entered = gate();
            const release = gate();
            const nextDone = gate();
            const outer = defineExtension({id: "lab.a-outer", intercept: {compaction: async (job, next) => {
                entered.open();
                await release.promise;
                try {
                    return await next(job);
                } finally {
                    nextDone.open();
                }
            }}});
            const inner = defineExtension({id: "lab.b-inner", intercept: {compaction: (job, next) => {
                calls.push("里层拦截");
                return next(job);
            }}});
            const host = createAgentHost({...hostEnv(model), store: failTitles(createMemoryStore()), compaction: {order: {onThreshold: ["lab.summary"]}, methods: {"lab.summary": async () => {
                calls.push("压缩方法");
                return {failed: "fixture"};
            }}}});
            for (const extension of [outer, inner]) {
                const handle = handleOf(extension);
                host.extensions.prepare(handle);
                host.extensions.published(handle);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script("答");
            const seeded = await session.send({commandId: id(), input: {text: "问"}});
            if (!seeded.ok || seeded.value.runId === null) throw new Error("no run");
            await session.waitRun(seeded.value.runId);
            const compacting = await session.compact({commandId: id()});
            if (!compacting.ok || compacting.value.runId === undefined) throw new Error("compact did not start a run");
            await entered.promise;
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            expect((await session.waitRun(compacting.value.runId)).error).toMatchObject({code: "log-broken"});
            release.open();
            await nextDone.promise;
            expect(calls).toEqual([]);
            await host.close(session.id);
        });

        test("输出 51：运行在边界上等旧工具释放时被中止，之后不再为压缩算请求，扩展的槽不再被调用", async () => {
            const model = createTestModel();
            const toolStarted = gate();
            const toolRelease = gate();
            const disposeEntered = gate();
            const disposeRelease = gate();
            const declared = ["lab.hold"];
            const slot = {calls: 0};
            const slotted = defineExtension({id: "lab.slot", contribute: {note: {value: () => {
                slot.calls += 1;
                return "槽";
            }}}});
            const base = hostEnv(model);
            const host = createAgentHost({
                ...base,
                tools: {
                    declarations: () => declared.map((toolId) => ({id: toolId, description: toolId, parameters: {type: "object"}, provider: "test", version: "1", finish: false, concurrency: "exclusive" as const, strict: false, effect: "read" as const})),
                    create: () => ({execute: async () => {
                        toolStarted.open();
                        await toolRelease.promise;
                        return "好了";
                    }, dispose: async () => {
                        disposeEntered.open();
                        await disposeRelease.promise;
                    }}),
                },
                compaction: {order: {onThreshold: ["lab.summary"]}, methods: {"lab.summary": async () => ({failed: "fixture"})}},
            });
            const handle = handleOf(slotted);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            // 这条回复的用量超过触发点：下一个边界要压缩；工具在这次调用里撤掉，边界先释放它的实现。
            model.script({tools: [{tool: "lab.hold"}], usage: {cacheRead: 90_000}}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            const runId = sent.value.runId;
            await toolStarted.promise;
            declared.length = 0;
            toolRelease.open();
            await disposeEntered.promise;
            const stopping = session.abort({commandId: id()});
            await waitUntil("停止已受理", async () => (await session.snapshot()).status.state === "aborting");
            const before = slot.calls;
            disposeRelease.open();
            await stopping;
            expect((await session.waitRun(runId)).reason).toBe("aborted");
            expect(slot.calls).toBe(before);
            await host.close(session.id);
        });
    });

    describe("坏会话上的撤回（runtime.md 输出 129、验收 22）", () => {
        /** 带清理函数的扩展：记下 mount 拿到的信号与清理被调用的次数。 */
        function cleanable(extensionId: string) {
            const record = {cleaned: 0, signals: [] as AbortSignal[]};
            const extension = defineExtension({id: extensionId, mount: (ctx) => {
                record.signals.push(ctx.signal);
                return () => {
                    record.cleaned += 1;
                };
            }});
            return {extension, record};
        }
        /** 用 mount 里 `ctx.callback` 包的回调写一条外部事实；配合 `failType` 让句柄在任何时候坏掉（不经指令，指令要等重新装配）。 */
        function breaker() {
            const fire = {boom: (): void => {
                throw new Error("breaker is not mounted");
            }};
            const extension = defineExtension({id: "lab.a-breaker", events: {boom: ext()}, mount: (ctx) => {
                fire.boom = ctx.callback(() => ctx.emit("boom"));
            }});
            return {extension, fire};
        }
        const failType = (type: string) => (store: LogStore): LogStore => ({...store, append: async (handle, events) => (events.some((event) => event.type === type) ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))});
        /** 不等一个 Promise，只记下它是否已完成。 */
        function track(promise: Promise<unknown>) {
            const tracked = {done: false};
            void promise.then(() => {
                tracked.done = true;
            });
            return tracked;
        }
        function holding() {
            const started = gate();
            const release = gate();
            return {started, release, tool: {id: "lab.hold", execute: async () => {
                started.open();
                await release.promise;
                return "好了";
            }}};
        }

        test("空闲时坏了：revoke 在清理跑完之后完成；关闭不再调这个清理", async () => {
            const {extension, record} = cleanable("lab.clean");
            const host = createAgentHost({...hostEnv(), store: failTitles(createMemoryStore())});
            const handle = handleOf(extension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            expect(record.signals).toHaveLength(1);
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            expect([record.signals[0]!.aborted, record.cleaned]).toEqual([true, 0]);
            await host.extensions.revoke(handle, "deactivated");
            expect(record.cleaned).toBe(1);
            // 摘下的在快照里报 revoked，与运行中撤回的一样（runtime.md 输出 128：快照不另加“失效”）。
            expect((await session.snapshot()).extensions.map((item) => [item.id, item.status])).toEqual([["lab.clean", "revoked"]]);
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("空闲时撤回、排在停在解析上的重新装配后面时坏了：快照报 revoked，待做的重新装配为 null", async () => {
            const resolveGate = gate();
            const resolving = {held: false, entered: false};
            const broke = breaker();
            const {extension, record} = cleanable("lab.z-clean");
            const base = hostEnv();
            const host = createAgentHost({...base, store: failType("lab.a-breaker/boom")(createMemoryStore()), profiles: {resolve: async (key) => {
                if (resolving.held) {
                    resolving.entered = true;
                    await resolveGate.promise;
                }
                return base.profiles.resolve(key);
            }}});
            const breakerHandle = handleOf(broke.extension);
            const handle = handleOf(extension);
            for (const each of [breakerHandle, handle]) {
                host.extensions.prepare(each);
                host.extensions.published(each);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            // 空闲时改 Profile：重新装配马上开始、停在解析上；随后的撤回攒在它后面，不进运行中撤回的那条路。
            resolving.held = true;
            const changing = track(host.profilesChanged([defaultProfile.id]));
            await waitUntil("重新装配停在解析 Profile 上", () => resolving.entered);
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            expect((await session.snapshot()).pendingReassembly).toEqual({added: [], removed: ["lab.z-clean"], profile: true});
            broke.fire.boom();
            await waitUntil("坏了之后 revoke 完成", () => revoking.done && changing.done);
            expect(record.cleaned).toBe(1);
            const snapshot = await session.snapshot();
            expect(snapshot.extensions.map((item) => [item.id, item.status])).toEqual([["lab.a-breaker", "active"], ["lab.z-clean", "revoked"]]);
            expect(snapshot.pendingReassembly).toBeNull();
            resolveGate.open();
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("运行停在不退出的工具里时坏了：revoke 不等运行退出，清理跑完就完成", async () => {
            const model = createTestModel();
            const hold = holding();
            const {extension, record} = cleanable("lab.clean");
            const host = createAgentHost({...hostEnv(model, [hold.tool]), store: failTitles(createMemoryStore())});
            const handle = handleOf(extension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            // 工具还停着（release 没开）：revoke 完成只能来自直接摘下，不来自运行收口之后的重新装配。
            await waitUntil("坏会话上的 revoke 完成", () => revoking.done);
            expect(record.cleaned).toBe(1);
            hold.release.open();
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("它自己的拦截停着不返回时坏了：revoke 不等这次拦截返回，清理跑完就完成；关闭不再调", async () => {
            const model = createTestModel();
            const entered = gate();
            const release = gate();
            const intercept = {returned: false};
            const record = {cleaned: 0};
            const extension = defineExtension({id: "lab.stuck", intercept: {model: async (request, next) => {
                entered.open();
                await release.promise;
                intercept.returned = true;
                return next(request);
            }}, mount: () => () => {
                record.cleaned += 1;
            }});
            const host = createAgentHost({...hostEnv(model), store: failTitles(createMemoryStore())});
            const handle = handleOf(extension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script("答");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await entered.promise;
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            // 拦截还停着（release 没开）：revoke 完成说明它没等这次扩展调用返回。
            await waitUntil("坏会话上的 revoke 完成", () => revoking.done);
            expect([intercept.returned, record.cleaned]).toEqual([false, 1]);
            release.open();
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("运行中撤回、排着重新装配时坏了：等着的 revoke 在清理跑完后完成（清理停着时不完成），待做的重新装配清空", async () => {
            const model = createTestModel();
            const hold = holding();
            const cleanupEntered = gate();
            const cleanupRelease = gate();
            const record = {cleaned: 0};
            const extension = defineExtension({id: "lab.clean", mount: () => async () => {
                cleanupEntered.open();
                await cleanupRelease.promise;
                record.cleaned += 1;
            }});
            const host = createAgentHost({...hostEnv(model, [hold.tool]), store: failTitles(createMemoryStore())});
            const handle = handleOf(extension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            expect((await session.snapshot()).pendingReassembly).toEqual({added: [], removed: ["lab.clean"]});
            expect([revoking.done, record.cleaned]).toEqual([false, 0]);
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            await cleanupEntered.promise;
            // 清理停在闸门上：先让已排下的微任务都走完，撤回仍不能完成（runtime.md 输出 129：等清理跑完，不是等它开始）。
            await new Promise<void>((resolve) => setImmediate(resolve));
            expect([revoking.done, record.cleaned]).toEqual([false, 0]);
            expect((await session.snapshot()).pendingReassembly).toBeNull();
            cleanupRelease.open();
            await waitUntil("清理跑完之后等着的 revoke 完成", () => revoking.done);
            expect(record.cleaned).toBe(1);
            hold.release.open();
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("运行中撤回两个扩展后坏了：各自的 revoke 只等自己的清理，一个卡住的清理（等到时限）不拖住另一个", async () => {
            const model = createTestModel();
            const hold = holding();
            const clock = createTestClock();
            const quick = cleanable("lab.quick");
            const stuckEntered = gate();
            const stuckRelease = gate();
            const stuck = defineExtension({id: "lab.stuck", timeoutMs: 200, mount: () => async () => {
                stuckEntered.open();
                await stuckRelease.promise;
            }});
            const host = createAgentHost({...hostEnv(model, [hold.tool]), clock, store: failTitles(createMemoryStore())});
            const quickHandle = handleOf(quick.extension);
            const stuckHandle = handleOf(stuck);
            for (const each of [quickHandle, stuckHandle]) {
                host.extensions.prepare(each);
                host.extensions.published(each);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            const revokingQuick = track(host.extensions.revoke(quickHandle, "deactivated"));
            const revokingStuck = track(host.extensions.revoke(stuckHandle, "deactivated"));
            expect((await session.snapshot()).pendingReassembly).toEqual({added: [], removed: ["lab.quick", "lab.stuck"]});
            expect(await session.setTitle({commandId: id(), title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
            await stuckEntered.promise;
            await waitUntil("lab.quick 清理完就撤回完成", () => revokingQuick.done);
            expect([quick.record.cleaned, revokingStuck.done]).toEqual([1, false]);
            await clock.advance(200);
            await waitUntil("lab.stuck 的清理到时限后撤回完成", () => revokingStuck.done);
            stuckRelease.open();
            hold.release.open();
            await host.close(session.id);
            expect(quick.record.cleaned).toBe(1);
        });

        test("profilesChanged 撤掉 Profile 里的扩展、写 profileChanged 时坏了：旧扩展照样直接摘下、清理一次，新的不装；profilesChanged 等清理跑完；关闭不再调", async () => {
            const counts = {cleaned: 0, mountedNew: 0};
            const cleanupGate = gate();
            const local = defineExtension({id: "test.local", mount: () => async () => {
                counts.cleaned += 1;
                await cleanupGate.promise;
            }});
            const replacement = defineExtension({id: "test.replacement", mount: () => {
                counts.mountedNew += 1;
            }});
            const older = defineProfile({id: "test.versioned", version: "1", name: "v", description: "v", system: "旧", extensions: [local]}) as AnyProfile;
            const newer = defineProfile({id: "test.versioned", version: "2", name: "v", description: "v", system: "新", extensions: [replacement]}) as AnyProfile;
            let current = older;
            // 新建会话那一批也带 profileChanged（原因 created）：只拦重新装配写的 code-updated。
            const store = createMemoryStore();
            const failing: LogStore = {...store, append: async (handle, events) => (events.some((event) => event.type === "profileChanged" && (event.data as {reason?: string}).reason === "code-updated") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))};
            const versioned = createAgentHost({...hostEnv(), store: failing, profiles: {resolve: () => current}});
            const created = await versioned.create({profile: older.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            current = newer;
            const changing = track(versioned.profilesChanged([older.id]));
            await waitUntil("旧扩展的清理开始", () => counts.cleaned === 1);
            expect((await session.snapshot()).status.state).toBe("broken");
            // 交回的 Promise 等这个 Profile 撤掉的旧扩展清理完：清理停着时不完成（runtime.md 输出 129）。
            await new Promise<void>((resolve) => setImmediate(resolve));
            expect(changing.done).toBe(false);
            cleanupGate.open();
            await waitUntil("profilesChanged 在清理跑完后完成", () => changing.done);
            expect(counts).toEqual({cleaned: 1, mountedNew: 0});
            await versioned.close(session.id);
            expect(counts).toEqual({cleaned: 1, mountedNew: 0});
        });

        test("重新装配做到一半（等 Profile 解析）时坏了：revoke 不等解析，清理跑完就完成；之后解析回来也不再摘第二次", async () => {
            const model = createTestModel();
            const hold = holding();
            const resolveGate = gate();
            const resolving = {held: false, entered: false};
            const broke = breaker();
            const {extension, record} = cleanable("lab.z-clean");
            const base = hostEnv(model, [hold.tool]);
            const host = createAgentHost({...base, store: failType("lab.a-breaker/boom")(createMemoryStore()), profiles: {resolve: async (key) => {
                if (resolving.held) {
                    resolving.entered = true;
                    await resolveGate.promise;
                }
                return base.profiles.resolve(key);
            }}});
            const breakerHandle = handleOf(broke.extension);
            const handle = handleOf(extension);
            for (const each of [breakerHandle, handle]) {
                host.extensions.prepare(each);
                host.extensions.published(each);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            // 运行中撤回并改 Profile：两者攒进同一次重新装配，运行收口后开始，停在解析 Profile 上。
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            const changing = track(host.profilesChanged([defaultProfile.id]));
            resolving.held = true;
            hold.release.open();
            await session.waitRun(sent.value.runId);
            await waitUntil("重新装配停在解析 Profile 上", () => resolving.entered);
            expect([revoking.done, record.cleaned]).toEqual([false, 0]);
            broke.fire.boom();
            await waitUntil("坏了之后 revoke 完成", () => revoking.done);
            expect(record.cleaned).toBe(1);
            await waitUntil("同一次重新装配的其它等待者也放行", () => changing.done);
            resolveGate.open();
            await host.close(session.id);
            expect(record.cleaned).toBe(1);
        });

        test("mount 还没返回时撤回：revoke 不等它；它返回之后清理立刻被调，关闭不再调", async () => {
            const broke = breaker();
            const mountEntered = gate();
            const mountRelease = gate();
            const slow = {cleaned: 0, signals: [] as AbortSignal[]};
            const slowExtension = defineExtension({id: "lab.z-slow", mount: async (ctx) => {
                slow.signals.push(ctx.signal);
                mountEntered.open();
                await mountRelease.promise;
                return () => {
                    slow.cleaned += 1;
                };
            }});
            const host = createAgentHost({...hostEnv(), store: failType("lab.a-breaker/boom")(createMemoryStore())});
            const breakerHandle = handleOf(broke.extension);
            host.extensions.prepare(breakerHandle);
            host.extensions.published(breakerHandle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            // 发布后重新装配：先重装 lab.a-breaker，再装 lab.z-slow，停在它的 mount 里。
            const handle = handleOf(slowExtension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            await mountEntered.promise;
            broke.fire.boom();
            // 这条外部事实排进队列写，写失败时句柄坏掉，还没返回的 mount 的信号随之触发（runtime.md 输出 128）。
            await waitUntil("句柄坏了、lab.z-slow 的信号触发", () => slow.signals.length === 1 && slow.signals[0]!.aborted);
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            await waitUntil("mount 还没返回时 revoke 完成", () => revoking.done);
            expect(slow.cleaned).toBe(0);
            mountRelease.open();
            await waitUntil("mount 返回后清理被调", () => slow.cleaned === 1);
            await host.close(session.id);
            expect(slow.cleaned).toBe(1);
        });

        test("mount 还没返回时撤回、它超过时限才返回：交回的清理照调一次，关闭不再调", async () => {
            const broke = breaker();
            const mountEntered = gate();
            const mountRelease = gate();
            const slow = {cleaned: 0};
            const slowExtension = defineExtension({id: "lab.z-slow", timeoutMs: 1_000, mount: async () => {
                mountEntered.open();
                await mountRelease.promise;
                return () => {
                    slow.cleaned += 1;
                };
            }});
            const clock = createTestClock();
            const host = createAgentHost({...hostEnv(), clock, store: failType("lab.a-breaker/boom")(createMemoryStore())});
            const breakerHandle = handleOf(broke.extension);
            host.extensions.prepare(breakerHandle);
            host.extensions.published(breakerHandle);
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            const handle = handleOf(slowExtension);
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            await mountEntered.promise;
            broke.fire.boom();
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            await waitUntil("mount 还没返回时 revoke 完成", () => revoking.done);
            await clock.advance(1_000);
            await waitUntil("lab.z-slow 的 mount 超时", async () => (await session.diagnostics({extension: "lab.z-slow"})).some((item) => item.code === "mount-timeout"));
            expect(slow.cleaned).toBe(0);
            mountRelease.open();
            await waitUntil("超时之后才返回的 mount，清理照样被调", () => slow.cleaned === 1);
            await host.close(session.id);
            expect(slow.cleaned).toBe(1);
        });

        test("关闭途中清理时句柄坏了：每个清理恰好调一次，等着的 revoke 在自己的清理跑完之后完成、不等排在后面的清理", async () => {
            const model = createTestModel();
            const hold = holding();
            const calls = {"lab.a-breaker": 0, "lab.m-target": 0, "lab.z-last": 0};
            const breakerSignals: AbortSignal[] = [];
            const fire = {boom: (): void => {
                throw new Error("breaker is not mounted");
            }};
            // 关闭按装上的逆序清理，lab.a-breaker 排在 lab.m-target 之后；它的清理停着时，等 lab.m-target 的撤回照样完成。
            const breakerCleanupGate = gate();
            const breakerExtension = defineExtension({id: "lab.a-breaker", events: {boom: ext()}, mount: (ctx) => {
                breakerSignals.push(ctx.signal);
                fire.boom = ctx.callback(() => ctx.emit("boom"));
                return async () => {
                    calls["lab.a-breaker"] += 1;
                    await breakerCleanupGate.promise;
                };
            }});
            const cleanupGate = gate();
            const observed = {revoking: {done: false}, revokeDoneWhenTargetCleaned: null as boolean | null};
            const target = defineExtension({id: "lab.m-target", mount: () => async () => {
                calls["lab.m-target"] += 1;
                if (calls["lab.m-target"] > 1) return;
                // 关闭摘到这里时，让还装着的 lab.a-breaker 写一条会失败的外部事实：关闭不在队列项里，这条写入马上执行、写坏句柄。
                fire.boom();
                await cleanupGate.promise;
                observed.revokeDoneWhenTargetCleaned = observed.revoking.done;
            }});
            const last = defineExtension({id: "lab.z-last", mount: () => () => {
                calls["lab.z-last"] += 1;
            }});
            const host = createAgentHost({...hostEnv(model, [hold.tool]), store: failType("lab.a-breaker/boom")(createMemoryStore())});
            const handles = [breakerExtension, target, last].map((extension) => handleOf(extension));
            for (const each of handles) {
                host.extensions.prepare(each);
                host.extensions.published(each);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            // 运行中撤回：攒进待做的重新装配、等运行收口；关闭开始之后不再重新装配，lab.m-target 留给关闭摘下。
            observed.revoking = track(host.extensions.revoke(handles[1]!, "deactivated"));
            expect((await session.snapshot()).pendingReassembly).toEqual({added: [], removed: ["lab.m-target"]});
            const closing = host.close(session.id);
            hold.release.open();
            // 句柄坏的那一刻全部扩展的信号触发（runtime.md 输出 128），含关闭还没摘到的 lab.a-breaker。
            await waitUntil("关闭清理 lab.m-target 时句柄坏了", () => breakerSignals[0]?.aborted === true);
            cleanupGate.open();
            await waitUntil("lab.a-breaker 的清理开始", () => calls["lab.a-breaker"] === 1);
            await waitUntil("撤回在 lab.m-target 清理完就完成，不等 lab.a-breaker 停着的清理", () => observed.revoking.done);
            breakerCleanupGate.open();
            await closing;
            expect(calls).toEqual({"lab.a-breaker": 1, "lab.m-target": 1, "lab.z-last": 1});
            expect(observed.revokeDoneWhenTargetCleaned).toBe(false);
        });

        test("关闭在等停在解析上的重新装配时句柄坏了：revoke 不等关闭，清理跑完就完成；关闭不再调", async () => {
            const model = createTestModel();
            const hold = holding();
            const resolveGate = gate();
            const resolving = {held: false, entered: false};
            const broke = breaker();
            const {extension, record} = cleanable("lab.z-clean");
            const base = hostEnv(model, [hold.tool]);
            const host = createAgentHost({...base, store: failType("lab.a-breaker/boom")(createMemoryStore()), profiles: {resolve: async (key) => {
                if (resolving.held) {
                    resolving.entered = true;
                    await resolveGate.promise;
                }
                return base.profiles.resolve(key);
            }}});
            const breakerHandle = handleOf(broke.extension);
            const handle = handleOf(extension);
            for (const each of [breakerHandle, handle]) {
                host.extensions.prepare(each);
                host.extensions.published(each);
            }
            const created = await host.create({profile: defaultProfile.id});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            model.script({tools: [{tool: "lab.hold"}]}, "完成");
            const sent = await session.send({commandId: id(), input: {text: "问"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("no run");
            await hold.started.promise;
            const revoking = track(host.extensions.revoke(handle, "deactivated"));
            void host.profilesChanged([defaultProfile.id]);
            resolving.held = true;
            hold.release.open();
            await session.waitRun(sent.value.runId);
            await waitUntil("重新装配停在解析 Profile 上", () => resolving.entered);
            // 关闭先等进行中的重新装配（runtime.md 输出 53），这里一直等着；句柄这时坏了，撤回照样直接摘下（输出 128 的已知限制）。
            const closing = track(host.close(session.id));
            broke.fire.boom();
            await waitUntil("坏了之后 revoke 完成", () => revoking.done);
            expect([record.cleaned, closing.done]).toEqual([1, false]);
            resolveGate.open();
            await waitUntil("关闭完成", () => closing.done);
            expect(record.cleaned).toBe(1);
        });
    });

    const defaultProfile =defineProfile({id: "test.host", version: "1", name: "h", description: "h", system: "系统"}) as AnyProfile;
    const dependent = defineProfile({id: "test.dependent", version: "1", name: "d", description: "d", dependsOn: [counter]}) as AnyProfile;
});

/** 重新装配在空闲时异步进行：等它的写入落盘（队列空了、没有待重新装配的）。 */
async function waitIdleWrites(session: import("../api/index.js").SessionApi): Promise<void> {
    for (;;) {
        const snapshot = await session.snapshot();
        if (snapshot.pendingReassembly === null) {
            await new Promise<void>((resolve) => setImmediate(resolve));
            if ((await session.snapshot()).head === snapshot.head) return;
            continue;
        }
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}
