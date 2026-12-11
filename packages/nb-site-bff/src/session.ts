/**
 * 本站会话的解析与复核。Cookie 里是随机令牌，库里只存它按域取的哈希。
 */

import type {Database} from "bun:sqlite";
import {createHash} from "node:crypto";

import type {Context} from "hono";

import {introspectGrant} from "./backchannel";
import {clearHostCookie, parseCookieHeader} from "./cookies";
import type {AuthenticatedUser, BffFail, BffOptions, SessionMode} from "./types";

const ADMIN_FRESHNESS_MS = 2_000;

export function hashToken(domain: string, value: string): string {
    return createHash("sha256").update(domain, "utf8").update("\0", "utf8").update(value, "utf8").digest("base64url");
}

interface SessionRow {
    readonly session_hash: string;
    readonly user_id: number;
    readonly grant_id: string;
    readonly last_checked_at: number;
    readonly expires_at: number;
}

export async function resolveSession(options: BffOptions, c: Context, mode: SessionMode): Promise<AuthenticatedUser | null> {
    const {db, clock, projection, fail} = options;
    const rawToken = parseCookieHeader(c.req.header("Cookie")).get(options.cookieNames.session);
    if (rawToken === undefined || rawToken === "") return null;
    const sessionHash = hashToken(options.hashDomains.session, rawToken);
    const nowMs = clock.now();
    const row = db.query<SessionRow, [string]>(`SELECT session_hash, user_id, grant_id, last_checked_at, expires_at FROM bff_sessions WHERE session_hash = ?`).get(sessionHash);
    if (row === null) return null;
    const dropSession = (): void => {
        db.query(`DELETE FROM bff_sessions WHERE session_hash = ?`).run(sessionHash);
        c.header("Set-Cookie", clearHostCookie(options.cookieNames.session), {append: true});
    };
    if (row.expires_at <= nowMs) {
        dropSession();
        return null;
    }

    const profile = projection.read(row.user_id);
    const needsCheck = mode === "admin_realtime" || (mode === "checked" && (nowMs - row.last_checked_at >= options.config.recheckSeconds * 1000 || profile === null));
    if (!needsCheck) {
        if (profile === null) return null;
        return {sessionHash: row.session_hash, grantId: row.grant_id, userId: row.user_id, ...profile, checkedMonoMs: performance.now()};
    }

    const checked = await introspectGrant(options, row.grant_id);
    const checkedMonoMs = performance.now();
    if (!checked.active) {
        // 条款升级：会话留着，补交同意之后接着用。
        if (checked.reason === "consent_required") throw fail("consent_required", "site terms consent required");
        if (checked.reason === "banned") options.onAccountInactive(row.user_id, "banned");
        dropSession();
        if (checked.reason === "banned") throw fail("account_banned", "account has been banned");
        throw fail("unauthenticated", "session revoked or expired");
    }

    const latestNow = clock.now();
    db.query(`UPDATE bff_sessions SET last_checked_at = ? WHERE session_hash = ?`).run(latestNow, sessionHash);
    projection.write(checked.user, latestNow);

    if (mode === "admin_realtime" && checked.user.role !== "admin") throw fail("forbidden", "admin role required");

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

/**
 * 管理员写事务的门控：在已经取得写锁的事务里调用。复核过去超过 2 秒、或这个会话已经被删掉时抛 `unavailable`，事务回滚。
 */
export function assertAdminTxFresh(db: Database, admin: AuthenticatedUser, fail: BffFail): void {
    if (performance.now() - admin.checkedMonoMs > ADMIN_FRESHNESS_MS) throw fail("unavailable", "admin session verification window expired before write");
    const stillExists = db.query<{ok: number}, [string]>(`SELECT 1 AS ok FROM bff_sessions WHERE session_hash = ?`).get(admin.sessionHash);
    if (stillExists === null) throw fail("unavailable", "admin session ended before write");
}
