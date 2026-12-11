import type {Database} from "bun:sqlite";
import type {Context} from "hono";

import type {Bff} from "@notnotype/nb-site-bff";
import type {DualRateLimiter} from "@notnotype/nb-site-rate-limit";

import type {Checker} from "../collect/checker";

export interface RouteContext {
    readonly db: Database;
    readonly clock: {now(): number};
    readonly bff: Bff;
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
    readonly checker: Checker;
    /** 改过会进索引的东西之后调用。 */
    readonly publish: () => void;
}
