/**
 * 公开目录的限流（`site.market` 输出 29）：每个来源地址每分钟 120 次，窗口按整分钟对齐。匿名只读，所以来源数记满时
 * 新来源放行、不计数（`whenFull: "pass"`），不像写接口那样拒绝。`windowMs` 必须显式传：限流器缺省的窗口是 10 分钟。
 */

import {createRateLimiter, type RateLimitDecision} from "@notnotype/nb-site-rate-limit";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

const WINDOW_MS = 60_000;

export interface CatalogLimiter {
    take(ip: string): RateLimitDecision;
    sweep(): void;
    /** 健康检查用：当前窗口里回了 `rate_limited` 的次数与记着的来源数，不带地址。 */
    health(): {readonly rejected: number; readonly sources: number};
}

export function createCatalogLimiter(now: () => number): CatalogLimiter {
    const limiter = createRateLimiter({limit: MARKET_LIMITS.catalogPerMinute, windowMs: WINDOW_MS, now, whenFull: "pass"});
    let window = Number.NaN;
    let rejected = 0;
    const roll = (): void => {
        const current = Math.floor(now() / WINDOW_MS);
        if (current === window) return;
        window = current;
        rejected = 0;
    };
    return {
        take(ip) {
            roll();
            const decision = limiter.take(ip);
            if (!decision.ok) rejected += 1;
            return decision;
        },
        sweep: () => limiter.sweep(),
        health() {
            // 先翻窗口再读：窗口过了还报上一分钟的数不对。
            limiter.sweep();
            roll();
            return {rejected, sources: limiter.sources()};
        },
    };
}
