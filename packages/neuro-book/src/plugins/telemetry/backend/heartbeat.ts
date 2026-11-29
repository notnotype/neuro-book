/**
 * 在线心跳（docs/specs/telemetry/client.md 输出 11、17；协议的 `POST /v1/heartbeat`）。
 *
 * 一段的一生：时间按 UTC 切成 15 分钟一段。某段里窗口第一次报来有过用户操作（`presence()`）、关卡又放行时，在这一刻到段末前 30 秒
 * 之间随机排一次发送（离段末不足 30 秒时这一段不发）；同一段里之后的操作不再排。到点时先按关卡再判一次，再把这一段写进发送状态的 `lastHeartbeatSegment`（写不下就不发），
 * 最后发出。失败一律不重试，等下一段；结果不明（回应丢了、停止时被中止）的那一段也算发过。没有操作的段不排，也就不发。
 *
 * “最近 15 分钟内有过操作”按“这一段里、发送时刻之前有过操作”实现：比滑动的 15 分钟窗口严，没有操作的段因此一定不发。发送时刻从
 * 第一次操作起算，而不是整段里随机，否则落在操作之前的那部分时刻要么不发、要么要改到别的时刻。
 *
 * 只有本进程写 `lastHeartbeatSegment`（一个状态根同一时间只有一个服务端，client.md“时序与寿命”）：启动时读一次，之后以内存里的
 * 为准，`presence()` 因此是同步的，远程调用返回时这一段已经排好。
 *
 * 停止：先置 `#stopped`、取消排好的发送，再等在途的那一次走完；在途的请求由出口的停止信号中止（调用方先中止它再调 `stop()`），
 * 写下段序号之后才发现已停止的，不再发出。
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

/** 某个时刻所在的段：自 1970-01-01T00:00Z 起的段序号。 */
export function segmentOf(ms: number): number {
    return Math.floor(ms / HEARTBEAT_SEGMENT_MS);
}

/** 一次心跳的请求体（协议的 `POST /v1/heartbeat`）：`appVersion`、`form` 与每日上报取同一份事实。 */
export function heartbeatBody(facts: Pick<RuntimeFacts, "appVersion" | "form">): string {
    return JSON.stringify({manifest: {anonymous: LATEST_ANONYMOUS_MANIFEST.version}, appVersion: facts.appVersion, form: facts.form});
}

export interface HeartbeatSenderOptions {
    readonly clock: RuntimeClock;
    /** 装配参数：取值在 [0, 1) 的随机数，定段内的发送时刻。 */
    readonly random: () => number;
    readonly state: SendStateStore;
    readonly gate: () => GateDecision;
    readonly facts: () => Pick<RuntimeFacts, "appVersion" | "form">;
    readonly post: Post;
    /** 遥测自己的诊断：一律 `warn`、不带错误码。 */
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export class HeartbeatSender {
    readonly #options: HeartbeatSenderOptions;
    /** 最近一次 `presence()` 的时刻；不记是哪个窗口。 */
    #lastPresence: number | null = null;
    /** 已经发过（或已写下、正在发）的最晚的段；启动时取发送状态里的，之后由 `#fire` 推进；晚于此刻所在的段时由 `#plan` 清掉。 */
    #sentSegment: number | null;
    /** 排好的那一次发送：属于哪一段、怎样取消。 */
    #planned: {readonly segment: number; readonly cancel: () => void} | null = null;
    readonly #inflight = new Set<Promise<void>>();
    #stopped = false;

    /** `lastSegment` 是启动时发送状态里的 `lastHeartbeatSegment`；它晚于此刻所在的段时由 `#plan` 清掉。 */
    constructor(options: HeartbeatSenderOptions, lastSegment: number | null) {
        this.#options = options;
        this.#sentSegment = lastSegment;
    }

    /** 窗口里有过用户操作。 */
    presence(): void {
        if (this.#stopped) return;
        const now = this.#options.clock.now();
        this.#lastPresence = now;
        this.#plan(now);
    }

    /**
     * 基础统计或在线心跳的设置变了、告知写下了（再次告知解除停发，client.md 输出 14）：取消排好的发送（输出 17），再按此刻的关卡重排。
     * 重排只看这一段里已经有过的操作，所以关掉再打开时，这一段照样可以发一次；关着时 `#plan` 不排。
     */
    settingsChanged(): void {
        this.#cancelPlanned();
        if (this.#stopped || this.#lastPresence === null) return;
        const now = this.#options.clock.now();
        if (segmentOf(this.#lastPresence) === segmentOf(now)) this.#plan(now);
    }

    async stop(): Promise<void> {
        this.#stopped = true;
        this.#cancelPlanned();
        await Promise.all(this.#inflight);
    }

    #cancelPlanned(): void {
        this.#planned?.cancel();
        this.#planned = null;
    }

    #plan(now: number): void {
        if (!this.#options.gate().heartbeat.ok) return;
        const segment = segmentOf(now);
        // 记下的段晚于此刻：本机时钟快过一段又改回（这次运行里，或写下它的那次运行）。按没有发过处理，否则心跳要停到真实时间追上那一段。
        if (this.#sentSegment !== null && this.#sentSegment > segment) this.#sentSegment = null;
        if (this.#sentSegment !== null && segment <= this.#sentSegment) return;
        if (this.#planned?.segment === segment) return;
        // 还排着上一段的（到点回调还没跑）：那一段已经过去，换成这一段。
        this.#cancelPlanned();
        // 发送时刻离段末至少留 `SEGMENT_END_MARGIN_MS`：写入口按收到的那一刻归段，贴着段末发出的会记进下一段。剩下的不够时这一段不发。
        const latest = (segment + 1) * HEARTBEAT_SEGMENT_MS - SEGMENT_END_MARGIN_MS;
        if (latest <= now) return;
        const delay = Math.floor(this.#options.random() * (latest - now));
        const cancel = this.#options.clock.schedule(() => {
            this.#planned = null;
            const fired = this.#fire(segment).catch((error: unknown) => {
                // `#fire` 里的步骤都交回结果、不抛；抛了就是代码错了，记下来，不让它成为没人接的 reject。
                this.#options.warn("telemetry.heartbeat-failed", "a heartbeat step failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
            });
            this.#inflight.add(fired);
            void fired.finally(() => this.#inflight.delete(fired));
        }, delay);
        this.#planned = {segment, cancel};
    }

    async #fire(segment: number): Promise<void> {
        if (this.#stopped) return;
        // 计时到点时已经过了这一段（机器睡眠之后才醒）：这一段不再补发，写入口按收到的时刻归段，补发会算到别的段上。
        if (segmentOf(this.#options.clock.now()) !== segment) return;
        // 排好之后关卡可能变了（告知、环境变量不会在运行中变，设置会）：发之前再判一次，出口发出前还会再判。
        if (!this.#options.gate().heartbeat.ok) return;
        // 先在内存里认下这一段：写入期间到来的 `presence()` 不再为它排第二次。写不下时这一段也就不发了。
        this.#sentSegment = segment;
        // 记录里的段晚于这一段时（时钟往回拨过）照样换成这一段，否则重启之后又被它挡住。
        const written = await this.#options.state.update((value) => (value.lastHeartbeatSegment === segment ? value : {...value, lastHeartbeatSegment: segment}));
        if (!written.ok) {
            this.#options.warn("telemetry.state-unwritable", "the heartbeat was not sent because its segment could not be stored first", {step: "heartbeat", detail: written.detail});
            return;
        }
        if (this.#stopped) return;
        const outcome = await this.#options.post("heartbeat", heartbeatBody(this.#options.facts()));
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
