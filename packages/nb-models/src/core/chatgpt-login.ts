/**
 * 用 ChatGPT 登录：OpenAI 给开源与本地应用的正式登录（docs/specs/models/service.md 输出 33；端点与参数的核实见 w00075 t01 的
 * verification.md）。这里只有协议：开回环回调、拼授权地址、换令牌、验 ID 令牌、刷新、注销；状态与凭据库归服务核心。
 *
 * 动态注册：第一次登录用 `dynamic_agent_client`，OpenAI 在回调的查询串里发回这次注册专属的 client，之后换令牌、刷新、注销、重新
 * 登录都用它。所以回调要收 `client_id`，OMP 的 Codex 回调服务器只交出 `code` 与 `state`，不能复用。
 *
 * 令牌（访问、刷新、ID）只进返回值，不进错误文字与诊断：失败说明只写状态码与服务商的错误码。
 */

import {randomBytes, createHash} from "node:crypto";

import type {LoginCredential, NetworkRoute} from "@notnotype/nb-harness/models";
import {createLocalJWKSet, jwtVerify} from "jose";

export interface ChatgptEndpoints {
    /** ID 令牌的 `iss`，也是回调里 `iss` 参数应有的值。 */
    readonly issuer: string;
    readonly authorize: string;
    readonly token: string;
    readonly revoke: string;
    readonly jwks: string;
}

/** OpenAI 的端点（auth.openai.com 的 openid-configuration）。 */
export const OPENAI_ENDPOINTS: ChatgptEndpoints = {
    issuer: "https://auth.openai.com",
    authorize: "https://auth.openai.com/api/accounts/authorize",
    token: "https://auth.openai.com/api/accounts/oauth/token",
    revoke: "https://auth.openai.com/api/accounts/oauth/revoke",
    jwks: "https://auth.openai.com/.well-known/jwks.json",
};

/** 首次注册用的 client：不是要保存的 client，回调发回的才是。 */
export const DYNAMIC_CLIENT = "dynamic_agent_client";
/** 授予了它才算拿到订阅额度：只有合法的 ID 令牌不够。 */
export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const RESOURCE = "https://api.openai.com/v1";
const CALLBACK_PATH = "/auth/callback";
/** 回调先试的端口（OpenAI 文档的例子）；占用时用随机端口：协议、主机、路径不变即可。 */
const PREFERRED_PORT = 1455;
/** 用户在浏览器里登录的时限：过了就关掉回调、算失败。 */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
/** 刷新时这些码说明刷新令牌已经不能用了：要重新登录。其余失败（网络、5xx、429）是暂时的，凭据留着。 */
const DEAD_REFRESH = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);

/** 登录失败的原因：用户在 OpenAI 页上拒绝、没授予订阅额度、超时、其余（换令牌失败、ID 令牌不合格、注册不完整）。 */
export type LoginFailure = "denied" | "missing-scope" | "timeout" | "failed";
export type LoginOutcome =
    | {readonly ok: true; readonly credential: LoginCredential}
    | {readonly ok: false; readonly reason: LoginFailure | "cancelled"; readonly detail: string};

export interface LoginAttempt {
    /** 让用户在浏览器里打开的授权地址。 */
    readonly url: string;
    /** 回调到了并处理完、超时或取消后 resolve，从不 reject。之后回调服务器已关。 */
    readonly result: Promise<LoginOutcome>;
    cancel(): void;
}

export type RefreshOutcome =
    | {readonly ok: true; readonly credential: LoginCredential}
    | {readonly ok: false; readonly dead: boolean; readonly detail: string};

export interface ChatgptAuth {
    /**
     * 开回环回调、拼好授权地址。`previous` 是这家已有的登录行（要重新登录时）：有就用它的 client 与 ID 令牌提示，没有就是新注册。
     * 回调端口都开不了时 reject。
     */
    start(input: {readonly hostId: string; readonly previous: LoginCredential | null}): Promise<LoginAttempt>;
    refresh(credential: LoginCredential): Promise<RefreshOutcome>;
    /** 注销刷新令牌：确认注销（含令牌早已失效）为 true，网络或服务端错误重试后仍不成为 false。 */
    revoke(credential: LoginCredential): Promise<boolean>;
}

