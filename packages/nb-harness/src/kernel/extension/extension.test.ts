/**
 * 扩展（docs/specs/harness/extensions.md）：装配、片与归约、反应与写入批、装上、helper。测试名里的编号是 Spec 的输出条目与验收场景。
 * 都经 `createTestSession` 走真内核；假的只有模型与时钟。
 */

import {mkdtemp, rm} from "node:fs/promises";
import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {Type} from "typebox";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {LogEvent, LogStore} from "../api/index.js";
import type {SessionEnv} from "../api/index.js";
import {createMemoryStore} from "../log/memory-store.js";
import {closeSession, createSession, extensionState, openSession} from "../session/session.js";
import {createTestClock} from "../testing/clock.js";
import {createTestModel} from "../testing/model.js";
import {heldCompaction} from "../testing/compaction.js";
import {gate} from "../testing/gate.js";
import {createTestSession, defaultTestProfile} from "../testing/test-session.js";
import {opening} from "../helpers/opening.js";
import {reminder} from "../helpers/reminder.js";
import {conv, coreHistory, defineContract, defineExtension, ext, optional, shape, slice} from "./define.js";
import {defineProfile} from "./profile.js";
import {assemble} from "./assemble.js";

const types = (events: readonly LogEvent[]) => events.map((event) => event.type);
const ofType = (events: readonly LogEvent[], type: string) => events.filter((event) => event.type === type);

/** 要用 JSONL 存储、关掉再从日志重开的用例放在这里。 */
let storeRoot = "";
beforeAll(async () => {
    storeRoot = await createTestTmpRoot("nb-harness", "kernel-extension");
});
afterAll(async () => {
    if (storeRoot !== "") await rm(storeRoot, {recursive: true, force: true});
});

