/**
 * 每日上报的发送器（docs/specs/telemetry/client.md 输出 6 到 10、13、16、17 与“失败与恢复”）。
 *
 * 一份上报的一生：
 * 1. `evaluate()`：关卡放行、本机 UTC 日晚于上一次成功的服务端日与上一次成功时本机的 UTC 日、又没有待发的一份时，立刻组好并存下
 *    （编号随之定下）；存不下就不发。
 * 2. 在之后 1 到 10 分钟内随机的时刻第一次尝试；进程在那之前停止就算没发，下一次启动接着用存下的那一份（同一个编号）。
 * 3. 每次尝试之前先按此刻的设置与清单核对（`recheck`），连同“已尝试次数”写回，写不下就不发；再经出口发出。
 * 4. 写入口收下：在同一次写入里写“上一次成功的服务端日”“上一次成功时本机的 UTC 日”“上一次报过使用档的本机日”并删掉待发的一份。被拒（400、413、3xx 等）：
 *    丢弃。暂时不行（429、5xx、连不上）：按退避或 `Retry-After` 定下一次的时刻，写进待发的一份，重启后照样等到它。
 * 5. 存下超过 48 小时、或已尝试 16 次还没被确认的，丢弃。
 *
 * 所有读写发送状态的步骤排在一条队列上（`#enqueue`）：设置变化、告知记录变化、到点的尝试与跨过 UTC 零点各自触发，互不交错，
 * “读出、算出、写回”之间不会被另一步插进来。停止时先置 `#stopped`、取消计时器、中止在途的请求，再等队列走完：停止路径上不出网，
 * 被中止的那次尝试不改状态。
 */

import {dailyReportSchema} from "@notnotype/nb-site-telemetry-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

import {dayNumber, dayOfNumber} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay} from "nbook/plugins/stats/shared/contracts";
import {localDate} from "nbook/shared/local-date";

import {composeDaily, recheck} from "../shared/compose";
import type {DailyFacts, DailyManifests, DailyReport, RecheckVerdict} from "../shared/compose";
import type {GateDecision, NoticeValue} from "../shared/contracts";
import {utcDay} from "../shared/facts";
import {MAX_RETRY_WAIT_MS} from "./egress";
import type {Post, PostOutcome} from "./egress";
import type {PendingDaily, SendState} from "./records";

/** 第一次尝试落在存下之后（或本次启动之后）的 1 到 10 分钟之间（client.md 输出 6）。 */
export const FIRST_ATTEMPT_MIN_MS = 60_000;
export const FIRST_ATTEMPT_SPAN_MS = 9 * 60_000;
/** 退避从 1 分钟起逐次加倍（client.md 输出 7），上限 `MAX_RETRY_WAIT_MS`。 */
export const RETRY_BASE_MS = 60_000;
/** 待发的一份至多留 48 小时、至多尝试 16 次（client.md 输出 7）。 */
export const PENDING_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const PENDING_MAX_ATTEMPTS = 16;

const DAY_MS = 86_400_000;

/** 上报编号的字符（协议的 `reportId`）；22 个字符，每个 6 比特，共 132 比特。 */
const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const ID_LENGTH = 22;

/** 由装配参数 `random`（取值在 [0, 1)）生成一个上报编号。 */
export function reportIdFrom(random: () => number): string {
    let id = "";
    for (let index = 0; index < ID_LENGTH; index += 1) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)] ?? "_";
    return id;
}

/** 第 `attempts` 次尝试失败之后等多久再试。 */
export function backoffMs(attempts: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_WAIT_MS);
}

/** 存下的一份按此刻的依据核对之后要发的原文；`discard` 时这一份不该再发。 */
export type CheckedPending =
    | {readonly kind: "send"; readonly body: string; readonly usageDay: LocalDay | null}
    | {readonly kind: "discard"; readonly reason: "anonymous-off" | "manifest-changed" | "unreadable"};

/**
 * 存下的一份在发出之前的样子（client.md 输出 8、13）：发送器每次尝试发的、“查看将要发送的内容”展示的都是它，所以两边逐字节相同。
 * 原文读不懂（不是合格的一份上报）按丢弃处理：记录是本插件写的，读不懂说明它坏了，发出去只会被拒。
 */
