/**
 * 主对话的持有（docs/specs/bots/main-conversation.md 输出 2、6、10 与“时序与寿命”）：长会话的指标、停止与 bot 能不能用。打开耗时要真的
 * 超过 2 秒、在途的 `hold` 要卡在停止信号的两边、诊断帧要恰好落在读快照的途中，真实会话造不出这些时刻，所以 `agentKey` 用照门面合同
 * 写的替身：`header`、`create`、`hold`、`profiles()`、`session(id).snapshot()` 与 `session(id).subscribe()` 的交回形状与真实门面相同
 * （真实门面的持有与打开耗时由 `agent.test.ts`、`kit/sessions/table.test.ts` 测，真实目录与内核只读的判定由 `bots.test.ts` 验收 7 测）。
 */

import {describe, expect, test} from "bun:test";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {Frame} from "@notnotype/nb-harness/kernel/contracts";
import {SessionUnavailable} from "@notnotype/nb-harness/kit/sessions";

import type {AgentService, HoldResult, ProfileEntry} from "nbook/plugins/agent/shared/contracts";

import {BotsStopping, BUSY_RETRY_MS, MainConversations, SLOW_OPEN_MS} from "./main";
import type {BotRecord} from "./store";

const BOT: BotRecord = {id: "lyra", name: "星璃", preset: "nbook.bots.lyra", profile: "nbook.bots.companion", createdAt: 1};

/** 手动时钟；`pending` 是还排着、没取消的回调数。 */
function manualClock(): RuntimeClock & {advance(ms: number): void; pending(): number} {
    let now = 0;
    const pending: {at: number; callback: () => void; cancelled: boolean}[] = [];
    return {
        now: () => now,
        pending: () => pending.filter((item) => !item.cancelled).length,
        schedule: (callback, ms) => {
            const item = {at: now + ms, callback, cancelled: false};
            pending.push(item);
            return () => {
                item.cancelled = true;
            };
        },
        advance: (ms) => {
            now += ms;
            for (const item of pending.splice(0)) {
                if (item.cancelled) continue;
                if (item.at <= now) item.callback();
                else pending.push(item);
            }
        },
    };
}

type Header = {readonly ok: true; readonly value: {readonly owner?: {readonly plugin: string; readonly id: string}}} | {readonly ok: false; readonly code: string};
const OWNED: Header = {ok: true, value: {owner: {plugin: "nbook.bots", id: "lyra"}}};

type Snapshot = {readonly head: number; readonly profile: {readonly id: string}; readonly readOnly: {readonly code: string} | null; readonly pendingReassembly: null; readonly status?: {readonly state: "running"; readonly runId: string}};
/** 快照里的运行状态只有删除停运行时读（`stopMainRun`）。 */
const SNAPSHOT: Snapshot = {head: 42, profile: {id: "nbook.bots.companion"}, readOnly: null, pendingReassembly: null, status: {state: "running", runId: "run-1"}};
const COMPANION_ENTRY = {key: "nbook.bots.companion", name: "陪伴", description: "", source: "nbook.bots", status: "ok"} as const satisfies ProfileEntry;

/**
 * 门面的替身：`header` 按 `headers` 里排好的结果依次交回（排完了交回归属对的会话头），`create` 交回 `created`，`hold` 每次按 `holds`
 * 里排好的结果交回（可以是挂着的 Promise）。`calls` 记下调用的先后。`profiles()` 交回 `catalog` 此刻的值（缺省只有 BOT 的 Profile、
 * `ok`）；`snapshot()` 按 `snapshots` 里排好的依次交回（`"fail"` 是读失败，排着的错误照抛，排完了交回能用的快照）；`subscribe` 的监听存在
 * `listeners` 里，`emit` 往这些监听发一帧。`order` 记下订阅与读快照的先后。`running()` 交回 `running` 此刻的值（缺省空），`abort` 记进
 * `calls`（带视图是不是用户的身份）、交回 `aborted`（缺省停下了）。
 */
