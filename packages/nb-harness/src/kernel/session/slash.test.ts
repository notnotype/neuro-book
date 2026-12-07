/**
 * 斜杠命令（docs/specs/harness/extensions.md 输出 35–39、docs/specs/harness/runtime.md 输出 135–140）：命令表与登记的诊断、
 * 执行与收口、写入与收件箱、重发。测试名里的编号是 Spec 的输出条目（“extensions 输出”指 extensions.md，其余是 runtime.md）。
 * 都经真内核：`createTestSession` 或插件宿主 `createAgentHost`；假的只有模型与时钟。
 */

import {describe, expect, test} from "bun:test";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {AnyProfile, ContributedExtension, ExtensionHandle, HostSlashCommand, LogEvent, LogStore, SessionApi, SessionEnv} from "../api/index.js";
import {defineExtension, ext, slice} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {createMemoryStore} from "../log/memory-store.js";
import {createAgentHost} from "./agent-host.js";
import {createTestClock} from "../testing/clock.js";
import {heldCompaction} from "../testing/compaction.js";
import {blockingTool, gate} from "../testing/gate.js";
import {createTestModel} from "../testing/model.js";
import {createTestSession, defaultTestProfile} from "../testing/test-session.js";

let ids = 0;
const id = () => `slash-${(ids += 1)}`;
const types = (events: readonly LogEvent[]) => events.map((event) => event.type);
const plugin = (extension: ContributedExtension["extension"]): ContributedExtension => ({extension, plugin: "lab"});
const allEvents = async (session: SessionApi) => (await session.log({afterSeq: 0, limit: 2000})).events;
const run = (session: SessionApi, name: string, argsText = "", commandId = id()) => session.runSlashCommand({commandId, name, argsText});

/** 一条什么都不做的命令。 */
const noop = (name: string, extra: Record<string, unknown> = {}) => ({name, description: name, run: () => undefined, ...extra});

/** 记笔记的扩展：`/note 文字` 写一条事件、计数加一，交回写下的文字。 */
const notes = defineExtension({
    id: "lab.notes",
    events: {noted: ext<{text: string}>()},
    state: {count: slice.path(0)},
    slashCommands: [{
        name: "note",
        description: {"zh-CN": "记一笔", "en-US": "Take a note"},
        argsHint: "文字",
        run: (args, ctx) => {
            ctx.emit("noted", {text: args});
            ctx.set("count", ctx.state.count + 1);
            return {value: {text: args}};
        },
    }],
});

