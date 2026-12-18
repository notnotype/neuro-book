/**
 * 主应用登录（docs/specs/runtime/account-login.md）里不碰网络与盘的纯函数：签发者与回调地址的校验、PKCE、授权地址、
 * 发现文档的核对。网络与存储在 `backend/client.ts`。
 */

import {createHash} from "node:crypto";

/** 回调路径：挂在 `nbook.account` 的 `http.routes` 下（`/api/nbook.account/`）。 */
export const CALLBACK_PATH = "/api/nbook.account/callback";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** 签发者地址：只许 origin（不带路径、查询与片段），`https`；回环地址允许 `http`（本机的测试站）。通过时返回规范化的 origin。 */
export function checkIssuer(raw: string): {readonly ok: true; readonly issuer: string} | {readonly ok: false} {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return {ok: false};
    }
    const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
    if (!secure || url.username !== "" || url.password !== "" || url.pathname !== "/" || url.search !== "" || url.hash !== "") return {ok: false};
    return {ok: true, issuer: url.origin};
}

/**
 * 回调地址：官方站对公开客户端只比回环地址的主机与路径，不比端口（`site.oauth-provider` 的“回调地址”），而且
 * `localhost` 与 `127.0.0.1` 不算相等；所以统一写 `127.0.0.1`，端口取发起登录的页面所在的端口。
 * 页面的来源不是回环 `http` 地址时（经反向代理、局域网地址）拒绝：回调要回到这个服务端，官方站不会放行别的写法。
 */
export function redirectUriFor(origin: string): string | null {
    let url: URL;
    try {
        url = new URL(origin);
    } catch {
        return null;
    }
    if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname) || url.port === "") return null;
    return `http://127.0.0.1:${url.port}${CALLBACK_PATH}`;
}

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");

/** 随机字节转 base64url：`state`、`nonce` 与 PKCE 校验值都用它（32 字节，43 个字符）。 */
export const randomToken = (random: (bytes: number) => Uint8Array): string => base64url(random(32));

export function pkceChallenge(verifier: string): string {
    return createHash("sha256").update(verifier).digest("base64url");
}

export interface AuthorizationRequest {
    readonly authorizationEndpoint: string;
    readonly clientId: string;
    readonly redirectUri: string;
    readonly state: string;
    readonly nonce: string;
    readonly verifier: string;
}

/** 授权地址：授权码流程加 `S256` 的 PKCE，范围 `openid profile`；`prompt` 不写（要不要确认由官方站定）。 */
export function authorizationUrl(request: AuthorizationRequest): string {
    const url = new URL(request.authorizationEndpoint);
    url.search = new URLSearchParams({
        response_type: "code",
        client_id: request.clientId,
        redirect_uri: request.redirectUri,
        scope: "openid profile",
        state: request.state,
        nonce: request.nonce,
        code_challenge: pkceChallenge(request.verifier),
        code_challenge_method: "S256",
    }).toString();
    return url.href;
}

export interface Discovery {
    readonly issuer: string;
    readonly authorizationEndpoint: string;
    readonly tokenEndpoint: string;
    readonly userinfoEndpoint: string;
    readonly revocationEndpoint: string;
    readonly jwksUri: string;
}

/**
 * 发现文档的核对：`issuer` 与配置的签发者相同；用到的五个端点都是字符串地址，并且与签发者同源（文档被篡改或配置错时，
 * 不把授权码与令牌交给别的主机）；支持 `S256`。通过时返回要用的端点。
 */
export function parseDiscovery(document: unknown, issuer: string): {readonly ok: true; readonly discovery: Discovery} | {readonly ok: false; readonly detail: string} {
    if (typeof document !== "object" || document === null) return {ok: false, detail: "发现文档不是对象"};
    const doc = document as Record<string, unknown>;
    if (doc.issuer !== issuer) return {ok: false, detail: `发现文档的 issuer 是 ${String(doc.issuer)}，配置的是 ${issuer}`};
    const methods = doc.code_challenge_methods_supported;
    if (!Array.isArray(methods) || !methods.includes("S256")) return {ok: false, detail: "官方站没有声明支持 S256 的 PKCE"};
    const endpoint = (name: string): string | null => {
        const value = doc[name];
        if (typeof value !== "string") return null;
        try {
            return new URL(value).origin === issuer ? value : null;
        } catch {
            return null;
        }
    };
    const found = {
        authorizationEndpoint: endpoint("authorization_endpoint"),
        tokenEndpoint: endpoint("token_endpoint"),
        userinfoEndpoint: endpoint("userinfo_endpoint"),
        revocationEndpoint: endpoint("revocation_endpoint"),
        jwksUri: endpoint("jwks_uri"),
    };
    const bad = Object.entries(found).filter(([, value]) => value === null).map(([name]) => name);
    if (bad.length > 0) return {ok: false, detail: `发现文档缺少或有跨源的端点：${bad.join("、")}`};
    return {ok: true, discovery: {issuer, ...(found as Record<keyof typeof found, string>)}};
}
