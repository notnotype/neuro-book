/**
 * 同源 `Origin` 校验、一方派生会话检验（60 秒缓存 + 管理员无缓存实时复核 + 2 秒事务门控）与统一访问判定。
 * 严格吸收 t04 计划审查 B1、I2、I3、I4、I5。
 */

import type {Database} from "bun:sqlite";
import type {Context, MiddlewareHandler} from "hono";
import {Value} from "typebox/value";

import {
    FirstPartySessionCheckResponse,
    IDENTITY_API_PREFIX,
    IDENTITY_PATHS,
} from "@notnotype/nb-site-identity-contract";

import type {NovelsConfig} from "../config";
import {sha256Base64Url} from "../crypto";
import {NovelsFailure} from "../errors";
import type {NovelsLog} from "../log";
import {clearHostCookie, hasValidUnlistedTicket, parseCookieHeader, SESSION_COOKIE_NAME} from "./cookies";

const MAX_BACKCHANNEL_BYTES = 256 * 1024;
const BACKCHANNEL_TIMEOUT_MS = 3_000;
const ADMIN_FRESHNESS_MS = 2_000;

export interface AuthenticatedUser {
    readonly sessionHash: string;
    readonly grantId: string;
    readonly userId: number;
    readonly username: string;
    readonly displayName: string;
    readonly role: "user" | "admin";
    /** 管理员实时复核完成时的单调时钟时间戳（用于写事务内 2 秒门控）。 */
    readonly checkedMonoMs: number;
}

export interface FirstPartyAuthDeps {
    readonly db: Database;
    readonly config: NovelsConfig;
    readonly siteUrl: string;
    readonly novelsOrigin: string;
    readonly clock: {now(): number};
    readonly log: NovelsLog;
    readonly firstPartyIdentity: (request: Request) => Promise<Response>;
}

/** 统一同源 `Origin` 中间件（B1）：`/api/novels/v1` 与 `/auth` 上全部非 GET/HEAD 请求强制核对。 */
export function requireNovelsOrigin(novelsOrigin: string): MiddlewareHandler {
    return async (c, next) => {
        const method = c.req.method.toUpperCase();
        if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
            const origin = c.req.header("Origin");
            if (origin === undefined || origin !== novelsOrigin) {
                throw new NovelsFailure("forbidden", "missing or mismatched Origin header");
            }
        }
        await next();
    };
}

