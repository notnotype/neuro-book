/**
 * 本机的假 ChatGPT：授权服务（授权、换令牌、刷新、注销、JWKS）加订阅通道（`/v1/models`、`/v1/responses`），照 OpenAI 给开源应用的
 * 登录文档的形状（w00075 t01 的 verification.md）。授权页不要人点：按 `mode` 直接 302 回应用的回环回调。
 *
 * 它按真实服务的规矩核对请求：PKCE、`redirect_uri` 前后一致、发回的 client、`resource`、刷新令牌轮换（用过的旧令牌作废）；令牌是每次
 * 现生成的随机串，测试据此断言令牌没有进诊断与快照。只给测试用。
 */

import {createHash, randomBytes} from "node:crypto";

import {exportJWK, generateKeyPair, SignJWT} from "jose";

import type {ChatgptEndpoints} from "../core/chatgpt-login";

/** 授权页怎么回：同意、拒绝、同意但没授予订阅额度、新注册却不发回 client、重新登录却发回另一个 client。 */
export type FakeAuthorizeMode = "approve" | "deny" | "no-plan" | "no-client" | "other-client";
/** 刷新怎么回：正常轮换、刷新令牌已失效（`invalid_grant`）、服务暂时不可用。 */
export type FakeRefreshMode = "ok" | "dead" | "down";

export interface FakeChatgpt {
    readonly endpoints: ChatgptEndpoints;
    /** 订阅通道的对话地址（带 `/v1`）。 */
    readonly apiBase: string;
    /** 现在有效的令牌（测试断言它们没有出现在诊断与快照里）。 */
    readonly tokens: () => {readonly access: string; readonly refresh: string; readonly idToken: string};
    /** 发出过的全部令牌（含已轮换掉的）。 */
    readonly issued: () => readonly string[];
    /** 收到的授权请求的查询参数。 */
    readonly authorizeRequests: ReadonlyArray<Readonly<Record<string, string>>>;
    readonly refreshCount: () => number;
    readonly revoked: ReadonlyArray<Readonly<Record<string, string>>>;
    /** 收到的对话请求：认证头、完整请求头与请求体。 */
    readonly responses: ReadonlyArray<{readonly authorization: string | null; readonly headers: Headers; readonly body: Record<string, unknown>}>;
    readonly modelListAuthorizations: ReadonlyArray<string | null>;
    /** `jwks: "down"`：签名公钥读不到（503），ID 令牌验不过。 */
    set(patch: {authorize?: FakeAuthorizeMode; refresh?: FakeRefreshMode; revoke?: "ok" | "down"; usageLimit?: boolean; expiresIn?: number; jwks?: "ok" | "down"}): void;
    /** 挂住下一次换令牌或刷新：`reached` 在请求到了时完成，`release` 之后才回应。 */
    holdToken(): {readonly reached: Promise<void>; readonly release: () => void};
    /** 服务端作废当前的访问令牌（用户在 ChatGPT 里断开了应用之类）：之后带它的请求得 401，刷新令牌仍有效。 */
    dropAccess(): void;
    /**
     * 像浏览器那样打开授权地址：取授权页的 302，再请求回环回调；交回回调页的状态码。`state` 给了就把回调里的换成它（模拟别处来的回调）。
     */
    browse(url: string, options?: {readonly state?: string}): Promise<number>;
    stop(): Promise<void>;
}

const ISSUED_CLIENT = "oaiapp_fake_issued_client_0001";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const token = (prefix: string): string => `${prefix}_${randomBytes(24).toString("base64url")}`;
const form = async (request: Request): Promise<Record<string, string>> => Object.fromEntries(new URLSearchParams(await request.text()));

