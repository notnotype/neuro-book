/**
 * 在线心跳（docs/specs/telemetry/client.md 输出 11、17；协议的 `POST /v1/heartbeat`）。
 *
 * 时间按 UTC 切成 15 分钟一段，每段至多发两种心跳，各一次：`open`（本进程在运行，不要求窗口或操作）与 `active`（这一段里窗口报过用户
 * 操作）。两种各自排、各自记：`open` 在启动、设置或告知放行、每个段开始时触发，`active` 在这一段里第一次 `presence()` 时触发。触发之后
 * 0 到 `SEND_JITTER_MS` 内随机排一次发送，且不晚于段末前 30 秒（离段末不够时这一段不发这一种）。到点时先按关卡再判一次，再把这一种这一段
 * 写进发送状态（写不下就不发），最后发出。失败一律不重试，等下一段；结果不明（回应丢了、停止时被中止）的那一段也算发过。
 *
 * 为什么发送时刻贴着触发、不摊到整段里：用了几分钟就关掉的应用，排在段后半的发送会随停止取消，这个人这一段就不见了；贴着触发发出，
 * 关得再快也已经在了。随机几十秒只是让同时启动的实例错开。
 *
 * 只有本进程写 `lastHeartbeatSegment`（`active`）与 `lastOpenHeartbeatSegment`（一个状态根同一时间只有一个服务端，client.md“时序与
 * 寿命”）：启动时读一次，之后以内存里的为准，`presence()` 因此是同步的，远程调用返回时这一段的 `active` 已经排好。
 *
 * 停止：先置 `#stopped`、取消排好的发送与段开始的计时，再等在途的那一次走完；在途的请求由出口的停止信号中止（调用方先中止它再调
 * `stop()`），写下段序号之后才发现已停止的，不再发出。
 */

