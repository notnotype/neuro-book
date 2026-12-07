/**
 * 小说站 OIDC BFF 路由（`/auth/login`、`/auth/callback`、`/auth/logout`）：
 * 严格遵循 `site.novels` 输出 1 与 t04 计划审查 B1、B3、I1、I2：
 * - 多标签安全：浏览器绑定 Cookie `__Host-nbnovels.oidc_bind`（`Path=/`）跨标签复用，单浏览器最多保留 5 条活跃 `oidc_states`；
 * - 标准 OIDC Authorization Code + PKCE S256，使用 `jose` 校验 `id_token` 的 RS256 签名、`iss`、`aud`、`nonce`、`exp`、`sub`；
 * - 强制要求 `grant_id` 为非空字符串，绝不降级发会话；
 * - JWKS 按 `kid` 与 5 分钟缓存拉取，未知 `kid` 受 10 秒冷却节流单次刷新；
 * - `next` 参数严格限定为站内单斜杠相对路径（拒 `//`、`/\`、控制字符、外部 scheme）。
 */

import {createHash, randomBytes} from "node:crypto";

import type {Context, Hono} from "hono";
import {createLocalJWKSet, jwtVerify, type JSONWebKeySet} from "jose";

import {OAUTH_ENDPOINT_PATHS} from "@notnotype/nb-site-identity-contract";

import {sha256Base64Url} from "../crypto";
import {NovelsFailure} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {
    BFF_SESSION_TTL_MS,
    buildHostCookie,
    clearHostCookie,
    OIDC_BIND_COOKIE_NAME,
    OIDC_STATE_TTL_MS,
    parseCookieHeader,
    SESSION_COOKIE_NAME,
} from "./cookies";
import {bestEffortRevokeGrant, upsertAuthorProfile, type FirstPartyAuthDeps} from "./session";

const MAX_ACTIVE_STATES_PER_BROWSER = 5;
const JWKS_CACHE_TTL_MS = 5 * 60_000;
const JWKS_REFRESH_COOLDOWN_MS = 10_000;
const BACKCHANNEL_TIMEOUT_MS = 5_000;

export interface OidcRoutesDeps extends FirstPartyAuthDeps {
    readonly loginLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
    readonly oauthBackchannel?: (request: Request) => Promise<Response>;
}

/** 仅允许同站单斜杠相对路径，防止开放重定向。 */
export function sanitizeNextPath(raw: string | undefined): string {
    if (raw === undefined || raw === "") return "/";
    if (raw.length > 512) return "/";
    if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
    if (/[\u0000-\u001F\u007F\\]/u.test(raw)) return "/";
    try {
        const resolved = new URL(raw, "https://novels.invalid");
        if (resolved.origin !== "https://novels.invalid") return "/";
        return `${resolved.pathname}${resolved.search}${resolved.hash}`;
    } catch {
        return "/";
    }
}

