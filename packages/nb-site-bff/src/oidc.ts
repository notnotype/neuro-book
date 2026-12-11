/**
 * `/login`、`/callback`、`/logout` 三条路由（挂在本站的 `/auth` 下）：授权码加 PKCE S256。
 * - 浏览器绑定 Cookie 跨标签页复用，一个浏览器最多同时有 5 个进行中的登录；
 * - `id_token` 校验 RS256 签名、`iss`、`aud`、`nonce`、`exp`、`sub`；令牌响应里没有 `grant_id` 时不发会话；
 * - JWKS 缓存 5 分钟，遇到不认识的 `kid` 强制刷新一次，10 秒内不再强刷；
 * - `next` 只收站内以单个斜杠开头的路径。
 */

import {createHash, randomBytes} from "node:crypto";

import type {Hono} from "hono";
import {createLocalJWKSet, jwtVerify, type JSONWebKeySet} from "jose";

import {OAUTH_ENDPOINT_PATHS} from "@notnotype/nb-site-identity-contract";

import {basicAuth, bestEffortRevokeGrant, callBackchannel, introspectGrant, readResponseText} from "./backchannel";
import {buildHostCookie, clearHostCookie, parseCookieHeader} from "./cookies";
import {hashToken} from "./session";
import type {BffOptions} from "./types";

const MAX_ACTIVE_STATES_PER_BROWSER = 5;
const MAX_GLOBAL_OIDC_STATES = 10_000;
const JWKS_CACHE_TTL_MS = 5 * 60_000;
const JWKS_REFRESH_COOLDOWN_MS = 10_000;
export const BFF_SESSION_TTL_MS = 14 * 86_400_000;
export const OIDC_STATE_TTL_MS = 30 * 60_000;

/** 一个进行中的登录另发一枚按 `state` 命名的绑定 Cookie，并行开两个登录标签页时互不覆盖。 */
function flowCookieName(bindName: string, state: string): string | null {
    const prefix = state.slice(0, 12);
    return /^[A-Za-z0-9_-]{12}$/u.test(prefix) ? `${bindName}.${prefix}` : null;
}

/** 仅允许同站单斜杠相对路径，防止开放重定向。 */
export function sanitizeNextPath(raw: string | undefined): string {
    if (raw === undefined || raw === "") return "/";
    if (raw.length > 512) return "/";
    if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
    if (/[\u0000-\u001F\u007F\\]/u.test(raw)) return "/";
    try {
        const resolved = new URL(raw, "https://bff.invalid");
        if (resolved.origin !== "https://bff.invalid") return "/";
        const normalized = `${resolved.pathname}${resolved.search}${resolved.hash}`;
        if (!normalized.startsWith("/") || normalized.startsWith("//")) return "/";
        return normalized;
    } catch {
        return "/";
    }
}

/**
 * 登录失败页由服务端直接回，内容安全策略只放行内联样式：拿不到前端的主题与字体，颜色用系统色，明暗跟随系统。
 */
const OIDC_ERROR_STYLE = ":root{color-scheme:light dark}"
    + "body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:Canvas;color:CanvasText;font:14px/1.7 system-ui,sans-serif}"
    + "main{max-width:26rem}h1{margin:0 0 12px;font-size:20px;font-weight:600}p{margin:12px 0}a{color:LinkText}";

