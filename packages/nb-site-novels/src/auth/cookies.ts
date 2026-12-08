/**
 * Cookie 读写与 `unlisted` 短期签名票据（`site.novels` 输出 1、输出 3；t04 计划审查 B3/I4/I5）：
 *
 * - 所有 `__Host-*` Cookie 严格带 `HttpOnly; Secure; SameSite=Lax; Path=/`（不含 `Domain`），满足浏览器 `__Host-` 规范；
 * - `unlisted` 令牌由 `sessionSecret + workId + unlistedTokenVersion` 经 HMAC-SHA256 确定性派生，不存密文也不写明文；
 * - 分享票据集合存放在单一签名 Cookie `__Host-nbnovels.unlisted`（最多 16 部作品 LRU，防止挤爆浏览器 Cookie 数量上限）。
 */

import {hmacBase64Url, safeStringEqual} from "../crypto";

export const SESSION_COOKIE_NAME = "__Host-nbnovels.session_token";
export const OIDC_BIND_COOKIE_NAME = "__Host-nbnovels.oidc_bind";
export const UNLISTED_COOKIE_NAME = "__Host-nbnovels.unlisted";

export function buildOidcFlowCookieName(state: string): string | null {
    if (state.length < 12) return null;
    const prefix = state.slice(0, 12);
    if (!/^[A-Za-z0-9_-]{12}$/u.test(prefix)) return null;
    return `${OIDC_BIND_COOKIE_NAME}.${prefix}`;
}

export const BFF_SESSION_TTL_MS = 14 * 86_400_000;
export const OIDC_STATE_TTL_MS = 30 * 60_000;
export const UNLISTED_TICKET_TTL_MS = 24 * 3_600_000;
const MAX_UNLISTED_TICKETS = 16;

export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
    const map = new Map<string, string>();
    if (header === null || header === undefined || header === "") return map;
    for (const part of header.split(";")) {
        const eq = part.indexOf("=");
        if (eq <= 0) continue;
        const name = part.slice(0, eq).trim();
        const value = part.slice(eq + 1).trim();
        if (name !== "" && !map.has(name)) map.set(name, value);
    }
    return map;
}

export function buildHostCookie(name: string, value: string, maxAgeSec: number): string {
    return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${String(Math.max(0, Math.floor(maxAgeSec)))}`;
}

export function clearHostCookie(name: string): string {
    return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/** 确定性派生某作品当前版本的 `unlisted` 分享令牌。 */
export function deriveUnlistedToken(sessionSecret: string, workId: string, tokenVersion: number): string {
    return hmacBase64Url(sessionSecret, "nb-site-novels/unlisted-token/v1", `${workId}:${String(tokenVersion)}`);
}

export function verifyUnlistedToken(sessionSecret: string, workId: string, tokenVersion: number, candidate: string): boolean {
    if (candidate === "") return false;
    const expected = deriveUnlistedToken(sessionSecret, workId, tokenVersion);
    return safeStringEqual(expected, candidate);
}

interface UnlistedEntry {
    readonly w: string;
    readonly v: number;
    readonly exp: number;
}

/** 解码并验证签名后的 `unlisted` 票据集合 Cookie，返回未过期条目列表。 */
export function readUnlistedTickets(cookieHeader: string | null | undefined, sessionSecret: string, nowMs: number): UnlistedEntry[] {
    const raw = parseCookieHeader(cookieHeader).get(UNLISTED_COOKIE_NAME);
    if (raw === undefined || raw === "") return [];
    const dot = raw.indexOf(".");
    if (dot <= 0 || dot === raw.length - 1) return [];
    const payloadB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expectedSig = hmacBase64Url(sessionSecret, "nb-site-novels/unlisted-cookie/v1", payloadB64);
    if (!safeStringEqual(expectedSig, sig)) return [];
    try {
        const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as unknown;
        if (!Array.isArray(parsed)) return [];
        const entries: UnlistedEntry[] = [];
        for (const item of parsed) {
            if (
                typeof item === "object" &&
                item !== null &&
                typeof (item as {w?: unknown}).w === "string" &&
                typeof (item as {v?: unknown}).v === "number" &&
                typeof (item as {exp?: unknown}).exp === "number" &&
                (item as {exp: number}).exp > nowMs
            ) {
                entries.push({w: (item as {w: string}).w, v: (item as {v: number}).v, exp: (item as {exp: number}).exp});
            }
        }
        return entries;
    } catch {
        return [];
    }
}

export function hasValidUnlistedTicket(
    cookieHeader: string | null | undefined,
    sessionSecret: string,
    workId: string,
    expectedTokenVersion: number,
    nowMs: number,
): boolean {
    const entries = readUnlistedTickets(cookieHeader, sessionSecret, nowMs);
    return entries.some((entry) => entry.w === workId && entry.v === expectedTokenVersion && entry.exp > nowMs);
}

/** 签发或刷新某部 `unlisted` 作品的票据（追加到最多 16 条的 LRU 集合中）并返回完整 `Set-Cookie` 头。 */
export function buildUnlistedTicketCookie(
    existingCookieHeader: string | null | undefined,
    sessionSecret: string,
    workId: string,
    tokenVersion: number,
    nowMs: number,
): string {
    const current = readUnlistedTickets(existingCookieHeader, sessionSecret, nowMs).filter((e) => e.w !== workId);
    current.push({w: workId, v: tokenVersion, exp: nowMs + UNLISTED_TICKET_TTL_MS});
    const trimmed = current.slice(-MAX_UNLISTED_TICKETS);
    const payloadB64 = Buffer.from(JSON.stringify(trimmed), "utf8").toString("base64url");
    const sig = hmacBase64Url(sessionSecret, "nb-site-novels/unlisted-cookie/v1", payloadB64);
    return buildHostCookie(UNLISTED_COOKIE_NAME, `${payloadB64}.${sig}`, UNLISTED_TICKET_TTL_MS / 1000);
}
