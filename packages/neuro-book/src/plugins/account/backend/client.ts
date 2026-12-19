/**
 * 登录客户端（docs/specs/runtime/account-login.md）：公开客户端的授权码流程加 PKCE，对官方站的 OpenID Connect 服务。
 *
 * 官方站不发刷新令牌、没有 RP 发起的登出，所以会话只有两个状态来源：本地记录的访问令牌与它的过期时刻。
 * 退出是“先清本地、再撤销令牌”。进行中的登录只在内存里（一次一个，10 分钟过期）：重启服务端即作废，不落盘。
 * 令牌不出这个文件所在的服务端进程：界面只拿 `AccountStatus`。
 */

import {createRemoteJWKSet, customFetch, jwtVerify} from "jose";
import type {JWTVerifyGetKey} from "jose";

import {authorizationUrl, checkIssuer, parseDiscovery, randomToken, redirectUriFor} from "../shared/oidc";
import type {Discovery} from "../shared/oidc";
import type {AccountStatus, Session} from "../shared/contracts";

/** 一次登录的有效时间：与官方站授权请求的续接令牌同长（`site.oauth-provider` 的“状态与转换”）。 */
export const LOGIN_TTL_MS = 10 * 60_000;
/** 向官方站发请求的单次上限：授权服务不可达时不让界面一直转。 */
const REQUEST_TIMEOUT_MS = 15_000;

export interface StoredAccount {
    readonly skipped: boolean;
    readonly session: Session | null;
}

export interface AccountClientOptions {
    readonly issuer: () => string;
    readonly clientId: () => string;
    readonly load: () => Promise<StoredAccount>;
    readonly save: (state: StoredAccount) => Promise<void>;
    /** 取网页的函数（测试里换成指向假官方站的）；只用到地址与 `RequestInit`。 */
    readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
    readonly now: () => number;
    readonly random: (bytes: number) => Uint8Array;
    readonly record: (input: {readonly level: "info" | "warn"; readonly event: string; readonly message: string; readonly data?: unknown}) => void;
}

interface Pending {
    readonly state: string;
    readonly nonce: string;
    readonly verifier: string;
    readonly redirectUri: string;
    readonly discovery: Discovery;
    readonly expiresAt: number;
}

export type LoginResult =
    | {readonly ok: true; readonly url: string}
    | {readonly ok: false; readonly code: "not-configured" | "invalid-origin" | "invalid-issuer"}
    | {readonly ok: false; readonly code: "discovery-failed"; readonly detail: string};

export class AccountClient {
    readonly #options: AccountClientOptions;
    #pending: Pending | null = null;
    #lastError: string | null = null;
    readonly #jwks = new Map<string, JWTVerifyGetKey>();

    constructor(options: AccountClientOptions) {
        this.#options = options;
    }

    #configured(): {readonly issuer: string; readonly clientId: string} | null {
        const checked = checkIssuer(this.#options.issuer());
        const clientId = this.#options.clientId().trim();
        return checked.ok && clientId !== "" ? {issuer: checked.issuer, clientId} : null;
    }