function agent(holds: Array<HoldResult | Promise<HoldResult>>, options: {readonly headers?: Header[]; readonly created?: {readonly ok: boolean; readonly code?: string}; readonly catalog?: {current: readonly ProfileEntry[]}; readonly snapshots?: Array<Snapshot | "fail" | Error | Promise<Snapshot>>; readonly running?: {current: readonly string[]}; readonly aborted?: {readonly ok: boolean; readonly code?: string}; readonly retired?: {readonly ok: boolean; readonly code?: string}; readonly released?: string[]} = {}): {readonly service: AgentService; readonly calls: string[]; readonly listeners: Set<(frame: Frame) => void>; readonly order: string[]; emit(code: string): void} {
    const calls: string[] = [];
    const order: string[] = [];
    const headers = [...(options.headers ?? [])];
    const snapshots = [...(options.snapshots ?? [])];
    const catalog = options.catalog ?? {current: [COMPANION_ENTRY]};
    const listeners = new Set<(frame: Frame) => void>();
    const service = {
        header: async () => {
            calls.push("header");
            return headers.shift() ?? OWNED;
        },
        create: async () => {
            calls.push("create");
            return options.created ?? {ok: false, code: "session-exists"};
        },
        hold: async (id: string) => {
            calls.push(`hold:${id}`);
            return holds.shift() ?? {ok: false, code: "session-busy"};
        },
        profiles: () => catalog.current,
        running: () => options.running?.current ?? [],
        // 与放掉持有记在同一份 `released` 里，看得出先后。
        retire: async (id: string) => {
            options.released?.push(`retire:${id}`);
            return options.retired ?? {ok: true};
        },
        stopDescendants: async (id: string) => {
            options.released?.push(`stop:${id}`);
            return {ok: true, stopped: [], left: []};
        },
        session: (id: string, view?: {readonly asUser?: boolean}) => ({
            abort: async (args: {readonly commandId: string; readonly runId?: string}) => {
                calls.push(`abort:${id}:${view?.asUser === true ? "user" : "host"}:${args.commandId.startsWith(`bot-remove-${BOT.id}-`) ? "id" : args.commandId}:${String(args.runId)}`);
                return options.aborted ?? {ok: true, value: {aborted: true}, seq: 1, replayed: false};
            },
            snapshot: async () => {
                order.push("snapshot");
                const next = snapshots.shift() ?? SNAPSHOT;
                if (next === "fail") throw new Error("读不到快照");
                if (next instanceof Error) throw next;
                return next;
            },
            subscribe: (listener: (frame: Frame) => void) => {
                order.push("subscribe");
                const entry = (frame: Frame): void => listener(frame);
                listeners.add(entry);
                return () => {
                    listeners.delete(entry);
                };
            },
        }),
    } as unknown as AgentService;
    const emit = (code: string): void => {
        for (const listener of [...listeners]) listener({type: "diagnostic", diagnostic: {code, message: code}} as unknown as Frame);
    };
    return {service, calls, listeners, order, emit};
}

