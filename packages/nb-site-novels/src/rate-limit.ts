/**
 * 双维限流（`site.novels` 输出 13、`site.novels-comments` 验收 5）：
 * - IP 维度复用 `@notnotype/nb-site-rate-limit`（规范 IPv4/IPv6 + `/64` + `/48` 窗口）；
 * - 账号维度独立按 `userId` 对齐固定窗口计数（同样吃 `clock.now()`）；
 * - 遵循“先双检再计费”，避免一侧超限白耗另一侧配额。
 */

import {createRateLimiter, RATE_LIMIT_MAX_SOURCES, RATE_LIMIT_WINDOW_MS, type RateLimitDecision, type RateLimiter} from "@notnotype/nb-site-rate-limit";

import {NovelsFailure} from "./errors";

interface UserBucket {
    windowStart: number;
    count: number;
}

class UserRateLimiter {
    private readonly buckets = new Map<number, UserBucket>();
    private readonly limit: number;
    private readonly windowMs: number;
    private readonly now: () => number;

    constructor(options: {readonly limit: number; readonly windowMs?: number; readonly now: () => number}) {
        this.limit = options.limit;
        this.windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
        this.now = options.now;
    }

    peek(userId: number): RateLimitDecision {
        const now = this.now();
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        const bucket = this.buckets.get(userId);
        if (bucket === undefined || bucket.windowStart !== windowStart) return {ok: true};
        if (bucket.count >= this.limit) {
            return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowStart + this.windowMs - now) / 1000))};
        }
        return {ok: true};
    }

    consume(userId: number): RateLimitDecision {
        const now = this.now();
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        const bucket = this.buckets.get(userId);
        if (bucket === undefined || bucket.windowStart !== windowStart) {
            if (this.buckets.size >= RATE_LIMIT_MAX_SOURCES) this.purge(now);
            if (this.buckets.size >= RATE_LIMIT_MAX_SOURCES) {
                const oldest = this.buckets.keys().next().value;
                if (oldest !== undefined) this.buckets.delete(oldest);
            }
            this.buckets.set(userId, {windowStart, count: 1});
            return {ok: true};
        }
        if (bucket.count >= this.limit) {
            return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowStart + this.windowMs - now) / 1000))};
        }
        bucket.count += 1;
        return {ok: true};
    }

    purge(now = this.now()): void {
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        for (const [key, bucket] of this.buckets) {
            if (bucket.windowStart !== windowStart) this.buckets.delete(key);
        }
    }
}

export interface DualRateLimiter {
    /** 仅校验 IP（用于匿名入口如 `/auth/login`）。 */
    checkIp(ip: string | null): void;
    /** 先检账号侧再检 IP 侧并统一计费；任一超限抛 429 `rate_limited`。 */
    checkBoth(ip: string | null, userId: number): void;
    purge(): void;
}

export function createDualRateLimiter(options: {
    readonly ipLimit: number;
    readonly userLimit: number;
    readonly windowMs?: number;
    readonly now: () => number;
}): DualRateLimiter {
    const ipLimiter: RateLimiter = createRateLimiter({limit: options.ipLimit, windowMs: options.windowMs, now: options.now});
    const userLimiter = new UserRateLimiter({limit: options.userLimit, windowMs: options.windowMs, now: options.now});

    const throwLimited = (retryAfterSeconds: number): never => {
        throw new NovelsFailure("rate_limited", "too many requests", {retryAfterSec: retryAfterSeconds});
    };

    return {
        checkIp(ip: string | null): void {
            if (ip === null) return;
            const d = ipLimiter.take(ip);
            if (!d.ok) throwLimited(d.retryAfterSeconds);
        },
        checkBoth(ip: string | null, userId: number): void {
            // 先双检（check）再统一计费（commit + consume），避免一侧超限白耗另一侧配额
            const peekUser = userLimiter.peek(userId);
            if (!peekUser.ok) return throwLimited(peekUser.retryAfterSeconds);
            const ipCheck = ip !== null ? ipLimiter.check(ip) : null;
            if (ipCheck !== null) {
                if (!ipCheck.ok) return throwLimited(ipCheck.retryAfterSeconds);
                ipCheck.commit();
            }
            const userDec = userLimiter.consume(userId);
            if (!userDec.ok) return throwLimited(userDec.retryAfterSeconds);
        },
        purge(): void {
            ipLimiter.sweep();
            userLimiter.purge();
        },
    };
}
