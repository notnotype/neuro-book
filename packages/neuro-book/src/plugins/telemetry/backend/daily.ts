/**
 * 每日上报的发送器（docs/specs/telemetry/client.md 输出 6 到 10、13、16、17 与“失败与恢复”）。
 *
 * 一份上报的一生：
 * 1. `evaluate()`：关卡放行、本机 UTC 日晚于上一次成功的服务端日又不是上一次成功时本机的 UTC 日（`#isNewServerDay`）、又没有待发的一份时，立刻组好并存下
 *    （编号随之定下）；存不下就不发。
 * 2. 在之后 1 到 10 分钟内随机的时刻第一次尝试；进程在那之前停止就算没发，下一次启动接着用存下的那一份（同一个编号）。
 * 3. 每次尝试之前先按此刻的设置与清单核对（`recheck`），连同“已尝试次数”写回，写不下就不发；再经出口发出。
 * 4. 写入口收下：在同一次写入里写“上一次成功的服务端日”“上一次成功时本机的 UTC 日”“上一次报过使用档的本机日”并删掉待发的一份。被拒（400、413、3xx 等）：
 *    丢弃。暂时不行（429、5xx、连不上）：按退避或 `Retry-After` 定下一次的时刻，写进待发的一份，重启后照样等到它。
 * 5. 存下超过 48 小时、或已尝试 16 次还没被确认的，丢弃。
 *
 * 第 3 到 5 步与立即事件共用（`pending.ts` 的 `PendingRunner`），这里给的是每日上报自己的那几处（`#slot`）。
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
import type {Post} from "./egress";
import {PendingRunner, realigned, reportIdFrom} from "./pending";
import type {PendingSlot, SendStateStore, Warn} from "./pending";
import type {PendingDaily, SendState} from "./records";

/** 第一次尝试落在存下之后（或本次启动之后）的 1 到 10 分钟之间（client.md 输出 6）。 */
export const FIRST_ATTEMPT_MIN_MS = 60_000;
export const FIRST_ATTEMPT_SPAN_MS = 9 * 60_000;

const DAY_MS = 86_400_000;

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
    readonly warn: Warn;
    /** 一份每日上报被写入口收下、成功日写进发送状态之后调（服务端推 `changed`）。 */
    readonly onAccepted?: () => void;
}

/** `preview()` 的结果：核对之后的原文，或没有原文时今天是否已经发过。 */
export type DailyPreview = {readonly kind: "pending"; readonly body: string} | {readonly kind: "none"; readonly sentToday: boolean};

export class DailySender {
    readonly #options: DailySenderOptions;
    readonly #runner: PendingRunner<PendingDaily>;
    #queue: Promise<void> = Promise.resolve();
    #stopped = false;
    #dayTimer: (() => void) | null = null;
    /**
     * 使用统计被关掉过几次（`usageChanged` 在设置的变化回调里同步记）与 `#trackUsageSince` 已经按其中几次重写过“打开的本机日”。两者不等
     * 说明在队列跑到这一步之前关过：关、开都落在队列被占住的期间时，跑到这里只看得到“开”，只比设置与记录会以为没变过（client.md 输出 9）。
     */
    #usageOffs = 0;
    #usageOffsTracked = 0;

