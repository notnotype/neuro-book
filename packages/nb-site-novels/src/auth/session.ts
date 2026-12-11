/**
 * 小说站接账号站：把 `nb-site-bff` 配成小说站的取值，再加上小说站自己的账号投影与作品访问判定。
 */

import type {Database} from "bun:sqlite";
import type {Context} from "hono";

import {assertAdminTxFresh as assertFresh, createBff, type AuthenticatedUser, type Bff, type BffOptions, type SessionMode} from "@notnotype/nb-site-bff";

import type {NovelsConfig} from "../config";
import {NovelsFailure} from "../errors";
import type {NovelsLog} from "../log";
import {hasValidUnlistedTicket, OIDC_BIND_COOKIE_NAME, SESSION_COOKIE_NAME} from "./cookies";

export type {AuthenticatedUser} from "@notnotype/nb-site-bff";

export interface FirstPartyAuthDeps {
    readonly db: Database;
    readonly config: NovelsConfig;
    readonly siteUrl: string;
    readonly novelsOrigin: string;
    readonly clock: {now(): number};
    readonly log: NovelsLog;
    readonly bff: Bff;
}

export interface NovelsBffInit extends Omit<FirstPartyAuthDeps, "bff"> {
    readonly loginLimiter: BffOptions["loginLimiter"];
    readonly clientIp: BffOptions["clientIp"];
    readonly oauthBackchannel: BffOptions["oauthBackchannel"];
    readonly firstPartyIdentity: BffOptions["firstPartyIdentity"];
}

const failBff = (code: ConstructorParameters<typeof NovelsFailure>[0], message: string): NovelsFailure => new NovelsFailure(code, message);

/** Cookie 名与哈希域是线上已登录会话的格式，改任一项会让它们全部失效。 */
export function createNovelsBff(init: NovelsBffInit): Bff {
    return createBff({
        db: init.db,
        clock: init.clock,
        log: init.log,
        logEventPrefix: "novels",
        siteUrl: init.siteUrl,
        origin: init.novelsOrigin,
        config: {
            clientId: init.config.oidcClientId,
            clientSecret: init.config.oidcClientSecret,
            internalUrl: init.config.oidcInternalUrl,
            recheckSeconds: init.config.sessionCheckTtlSec,
        },
        cookieNames: {session: SESSION_COOKIE_NAME, oidcBind: OIDC_BIND_COOKIE_NAME},
        hashDomains: {session: "nb-site-novels/session/v1", oidcState: "nb-site-novels/oidc-state/v1", oidcBind: "nb-site-novels/oidc-bind/v1"},
        errorPageTitle: "登录失败 · NeuroBook Novels",
        loginLimiter: init.loginLimiter,
        clientIp: init.clientIp,
        oauthBackchannel: init.oauthBackchannel,
        firstPartyIdentity: init.firstPartyIdentity,
        projection: {
            read: (userId) => {
                const row = init.db
                    .query<{username: string; display_name: string; role: string}, [number]>(`SELECT username, display_name, role FROM author_profiles WHERE user_id = ?`)
                    .get(userId);
                return row === null ? null : {username: row.username, displayName: row.display_name, role: row.role === "admin" ? "admin" : "user"};
            },
            write: (user, nowMs) => upsertAuthorProfile(init.db, user, nowMs),
        },
        fail: failBff,
        failureStatus: (error) => (error instanceof NovelsFailure ? error.status : undefined),
        // 小说站不留登录凭证、账号被封时除了会话没有别的要处理。
        onLogin: () => {},
        onAccountInactive: () => {},
    });
}

export function resolveSession(c: Context, deps: FirstPartyAuthDeps, mode: SessionMode): Promise<AuthenticatedUser | null> {
    return deps.bff.resolveSession(c, mode);
}

export function requireUser(c: Context, deps: FirstPartyAuthDeps): Promise<AuthenticatedUser> {
    return deps.bff.requireUser(c);
}

export function requireAdmin(c: Context, deps: FirstPartyAuthDeps): Promise<AuthenticatedUser> {
    return deps.bff.requireAdmin(c);
}

export function assertAdminTxFresh(db: Database, admin: AuthenticatedUser): void {
    assertFresh(db, admin, failBff);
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