function encodeBasicAuth(clientId: string, clientSecret: string): string {
    const encoded = Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`, "utf8").toString("base64");
    return `Basic ${encoded}`;
}

export async function readResponseTextBounded(response: Response): Promise<string> {
    const reader = response.body?.getReader();
    if (reader === undefined) return "";
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if (value !== undefined) {
            total += value.byteLength;
            if (total > MAX_BACKCHANNEL_BYTES) {
                await reader.cancel().catch(() => {});
                throw new Error("backchannel response exceeds limit");
            }
            chunks.push(value);
        }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8").decode(merged);
}

/**
 * 调用账号侧一方端点（`session-check` 或 `session-revoke`）：
 * 路由二选一，不做隐式回退（I2）：
 * - 未配置 `NB_SITE_NOVELS_OIDC_INTERNAL_URL`：走同进程 `firstPartyIdentity` 函数桥；
 * - 配了 `NB_SITE_NOVELS_OIDC_INTERNAL_URL`：走固定路径 HTTP/HTTPS，禁重定向 + 3 秒超时。
 */
export async function callFirstPartyEndpoint(
    deps: FirstPartyAuthDeps,
    subPath: string,
    payload: Readonly<Record<string, unknown>>,
): Promise<Response> {
    const fullPath = `${IDENTITY_API_PREFIX}${subPath}`;
    const authHeader = encodeBasicAuth(deps.config.oidcClientId, deps.config.oidcClientSecret);
    const body = JSON.stringify(payload);
    if (deps.config.oidcInternalUrl === null) {
        const req = new Request(`${deps.siteUrl}${fullPath}`, {
            method: "POST",
            headers: {
                Authorization: authHeader,
                "Content-Type": "application/json",
            },
            body,
        });
        return deps.firstPartyIdentity(req);
    }
    const url = `${deps.config.oidcInternalUrl}${fullPath}`;
    return fetch(url, {
        method: "POST",
        headers: {
            Authorization: authHeader,
            "Content-Type": "application/json",
            Host: new URL(deps.siteUrl).host,
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(BACKCHANNEL_TIMEOUT_MS),
    });
}

export async function introspectGrant(
    deps: FirstPartyAuthDeps,
    grantId: string,
): Promise<FirstPartySessionCheckResponse> {
    let response: Response;
    try {
        response = await callFirstPartyEndpoint(deps, IDENTITY_PATHS.oauthFirstPartySessionCheck, {grantId});
    } catch (error) {
        deps.log.error("novels.identity_check_failed", "first-party session-check network error", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
        throw new NovelsFailure("unavailable", "identity service unavailable");
    }
    // 客户端认证/能力配置错（401/403）→ 记 error 并报 503，绝不误删用户会话（I3）
    if (response.status === 401 || response.status === 403) {
        deps.log.error("novels.identity_client_auth_failed", "first-party client credentials or capability rejected", {
            status: response.status,
        });
        throw new NovelsFailure("unavailable", "identity client configuration error");
    }
    if (response.status !== 200) {
        deps.log.warn("novels.identity_check_status", "unexpected status from first-party session-check", {
            status: response.status,
        });
        throw new NovelsFailure("unavailable", "identity service unavailable");
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readResponseTextBounded(response));
    } catch {
        throw new NovelsFailure("unavailable", "invalid response from identity service");
    }
    if (!Value.Check(FirstPartySessionCheckResponse, parsed)) {
        throw new NovelsFailure("unavailable", "unexpected schema from identity service");
    }
    return parsed;
}

export async function bestEffortRevokeGrant(deps: FirstPartyAuthDeps, grantId: string): Promise<void> {
    try {
        await callFirstPartyEndpoint(deps, IDENTITY_PATHS.oauthFirstPartySessionRevoke, {grantId});
    } catch (error) {
        deps.log.warn("novels.identity_revoke_failed", "best-effort grant revoke failed during logout", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
    }
}

interface SessionJoinRow {
    readonly session_hash: string;
    readonly user_id: number;
    readonly grant_id: string;
    readonly last_checked_at: number;
    readonly expires_at: number;
    readonly username: string | null;
    readonly display_name: string | null;
    readonly role: string | null;
}

function deleteLocalSession(db: Database, sessionHash: string, c: Context): void {
    db.query(`DELETE FROM bff_sessions WHERE session_hash = ?`).run(sessionHash);
    c.header("Set-Cookie", clearHostCookie(SESSION_COOKIE_NAME), {append: true});
}

/** 刷新账号投影。`pen_name` 与 `bio` 是作者在小说站自己设的，不来自账号，所以 INSERT 与 DO UPDATE 都不碰它们。 */
export function upsertAuthorProfile(
    db: Database,
    user: {readonly id: number; readonly username: string; readonly displayName: string; readonly role: "user" | "admin"},
    nowMs: number,
): void {
    db.query(
        `INSERT INTO author_profiles (user_id, username, display_name, role, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
            username = excluded.username,
            display_name = excluded.display_name,
            role = excluded.role,
            updated_at = excluded.updated_at`,
    ).run(user.id, user.username, user.displayName, user.role, nowMs);
}

/**
 * 解析当前请求的 BFF 会话：
 * - `mode: "public_read"`：只读本地未过期会话，不调用账号侧（供公开/可选登录读）；
 * - `mode: "checked"`：距离上次复核超过 `sessionCheckTtlSec` 时调用 `session-check` 复核（供作者读、`/me` 与普通写）；
 * - `mode: "admin_realtime"`：每次强制无缓存复核，且要求复核返回 `role === "admin"`（供管理员读/写）。
 */
export async function resolveSession(
    c: Context,
    deps: FirstPartyAuthDeps,
    mode: "public_read" | "checked" | "admin_realtime",
): Promise<AuthenticatedUser | null> {
    const rawToken = parseCookieHeader(c.req.header("Cookie")).get(SESSION_COOKIE_NAME);
    if (rawToken === undefined || rawToken === "") return null;
    const sessionHash = sha256Base64Url("nb-site-novels/session/v1", rawToken);
    const nowMs = deps.clock.now();
    const row = deps.db
        .query<SessionJoinRow, [string]>(
            `SELECT s.session_hash, s.user_id, s.grant_id, s.last_checked_at, s.expires_at,
                    p.username, p.display_name, p.role
               FROM bff_sessions s
               LEFT JOIN author_profiles p ON p.user_id = s.user_id
              WHERE s.session_hash = ?`,
        )
        .get(sessionHash);
    if (row === null) return null;
    if (row.expires_at <= nowMs) {
        deleteLocalSession(deps.db, sessionHash, c);
        return null;
    }

    const ttlMs = deps.config.sessionCheckTtlSec * 1000;
    const needsCheck =
        mode === "admin_realtime" ||
        (mode === "checked" && (nowMs - row.last_checked_at >= ttlMs || row.username === null));

    if (!needsCheck) {
        if (row.username === null || row.display_name === null) return null;
        return {
            sessionHash: row.session_hash,
            grantId: row.grant_id,
            userId: row.user_id,
            username: row.username,
            displayName: row.display_name,
            role: row.role === "admin" ? "admin" : "user",
            checkedMonoMs: performance.now(),
        };
    }

    const checked = await introspectGrant(deps, row.grant_id);
    const checkedMonoMs = performance.now();
    if (!checked.active) {
        if (checked.reason === "consent_required") {
            // 保留会话，拒作者读与写，引导补签条款
            throw new NovelsFailure("consent_required", "site terms consent required");
        }
        deleteLocalSession(deps.db, sessionHash, c);
        if (checked.reason === "banned") {
            throw new NovelsFailure("account_banned", "account has been banned");
        }
        throw new NovelsFailure("unauthenticated", "session revoked or expired");
    }

    const latestNow = deps.clock.now();
    deps.db.query(`UPDATE bff_sessions SET last_checked_at = ? WHERE session_hash = ?`).run(latestNow, sessionHash);
    upsertAuthorProfile(deps.db, checked.user, latestNow);

    if (mode === "admin_realtime" && checked.user.role !== "admin") {
        throw new NovelsFailure("forbidden", "admin role required");
    }

    return {
        sessionHash: row.session_hash,
        grantId: row.grant_id,
        userId: checked.user.id,
        username: checked.user.username,
        displayName: checked.user.displayName,
        role: checked.user.role,
        checkedMonoMs,
    };
}

export async function requireUser(c: Context, deps: FirstPartyAuthDeps): Promise<AuthenticatedUser> {
    const user = await resolveSession(c, deps, "checked");
    if (user === null) throw new NovelsFailure("unauthenticated", "authentication required");
    return user;
}

export async function requireAdmin(c: Context, deps: FirstPartyAuthDeps): Promise<AuthenticatedUser> {
    const user = await resolveSession(c, deps, "admin_realtime");
    if (user === null) throw new NovelsFailure("unauthenticated", "authentication required");
    if (user.role !== "admin") throw new NovelsFailure("forbidden", "admin role required");
    return user;
}

/** 管理员写事务门控（I3）：必须在已取得写锁的事务内调用，超 2 秒或本地会话已被删除时中止并回 503。 */
export function assertAdminTxFresh(db: Database, admin: AuthenticatedUser): void {
    if (performance.now() - admin.checkedMonoMs > ADMIN_FRESHNESS_MS) {
        throw new NovelsFailure("unavailable", "admin session verification window expired before write");
    }
    const stillExists = db.query<{ok: number}, [string]>(`SELECT 1 AS ok FROM bff_sessions WHERE session_hash = ?`).get(admin.sessionHash);
    if (stillExists === null) {
        throw new NovelsFailure("unavailable", "admin session ended before write");
    }
}

export interface WorkAccessRow {
    readonly id: string;
    readonly author_id: number;
    readonly visibility: string;
    readonly unlisted_token_version: number;
    readonly deleted_at: number | null;
}

export type WorkAccessRole = "public" | "ticket" | "author" | "admin";

/**
 * 统一作品访问判定（`site.novels` 输出 3、I3/I4/I5）：
 * - 对非 `public` 资源统一追加 `Cache-Control: private, no-store`；
 * - 若访问依赖作者或管理员身份（非 `public` 且无有效票据），必须执行复核（防封禁/撤权作者继续看草稿或下架作品）。
 */
export async function evaluateWorkAccess(
    c: Context,
    deps: FirstPartyAuthDeps,
    work: WorkAccessRow | null,
    options?: {readonly allowAdminRemoved?: boolean},
): Promise<{readonly viewer: AuthenticatedUser | null; readonly via: WorkAccessRole}> {
    if (work === null || work.deleted_at !== null) {
        throw new NovelsFailure("not_found", "work not found");
    }

    if (work.visibility === "public") {
        // 公开读不打账号侧
        const viewer = await resolveSession(c, deps, "public_read");
        return {viewer, via: viewer !== null && viewer.userId === work.author_id ? "author" : "public"};
    }

    // 非 public 资源强制 private, no-store（I5）
    c.header("Cache-Control", "private, no-store");

    if (work.visibility === "unlisted") {
        const hasTicket = hasValidUnlistedTicket(
            c.req.header("Cookie"),
            deps.config.sessionSecret,
            work.id,
            work.unlisted_token_version,
            deps.clock.now(),
        );
        if (hasTicket) {
            // 持票据访问：默认不打账号侧直接以 ticket 身份放行；仅当本地会话命中作者本人时再走 checked 复核决定是否授予 author 字段（t04 审查 M1）
            const viewer = await resolveSession(c, deps, "public_read");
            if (viewer !== null && viewer.userId === work.author_id) {
                try {
                    const checked = await resolveSession(c, deps, "checked");
                    if (checked !== null && checked.userId === work.author_id) {
                        return {viewer: checked, via: "author"};
                    }
                } catch {
                    // 复核失败仍按持票据读者放行，绝不暴露作者专属字段（如 unlistedSharePath）
                }
            }
            return {viewer, via: "ticket"};
        }
        // 无票据时先用本地会话判断是否疑似作者，非作者直接 404 防探测存在性（t04 审查 M2）
        const probe = await resolveSession(c, deps, "public_read");
        if (probe === null || probe.userId !== work.author_id) {
            throw new NovelsFailure("not_found", "work not found");
        }
        try {
            const checked = await resolveSession(c, deps, "checked");
            if (checked !== null && checked.userId === work.author_id) {
                return {viewer: checked, via: "author"};
            }
        } catch (error) {
            if (error instanceof NovelsFailure && (error.code === "consent_required" || error.code === "account_banned" || error.code === "unavailable")) {
                throw error;
            }
            throw new NovelsFailure("not_found", "work not found");
        }
        throw new NovelsFailure("not_found", "work not found");
    }

    if (work.visibility === "draft") {
        const probe = await resolveSession(c, deps, "public_read");
        if (probe === null || probe.userId !== work.author_id) {
            throw new NovelsFailure("not_found", "work not found");
        }
        try {
            const checked = await resolveSession(c, deps, "checked");
            if (checked !== null && checked.userId === work.author_id) {
                return {viewer: checked, via: "author"};
            }
        } catch (error) {
            if (error instanceof NovelsFailure && (error.code === "consent_required" || error.code === "account_banned" || error.code === "unavailable")) {
                throw error;
            }
            throw new NovelsFailure("not_found", "work not found");
        }
        throw new NovelsFailure("not_found", "work not found");
    }

    if (work.visibility === "removed") {
        const probe = await resolveSession(c, deps, "public_read");
        if (probe === null) {
            throw new NovelsFailure("not_found", "work not found");
        }
        if (probe.userId === work.author_id) {
            try {
                const checked = await resolveSession(c, deps, "checked");
                if (checked !== null && checked.userId === work.author_id) {
                    return {viewer: checked, via: "author"};
                }
            } catch (error) {
                if (error instanceof NovelsFailure && (error.code === "consent_required" || error.code === "account_banned" || error.code === "unavailable")) {
                    throw error;
                }
                throw new NovelsFailure("not_found", "work not found");
            }
        }
        if (options?.allowAdminRemoved === true && probe.role === "admin") {
            try {
                const admin = await requireAdmin(c, deps);
                return {viewer: admin, via: "admin"};
            } catch (error) {
                if (error instanceof NovelsFailure && (error.code === "consent_required" || error.code === "account_banned" || error.code === "unavailable")) {
                    throw error;
                }
                throw new NovelsFailure("not_found", "work not found");
            }
        }
        throw new NovelsFailure("not_found", "work not found");
    }
    throw new NovelsFailure("not_found", "work not found");
}