describe("装配", () => {
    test("输出 1：id 不合规则、前缀与插件不符、重复、依赖缺失或成环时拒绝，列出全部问题", async () => {
        const a = defineExtension({id: "lab.a", dependsOn: [defineContract("lab.missing", {})]});
        const b1 = defineExtension({id: "lab.b"});
        const b2 = defineExtension({id: "lab.b"});
        const wrongPrefix = defineExtension({id: "other.x"});
        const bad = defineExtension({id: "Lab_Bad"});
        const failure = await createTestSession({extensions: [a, b1, b2, {extension: wrongPrefix, plugin: "lab"}, bad]}).then(() => null, (error: Error) => error.message);
        for (const code of ["dependency-missing", "duplicate-extension-id", "bad-extension-id"]) expect(failure).toContain(code);
        expect(failure).toContain("does not start with its id");
    });

    test("输出 1：依赖成环拒绝；同一个扩展装两次拒绝", async () => {
        const left: {id: string; events: {}} = {id: "lab.left", events: {}};
        const right = defineExtension({id: "lab.right", dependsOn: [left as never]});
        const leftReal = defineExtension({id: "lab.left", dependsOn: [right]});
        expect(await createTestSession({extensions: [leftReal, right]}).then(() => null, (error: Error) => error.message)).toContain("dependency-cycle");
        const once = defineExtension({id: "lab.once"});
        expect(await createTestSession({extensions: [once, once]}).then(() => null, (error: Error) => error.message)).toContain("installed twice");
    });

    test("输出 1：扩展事件与内核事件同名、片的初值不是 JSON 时拒绝（类型挡得住，这里模拟绕过类型的作者）", async () => {
        const clash = defineExtension({id: "lab.clash", events: {notice: conv()}} as never);
        const mapped = defineExtension({id: "lab.mapped", state: {seen: slice.path(new Map<string, number>())}});
        const failure = await createTestSession({extensions: [clash, mapped]}).then(() => null, (error: Error) => error.message);
        expect(failure).toContain("event-name-reserved");
        expect(failure).toContain("slice-initial-not-json");
    });

    test("输出 2：设置缺缺省值、处理函数挂在不存在的事件上（扩展的 render 挂在别的事件上）、槽名不合法、提醒没有触发条件：装配照常，留诊断", async () => {
        const sloppy = defineExtension({
            id: "lab.sloppy",
            settings: Type.Object({level: Type.String()}),
            // 故意拼错的键：TypeScript 作者在编译期就会报，这里模拟 JavaScript 作者。
            on: {turnStarted: () => undefined, turnStated: () => undefined} as never,
            contribute: {"Bad Slot": {value: () => null}},
        });
        const silent = (reminder as (options: object) => never)({id: "lab.silent", text: () => "x"});
        const renderer = defineExtension({id: "lab.renderer", render: {input: () => "x"}} as never);
        await using session = await createTestSession({extensions: [sloppy, silent, renderer]});
        const diagnostics = await session.raw.diagnostics();
        // 扩展的 render 挂在内核事件上：提示往 Profile 的 render 去。
        expect(diagnostics.find((item) => item.extension === "lab.renderer")).toMatchObject({code: "unknown-event-handler", hint: "override other events in the Profile's render, or declare a conv event of your own"});
        const byCode = new Map(diagnostics.filter((item) => item.extension !== "lab.renderer").map((item) => [item.code, item]));
        expect(byCode.get("setting-missing-default")?.params).toEqual({key: "level"});
        expect(byCode.get("unknown-event-handler")?.hint).toBe("did you mean turnStarted?");
        expect(byCode.get("bad-slot-name")?.params).toEqual({slot: "Bad Slot"});
        expect(byCode.get("reminder-without-trigger")?.extension).toBe("lab.silent");
    });

    test("输出 3、14：依赖在前；同一条事件的输出按装配序写入", async () => {
        const base = defineExtension({id: "lab.z-base", events: {note: conv<{text: string}>()}, on: {turnStarted: async (_event, ctx) => ctx.emit("note", {text: "base"})}});
        const user = defineExtension({id: "lab.a-user", dependsOn: [base], events: {note: conv<{text: string}>()}, on: {turnStarted: (_event, ctx) => ctx.emit("note", {text: "user"})}});
        await using session = await createTestSession({extensions: [user, base]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(report.events.filter((event) => event.type.endsWith("/note")).map((event) => event.source)).toEqual(["lab.z-base", "lab.a-user"]);
        expect(report.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: event:lab.z-base/note | event:lab.a-user/note | event:input"]);
    });
});

describe("按需扩展（extensions.md 的“按需扩展”）", () => {
    const modes = defineExtension({id: "lab.modes"});
    const reminderOf = defineExtension({id: "lab.mode-reminder", dependsOn: [modes]});
    const foreign = defineExtension({id: "other.mode-addon", dependsOn: [modes]});
    const auto = defineExtension({id: "lab.auto", tags: ["noisy"]});
    const contributed = [
        {extension: modes, plugin: "lab", onRequest: true},
        {extension: reminderOf, plugin: "lab", onRequest: true},
        {extension: foreign, plugin: "other", onRequest: true},
        {extension: auto, plugin: "lab"},
    ];
    const installed = (profile: object) => {
        const assembled = assemble(defineProfile(profile as never) as never, contributed);
        if (!assembled.ok) throw new Error(JSON.stringify(assembled.problems));
        // 装配序由拓扑排序定（输出 3 另有测试），这里只看装了哪些。
        return assembled.assembly.manifest.map((item) => item.id).sort();
    };

    test("没引用不装按需扩展；引用后装上，同插件依赖它的按需扩展跟着装，别的插件的不跟", () => {
        expect(installed({id: "test.plain", version: "1", name: "p", description: "p"})).toEqual(["lab.auto", "test.plain"]);
        expect(installed({id: "test.modal", version: "1", name: "p", description: "p", referencedExtensions: ["lab.modes"]})).toEqual(["lab.auto", "lab.mode-reminder", "lab.modes", "test.modal"]);
    });

    test("引用与排除无关：\"none\" 与按标签排除挡的是自动扩展；引用被排除的自动扩展照样装；引用已自动装上的不算重复", () => {
        expect(installed({id: "test.none", version: "1", name: "p", description: "p", pluginExtensions: "none", referencedExtensions: ["lab.modes"]})).toEqual(["lab.mode-reminder", "lab.modes", "test.none"]);
        expect(installed({id: "test.excluded", version: "1", name: "p", description: "p", pluginExtensions: {exclude: ["noisy"]}, referencedExtensions: ["lab.auto"]})).toEqual(["lab.auto", "test.excluded"]);
        expect(installed({id: "test.twice", version: "1", name: "p", description: "p", referencedExtensions: ["lab.auto", "other.mode-addon", "lab.modes"]})).toEqual(["lab.auto", "lab.mode-reminder", "lab.modes", "other.mode-addon", "test.twice"]);
    });

    test("伴随项的其余硬依赖可以由 Profile 自带的扩展满足；没有那个自带扩展就不伴随", () => {
        const own = defineExtension({id: "test.own"});
        const addon = defineExtension({id: "lab.addon", dependsOn: [modes, own]});
        const extended = [...contributed, {extension: addon, plugin: "lab", onRequest: true}];
        const ids = (profile: object) => {
            const assembled = assemble(defineProfile(profile as never) as never, extended);
            if (!assembled.ok) throw new Error(JSON.stringify(assembled.problems));
            return assembled.assembly.manifest.map((item) => item.id).sort();
        };
        expect(ids({id: "test.with-own", version: "1", name: "p", description: "p", extensions: [own], referencedExtensions: ["lab.modes"]})).toContain("lab.addon");
        expect(ids({id: "test.without-own", version: "1", name: "p", description: "p", referencedExtensions: ["lab.modes"]})).not.toContain("lab.addon");
    });

    test("引用的 id 没有插件贡献：referenced-extension-missing；单次请求忽略引用；id 误写进 extensions 给出说得清的问题", () => {
        const missing = assemble(defineProfile({id: "test.missing", version: "1", name: "p", description: "p", referencedExtensions: ["lab.gone"]}) as never, contributed);
        expect(missing).toMatchObject({ok: false, problems: [{code: "referenced-extension-missing", extension: "test.missing", dependency: "lab.gone"}]});
        expect(assemble(defineProfile({id: "test.missing", version: "1", name: "p", description: "p", referencedExtensions: ["lab.gone"]}) as never, [], {references: "ignore"}).ok).toBe(true);
        const misplaced = assemble(defineProfile({id: "test.misplaced", version: "1", name: "p", description: "p", extensions: ["lab.modes"] as never}) as never, contributed);
        expect(misplaced).toMatchObject({ok: false, problems: [{code: "bad-extension-id", extension: "test.misplaced", hint: expect.stringContaining("referencedExtensions")}]});
    });
});

describe("片与归约", () => {
    const counter = defineExtension({
        id: "lab.counter",
        state: {inputs: slice.path(0), seen: slice.session(0)},
        events: {bump: ext.session()},
        reduce: {
            input: (_event, state) => ({inputs: state.inputs + 1}),
            bump: (_event, state) => ({seen: state.seen + 1}),
        },
        on: {input: (_event, ctx) => ctx.emit("bump")},
    });

    test("输出 5、11：按作用域归约；处理函数在写入之后调用；重开时照日志归约、不跑反应", async () => {
        await using session = await createTestSession({extensions: [counter]});
        session.model.script("一", "二");
        await session.say("第一句");
        await session.say("第二句");
        expect(await session.state(counter)).toEqual({inputs: 2, seen: 2});
        await session.reopen();
        expect(await session.state(counter)).toEqual({inputs: 2, seen: 2});
        expect(ofType(await session.raw.log({afterSeq: 0}).then((page) => page.events), "lab.counter/bump")).toHaveLength(2);
    });

    test("输出 7：归约出错时这次补丁不用，叶子照样前进，留诊断；重开结果一样", async () => {
        const flaky = defineExtension({
            id: "lab.flaky",
            state: {n: slice.path(0)},
            reduce: {input: (event, state) => {
                if ((event.data as {text: string}).text === "坏") throw new Error("boom");
                return {n: state.n + 1};
            }},
        });
        await using session = await createTestSession({extensions: [flaky]});
        session.model.script("一", "二", "三");
        await session.say("好");
        await session.say("坏");
        await session.say("好");
        expect(await session.state(flaky)).toEqual({n: 2});
        expect((await session.raw.diagnostics()).find((item) => item.code === "reduce-threw")?.extension).toBe("lab.flaky");
        await session.reopen();
        expect(await session.state(flaky)).toEqual({n: 2});
    });

    test("输出 8：状态递归只读，改它抛错（处理函数以 threw 失败）", async () => {
        const mutating = defineExtension({id: "lab.mutating", state: {items: slice.path<string[]>([])}, on: {turnStarted: (_event, ctx) => {
            (ctx.state.items as string[]).push("x");
        }}});
        await using session = await createTestSession({extensions: [mutating]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(ofType(report.events, "extensionFailed").map((event) => event.data)).toEqual([{extension: "lab.mutating", entry: "on", code: "threw", dropped: {events: 0, sets: 0}}]);
    });
});

describe("反应", () => {
    test("输出 12、13：ctx.state 不含自己这次的 set；同一片 set 多次取最后一次；值没变不写", async () => {
        const seen: number[] = [];
        const setter = defineExtension({id: "lab.setter", state: {n: slice.path(0)}, on: {turnStarted: (_event, ctx) => {
            ctx.set("n", 1);
            ctx.set("n", 2);
            seen.push(ctx.state.n);
        }, input: (_event, ctx) => ctx.set("n", 2)}});
        await using session = await createTestSession({extensions: [setter]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(seen).toEqual([0]);
        expect(ofType(report.events, "lab.setter/stateSet").map((event) => event.data)).toEqual([{slice: "n", value: 2}]);
        expect(await session.state(setter)).toEqual({n: 2});
    });

    test("输出 13：抛错时整批丢弃，extensionFailed 带丢弃的条数；完成后再 emit 只留诊断", async () => {
        let later: (() => void) | null = null;
        const failing = defineExtension({id: "lab.failing", state: {n: slice.path(0)}, events: {note: conv()}, on: {
            turnStarted: (_event, ctx) => {
                ctx.emit("note", {text: "丢"});
                ctx.set("n", 5);
                throw new Error("boom");
            },
            input: (_event, ctx) => {
                later = () => ctx.emit("note", {text: "迟到"});
            },
        }});
        await using session = await createTestSession({extensions: [failing]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(ofType(report.events, "extensionFailed").map((event) => event.data)).toEqual([{extension: "lab.failing", entry: "on", code: "threw", dropped: {events: 1, sets: 1}}]);
        expect(ofType(report.events, "lab.failing/note")).toHaveLength(0);
        later!();
        expect((await session.raw.diagnostics()).find((item) => item.code === "emit-after-settle")?.params).toEqual({call: "emit"});
        expect(ofType((await session.raw.log({afterSeq: 0})).events, "lab.failing/note")).toHaveLength(0);
    });

    test("输出 13：emit 没声明的事件、写不是 JSON 的值：整批丢弃，记 invalid-output", async () => {
        const wrong = defineExtension({id: "lab.wrong", events: {note: conv()}, on: {turnStarted: (_event, ctx) => {
            ctx.emit("note", {text: "好的"});
            (ctx.emit as (name: string, data: unknown) => void)("undeclared", {});
        }}});
        await using session = await createTestSession({extensions: [wrong]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(ofType(report.events, "extensionFailed").map((event) => (event.data as {code: string}).code)).toEqual(["invalid-output"]);
        expect(ofType(report.events, "lab.wrong/note")).toHaveLength(0);
    });

    test("输出 13：带幂等键的 emit 同一个键只写一次，命中时不引出反应；同一批里、mount 里同步连写两次也一样，重开照常", async () => {
        let reactions = 0;
        const keyed = defineExtension({id: "lab.keyed", events: {once: ext.session(), fact: ext.session()}, on: {
            turnStarted: (_event, ctx) => {
                ctx.emit("once", undefined, {key: "only"});
                ctx.emit("once", undefined, {key: "only"});
            },
            once: () => void (reactions += 1),
        }, mount: (ctx) => {
            ctx.emit("fact", undefined, {key: "boot"});
            ctx.emit("fact", undefined, {key: "boot"});
        }});
        await using session = await createTestSession({extensions: [keyed]});
        session.model.script("一", "二");
        await session.say("第一句");
        await session.say("第二句");
        const keysOf = async (type: string) => ofType((await session.raw.log({afterSeq: 0})).events, type).map((event) => event.key);
        expect(await keysOf("lab.keyed/once")).toEqual(["only"]);
        expect(await keysOf("lab.keyed/fact")).toEqual(["boot"]);
        expect(reactions).toBe(1);
        await session.reopen();
        expect(await keysOf("lab.keyed/fact")).toEqual(["boot"]);
    });

    test("输出 14：同一条事件的处理函数并发执行、看同一份状态", async () => {
        const order: string[] = [];
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const slow = defineExtension({id: "lab.a-slow", on: {turnStarted: async () => {
            order.push("slow:start");
            await gate;
            order.push("slow:end");
        }}});
        const fast = defineExtension({id: "lab.b-fast", on: {turnStarted: () => {
            order.push("fast");
            release();
        }}});
        await using session = await createTestSession({extensions: [slow, fast]});
        session.model.script("好");
        await session.say("你好");
        expect(order).toEqual(["slow:start", "fast", "slow:end"]);
    });

    test("输出 15：反应链最多写到第 3 层，再往下写 reactionLimit", async () => {
        const echo = defineExtension({id: "lab.echo", events: {ping: ext()}, on: {
            turnStarted: (_event, ctx) => ctx.emit("ping"),
            ping: (_event, ctx) => ctx.emit("ping"),
        }});
        await using session = await createTestSession({extensions: [echo]});
        session.model.script("好");
        const report = await session.say("你好");
        expect(ofType(report.events, "lab.echo/ping").map((event) => event.depth)).toEqual([1, 2, 3]);
        expect(ofType(report.events, "reactionLimit")).toHaveLength(1);
        expect((await session.raw.diagnostics()).some((item) => item.code === "reaction-depth-limit")).toBe(true);
    });

    test("输出 16：处理函数超过时限：中止它的信号、丢弃输出、记 timeout", async () => {
        const clock = createTestClock();
        let aborted = false;
        let started: () => void = () => undefined;
        const startedPromise = new Promise<void>((resolve) => (started = resolve));
        const stuck = defineExtension({id: "lab.stuck", timeoutMs: 1_000, events: {note: conv()}, on: {turnStarted: (_event, ctx) => new Promise<void>((resolve) => {
            ctx.emit("note", {text: "不会写下"});
            started();
            ctx.signal.addEventListener("abort", () => {
                aborted = true;
                resolve();
            });
        })}});
        await using session = await createTestSession({extensions: [stuck], clock});
        session.model.script("好");
        const pending = session.say("你好");
        await startedPromise;
        await clock.advance(1_000);
        const report = await pending;
        expect(aborted).toBe(true);
        expect(ofType(report.events, "extensionFailed").map((event) => event.data)).toEqual([{extension: "lab.stuck", entry: "on", code: "timeout", dropped: {events: 1, sets: 0}}]);
    });

    test("输出 17：assistant 的处理函数 continue：写 continued 再请求一次，这一轮这个扩展到上限就不再接着", async () => {
        const writer = defineExtension({id: "lab.writer", on: {assistant: (_event, ctx) => {
            ctx.continue("请接着写。", {max: 2});
        }}});
        await using session = await createTestSession({extensions: [writer]});
        session.model.script("一段", "二段", "三段");
        const report = await session.say("写吧");
        expect(report.requests).toHaveLength(3);
        expect(ofType(report.events, "continued").map((event) => (event.data as {count: number}).count)).toEqual([1, 2]);
        expect(report.requests[2]!.outline().at(-1)).toBe("user: event:continued");
        expect(report.result.text).toBe("三段");
        expect((await session.raw.diagnostics()).some((item) => item.code === "continue-limit")).toBe(true);
    });

    test("输出 18：中止运行时不再等运行引出的反应，输出丢弃并记 aborted，运行以 aborted 收口", async () => {
        let started: () => void = () => undefined;
        const startedPromise = new Promise<void>((resolve) => (started = resolve));
        const hanging = defineExtension({id: "lab.hanging", events: {note: conv()}, on: {assistant: (_event, ctx) => {
            ctx.emit("note", {text: "不会写下"});
            started();
            return new Promise<void>(() => undefined);
        }}});
        await using session = await createTestSession({extensions: [hanging]});
        session.model.script("好");
        const sent = await session.raw.send({commandId: "c", input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send failed");
        await startedPromise;
        expect(await session.raw.abort({commandId: "a"})).toMatchObject({ok: true, value: {aborted: true}});
        const result = await session.raw.waitRun(sent.value.runId);
        expect(result.reason).toBe("aborted");
        const events = (await session.raw.log({afterSeq: 0})).events;
        expect(ofType(events, "extensionFailed").map((event) => event.data)).toEqual([{extension: "lab.hanging", entry: "on", code: "aborted", dropped: {events: 1, sets: 0}}]);
        expect(ofType(events, "lab.hanging/note")).toHaveLength(0);
    });
});

describe("装上", () => {
    function watcherExtension(log: string[]) {
        let notify: ((uri: string) => void) | null = null;
        const extension = defineExtension({
            id: "lab.watcher",
            events: {fileChanged: ext.session<{uri: string}>()},
            state: {changes: slice.session<string[]>([])},
            reduce: {fileChanged: (event, state) => ({changes: [...state.changes, event.data.uri]})},
            mount: (ctx) => {
                log.push("mount");
                notify = ctx.callback((uri: string) => ctx.emit("fileChanged", {uri}));
                return () => {
                    log.push("cleanup");
                };
            },
        });
        return {extension, change: (uri: string) => notify!(uri)};
    }

    test("输出 19、20、22：新建与重开时装上；空闲时的外部事实立刻写入；关闭时清理，之后回调不再调用", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const session = await createTestSession({extensions: [watcher.extension]});
        watcher.change("project://第一章.md");
        await session.raw.snapshot();
        await new Promise((resolve) => setImmediate(resolve));
        expect(await session.state(watcher.extension)).toEqual({changes: ["project://第一章.md"]});
        await session.reopen();
        expect(log).toEqual(["mount", "cleanup", "mount"]);
        expect(await session.state(watcher.extension)).toEqual({changes: ["project://第一章.md"]});
        await session.close();
        watcher.change("project://第二章.md");
        expect(log).toEqual(["mount", "cleanup", "mount", "cleanup"]);
    });

    test("输出 19：mount 与处理函数拿得到装在哪个会话上（会话 id、Profile）", async () => {
        const seen: string[] = [];
        const where = defineExtension({id: "lab.where", mount: (ctx) => void seen.push(`mount:${ctx.session.sessionId}:${ctx.session.profile}`), on: {turnStarted: (_event, ctx) => void seen.push(`on:${ctx.session.sessionId}`)}});
        await using session = await createTestSession({extensions: [where]});
        session.model.script("好");
        await session.say("你好");
        expect(seen).toEqual([`mount:${session.id}:${defaultTestProfile.id}`, `on:${session.id}`]);
    });

    test("输出 20：运行中到达的外部事实排到下一个边界写入", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const trigger = defineExtension({id: "lab.trigger", on: {turnStarted: () => watcher.change("project://运行中.md")}});
        await using session = await createTestSession({extensions: [watcher.extension, trigger]});
        session.model.script("好");
        const report = await session.say("你好");
        const order = types(report.events);
        expect(order.indexOf("lab.watcher/fileChanged")).toBeLessThan(order.indexOf("modelStarted"));
        expect(order.indexOf("lab.watcher/fileChanged")).toBeGreaterThan(order.indexOf("turnStarted"));
    });

    test("输出 20：只压缩的运行中到达的外部事实，在它收口时写出，排在 runEnded 之后，不等下一次运行", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const held = heldCompaction();
        const profile = defineProfile({id: "lab.compacting", version: "1", name: "压缩", description: "压缩", system: "系统", extensions: [watcher.extension], compaction: {onThreshold: ["held"]}});
        await using session = await createTestSession({profile, compaction: {order: {onThreshold: ["held"], onOverflow: ["held"]}, methods: {held: held.method}}});
        session.model.script("答一");
        await session.say("第一问");
        const compacting = await session.raw.compact({commandId: "compact-1"});
        if (!compacting.ok || compacting.value.runId === undefined) throw new Error("compact did not start a run");
        await held.entered;
        watcher.change("project://压缩中.md");
        held.release();
        await session.raw.waitRun(compacting.value.runId);
        const order = types((await session.raw.log({afterSeq: 0})).events);
        expect(order.slice(-3)).toEqual(["compaction", "runEnded", "lab.watcher/fileChanged"]);
        expect(await session.state(watcher.extension)).toEqual({changes: ["project://压缩中.md"]});
    });

    test("输出 20：最后一次模型请求进行中到达的外部事实在收口时写出；关掉会话、从日志重开之后还在", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const requested = gate();
        const firing = defineExtension({id: "lab.firing", on: {modelStarted: () => requested.open()}});
        await using session = await createTestSession({extensions: [watcher.extension, firing], store: {root: await mkdtemp(`${storeRoot}/`)}});
        session.model.script("好");
        const sent = await session.raw.send({commandId: "send-1", input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await requested.promise;
        watcher.change("project://最后一步.md");
        await session.raw.waitRun(sent.value.runId);
        const order = types((await session.raw.log({afterSeq: 0})).events);
        expect(order.slice(-2)).toEqual(["runEnded", "lab.watcher/fileChanged"]);
        await session.reopen();
        expect(await session.state(watcher.extension)).toEqual({changes: ["project://最后一步.md"]});
    });

    test("输出 20：收口批写下的途中（runEnded 的反应里）到达的外部事实，在收口那一项里写出，排在这时才受理的 send 前面", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const reacting = gate();
        const proceed = gate();
        const atEnd = defineExtension({id: "lab.at-end", on: {runEnded: async () => {
            watcher.change("project://收口时.md");
            reacting.open();
            await proceed.promise;
        }}});
        await using session = await createTestSession({extensions: [watcher.extension, atEnd]});
        session.model.script("答一", "答二");
        const first = await session.raw.send({commandId: "send-1", input: {text: "第一问"}});
        if (!first.ok || first.value.runId === null) throw new Error("send did not start a run");
        await reacting.promise;
        const second = session.raw.send({commandId: "send-2", input: {text: "第二问"}});
        proceed.open();
        await session.raw.waitRun(first.value.runId);
        expect(await session.state(watcher.extension)).toEqual({changes: ["project://收口时.md"]});
        const sent = await second;
        if (!sent.ok || sent.value.runId === null) throw new Error("the second send did not start a run");
        await session.raw.waitRun(sent.value.runId);
        const order = types((await session.raw.log({afterSeq: 0})).events);
        expect(order.indexOf("lab.watcher/fileChanged")).toBeGreaterThan(order.indexOf("runEnded"));
        expect(order.indexOf("lab.watcher/fileChanged")).toBeLessThan(order.indexOf("inputQueued", order.indexOf("runEnded")));
    });

    test("输出 20：收口批开了下一次运行时，排着的外部事实写在 runEnded 之后、下一次运行的 runStarted 之前", async () => {
        const log: string[] = [];
        const watcher = watcherExtension(log);
        const held = heldCompaction();
        const profile = defineProfile({id: "lab.compacting-next", version: "1", name: "压缩", description: "压缩", system: "系统", extensions: [watcher.extension], compaction: {onThreshold: ["held"]}});
        await using session = await createTestSession({profile, compaction: {order: {onThreshold: ["held"], onOverflow: ["held"]}, methods: {held: held.method}}});
        session.model.script("答一", "答二");
        await session.say("第一问");
        const compacting = await session.raw.compact({commandId: "compact-1"});
        if (!compacting.ok || compacting.value.runId === undefined) throw new Error("compact did not start a run");
        await held.entered;
        const later = await session.raw.send({commandId: "send-later", input: {text: "压缩时发的"}});
        if (!later.ok) throw new Error(later.code);
        watcher.change("project://压缩中.md");
        held.release();
        await session.raw.waitRun(compacting.value.runId);
        await waitUntil("收口批开的下一次运行结束", async () => ((await session.raw.snapshot()).status.state === "idle" ? true : null));
        const order = types((await session.raw.log({afterSeq: 0})).events);
        const ended = order.indexOf("runEnded", order.indexOf("compaction"));
        const fact = order.indexOf("lab.watcher/fileChanged");
        expect(fact).toBeGreaterThan(ended);
        expect(fact).toBeLessThan(order.indexOf("runStarted", ended));
    });

    test("输出 22：ctx.callback 包的回调出错只留诊断，不成为没人接的拒绝", async () => {
        let fire: () => void = () => undefined;
        const noisy = defineExtension({id: "lab.noisy", mount: (ctx) => {
            fire = ctx.callback(async () => {
                throw new Error("watcher failed");
            });
        }});
        await using session = await createTestSession({extensions: [noisy]});
        fire();
        await new Promise((resolve) => setImmediate(resolve));
        expect((await session.raw.diagnostics()).find((item) => item.code === "handler-threw" && item.extension === "lab.noisy")?.cause?.message).toBe("watcher failed");
    });

    test("输出 21：mount 超时或抛错：记 extensionFailed，这个扩展不再派发，会话照常", async () => {
        const clock = createTestClock();
        let reacted = 0;
        const stuck = defineExtension({id: "lab.stuck-mount", mount: () => new Promise<void>(() => undefined), on: {turnStarted: () => void (reacted += 1)}});
        const broken = defineExtension({id: "lab.broken-mount", mount: () => {
            throw new Error("no service");
        }, on: {turnStarted: () => void (reacted += 1)}});
        const creating = createTestSession({extensions: [stuck, broken], clock});
        await new Promise((resolve) => setImmediate(resolve));
        await clock.advance(30_000);
        await using session = await creating;
        session.model.script("好");
        await session.say("你好");
        expect(reacted).toBe(0);
        const failures = ofType((await session.raw.log({afterSeq: 0})).events, "extensionFailed").map((event) => event.data);
        expect(failures).toEqual([{extension: "lab.broken-mount", entry: "mount", code: "threw"}, {extension: "lab.stuck-mount", entry: "mount", code: "timeout"}]);
    });
});

describe("读取与设置", () => {
    const tasks = defineContract("lab.tasks", {exports: shape<{open: number}>()});
    const tasksImpl = defineExtension({id: "lab.tasks", state: {open: slice.path(3)}, exports: {open: (state) => state.open}});

    test("输出 24、25：read 只读依赖与 core.history，可选依赖没装为 undefined；设置是缺省值加覆盖", async () => {
        const seen: unknown[] = [];
        const reader = defineExtension({
            id: "lab.reader",
            dependsOn: [tasks, optional(defineContract("lab.absent", {exports: shape<{x: number}>()}))],
            settings: Type.Object({mode: Type.Union([Type.Literal("full"), Type.Literal("off")], {default: "full"})}),
            on: {turnStarted: (_event, ctx) => {
                seen.push(ctx.read(tasks).open, ctx.read(coreHistory).turns, ctx.settings.mode);
                seen.push((ctx.read as (dependency: unknown) => unknown)(defineContract("lab.absent", {})));
            }},
        });
        await using session = await createTestSession({extensions: [tasksImpl, reader]});
        session.model.script("好");
        await session.say("你好");
        expect(seen).toEqual([3, 0, "full", undefined]);
    });
});

describe("helper", () => {
    test("reminder：值变了的那一轮提醒；第一次 text 返回 null 不写但记下值", async () => {
        let switchTo: (to: "normal" | "plan") => void = () => undefined;
        const mode = defineExtension({
            id: "lab.mode",
            state: {mode: slice.session<"normal" | "plan">("normal")},
            events: {switch: ext.session<{to: "normal" | "plan"}>()},
            reduce: {switch: (event) => ({mode: event.data.to})},
            exports: {mode: (state) => state.mode},
            mount: (ctx) => {
                switchTo = ctx.callback((to: "normal" | "plan") => ctx.emit("switch", {to}));
            },
        });
        const remind = reminder({id: "lab.mode.reminder", dependsOn: [mode], watch: ({read}) => read(mode).mode, text: ({value, first}) => (value === "plan" ? "计划模式" : first ? null : "退出计划模式")});
        await using session = await createTestSession({extensions: [mode, remind]});
        session.model.script("1", "2", "3", "4");
        const texts: string[][] = [];
        const say = async (input: string) => texts.push(ofType((await session.say(input)).events, "lab.mode.reminder/reminder").map((event) => (event.data as {text: string}).text));
        await say("a");
        switchTo("plan");
        await new Promise((resolve) => setImmediate(resolve));
        await say("b");
        await say("c");
        switchTo("normal");
        await new Promise((resolve) => setImmediate(resolve));
        await say("d");
        expect(texts).toEqual([[], ["计划模式"], [], ["退出计划模式"]]);
    });

    test("reminder：watch 返回不是 JSON 的值时写 handler-threw 诊断，不悄悄当成 null", async () => {
        const watching = reminder({id: "lab.watch.set", watch: () => new Set([1]) as never, text: () => "变了"});
        await using session = await createTestSession({extensions: [watching]});
        session.model.script("1");
        await session.say("a");
        expect((await session.raw.diagnostics()).filter((item) => item.code === "handler-threw").map((item) => item.extension)).toEqual(["lab.watch.set"]);
    });

    test("reminder：every 轮提醒一次", async () => {
        const every = reminder({id: "lab.every", every: 2, text: ({first}) => (first ? "第一次" : "又到了")});
        await using session = await createTestSession({extensions: [every]});
        session.model.script("1", "2", "3", "4");
        const texts: string[] = [];
        for (const input of ["a", "b", "c", "d"]) {
            const report = await session.say(input);
            texts.push(...ofType(report.events, "lab.every/reminder").map((event) => (event.data as {text: string}).text));
        }
        expect(texts).toEqual(["第一次", "又到了"]);
    });

    test("opening：会话创建时读一次，交给 opening 槽，缺省布局放在历史前面", async () => {
        const profile = defineProfile({
            id: "test.opening",
            version: "1",
            name: "o",
            description: "o",
            initial: Type.Object({chapter: Type.String()}),
            extensions: [opening({id: "test.opening.parts", initial: Type.Object({chapter: Type.String()}), load: ({initial}) => [`本章是 ${initial.chapter}。`, null, "参考：人物表"]})],
        });
        await using session = await createTestSession({profile, initial: {chapter: "第三章"}});
        session.model.script("好");
        const report = await session.say("续写");
        expect(report.requests[0]!.outline()).toEqual(["user: slot:opening@test.opening.parts", "user: event:input"]);
        expect(report.requests[0]!.raw.messages[0]!.content[0]).toMatchObject({text: "本章是 第三章。\n\n参考：人物表"});
    });

    test("输出 30：opening 在 reloaded 与 contextCleared 之后各调一次 load，普通的轮不调", async () => {
        let loads = 0;
        const parts = opening({id: "test.opening.counted", load: () => [`第 ${(loads += 1)} 次`]});
        await using session = await createTestSession({extensions: [parts]});
        expect(loads).toBe(1);
        session.model.script("好", "好");
        await session.say("一");
        expect(loads).toBe(1);
        await session.raw.reload({commandId: "reload-1"});
        expect(loads).toBe(2);
        await session.raw.clear({commandId: "clear-1"});
        expect(loads).toBe(3);
        const report = await session.say("二");
        expect(report.requests[0]!.raw.messages[0]!.content[0]).toMatchObject({text: "第 3 次"});
    });
});

describe("清空上下文时的片（输出 9）", () => {
    test("输出 9：contextCleared 上 resetOnCompaction 的片回到初值，别的片不动", async () => {
        const told = defineExtension({id: "lab.told", state: {told: slice.path(0, {resetOnCompaction: true}), all: slice.path(0)}, reduce: {input: (_event, state) => ({told: state.told + 1, all: state.all + 1})}});
        await using session = await createTestSession({extensions: [told]});
        session.model.script("答一", "答二");
        await session.say("第一问");
        await session.say("第二问");
        expect(await session.state(told)).toEqual({told: 2, all: 2});
        expect(await session.raw.clear({commandId: "clear-told"})).toMatchObject({ok: true});
        expect(await session.state(told)).toEqual({told: 0, all: 2});
    });
});

describe("扩展事件的版本（session.md 输出 14）", () => {
    test("插件降级后打开新日志：高版本的事件留在日志里，归约跳过，留诊断", async () => {
        const store = createMemoryStore();
        const env = (extension: ReturnType<typeof defineExtension>): SessionEnv => ({
            store,
            profiles: {resolve: (key) => (key === defaultTestProfile.id ? defaultTestProfile : undefined)},
            extensions: () => [{extension, plugin: null}],
            models: createTestModel().port,
            tools: {declarations: () => [], create: () => Promise.reject(new Error("no tools"))},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: () => Promise.reject(new Error("no sessions"))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        });
        const declare = (version: number) => defineExtension({id: "lab.versioned", version: String(version), events: {mark: ext.session({version})}, state: {marks: slice.session(0)}, reduce: {mark: (_event, state) => ({marks: state.marks + 1})}, mount: (ctx) => ctx.emit("mark")});
        const created = await createSession(env(declare(2)), {profile: defaultTestProfile.id, id: "versioned"});
        if (!created.ok) throw new Error(created.code);
        expect(extensionState(created.value, "lab.versioned")).toEqual({marks: 1});
        await closeSession(created.value);
        const opened = await openSession(env(declare(1)), "versioned");
        if (!opened.ok) throw new Error(opened.code);
        // 降级后的 mount 又写了一条版本 1 的：只有它被归约。
        expect(extensionState(opened.value, "lab.versioned")).toEqual({marks: 1});
        expect((await opened.value.diagnostics()).find((item) => item.code === "event-version-unsupported")?.params).toEqual({version: 2, declared: 1});
        expect(ofType((await opened.value.log({afterSeq: 0})).events, "lab.versioned/mark").map((event) => event.version)).toEqual([2, 1]);
        await closeSession(opened.value);
    });
});

describe("日志坏了之后（runtime.md 输出 128）", () => {
    /** 带 `titleChanged` 的写入批写失败：用 `setTitle` 在任何时候（运行中也行，它不等运行）让句柄坏掉。 */
    const failTitles = (store: LogStore): LogStore => ({...store, append: async (handle, events) => (events.some((event) => event.type === "titleChanged") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))});

    test("输出 128、runtime 验收 21：运行中写坏日志之后，链里还没走到的拦截（含 Profile 的）不再调用，mount 的信号已触发、包住的回调不再调用", async () => {
        const calls: string[] = [];
        const entered = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        let outerDone = false;
        const signals: AbortSignal[] = [];
        let fire: () => void = () => undefined;
        // 拦截序按装配序：lab.a-outer 在最外层，Profile 在最里层。
        const outer = defineExtension({id: "lab.a-outer", intercept: {model: async (request, next) => {
            entered.resolve();
            await release.promise;
            try {
                return await next(request);
            } finally {
                outerDone = true;
            }
        }}});
        const inner = defineExtension({id: "lab.b-inner", intercept: {model: (request, next) => {
            calls.push("inner");
            return next(request);
        }}, mount: (ctx) => {
            signals.push(ctx.signal);
            fire = ctx.callback(() => void calls.push("callback"));
        }});
        const profile = defineProfile({id: "test.gated", version: "1", name: "g", description: "g", system: "系统", intercept: {model: (request, next) => {
            calls.push("profile");
            return next(request);
        }}, mount: (ctx) => void signals.push(ctx.signal)});
        await using session = await createTestSession({profile, extensions: [outer, inner], wrapStore: failTitles});
        session.model.script("答");
        const sent = await session.raw.send({commandId: "gate-send", input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await entered.promise;
        expect(await session.raw.setTitle({commandId: "gate-title", title: "标题"})).toMatchObject({ok: false, code: "log-broken"});
        expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
        fire();
        release.resolve();
        // 外层的 next 交回时，里层各层与最里的模型调用都已走过：没被跳过的话这时已经记下了。
        await waitUntil("外层拦截的 next 交回", () => outerDone);
        expect(calls).toEqual([]);
        expect((await session.raw.waitRun(sent.value.runId)).error).toMatchObject({code: "log-broken"});
    });

    test("输出 128、runtime 验收 21：一批里前面那条事件的反应写坏了日志，同一批后面的事件不再派发反应（别的扩展与 Profile 的 on 都不调）", async () => {
        const calls: string[] = [];
        // send 的受理批依次是 inputQueued、runStarted、inputConsumed、turnStarted、input、commandAccepted：turnStarted 的反应批写坏日志，
        // 之后的 input 还没派发。
        const breaker = defineExtension({id: "lab.a-breaker", events: {boom: ext()}, on: {turnStarted: (_event, ctx) => {
            calls.push("breaker");
            ctx.emit("boom");
        }}});
        const listener = defineExtension({id: "lab.b-listener", on: {input: () => void calls.push("listener")}});
        const profile = defineProfile({id: "test.listening", version: "1", name: "l", description: "l", system: "系统", on: {input: () => void calls.push("profile")}});
        const failBooms = (store: LogStore): LogStore => ({...store, append: async (handle, events) => (events.some((event) => event.type === "lab.a-breaker/boom") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))});
        await using session = await createTestSession({profile, extensions: [breaker, listener], wrapStore: failBooms});
        session.model.script("答");
        expect(await session.raw.send({commandId: "break-send", input: {text: "问"}})).toMatchObject({ok: false, code: "log-broken"});
        // 先确认坏日志的那个反应真的跑过，后面“没调”才有意义。
        expect(calls).toEqual(["breaker"]);
    });
});
