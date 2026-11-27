/**
 * 送数端的一个调用方（docs/specs/stats/local.md 输入的“记数服务”、输出 3、12）：项目子进程与窗口里，每个依赖 `statsKey` 的插件
 * 一个。记数只进本地的一批；由计时器把这一批经 `nbook.stats/record` 送给服务端，收口时送出最后一批。
 *
 * - 何时送：这一批第一笔进来后 5 秒，或攒满 200 条时（下一个计时器回调里送）。都由计时器触发，不在记数调用的栈里同步发起远程
 *   请求：记数可能发生在诊断观察者这类同步回调里（t06 计划 3.1、设计审查第 8 条）。
 * - 送失败（任何失败码，含结果不明的 `unknown-outcome`）丢掉这一批、计入本地少计并记一条诊断，不重试：写请求结果不明时服务端
 *   可能已经收下，重发会重复计数（输出 12）。
 * - 同一时刻可以有几批在路上；它们经同一条链路按先后到达，服务端按到达的先后收，所以“每日数值留最后一次”不会被打乱。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteFailure} from "@notnotype/nb-runtime/remote";

import {localDate} from "nbook/shared/local-date";

import {isDailyDay, isDailyValue, isIncrement, isLabel, MAX_METRIC_ID_LENGTH} from "../shared/contracts";
import type {StatsBatch, StatsItem, StatsService} from "../shared/contracts";

/** 一批最多攒多久（stats/local.md“状态与转换”：异常退出时至多丢 5 秒内的）。 */
export const SEND_DELAY_MS = 5000;
/** 攒到这么多条就送，不等 5 秒。 */
export const SEND_AT_ITEMS = 200;
/**
 * 一次送数最多等多久：收口时要等最后一批结算，服务端不回应时不能把项目子进程或窗口的停止拖到截止。超时的写请求结算为
 * `unknown-outcome`，按少计处理。
 */
export const PUSH_TIMEOUT_MS = 10_000;

export interface StatsSenderOptions {
    readonly clock: RuntimeClock;
    /** 以这个调用方的身份把一批交给服务端；每次调用都现取经代理的访问（门面释放期间仍可用）。 */
    readonly push: (batch: StatsBatch, options: {readonly timeout: number}) => Promise<{readonly ok: true} | RemoteFailure<string>>;
    /** 一批没送到：`calls` 是这一批里的记数调用数；`failure` 是远程调用的失败（调用抛错时码为 `threw`，`detail` 是错误）。 */
    readonly lost: (calls: number, failure: Pick<RemoteFailure<string>, "code" | "cause" | "detail">) => void;
}

export class StatsSender {
    readonly #clock: RuntimeClock;
    readonly #push: StatsSenderOptions["push"];
    readonly #lost: StatsSenderOptions["lost"];
    #items: StatsItem[] = [];
    #startedAt = 0;
    #cancelSend: (() => void) | null = null;
    /** 在路上的送数；收口时等它们都结算。 */
    readonly #sending = new Set<Promise<void>>();
    #closed = false;
    /** 本地丢弃的记数调用（取值不合格、收口之后才来的）；服务端看不到它们。 */
    dropped = 0;
    /** 送失败时随那一批丢掉的记数调用。 */
    undercounted = 0;

    constructor(options: StatsSenderOptions) {
        this.#clock = options.clock;
        this.#push = options.push;
        this.#lost = options.lost;
    }

    /**
     * 交给调用方的门面：同步返回、从不抛错。本地只核对取值（与服务端同一份规则）；指标有没有声明、是不是调用方声明的由服务端判，
     * 不合的在那里丢弃。计数带上此刻的本机日，服务端按它归日。
     */
    readonly service: StatsService = {
        count: (metric, by = 1) => {
            if (isMetric(metric) && isIncrement(by)) this.#add({kind: "counter", metric, day: this.#today(), value: by});
            else this.dropped += 1;
        },
        countLabeled: (metric, label, by = 1) => {
            if (isMetric(metric) && isLabel(label) && isIncrement(by)) this.#add({kind: "labeled", metric, day: this.#today(), label, value: by});
            else this.dropped += 1;
        },
        daily: (metric, day, value, label) => {
            const labelOk = label === undefined || isLabel(label);
            if (isMetric(metric) && isDailyDay(day, this.#today()) && isDailyValue(value) && labelOk) {
                this.#add({kind: "daily", metric, day, value, ...(label === undefined ? {} : {label})});
            } else {
                this.dropped += 1;
            }
        },
    };

    /** 调用方的门面释放：之后的记数丢弃；送出攒着的最后一批，等在路上的都结算。 */
    async close(): Promise<void> {
        this.#closed = true;
        this.#send();
        await Promise.all([...this.#sending]);
    }

    #today(): string {
        return localDate(this.#clock.now());
    }

    #add(item: StatsItem): void {
        if (this.#closed) {
            this.dropped += 1;
            return;
        }
        if (this.#items.length === 0) this.#startedAt = this.#clock.now();
        this.#items.push(item);
        if (this.#items.length >= SEND_AT_ITEMS) {
            this.#cancelSend?.();
            this.#cancelSend = this.#clock.schedule(() => this.#send(), 0);
        } else {
            this.#cancelSend ??= this.#clock.schedule(() => this.#send(), SEND_DELAY_MS);
        }
    }

    #send(): void {
        this.#cancelSend?.();
        this.#cancelSend = null;
        const items = this.#items;
        if (items.length === 0) return;
        this.#items = [];
        const batch: StatsBatch = {startedAt: this.#startedAt, items};
        const settled = this.#push(batch, {timeout: PUSH_TIMEOUT_MS}).then(
            (result) => {
                if (!result.ok) this.#fail(items.length, result);
            },
            // 远程客户端按合同不抛错，抛了是代码错误（例如帧编不出来）：同样按少计处理并留下诊断，不让 rejection 逃出计时器回调。
            (error: unknown) => this.#fail(items.length, {code: "threw", detail: String(error)}),
        );
        this.#sending.add(settled);
        void settled.then(() => this.#sending.delete(settled));
    }

    #fail(calls: number, failure: Pick<RemoteFailure<string>, "code" | "cause" | "detail">): void {
        this.undercounted += calls;
        this.#lost(calls, failure);
    }
}

function isMetric(metric: unknown): metric is string {
    return typeof metric === "string" && metric.length >= 1 && metric.length <= MAX_METRIC_ID_LENGTH;
}