export async function startFakeChatgpt(): Promise<FakeChatgpt> {
    const {privateKey, publicKey} = await generateKeyPair("RS256");
    const jwk = {...(await exportJWK(publicKey)), kid: "fake-1", alg: "RS256", use: "sig"};
    let issuer = "";
    let mode = {authorize: "approve" as FakeAuthorizeMode, refresh: "ok" as FakeRefreshMode, revoke: "ok" as "ok" | "down", usageLimit: false, expiresIn: 3600, jwks: "ok" as "ok" | "down"};
    let hold: {readonly arrive: () => void; readonly gate: Promise<void>} | null = null;
    const authorizeRequests: Array<Record<string, string>> = [];
    const revoked: Array<Record<string, string>> = [];
    const responses: Array<{authorization: string | null; headers: Headers; body: Record<string, unknown>}> = [];
    const modelListAuthorizations: Array<string | null> = [];
    const issued: string[] = [];
    let refreshes = 0;
    /** 待换的授权码：码 → 那次授权的参数。 */
    const codes = new Map<string, {readonly challenge: string; readonly redirectUri: string; readonly clientId: string; readonly nonce: string; readonly scope: string}>();
    let current = {access: "", refresh: "", idToken: "", clientId: ""};

    const issue = async (clientId: string, nonce: string | null, scope: string) => {
        const access = token("at");
        const refresh = token("rt");
        const idToken = await new SignJWT({email: "writer@example.com", ...(nonce === null ? {} : {nonce})})
            .setProtectedHeader({alg: "RS256", kid: "fake-1"}).setIssuer(issuer).setAudience(clientId).setSubject("user-fake-0001").setIssuedAt().setExpirationTime("1h").sign(privateKey);
        issued.push(access, refresh, idToken);
        current = {access, refresh, idToken, clientId};
        return Response.json({access_token: access, refresh_token: refresh, id_token: idToken, token_type: "Bearer", expires_in: mode.expiresIn, scope});
    };
    const event = (name: string, body: object): string => `event: ${name}\ndata: ${JSON.stringify({type: name, ...body})}\n\n`;

    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
            const url = new URL(request.url);
            switch (url.pathname) {
                case "/api/accounts/authorize": {
                    const query = Object.fromEntries(url.searchParams);
                    authorizeRequests.push(query);
                    const back = new URL(query.redirect_uri ?? "");
                    back.searchParams.set("state", query.state ?? "");
                    back.searchParams.set("iss", issuer);
                    if (mode.authorize === "deny") {
                        back.searchParams.set("error", "access_denied");
                        return Response.redirect(back.toString(), 302);
                    }
                    const code = token("code");
                    const fresh = query.client_id === "dynamic_agent_client";
                    const clientId = fresh ? ISSUED_CLIENT : query.client_id ?? "";
                    const scope = mode.authorize === "no-plan" ? (query.scope ?? "").split(" ").filter((item) => item !== PLAN_SCOPE).join(" ") : query.scope ?? "";
                    codes.set(code, {challenge: query.code_challenge ?? "", redirectUri: query.redirect_uri ?? "", clientId, nonce: query.nonce ?? "", scope});
                    back.searchParams.set("code", code);
                    back.searchParams.set("scope", scope);
                    if (fresh && mode.authorize !== "no-client") back.searchParams.set("client_id", clientId);
                    if (mode.authorize === "other-client") back.searchParams.set("client_id", "oaiapp_fake_other_client_0002");
                    return Response.redirect(back.toString(), 302);
                }
                case "/api/accounts/oauth/token": {
                    const body = await form(request);
                    if (hold !== null) {
                        const {arrive, gate} = hold;
                        hold = null;
                        arrive();
                        await gate;
                    }
                    if (body.resource !== "https://api.openai.com/v1") return Response.json({error: "invalid_target"}, {status: 400});
                    if (body.grant_type === "authorization_code") {
                        const grant = codes.get(body.code ?? "");
                        codes.delete(body.code ?? "");
                        const challenge = createHash("sha256").update(body.code_verifier ?? "").digest("base64url");
                        if (grant === undefined || grant.challenge !== challenge || grant.redirectUri !== body.redirect_uri || grant.clientId !== body.client_id) return Response.json({error: "invalid_grant"}, {status: 400});
                        return issue(grant.clientId, grant.nonce, grant.scope);
                    }
                    if (body.grant_type === "refresh_token") {
                        refreshes += 1;
                        if (mode.refresh === "down") return Response.json({error: "server_error"}, {status: 503});
                        if (mode.refresh === "dead" || body.refresh_token !== current.refresh || body.client_id !== current.clientId) return Response.json({error: "invalid_grant", error_description: `refresh token ${body.refresh_token ?? ""} is no longer valid`}, {status: 400});
                        return issue(current.clientId, null, `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`);
                    }
                    return Response.json({error: "unsupported_grant_type"}, {status: 400});
                }
                case "/api/accounts/oauth/revoke": {
                    revoked.push(await form(request));
                    return mode.revoke === "down" ? new Response("unavailable", {status: 503}) : new Response(null, {status: 200});
                }
                case "/.well-known/jwks.json":
                    return mode.jwks === "down" ? new Response("unavailable", {status: 503}) : Response.json({keys: [jwk]});
                case "/v1/models": {
                    const authorization = request.headers.get("authorization");
                    modelListAuthorizations.push(authorization);
                    if (authorization !== `Bearer ${current.access}`) return Response.json({error: {code: "invalid_token"}}, {status: 401});
                    return Response.json({models: [{slug: "gpt-5.2", display_name: "GPT-5.2", visibility: "list"}, {slug: "internal-preview", display_name: "Hidden", visibility: "hide"}]});
                }
                case "/v1/responses": {
                    const authorization = request.headers.get("authorization");
                    const body = (await request.json()) as Record<string, unknown>;
                    responses.push({authorization, headers: request.headers, body});
                    if (authorization !== `Bearer ${current.access}`) return Response.json({error: {code: "invalid_token", message: "token is not valid"}}, {status: 401});
                    if (mode.usageLimit) return Response.json({error: {code: "subscription_sharing_usage_limit_exceeded", type: "usage_limit", message: "You have reached your ChatGPT plan usage limit."}}, {status: 429});
                    const output = {id: "msg", type: "message", status: "completed", role: "assistant", content: [{type: "output_text", text: "好", annotations: []}]};
                    const started = {id: "r", object: "response", created_at: 0, status: "in_progress", model: String(body.model), output: []};
                    const stream = [
                        event("response.created", {sequence_number: 0, response: started}),
                        event("response.output_item.added", {sequence_number: 1, output_index: 0, item: {...output, status: "in_progress", content: []}}),
                        event("response.content_part.added", {sequence_number: 2, item_id: "msg", output_index: 0, content_index: 0, part: {type: "output_text", text: "", annotations: []}}),
                        event("response.output_text.delta", {sequence_number: 3, item_id: "msg", output_index: 0, content_index: 0, delta: "好"}),
                        event("response.output_item.done", {sequence_number: 4, output_index: 0, item: output}),
                        event("response.completed", {sequence_number: 5, response: {...started, status: "completed", output: [output], usage: {input_tokens: 3, output_tokens: 1, total_tokens: 4}}}),
                    ].join("");
                    return new Response(stream, {headers: {"content-type": "text/event-stream"}});
                }
                default:
                    return new Response("not found", {status: 404});
            }
        },
    });
    const origin = `http://127.0.0.1:${String(server.port)}`;
    issuer = origin;
    return {
        endpoints: {issuer, authorize: `${origin}/api/accounts/authorize`, token: `${origin}/api/accounts/oauth/token`, revoke: `${origin}/api/accounts/oauth/revoke`, jwks: `${origin}/.well-known/jwks.json`},
        apiBase: `${origin}/v1`,
        tokens: () => ({access: current.access, refresh: current.refresh, idToken: current.idToken}),
        issued: () => [...issued],
        authorizeRequests,
        refreshCount: () => refreshes,
        revoked,
        responses,
        modelListAuthorizations,
        set: (patch) => {
            mode = {...mode, ...patch};
        },
        holdToken: () => {
            let arrive!: () => void;
            let release!: () => void;
            const reached = new Promise<void>((resolve) => {
                arrive = resolve;
            });
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            hold = {arrive, gate};
            return {reached, release};
        },
        dropAccess: () => {
            current = {...current, access: token("at-dropped")};
        },
        browse: async (address, options = {}) => {
            const authorize = await fetch(address, {redirect: "manual"});
            const location = authorize.headers.get("location");
            if (location === null) return authorize.status;
            const callback = new URL(location);
            if (options.state !== undefined) callback.searchParams.set("state", options.state);
            const answered = await fetch(callback, {redirect: "manual"});
            await answered.text();
            return answered.status;
        },
        stop: () => server.stop(true),
    };
}
