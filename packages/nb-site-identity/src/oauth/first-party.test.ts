import {Database} from "bun:sqlite";
import {Value} from "typebox/value";
import {afterEach, describe, expect, it} from "bun:test";
import {
    CreateOAuthClientResponse,
    FirstPartySessionCheckResponse,
    FirstPartyUserStatusResponse,
    IDENTITY_API_PREFIX,
    IDENTITY_AUTH_PREFIX,
    IDENTITY_PATHS,
    OAuthClientItem,
} from "@notnotype/nb-site-identity-contract";

import {FIRST_PARTY_GRANT_TTL_MS} from "./first-party";
import {identityMigrations} from "../migrations";
import {TEST_SITE_URL, TEST_TERMS_VERSION} from "../testing/library";
import {createTestIdentity, type TestIdentity} from "../testing/module";
import {addOAuthUser, authorize, CONSENTED, TEST_REDIRECT_URI, userinfo, type TestClient} from "../testing/oauth";
function basicAuth(client: {readonly clientId: string; readonly clientSecret: string}): string {
    return `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`;
}

let identity: TestIdentity | undefined;

afterEach(async () => {
    if (identity !== undefined) {
        await identity.assembly.close();
        await identity.root.cleanup();
        identity = undefined;
    }
});

async function adminCookie(target: TestIdentity): Promise<string> {
    const id = await target.addUser("root", {role: "admin", password: "root-password-123", ...CONSENTED});
    return (await target.issue(id)).cookie;
}

function api(target: TestIdentity, cookie: string, method: string, path: string, body?: unknown): Promise<Response> {
    return target.fetch(path, {
        method,
        headers: {
            cookie,
            origin: TEST_SITE_URL,
            ...(body === undefined ? {} : {"content-type": "application/json"}),
        },
        ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    });
}