import {LATEST_ANONYMOUS_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {GateDecision} from "../shared/contracts";
import type {RuntimeFacts} from "./daily";
import type {SendStateStore} from "./pending";
import type {Post, PostOutcome} from "./egress";

/** 心跳的段长：UTC 15 分钟（client.md 输出 11）。 */
export const HEARTBEAT_SEGMENT_MS = 15 * 60_000;

/** 段内的发送时刻离段末至少这么远（`#plan`）。 */
export const SEGMENT_END_MARGIN_MS = 30_000;

/** 触发之后随机推迟发送的上限（`#plan`）。 */
export const SEND_JITTER_MS = 60_000;

/** 某个时刻所在的段：自 1970-01-01T00:00Z 起的段序号。 */
export function segmentOf(ms: number): number {
    return Math.floor(ms / HEARTBEAT_SEGMENT_MS);
}

/** 心跳的两种（协议 `activity`）：应用开着、这一段里有用户操作。 */
export type HeartbeatActivity = "open" | "active";

/** 一次心跳的请求体（协议的 `POST /v1/heartbeat`）：`appVersion`、`form` 与每日上报取同一份事实。 */
export function heartbeatBody(facts: Pick<RuntimeFacts, "appVersion" | "form">, activity: HeartbeatActivity): string {
    return JSON.stringify({manifest: {anonymous: LATEST_ANONYMOUS_MANIFEST.version}, appVersion: facts.appVersion, form: facts.form, activity});
}

/** 各种心跳最近发过的段（发送状态里的两个字段）；没发过为 null。 */
export type SentSegments = Readonly<Record<HeartbeatActivity, number | null>>;

export interface HeartbeatSenderOptions {
    readonly clock: RuntimeClock;
    /** 装配参数：取值在 [0, 1) 的随机数，定触发之后的发送时刻。 */
    readonly random: () => number;
    readonly state: SendStateStore;
    readonly gate: () => GateDecision;
    readonly facts: () => Pick<RuntimeFacts, "appVersion" | "form">;
    readonly post: Post;
    /** 遥测自己的诊断：一律 `warn`、不带错误码。 */
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 发送状态里记两种心跳各自最近一段的字段。 */
const STATE_FIELD = {open: "lastOpenHeartbeatSegment", active: "lastHeartbeatSegment"} as const;

export class HeartbeatSender {
    readonly #options: HeartbeatSenderOptions;
    /** 最近一次 `presence()` 的时刻；不记是哪个窗口。 */
    #lastPresence: number | null = null;
    /** 每种已经发过（或已写下、正在发）的最晚的段；启动时取发送状态里的，之后由 `#fire` 推进；晚于此刻所在的段时由 `#plan` 清掉。 */
    readonly #sentSegment: {-readonly [K in HeartbeatActivity]: number | null};
    /** 每种排好的那一次发送：属于哪一段、怎样取消。 */
    readonly #planned: {-readonly [K in HeartbeatActivity]: {readonly segment: number; readonly cancel: () => void} | null} = {open: null, active: null};
    /** 下一个段开始时触发 `open` 的计时。 */
    #cancelBoundary: (() => void) | null = null;
    readonly #inflight = new Set<Promise<void>>();
    #started = false;
    #stopped = false;

    /** `sent` 是启动时发送状态里两个字段的值；它们晚于此刻所在的段时由 `#plan` 清掉。 */
    constructor(options: HeartbeatSenderOptions, sent: SentSegments) {
        this.#options = options;
        this.#sentSegment = {open: sent.open, active: sent.active};
    }

    /** 进程开始计“开着”：排这一段的 `open`，并在之后每个段开始时再排。重复调用无效。 */
    start(): void {
        if (this.#started || this.#stopped) return;
        this.#started = true;
        this.#plan("open", this.#options.clock.now());
        this.#armBoundary();
    }

    /** 窗口里有过用户操作。 */
    presence(): void {
        if (this.#stopped) return;
        const now = this.#options.clock.now();
        this.#lastPresence = now;
        this.#plan("active", now);
        // 段计时在机器睡眠时可能没跟上、醒来的这一段还没排上“开着”：有操作说明进程在跑，顺手补上（已排或已发的 `#plan` 不重排）。
        if (this.#started) this.#plan("open", now);
    }

    /**
     * 基础统计或在线心跳的设置变了、告知写下了（再次告知解除停发，client.md 输出 14）：取消排好的发送（输出 17），再按此刻的关卡重排。
     * 重排只看这一段里已经有过的状态（开着、已有的操作），所以关掉再打开时，这一段照样可以各发一次；关着时 `#plan` 不排。
     */
    settingsChanged(): void {
        this.#cancelPlanned();
        if (this.#stopped) return;
        const now = this.#options.clock.now();
        if (this.#started) this.#plan("open", now);
        if (this.#lastPresence !== null && segmentOf(this.#lastPresence) === segmentOf(now)) this.#plan("active", now);
    }

    async stop(): Promise<void> {
        this.#stopped = true;
        this.#cancelPlanned();
        this.#cancelBoundary?.();
        this.#cancelBoundary = null;
        await Promise.all(this.#inflight);
    }

    #cancelPlanned(): void {
        for (const activity of ["open", "active"] as const) {
            this.#planned[activity]?.cancel();
            this.#planned[activity] = null;
        }
    }

    /** 到下一个段的起点触发 `open`，再接着排再下一个。计时晚到时按当时所在的段排，不补之前的段。 */
    #armBoundary(): void {
        const now = this.#options.clock.now();
        const next = (segmentOf(now) + 1) * HEARTBEAT_SEGMENT_MS;
        this.#cancelBoundary = this.#options.clock.schedule(() => {
            this.#cancelBoundary = null;
            if (this.#stopped) return;
            this.#plan("open", this.#options.clock.now());
            this.#armBoundary();
        }, next - now);
    }

    #plan(activity: HeartbeatActivity, now: number): void {
        if (!this.#options.gate().heartbeat.ok) return;
        const segment = segmentOf(now);
        // 记下的段晚于此刻：本机时钟快过一段又改回（这次运行里，或写下它的那次运行）。按没有发过处理，否则心跳要停到真实时间追上那一段。
        const sent = this.#sentSegment[activity];
        if (sent !== null && sent > segment) this.#sentSegment[activity] = null;
        else if (sent !== null && segment <= sent) return;
        if (this.#planned[activity]?.segment === segment) return;
        // 还排着上一段的（到点回调还没跑）：那一段已经过去，换成这一段。
        this.#planned[activity]?.cancel();
        this.#planned[activity] = null;
        // 发送时刻离段末至少留 `SEGMENT_END_MARGIN_MS`：写入口按收到的那一刻归段，贴着段末发出的会记进下一段。剩下的不够时这一段不发。
        const latest = (segment + 1) * HEARTBEAT_SEGMENT_MS - SEGMENT_END_MARGIN_MS;
        if (latest <= now) return;
        const delay = Math.floor(this.#options.random() * Math.min(SEND_JITTER_MS, latest - now));
        const cancel = this.#options.clock.schedule(() => {
            this.#planned[activity] = null;
            const fired = this.#fire(activity, segment).catch((error: unknown) => {
                // `#fire` 里的步骤都交回结果、不抛；抛了就是代码错了，记下来，不让它成为没人接的 reject。
                this.#options.warn("telemetry.heartbeat-failed", "a heartbeat step failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
            });
            this.#inflight.add(fired);
            void fired.finally(() => this.#inflight.delete(fired));
        }, delay);
        this.#planned[activity] = {segment, cancel};
    }

    async #fire(activity: HeartbeatActivity, segment: number): Promise<void> {
        if (this.#stopped) return;
        // 计时到点时已经过了这一段（机器睡眠之后才醒）：这一段不再补发，写入口按收到的时刻归段，补发会算到别的段上。
        if (segmentOf(this.#options.clock.now()) !== segment) return;
        // 排好之后关卡可能变了（告知、环境变量不会在运行中变，设置会）：发之前再判一次，出口发出前还会再判。
        if (!this.#options.gate().heartbeat.ok) return;
        // 先在内存里认下这一种与这一段：写入期间到来的 `presence()` 不再为它排第二次。写不下时这一段也就不发了。
        this.#sentSegment[activity] = segment;
        // 记录里的段晚于这一段时（时钟往回拨过）照样换成这一段，否则重启之后又被它挡住。
        const field = STATE_FIELD[activity];
        const written = await this.#options.state.update((value) => (value[field] === segment ? value : {...value, [field]: segment}));
        if (!written.ok) {
            this.#options.warn("telemetry.state-unwritable", "the heartbeat was not sent because its segment could not be stored first", {step: "heartbeat", detail: written.detail});
            return;
        }
        if (this.#stopped) return;
        const outcome = await this.#options.post("heartbeat", heartbeatBody(this.#options.facts(), activity));
        this.#settle(outcome);
    }

    /** 失败一律不重试（client.md 输出 11）：记一条诊断，等下一段。 */
    #settle(outcome: PostOutcome): void {
        switch (outcome.kind) {
            case "accepted":
            case "aborted":
                return;
            case "blocked":
                // 再判与发出之间关卡变了：这一段不发，不算失败。
                return;
            case "discard":
                this.#options.warn("telemetry.heartbeat-failed", "the heartbeat was rejected; the next segment sends a new one", {reason: outcome.reason, status: outcome.status});
                return;
            case "retry":
                this.#options.warn("telemetry.heartbeat-failed", "the heartbeat did not get through; the next segment sends a new one", {reason: outcome.reason, status: outcome.status, ...(outcome.detail === undefined ? {} : {detail: outcome.detail})});
                return;
        }
    }
}