export interface ChatgptAuthOptions {
    /** 缺省 OpenAI 的；测试给假授权服务的。 */
    readonly endpoints?: ChatgptEndpoints;
    /** 首次注册时告诉 OpenAI 的应用名（`agent_name_hint`）。 */
    readonly appName: string;
    readonly now?: () => number;
    /** 网络出口（授权服务的请求经它）；缺省直连。浏览器打开的授权页不经它。 */
    readonly route?: NetworkRoute;
    readonly preferredPort?: number;
    readonly timeoutMs?: number;
    /** 注销重试前的等待（毫秒），按次数；缺省 0.5 秒、1.5 秒。 */
    readonly revokeBackoffMs?: readonly number[];
}

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
const random = (): string => base64url(randomBytes(32));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 服务商的错误正文里只取错误码（`error` 或 `error.code`）：描述文字可能回显请求里的东西。 */
function errorCodeOf(body: unknown): string | null {
    if (!isRecord(body)) return null;
    if (typeof body.error === "string") return body.error;
    if (isRecord(body.error) && typeof body.error.code === "string") return body.error.code;
    return null;
}

/** 回调页：浏览器里给用户看的一句话。应用名是宿主给的纯文字，转义后放进页面。 */
const escapeHtml = (value: string): string => value.replace(/[&<>"']/gu, (char) => `&#${String(char.charCodeAt(0))};`);
const page = (title: string, line: string): string => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui,sans-serif;margin:4rem auto;max-width:32rem;line-height:1.6"><h1 style="font-size:1.4rem">${title}</h1><p>${line}</p></body></html>`;

export function createChatgptAuth(options: ChatgptAuthOptions): ChatgptAuth {
    const endpoints = options.endpoints ?? OPENAI_ENDPOINTS;
    const app = escapeHtml(options.appName);
    const donePage = page("已登录 ChatGPT", `可以关掉这个页面，回到 ${app}。`);
    const failedPage = page("没有登录成功", `回到 ${app} 查看原因，可以重新登录。`);
    const now = options.now ?? Date.now;
    const route = options.route ?? (async () => ({ok: true as const, proxy: false as const}));

    /** 发给授权服务的请求：经网络出口，不跟随重定向，限时。 */
    const send = async (address: string, init: {method: "GET" | "POST"; form?: Record<string, string>}): Promise<Response> => {
        const url = new URL(address);
        const path = await route(url);
        if (!path.ok) throw new Error(`no network route to ${url.host}: ${path.code}`);
        return fetch(url, {
            method: init.method,
            ...(init.form === undefined ? {} : {headers: {"content-type": "application/x-www-form-urlencoded", accept: "application/json"}, body: new URLSearchParams(init.form)}),
            redirect: "manual",
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            // `proxy` 的类型声明里没有 `false`（Bun 1.4.3 起的按次直连）。
            proxy: path.proxy as string,
        });
    };
    const json = async (response: Response): Promise<unknown> => {
        try {
            return await response.json();
        } catch {
            return null;
        }
    };

    const verifyIdToken = async (idToken: string, clientId: string, nonce: string | null): Promise<{payload: Record<string, unknown>} | {detail: string}> => {
        try {
            const keys = await send(endpoints.jwks, {method: "GET"});
            if (!keys.ok) return {detail: `the signing keys could not be read (${String(keys.status)})`};
            const verified = await jwtVerify(idToken, createLocalJWKSet((await keys.json()) as Parameters<typeof createLocalJWKSet>[0]), {issuer: endpoints.issuer, audience: clientId, currentDate: new Date(now())});
            if (nonce !== null && verified.payload.nonce !== nonce) return {detail: "the ID token does not match this sign-in"};
            return {payload: verified.payload};
        } catch (error) {
            return {detail: `the ID token could not be verified (${error instanceof Error ? error.name : "error"})`};
        }
    };

    /** 换令牌之后：核对 scope、验 ID 令牌，得出登录行。失败时交回原因，不含令牌。 */
    const credentialFrom = async (body: unknown, clientId: string, hostId: string, nonce: string | null, previous: LoginCredential | null): Promise<LoginCredential | {failure: LoginFailure; detail: string}> => {
        if (!isRecord(body)) return {failure: "failed", detail: "the token response is not JSON"};
        const access = text(body.access_token);
        const refresh = text(body.refresh_token) ?? previous?.refresh;
        const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : null;
        if (access === undefined || refresh === undefined || expiresIn === null) return {failure: "failed", detail: "the token response is missing fields"};
        const scopes = typeof body.scope === "string" ? body.scope.split(/\s+/u).filter((item) => item !== "") : [...(previous?.scopes ?? [])];
        if (!scopes.includes(PLAN_SCOPE)) return {failure: "missing-scope", detail: "the sign-in did not grant ChatGPT plan usage"};
        const issuedIdToken = text(body.id_token);
        let idToken = previous?.idToken;
        let subject = previous?.subject;
        let email = previous?.email;
        if (issuedIdToken !== undefined) {
            const verified = await verifyIdToken(issuedIdToken, clientId, nonce);
            if ("payload" in verified) {
                idToken = issuedIdToken;
                subject = text(verified.payload.sub);
                email = text(verified.payload.email) ?? email;
            } else if (previous === null) {
                return {failure: "failed", detail: verified.detail};
            }
            // 刷新时服务端已经轮换了令牌、旧的作废：新 ID 令牌验不过（签名公钥一时读不到之类）
            // 就不用它，沿用上一次的账户信息，令牌照收，否则这次刷新拿到的令牌就丢了。
        } else if (nonce !== null) {
            return {failure: "failed", detail: "the token response has no ID token"};
        }
        if (subject === undefined) return {failure: "failed", detail: "the ID token has no subject"};
        if (previous !== null && previous.subject !== subject) return {failure: "failed", detail: "the refreshed token belongs to another account"};
        return {
            access, refresh, expires: now() + expiresIn * 1000, clientId, hostId, subject, scopes,
            ...(email === undefined ? {} : {email}),
            ...(idToken === undefined ? {} : {idToken}),
        };
    };

    const start: ChatgptAuth["start"] = async ({hostId, previous}) => {
        const verifier = random();
        const challenge = base64url(createHash("sha256").update(verifier).digest());
        const state = random();
        const nonce = random();
        const savedClient = previous?.clientId ?? null;
        let settle!: (outcome: LoginOutcome) => void;
        const result = new Promise<LoginOutcome>((resolve) => {
            settle = resolve;
        });
        let settled = false;
        let handling = false;
        let redirectUri = "";
        const handle = async (url: URL): Promise<LoginOutcome | null> => {
            // state 不符的请求不是这次登录的回调（别的页面、旧的回调），不结束这次登录。
            if (url.searchParams.get("state") !== state) return null;
            const iss = url.searchParams.get("iss");
            if (iss !== null && iss !== endpoints.issuer) return {ok: false, reason: "failed", detail: "the callback came from an unexpected issuer"};
            const error = url.searchParams.get("error");
            if (error !== null) return error === "access_denied" ? {ok: false, reason: "denied", detail: "the sign-in was declined"} : {ok: false, reason: "failed", detail: `the sign-in failed (${error.slice(0, 80)})`};
            const code = url.searchParams.get("code");
            if (code === null || code === "") return {ok: false, reason: "failed", detail: "the callback has no authorization code"};
            const issued = url.searchParams.get("client_id");
            // 新注册必须发回 client；重新登录时回调可以不带，带了却与保存的不同就不收。
            if (savedClient === null && (issued === null || issued === DYNAMIC_CLIENT)) return {ok: false, reason: "failed", detail: "the registration did not complete"};
            if (savedClient !== null && issued !== null && issued !== savedClient) return {ok: false, reason: "failed", detail: "the callback carries a different client"};
            const clientId = savedClient ?? issued!;
            let response: Response;
            try {
                response = await send(endpoints.token, {method: "POST", form: {grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri, resource: RESOURCE}});
            } catch (caught) {
                return {ok: false, reason: "failed", detail: `the token request failed (${caught instanceof Error ? caught.name : "error"})`};
            }
            const body = await json(response);
            if (!response.ok) return {ok: false, reason: "failed", detail: `the token request was refused (${String(response.status)}${errorCodeOf(body) === null ? "" : ` ${errorCodeOf(body)!.slice(0, 80)}`})`};
            const made = await credentialFrom(body, clientId, hostId, nonce, null);
            return "failure" in made ? {ok: false, reason: made.failure, detail: made.detail} : {ok: true, credential: made};
        };
        const serve = (port: number) => Bun.serve({
            hostname: "127.0.0.1",
            port,
            fetch: async (request) => {
                const url = new URL(request.url);
                if (url.pathname !== CALLBACK_PATH || request.method !== "GET" || settled || handling) return new Response("Not found", {status: 404});
                handling = true;
                let outcome: LoginOutcome | null;
                try {
                    outcome = await handle(url);
                } finally {
                    handling = false;
                }
                if (outcome === null) return new Response("Not found", {status: 404});
                if (settled) {
                    // 换令牌期间登录已超时或被取消：调用方不再收这份令牌，作废它，页面说没登上。
                    if (outcome.ok) void revoke(outcome.credential);
                    return new Response(failedPage, {status: 400, headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}});
                }
                finish(outcome);
                return new Response(outcome.ok ? donePage : failedPage, {status: outcome.ok ? 200 : 400, headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}});
            },
        });
        let server: ReturnType<typeof serve>;
        try {
            server = serve(options.preferredPort ?? PREFERRED_PORT);
        } catch {
            server = serve(0);
        }
        redirectUri = `http://127.0.0.1:${String(server.port)}${CALLBACK_PATH}`;
        const timer = setTimeout(() => finish({ok: false, reason: "timeout", detail: "the sign-in was not completed in time"}), options.timeoutMs ?? LOGIN_TIMEOUT_MS);
        function finish(outcome: LoginOutcome): void {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            // 回应这次回调的页面还要发出去：不强关在途连接。
            void server.stop(false);
            settle(outcome);
        }
        const query = new URLSearchParams({
            client_id: savedClient ?? DYNAMIC_CLIENT,
            ...(savedClient === null ? {agent_name_hint: options.appName} : {}),
            ext_agent_host_id: hostId,
            response_type: "code",
            redirect_uri: redirectUri,
            scope: SCOPES,
            resource: RESOURCE,
            state,
            nonce,
            code_challenge: challenge,
            code_challenge_method: "S256",
            ...(previous?.idToken === undefined ? {} : {id_token_hint: previous.idToken}),
            ...(previous?.email === undefined ? {} : {login_hint: previous.email}),
        });
        return {url: `${endpoints.authorize}?${query.toString()}`, result, cancel: () => finish({ok: false, reason: "cancelled", detail: "the sign-in was cancelled"})};
    };

    const refresh: ChatgptAuth["refresh"] = async (credential) => {
        let response: Response;
        try {
            response = await send(endpoints.token, {method: "POST", form: {grant_type: "refresh_token", client_id: credential.clientId, refresh_token: credential.refresh, resource: RESOURCE}});
        } catch (caught) {
            return {ok: false, dead: false, detail: `the refresh request failed (${caught instanceof Error ? caught.name : "error"})`};
        }
        const body = await json(response);
        if (!response.ok) {
            const code = errorCodeOf(body);
            return {ok: false, dead: code !== null && DEAD_REFRESH.has(code), detail: `the refresh was refused (${String(response.status)}${code === null ? "" : ` ${code.slice(0, 80)}`})`};
        }
        const made = await credentialFrom(body, credential.clientId, credential.hostId, null, credential);
        // 刷新回来的 scope 没有订阅额度了（用户在 ChatGPT 里收回了授权）：同样要重新登录。
        if ("failure" in made) return {ok: false, dead: made.failure === "missing-scope", detail: made.detail};
        return {ok: true, credential: made};
    };

    const revoke: ChatgptAuth["revoke"] = async (credential) => {
        if (credential.refresh === "") return true;
        const backoff = options.revokeBackoffMs ?? [500, 1500];
        for (let attempt = 0; ; attempt += 1) {
            try {
                const response = await send(endpoints.revoke, {method: "POST", form: {token: credential.refresh, token_type_hint: "refresh_token", client_id: credential.clientId}});
                await response.body?.cancel().catch(() => undefined);
                if (response.ok) return true;
                // 4xx 重试也不会变（client 不对之类）：不再试。
                if (response.status < 500) return false;
            } catch {
                // 网络失败：按退避重试。
            }
            const wait = backoff[attempt];
            if (wait === undefined) return false;
            await delay(wait);
        }
    };

    return {start, refresh, revoke};
}
