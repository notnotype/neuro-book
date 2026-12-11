/**
 * 小说站的双维限流（`site.novels` 输出 13、`site.novels-comments` 验收 5）：超限回小说站的 429 `rate_limited`。
 */

import {createDualRateLimiter as createShared, type DualRateLimiter} from "@notnotype/nb-site-rate-limit";

import {NovelsFailure} from "./errors";

export type {DualRateLimiter} from "@notnotype/nb-site-rate-limit";

export function createDualRateLimiter(options: Omit<Parameters<typeof createShared>[0], "limited">): DualRateLimiter {
    return createShared({...options, limited: (retryAfterSec) => new NovelsFailure("rate_limited", "too many requests", {retryAfterSec})});
}