async function createClient(
    target: TestIdentity,
    cookie: string,
    overrides: Partial<{name: string; redirectUris: string[]; type: "confidential" | "public"; skipConsent: boolean; firstPartySessionIntrospect: boolean}> = {},
): Promise<CreateOAuthClientResponse> {
    const response = await api(target, cookie, "POST", IDENTITY_PATHS.adminOAuthClients, {
        name: "小说站",
        redirectUris: [TEST_REDIRECT_URI],
        type: "confidential",
        skipConsent: true,
        ...overrides,
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(Value.Check(CreateOAuthClientResponse, data)).toBe(true);
    return data as CreateOAuthClientResponse;
}

/** 经挂载层 `/api/auth/oauth2/token` 换码（走 `mount.ts` 的 `tokenEndpoint`，触发 `grant_id` 签发）。 */
function exchangeMounted(target: TestIdentity, client: TestClient, grant: {readonly code: string; readonly verifier: string}): Promise<Response> {
    const body = new URLSearchParams({
        grant_type: "authorization_code",
        code: grant.code,
        redirect_uri: TEST_REDIRECT_URI,
        code_verifier: grant.verifier,
    });
    return target.request(`${IDENTITY_AUTH_PREFIX}/oauth2/token`, {
        method: "POST",
        headers: {"content-type": "application/x-www-form-urlencoded", authorization: basicAuth(client)},
        body: body.toString(),
    });
}

async function exchangeGrant(target: TestIdentity, userCookie: string, client: TestClient): Promise<{readonly access_token: string; readonly grant_id: string}> {
    const authGrant = await authorize(target, userCookie, client);
    const response = await exchangeMounted(target, client, authGrant);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const json = (await response.json()) as {access_token: string; grant_id?: string};
    expect(typeof json.grant_id).toBe("string");
    return {access_token: json.access_token, grant_id: json.grant_id!};
}

function sessionCheckHttp(target: TestIdentity, authHeader: string | null, body: unknown): Promise<Response> {
    return target.fetch(IDENTITY_PATHS.oauthFirstPartySessionCheck, {
        method: "POST",
        headers: {
            ...(authHeader === null ? {} : {authorization: authHeader}),
            "content-type": "application/json",
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

function sessionRevokeHttp(target: TestIdentity, authHeader: string | null, body: unknown): Promise<Response> {
    return target.fetch(IDENTITY_PATHS.oauthFirstPartySessionRevoke, {
        method: "POST",
        headers: {
            ...(authHeader === null ? {} : {authorization: authHeader}),
            "content-type": "application/json",
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

function sessionCheckBridge(target: TestIdentity, authHeader: string | null, body: unknown): Promise<Response> {
    return target.assembly.firstPartyIdentity(
        new Request(`${TEST_SITE_URL}${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartySessionCheck}`, {
            method: "POST",
            headers: {
                ...(authHeader === null ? {} : {authorization: authHeader}),
                "content-type": "application/json",
            },
            body: JSON.stringify(body),
        }),
    );
}

describe("管理员配置 firstPartySessionIntrospect（输出 18）", () => {
    it("缺省为 false、与 skipConsent 彼此独立；公开客户端开启回 409 client_public；单改该字段 PATCH 正常", async () => {
        identity = await createTestIdentity("identity-fp-admin");
        const root = await adminCookie(identity);

        // 1. 缺省为 false，即使 skipConsent=true 也不隐式开启
        const normal = await createClient(identity, root, {skipConsent: true});
        expect(normal.client.skipConsent).toBe(true);
        expect(normal.client.firstPartySessionIntrospect).toBe(false);

        // 2. 机密客户端可显式开启且 skipConsent=false
        const firstParty = await createClient(identity, root, {skipConsent: false, firstPartySessionIntrospect: true});
        expect(firstParty.client.skipConsent).toBe(false);
        expect(firstParty.client.firstPartySessionIntrospect).toBe(true);

        // 3. 公开客户端创建或 PATCH 开启一律 409 client_public
        const badCreate = await api(identity, root, "POST", IDENTITY_PATHS.adminOAuthClients, {
            name: "公开应用",
            redirectUris: ["http://127.0.0.1:8123/cb"],
            type: "public",
            skipConsent: false,
            firstPartySessionIntrospect: true,
        });
        expect(badCreate.status).toBe(409);
        expect(await badCreate.json()).toEqual({error: {code: "client_public"}});

        const pub = await createClient(identity, root, {type: "public", redirectUris: ["http://127.0.0.1:8123/cb"], skipConsent: false});
        expect(pub.client.firstPartySessionIntrospect).toBe(false);
        const badPatch = await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${pub.client.clientId}`, {firstPartySessionIntrospect: true});
        expect(badPatch.status).toBe(409);
        expect(await badPatch.json()).toEqual({error: {code: "client_public"}});

        // 4. 仅改动 firstPartySessionIntrospect 的 PATCH（不改 oauthClient 业务列）必须成功并写审计
        const patched = await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${normal.client.clientId}`, {firstPartySessionIntrospect: true});
        expect(patched.status).toBe(200);
        const patchedItem = await patched.json();
        expect(Value.Check(OAuthClientItem, patchedItem)).toBe(true);
        expect((patchedItem as OAuthClientItem).firstPartySessionIntrospect).toBe(true);

        // 列表接口也带出该字段
        const listed = await api(identity, root, "GET", IDENTITY_PATHS.adminOAuthClients);
        expect(listed.status).toBe(200);
        const listJson = (await listed.json()) as {items: OAuthClientItem[]};
        expect(listJson.items.find((item) => item.clientId === normal.client.clientId)?.firstPartySessionIntrospect).toBe(true);
        expect(listJson.items.find((item) => item.clientId === pub.client.clientId)?.firstPartySessionIntrospect).toBe(false);
    });
});

describe("换码签发 grant_id 与并发撤权窗口（输出 18、B1）", () => {
    it("一方机密客户端换码返回 grant_id 且库内仅存哈希；非一方机密客户端与公开客户端不返回 grant_id", async () => {
        identity = await createTestIdentity("identity-fp-token");
        const root = await adminCookie(identity);
        const fpCreated = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const nonFpCreated = await createClient(identity, root, {skipConsent: true, firstPartySessionIntrospect: false});
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const {cookie} = await identity.issue(alice);

        const fpClient: TestClient = {clientId: fpCreated.client.clientId, clientSecret: fpCreated.clientSecret!};
        const nonFpClient: TestClient = {clientId: nonFpCreated.client.clientId, clientSecret: nonFpCreated.clientSecret!};

        const fpTokens = await exchangeGrant(identity, cookie, fpClient);
        // 库内不存明文 grant_id
        const rows = await identity.conn.read((tx) =>
            tx.query<{grant_hash: string; client_id: string; user_id: number}, []>(`SELECT grant_hash, client_id, user_id FROM identity_first_party_grant`).all(),
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]!.grant_hash).not.toBe(fpTokens.grant_id);
        expect(rows[0]!.client_id).toBe(fpClient.clientId);
        expect(rows[0]!.user_id).toBe(alice);

        // 非一方机密客户端（即便 skipConsent=true）换码不返回 grant_id
        const nonFpAuth = await authorize(identity, cookie, nonFpClient);
        const nonFpRes = await exchangeMounted(identity, nonFpClient, nonFpAuth);
        expect(nonFpRes.status).toBe(200);
        const nonFpJson = (await nonFpRes.json()) as Record<string, unknown>;
        expect("grant_id" in nonFpJson).toBe(false);
    });

    it("并发撤权（换码前读水位后、调库前发生用户级撤权）：拦下换码且不写 grant", async () => {
        let onBeforeExchange: (() => Promise<void>) | undefined;
        identity = await createTestIdentity("identity-fp-race-before", {
            overrides: {
                beforeTokenExchange: async () => {
                    if (onBeforeExchange !== undefined) await onBeforeExchange();
                },
            },
        });
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: created.client.clientId, clientSecret: created.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const {cookie} = await identity.issue(alice);
        const authGrant = await authorize(identity, cookie, client);

        // 在读水位之后、auth.handler 之前封禁用户
        onBeforeExchange = async () => {
            const res = await api(identity!, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/ban`);
            expect(res.status).toBe(200);
        };
        const res = await exchangeMounted(identity, client, authGrant);
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({error: "invalid_grant"});
        const grantCount = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n);
        expect(grantCount).toBe(0);
        // 被拒的换码也不进客户端的用户集：用户集只记真的拿到过凭证的人。
        expect(await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_subject`).get()!.n)).toBe(0);
    });

    it("并发撤权（库返回 200 后、写 grant 前发生用户级改密/封禁）：严格命中水位逻辑、回 {error: invalid_grant}、撤销刚发令牌且不写 grant（I1）", async () => {
        let onAfterExchange: (() => Promise<void>) | undefined;
        identity = await createTestIdentity("identity-fp-race-after-user", {
            overrides: {
                afterTokenExchange: async () => {
                    if (onAfterExchange !== undefined) await onAfterExchange();
                },
            },
        });
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: created.client.clientId, clientSecret: created.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", {password: "initial-pass-123", ...CONSENTED});
        const {cookie} = await identity.issue(alice);
        const authGrant = await authorize(identity, cookie, client);

        // 模拟“认领码并落库 access_token 后、签发 grant 前”发生用户级撤权（改密：用户未封禁、客户端仍启用，仅靠水位与撤令牌拦下）
        onAfterExchange = async () => {
            const res = await api(identity!, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/reset-password`);
            expect(res.status).toBe(200);
        };
        const res = await exchangeMounted(identity, client, authGrant);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({error: "invalid_grant"});
        const grantCount = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n);
        expect(grantCount).toBe(0);
        // 被拒的换码也不进客户端的用户集：用户集只记真的拿到过凭证的人。
        expect(await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_subject`).get()!.n)).toBe(0);
        const activeTokens = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM "oauthAccessToken" WHERE "revoked" IS NULL`).get()!.n);
        expect(activeTokens).toBe(0);
    });

    it("并发撤权（库返回 200 后、写 grant 前关闭一方能力）：回 400 invalid_grant、仅撤销刚发令牌且不写 grant", async () => {
        let onAfterExchange: (() => Promise<void>) | undefined;
        identity = await createTestIdentity("identity-fp-race-after-client", {
            overrides: {
                afterTokenExchange: async () => {
                    if (onAfterExchange !== undefined) await onAfterExchange();
                },
            },
        });
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: created.client.clientId, clientSecret: created.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const {cookie} = await identity.issue(alice);
        const authGrant = await authorize(identity, cookie, client);

        // 在库已签发 access_token、尚未写入 grant 的瞬间关闭客户端一方能力
        onAfterExchange = async () => {
            const res = await api(identity!, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${client.clientId}`, {firstPartySessionIntrospect: false});
            expect(res.status).toBe(200);
        };
        const res = await exchangeMounted(identity, client, authGrant);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({error: "invalid_grant"});
        const grantCount = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n);
        expect(grantCount).toBe(0);
        // 被拒的换码也不进客户端的用户集：用户集只记真的拿到过凭证的人。
        expect(await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_subject`).get()!.n)).toBe(0);
        const activeTokens = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM "oauthAccessToken" WHERE "revoked" IS NULL`).get()!.n);
        expect(activeTokens).toBe(0);
    });
});

describe("session-check / session-revoke 鉴权、Origin 豁免与函数桥等价性", () => {
    it("只豁免精确两个 POST 路径，无 Origin 的其它 /oauth/first-party/* 仍回 403 forbidden_origin；HTTP 与函数桥响应一致", async () => {
        identity = await createTestIdentity("identity-fp-auth");
        const root = await adminCookie(identity);
        const fpCreated = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const nonFpCreated = await createClient(identity, root, {firstPartySessionIntrospect: false});
        const pubCreated = await createClient(identity, root, {type: "public", redirectUris: ["http://127.0.0.1:8123/cb"], skipConsent: true});
        const disabledCreated = await createClient(identity, root, {firstPartySessionIntrospect: true});
        await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${disabledCreated.client.clientId}`, {disabled: true});

        const fpClient: TestClient = {clientId: fpCreated.client.clientId, clientSecret: fpCreated.clientSecret!};
        const nonFpClient: TestClient = {clientId: nonFpCreated.client.clientId, clientSecret: nonFpCreated.clientSecret!};
        const disabledClient: TestClient = {clientId: disabledCreated.client.clientId, clientSecret: disabledCreated.clientSecret!};

        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const {cookie} = await identity.issue(alice);
        const {grant_id: grantId} = await exchangeGrant(identity, cookie, fpClient);

        // 未知路径不豁免 requireSameOrigin
        const unknownNoOrigin = await identity.fetch("/oauth/first-party/unknown", {method: "POST", body: "{}"});
        expect(unknownNoOrigin.status).toBe(403);
        expect(await unknownNoOrigin.json()).toEqual({error: {code: "forbidden_origin"}});

        // 缺头、坏头、未知客户端、已停用客户端、密钥错误 → 401 invalid_credentials + WWW-Authenticate
        for (const badAuth of [
            null,
            "Bearer some-token",
            "Basic not-base64!!!",
            `Basic ${Buffer.from("unknown:secret").toString("base64")}`,
            basicAuth(disabledClient),
            basicAuth({clientId: fpClient.clientId, clientSecret: "wrong-secret"}),
        ]) {
            const res = await sessionCheckHttp(identity, badAuth, {grantId});
            expect(res.status).toBe(401);
            expect(res.headers.get("www-authenticate")).toContain("Basic");
            expect(res.headers.get("cache-control")).toBe("no-store");
            expect(await res.json()).toEqual({error: {code: "invalid_credentials"}});
        }

        // 公开客户端（空密钥或任意密钥）与未授予能力但密钥正确的机密客户端 → 403 forbidden
        for (const forbiddenAuth of [
            `Basic ${Buffer.from(`${pubCreated.client.clientId}:`).toString("base64")}`,
            `Basic ${Buffer.from(`${pubCreated.client.clientId}:ignored`).toString("base64")}`,
            basicAuth(nonFpClient),
        ]) {
            const res = await sessionCheckHttp(identity, forbiddenAuth, {grantId});
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({error: {code: "forbidden"}});
        }

        // 请求体带多余字段（如裸 userId）→ 400 validation_failed
        const badBody = await sessionCheckHttp(identity, basicAuth(fpClient), {grantId, userId: alice});
        expect(badBody.status).toBe(400);
        expect(await badBody.json()).toEqual({error: {code: "validation_failed", fields: ["userId"]}});

        // HTTP 与同进程函数桥结果完全一致
        const httpOk = await sessionCheckHttp(identity, basicAuth(fpClient), {grantId});
        const bridgeOk = await sessionCheckBridge(identity, basicAuth(fpClient), {grantId});
        expect(httpOk.status).toBe(200);
        expect(bridgeOk.status).toBe(200);
        expect(httpOk.headers.get("cache-control")).toBe("no-store");
        expect(bridgeOk.headers.get("cache-control")).toBe("no-store");
        const httpJson = await httpOk.json();
        const bridgeJson = await bridgeOk.json();
        expect(Value.Check(FirstPartySessionCheckResponse, httpJson)).toBe(true);
        expect(httpJson).toEqual({
            active: true,
            user: {id: alice, username: "alice", displayName: "alice", role: "user"},
        });
        expect(bridgeJson).toEqual(httpJson);
    });
});

describe("撤销矩阵、隔离与生命周期（输出 18、验收 23）", () => {
    it("单次登出与过期会话清理不撤销一方凭证；封禁→解封、改角色、改密、重设密码、结束全部会话、撤授权、关能力、换密钥均符合合同", async () => {
        identity = await createTestIdentity("identity-fp-matrix");
        const root = await adminCookie(identity);
        const fpA = await createClient(identity, root, {name: "小说站", firstPartySessionIntrospect: true});
        const fpB = await createClient(identity, root, {name: "集市", firstPartySessionIntrospect: true});
        const clientA: TestClient = {clientId: fpA.client.clientId, clientSecret: fpA.clientSecret!};
        const clientB: TestClient = {clientId: fpB.client.clientId, clientSecret: fpB.clientSecret!};

        const alice = await addOAuthUser(identity, "alice", {password: "initial-pass-123", ...CONSENTED});
        const session1 = await identity.issue(alice);
        const {grant_id: grantA1} = await exchangeGrant(identity, session1.cookie, clientA);

        // 1. 跨客户端隔离：B 查 A 的 grantId 得 revoked，B 撤 A 的 grantId 不影响 A
        const crossCheck = await sessionCheckHttp(identity, basicAuth(clientB), {grantId: grantA1});
        expect(await crossCheck.json()).toEqual({active: false, reason: "revoked"});
        const crossRevoke = await sessionRevokeHttp(identity, basicAuth(clientB), {grantId: grantA1});
        expect(crossRevoke.status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA), {grantId: grantA1})).json()).toMatchObject({active: true});

        // 2. 账号中心单次登出不撤销一方凭证
        const logoutRes = await api(identity, session1.cookie, "POST", IDENTITY_PATHS.logout);
        expect(logoutRes.status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA), {grantId: grantA1})).json()).toMatchObject({active: true});

        // 3. 换客户端密钥不撤销一方凭证；新密钥可用、旧密钥 401
        const rotateRes = await api(identity, root, "POST", `${IDENTITY_PATHS.adminOAuthClients}/${clientA.clientId}/rotate-secret`);
        expect(rotateRes.status).toBe(200);
        const rotatedSecret = ((await rotateRes.json()) as {clientSecret: string}).clientSecret;
        expect((await sessionCheckHttp(identity, basicAuth(clientA), {grantId: grantA1})).status).toBe(401);
        const clientA2: TestClient = {clientId: clientA.clientId, clientSecret: rotatedSecret};
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantA1})).json()).toMatchObject({active: true});

        // 4. 客户端登出主动撤销（幂等）
        expect((await sessionRevokeHttp(identity, basicAuth(clientA2), {grantId: grantA1})).status).toBe(200);
        expect((await sessionRevokeHttp(identity, basicAuth(clientA2), {grantId: grantA1})).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantA1})).json()).toEqual({active: false, reason: "revoked"});

        // 5. 封禁 → banned，解封 → 仍为 revoked（不能复活）
        const s2 = await identity.issue(alice);
        const {grant_id: grantBan} = await exchangeGrant(identity, s2.cookie, clientA2);
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/ban`)).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantBan})).json()).toEqual({active: false, reason: "banned"});
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/unban`)).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantBan})).json()).toEqual({active: false, reason: "revoked"});

        // 6. 改角色撤销一方凭证
        const s3 = await identity.issue(alice);
        const {grant_id: grantRole} = await exchangeGrant(identity, s3.cookie, clientA2);
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/role`, {role: "admin"})).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantRole})).json()).toEqual({active: false, reason: "revoked"});

        // 7. 自己改密撤销一方凭证
        const s4 = await identity.issue(alice);
        const {grant_id: grantPwd} = await exchangeGrant(identity, s4.cookie, clientA2);
        expect((await api(identity, s4.cookie, "POST", IDENTITY_PATHS.mePassword, {currentPassword: "initial-pass-123", newPassword: "second-pass-456"})).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantPwd})).json()).toEqual({active: false, reason: "revoked"});

        // 8. 管理员结束全部会话撤销一方凭证
        const s5 = await identity.issue(alice);
        const {grant_id: grantAll} = await exchangeGrant(identity, s5.cookie, clientA2);
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/revoke-sessions`)).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantAll})).json()).toEqual({active: false, reason: "revoked"});

        // 9. 用户撤销对该客户端的授权只撤销该客户端凭证，不影响另一个客户端
        const s6 = await identity.issue(alice);
        const {grant_id: grantOnA} = await exchangeGrant(identity, s6.cookie, clientA2);
        const {grant_id: grantOnB} = await exchangeGrant(identity, s6.cookie, clientB);
        expect((await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${clientA2.clientId}`, {skipConsent: false})).status).toBe(200);
        const consentNow = new Date(identity.clock.now()).toISOString();
        await identity.conn.write((tx) =>
            tx.query(`INSERT INTO "oauthConsent" ("clientId", "userId", "scopes", "createdAt", "updatedAt") VALUES (?, ?, '["openid"]', ?, ?)`).run(clientA2.clientId, alice, consentNow, consentNow),
        );
        const grantsList = (await (await api(identity, s6.cookie, "GET", IDENTITY_PATHS.meGrants)).json()) as {items: {id: number}[]};
        expect(grantsList.items).toHaveLength(1);
        expect((await api(identity, s6.cookie, "DELETE", `${IDENTITY_PATHS.meGrants}/${grantsList.items[0]!.id}`)).status).toBe(200);
        expect((await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${clientA2.clientId}`, {skipConsent: true})).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantOnA})).json()).toEqual({active: false, reason: "revoked"});
        expect(await (await sessionCheckHttp(identity, basicAuth(clientB), {grantId: grantOnB})).json()).toMatchObject({active: true});
        // 10. 关闭客户端一方能力吊销其凭证且不破坏普通 OAuth 访问令牌；重开后旧凭证仍 revoked
        const {access_token: tokenOnB, grant_id: grantOnB2} = await exchangeGrant(identity, s6.cookie, clientB);
        expect((await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${clientB.clientId}`, {firstPartySessionIntrospect: false})).status).toBe(200);
        expect((await sessionCheckHttp(identity, basicAuth(clientB), {grantId: grantOnB2})).status).toBe(403);
        expect((await userinfo(identity, tokenOnB)).status).toBe(200);
        expect((await api(identity, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${clientB.clientId}`, {firstPartySessionIntrospect: true})).status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientB), {grantId: grantOnB2})).json()).toEqual({active: false, reason: "revoked"});

        // 11. 14 天自然到期回 expired；超过 24 小时宽限期后清理任务回收
        const {grant_id: grantExpire} = await exchangeGrant(identity, s6.cookie, clientA2);
        identity.clock.advance(FIRST_PARTY_GRANT_TTL_MS - 1_000);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantExpire})).json()).toMatchObject({active: true});
        identity.clock.advance(1_000);
        expect(await (await sessionCheckHttp(identity, basicAuth(clientA2), {grantId: grantExpire})).json()).toEqual({active: false, reason: "expired"});
        identity.clock.advance(86_400_000);
        await identity.assembly.sessions.purge();
        const remaining = await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n);
        expect(remaining).toBe(0);
    });

    it("条款版本升级后检验回 consent_required，补交同意后同一凭证恢复 active: true", async () => {
        identity = await createTestIdentity("identity-fp-consent", {config: {termsVersion: TEST_TERMS_VERSION}});
        const root = await adminCookie(identity);
        const fp = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: fp.client.clientId, clientSecret: fp.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const {cookie} = await identity.issue(alice);
        const {grant_id: grantId} = await exchangeGrant(identity, cookie, client);
        const rootDir = identity.root;
        await identity.assembly.close();

        // 模拟条款升级后重启
        const nextVersion = "2027-01-01";
        identity = await createTestIdentity("identity-fp-consent-next", {root: rootDir, config: {termsVersion: nextVersion}});
        expect(await (await sessionCheckHttp(identity, basicAuth(client), {grantId})).json()).toEqual({active: false, reason: "consent_required"});

        // 补交新版同意后恢复 active: true
        const consentRes = await api(identity, cookie, "POST", IDENTITY_PATHS.meConsent, {termsVersion: nextVersion, overseasStorage: true});
        expect(consentRes.status).toBe(200);
        expect(await (await sessionCheckHttp(identity, basicAuth(client), {grantId})).json()).toEqual({
            active: true,
            user: {id: alice, username: "alice", displayName: "alice", role: "user"},
        });
    });

    it("gpt-6.2-sol #3/#14 回归：换码端点拒绝重复表单参数且不消耗授权码；备份副本清理在线会话与一方凭证", async () => {
        identity = await createTestIdentity("identity-fp-dup-and-backup", {config: {termsVersion: TEST_TERMS_VERSION}});
        const root = await adminCookie(identity);
        const fp = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: fp.client.clientId, clientSecret: fp.clientSecret!};
        const bob = await addOAuthUser(identity, "bob", CONSENTED);
        const {cookie} = await identity.issue(bob);

        // 1. 先走正常授权拿到一次性授权码（不直接调换码）
        const authGrant = await authorize(identity, cookie, client);

        // 2. 带重复 grant_type 发换码：网关直接拒收 invalid_request 且未消耗 code
        const dupBody = new URLSearchParams();
        dupBody.append("grant_type", "refresh_token");
        dupBody.append("grant_type", "authorization_code");
        dupBody.append("code", authGrant.code);
        dupBody.append("redirect_uri", TEST_REDIRECT_URI);
        dupBody.append("code_verifier", authGrant.verifier);
        const dupRes = await identity.request(`${IDENTITY_AUTH_PREFIX}/oauth2/token`, {
            method: "POST",
            headers: {"content-type": "application/x-www-form-urlencoded", authorization: basicAuth(client)},
            body: dupBody.toString(),
        });
        expect(dupRes.status).toBe(400);
        expect((await dupRes.json()) as {error: string}).toMatchObject({error: "invalid_request"});

        // 3. 同一 code 改用合法单值参数仍可正常换码并拿到 grant_id
        const okRes = await exchangeMounted(identity, client, authGrant);
        expect(okRes.status).toBe(200);
        const okJson = (await okRes.json()) as {grant_id?: string};
        expect(typeof okJson.grant_id).toBe("string");

        // 4. prepareIdentityBackupCopy 在副本库上清空在线会话与一方凭证，原库保持完好
        const {prepareIdentityBackupCopy} = await import("../index");
        const copyDb = new Database(":memory:");
        try {
            for (const m of identityMigrations) copyDb.exec(m.sql);
            copyDb.exec(`PRAGMA foreign_keys = ON;`);
            copyDb
                .query(
                    `INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, username) VALUES (1, 'bob', 'bob@example.com', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'bob')`,
                )
                .run();
            copyDb
                .query(
                    `INSERT INTO "session" (expiresAt, token, createdAt, updatedAt, userId) VALUES ('2026-12-31T00:00:00.000Z', 'tok1', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1)`,
                )
                .run();
            copyDb
                .query(
                    `INSERT INTO "verification" (identifier, value, expiresAt, createdAt, updatedAt) VALUES ('id1', 'val1', '2026-12-31T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
                )
                .run();
            prepareIdentityBackupCopy(copyDb);
            expect(copyDb.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM "session"`).get()!.n).toBe(0);
            expect(copyDb.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM "verification"`).get()!.n).toBe(0);
            expect(copyDb.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM "user"`).get()!.n).toBe(1);
        } finally {
            copyDb.close();
        }
    });
});

function userStatusHttp(target: TestIdentity, authHeader: string | null, body: unknown): Promise<Response> {
    return target.fetch(IDENTITY_PATHS.oauthFirstPartyUserStatus, {
        method: "POST",
        headers: {...(authHeader === null ? {} : {authorization: authHeader}), "content-type": "application/json"},
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

describe("user-status：一方客户端按用户 id 查本客户端用户的封禁位（输出 19、验收 24）", () => {
    it("只回本客户端经换码登录过的用户；凭证清理之后仍能问到封禁；解封回 false；回答按 id 升序、对每个请求的 id 回一项", async () => {
        identity = await createTestIdentity("identity-fp-user-status");
        const root = await adminCookie(identity);
        const market = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const other = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const marketClient: TestClient = {clientId: market.client.clientId, clientSecret: market.clientSecret!};
        const otherClient: TestClient = {clientId: other.client.clientId, clientSecret: other.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        const bob = await addOAuthUser(identity, "bob", CONSENTED);
        const carol = await addOAuthUser(identity, "carol", CONSENTED);
        const {grant_id: aliceGrant} = await exchangeGrant(identity, (await identity.issue(alice)).cookie, marketClient);
        await exchangeGrant(identity, (await identity.issue(bob)).cookie, marketClient);
        await exchangeGrant(identity, (await identity.issue(carol)).cookie, otherClient);

        const ask = async (client: TestClient, ids: number[]) => {
            const response = await userStatusHttp(identity!, basicAuth(client), {userIds: ids});
            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toBe("no-store");
            const json = await response.json();
            expect(Value.Check(FirstPartyUserStatusResponse, json)).toBe(true);
            return (json as FirstPartyUserStatusResponse).users;
        };

        // 范围：alice、bob 是 market 的用户；carol 只在 other；9999 不存在。后两种不可区分。
        expect(await ask(marketClient, [carol, 9999, bob, alice])).toEqual(
            [alice, bob, carol, 9999].sort((a, b) => a - b).map((id) => ({id, known: id === alice || id === bob, banned: false})),
        );
        expect(await ask(otherClient, [alice, carol])).toEqual([
            {id: alice, known: false, banned: false},
            {id: carol, known: true, banned: false},
        ]);

        // 封禁位：封了 alice，她在 market 里回 banned: true，其他客户端依旧看不到她。
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/ban`)).status).toBe(200);
        expect(await ask(marketClient, [alice, bob])).toEqual([
            {id: alice, known: true, banned: true},
            {id: bob, known: true, banned: false},
        ]);
        expect(await ask(otherClient, [alice])).toEqual([{id: alice, known: false, banned: false}]);

        // 核心场景：凭证过期、过宽限期并清掉之后，旧凭证问不出了（revoked），但用户集还在，封禁位照样问得到。
        identity.clock.advance(FIRST_PARTY_GRANT_TTL_MS + 2 * 86_400_000);
        await identity.assembly.sessions.purge();
        expect(await identity.conn.read((tx) => tx.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM identity_first_party_grant`).get()!.n)).toBe(0);
        expect(await (await sessionCheckHttp(identity, basicAuth(marketClient), {grantId: aliceGrant})).json()).toEqual({active: false, reason: "revoked"});
        expect(await ask(marketClient, [alice])).toEqual([{id: alice, known: true, banned: true}]);

        // 解封回 false。
        expect((await api(identity, root, "POST", `${IDENTITY_PATHS.adminUsers}/${alice}/unban`)).status).toBe(200);
        expect(await ask(marketClient, [alice])).toEqual([{id: alice, known: true, banned: false}]);
    });

    it("关闭再开启能力、客户端换密钥都不清用户集；banned 为 NULL 当作没封", async () => {
        identity = await createTestIdentity("identity-fp-user-status-subject");
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: created.client.clientId, clientSecret: created.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        await exchangeGrant(identity, (await identity.issue(alice)).cookie, client);
        const patch = (enabled: boolean) => api(identity!, root, "PATCH", `${IDENTITY_PATHS.adminOAuthClients}/${client.clientId}`, {firstPartySessionIntrospect: enabled});
        expect((await patch(false)).status).toBe(200);
        expect((await userStatusHttp(identity, basicAuth(client), {userIds: [alice]})).status).toBe(403);
        expect((await patch(true)).status).toBe(200);
        await identity.conn.write((tx) => tx.query(`UPDATE "user" SET "banned" = NULL WHERE "id" = ?`).run(alice));
        const response = await userStatusHttp(identity, basicAuth(client), {userIds: [alice]});
        expect(await response.json()).toEqual({users: [{id: alice, known: true, banned: false}]});
        const rotated = await api(identity, root, "POST", `${IDENTITY_PATHS.adminOAuthClients}/${client.clientId}/rotate-secret`);
        const newSecret = ((await rotated.json()) as {clientSecret: string}).clientSecret;
        expect((await userStatusHttp(identity, basicAuth(client), {userIds: [alice]})).status).toBe(401);
        expect(await (await userStatusHttp(identity, basicAuth({clientId: client.clientId, clientSecret: newSecret}), {userIds: [alice]})).json()).toEqual({
            users: [{id: alice, known: true, banned: false}],
        });
    });

    it("鉴权与校验：缺凭据与密钥错 401、公开客户端与没有能力的机密客户端 403、体不合规是校验错误；函数桥与 HTTP 同一处理链；无 Origin 豁免", async () => {
        identity = await createTestIdentity("identity-fp-user-status-auth");
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const plain = await createClient(identity, root, {firstPartySessionIntrospect: false});
        const pub = await createClient(identity, root, {type: "public", redirectUris: ["http://127.0.0.1:8123/cb"], skipConsent: false});
        const client = {clientId: created.client.clientId, clientSecret: created.clientSecret!};

        const missing = await userStatusHttp(identity, null, {userIds: [1]});
        expect(missing.status).toBe(401);
        expect(missing.headers.get("www-authenticate")).toContain("Basic");
        expect((await userStatusHttp(identity, basicAuth({...client, clientSecret: "wrong"}), {userIds: [1]})).status).toBe(401);
        expect((await userStatusHttp(identity, basicAuth({clientId: plain.client.clientId, clientSecret: plain.clientSecret!}), {userIds: [1]})).status).toBe(403);
        expect((await userStatusHttp(identity, `Basic ${Buffer.from(`${pub.client.clientId}:`).toString("base64")}`, {userIds: [1]})).status).toBe(403);
        for (const body of [{}, {userIds: []}, {userIds: [1, 1]}, {userIds: [1], grantId: "g"}, {userIds: Array.from({length: 101}, (_, i) => i + 1)}, "not json"]) {
            const response = await userStatusHttp(identity, basicAuth(client), body);
            expect(response.status).toBe(400);
        }
        const viaBridge = await identity.assembly.firstPartyIdentity(
            new Request(`${TEST_SITE_URL}${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartyUserStatus}`, {
                method: "POST",
                headers: {authorization: basicAuth(client), "content-type": "application/json"},
                body: JSON.stringify({userIds: [1]}),
            }),
        );
        expect(viaBridge.status).toBe(200);
        expect(await viaBridge.json()).toEqual({users: [{id: 1, known: false, banned: false}]});
    });
});

describe("迁移 0006 回填：已有凭证行里的用户进用户集", () => {
    it("回填只含 grant 里出现过的 (客户端, 用户) 对", async () => {
        identity = await createTestIdentity("identity-fp-subject-backfill");
        const root = await adminCookie(identity);
        const created = await createClient(identity, root, {firstPartySessionIntrospect: true});
        const client: TestClient = {clientId: created.client.clientId, clientSecret: created.clientSecret!};
        const alice = await addOAuthUser(identity, "alice", CONSENTED);
        await exchangeGrant(identity, (await identity.issue(alice)).cookie, client);
        await exchangeGrant(identity, (await identity.issue(alice)).cookie, client);
        const migration = identityMigrations.find((entry) => entry.id === "0006_first_party_subject")!;
        await identity.conn.write((tx) => {
            tx.query(`DELETE FROM identity_first_party_subject`).run();
            tx.query(migration.sql.slice(migration.sql.indexOf("INSERT OR IGNORE"))).run();
        });
        const rows = await identity.conn.read((tx) => tx.query<{client_id: string; user_id: number}, []>(`SELECT client_id, user_id FROM identity_first_party_subject`).all());
        expect(rows).toEqual([{client_id: client.clientId, user_id: alice}]);
    });
});