function oidcErrorPage(title: string, status: 400 | 401 | 503, message: string, nextPath?: string): Response {
    const escaped = message
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    const safeNext = nextPath !== undefined ? sanitizeNextPath(nextPath) : "/";
    const retryHref = safeNext === "/" ? "/auth/login" : `/auth/login?next=${encodeURIComponent(safeNext)}`;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${OIDC_ERROR_STYLE}</style></head><body><main><h1>登录未能完成</h1><p>${escaped}</p><p><a href="${retryHref}">重新发起登录</a> · <a href="/">返回首页</a></p></main></body></html>`;
    return new Response(html, {
        status,
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        },
    });
}

function pkceChallengeS256(verifier: string): string {
    return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function mountAuthRoutes(app: Hono, options: BffOptions): void {
    const {db, clock, log, config, cookieNames, hashDomains, fail} = options;
    const prefix = options.logEventPrefix;
    const redirectUri = `${options.origin}/auth/callback`;
    const issuer = options.siteUrl;
    const errorPage = (status: 400 | 401 | 503, message: string, nextPath?: string): Response => oidcErrorPage(options.errorPageTitle, status, message, nextPath);
    const callAccount = (path: string, init: RequestInit): Promise<Response> => callBackchannel(options, options.oauthBackchannel, path, init);

    async function readAccountJson(res: Response, label: string): Promise<unknown> {
        let text: string;
        try {
            text = await readResponseText(res);
        } catch {
            throw fail("unavailable", `${label} response exceeded size limit`);
        }
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw fail("unavailable", `${label} returned non-JSON payload`);
        }
    }

    let jwksCache: {jwks: ReturnType<typeof createLocalJWKSet>; fetchedAt: number; lastForceRefreshAt: number} | null = null;

    async function loadJwks(forceRefresh: boolean): Promise<ReturnType<typeof createLocalJWKSet>> {
        const now = clock.now();
        if (!forceRefresh && jwksCache !== null && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) {
            return jwksCache.jwks;
        }
        if (forceRefresh && jwksCache !== null && now - jwksCache.lastForceRefreshAt < JWKS_REFRESH_COOLDOWN_MS) {
            return jwksCache.jwks;
        }
        const res = await callAccount(OAUTH_ENDPOINT_PATHS.jwks, {method: "GET"});
        if (res.status !== 200) {
            throw fail("unavailable", "failed to fetch OIDC JWKS");
        }
        const raw = await readAccountJson(res, "OIDC JWKS");
        if (typeof raw !== "object" || raw === null || !Array.isArray((raw as {keys?: unknown}).keys)) {
            throw fail("unavailable", "invalid OIDC JWKS response");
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
                audience: config.clientId,
                algorithms: ["RS256"],
                currentDate: new Date(clock.now()),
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
                    throw fail("unauthenticated", "id_token verification failed");
                }
            } else {
                throw fail("unauthenticated", "id_token verification failed");
            }
        }
        const payload = verified.payload;
        if (typeof payload.sub !== "string" || payload.sub === "" || payload.nonce !== expectedNonce) {
            throw fail("unauthenticated", "id_token claims mismatch");
        }
        return {sub: payload.sub};
    }

    // 1. GET /auth/login
    app.get("/login", (c) => {
        options.loginLimiter.checkIp(options.clientIp(c));
        const nextPath = sanitizeNextPath(c.req.query("next"));
        const now = clock.now();

        // 已有浏览器绑定 Cookie 直接复用；无绑定 Cookie 时为本次登录流签发独立每流 Cookie + 共享绑定 Cookie，
        // 避免无 Cookie 状态下并行打开两个登录标签页互相覆盖绑定 Cookie（B3 + gpt-6.2-sol #5）。
        const existingBind = parseCookieHeader(c.req.header("Cookie")).get(cookieNames.oidcBind);
        const hasExistingBind = existingBind !== undefined && existingBind.length >= 24;
        const browserBind = hasExistingBind ? existingBind : randomBytes(24).toString("base64url");
        const browserBindHash = hashToken(hashDomains.oidcBind, browserBind);

        const state = randomBytes(24).toString("base64url");
        const stateHash = hashToken(hashDomains.oidcState, state);
        const nonce = randomBytes(24).toString("base64url");
        const codeVerifier = randomBytes(32).toString("base64url");
        const codeChallenge = pkceChallengeS256(codeVerifier);
        db.transaction(() => {
            db.query(`DELETE FROM oidc_states WHERE expires_at <= ?`).run(now);
            db
                .query(
                    `INSERT INTO oidc_states (state_hash, browser_bind_hash, nonce, code_verifier, next_path, created_at, expires_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(stateHash, browserBindHash, nonce, codeVerifier, nextPath, now, now + OIDC_STATE_TTL_MS);
            // 单浏览器最多保留 5 条活跃 state，淘汰最旧
            const oldRows = db
                .query<{state_hash: string}, [string, number]>(
                    `SELECT state_hash FROM oidc_states
                      WHERE browser_bind_hash = ?
                      ORDER BY created_at DESC, rowid DESC
                      LIMIT -1 OFFSET ?`,
                )
                .all(browserBindHash, MAX_ACTIVE_STATES_PER_BROWSER);
            for (const old of oldRows) {
                db.query(`DELETE FROM oidc_states WHERE state_hash = ?`).run(old.state_hash);
            }
            // 全站上限 10,000 条，超限驱逐最旧条目（t04 审查 I3）
            const totalRow = db.query<{c: number}, []>(`SELECT COUNT(*) AS c FROM oidc_states`).get();
            const overflow = (totalRow?.c ?? 0) - MAX_GLOBAL_OIDC_STATES;
            if (overflow > 0) {
                db
                    .query(
                        `DELETE FROM oidc_states
                          WHERE state_hash IN (
                              SELECT state_hash FROM oidc_states ORDER BY created_at ASC, rowid ASC LIMIT ?
                          )`,
                    )
                    .run(overflow);
            }
        })();

        const authorizeUrl = new URL(`${options.siteUrl}${OAUTH_ENDPOINT_PATHS.authorize}`);
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("client_id", config.clientId);
        authorizeUrl.searchParams.set("redirect_uri", redirectUri);
        authorizeUrl.searchParams.set("scope", "openid profile");
        authorizeUrl.searchParams.set("state", state);
        authorizeUrl.searchParams.set("nonce", nonce);
        authorizeUrl.searchParams.set("code_challenge", codeChallenge);
        authorizeUrl.searchParams.set("code_challenge_method", "S256");

        c.header("Cache-Control", "no-store");
        c.header("Set-Cookie", buildHostCookie(cookieNames.oidcBind, browserBind, OIDC_STATE_TTL_MS / 1000), {append: true});
        if (!hasExistingBind) {
            const flowName = flowCookieName(cookieNames.oidcBind, state);
            if (flowName !== null) {
                c.header("Set-Cookie", buildHostCookie(flowName, browserBind, OIDC_STATE_TTL_MS / 1000), {append: true});
            }
        }
        return c.redirect(authorizeUrl.toString(), 302);
    });

    // 2. GET /callback（挂在 /auth 下）
    app.get("/callback", async (c) => {
        c.header("Cache-Control", "no-store");
        // 所有 OIDC 回调失败均返回可重新登录的错误页，不破坏浏览器已有合法会话（site.novels 输出 1、t04 审查 M7）
        try {
            const oauthError = c.req.query("error");
            if (oauthError !== undefined && oauthError !== "") {
                return errorPage(401, `账号中心未批准登录（${oauthError}），请重试。`);
            }
            const code = c.req.query("code");
            const state = c.req.query("state");
            const iss = c.req.query("iss");
            if (!code || !state) {
                return errorPage(400, "回调参数缺少授权码或状态标识。");
            }
            // RFC 9207：强制校验回调 `iss` 与配置签发方一致（site.novels 输出 1、t04 审查 B8）
            if (iss !== issuer) {
                return errorPage(401, "授权回调签发方校验失败。");
            }
            const cookies = parseCookieHeader(c.req.header("Cookie"));
            const flowName = flowCookieName(cookieNames.oidcBind, state);
            const flowBind = flowName !== null ? cookies.get(flowName) : undefined;
            const sharedBind = cookies.get(cookieNames.oidcBind);
            const candidateBinds: string[] = [];
            if (flowBind !== undefined && flowBind !== "") candidateBinds.push(flowBind);
            if (sharedBind !== undefined && sharedBind !== "" && sharedBind !== flowBind) candidateBinds.push(sharedBind);
            if (candidateBinds.length === 0) {
                return errorPage(401, "缺少登录会话绑定 Cookie，请在当前浏览器重新发起登录。");
            }

            const stateHash = hashToken(hashDomains.oidcState, state);
            const candidateHashes = new Set(candidateBinds.map((b) => hashToken(hashDomains.oidcBind, b)));
            const now = clock.now();

            // 原子消费一次性 state，并核对 browser_bind_hash（B3 防登录 CSRF + #5 首次并行标签页不互踩）
            const consumed = db.transaction(() => {
                const row = db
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
                if (!candidateHashes.has(row.browser_bind_hash)) return "mismatch" as const;
                db.query(`DELETE FROM oidc_states WHERE state_hash = ?`).run(stateHash);
                if (row.expires_at <= now) return null;
                return row;
            })();

            if (flowName !== null && flowBind !== undefined) {
                c.header("Set-Cookie", clearHostCookie(flowName), {append: true});
            }

            if (consumed === null || consumed === "mismatch") {
                return errorPage(401, "登录请求已过期或已被使用，请重新登录。");
            }
            const nextPath = consumed.next_path;
            // 用 authorization_code + PKCE code_verifier 换取 token（在事务外完成全部 HTTP）
            const form = new URLSearchParams();
            form.set("grant_type", "authorization_code");
            form.set("code", code);
            form.set("redirect_uri", redirectUri);
            form.set("code_verifier", consumed.code_verifier);

            let tokenRes: Response;
            try {
                tokenRes = await callAccount(OAUTH_ENDPOINT_PATHS.token, {
                    method: "POST",
                    headers: {
                        Authorization: basicAuth(config.clientId, config.clientSecret),
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                    body: form.toString(),
                });
            } catch (error) {
                log.error(`${prefix}.oidc_token_network_error`, "failed to call OIDC token endpoint", {
                    errorType: error instanceof Error ? error.name : typeof error,
                });
                return errorPage(503, "账号中心暂时不可达，请稍后重试。", nextPath);
            }

            if (tokenRes.status !== 200) {
                log.warn(`${prefix}.oidc_token_rejected`, "OIDC token endpoint rejected code exchange", {status: tokenRes.status});
                return errorPage(401, "授权码换取令牌失败，请重新登录。", nextPath);
            }

            const tokenParsed = await readAccountJson(tokenRes, "OIDC token");
            if (typeof tokenParsed !== "object" || tokenParsed === null || Array.isArray(tokenParsed)) {
                return errorPage(503, "账号中心返回了无效令牌响应。", nextPath);
            }
            const tokenJson = tokenParsed as Record<string, unknown>;
            const accessToken = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
            const idToken = typeof tokenJson.id_token === "string" ? tokenJson.id_token : "";
            const grantId = typeof tokenJson.grant_id === "string" ? tokenJson.grant_id : "";

            // 强制要求一方 grant_id 存在，绝不降级（I1）
            if (accessToken === "" || idToken === "" || grantId === "") {
                log.error(`${prefix}.oidc_missing_grant_id`, "OIDC token response missing required id_token or grant_id");
                return errorPage(503, "账号中心未签发一方派生会话凭证。", nextPath);
            }

            const verified = await verifyIdToken(idToken, consumed.nonce);

            // 调 userinfo 核对 sub 一致性并拉取基础资料
            let userinfoRes: Response;
            try {
                userinfoRes = await callAccount(OAUTH_ENDPOINT_PATHS.userinfo, {
                    method: "GET",
                    headers: {Authorization: `Bearer ${accessToken}`},
                });
            } catch {
                return errorPage(503, "读取账号资料失败，请稍后重试。", nextPath);
            }
            if (userinfoRes.status !== 200) {
                return errorPage(401, "账号资料校验失败，请重新登录。", nextPath);
            }
            const uiParsed = await readAccountJson(userinfoRes, "OIDC userinfo");
            if (typeof uiParsed !== "object" || uiParsed === null || Array.isArray(uiParsed)) {
                return errorPage(503, "账号资料响应格式异常。", nextPath);
            }
            const ui = uiParsed as Record<string, unknown>;
            const uiSub = typeof ui.sub === "string" ? ui.sub : "";
            if (uiSub !== verified.sub) {
                return errorPage(401, "账号身份声明不一致，请重新登录。", nextPath);
            }
            const userId = Number(uiSub);
            if (!Number.isSafeInteger(userId) || userId <= 0) {
                return errorPage(401, "账号标识无效。", nextPath);
            }

            // 回调即刻调一方 session-check 核实派生会话有效并同步权威角色（t04 审查 I1）
            const checked = await introspectGrant(options, grantId);
            if (!checked.active) {
                if (checked.reason === "banned") options.onAccountInactive(userId, "banned");
                return errorPage(401, "账号状态未通过复核，请重新登录或前往账号中心确认条款。", nextPath);
            }
            if (checked.user.id !== userId) {
                return errorPage(401, "账号身份复核不匹配。", nextPath);
            }
            const username =
                checked.user.username ||
                (typeof ui.preferred_username === "string" && ui.preferred_username !== "" ? ui.preferred_username : `user_${String(userId)}`);
            const displayName =
                checked.user.displayName || (typeof ui.name === "string" && ui.name !== "" ? ui.name : username);
            const role: "user" | "admin" = checked.user.role === "admin" ? "admin" : "user";
            // 签发本地 14 天 BFF 会话 Cookie（不保存 access_token）
            const rawSessionToken = randomBytes(32).toString("base64url");
            const sessionHash = hashToken(hashDomains.session, rawSessionToken);
            const issuedAt = clock.now();

            db.transaction(() => {
                options.projection.write({id: userId, username, displayName, role}, issuedAt);
                db
                    .query(
                        `INSERT INTO bff_sessions (session_hash, user_id, grant_id, last_checked_at, created_at, expires_at)
                         VALUES (?, ?, ?, ?, ?, ?)`,
                    )
                    .run(sessionHash, userId, grantId, issuedAt, issuedAt, issuedAt + BFF_SESSION_TTL_MS);
                options.onLogin({userId, grantId, issuedAt});
            })();

            c.header("Set-Cookie", buildHostCookie(cookieNames.session, rawSessionToken, BFF_SESSION_TTL_MS / 1000), {append: true});
            return c.redirect(sanitizeNextPath(consumed.next_path), 303);
        } catch (error) {
            const failureStatus = options.failureStatus(error);
            if (failureStatus !== undefined) {
                return errorPage(failureStatus === 503 ? 503 : failureStatus === 400 ? 400 : 401, (error as Error).message);
            }
            log.error(`${prefix}.oidc_callback_error`, "unexpected error during OIDC callback", {
                errorType: error instanceof Error ? error.name : typeof error,
            });
            return errorPage(503, "登录处理发生异常，请重试。");
        }
    });

    // 3. POST /auth/logout（已由全局同源 Origin 中间件保护）
    app.post("/logout", async (c) => {
        const rawToken = parseCookieHeader(c.req.header("Cookie")).get(cookieNames.session);
        let grantId: string | null = null;
        if (rawToken !== undefined && rawToken !== "") {
            const sessionHash = hashToken(hashDomains.session, rawToken);
            const row = db
                .query<{grant_id: string}, [string]>(`SELECT grant_id FROM bff_sessions WHERE session_hash = ?`)
                .get(sessionHash);
            if (row !== null) {
                grantId = row.grant_id;
                db.query(`DELETE FROM bff_sessions WHERE session_hash = ?`).run(sessionHash);
            }
        }
        if (grantId !== null) {
            await bestEffortRevokeGrant(options, grantId);
        }
        c.header("Cache-Control", "no-store");
        c.header("Set-Cookie", clearHostCookie(cookieNames.session), {append: true});
        return c.body(null, 204);
    });
}
