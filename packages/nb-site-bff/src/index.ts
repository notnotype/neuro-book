/**
 * 业务站点接账号站的共同部分。模块用 `createBff` 取得登录路由、会话解析与同源检查，失败由模块自己的类型表达。
 *
 * 模块要在自己的库里建两张表（列与类型照小说站的 `migrations/0001_init.sql`）：
 * - `bff_sessions(session_hash, user_id, grant_id, last_checked_at, created_at, expires_at)`；
 * - `oidc_states(state_hash, browser_bind_hash, nonce, code_verifier, next_path, created_at, expires_at)`。
 */

import type {Context, Hono, MiddlewareHandler} from "hono";

import {introspectGrant, lookupUserStatus, type UserStatus} from "./backchannel";
import {mountAuthRoutes} from "./oidc";
import {resolveSession} from "./session";
import type {AuthenticatedUser, BffOptions, SessionMode} from "./types";

export {readJsonBody, readLimitedBytes, readOptionalJsonBody} from "./body";
export {buildHostCookie, clearHostCookie, parseCookieHeader} from "./cookies";
export {parseInternalUrl, type InternalUrlResult} from "./internal-url";
export {BFF_SESSION_TTL_MS, OIDC_STATE_TTL_MS, sanitizeNextPath} from "./oidc";
export {assertAdminTxFresh} from "./session";
export {FIRST_PARTY_USER_STATUS_MAX as USER_STATUS_BATCH_MAX} from "@notnotype/nb-site-identity-contract";
export type {UserStatus} from "./backchannel";
export type {AuthenticatedUser, BffFail, BffFailureCode, BffOptions, BffUser, SessionMode} from "./types";

export interface Bff {
    /** 在本站的 `/auth` 子应用上挂 `/login`、`/callback`、`/logout`；同源检查与错误处理由调用方先挂好。 */
    mountAuthRoutes(app: Hono): void;
    /** 非 GET、HEAD、OPTIONS 的请求必须带与本站一致的 `Origin`，否则 `forbidden`。 */
    readonly requireOrigin: MiddlewareHandler;
    /** 没有会话回 null；复核发现会话不能用时抛模块的失败。 */
    resolveSession(c: Context, mode: SessionMode): Promise<AuthenticatedUser | null>;
    /** 没登录抛 `unauthenticated`。 */
    requireUser(c: Context): Promise<AuthenticatedUser>;
    /** 实时复核；不是管理员抛 `forbidden`。写操作另在事务里调 `assertAdminTxFresh`。 */
    requireAdmin(c: Context): Promise<AuthenticatedUser>;
    /**
     * 不经请求直接问账号站一批用户是否被封禁（定时复核用，`site.oauth-provider` 输出 19）：只能问本站登录过的用户；
     * 账号站不认得的 `known` 为 false。一次至多 100 个。账号站不可达或回答读不懂时抛 `unavailable`。
     */
    checkUsers(userIds: readonly number[]): Promise<ReadonlyMap<number, UserStatus>>;
}

export function createBff(options: BffOptions): Bff {
    const required = async (c: Context, mode: SessionMode): Promise<AuthenticatedUser> => {
        const user = await resolveSession(options, c, mode);
        if (user === null) throw options.fail("unauthenticated", "authentication required");
        return user;
    };
    return {
        mountAuthRoutes: (app) => mountAuthRoutes(app, options),
        requireOrigin: async (c, next) => {
            const method = c.req.method.toUpperCase();
            if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && c.req.header("Origin") !== options.origin) {
                throw options.fail("forbidden", "missing or mismatched Origin header");
            }
            await next();
        },
        resolveSession: (c, mode) => resolveSession(options, c, mode),
        checkUsers: (userIds) => lookupUserStatus(options, userIds),
        requireUser: (c) => required(c, "checked"),
        requireAdmin: async (c) => {
            const user = await required(c, "admin_realtime");
            if (user.role !== "admin") throw options.fail("forbidden", "admin role required");
            return user;
        },
    };
}