function pkceChallengeS256(verifier: string): string {
    return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

function encodeBasicAuth(clientId: string, clientSecret: string): string {
    const encoded = Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`, "utf8").toString("base64");
    return `Basic ${encoded}`;
}

export function mountOidcRoutes(app: Hono, deps: OidcRoutesDeps): void {
    const redirectUri = `${deps.novelsOrigin}/auth/callback`;
    const issuer = deps.siteUrl;
    const issuerHost = new URL(deps.siteUrl).host;

    let jwksCache: {jwks: ReturnType<typeof createLocalJWKSet>; fetchedAt: number; lastForceRefreshAt: number} | null = null;

    async function callAccountBackchannel(path: string, init: RequestInit): Promise<Response> {
        if (deps.config.oidcInternalUrl === null && deps.oauthBackchannel !== undefined) {
            const req = new Request(`${deps.siteUrl}${path}`, init);
            return deps.oauthBackchannel(req);
        }
        const baseUrl = deps.config.oidcInternalUrl ?? deps.siteUrl;
        const headers = new Headers(init.headers);
        if (deps.config.oidcInternalUrl !== null) {
            headers.set("Host", issuerHost);
        }
        return fetch(`${baseUrl}${path}`, {
            ...init,
            headers,
            redirect: "manual",
            signal: AbortSignal.timeout(BACKCHANNEL_TIMEOUT_MS),
        });
    }

    async function loadJwks(forceRefresh: boolean): Promise<ReturnType<typeof createLocalJWKSet>> {
        const now = deps.clock.now();
        if (!forceRefresh && jwksCache !== null && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) {
            return jwksCache.jwks;
        }
        if (forceRefresh && jwksCache !== null && now - jwksCache.lastForceRefreshAt < JWKS_REFRESH_COOLDOWN_MS) {
            return jwksCache.jwks;
        }
        const res = await callAccountBackchannel(OAUTH_ENDPOINT_PATHS.jwks, {method: "GET"});
        if (res.status !== 200) {
            throw new NovelsFailure("unavailable", "failed to fetch OIDC JWKS");
        }
        const raw = (await res.json()) as unknown;
        if (typeof raw !== "object" || raw === null || !Array.isArray((raw as {keys?: unknown}).keys)) {
            throw new NovelsFailure("unavailable", "invalid OIDC JWKS response");
        }
        const jwks = createLocalJWKSet(raw as JSONWebKeySet);
        jwksCache = {
            jwks,
            fetchedAt: now,
            lastForceRefreshAt: forceRefresh ? now : (jwksCache?.lastForceRefreshAt ?? 0),
        };
        return jwks;
    }

    async function verifyIdToken(idToken: string, expectedNonce: string): Promise<{readonly sub: string}> {
        const verifyOnce = async (force: boolean) => {
            const jwks = await loadJwks(force);
            return jwtVerify(idToken, jwks, {
                issuer,
                audience: deps.config.oidcClientId,
                algorithms: ["RS256"],
                currentDate: new Date(deps.clock.now()),
            });
        };
        let verified: Awaited<ReturnType<typeof verifyOnce>>;
        try {
            verified = await verifyOnce(false);
        } catch (firstError) {
            const code = (firstError as {code?: unknown} | null)?.code;
            if (code === "ERR_JWKS_NO_MATCHING_KEY") {
                try {
                    verified = await verifyOnce(true);
                } catch {
                    throw new NovelsFailure("unauthenticated", "id_token verification failed");
                }
            } else {
                throw new NovelsFailure("unauthenticated", "id_token verification failed");
            }
        }
        const payload = verified.payload;
        if (typeof payload.sub !== "string" || payload.sub === "" || payload.nonce !== expectedNonce) {
            throw new NovelsFailure("unauthenticated", "id_token claims mismatch");
        }
        return {sub: payload.sub};
    }

    // 1. GET /auth/login
    app.get("/login", (c) => {
        deps.loginLimiter.checkIp(deps.clientIp(c));
        const nextPath = sanitizeNextPath(c.req.query("next"));
        const now = deps.clock.now();

        // 复用或签发浏览器的 `__Host-nbnovels.oidc_bind`（B3 多标签不互踩）
        const existingBind = parseCookieHeader(c.req.header("Cookie")).get(OIDC_BIND_COOKIE_NAME);
        const browserBind = existingBind !== undefined && existingBind.length >= 24 ? existingBind : randomBytes(24).toString("base64url");
        const browserBindHash = sha256Base64Url("nb-site-novels/oidc-bind/v1", browserBind);

        const state = randomBytes(24).toString("base64url");
        const stateHash = sha256Base64Url("nb-site-novels/oidc-state/v1", state);
        const nonce = randomBytes(24).toString("base64url");
        const codeVerifier = randomBytes(32).toString("base64url");
        const codeChallenge = pkceChallengeS256(codeVerifier);

        deps.db.transaction(() => {
            deps.db.query(`DELETE FROM oidc_states WHERE expires_at <= ?`).run(now);
            deps.db
                .query(
                    `INSERT INTO oidc_states (state_hash, browser_bind_hash, nonce, code_verifier, next_path, created_at, expires_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(stateHash, browserBindHash, nonce, codeVerifier, nextPath, now, now + OIDC_STATE_TTL_MS);
            // 单浏览器最多保留 5 条活跃 state，淘汰最旧
            const oldRows = deps.db
                .query<{state_hash: string}, [string, number]>(
                    `SELECT state_hash FROM oidc_states
                      WHERE browser_bind_hash = ?
                      ORDER BY created_at DESC, rowid DESC
                      LIMIT -1 OFFSET ?`,
                )
                .all(browserBindHash, MAX_ACTIVE_STATES_PER_BROWSER);
            for (const old of oldRows) {
                deps.db.query(`DELETE FROM oidc_states WHERE state_hash = ?`).run(old.state_hash);
            }
        })();

        const authorizeUrl = new URL(`${deps.siteUrl}${OAUTH_ENDPOINT_PATHS.authorize}`);
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("client_id", deps.config.oidcClientId);
        authorizeUrl.searchParams.set("redirect_uri", redirectUri);
        authorizeUrl.searchParams.set("scope", "openid profile");
        authorizeUrl.searchParams.set("state", state);
        authorizeUrl.searchParams.set("nonce", nonce);
        authorizeUrl.searchParams.set("code_challenge", codeChallenge);
        authorizeUrl.searchParams.set("code_challenge_method", "S256");

        c.header("Cache-Control", "no-store");
        c.header("Set-Cookie", buildHostCookie(OIDC_BIND_COOKIE_NAME, browserBind, OIDC_STATE_TTL_MS / 1000));
        return c.redirect(authorizeUrl.toString(), 302);
    });

    // 2. GET /callback（挂在 /auth 下）
    app.get("/callback", async (c) => {
        c.header("Cache-Control", "no-store");
        const oauthError = c.req.query("error");
        if (oauthError !== undefined && oauthError !== "") {
            throw new NovelsFailure("unauthenticated", `authorization failed: ${oauthError}`);
        }
        const code = c.req.query("code");
        const state = c.req.query("state");
        if (!code || !state) {
            throw new NovelsFailure("bad_request", "missing code or state");
        }
        const browserBind = parseCookieHeader(c.req.header("Cookie")).get(OIDC_BIND_COOKIE_NAME);
        if (!browserBind) {
            throw new NovelsFailure("unauthenticated", "missing OIDC browser binding cookie");
        }

        const stateHash = sha256Base64Url("nb-site-novels/oidc-state/v1", state);
        const browserBindHash = sha256Base64Url("nb-site-novels/oidc-bind/v1", browserBind);
        const now = deps.clock.now();

        // 原子消费一次性 state，并核对 browser_bind_hash（B3 防登录 CSRF）
        const consumed = deps.db.transaction(() => {
            const row = deps.db
                .query<{
                    browser_bind_hash: string;
                    nonce: string;
                    code_verifier: string;
                    next_path: string;
                    expires_at: number;
                }, [string]>(
                    `SELECT browser_bind_hash, nonce, code_verifier, next_path, expires_at
                       FROM oidc_states WHERE state_hash = ?`,
                )
                .get(stateHash);
            if (row === null) return null;
            if (row.browser_bind_hash !== browserBindHash) return "mismatch" as const;
            deps.db.query(`DELETE FROM oidc_states WHERE state_hash = ?`).run(stateHash);
            if (row.expires_at <= now) return null;
            return row;
        })();

        if (consumed === null || consumed === "mismatch") {
            throw new NovelsFailure("unauthenticated", "invalid or expired OIDC state");
        }

        // 用 authorization_code + PKCE code_verifier 换取 token（在事务外完成全部 HTTP）
        const form = new URLSearchParams();
        form.set("grant_type", "authorization_code");
        form.set("code", code);
        form.set("redirect_uri", redirectUri);
        form.set("code_verifier", consumed.code_verifier);

        let tokenRes: Response;
        try {
            tokenRes = await callAccountBackchannel(OAUTH_ENDPOINT_PATHS.token, {
                method: "POST",
                headers: {
                    Authorization: encodeBasicAuth(deps.config.oidcClientId, deps.config.oidcClientSecret),
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: form.toString(),
            });
        } catch (error) {
            deps.log.error("novels.oidc_token_network_error", "failed to call OIDC token endpoint", {
                errorType: error instanceof Error ? error.name : typeof error,
            });
            throw new NovelsFailure("unavailable", "OIDC token exchange unavailable");
        }

        if (tokenRes.status !== 200) {
            deps.log.warn("novels.oidc_token_rejected", "OIDC token endpoint rejected code exchange", {status: tokenRes.status});
            throw new NovelsFailure("unauthenticated", "OIDC token exchange failed");
        }

        const tokenJson = (await tokenRes.json()) as Record<string, unknown>;
        const accessToken = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
        const idToken = typeof tokenJson.id_token === "string" ? tokenJson.id_token : "";
        const grantId = typeof tokenJson.grant_id === "string" ? tokenJson.grant_id : "";

        // 强制要求一方 grant_id 存在，绝不降级（I1）
        if (accessToken === "" || idToken === "" || grantId === "") {
            deps.log.error("novels.oidc_missing_grant_id", "OIDC token response missing required id_token or grant_id");
            throw new NovelsFailure("unavailable", "identity server did not issue first-party grant_id");
        }

        const verified = await verifyIdToken(idToken, consumed.nonce);

        // 调 userinfo 获取最新资料与 role，并核对 sub 一致性（I1）
        let userinfoRes: Response;
        try {
            userinfoRes = await callAccountBackchannel(OAUTH_ENDPOINT_PATHS.userinfo, {
                method: "GET",
                headers: {Authorization: `Bearer ${accessToken}`},
            });
        } catch {
            throw new NovelsFailure("unavailable", "OIDC userinfo unavailable");
        }
        if (userinfoRes.status !== 200) {
            throw new NovelsFailure("unauthenticated", "failed to fetch OIDC userinfo");
        }
        const ui = (await userinfoRes.json()) as Record<string, unknown>;
        const uiSub = typeof ui.sub === "string" ? ui.sub : "";
        if (uiSub !== verified.sub) {
            throw new NovelsFailure("unauthenticated", "userinfo sub does not match id_token");
        }
        const userId = Number(uiSub);
        if (!Number.isSafeInteger(userId) || userId <= 0) {
            throw new NovelsFailure("unauthenticated", "invalid user id in OIDC sub");
        }
        const username = typeof ui.preferred_username === "string" && ui.preferred_username !== "" ? ui.preferred_username : `user_${String(userId)}`;
        const displayName = typeof ui.name === "string" && ui.name !== "" ? ui.name : username;
        const role: "user" | "admin" = ui.role === "admin" ? "admin" : "user";

        // 签发本地 14 天 BFF 会话 Cookie（不保存 access_token）
        const rawSessionToken = randomBytes(32).toString("base64url");
        const sessionHash = sha256Base64Url("nb-site-novels/session/v1", rawSessionToken);
        const issuedAt = deps.clock.now();

        deps.db.transaction(() => {
            upsertAuthorProfile(deps.db, {id: userId, username, displayName, role}, issuedAt);
            deps.db
                .query(
                    `INSERT INTO bff_sessions (session_hash, user_id, grant_id, last_checked_at, created_at, expires_at)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                )
                .run(sessionHash, userId, grantId, issuedAt, issuedAt, issuedAt + BFF_SESSION_TTL_MS);
        })();

        c.header("Set-Cookie", buildHostCookie(SESSION_COOKIE_NAME, rawSessionToken, BFF_SESSION_TTL_MS / 1000), {append: true});
        return c.redirect(sanitizeNextPath(consumed.next_path), 303);
    });

    // 3. POST /auth/logout（已由全局同源 Origin 中间件保护）
    app.post("/logout", async (c) => {
        const rawToken = parseCookieHeader(c.req.header("Cookie")).get(SESSION_COOKIE_NAME);
        let grantId: string | null = null;
        if (rawToken !== undefined && rawToken !== "") {
            const sessionHash = sha256Base64Url("nb-site-novels/session/v1", rawToken);
            const row = deps.db
                .query<{grant_id: string}, [string]>(`SELECT grant_id FROM bff_sessions WHERE session_hash = ?`)
                .get(sessionHash);
            if (row !== null) {
                grantId = row.grant_id;
                deps.db.query(`DELETE FROM bff_sessions WHERE session_hash = ?`).run(sessionHash);
            }
        }
        if (grantId !== null) {
            await bestEffortRevokeGrant(deps, grantId);
        }
        c.header("Cache-Control", "no-store");
        c.header("Set-Cookie", clearHostCookie(SESSION_COOKIE_NAME), {append: true});
        return c.body(null, 204);
    });
}