    async #get(url: string): Promise<Response> {
        return this.#options.fetch(url, {signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: "error"});
    }

    async status(): Promise<AccountStatus> {
        const stored = await this.#options.load();
        const config = this.#configured();
        const pending = this.#pending !== null && this.#pending.expiresAt > this.#options.now();
        const session = stored.session;
        // 设置换了签发者或客户端：旧令牌属于别的站，当作没有登录（不拿它去问新站）。
        const mine = session !== null && config !== null && session.issuer === config.issuer && session.clientId === config.clientId ? session : null;
        const phase = pending ? "pending" : mine === null ? "signed-out" : mine.expiresAt > this.#options.now() ? "signed-in" : "expired";
        return {
            phase,
            configured: config !== null,
            skipped: stored.skipped,
            account: mine === null ? null : mine.profile,
            expiresAt: mine === null ? null : mine.expiresAt,
            lastError: this.#lastError,
            quota: null,
        };
    }

    async login(origin: string): Promise<LoginResult> {
        const config = this.#configured();
        if (config === null) return {ok: false, code: this.#options.clientId().trim() === "" ? "not-configured" : "invalid-issuer"};
        const redirectUri = redirectUriFor(origin);
        if (redirectUri === null) return {ok: false, code: "invalid-origin"};
        let discovery: Discovery;
        try {
            const response = await this.#get(`${config.issuer}/.well-known/openid-configuration`);
            if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
            const parsed = parseDiscovery(await response.json(), config.issuer);
            if (!parsed.ok) throw new Error(parsed.detail);
            discovery = parsed.discovery;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.#options.record({level: "warn", event: "account.discovery-failed", message: `取不到官方站的发现文档：${detail}`});
            return {ok: false, code: "discovery-failed", detail};
        }
        const pending: Pending = {
            state: randomToken(this.#options.random),
            nonce: randomToken(this.#options.random),
            verifier: randomToken(this.#options.random),
            redirectUri,
            discovery,
            expiresAt: this.#options.now() + LOGIN_TTL_MS,
        };
        // 新的登录顶掉旧的：旧授权页上的回调带的是旧 state，会被拒。
        this.#pending = pending;
        this.#lastError = null;
        return {ok: true, url: authorizationUrl({authorizationEndpoint: discovery.authorizationEndpoint, clientId: config.clientId, redirectUri, state: pending.state, nonce: pending.nonce, verifier: pending.verifier})};
    }

    cancel(): void {
        this.#pending = null;
    }

    /**
     * 回调路由调用：校验 `state`，用授权码换令牌，验 id_token，取用户信息，存盘。失败原因记在 `status().lastError`，不抛；返回值只说
     * 这一次有没有存下会话（回调完成页据此说成功还是没完成，不回显任何参数）。
     * `state` 对不上（含已用过、已过期、已取消）时不动进行中的登录：别人伪造的回调不能打断你正在进行的那一次。
     */
    async complete(params: URLSearchParams): Promise<boolean> {
        const pending = this.#pending;
        const state = params.get("state");
        if (pending === null || state === null || state !== pending.state || pending.expiresAt <= this.#options.now()) {
            if (pending !== null && pending.expiresAt <= this.#options.now()) this.#pending = null;
            this.#lastError = "state-mismatch";
            return false;
        }
        // state 一旦对上就只能用这一次：同一个回调再来一遍，下一次进来时 pending 已经没了。
        this.#pending = null;
        try {
            const denied = params.get("error");
            if (denied !== null) {
                this.#lastError = denied === "access_denied" ? "access-denied" : "authorization-failed";
                return false;
            }
            // RFC 9207：带了 iss 就必须等于签发者（防授权服务混淆）。
            const iss = params.get("iss");
            if (iss !== null && iss !== pending.discovery.issuer) {
                this.#lastError = "issuer-mismatch";
                return false;
            }
            const code = params.get("code");
            if (code === null || code === "") {
                this.#lastError = "authorization-failed";
                return false;
            }
            const config = this.#configured();
            if (config === null || config.issuer !== pending.discovery.issuer) {
                this.#lastError = "not-configured";
                return false;
            }
            const session = await this.#exchange(config, pending, code);
            await this.#options.save({skipped: false, session});
            this.#lastError = null;
            return true;
        } catch (error) {
            this.#lastError = error instanceof AccountFailure ? error.code : "network";
            this.#options.record({level: "warn", event: "account.login-failed", message: `登录没有完成：${this.#lastError}`, data: {detail: error instanceof Error ? error.message : String(error)}});
            return false;
        }
    }

    async #exchange(config: {readonly issuer: string; readonly clientId: string}, pending: Pending, code: string): Promise<Session> {
        const tokenResponse = await this.#options.fetch(pending.discovery.tokenEndpoint, {
            method: "POST",
            headers: {"content-type": "application/x-www-form-urlencoded", accept: "application/json"},
            body: new URLSearchParams({grant_type: "authorization_code", code, redirect_uri: pending.redirectUri, client_id: config.clientId, code_verifier: pending.verifier}),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            redirect: "error",
        });
        if (!tokenResponse.ok) throw new AccountFailure("token-rejected", `令牌端点回 HTTP ${String(tokenResponse.status)}`);
        const tokens = await tokenResponse.json() as {access_token?: unknown; id_token?: unknown; token_type?: unknown; expires_in?: unknown};
        if (typeof tokens.access_token !== "string" || typeof tokens.id_token !== "string" || String(tokens.token_type).toLowerCase() !== "bearer" || typeof tokens.expires_in !== "number") {
            throw new AccountFailure("token-invalid", "令牌响应缺字段或类型不对");
        }
        const claims = await this.#verifyIdToken(tokens.id_token, config, pending);
        const info = await this.#userinfo(pending.discovery.userinfoEndpoint, tokens.access_token);
        // userinfo 的 sub 必须与 id_token 的一致（OpenID Connect Core 5.3.2）。
        if (info.sub !== claims.sub) throw new AccountFailure("subject-mismatch", "用户信息的 sub 与 id_token 不一致");
        const now = this.#options.now();
        return {
            profile: {sub: claims.sub, username: typeof info.preferred_username === "string" ? info.preferred_username : null, name: typeof info.name === "string" ? info.name : null},
            accessToken: tokens.access_token,
            expiresAt: now + tokens.expires_in * 1000,
            signedInAt: now,
            issuer: config.issuer,
            clientId: config.clientId,
        };
    }

    async #verifyIdToken(idToken: string, config: {readonly issuer: string; readonly clientId: string}, pending: Pending): Promise<{readonly sub: string}> {
        let keys = this.#jwks.get(pending.discovery.jwksUri);
        if (keys === undefined) {
            keys = createRemoteJWKSet(new URL(pending.discovery.jwksUri), {[customFetch]: (url, init) => this.#options.fetch(url, {...init, redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)})});
            this.#jwks.set(pending.discovery.jwksUri, keys);
        }
        try {
            const {payload} = await jwtVerify(idToken, keys, {issuer: config.issuer, audience: config.clientId, algorithms: ["RS256"], currentDate: new Date(this.#options.now())});
            if (payload.nonce !== pending.nonce) throw new AccountFailure("nonce-mismatch", "id_token 的 nonce 对不上");
            if (typeof payload.sub !== "string" || payload.sub === "") throw new AccountFailure("token-invalid", "id_token 没有 sub");
            return {sub: payload.sub};
        } catch (error) {
            if (error instanceof AccountFailure) throw error;
            throw new AccountFailure("id-token-invalid", error instanceof Error ? error.message : String(error));
        }
    }

    async #userinfo(url: string, accessToken: string): Promise<Record<string, unknown>> {
        const response = await this.#options.fetch(url, {headers: {authorization: `Bearer ${accessToken}`, accept: "application/json"}, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: "error"});
        if (!response.ok) throw new AccountFailure("userinfo-rejected", `用户信息端点回 HTTP ${String(response.status)}`);
        return await response.json() as Record<string, unknown>;
    }

    /** 退出：先清本地（用户的意思立即生效），再撤销令牌；撤销失败只记诊断。`revoked` 表示官方站确认收到了撤销。 */
    async logout(): Promise<{readonly revoked: boolean}> {
        const stored = await this.#options.load();
        const session = stored.session;
        this.#pending = null;
        this.#lastError = null;
        await this.#options.save({skipped: stored.skipped, session: null});
        if (session === null) return {revoked: false};
        try {
            const parsed = checkIssuer(session.issuer);
            if (!parsed.ok) return {revoked: false};
            const document = await this.#get(`${parsed.issuer}/.well-known/openid-configuration`);
            const discovery = document.ok ? parseDiscovery(await document.json(), parsed.issuer) : null;
            if (discovery === null || !discovery.ok) throw new Error("取不到发现文档");
            const response = await this.#options.fetch(discovery.discovery.revocationEndpoint, {
                method: "POST",
                headers: {"content-type": "application/x-www-form-urlencoded"},
                body: new URLSearchParams({token: session.accessToken, client_id: session.clientId}),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                redirect: "error",
            });
            if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
            return {revoked: true};
        } catch (error) {
            this.#options.record({level: "warn", event: "account.revoke-failed", message: `向官方站撤销令牌失败（本地已退出，令牌至多 1 小时后自行过期）：${error instanceof Error ? error.message : String(error)}`});
            return {revoked: false};
        }
    }

    async skip(skipped: boolean): Promise<void> {
        const stored = await this.#options.load();
        await this.#options.save({skipped, session: stored.session});
    }
}

class AccountFailure extends Error {
    constructor(readonly code: string, message: string) {
        super(message);
    }
}
