/**
 * 立即事件（docs/specs/telemetry/client.md 输出 12；协议的 `POST /v1/event`）：上一次运行崩溃结束（`crash.ts`）、窗口收到“更新没有完成”
 * （`upgrade.ts`）时各排一条，与每日上报一样先连同编号存进发送状态，再按同样的规则重试与过期（`pending.ts` 的 `PendingRunner`），
 * 被确认（202）后删掉。
 *
 * 一条事件的一生：
 * 1. 发现它的一方在自己的那次写入里经 `withEvent` 把它放进 `events`（至多 4 条，满了丢最旧的），写下之后调 `added()`。
 * 2. `evaluate()`：关卡放行时立刻排一次尝试（退避定下的时刻没到就等到它）；关卡因使用统计或基础统计关着时丢掉全部事件（输出 8、17）；
 *    别的原因留着，排在它满 48 小时的那一刻再看一次，到时按过期丢弃。之后关卡在这次运行里放行（例如再次告知之后清单恢复发送），
 *    下一次 `evaluate()` 把这个“看过期”的计时换成尝试。
 * 3. 每次尝试照 `PendingRunner`：核对、写下尝试次数、发出、按回应删掉或排下一次。
 *
 * 步骤排在本模块自己的队列上；与每日上报、心跳、崩溃标记的写入都经发送状态记录的条件写（`update`）合并，互不覆盖。
 */

import type {AnonymousManifest, UsageManifest} from "@notnotype/nb-site-telemetry-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {GateDecision, GateItem, GateReason} from "../shared/contracts";
import type {RuntimeFacts} from "./daily";
import type {Post} from "./egress";
import {PENDING_MAX_AGE_MS, PendingRunner, realigned, reportIdFrom} from "./pending";
import type {PendingSlot, SendStateStore, Warn} from "./pending";
import {MAX_PENDING_EVENTS} from "./records";
import type {PendingEvent, SendState} from "./records";

/** 第 1 版的两种事件（协议 `POST /v1/event` 的 `kind`）。第 1 版的码只有 `other`，可省，所以请求体不带 `code`。 */
export type EventKind = "crash" | "upgrade_failed";

export interface EventManifests {
    readonly anonymous: AnonymousManifest;
    readonly usage: UsageManifest;
}

/** 一条事件的请求体（协议的 `POST /v1/event`）：`appVersion`、`form` 与每日上报取同一份事实。 */
export function eventBody(reportId: string, kind: EventKind, facts: Pick<RuntimeFacts, "appVersion" | "form">, manifests: EventManifests): string {
    return JSON.stringify({manifest: {anonymous: manifests.anonymous.version, usage: manifests.usage.version}, reportId, appVersion: facts.appVersion, form: facts.form, kind});
}

/**
 * 把 `event` 放进发送状态的 `events`：满 4 条时丢掉最旧的（`dropped`，调用方写下之后交给 `added()` 记诊断）。纯函数，放在发现事件的
 * 那一方自己的写入里调，事件与那一方要改的（崩溃标记、升级结果的去重键）一次写完。
 */
export function withEvent(state: SendState, event: PendingEvent): {readonly state: SendState; readonly dropped: PendingEvent | null} {
    const full = state.events.length >= MAX_PENDING_EVENTS;
    const kept = full ? state.events.slice(state.events.length - MAX_PENDING_EVENTS + 1) : state.events;
    return {state: {...state, events: [...kept, event]}, dropped: full ? (state.events[0] ?? null) : null};
}

export interface EventSenderOptions {
    readonly clock: RuntimeClock;
    /** 装配参数：取值在 [0, 1) 的随机数，用于编号。 */
    readonly random: () => number;
    readonly state: SendStateStore;
    readonly gate: () => GateDecision;
    /**
     * 基础统计与使用统计此刻是不是都开着。关卡因更早的原因（告知是这次运行写下的）关着时报的是那个原因，看不出用户关没关这两个设置，
     * 所以另给。
     */
    readonly optedIn: () => boolean;
    readonly facts: () => Pick<RuntimeFacts, "appVersion" | "form">;
    readonly post: Post;
    readonly manifests: EventManifests;
    readonly warn: Warn;
}

/**
 * 关卡关着时排不排新事件。使用统计或基础统计关着时不排（client.md 输出 12）；两者都开着时，告知是这次运行写下的（下一次启动就放行）、
 * 清单停发（再次告知后放行）照排，留到放行或过期；非发行构建、环境变量关掉、地址未定、没有告知时这份构建或这次运行不会发，也就不排。
 */
const ADD_WHILE_CLOSED: ReadonlySet<GateReason> = new Set(["notice-this-run", "manifest-paused"]);

/** 此刻是不是允许排一条事件（见上）；`optedIn` 是基础统计与使用统计都开着。 */
export function eventEligible(item: GateItem, optedIn: boolean): boolean {
    return optedIn && (item.ok || ADD_WHILE_CLOSED.has(item.reason));
}

/**
 * 关卡因 `reason` 关着时已有的事件丢弃（交回原因）还是留着（null）：用户关掉了使用统计或基础统计才丢（client.md 输出 8、17）。关卡报
 * 更早的原因时也看两个设置本身（`optedIn`）：告知是这次运行写下的时候关掉使用统计，同样丢。
 */
function discardWhenClosed(reason: GateReason, optedIn: boolean): string | null {
    return !optedIn || reason === "basic-off" || reason === "setting-off" ? "usage-off" : null;
}

export class EventSender {
    readonly #options: EventSenderOptions;
    readonly #runner: PendingRunner<PendingEvent>;
    #queue: Promise<void> = Promise.resolve();
    #stopped = false;

