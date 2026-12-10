/**
 * 反馈插件里几种发送（答卷、反馈、Agent 报告）共用的重试辅助：退避的计算、`Retry-After` 的夹紧范围、到点醒来的定时器。
 *
 * 只抽这三样纯辅助，不抽“发送队列”：三种发送的结算与过期不同（答卷满 7 天记“没能确认”、报告满 7 天丢弃、反馈不过期），
 * 并且都靠 `store.update` 的条件写保证“取消与发送谁先写下谁赢”，一个带 `load/save` 的通用队列装不下这些差别。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {RetryAfterRange} from "nbook/backend/egress";

import {DAY_MS} from "./state";

/**
 * 本次运行里的退避：从 1 分钟起逐次加倍，至多 1 小时。用户在入口里看着“待发送”，所以上限比遥测的 6 小时短；
 * 重启后从头算（surveys.md 输出 11“每次启动后再试”）。
 */
export const RETRY_BASE_MS = 60_000;
export const RETRY_MAX_MS = 60 * 60_000;

/**
 * `Retry-After` 的夹紧范围：下限 30 秒（`0` 或已经过去的日期不让发送器连着重发），上限 1 天（再长就由各自的过期规则收口，没有理由
 * 让一个错写的头把待发的东西压上几周）。服务端按整数秒给（protocol 输出 9）；回应体里的 `retryAfter` 也按它夹紧。
 */
export const RETRY_AFTER_RANGE: RetryAfterRange = {minMs: 30_000, maxMs: DAY_MS};

/** 把毫秒数夹进 `RETRY_AFTER_RANGE`（回应体里的 `retryAfter` 秒数换成毫秒之后用）。 */
export function clampRetryAfterMs(ms: number): number {
    return Math.min(Math.max(RETRY_AFTER_RANGE.minMs, ms), RETRY_AFTER_RANGE.maxMs);
}

/** 第 `failures` 次失败（从 1 起）之后要等多久。 */
export function backoffDelay(failures: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS);
}

/** 一个键的退避状态：连续失败的次数与不早于的时刻。 */
export interface BackoffEntry {
    readonly failures: number;
    readonly notBefore: number;
}

/** 按键记下本次运行里的退避。不存进记录：重启后从头试。 */
export class BackoffTable {
    readonly #entries = new Map<string, BackoffEntry>();
    readonly #clock: RuntimeClock;

    constructor(clock: RuntimeClock) {
        this.#clock = clock;
    }

    /** 记一次失败，返回新的状态。 */
    note(key: string): BackoffEntry {
        const failures = (this.#entries.get(key)?.failures ?? 0) + 1;
        const entry = {failures, notBefore: this.#clock.now() + backoffDelay(failures)};
        this.#entries.set(key, entry);
        return entry;
    }

    /** 不早于的时刻；没有失败记录时为 undefined。 */
    notBefore(key: string): number | undefined {
        return this.#entries.get(key)?.notBefore;
    }

    clear(key: string): void {
        this.#entries.delete(key);
    }
}

/**
 * 一个可重新设定的到点醒来：同一时刻至多一个定时。`set` 先取消旧的；到点时先清掉自己再调 `wake`，所以 `wake` 里可以马上再 `set`。
 * `wake` 不应 reject：到点醒来不等结果（`void`），reject 会成为未处理的拒绝，宿主把它当致命错误。
 */
export class WakeTimer {
    #cancel: (() => void) | null = null;
    readonly #clock: RuntimeClock;

    constructor(clock: RuntimeClock) {
        this.#clock = clock;
    }

    set(at: number, wake: () => void): void {
        this.cancel();
        this.#cancel = this.#clock.schedule(() => {
            this.#cancel = null;
            wake();
        }, Math.max(0, at - this.#clock.now()));
    }

    cancel(): void {
        this.#cancel?.();
        this.#cancel = null;
    }
}