/** 让排在链上的几步走完（替身的调用都是立即完成的 Promise）。 */
async function settle(): Promise<void> {
    for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** 等重试那一轮走完（替身的调用都是立即完成的 Promise）。 */
async function waitUntilHeld(main: MainConversations): Promise<void> {
    for (let round = 0; round < 50 && main.state("lyra").state !== "held"; round += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(main.state("lyra")).toEqual({state: "held"});
}

const held = (opened: number | null, released: string[]): HoldResult => ({ok: true, value: {opened, release: () => released.push("released")}});

describe("主对话的持有", () => {
    test("输出 6：实际打开了才记 bots.main-opened（事件数取快照的 head），超过 2 秒另记 bots.main-open-slow；复用已开的不记", async () => {
        for (const [opened, expected] of [[SLOW_OPEN_MS + 1, ["info:main-opened", "warn:main-open-slow"]], [SLOW_OPEN_MS, ["info:main-opened"]], [null, []]] as const) {
            const reports: string[] = [];
            const data: unknown[] = [];
            const released: string[] = [];
            const main = new MainConversations({agent: agent([held(opened, released)]).service, clock: manualClock(), changed: () => undefined, report: (level, code, _message, detail) => {
                reports.push(`${level}:${code}`);
                data.push(detail);
            }});
            expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
            expect(reports).toEqual([...expected]);
            if (opened !== null) expect(data[0]).toEqual({bot: "lyra", session: "bot-lyra", events: 42, ms: opened});
        }
    });

    test("输出 2：session-busy 记进状态、5 秒后重试；停止信号之后不再重试", async () => {
        const clock = manualClock();
        const {service, calls} = agent([{ok: false, code: "session-busy"}, {ok: false, code: "session-busy"}]);
        const main = new MainConversations({agent: service, clock, changed: () => undefined, report: () => undefined});
        expect(await main.ensure(BOT, {create: false})).toMatchObject({ok: false, code: "session-busy"});
        expect(main.state("lyra")).toEqual({state: "failed", code: "session-busy"});
        clock.advance(BUSY_RETRY_MS);
        await Promise.resolve();
        await new Promise((resolve) => setImmediate(resolve));
        expect(calls.filter((call) => call.startsWith("hold"))).toHaveLength(2);
        expect(clock.pending()).toBe(1);
        main.seal();
        expect(clock.pending()).toBe(0);
        clock.advance(BUSY_RETRY_MS * 3);
        await new Promise((resolve) => setImmediate(resolve));
        expect(calls.filter((call) => call.startsWith("hold"))).toHaveLength(2);
        await expect(main.ensure(BOT)).rejects.toBeInstanceOf(BotsStopping);
    });

    test("时序与寿命：停止信号之后才交回的持有立即放掉；stop 等在途的一步，再放掉已有的持有", async () => {
        let answer!: (result: HoldResult) => void;
        const late = new Promise<HoldResult>((resolve) => {
            answer = resolve;
        });
        const released: string[] = [];
        const main = new MainConversations({agent: agent([late]).service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        const ensuring = main.ensure(BOT);
        await new Promise((resolve) => setImmediate(resolve));
        const stopping = main.stop();
        answer(held(10, released));
        await expect(ensuring).rejects.toBeInstanceOf(BotsStopping);
        await stopping;
        expect(released).toEqual(["released"]);

        const releasedLater: string[] = [];
        const other = new MainConversations({agent: agent([held(null, releasedLater)]).service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        expect(await other.ensure(BOT)).toMatchObject({ok: true});
        expect(releasedLater).toEqual([]);
        await other.stop();
        expect(releasedLater).toEqual(["released"]);
    });

    test("输出 1：同一个 bot 并发的 ensure 依次跑，后到的看到已持有就交回同一个结果，只 hold 一次", async () => {
        const released: string[] = [];
        const {service, calls} = agent([held(null, released)]);
        const main = new MainConversations({agent: service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        const same = {ok: true, sessionId: "bot-lyra"} as const;
        expect(await Promise.all([main.ensure(BOT), main.ensure(BOT), main.ensure(BOT)])).toEqual([same, same, same]);
        expect(calls).toEqual(["header", "hold:bot-lyra"]);
    });
    test("输出 1：会话不在就建；建时得 session-exists（别处刚建了）就回去读会话头，归属对再持有", async () => {
        const released: string[] = [];
        const {service, calls} = agent([held(null, released)], {headers: [{ok: false, code: "session-not-found"}], created: {ok: false, code: "session-exists"}});
        const main = new MainConversations({agent: service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(calls).toEqual(["header", "create", "header", "hold:bot-lyra"]);
    });

    test("输出 1、3：会话头读不懂时交回那个码、记进状态，不当成会话不在去建", async () => {
        const {service, calls} = agent([], {headers: [{ok: false, code: "log-corrupt"}]});
        const main = new MainConversations({agent: service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        expect(await main.ensure(BOT)).toMatchObject({ok: false, code: "log-corrupt"});
        expect(main.state("lyra")).toEqual({state: "failed", code: "log-corrupt"});
        expect(calls).toEqual(["header"]);
    });

    test("输出 2、3：hold 得别的码只记进状态、不排重试；下一次 ensure 经 opening 再持有", async () => {
        const clock = manualClock();
        const released: string[] = [];
        const states: string[] = [];
        const {service} = agent([{ok: false, code: "log-broken"}, held(null, released)]);
        const main = new MainConversations({agent: service, clock, changed: () => states.push(main.state("lyra").state), report: () => undefined});
        expect(await main.ensure(BOT)).toMatchObject({ok: false, code: "log-broken"});
        expect(main.state("lyra")).toEqual({state: "failed", code: "log-broken"});
        expect(clock.pending()).toBe(0);
        states.length = 0;
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(states).toEqual(["opening", "held"]);
    });

    test("输出 9：持有得 session-incomplete 时按 bot 记录建一次，补成了再持有（刚建的已开着、不记打开）；建仍被拒就交回 session-incomplete、不再循环", async () => {
        const incomplete = {ok: false, code: "session-incomplete"} as const;
        const released: string[] = [];
        const reports: string[] = [];
        const repaired = agent([incomplete, held(null, released)], {created: {ok: true}});
        const main = new MainConversations({agent: repaired.service, clock: manualClock(), changed: () => undefined, report: (_level, code) => reports.push(code)});
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(repaired.calls).toEqual(["header", "hold:bot-lyra", "create", "hold:bot-lyra"]);
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(reports).toEqual([]);

        const refused = agent([incomplete, incomplete], {created: incomplete});
        const other = new MainConversations({agent: refused.service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        expect(await other.ensure(BOT)).toMatchObject(incomplete);
        expect(refused.calls).toEqual(["header", "hold:bot-lyra", "create"]);
        expect(other.state("lyra")).toEqual({state: "failed", code: "session-incomplete"});
    });

    test("输出 9：后台持有得 session-incomplete 只记 failed、不建；下一次 ensureMain 再试", async () => {
        const clock = manualClock();
        const released: string[] = [];
        const {service, calls} = agent([{ok: false, code: "session-incomplete"}, {ok: false, code: "session-incomplete"}, held(null, released)], {created: {ok: true}});
        const main = new MainConversations({agent: service, clock, changed: () => undefined, report: () => undefined});
        expect(await main.ensure(BOT, {create: false})).toMatchObject({ok: false, code: "session-incomplete"});
        expect(main.state("lyra")).toEqual({state: "failed", code: "session-incomplete"});
        expect(calls).toEqual(["header", "hold:bot-lyra"]);
        expect(clock.pending()).toBe(0);
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(calls).toEqual(["header", "hold:bot-lyra", "header", "hold:bot-lyra", "create", "hold:bot-lyra"]);
    });

    test("输出 6：先得 session-busy、重试后打开：打开耗时只算成功那一次，重试的等待不算进去", async () => {
        const clock = manualClock();
        const released: string[] = [];
        const data: unknown[] = [];
        const {service} = agent([{ok: false, code: "session-busy"}, held(120, released)]);
        const main = new MainConversations({agent: service, clock, changed: () => undefined, report: (_level, code, _message, detail) => {
            if (code === "main-opened") data.push(detail);
        }});
        expect(await main.ensure(BOT, {create: false})).toMatchObject({ok: false, code: "session-busy"});
        clock.advance(BUSY_RETRY_MS);
        await waitUntilHeld(main);
        expect(data).toEqual([{bot: "lyra", session: "bot-lyra", events: 42, ms: 120}]);
    });
});

describe("bot 能不能用（输出 10）", () => {
    const PROFILE = BOT.profile;
    /** 记下推过的状态（每次 `changed` 时的整个状态）、`held` 与 `released` 的调用、诊断码。 */
    function observe(service: AgentService, clock: RuntimeClock = manualClock()): {readonly main: MainConversations; readonly states: unknown[]; readonly heldCalls: string[]; readonly releasedCalls: string[]; readonly reports: string[]} {
        const states: unknown[] = [];
        const heldCalls: string[] = [];
        const releasedCalls: string[] = [];
        const reports: string[] = [];
        const main: MainConversations = new MainConversations({
            agent: service,
            clock,
            changed: () => states.push(main.state("lyra")),
            report: (_level, code) => reports.push(code),
            held: (bot) => heldCalls.push(bot.id),
            released: (bot) => releasedCalls.push(bot.id),
        });
        return {main, states, heldCalls, releasedCalls, reports};
    }

    test("目录里：没有这个 key 记 unknown-profile、unavailable 记 profile-unavailable（带 problem），都不读会话头；error 算能用，照常持有", async () => {
        const missing = agent([], {catalog: {current: []}});
        const absent = observe(missing.service);
        const unknown = {code: "unknown-profile", profile: PROFILE} as const;
        expect(await absent.main.ensure(BOT)).toEqual({ok: false, code: "bot-unavailable", detail: unknown});
        expect(absent.main.state("lyra")).toEqual({state: "unavailable", ...unknown});
        expect(missing.calls).toEqual([]);

        const problem = {code: "tools-missing", tools: ["test.tool"]};
        const unavailable = agent([], {catalog: {current: [{...COMPANION_ENTRY, status: "unavailable", problem} as ProfileEntry]}});
        const off = observe(unavailable.service);
        expect(await off.main.ensure(BOT)).toEqual({ok: false, code: "bot-unavailable", detail: {code: "profile-unavailable", profile: PROFILE, problem}});
        expect(off.main.state("lyra")).toEqual({state: "unavailable", code: "profile-unavailable", profile: PROFILE, problem});
        expect(unavailable.calls).toEqual([]);

        const released: string[] = [];
        const erroring = agent([held(null, released)], {catalog: {current: [{...COMPANION_ENTRY, status: "error", problem: {code: "build-failed", file: "x.profile.tsx", message: "坏了"}} as ProfileEntry]}});
        const stale = observe(erroring.service);
        expect(await stale.main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(stale.main.state("lyra")).toEqual({state: "held"});
    });

    test("建：create 得 unknown-profile、profile-invalid 时按同名的码记不可用，不记 failed", async () => {
        for (const code of ["unknown-profile", "profile-invalid"] as const) {
            const {service, calls} = agent([], {headers: [{ok: false, code: "session-not-found"}], created: {ok: false, code}});
            const {main} = observe(service);
            expect(await main.ensure(BOT)).toEqual({ok: false, code: "bot-unavailable", detail: {code, profile: PROFILE}});
            expect(main.state("lyra")).toEqual({state: "unavailable", code, profile: PROFILE});
            expect(calls).toEqual(["header", "create"]);
        }
    });

    test("持有后：快照只读是 unknown-profile、tools-missing、dependency-missing 时（实际打开与复用已开的都查）放掉持有、退订帧，记不可用；不推 held、不开始数未读、不记打开", async () => {
        const cases = [
            ["unknown-profile", {code: "unknown-profile", profile: PROFILE}],
            ["tools-missing", {code: "profile-unavailable", profile: PROFILE, problem: {code: "tools-missing"}}],
            ["dependency-missing", {code: "profile-invalid", profile: PROFILE}],
        ] as const;
        for (const [readOnly, reason] of cases) {
            for (const opened of [120, null]) {
                const released: string[] = [];
                const fake = agent([held(opened, released)], {snapshots: [{head: 7, profile: SNAPSHOT.profile, readOnly: {code: readOnly}, pendingReassembly: null}]});
                const {main, states, heldCalls, releasedCalls, reports} = observe(fake.service);
                expect(await main.ensure(BOT)).toEqual({ok: false, code: "bot-unavailable", detail: reason});
                expect(main.state("lyra")).toEqual({state: "unavailable", ...reason});
                expect(released).toEqual(["released"]);
                expect(fake.listeners.size).toBe(0);
                expect(states).not.toContainEqual({state: "held"});
                expect(heldCalls).toEqual([]);
                // 没持有过，也就没有要放掉的（`released` 只给持有过的）。
                expect(releasedCalls).toEqual([]);
                expect(reports).not.toContain("main-opened");
            }
        }
    });

    test("持有后：reassembly-failed 不算不能用，照常 held；快照读不到时这一次按能用算（打开的事件数为 null）", async () => {
        const released: string[] = [];
        const reassembly = agent([held(null, released)], {snapshots: [{head: 7, profile: SNAPSHOT.profile, readOnly: {code: "reassembly-failed"}, pendingReassembly: null}]});
        const kept = observe(reassembly.service);
        expect(await kept.main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(kept.main.state("lyra")).toEqual({state: "held"});
        expect(kept.heldCalls).toEqual(["lyra"]);
        expect(released).toEqual([]);

        const data: unknown[] = [];
        const failing = agent([held(30, released)], {snapshots: ["fail"]});
        const main = new MainConversations({agent: failing.service, clock: manualClock(), changed: () => undefined, report: (_level, code, _message, detail) => {
            if (code === "main-opened") data.push(detail);
        }});
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(data).toEqual([{bot: "lyra", session: "bot-lyra", events: null, ms: 30}]);
    });

    test("持有后先判、判过才算持有：先订阅帧再读快照；读快照途中到的诊断帧不漏，判过之后重读再判；不可用时从没推过 held", async () => {
        let answer!: (snapshot: Snapshot) => void;
        const reading = new Promise<Snapshot>((resolve) => {
            answer = resolve;
        });
        const released: string[] = [];
        const fake = agent([held(null, released)], {snapshots: [reading, {head: 7, profile: SNAPSHOT.profile, readOnly: {code: "unknown-profile"}, pendingReassembly: null}]});
        const {main, states, heldCalls, releasedCalls} = observe(fake.service);
        const ensuring = main.ensure(BOT);
        await settle();
        expect(fake.order).toEqual(["subscribe", "snapshot"]);
        // Profile 恰在读快照的途中被撤回：帧先到，读到的快照还是能用的那份。
        fake.emit("unknown-profile");
        answer(SNAPSHOT);
        expect(await ensuring).toEqual({ok: true, sessionId: "bot-lyra"});
        await settle();
        expect(main.state("lyra")).toEqual({state: "unavailable", code: "unknown-profile", profile: PROFILE});
        expect(released).toEqual(["released"]);
        expect(releasedCalls).toEqual(["lyra"]);
        expect(fake.listeners.size).toBe(0);
        // held 只在判过能用之后推：这一次读到的快照能用，所以推过一次 held，随后的重判推 unavailable。
        expect(states).toEqual([{state: "opening"}, {state: "held"}, {state: "unavailable", code: "unknown-profile", profile: PROFILE}]);
        expect(heldCalls).toEqual(["lyra"]);
    });

    test("持有中：三种诊断帧之一到了就重读快照再判，不可用时放掉持有、退订帧、调 released；别的诊断帧不重判", async () => {
        const released: string[] = [];
        const fake = agent([held(null, released)], {snapshots: [SNAPSHOT, {head: 7, profile: SNAPSHOT.profile, readOnly: {code: "dependency-missing"}, pendingReassembly: null}, {head: 7, profile: SNAPSHOT.profile, readOnly: {code: "tools-missing"}, pendingReassembly: null}]});
        const {main, releasedCalls} = observe(fake.service);
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(fake.listeners.size).toBe(1);
        // 别的诊断码不重判：排着的只读快照不会被读走。
        fake.emit("model-failed");
        await settle();
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(fake.order).toEqual(["subscribe", "snapshot"]);

        fake.emit("tools-missing");
        await settle();
        expect(main.state("lyra")).toEqual({state: "unavailable", code: "profile-invalid", profile: PROFILE});
        expect(released).toEqual(["released"]);
        expect(fake.listeners.size).toBe(0);
        expect(releasedCalls).toEqual(["lyra"]);
    });

    test("已持有的 bot：目录里变不可用时（create: false 的重判）放掉持有、退订帧、调 released，不再读快照", async () => {
        const released: string[] = [];
        const catalog = {current: [COMPANION_ENTRY] as readonly ProfileEntry[]};
        const fake = agent([held(null, released)], {catalog});
        const {main, releasedCalls} = observe(fake.service);
        expect(await main.ensure(BOT, {create: false})).toEqual({ok: true, sessionId: "bot-lyra"});
        catalog.current = [];
        expect(await main.ensure(BOT, {create: false})).toEqual({ok: false, code: "bot-unavailable", detail: {code: "unknown-profile", profile: PROFILE}});
        expect(main.state("lyra")).toEqual({state: "unavailable", code: "unknown-profile", profile: PROFILE});
        expect(released).toEqual(["released"]);
        expect(fake.listeners.size).toBe(0);
        expect(releasedCalls).toEqual(["lyra"]);
        expect(fake.order).toEqual(["subscribe", "snapshot"]);
    });

    test("已持有的 bot 再 ensure 时只判目录、不读快照（快照的变化由帧触发）", async () => {
        const released: string[] = [];
        const fake = agent([held(null, released)], {snapshots: [SNAPSHOT, {head: 7, profile: SNAPSHOT.profile, readOnly: {code: "unknown-profile"}, pendingReassembly: null}]});
        const {main} = observe(fake.service);
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(fake.order).toEqual(["subscribe", "snapshot"]);
    });

    test("从 unavailable 重判：不推 opening；能用了推 held，没有主对话（create: false）推 none", async () => {
        const released: string[] = [];
        const catalog = {current: [] as readonly ProfileEntry[]};
        const back = agent([held(null, released)], {catalog});
        const resumed = observe(back.service);
        await resumed.main.ensure(BOT);
        catalog.current = [COMPANION_ENTRY];
        resumed.states.length = 0;
        expect(await resumed.main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(resumed.states).toEqual([{state: "held"}]);

        const empty = {current: [] as readonly ProfileEntry[]};
        const none = agent([], {catalog: empty, headers: [{ok: false, code: "session-not-found"}]});
        const absent = observe(none.service);
        await absent.main.ensure(BOT, {create: false});
        empty.current = [COMPANION_ENTRY];
        absent.states.length = 0;
        expect(await absent.main.ensure(BOT, {create: false})).toEqual({ok: false, code: "session-not-found"});
        expect(absent.states).toEqual([{state: "none"}]);
    });

    test("状态没变不推：同一原因再判不推；原因的 code 或 problem 变了照推", async () => {
        const catalog = {current: [] as readonly ProfileEntry[]};
        const fake = agent([], {catalog});
        const {main, states} = observe(fake.service);
        await main.ensure(BOT, {create: false});
        await main.ensure(BOT, {create: false});
        expect(states).toEqual([{state: "unavailable", code: "unknown-profile", profile: PROFILE}]);
        catalog.current = [{...COMPANION_ENTRY, status: "unavailable", problem: {code: "tools-missing", tools: ["a"]}} as ProfileEntry];
        await main.ensure(BOT, {create: false});
        catalog.current = [{...COMPANION_ENTRY, status: "unavailable", problem: {code: "tools-missing", tools: ["b"]}} as ProfileEntry];
        await main.ensure(BOT, {create: false});
        expect(states.slice(1)).toEqual([
            {state: "unavailable", code: "profile-unavailable", profile: PROFILE, problem: {code: "tools-missing", tools: ["a"]}},
            {state: "unavailable", code: "profile-unavailable", profile: PROFILE, problem: {code: "tools-missing", tools: ["b"]}},
        ]);
    });

    test("读快照失败（持有后与持有中重判）这一次按能用算，写 bots.main-snapshot-unreadable（带 bot id 与码）；封住之后读不到的不写", async () => {
        const released: string[] = [];
        const reports: Array<{readonly code: string; readonly data: unknown}> = [];
        const fake = agent([held(null, released)], {snapshots: [new SessionUnavailable("log-corrupt", "bot-lyra"), new Error("读不到快照")]});
        const main = new MainConversations({agent: fake.service, clock: manualClock(), changed: () => undefined, report: (_level, code, _message, data) => reports.push({code, data})});
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(reports).toEqual([{code: "main-snapshot-unreadable", data: {bot: "lyra", code: "log-corrupt"}}]);
        fake.emit("unknown-profile");
        await settle();
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(released).toEqual([]);
        expect(reports.slice(1)).toEqual([{code: "main-snapshot-unreadable", data: {bot: "lyra", code: "error"}}]);

        // 停止中读不到快照是预期的：先封住、再让读快照失败，不写诊断。
        let fail!: (error: Error) => void;
        const failing = new Promise<Snapshot>((_resolve, reject) => {
            fail = reject;
        });
        const quiet: string[] = [];
        const stopping = agent([held(null, released)], {snapshots: [failing]});
        const sealed = new MainConversations({agent: stopping.service, clock: manualClock(), changed: () => undefined, report: (_level, code) => quiet.push(code)});
        const ensuring = sealed.ensure(BOT);
        await settle();
        sealed.seal();
        fail(new SessionUnavailable("unavailable", "bot-lyra"));
        await expect(ensuring).rejects.toBeInstanceOf(BotsStopping);
        expect(quiet).toEqual([]);
    });

    test("目录变化的重判（recheck）只判不可用的与已持有的：failed（owner-mismatch）与 none 不读会话头、不调 hold、不推变化；已持有的变不可用放掉，不可用的变能用重新持有", async () => {
        const mismatch = agent([], {headers: [{ok: true, value: {owner: {plugin: "nbook.bots", id: "nova"}}}]});
        const failed = observe(mismatch.service);
        expect(await failed.main.ensure(BOT)).toEqual({ok: false, code: "owner-mismatch"});
        expect(mismatch.calls).toEqual(["header"]);
        failed.states.length = 0;
        expect(await failed.main.recheck(BOT)).toBeNull();
        expect(mismatch.calls).toEqual(["header"]);
        expect(failed.states).toEqual([]);
        expect(failed.main.state("lyra")).toEqual({state: "failed", code: "owner-mismatch"});

        const untouched = agent([]);
        const none = observe(untouched.service);
        expect(await none.main.recheck(BOT)).toBeNull();
        expect(untouched.calls).toEqual([]);
        expect(none.states).toEqual([]);

        const released: string[] = [];
        const catalog = {current: [COMPANION_ENTRY] as readonly ProfileEntry[]};
        const fake = agent([held(null, released), held(null, released)], {catalog});
        const {main} = observe(fake.service);
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        catalog.current = [];
        expect(await main.recheck(BOT)).toEqual({ok: false, code: "bot-unavailable", detail: {code: "unknown-profile", profile: PROFILE}});
        expect(released).toEqual(["released"]);
        catalog.current = [COMPANION_ENTRY];
        expect(await main.recheck(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(main.state("lyra")).toEqual({state: "held"});
        expect(fake.calls).toEqual(["header", "hold:bot-lyra", "header", "hold:bot-lyra"]);
    });

    test("重判排在 bot 的链上：先到的 ensure（卡在 hold 上）先做完，recheck 才开始、看到的是它做完的结果", async () => {
        let grant!: (result: HoldResult) => void;
        const pending = new Promise<HoldResult>((resolve) => {
            grant = resolve;
        });
        const released: string[] = [];
        const catalog = {current: [COMPANION_ENTRY] as readonly ProfileEntry[]};
        const fake = agent([pending], {catalog});
        const {main, states} = observe(fake.service);
        const ensuring = main.ensure(BOT);
        await settle();
        // ensure 已过了目录这一步、卡在 hold 上；目录此刻撤回了，recheck 排在它后面。
        expect(fake.calls).toEqual(["header", "hold:bot-lyra"]);
        catalog.current = [];
        const rechecking = main.recheck(BOT);
        await settle();
        expect(fake.calls).toEqual(["header", "hold:bot-lyra"]);
        expect(states).toEqual([{state: "opening"}]);
        grant(held(null, released));
        expect(await ensuring).toEqual({ok: true, sessionId: "bot-lyra"});
        // recheck 在 ensure 做完之后才开始：这时已持有，目录撤回了，于是放掉并记不可用。排在前面就看不到这份持有，会交回 null、状态停在 held。
        expect(await rechecking).toEqual({ok: false, code: "bot-unavailable", detail: {code: "unknown-profile", profile: PROFILE}});
        expect(states).toEqual([{state: "opening"}, {state: "held"}, {state: "unavailable", code: "unknown-profile", profile: PROFILE}]);
        expect(released).toEqual(["released"]);
        expect(fake.calls).toEqual(["header", "hold:bot-lyra"]);
    });

    test("变成 unavailable 时先放掉持有再推变化：推出的那一刻持有已放掉、帧已退订、停止数未读已通知，里面读到的是新状态", async () => {
        const released: string[] = [];
        const catalog = {current: [COMPANION_ENTRY] as readonly ProfileEntry[]};
        const fake = agent([held(null, released)], {catalog});
        const releasedCalls: string[] = [];
        const atNotice: Array<{readonly released: string[]; readonly listeners: number}> = [];
        const atPush: Array<{readonly state: unknown; readonly released: string[]; readonly releasedCalls: string[]; readonly listeners: number}> = [];
        const main: MainConversations = new MainConversations({
            agent: fake.service,
            clock: manualClock(),
            changed: () => atPush.push({state: main.state("lyra"), released: [...released], releasedCalls: [...releasedCalls], listeners: fake.listeners.size}),
            report: () => undefined,
            // 停止数未读最后通知：通知的那一刻持有已放掉、帧已退订。
            released: (bot) => {
                releasedCalls.push(bot.id);
                atNotice.push({released: [...released], listeners: fake.listeners.size});
            },
        });
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        atPush.length = 0;
        catalog.current = [];
        expect(await main.recheck(BOT)).toMatchObject({ok: false, code: "bot-unavailable"});
        expect(atPush).toEqual([{state: {state: "unavailable", code: "unknown-profile", profile: PROFILE}, released: ["released"], releasedCalls: ["lyra"], listeners: 0}]);
        expect(atNotice).toEqual([{released: ["released"], listeners: 0}]);
    });

    test("停止信号之后才轮到的一步不再开始新的工作：不查目录；已持有的不放掉、不推变化（停止时才放掉），没持有的得 BotsStopping", async () => {
        // 已持有：持有中的重判卡在读快照上，让后面的一步排在链上；随后停止开始，目录也恰好变了（停止时插件撤回贡献）。
        let answer!: (snapshot: Snapshot) => void;
        const reading = new Promise<Snapshot>((resolve) => {
            answer = resolve;
        });
        let lookups = 0;
        let entries: readonly ProfileEntry[] = [COMPANION_ENTRY];
        const catalog = {
            get current(): readonly ProfileEntry[] {
                lookups += 1;
                return entries;
            },
        };
        const released: string[] = [];
        const fake = agent([held(null, released)], {catalog, snapshots: [SNAPSHOT, reading]});
        const {main, states, releasedCalls} = observe(fake.service);
        expect(await main.ensure(BOT)).toEqual({ok: true, sessionId: "bot-lyra"});
        fake.emit("unknown-profile");
        await settle();
        expect(fake.order).toEqual(["subscribe", "snapshot", "snapshot"]);
        const queued = main.ensure(BOT, {create: false});
        const rechecking = main.recheck(BOT);
        main.seal();
        entries = [];
        lookups = 0;
        states.length = 0;
        answer(SNAPSHOT);
        expect(await queued).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(await rechecking).toEqual({ok: true, sessionId: "bot-lyra"});
        expect(lookups).toBe(0);
        expect(released).toEqual([]);
        expect(releasedCalls).toEqual([]);
        expect(states).toEqual([]);
        await main.stop();
        expect(released).toEqual(["released"]);

        // 没持有：在途的持有卡住，后面排着一步；停止时目录查不了（服务端 nbook.agent 也在停）。排着的那步交回 BotsStopping，不是查目录的错。
        let grant!: (result: HoldResult) => void;
        const pending = new Promise<HoldResult>((resolve) => {
            grant = resolve;
        });
        let stopped = false;
        const closing = {
            get current(): readonly ProfileEntry[] {
                if (stopped) throw new Error("会话表在停");
                return [COMPANION_ENTRY];
            },
        };
        const lateReleased: string[] = [];
        const late = agent([pending], {catalog: closing});
        const other = observe(late.service);
        const first = other.main.ensure(BOT);
        await settle();
        // 先接住失败：它与前一步几乎同时 reject，等前一步时它还没有处理者。
        const behind = other.main.ensure(BOT, {create: false}).then(() => null, (error: unknown) => error);
        other.main.seal();
        stopped = true;
        grant(held(null, lateReleased));
        await expect(first).rejects.toBeInstanceOf(BotsStopping);
        expect(await behind).toBeInstanceOf(BotsStopping);
        expect(lateReleased).toEqual(["released"]);
        expect(other.reports).toEqual([]);
    });
});

describe("删除之后的主对话（bots.md 输出 23 第 5 步与“时序与寿命”）", () => {
    test("在途的 ensure 先做完，retire 排在它后面放掉它拿到的持有；之后的 ensure 得 unknown-bot、不再读会话头，recheck 不再做；状态回到 none", async () => {
        let resolveHold!: (result: HoldResult) => void;
        const pending = new Promise<HoldResult>((resolve) => {
            resolveHold = resolve;
        });
        const {service, calls} = agent([pending]);
        const released: string[] = [];
        const stopped: string[] = [];
        const main = new MainConversations({agent: service, clock: manualClock(), changed: () => undefined, report: () => undefined, released: (bot) => stopped.push(bot.id)});
        const settledOrder: string[] = [];
        const ensuring = main.ensure(BOT).then((result) => {
            settledOrder.push("ensure");
            return result;
        });
        await settle();
        expect(calls).toEqual(["header", "hold:bot-lyra"]);
        const retiring = main.retire(BOT).then(() => settledOrder.push("retire"));
        // retire 之后到的 ensure 当场得 unknown-bot，不排队、不读会话头。
        expect(await main.ensure(BOT)).toEqual({ok: false, code: "unknown-bot"});
        resolveHold(held(null, released));
        expect(await ensuring).toEqual({ok: true, sessionId: "bot-lyra"});
        await retiring;
        expect(settledOrder).toEqual(["ensure", "retire"]);
        expect(released).toEqual(["released"]);
        expect(stopped).toEqual(["lyra"]);
        expect(main.state("lyra")).toEqual({state: "none"});
        expect(await main.recheck(BOT)).toBeNull();
        expect(calls).toEqual(["header", "hold:bot-lyra"]);
    });

    test("session-busy 的重试随 retire 取消", async () => {
        const clock = manualClock();
        const {service, calls} = agent([{ok: false, code: "session-busy"}]);
        const main = new MainConversations({agent: service, clock, changed: () => undefined, report: () => undefined});
        expect(await main.ensure(BOT, {create: false})).toMatchObject({ok: false, code: "session-busy"});
        expect(clock.pending()).toBe(1);
        await main.retire(BOT);
        expect(clock.pending()).toBe(0);
        clock.advance(BUSY_RETRY_MS);
        await settle();
        expect(calls).toEqual(["header", "hold:bot-lyra"]);
    });

    test("让主对话退役、停下它派出去的，再放掉持有；退役不了交回 false、写 bots.main-retire-failed，持有照样放掉；没有会话的算做成；封住之后不退役", async () => {
        const cases = [
            {retired: {ok: true}, expected: true, reports: [], calls: ["retire:bot-lyra", "stop:bot-lyra", "released"]},
            {retired: {ok: false, code: "log-broken"}, expected: false, reports: ["warn:main-retire-failed:log-broken"], calls: ["retire:bot-lyra", "released"]},
            {retired: {ok: false, code: "session-not-found"}, expected: true, reports: [], calls: ["retire:bot-lyra", "stop:bot-lyra", "released"]},
            {retired: {ok: false, code: "log-corrupt"}, expected: true, reports: ["warn:session-retire-skipped:log-corrupt"], calls: ["retire:bot-lyra", "stop:bot-lyra", "released"]},
        ] as const;
        for (const {retired, expected, reports: wanted, calls: steps} of cases) {
            const reports: string[] = [];
            const released: string[] = [];
            const {service, calls} = agent([held(null, released)], {retired, released});
            const main = new MainConversations({agent: service, clock: manualClock(), changed: () => undefined, report: (level, code, _message, data) => reports.push(`${level}:${code}:${String(data.code)}`)});
            await main.ensure(BOT);
            expect(await main.retire(BOT)).toBe(expected);
            expect(released).toEqual([...steps]);
            expect(calls.filter((call) => call.startsWith("abort"))).toEqual([]);
            expect(reports).toEqual([...wanted]);
        }

        const released: string[] = [];
        const sealed = agent([held(null, released)], {released});
        const stopping = new MainConversations({agent: sealed.service, clock: manualClock(), changed: () => undefined, report: () => undefined});
        await stopping.ensure(BOT);
        stopping.seal();
        expect(await stopping.retire(BOT)).toBe(false);
        expect(released).toEqual(["released"]);
    });
});