    constructor(options: DailySenderOptions) {
        this.#options = options;
        this.#runner = new PendingRunner({
            clock: options.clock,
            state: options.state,
            gate: options.gate,
            post: options.post,
            warn: options.warn,
            slot: this.#slot(),
            enqueue: (task) => this.#enqueue(task),
            ...(options.onAccepted === undefined ? {} : {onAccepted: options.onAccepted}),
        });
    }

    /**
     * 每日上报在发送状态里的位置与规则：存在 `pending`；基础统计关了就丢弃（client.md 输出 8），别的原因（清单停发）留着，等关卡再放行时
     * 由 `evaluate()` 排下一次；内容按 `checkPending` 核对；收下时在同一次写入里记下成功的日子（输出 7）。
     */
    #slot(): PendingSlot<PendingDaily> {
        return {
            ingest: "daily",
            diagnostics: {discarded: "telemetry.report-discarded", retry: "telemetry.send-retry", dropped: "telemetry.fields-dropped", noun: "daily report"},
            find: (state, reportId) => (state.pending?.reportId === reportId ? state.pending : null),
            replace: (state, reportId, next) => (state.pending?.reportId === reportId ? {...state, pending: next} : state),
            gateItem: (gate) => gate.daily.anonymous,
            discardWhenClosed: (reason) => (reason === "basic-off" ? "anonymous-off" : null),
            check: (pending, state, gate) => {
                const checked = checkPending(pending, this.#verdict(gate, state), this.#options.manifests);
                return checked.kind === "discard" ? checked : {kind: "send", item: {...pending, body: checked.body, usageDay: checked.usageDay}};
            },
            accepted: (state, sent, response, now) => ({
                ...state,
                lastServerDay: response.serverDay,
                lastSentUtcDay: utcDay(now),
                lastReportedLocalDay: sent.usageDay ?? state.lastReportedLocalDay,
            }),
        };
    }

    /**
     * “使用统计”变了（在设置的变化回调里同步调，每次改动都到，`on` 是改动之后的值）。关掉的那一次记下来，队列里的下一次
     * `#trackUsageSince` 据此把“打开的本机日”重写成那时的今天或清掉。之后照常调 `evaluate()`。
     */
    usageChanged(on: boolean): void {
        if (!on) this.#usageOffs += 1;
    }

    /** 按此刻的设置、告知与日期决定要不要组一份、要不要排一次尝试。设置或告知变化、跨过 UTC 零点时都调它；重复调用无害。 */
    evaluate(): Promise<void> {
        return this.#enqueue(() => this.#evaluate());
    }

    /**
     * “查看将要发送的内容”（client.md 输出 13）：排在同一条队列上，不与在途的尝试交错读写 `pending`。先同 `evaluate` 跟上“使用统计打开
     * 的本机日”（设置刚变、`evaluate` 还没排到时，核对用的依据与下一次尝试的相同），再按 `PendingRunner.preview` 核对存下的一份。没有
     * 原文时交回今天是否已经发过（`#isNewServerDay` 的反面）。队列停了或这一步失败（已记诊断）时 reject。
     */
    preview(): Promise<DailyPreview> {
        let result: DailyPreview | null = null;
        return this.#enqueue(async () => {
            result = await this.#preview();
        }).then(() => {
            if (result === null) throw new Error("the telemetry preview did not run");
            return result;
        });
    }

    async #preview(): Promise<DailyPreview> {
        const {clock, state} = this.#options;
        const read = await state.read();
        if (!read.ok) {
            this.#options.warn("telemetry.state-unreadable", "telemetry send state could not be read", {detail: read.detail});
            return {kind: "none", sentToday: false};
        }
        const now = clock.now();
        const tracked = await this.#trackUsageSince(read.value, localDate(now));
        if (tracked.pending !== null) {
            const checked = await this.#runner.preview(tracked.pending.reportId);
            if (checked.kind === "send") return {kind: "pending", body: checked.item.body};
        }
        return {kind: "none", sentToday: !this.#isNewServerDay(tracked, now)};
    }

    /** 停止：不再排新的尝试，取消计时器，等队列里的步骤走完。在途的请求由出口的停止信号中止（调用方先中止它再调这里）。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#runner.stop();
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

    /**
     * 发出之前核对的依据。“打开的本机日”读自 `current`（这一步开头读的记录）；读完之后、核对之前关掉过使用统计（`#usageOffs` 比已经
     * 重写过的多）时按今天算：那次关掉还没写进记录，`current` 里的是关掉之前那一天，照它核对会带上重新打开之前的数（client.md 输出 9）。
     */
    #verdict(gate: GateDecision, current: SendState): RecheckVerdict {
        const {manifests} = this.#options;
        const turnedOff = this.#usageOffs !== this.#usageOffsTracked;
        return {
            anonymous: gate.daily.anonymous.ok,
            usage: gate.daily.usage.ok,
            usageEnabled: this.#options.usageSetting(),
            usageSince: turnedOff ? localDate(this.#options.clock.now()) : current.usageSince,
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
            await this.#runner.drop(current.pending.reportId, "anonymous-off");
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
     * “使用统计打开的本机日”（client.md 输出 9）：设置开着而记录为空时记今天（关到开，或启动时才发现已开），关着时清掉。设置变化与启动
     * 走的是同一条路：按此刻的设置比对记录；此外上一次跑到这里之后关掉过（`usageChanged`），开着时一律重写成今天，不留关掉之前的那天。
     */
    async #trackUsageSince(current: SendState, today: LocalDay): Promise<SendState> {
        const on = this.#options.usageSetting();
        const offs = this.#usageOffs;
        const turnedOff = offs !== this.#usageOffsTracked;
        if (!turnedOff && on === (current.usageSince !== null)) return current;
        const updated = await this.#options.state.update((value) => ({...value, usageSince: on ? (turnedOff ? today : (value.usageSince ?? today)) : null}));
        if (updated.ok) {
            // 只认下这一步看到的那几次：写入期间又关掉的，留给下一步。
            this.#usageOffsTracked = offs;
            return updated.value;
        }
        this.#options.warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "usage-since", detail: updated.detail});
        return current;
    }

    /**
     * 本机的 UTC 日晚于上一次成功的服务端日、也不是上一次成功时本机的那个 UTC 日。后一样只挡同一天：它晚于此刻的本机 UTC 日说明本机时钟
     * 在那之后往回拨过（快过一段又改回），这时不拿它挡，只按服务端日判，否则一次快拨会让之后每天都不发，直到真实日期追上那一天。
     */
    #isNewServerDay(current: SendState, now: number): boolean {
        const day = utcDay(now);
        if (current.lastSentUtcDay === day) return false;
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

    /**
     * 关卡放行时排这一份的尝试：已经排着尝试的不动；排着的是“到点看过期”（关卡关着时留下的）就换成尝试。`notBefore` 按 `realigned`
     * 读：本机时钟快过又改回时，存下的那个时刻可能在很久以后，照它排就要等到那时才再试。
     */
    #scheduleFirstAttempt(pending: PendingDaily, now: number): void {
        if (this.#runner.scheduledKind(pending.reportId) === "attempt" || this.#stopped) return;
        const first = now + FIRST_ATTEMPT_MIN_MS + Math.floor(this.#options.random() * FIRST_ATTEMPT_SPAN_MS);
        this.#runner.schedule(pending.reportId, Math.max(first, realigned(pending, now).notBefore ?? 0) - now);
    }

    /** 跨过 UTC 零点时再看一次：一直开着的进程第二天照样发。 */
    #scheduleDayChange(now: number): void {
        if (this.#dayTimer !== null || this.#stopped) return;
        this.#dayTimer = this.#options.clock.schedule(() => {
            this.#dayTimer = null;
            void this.evaluate();
        }, DAY_MS - (now % DAY_MS));
    }
}
