import type {Database} from "bun:sqlite";
import type {Context} from "hono";

import type {Bff} from "@notnotype/nb-site-bff";
import type {DualRateLimiter} from "@notnotype/nb-site-rate-limit";

export interface RouteContext {
    readonly db: Database;
    readonly clock: {now(): number};
    readonly bff: Bff;
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
    /** 这个插件有没有检查正在进行或排队。 */
    readonly isChecking: (pluginId: string) => boolean;
    /** 改过会进索引的东西之后调用。 */
    readonly publish: () => void;
}