    constructor(options: EventSenderOptions) {
        this.#options = options;
        this.#runner = new PendingRunner({
            clock: options.clock,
            state: options.state,
            gate: options.gate,
            post: options.post,
            warn: options.warn,
            slot: eventSlot(options.manifests, options.optedIn),
            enqueue: (task) => this.#enqueue(task),
        });
    }

    /** 此刻要不要排一条事件（发现事件的一方据此决定在自己的写入里带不带它）。 */
    eligible(): boolean {
        return eventEligible(this.#options.gate().event, this.#options.optedIn());
    }

    /** 组一条新事件（编号随之定下）；由调用方经 `withEvent` 放进自己的那次写入。 */
    create(kind: EventKind): PendingEvent {
        const reportId = reportIdFrom(this.#options.random);
        return {reportId, body: eventBody(reportId, kind, this.#options.facts(), this.#options.manifests), storedAt: this.#options.clock.now(), attempts: 0, notBefore: null};
    }

    /** 调用方把事件写下之后调：被挤掉的那条记诊断，再排尝试。 */
    added(dropped: PendingEvent | null): Promise<void> {
        if (dropped !== null) this.#options.warn("telemetry.event-discarded", "the oldest pending event was discarded to make room", {reason: "full"});
        return this.evaluate();
    }

    /** 按此刻的关卡排尝试或丢弃；启动、设置或告知变化、加了事件时都调它，重复调用无害。 */
    evaluate(): Promise<void> {
        return this.#enqueue(() => this.#evaluate());
    }

    async stop(): Promise<void> {
        this.#stopped = true;
        this.#runner.stop();
        await this.#queue;
    }

    #enqueue(task: () => Promise<void>): Promise<void> {
        const run = this.#queue.then(() => (this.#stopped ? undefined : task()));
        // 队列里一步失败不该卡住后面的步骤：记一条诊断，继续。
        this.#queue = run.catch((error: unknown) => {
            this.#options.warn("telemetry.sender-failed", "a telemetry event step failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        });
        return this.#queue;
    }

    async #evaluate(): Promise<void> {
        const read = await this.#options.state.read();
        if (!read.ok) {
            this.#options.warn("telemetry.state-unreadable", "telemetry send state could not be read", {detail: read.detail});
            return;
        }
        const events = read.value.events;
        if (events.length === 0) return;
        const gate = this.#options.gate().event;
        const now = this.#options.clock.now();
        const discard = gate.ok ? null : discardWhenClosed(gate.reason, this.#options.optedIn());
        if (discard !== null) {
            // 用户关掉了使用统计或基础统计：立刻丢掉，不等下一次尝试才核对。
            for (const event of events) await this.#runner.drop(event.reportId, discard);
            return;
        }
        // 存着的时刻按 `realigned` 读（本机时钟快过又改回时，按它们排要等到真实时间追上才再看），到点的那次尝试会把改回的写下。
        for (const event of events.map((stored) => realigned(stored, now))) {
            const scheduled = this.#runner.scheduledKind(event.reportId);
            if (gate.ok) {
                // 放行：立刻（或等到退避定下的时刻）。已经排着尝试的（退避中）不动；排着的是关着时的“到期再看”，换成尝试。
                if (scheduled === "attempt") continue;
                this.#runner.schedule(event.reportId, Math.max(now, event.notBefore ?? now) - now, "attempt");
                continue;
            }
            // 留着：到满 48 小时的那一刻再看一次，那时按过期丢弃。已经排着的（不论哪一种）不动。
            if (scheduled !== null) continue;
            this.#runner.schedule(event.reportId, event.storedAt + PENDING_MAX_AGE_MS - now, "expiry");
        }
    }
}

/** 立即事件在发送状态里的位置与规则：存在 `events` 里，按编号找；关卡的 `event` 项；见文件头。 */
function eventSlot(manifests: EventManifests, optedIn: () => boolean): PendingSlot<PendingEvent> {
    return {
        ingest: "event",
        diagnostics: {discarded: "telemetry.event-discarded", retry: "telemetry.event-retry", dropped: "telemetry.fields-dropped", noun: "event"},
        find: (state, reportId) => state.events.find((event) => event.reportId === reportId) ?? null,
        replace: (state, reportId, next) => {
            const index = state.events.findIndex((event) => event.reportId === reportId);
            if (index < 0) return state;
            const events = [...state.events];
            if (next === null) events.splice(index, 1);
            else events[index] = next;
            return {...state, events};
        },
        gateItem: (gate) => gate.event,
        discardWhenClosed: (reason) => discardWhenClosed(reason, optedIn()),
        // 清单版本对不上（升级之后留下的旧版本那一条）就丢弃（client.md 输出 8、14）；原文是本插件写的，读不懂说明它坏了。
        check: (event) => {
            const declared = manifestOf(event.body);
            if (declared === null) return {kind: "discard", reason: "unreadable"};
            if (declared.anonymous !== manifests.anonymous.version || declared.usage !== manifests.usage.version) return {kind: "discard", reason: "manifest-changed"};
            return {kind: "send", item: event};
        },
        accepted: (state) => state,
    };
}

function manifestOf(body: string): {readonly anonymous: unknown; readonly usage: unknown} | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        // 读不懂：调用方按丢弃处理并记诊断。
        return null;
    }
    if (typeof parsed !== "object" || parsed === null) return null;
    const manifest: unknown = (parsed as {manifest?: unknown}).manifest;
    if (typeof manifest !== "object" || manifest === null) return null;
    const {anonymous, usage} = manifest as {anonymous?: unknown; usage?: unknown};
    return {anonymous, usage};
}
