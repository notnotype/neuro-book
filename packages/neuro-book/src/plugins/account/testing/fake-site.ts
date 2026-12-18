/**
 * 假官方站（`site.oauth-provider` 的发现文档、令牌、用户信息、公钥与撤销端点）：真实监听本机端口，id_token 用真实的 RS256 密钥签名。
 * 每个行为开关都能在测试里改，请求都记下来。只给测试用。
 */

import {createHash} from "node:crypto";

import {exportJWK, generateKeyPair, SignJWT} from "jose";
import type {JWK} from "jose";

export const CLIENT_ID = "neurobook-desktop";

export interface Issued {
    readonly challenge: string;
    readonly nonce: string;
    readonly redirectUri: string;
}

/** 假官方站：每个行为开关都能在测试里改，请求都记下来。 */
export class FakeSite {
    #server: ReturnType<typeof Bun.serve> | null = null;
    #key: CryptoKey | null = null;
    #jwk: JWK | null = null;
    readonly codes = new Map<string, Issued>();
    readonly revoked: string[] = [];
    readonly requests: string[] = [];
    issuerOverride: string | null = null;
    crossOriginEndpoint = false;
    idTokenAudience = CLIENT_ID;
    idTokenNonceOverride: string | null = null;
    idTokenIssuerOverride: string | null = null;
    userinfoSub: string | null = null;
    revokeStatus = 200;
    tokenStatus = 200;
    lifetimeSeconds = 3600;
    /** 为真时授权端点自己批准：浏览器打开授权地址就被带回回调地址（e2e 里真实的浏览器走完整流程用）。 */
    autoApprove = false;
    #counter = 0;

    get origin(): string {
        return `http://127.0.0.1:${String(this.#server!.port)}`;
    }

    async start(): Promise<void> {
        const pair = await generateKeyPair("RS256", {extractable: true});
        this.#key = pair.privateKey;
        this.#jwk = {...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig"};
        this.#server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: (request) => this.#handle(request)});
    }

    stop(): void {
        void this.#server?.stop(true);
    }

    /** 授权端点做的事：记下这次请求的挑战与 nonce，换出一个授权码。 */
    authorize(url: string): {readonly code: string; readonly state: string} {
        const query = new URL(url).searchParams;
        this.#counter += 1;
        const code = `code-${String(this.#counter)}`;
        this.codes.set(code, {challenge: query.get("code_challenge")!, nonce: query.get("nonce")!, redirectUri: query.get("redirect_uri")!});
        return {code, state: query.get("state")!};
    }

    async #handle(request: Request): Promise<Response> {
        const url = new URL(request.url);
        this.requests.push(`${request.method} ${url.pathname}`);
        const issuer = this.issuerOverride ?? this.origin;
        switch (url.pathname) {
            case "/.well-known/openid-configuration":
                return Response.json({
                    issuer,
                    authorization_endpoint: `${this.origin}/api/identity/auth/oauth2/authorize`,
                    token_endpoint: this.crossOriginEndpoint ? "https://evil.example/token" : `${this.origin}/api/identity/auth/oauth2/token`,
                    userinfo_endpoint: `${this.origin}/api/identity/auth/oauth2/userinfo`,
                    revocation_endpoint: `${this.origin}/api/identity/auth/oauth2/revoke`,
                    jwks_uri: `${this.origin}/api/identity/auth/jwks`,
                    code_challenge_methods_supported: ["S256"],
                });
            case "/api/identity/auth/jwks":
                return Response.json({keys: [this.#jwk]});
            case "/api/identity/auth/oauth2/authorize": {
                if (!this.autoApprove) return new Response(null, {status: 404});
                const approved = this.authorize(request.url);
                const back = new URL(this.codes.get(approved.code)!.redirectUri);
                back.searchParams.set("code", approved.code);
                back.searchParams.set("state", approved.state);
                return new Response(null, {status: 302, headers: {location: back.toString()}});
            }
            case "/api/identity/auth/oauth2/token": {
                if (this.tokenStatus !== 200) return Response.json({error: "invalid_grant"}, {status: this.tokenStatus});
                const form = new URLSearchParams(await request.text());
                const issued = this.codes.get(form.get("code") ?? "");
                const verifier = form.get("code_verifier") ?? "";
                if (issued === undefined || createHash("sha256").update(verifier).digest("base64url") !== issued.challenge || form.get("redirect_uri") !== issued.redirectUri || form.get("client_id") !== CLIENT_ID) {
                    return Response.json({error: "invalid_grant"}, {status: 400});
                }
                // 授权码只能换一次。
                this.codes.delete(form.get("code")!);
                const idToken = await new SignJWT({nonce: this.idTokenNonceOverride ?? issued.nonce})
                    .setProtectedHeader({alg: "RS256", kid: "k1"})
                    .setIssuer(this.idTokenIssuerOverride ?? issuer)
                    .setAudience(this.idTokenAudience)
                    .setSubject("42")
                    .setIssuedAt()
                    .setExpirationTime("1h")
                    .sign(this.#key!);
                return Response.json({token_type: "Bearer", access_token: `access-${form.get("code")!}`, expires_in: this.lifetimeSeconds, id_token: idToken});
            }
            case "/api/identity/auth/oauth2/userinfo":
                if (!request.headers.get("authorization")?.startsWith("Bearer access-")) return new Response(null, {status: 401});
                return Response.json({sub: this.userinfoSub ?? "42", preferred_username: "xiaoxia", name: "小夏"});
            case "/api/identity/auth/oauth2/revoke": {
                const form = new URLSearchParams(await request.text());
                if (this.revokeStatus === 200) this.revoked.push(`${form.get("token")!}|${form.get("client_id")!}`);
                return new Response(null, {status: this.revokeStatus});
            }
            default:
                return new Response(null, {status: 404});
        }
    }
}
