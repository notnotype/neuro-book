/**
 * 主应用登录客户端（docs/specs/runtime/account-login.md 验收 1 到 6）：对一个真实监听本机端口的假官方站（`testing/fake-site.ts`，
 * id_token 用真实的 RS256 密钥签名）走完整的授权码加 PKCE 流程；存储是内存里的记录，时钟与随机源可控。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {AccountClient, LOGIN_TTL_MS} from "./backend/client";
import type {StoredAccount} from "./backend/client";
import {CLIENT_ID, FakeSite} from "./testing/fake-site";
import {CALLBACK_PATH, checkIssuer, parseDiscovery, pkceChallenge, redirectUriFor} from "./shared/oidc";

const site = new FakeSite();
beforeAll(() => site.start());
afterAll(() => site.stop());

interface Rig {
    readonly client: AccountClient;
    readonly store: {state: StoredAccount};
    readonly clock: {now: number};
    readonly diagnostics: string[];
    readonly settings: {issuer: string; clientId: string};
}

function rig(overrides: {issuer?: string; clientId?: string} = {}): Rig {
    const store = {state: {skipped: false, session: null} as StoredAccount};
    // 假官方站按真实时间签 id_token，客户端的时钟从“现在”起，之后手动推进。
    const clock = {now: Date.now()};
    const diagnostics: string[] = [];
    const settings = {issuer: overrides.issuer ?? site.origin, clientId: overrides.clientId ?? CLIENT_ID};
    let counter = 0;
    const client = new AccountClient({
        issuer: () => settings.issuer,
        clientId: () => settings.clientId,
        load: async () => store.state,
        save: async (state) => {
            store.state = state;
        },
        fetch: (input, init) => fetch(input, init),
        now: () => clock.now,
        // 每次取随机字节都不同：state、nonce、校验值互不相等。
        random: (bytes) => {
            counter += 1;
            return new Uint8Array(bytes).fill(counter);
        },
        record: (input) => void diagnostics.push(input.event),
    });
    return {client, store, clock, diagnostics, settings};
}

const ORIGIN = "http://localhost:4217";

async function startLogin(r: Rig, origin = ORIGIN): Promise<string> {
    const started = await r.client.login(origin);
    if (!started.ok) throw new Error(`登录没开始：${started.code}`);
    return started.url;
}

describe("Spec account-login 验收 1：授权请求", () => {
    it("授权地址带 S256 的 PKCE、state、nonce 与固定写成 127.0.0.1 的回调地址（端口取页面的）", async () => {
        const r = rig();
        const url = new URL(await startLogin(r));
        const query = url.searchParams;
        expect(url.origin + url.pathname).toBe(`${site.origin}/api/identity/auth/oauth2/authorize`);
        expect(Object.fromEntries(query)).toMatchObject({response_type: "code", client_id: CLIENT_ID, scope: "openid profile", code_challenge_method: "S256", redirect_uri: `http://127.0.0.1:4217${CALLBACK_PATH}`});
        expect(query.get("state")).not.toBe(query.get("nonce"));
        expect((await r.client.status()).phase).toBe("pending");
    });

    it("客户端 id 设成空串、签发者不合格、页面来源不是回环 http 地址时拒绝，什么也不发起", async () => {
        expect(await rig({clientId: ""}).client.login(ORIGIN)).toEqual({ok: false, code: "not-configured"});
        expect(await rig({issuer: "http://account.example.com"}).client.login(ORIGIN)).toEqual({ok: false, code: "invalid-issuer"});
        const r = rig();
        for (const origin of ["https://localhost:4217", "http://192.168.1.5:4217", "http://localhost", "not a url"]) expect(await r.client.login(origin)).toEqual({ok: false, code: "invalid-origin"});
        expect((await r.client.status()).phase).toBe("signed-out");
    });

    it("发现文档的 issuer 对不上、端点跨源时 discovery-failed", async () => {
        site.issuerOverride = "https://other.example";
        expect(await rig().client.login(ORIGIN)).toMatchObject({ok: false, code: "discovery-failed"});
        site.issuerOverride = null;
        site.crossOriginEndpoint = true;
        expect(await rig().client.login(ORIGIN)).toMatchObject({ok: false, code: "discovery-failed"});
        site.crossOriginEndpoint = false;
    });
});

describe("Spec account-login 验收 2、3：完整流程与会话", () => {
    it("授权码换令牌、验 id_token、取用户信息：signed-in，资料与过期时刻正确，没有额度信息，令牌落在记录里", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        await r.client.complete(new URLSearchParams({code, state, iss: site.origin}));

        expect(await r.client.status()).toEqual({phase: "signed-in", configured: true, skipped: false, account: {sub: "42", username: "xiaoxia", name: "小夏"}, expiresAt: r.clock.now + 3_600_000, lastError: null, quota: null});
        expect(r.store.state.session).toMatchObject({accessToken: `access-${code}`, issuer: site.origin, clientId: CLIENT_ID});
    });

    it("访问令牌到期后是 expired：保留资料、要求重新登录；换了签发者设置就当作没登录", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        await r.client.complete(new URLSearchParams({code, state}));
        r.clock.now += 3_600_001;
        expect(await r.client.status()).toMatchObject({phase: "expired", account: {name: "小夏"}});
        r.clock.now -= 3_600_001;
        r.settings.issuer = "https://other.example";
        expect(await r.client.status()).toMatchObject({phase: "signed-out", account: null});
    });

    it("重新启动（新的客户端对象、同一份记录）仍是登录状态；进行中的登录不落盘，重启后作废", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        await r.client.complete(new URLSearchParams({code, state}));
        const again = new AccountClient({issuer: () => site.origin, clientId: () => CLIENT_ID, load: async () => r.store.state, save: async () => undefined, fetch, now: () => r.clock.now, random: (n) => new Uint8Array(n), record: () => undefined});
        expect((await again.status()).phase).toBe("signed-in");
        await startLogin(r);
        expect((await new AccountClient({issuer: () => site.origin, clientId: () => CLIENT_ID, load: async () => ({skipped: false, session: null}), save: async () => undefined, fetch, now: () => r.clock.now, random: (n) => new Uint8Array(n), record: () => undefined}).status()).phase).toBe("signed-out");
    });
});

describe("Spec account-login 验收 4：回调的核对", () => {
    it("state 对不上的回调（伪造、重放）不打断进行中的登录，也不留下会话；对的那一次照常完成，用过的码不能再用", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        await r.client.complete(new URLSearchParams({code, state: "forged"}));
        expect(await r.client.status()).toMatchObject({phase: "pending", lastError: "state-mismatch"});
        await r.client.complete(new URLSearchParams({code, state}));
        expect(await r.client.status()).toMatchObject({phase: "signed-in", lastError: null});
        // 重放同一个回调：已经没有进行中的登录。
        await r.client.complete(new URLSearchParams({code, state}));
        expect((await r.client.status()).lastError).toBe("state-mismatch");
        expect((await r.client.status()).phase).toBe("signed-in");
    });

    it("登录超过 10 分钟没回来：回调被拒，状态回到 signed-out", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        r.clock.now += LOGIN_TTL_MS + 1;
        await r.client.complete(new URLSearchParams({code, state}));
        expect(await r.client.status()).toMatchObject({phase: "signed-out", lastError: "state-mismatch"});
    });

    it("用户在官方站拒绝授权、iss 与签发者不符、没有授权码：各有失败码，不存会话", async () => {
        for (const [params, expected] of [[{error: "access_denied"}, "access-denied"], [{iss: "https://evil.example", code: "x"}, "issuer-mismatch"], [{}, "authorization-failed"]] as const) {
            const r = rig();
            const {state} = site.authorize(await startLogin(r));
            await r.client.complete(new URLSearchParams({state, ...params}));
            expect(await r.client.status()).toMatchObject({phase: "signed-out", lastError: expected});
            expect(r.store.state.session).toBeNull();
        }
    });

    it("id_token 的 nonce、audience、issuer 不对，或用户信息的 sub 与它不一致：登录失败、不存会话", async () => {
        const cases: Array<[() => void, string]> = [
            [() => { site.idTokenNonceOverride = "other"; }, "nonce-mismatch"],
            [() => { site.idTokenAudience = "someone-else"; }, "id-token-invalid"],
            [() => { site.idTokenIssuerOverride = "https://evil.example"; }, "id-token-invalid"],
            [() => { site.userinfoSub = "43"; }, "subject-mismatch"],
        ];
        for (const [tamper, expected] of cases) {
            const r = rig();
            const {code, state} = site.authorize(await startLogin(r));
            tamper();
            await r.client.complete(new URLSearchParams({code, state}));
            site.idTokenNonceOverride = null;
            site.idTokenAudience = CLIENT_ID;
            site.idTokenIssuerOverride = null;
            site.userinfoSub = null;
            expect(await r.client.status()).toMatchObject({phase: "signed-out", lastError: expected});
            expect(r.store.state.session).toBeNull();
        }
    });

    it("令牌端点拒绝（码过期、校验值不对）：token-rejected，并写诊断", async () => {
        const r = rig();
        const {code, state} = site.authorize(await startLogin(r));
        site.tokenStatus = 400;
        await r.client.complete(new URLSearchParams({code, state}));
        site.tokenStatus = 200;
        expect(await r.client.status()).toMatchObject({phase: "signed-out", lastError: "token-rejected"});
        expect(r.diagnostics).toContain("account.login-failed");
    });
});

describe("Spec account-login 验收 5、6：退出与跳过", () => {
    it("退出：本地立即清掉，向官方站撤销访问令牌（带客户端 id）；撤销失败只记诊断，仍然是已退出", async () => {
        const ok = rig();
        const first = site.authorize(await startLogin(ok));
        await ok.client.complete(new URLSearchParams(first));
        expect(await ok.client.logout()).toEqual({revoked: true});
        expect(site.revoked).toContain(`access-${first.code}|${CLIENT_ID}`);
        expect(ok.store.state.session).toBeNull();
        expect((await ok.client.status()).phase).toBe("signed-out");

        const failing = rig();
        const second = site.authorize(await startLogin(failing));
        await failing.client.complete(new URLSearchParams(second));
        site.revokeStatus = 500;
        expect(await failing.client.logout()).toEqual({revoked: false});
        site.revokeStatus = 200;
        expect(failing.store.state.session).toBeNull();
        expect(failing.diagnostics).toContain("account.revoke-failed");
    });

    it("没登录时退出什么也不发给官方站", async () => {
        const r = rig();
        const before = site.requests.length;
        expect(await r.client.logout()).toEqual({revoked: false});
        expect(site.requests.length).toBe(before);
    });

    it("跳过会记下来、登录成功后清掉；退出不改变跳过标记", async () => {
        const r = rig();
        await r.client.skip(true);
        expect((await r.client.status()).skipped).toBe(true);
        const {code, state} = site.authorize(await startLogin(r));
        await r.client.complete(new URLSearchParams({code, state}));
        expect((await r.client.status()).skipped).toBe(false);
        await r.client.skip(true);
        await r.client.logout();
        expect(await r.client.status()).toMatchObject({skipped: true, phase: "signed-out"});
    });
});

describe("Spec account-login 输出 3：对官方站的请求有上限且不跟随重定向", () => {
    it("发现文档、令牌、公钥、用户信息、撤销的每次请求都带超时信号并拒绝重定向", async () => {
        const seen: Array<{readonly url: string; readonly redirect: string | undefined; readonly bounded: boolean}> = [];
        const store = {state: {skipped: false, session: null} as StoredAccount};
        let counter = 0;
        const client = new AccountClient({
            issuer: () => site.origin,
            clientId: () => CLIENT_ID,
            load: async () => store.state,
            save: async (state) => {
                store.state = state;
            },
            fetch: (input, init) => {
                seen.push({url: new URL(input).pathname, redirect: init?.redirect, bounded: init?.signal !== undefined && init.signal !== null});
                return fetch(input, init);
            },
            now: () => Date.now(),
            random: (bytes) => new Uint8Array(bytes).fill((counter += 1)),
            record: () => undefined,
        });
        const started = await client.login(ORIGIN);
        const {code, state} = site.authorize(started.ok ? started.url : "");
        await client.complete(new URLSearchParams({code, state}));
        await client.logout();
        expect(seen.map((entry) => entry.url)).toEqual(expect.arrayContaining(["/.well-known/openid-configuration", "/api/identity/auth/oauth2/token", "/api/identity/auth/jwks", "/api/identity/auth/oauth2/userinfo", "/api/identity/auth/oauth2/revoke"]));
        for (const entry of seen) expect({url: entry.url, redirect: entry.redirect, bounded: entry.bounded}).toEqual({url: entry.url, redirect: "error", bounded: true});
    });
});

describe("Spec account-login：纯函数", () => {
    it("签发者只许 https 或回环 http 的 origin", () => {
        expect(checkIssuer("https://account.neurobook.net")).toEqual({ok: true, issuer: "https://account.neurobook.net"});
        expect(checkIssuer("https://account.neurobook.net/")).toEqual({ok: true, issuer: "https://account.neurobook.net"});
        expect(checkIssuer("http://127.0.0.1:9000")).toEqual({ok: true, issuer: "http://127.0.0.1:9000"});
        for (const bad of ["http://account.neurobook.net", "https://account.neurobook.net/path", "https://a.net?x=1", "https://u:p@a.net", "ftp://a.net", ""]) expect(checkIssuer(bad)).toEqual({ok: false});
    });

    it("回调地址：回环 http 且有端口才给，一律写 127.0.0.1", () => {
        expect(redirectUriFor("http://127.0.0.1:4217")).toBe(`http://127.0.0.1:4217${CALLBACK_PATH}`);
        expect(redirectUriFor("http://[::1]:4217")).toBe(`http://127.0.0.1:4217${CALLBACK_PATH}`);
        expect(redirectUriFor("https://127.0.0.1:4217")).toBeNull();
        expect(redirectUriFor("http://example.com:4217")).toBeNull();
    });

    it("PKCE 校验值按 RFC 7636 的例子算", () => {
        expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    });

    it("发现文档缺 S256、缺端点都被拒", () => {
        expect(parseDiscovery({issuer: "https://a.net", code_challenge_methods_supported: ["plain"]}, "https://a.net")).toMatchObject({ok: false});
        expect(parseDiscovery("x", "https://a.net")).toMatchObject({ok: false});
    });
});