describe("命令表与登记", () => {
    test("输出 135、140，extensions 输出 36、37：宿主命令在前、扩展命令按名字；撞名两条都没有，保留名、不合规则、不属于插件的没有，各留诊断", async () => {
        const other = defineExtension({id: "lab.other", slashCommands: [noop("zeta"), noop("clash"), noop("Bad"), noop("compact"), noop("model"), noop("alpha")]});
        const rival = defineExtension({id: "lab.rival", slashCommands: [noop("clash")]});
        const inline = defineExtension({id: "lab.inline", slashCommands: [noop("inline")]});
        const profile = defineProfile({id: "lab.profile", version: "1", name: "p", description: "p", system: "系统", extensions: [inline]});
        const host: HostSlashCommand[] = [{name: "compact", sessions: "all", run: () => undefined}, {name: "rename", run: () => undefined}];
        await using session = await createTestSession({profile, extensions: [plugin(other), plugin(rival), plugin(notes)], slashCommands: {reservedNames: ["new", "model"], host}});
        const snapshot = await session.raw.snapshot();
        expect(snapshot.slashCommands).toEqual([
            {name: "compact", extension: null, plugin: null},
            {name: "rename", extension: null, plugin: null},
            {name: "alpha", extension: "lab.other", plugin: "lab", description: "alpha"},
            {name: "note", extension: "lab.notes", plugin: "lab", description: {"zh-CN": "记一笔", "en-US": "Take a note"}, argsHint: "文字"},
            {name: "zeta", extension: "lab.other", plugin: "lab", description: "zeta"},
        ]);
        const diagnostics = await session.raw.diagnostics();
        const found = (code: string, extension: string, name: string) => diagnostics.some((item) => item.code === code && item.extension === extension && item.params.name === name);
        expect(found("slash-command-conflict", "lab.other", "clash") && found("slash-command-conflict", "lab.rival", "clash")).toBe(true);
        expect(found("bad-slash-command-name", "lab.other", "Bad")).toBe(true);
        expect(found("slash-command-reserved", "lab.other", "compact") && found("slash-command-reserved", "lab.other", "model")).toBe(true);
        expect(diagnostics.some((item) => item.code === "slash-command-source" && item.extension === "lab.inline")).toBe(true);
        expect(await run(session.raw, "clash")).toMatchObject({ok: false, code: "unknown-slash-command"});
        expect(await run(session.raw, "inline")).toMatchObject({ok: false, code: "unknown-slash-command"});
    });

    test("extensions 输出 35、37，输出 135：sessions 按会话头的 owner 过滤，不留诊断；requires 的扩展装着才有那条宿主命令；mount 失败的扩展没有命令", async () => {
        const kinds = defineExtension({id: "lab.kinds", slashCommands: [noop("anywhere", {sessions: "all"}), noop("owned-only", {sessions: "owned"}), noop("free-only")]});
        const broken = defineExtension({id: "lab.broken", slashCommands: [noop("never")], mount: () => {
            throw new Error("装不上");
        }});
        const modes = defineExtension({id: "lab.modes"});
        const host: HostSlashCommand[] = [{name: "plan", sessions: "all", requires: "lab.modes", run: () => undefined}, {name: "plain", sessions: "all", requires: "lab.absent", run: () => undefined}];
        await using owned = await createTestSession({extensions: [plugin(kinds), plugin(broken), plugin(modes)], owner: {plugin: "lab", id: "bot-1"}, slashCommands: {reservedNames: [], host}});
        expect((await owned.raw.snapshot()).slashCommands.map((item) => item.name)).toEqual(["plan", "anywhere", "owned-only"]);
        await using free = await createTestSession({extensions: [plugin(kinds)], slashCommands: {reservedNames: [], host}});
        expect((await free.raw.snapshot()).slashCommands.map((item) => item.name)).toEqual(["anywhere", "free-only"]);
        expect((await free.raw.diagnostics()).some((item) => item.code.startsWith("slash-command") || item.code === "bad-slash-command-name")).toBe(false);
    });

    test("extensions 输出 37：写坏的声明（不是数组、项不是对象）只留诊断，会话照常打开，别的命令照常有", async () => {
        const sloppy = defineExtension({id: "lab.sloppy", slashCommands: [null, 42, noop("fine")]} as never);
        const scalar = defineExtension({id: "lab.scalar", slashCommands: "oops"} as never);
        await using session = await createTestSession({extensions: [plugin(sloppy), plugin(scalar)]});
        expect((await session.raw.snapshot()).slashCommands.map((item) => item.name)).toEqual(["fine"]);
        const bad = (await session.raw.diagnostics()).filter((item) => item.code === "bad-slash-command-name").map((item) => item.extension);
        expect(new Set(bad)).toEqual(new Set(["lab.sloppy", "lab.scalar"]));
        expect((await session.raw.send({commandId: id(), input: {text: "还能用"}})).ok).toBe(true);
    });

    test("extensions 输出 36、37：重新装配之后按新的装配再登记一次：新发布的扩展与已有的撞名时两条都没有、留诊断", async () => {
        const world = hostWorld();
        const session = await world.create();
        await world.publish(notes);
        expect((await session.snapshot()).slashCommands.map((item) => item.name)).toEqual(["note"]);
        await world.publish(defineExtension({id: "lab.copycat", slashCommands: [noop("note")]}));
        expect((await session.snapshot()).slashCommands).toEqual([]);
        expect((await session.diagnostics()).some((item) => item.code === "slash-command-conflict" && item.extension === "lab.copycat")).toBe(true);
        await world.host.close(session.id);
    });
});