export function checkPending(pending: PendingDaily, verdict: RecheckVerdict, manifests: DailyManifests): CheckedPending {
    let report: unknown;
    try {
        report = JSON.parse(pending.body);
    } catch {
        // 原文不是 JSON：上面的注释说明了为什么按丢弃处理；调用方记诊断。
        return {kind: "discard", reason: "unreadable"};
    }
    // 先看清单版本：升级之后存下的旧版本那一份按“清单变了”丢弃（client.md 输出 14），而不是当成读不懂。
    if (!sameManifests(report, manifests)) return {kind: "discard", reason: "manifest-changed"};
    if (!isReportOf(report, manifests)) return {kind: "discard", reason: "unreadable"};
    const result = recheck({report, usageDay: pending.usageDay}, verdict);
    if (result.kind === "discard") return result;
    return {kind: "send", body: JSON.stringify(result.report), usageDay: result.usageDay};
}

/** 原文声明的清单版本与此刻所用的相同；读不出版本的交给 schema 判读不懂。 */
function sameManifests(value: unknown, manifests: DailyManifests): boolean {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, "manifest")) return true;
    const declared: unknown = (value as {manifest: unknown}).manifest;
    if (typeof declared !== "object" || declared === null) return true;
    const {anonymous, usage} = declared as {anonymous?: unknown; usage?: unknown};
    if (typeof anonymous === "number" && anonymous !== manifests.anonymous.version) return false;
    return !(typeof usage === "number" && usage !== manifests.usage.version);
}

const schemas = new Map<string, TSchema>();

/** 原文是不是按这两份清单组出的一份合格的上报（合同包的 `dailyReportSchema`）。 */
function isReportOf(value: unknown, manifests: DailyManifests): value is DailyReport {
    if (typeof value !== "object" || value === null) return false;
    const withUsage = Object.hasOwn(value, "usage");
    const key = `${String(manifests.anonymous.version)}/${withUsage ? String(manifests.usage.version) : "-"}`;
    let schema = schemas.get(key);
    if (schema === undefined) {
        schema = dailyReportSchema(manifests.anonymous, withUsage ? manifests.usage : null);
        schemas.set(key, schema);
    }
    return Value.Check(schema, value);
}

/** 发送状态记录的读写；`update` 一次写完，失败时交回原因。 */
export interface SendStateStore {
    read(): Promise<{readonly ok: true; readonly value: SendState} | {readonly ok: false; readonly detail: string}>;
    update(change: (current: SendState) => SendState): Promise<{readonly ok: true; readonly value: SendState} | {readonly ok: false; readonly detail: string}>;
}

/** 匿名档里随运行时来的事实（`facts.ts` 换算过的取值）。 */
export type RuntimeFacts = Pick<DailyFacts, "appVersion" | "channel" | "form" | "osVersion" | "arch" | "locale" | "region">;