describe("执行", () => {
    test("输出 136、137：处理函数收到去掉首尾空白的参数；交回之后 emit、set 写成一个写入批再交回，written 为 now", async () => {
        await using session = await createTestSession({extensions: [plugin(notes)]});
        const result = await run(session.raw, "note", "  第一笔  ");
        expect(result).toMatchObject({ok: true, replayed: false, value: {value: {text: "第一笔"}, written: "now"}});
        const events = await allEvents(session.raw);
        expect(events.filter((event) => event.type === "lab.notes/noted").map((event) => event.data)).toEqual([{text: "第一笔"}]);
        expect(await session.state(notes)).toEqual({count: 1});
        if (!result.ok) throw new Error(result.code);
        expect(result.seq).toBe(events.at(-1)!.seq);
    });

    test("extensions 输出 38：命令能等自己调的会话指令完成；emit 晚于处理函数里已经受理的指令写下；派生的指令 id 让重发不重复受理", async () => {
        const tidy = defineExtension({
            id: "lab.tidy",
            events: {tidied: ext()},
            slashCommands: [{name: "tidy", description: "tidy", run: async (_args, ctx) => {
                ctx.emit("tidied");
                const cleared = await ctx.clear();
                const titled = await ctx.setTitle("整理过");
                return {value: {cleared: cleared.ok, titled: titled.ok}};
            }}],
        });
        await using session = await createTestSession({extensions: [plugin(tidy)]});
        session.model.script("好");
        await session.say("先说一句");
        expect(await run(session.raw, "tidy", "", "tidy-1")).toMatchObject({ok: true, value: {value: {cleared: true, titled: true}, written: "now"}});
        const order = types(await allEvents(session.raw));
        expect(order.indexOf("contextCleared")).toBeLessThan(order.indexOf("lab.tidy/tidied"));
        expect((await session.raw.snapshot()).title).toBe("整理过");
    });

    test("输出 136：会话、宿主身份得 not-allowed；参数超过 32 KiB 得 args-too-large；没有这个名字得 unknown-slash-command", async () => {
        await using session = await createTestSession({extensions: [plugin(notes)]});
        expect(await session.raw.as({kind: "session", id: "parent"}).runSlashCommand({commandId: id(), name: "note", argsText: "x"})).toMatchObject({ok: false, code: "not-allowed"});
        expect(await session.raw.as({kind: "host", source: {plugin: "lab", label: "定时"}}).runSlashCommand({commandId: id(), name: "note", argsText: "x"})).toMatchObject({ok: false, code: "not-allowed"});
        expect(await run(session.raw, "note", "字".repeat(11_000))).toMatchObject({ok: false, code: "args-too-large"});
        expect(await run(session.raw, "missing")).toMatchObject({ok: false, code: "unknown-slash-command"});
        expect((await allEvents(session.raw)).some((event) => event.type === "lab.notes/noted")).toBe(false);
    });

    test("输出 136：扩展命令在运行中得 running（带 runId）；宿主命令运行中照常执行", async () => {
        const block = blockingTool();
        const host: HostSlashCommand[] = [{name: "rename", run: async (args, ctx) => {
            const titled = await ctx.setTitle(args);
            return titled.ok ? undefined : {reject: {code: titled.code}};
        }}];
        await using session = await createTestSession({extensions: [plugin(notes)], tools: [block.tool], slashCommands: {reservedNames: [], host}});
        session.model.script({tools: [{tool: "lab.block"}]}, "完成");
        const sent = await session.raw.send({commandId: id(), input: {text: "跑起来"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await block.started;
        expect(await run(session.raw, "note", "运行中")).toEqual({ok: false, code: "running", detail: {runId: sent.value.runId}});
        expect(await run(session.raw, "rename", "运行中改名")).toMatchObject({ok: true, value: {written: "none"}});
        block.release();
        await session.raw.waitRun(sent.value.runId);
        expect((await session.raw.snapshot()).title).toBe("运行中改名");
        expect(await run(session.raw, "note", "跑完了")).toMatchObject({ok: true});
    });

    test("输出 136：同名命令还在执行时得 slash-command-busy，不同名的可以同时执行", async () => {
        const hold = gate();
        const entered = gate();
        const slow = defineExtension({id: "lab.slow", slashCommands: [{name: "slow", description: "slow", run: async () => {
            entered.open();
            await hold.promise;
        }}, noop("quick")]});
        await using session = await createTestSession({extensions: [plugin(slow)]});
        const first = run(session.raw, "slow");
        await entered.promise;
        expect(await run(session.raw, "slow")).toMatchObject({ok: false, code: "slash-command-busy"});
        expect(await run(session.raw, "quick")).toMatchObject({ok: true});
        hold.open();
        expect(await first).toMatchObject({ok: true});
        expect(await run(session.raw, "slow")).toMatchObject({ok: true});
    });

    test("输出 136、137：拒绝得 slash-command-rejected 带 code 与 text；抛错得 slash-command-threw 并留诊断；没声明的事件、太大的值得 invalid-output，都不写", async () => {
        const picky = defineExtension({
            id: "lab.picky",
            events: {fine: ext()},
            slashCommands: [
                {name: "refuse", description: "r", run: (_args, ctx) => {
                    ctx.emit("fine");
                    return {reject: {code: "not-today", text: {"zh-CN": "今天不行"}}};
                }},
                {name: "boom", description: "b", run: (_args, ctx) => {
                    ctx.emit("fine");
                    throw new Error("炸了");
                }},
                {name: "stray", description: "s", run: (_args, ctx) => {
                    ctx.emit("fine");
                    (ctx.emit as (name: string) => void)("undeclared");
                }},
                {name: "huge", description: "h", run: (_args, ctx) => {
                    ctx.emit("fine");
                    return {value: "字".repeat(6_000)};
                }},
            ],
        });
        await using session = await createTestSession({extensions: [plugin(picky)]});
        expect(await run(session.raw, "refuse")).toEqual({ok: false, code: "slash-command-rejected", detail: {code: "not-today", text: {"zh-CN": "今天不行"}}});
        expect(await run(session.raw, "boom")).toMatchObject({ok: false, code: "slash-command-threw"});
        expect(await run(session.raw, "stray")).toMatchObject({ok: false, code: "slash-command-invalid-output"});
        expect(await run(session.raw, "huge")).toMatchObject({ok: false, code: "slash-command-invalid-output"});
        expect((await allEvents(session.raw)).some((event) => event.type === "lab.picky/fine")).toBe(false);
        expect((await session.raw.diagnostics()).some((item) => item.code === "slash-command-threw" && item.extension === "lab.picky")).toBe(true);
    });
});

describe("收口", () => {
    test("输出 136：时限到得 slash-command-timeout；之后它调会话指令得 slash-command-closed、emit 只留诊断；同名命令可以再执行；时限超过 60 秒按 60 秒算", async () => {
        const entered = gate();
        const hold = gate();
        let late = null as Promise<unknown> | null;
        const stuck = defineExtension({
            id: "lab.stuck",
            events: {after: ext()},
            slashCommands: [{name: "stuck", description: "s", timeoutMs: 120_000, run: async (_args, ctx) => {
                // 收口时在信号的监听里写：也按收口之后处理。
                ctx.signal.addEventListener("abort", () => ctx.emit("after"));
                entered.open();
                await hold.promise;
                late = ctx.setTitle("迟到的标题");
                ctx.emit("after");
                return {value: "迟到"};
            }}],
        });
        await using session = await createTestSession({extensions: [plugin(stuck)]});
        const pending = run(session.raw, "stuck");
        await entered.promise;
        await session.clock.advance(59_999);
        expect(await Promise.race([pending, Promise.resolve("still running")])).toBe("still running");
        await session.clock.advance(1);
        expect(await pending).toMatchObject({ok: false, code: "slash-command-timeout"});
        expect((await session.raw.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.stuck")).toBe(true);
        hold.open();
        await waitUntil("迟到的会话指令交回", () => late !== null);
        expect(await late).toEqual({ok: false, code: "slash-command-closed"});
        expect((await session.raw.snapshot()).title).toBeNull();
        expect((await session.raw.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.stuck")).toBe(true);
        expect((await allEvents(session.raw)).some((event) => event.type === "lab.stuck/after")).toBe(false);
        // 第二次执行：上一份还没返回时同名命令也能再执行（处理函数不理信号的已知限制），这次立刻交回。
        expect(await run(session.raw, "stuck")).toMatchObject({ok: true, value: {value: "迟到"}});
    });

    test("输出 136：会话关闭时在执行的命令得 session-closed，关闭不等它", async () => {
        const entered = gate();
        const forever = defineExtension({id: "lab.forever", slashCommands: [{name: "forever", description: "f", run: async (_args, ctx) => {
            entered.open();
            await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve));
        }}]});
        const session = await createTestSession({extensions: [plugin(forever), plugin(notes)]});
        expect(await run(session.raw, "note", "关之前", "before-close")).toMatchObject({ok: true});
        const pending = run(session.raw, "forever");
        await entered.promise;
        await session.close();
        expect(await pending).toMatchObject({ok: false, code: "session-closed"});
        // 关闭后不再交回记下的结果（输出 138）。
        expect(await run(session.raw, "note", "关之前", "before-close")).toMatchObject({ok: false, code: "session-closed"});
    });

    test("extensions 输出 35：时限写成 0 或负数按缺省 30 秒算", async () => {
        const entered = gate();
        const zero = defineExtension({id: "lab.zero", slashCommands: [{name: "zero", description: "z", timeoutMs: 0, run: async (_args, ctx) => {
            entered.open();
            await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve));
        }}]});
        await using session = await createTestSession({extensions: [plugin(zero)]});
        const pending = run(session.raw, "zero");
        await entered.promise;
        await session.clock.advance(29_999);
        expect(await Promise.race([pending, Promise.resolve("still running")])).toBe("still running");
        await session.clock.advance(1);
        expect(await pending).toMatchObject({ok: false, code: "slash-command-timeout"});
    });

    test("输出 128、136：句柄坏的那一刻在执行的命令得 log-broken", async () => {
        const failTitles = (store: LogStore): LogStore => ({...store, append: async (handle, events) => (events.some((event) => event.type === "titleChanged") ? {ok: false, code: "storage-failed", detail: {message: "injected"}} : store.append(handle, events))});
        let titled = null as unknown;
        const host: HostSlashCommand[] = [{name: "rename", run: async (args, ctx) => {
            titled = await ctx.setTitle(args);
        }}];
        await using session = await createTestSession({wrapStore: failTitles, slashCommands: {reservedNames: [], host}});
        expect(await run(session.raw, "rename", "写不下")).toMatchObject({ok: false, code: "log-broken"});
        await waitUntil("命令里的改标题交回", () => titled !== null);
        expect(titled).toMatchObject({ok: false, code: "log-broken"});
    });

    test("输出 137：命令开始时的叶子在交回时已不在当前路径上（回退了），写入不写，得 leaf-changed", async () => {
        const entered = gate();
        const hold = gate();
        const late = defineExtension({id: "lab.late", events: {mark: ext()}, slashCommands: [{name: "mark", description: "m", run: async (_args, ctx) => {
            entered.open();
            await hold.promise;
            ctx.emit("mark");
        }}]});
        await using session = await createTestSession({extensions: [plugin(late)]});
        session.model.script("一");
        await session.say("第一问");
        const pending = run(session.raw, "mark");
        await entered.promise;
        const before = (await session.raw.rewindTargets()).find((target) => target.kind === "before-turn")!;
        expect(await session.raw.rewind({commandId: id(), to: before.id})).toMatchObject({ok: true});
        hold.open();
        expect(await pending).toMatchObject({ok: false, code: "leaf-changed"});
        expect((await allEvents(session.raw)).some((event) => event.type === "lab.late/mark")).toBe(false);
    });

    test("输出 136：空闲时撤回所属插件，在执行的命令得 extension-revoked、写入不写，撤回照常完成；宿主命令不受影响", async () => {
        const entered = gate();
        const hold = gate();
        const hostEntered = gate();
        const watcher = defineExtension({id: "lab.watch", events: {seen: ext()}, slashCommands: [{name: "watch", description: "w", run: async (_args, ctx) => {
            entered.open();
            await hold.promise;
            ctx.emit("seen");
        }}]});
        const world = hostWorld({host: [{name: "wait", run: async () => {
            hostEntered.open();
            await hold.promise;
            return {value: "宿主的"};
        }}], reservedNames: []});
        const session = await world.create();
        const handle = await world.publish(watcher);
        const pending = run(session, "watch");
        const hostPending = run(session, "wait");
        await Promise.all([entered.promise, hostEntered.promise]);
        const revoked = world.host.extensions.revoke(handle, "deactivated");
        expect(await pending).toMatchObject({ok: false, code: "extension-revoked"});
        await revoked;
        hold.open();
        expect(await hostPending).toMatchObject({ok: true, value: {value: "宿主的"}});
        await waitUntil("收口后的 emit 留下诊断", async () => (await session.diagnostics()).some((item) => item.code === "late-result-dropped" && item.extension === "lab.watch"));
        expect((await allEvents(session)).some((event) => event.type === "lab.watch/seen")).toBe(false);
        expect((await session.snapshot()).slashCommands.map((item) => item.name)).toEqual(["wait"]);
        await world.host.close(session.id);
    });

    test("输出 136、137：命令自己开的压缩运行中撤回所属插件，命令立刻收口得 extension-revoked", async () => {
        const held = heldCompaction();
        const entered = gate();
        const hold = gate();
        const squeeze = defineExtension({id: "lab.squeeze", slashCommands: [{name: "squeeze", description: "s", run: async (_args, ctx) => {
            const compacting = await ctx.compact();
            entered.open();
            await hold.promise;
            return {value: compacting.ok ? compacting.value.scheduled : compacting.code};
        }}]});
        const world = hostWorld(undefined, {order: {onThreshold: ["held"], onOverflow: ["held"]}, methods: {held: held.method}});
        const session = await world.create();
        const handle = await world.publish(squeeze);
        world.model.script("答");
        const sent = await session.send({commandId: id(), input: {text: "先说一句"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await session.waitRun(sent.value.runId);
        const pending = run(session, "squeeze");
        await Promise.all([entered.promise, held.entered]);
        const revoked = world.host.extensions.revoke(handle, "deactivated");
        expect(await pending).toMatchObject({ok: false, code: "extension-revoked"});
        held.release();
        hold.open();
        await revoked;
        await world.host.close(session.id);
    });
});

describe("写入与收件箱", () => {
    test("输出 137、139：命令自己开了压缩运行、交回时会话在运行，写入在那次运行收口时写出，written 为 later", async () => {
        const held = heldCompaction();
        const squeeze = defineExtension({
            id: "lab.squeeze",
            events: {squeezed: ext<{scheduled: string}>()},
            slashCommands: [{name: "squeeze", description: "s", run: async (_args, ctx) => {
                const compacting = await ctx.compact();
                if (!compacting.ok) return {reject: {code: compacting.code}};
                ctx.emit("squeezed", {scheduled: compacting.value.scheduled});
                return {value: compacting.value.runId ?? null};
            }}],
        });
        const profile = defineProfile({id: "lab.compacting", version: "1", name: "压缩", description: "压缩", system: "系统", compaction: {onThreshold: ["held"]}}) as AnyProfile;
        await using session = await createTestSession({profile, extensions: [plugin(squeeze)], compaction: {order: {onThreshold: ["held"], onOverflow: ["held"]}, methods: {held: held.method}}});
        session.model.script("答一");
        await session.say("第一问");
        const result = await run(session.raw, "squeeze");
        expect(result).toMatchObject({ok: true, value: {written: "later"}});
        if (!result.ok) throw new Error(result.code);
        expect((await allEvents(session.raw)).some((event) => event.type === "lab.squeeze/squeezed")).toBe(false);
        held.release();
        await session.raw.waitRun(result.value.value as string);
        expect(types(await allEvents(session.raw)).slice(-3)).toEqual(["compaction", "runEnded", "lab.squeeze/squeezed"]);
    });
});

describe("重发", () => {
    test("输出 138：同一个 commandId 有过确定结果的交回同一个结果（replayed），不再执行；参数不同得 command-id-conflict；在途时等同一个", async () => {
        let calls = 0;
        const hold = gate();
        const counted = defineExtension({id: "lab.counted", slashCommands: [{name: "count", description: "c", run: async () => {
            calls += 1;
            await hold.promise;
            return {value: calls};
        }}, {name: "refuse", description: "r", run: () => {
            calls += 1;
            return {reject: {code: "no"}};
        }}]});
        await using session = await createTestSession({extensions: [plugin(counted)]});
        const first = run(session.raw, "count", "a", "same");
        const second = run(session.raw, "count", "a", "same");
        expect(await run(session.raw, "count", "b", "same")).toMatchObject({ok: false, code: "command-id-conflict"});
        hold.open();
        expect(await first).toMatchObject({ok: true, value: {value: 1}});
        expect(await second).toMatchObject({ok: true, value: {value: 1}});
        expect(await run(session.raw, "count", "a", "same")).toMatchObject({ok: true, replayed: true, value: {value: 1}});
        expect(await run(session.raw, "refuse", "", "no-1")).toMatchObject({ok: false, code: "slash-command-rejected"});
        expect(await run(session.raw, "refuse", "", "no-1")).toMatchObject({ok: false, code: "slash-command-rejected", replayed: true});
        expect(calls).toBe(2);
    });

    test("输出 138：会话关闭后不再记；重开后用同一个 commandId 重新执行，同样参数的会话指令交回第一次的结果、没写键的 emit 同一序号不再写", async () => {
        const journal = defineExtension({
            id: "lab.journal",
            events: {entry: ext<{n: number}>()},
            slashCommands: [{name: "journal", description: "j", run: async (args, ctx) => {
                await ctx.setTitle(`日志 ${args}`);
                ctx.emit("entry", {n: 1});
            }}],
        });
        await using session = await createTestSession({extensions: [plugin(journal)]});
        expect(await run(session.raw, "journal", "一", "journal-1")).toMatchObject({ok: true, replayed: false, value: {written: "now"}});
        await session.reopen();
        expect(await run(session.raw, "journal", "一", "journal-1")).toMatchObject({ok: true, replayed: false, value: {written: "none"}});
        const events = await allEvents(session.raw);
        expect(events.filter((event) => event.type === "titleChanged")).toHaveLength(1);
        expect(events.filter((event) => event.type === "lab.journal/entry")).toHaveLength(1);
    });
});

/** 插件宿主上的会话：发布、撤回插件扩展走真实的重新装配。 */
function hostWorld(slashCommands?: SessionEnv["slashCommands"], compaction?: SessionEnv["compaction"]) {
    const model = createTestModel();
    const profile = defineProfile({id: "lab.host", version: "1", name: "h", description: "h", system: "系统", ...(compaction === undefined ? {} : {compaction: {onThreshold: ["held"]}})}) as AnyProfile;
    const base: Omit<SessionEnv, "extensions"> = {
        store: createMemoryStore(),
        profiles: {resolve: (key) => (key === profile.id ? profile : key === defaultTestProfile.id ? defaultTestProfile : undefined)},
        models: model.port,
        tools: {declarations: () => [], create: () => Promise.reject(new Error("no tools"))},
        resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
        // 斜杠命令经它取这个会话的视图发会话指令。
        sessions: {get: async (id, issuer) => {
            const found = sessions.find((session) => session.id === id);
            if (found === undefined) throw new Error(`no session ${id}`);
            return found.as(issuer);
        }},
        clock: createTestClock(),
        approve: async () => ({verdict: "allow", by: "test-policy"}),
        ...(slashCommands === undefined ? {} : {slashCommands}),
        ...(compaction === undefined ? {} : {compaction}),
    };
    const host = createAgentHost(base);
    const sessions: SessionApi[] = [];
    return {
        host,
        model,
        async create(): Promise<SessionApi> {
            const created = await host.create({profile: profile.id});
            if (!created.ok) throw new Error(created.code);
            sessions.push(created.value);
            return created.value;
        },
        /** 发布一个扩展，等各会话重新装配完。 */
        async publish(extension: ContributedExtension["extension"]): Promise<ExtensionHandle> {
            const handle: ExtensionHandle = {id: (extension as {id: string}).id, plugin: "lab", declaration: {}, implementation: () => extension};
            host.extensions.prepare(handle);
            host.extensions.published(handle);
            for (const session of sessions) await waitUntil("各会话装上新发布的扩展", async () => (await session.snapshot()).pendingReassembly === null && (await session.snapshot()).extensions.some((item) => item.id === handle.id));
            return handle;
        },
    };
}