export interface DailySenderOptions {
    readonly clock: RuntimeClock;
    /** 装配参数：取值在 [0, 1) 的随机数，用于编号与发送时刻。 */
    readonly random: () => number;
    readonly state: SendStateStore;
    readonly gate: () => GateDecision;
    /** “使用统计”设置此刻的有效值。 */
    readonly usageSetting: () => boolean;
    readonly notice: () => NoticeValue | null;
    readonly facts: () => RuntimeFacts;
    /** 本机统计里某个本机日的数；读不了为 null（这一份只带匿名档）。 */
    readonly statsDay: (day: LocalDay) => Promise<StatsDay | null>;
    readonly post: Post;
    readonly manifests: DailyManifests;
    /** 遥测自己的诊断：一律 `warn`、不带错误码（不被本机统计当成错误码计数，再被上报出去）。 */
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export class DailySender {
    readonly #options: DailySenderOptions;
    #queue: Promise<void> = Promise.resolve();
    #stopped = false;
    #attemptTimer: (() => void) | null = null;
    #dayTimer: (() => void) | null = null;
    /**
     * 尝试之前写不下尝试次数时（`#attempt`），内存里接着数的次数：记录一直写不下时退避照样逐次加倍，而不是每分钟试一次。只属于
     * `reportId` 那一份；写下了就以记录为准。
     */
    #unsavedAttempts: {readonly reportId: string; readonly attempts: number} | null = null;

    constructor(options: DailySenderOptions) {
        this.#options = options;
    }

    /** 按此刻的设置、告知与日期决定要不要组一份、要不要排一次尝试。设置或告知变化、跨过 UTC 零点时都调它；重复调用无害。 */
    evaluate(): Promise<void> {
        return this.#enqueue(() => this.#evaluate());
    }

    /** 此刻存下的一份发出之前的原文（client.md 输出 13）；没有、或核对之后不该发时为 null。 */
    async preview(): Promise<string | null> {
        const read = await this.#options.state.read();
        if (!read.ok || read.value.pending === null) return null;
        const checked = checkPending(read.value.pending, this.#verdict(this.#options.gate(), read.value), this.#options.manifests);
        return checked.kind === "send" ? checked.body : null;
    }

    /** 停止：不再排新的尝试，取消计时器，等队列里的步骤走完。在途的请求由出口的停止信号中止（调用方先中止它再调这里）。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#attemptTimer?.();
        this.#attemptTimer = null;
        this.#dayTimer?.();
        this.#dayTimer = null;
        await this.#queue;
    }

    #enqueue(task: () => Promise<void>): Promise<void> {
        const run = this.#queue.then(() => (this.#stopped ? undefined : task()));
        // 队列里一步失败不该卡住后面的步骤：记一条诊断，继续。
        this.#queue = run.catch((error: unknown) => {
            this.#options.warn("telemetry.sender-failed", "a telemetry sender step failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        });
        return this.#queue;
    }

    #verdict(gate: GateDecision, current: SendState): RecheckVerdict {
        const {manifests} = this.#options;
        return {
            anonymous: gate.daily.anonymous.ok,
            usage: gate.daily.usage.ok,
            usageEnabled: this.#options.usageSetting(),
            usageSince: current.usageSince,
            manifests: {anonymous: manifests.anonymous.version, usage: manifests.usage.version},
        };
    }

    async #evaluate(): Promise<void> {
        const {clock, state} = this.#options;
        const read = await state.read();
        if (!read.ok) {
            this.#options.warn("telemetry.state-unreadable", "telemetry send state could not be read", {detail: read.detail});
            return;
        }
        let current = read.value;
        const now = clock.now();
        current = await this.#trackUsageSince(current, localDate(now));
        const gate = this.#options.gate();
        this.#scheduleDayChange(now);
        // 基础统计关掉之后不再发（client.md 输出 17）：存下的一份立刻丢掉，不等到下一次尝试时才核对，“查看将要发送的内容”随之没有原文。
        if (current.pending !== null && !gate.daily.anonymous.ok && gate.daily.anonymous.reason === "basic-off") {
            await this.#dropPending(current.pending, "anonymous-off");
            return;
        }
        if (current.pending === null && gate.daily.anonymous.ok && this.#isNewServerDay(current, now)) {
            const stored = await this.#storeNew(current, gate, now);
            if (stored === null) return;
            current = stored;
        }
        if (current.pending !== null && gate.daily.anonymous.ok) this.#scheduleFirstAttempt(current.pending, now);
    }

    /**
     * “使用统计打开的本机日”（client.md 输出 9）：设置开着而记录为空时记今天（关到开，或启动时才发现已开），关着时清掉。按此刻的设置
     * 比对记录，不记上一次看到的值：设置变化与启动走的是同一条路。
     */
    async #trackUsageSince(current: SendState, today: LocalDay): Promise<SendState> {
        const on = this.#options.usageSetting();
        if (on === (current.usageSince !== null)) return current;
        const updated = await this.#options.state.update((value) => ({...value, usageSince: on ? (value.usageSince ?? today) : null}));
        if (updated.ok) return updated.value;
        this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "usage-since", detail: updated.detail});
        return current;
    }

    #isNewServerDay(current: SendState, now: number): boolean {
        const day = utcDay(now);
        if (current.lastSentUtcDay !== null && day <= current.lastSentUtcDay) return false;
        return current.lastServerDay === null || day > current.lastServerDay;
    }

    /** 组好一份并存下；存不下（或组不出）就不发，交回 null。 */
    async #storeNew(current: SendState, gate: GateDecision, now: number): Promise<SendState | null> {
        const notice = this.#options.notice();
        // 关卡放行就意味着有告知记录；这里再判一次，类型上也就不用断言。
        if (notice === null) return null;
        const localDay = localDate(now);
        const usageDay = gate.daily.usage.ok ? await this.#statsDay(dayOfNumber(dayNumber(localDay)! - 1)) : null;
        let pending: PendingDaily;
        try {
            const reportId = reportIdFrom(this.#options.random);
            const composed = composeDaily(
                {...this.#options.facts(), reportId, noticeSeen: notice.where, usageEnabled: this.#options.usageSetting(), utcDay: utcDay(now), localDay},
                usageDay,
                current,
                this.#options.manifests,
            );
            pending = {reportId, body: JSON.stringify(composed.report), storedAt: now, attempts: 0, usageDay: composed.usageDay, notBefore: null};
        } catch (error) {
            // 组装只在调用方给错了数（日期、统计的日子）时抛：这一份不发，记下原因。
            this.#options.warn("telemetry.compose-failed", "the daily report could not be composed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
            return null;
        }
        const updated = await this.#options.state.update((value) => (value.pending === null ? {...value, pending} : value));
        if (!updated.ok) {
            this.#options.warn("telemetry.pending-unsaved", "the daily report was not sent because it could not be stored first", {detail: updated.detail});
            return null;
        }
        return updated.value;
    }

    /**
     * 本机统计里某一天的数。读服务抛错（例如统计的提供者停了、门面作废）按读不出处理：这一份只带匿名档（client.md“失败与恢复”），
     * 不让整份不发。
     */
    async #statsDay(day: LocalDay): Promise<StatsDay | null> {
        try {
            return await this.#options.statsDay(day);
        } catch (error) {
            this.#options.warn("telemetry.stats-unreadable", "local stats could not be read; the daily report carries the anonymous tier only", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
            return null;
        }
    }

    #scheduleFirstAttempt(pending: PendingDaily, now: number): void {
        if (this.#attemptTimer !== null || this.#stopped) return;
        const first = now + FIRST_ATTEMPT_MIN_MS + Math.floor(this.#options.random() * FIRST_ATTEMPT_SPAN_MS);
        this.#scheduleAttempt(Math.max(first, pending.notBefore ?? 0) - now);
    }

    #scheduleAttempt(delayMs: number): void {
        if (this.#stopped) return;
        this.#attemptTimer?.();
        this.#attemptTimer = this.#options.clock.schedule(() => {
            this.#attemptTimer = null;
            void this.#enqueue(() => this.#attempt());
        }, Math.max(0, delayMs));
    }

    /** 跨过 UTC 零点时再看一次：一直开着的进程第二天照样发。 */
    #scheduleDayChange(now: number): void {
        if (this.#dayTimer !== null || this.#stopped) return;
        this.#dayTimer = this.#options.clock.schedule(() => {
            this.#dayTimer = null;
            void this.evaluate();
        }, DAY_MS - (now % DAY_MS));
    }

    async #attempt(): Promise<void> {
        const {state, clock} = this.#options;
        const read = await state.read();
        if (!read.ok) {
            this.#options.warn("telemetry.state-unreadable", "telemetry send state could not be read", {detail: read.detail});
            return;
        }
        const pending = read.value.pending;
        if (pending === null) return;
        const now = clock.now();
        if (now - pending.storedAt >= PENDING_MAX_AGE_MS || pending.attempts >= PENDING_MAX_ATTEMPTS) {
            await this.#dropPending(pending, "expired");
            return;
        }
        const gate = this.#options.gate();
        if (!gate.daily.anonymous.ok) {
            // 基础统计关了：丢弃（client.md 输出 8）。别的原因（清单停发）留着，等关卡再放行时由 `evaluate()` 排下一次。
            if (gate.daily.anonymous.reason === "basic-off") await this.#dropPending(pending, "anonymous-off");
            return;
        }
        const checked = checkPending(pending, this.#verdict(gate, read.value), this.#options.manifests);
        if (checked.kind === "discard") {
            await this.#dropPending(pending, checked.reason);
            return;
        }
        const attempts = pending.attempts + 1;
        // 先把这一次要发的原文与尝试次数写下再发：写不下就不发（client.md 输出 7），重启之后的计数也不会少算这一次。
        const before = await state.update((value) => (value.pending?.reportId === pending.reportId ? {...value, pending: {...value.pending, body: checked.body, usageDay: checked.usageDay, attempts}} : value));
        if (!before.ok) {
            const unsaved = this.#unsavedAttempts?.reportId === pending.reportId ? Math.max(this.#unsavedAttempts.attempts, pending.attempts) + 1 : attempts;
            this.#unsavedAttempts = {reportId: pending.reportId, attempts: unsaved};
            this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written; the attempt was not made", {step: "attempt", detail: before.detail});
            this.#scheduleAttempt(backoffMs(unsaved));
            return;
        }
        this.#unsavedAttempts = null;
        const outcome = await this.#options.post("daily", checked.body);
        await this.#settle(pending.reportId, checked.usageDay, attempts, outcome);
    }

    async #settle(reportId: string, usageDay: LocalDay | null, attempts: number, outcome: PostOutcome): Promise<void> {
        const {state, clock} = this.#options;
        switch (outcome.kind) {
            case "accepted": {
                const response = outcome.response;
                if (response === null) return;
                if (response.dropped.length > 0) this.#options.warn("telemetry.fields-dropped", "the ingest dropped fields of the daily report", {count: response.dropped.length});
                const now = clock.now();
                const updated = await state.update((value) => ({
                    ...value,
                    pending: value.pending?.reportId === reportId ? null : value.pending,
                    lastServerDay: response.serverDay,
                    lastSentUtcDay: utcDay(now),
                    lastReportedLocalDay: usageDay ?? value.lastReportedLocalDay,
                }));
                if (!updated.ok) {
                    // 写入口已经记下了，这里没记成：待发的一份还在，稍后用同一个编号重发，写入口按重发去重（协议输出 2）。
                    this.#options.warn("telemetry.state-unwritable", "the daily report was accepted but the send state could not be written", {step: "accepted", detail: updated.detail});
                    this.#scheduleAttempt(backoffMs(attempts));
                    return;
                }
                return;
            }
            case "discard":
                await this.#dropPending({reportId}, outcome.reason, outcome.status);
                return;
            case "retry": {
                this.#options.warn("telemetry.send-retry", "the daily report will be sent again later", {reason: outcome.reason, status: outcome.status, attempts, ...(outcome.detail === undefined ? {} : {detail: outcome.detail})});
                if (attempts >= PENDING_MAX_ATTEMPTS) {
                    await this.#dropPending({reportId}, "expired");
                    return;
                }
                const wait = outcome.waitMs ?? backoffMs(attempts);
                const notBefore = clock.now() + wait;
                const updated = await state.update((value) => (value.pending?.reportId === reportId ? {...value, pending: {...value.pending, notBefore}} : value));
                if (!updated.ok) this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "retry", detail: updated.detail});
                this.#scheduleAttempt(wait);
                return;
            }
            case "blocked":
                // 核对与发出之间关卡变了（例如刚关掉基础统计）：基础统计关了就丢弃，别的原因留着等关卡再放行。
                if (outcome.reason === "basic-off") await this.#dropPending({reportId}, "anonymous-off");
                return;
            case "aborted":
                // 停止时被中止：写入口收没收到不知道，待发的一份原样留着，下一次启动用同一个编号重发。
                return;
        }
    }

    async #dropPending(pending: Pick<PendingDaily, "reportId">, reason: string, status?: number | null): Promise<void> {
        const updated = await this.#options.state.update((value) => (value.pending?.reportId === pending.reportId ? {...value, pending: null} : value));
        if (!updated.ok) {
            this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "discard", detail: updated.detail});
            return;
        }
        this.#options.warn("telemetry.report-discarded", "the daily report was discarded", {reason, ...(status === undefined || status === null ? {} : {status})});
    }
}
