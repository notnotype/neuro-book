/**
 * 一方派生会话检验与独立能力开关的黑盒合同（`docs/specs/site/oauth-provider.md` 输出 18、验收 23）：
 * 起真实的 `nb-site` 进程，只经 HTTP 与命令行说话，不碰数据库。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    FirstPartySessionCheckResponse,
    FirstPartyUserStatusResponse,
    IDENTITY_API_PREFIX,
    IDENTITY_PATHS,
    identityPath,
    type RegistrationCodeItem,
    type RotateSecretResponse,
} from "@notnotype/nb-site-identity-contract";

import {cookieJar, createAdmin, IDENTITY_SITE_ENV, identityRequest, login, type CookieJar} from "./testing/identity";
import {authorizationRequest, exchangeCode, registerOAuthClient, siteFetch, step, type RegisteredClient} from "./testing/oauth-client";
import {useSiteSandbox, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("nb-site-contract-tests oauth-first-party.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const TERMS_VERSION = "2026-11-20";
const NEXT_TERMS_VERSION = "2026-12-01";
const ADMIN_PASSWORD = "admin-FP-pw-83kQ";
const USER_PASSWORD = "writer-FP-pw-91mZ";
const USER_NEW_PASSWORD = "writer-FP-pw-27vR";

function basicAuthHeader(clientId: string, clientSecret: string): string {
    return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

async function firstPartyPost(processUrl: string, path: string, authHeader: string | null, body: unknown): Promise<{readonly status: number; readonly headers: Headers; readonly body: unknown}> {
    const response = await siteFetch(processUrl, `${IDENTITY_API_PREFIX}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(authHeader === null ? {} : {Authorization: authHeader}),
        },
        body: JSON.stringify(body),
    });
    return {status: response.status, headers: response.headers, body: JSON.parse(response.text)};
}

async function issueGrantId(processUrl: string, userJar: CookieJar, client: RegisteredClient): Promise<string> {
    const req = authorizationRequest(client);
    const s = await step(processUrl, userJar, req.url, client);
    if (s.kind !== "redirect-back") throw new Error(`expected redirect-back with code, got ${s.kind}`);
    const code = s.location.searchParams.get("code");
    if (code === null) throw new Error("redirect-back did not include code");
    const exchanged = await exchangeCode(processUrl, client, code, req.verifier);
    if (exchanged.status !== 200) throw new Error(`token exchange returned ${String(exchanged.status)}: ${exchanged.text}`);
    const json = JSON.parse(exchanged.text) as {grant_id?: unknown};
    if (typeof json.grant_id !== "string") throw new Error("first-party token exchange did not include grant_id");
    return json.grant_id;
}

describe("一方派生会话检验与独立能力边界（输出 18、验收 23）", () => {
    let dataDir: string;
    let site: SiteProcess;
    let adminJar: CookieJar;
    let userId: number;
    let fpClient: RegisteredClient;
    let secondFpClient: RegisteredClient;
    let skipConsentOnlyClient: RegisteredClient;
    let publicClient: RegisteredClient;

    beforeAll(async () => {
        dataDir = await sandbox.dataDir();
        await createAdmin(sandbox, dataDir, ["fpadmin"], ADMIN_PASSWORD);
        site = await sandbox.start({dataDir, env: {...IDENTITY_SITE_ENV, NB_SITE_IDENTITY_TERMS_VERSION: TERMS_VERSION}});
        await site.ready();

        adminJar = cookieJar();
        const adminLogin = await login(site.url, "fpadmin", ADMIN_PASSWORD, {jar: adminJar, from: "203.0.113.10"});
        if (adminLogin.status !== 200) throw new Error(`admin login failed: ${String(adminLogin.status)}`);
        const adminConsent = await identityRequest(site.url, IDENTITY_PATHS.meConsent, {
            method: "POST",
            jar: adminJar,
            from: "203.0.113.10",
            body: {termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        if (adminConsent.status !== 200) throw new Error(`admin consent failed: ${String(adminConsent.status)}`);

        // 注册一名普通用户
        const codeRes = await identityRequest(site.url, IDENTITY_PATHS.adminRegistrationCodes, {
            method: "POST",
            jar: adminJar,
            from: "203.0.113.10",
            body: {note: "fp-test", maxUses: 5},
        });
        const regCode = (codeRes.body as RegistrationCodeItem).code;
        const regJar = cookieJar();
        const regRes = await identityRequest(site.url, IDENTITY_PATHS.register, {
            method: "POST",
            jar: regJar,
            from: "203.0.113.11",
            body: {
                username: "fpwriter",
                email: "fpwriter@example.test",
                password: USER_PASSWORD,
                registrationCode: regCode,
                termsVersion: TERMS_VERSION,
                overseasStorage: true,
            },
        });
        if (regRes.status !== 200) throw new Error(`register failed: ${String(regRes.status)}`);
        userId = (regRes.body as {user: {id: number}}).user.id;

        // 登记四个客户端：一方 A、一方 B、仅 skipConsent=true 的普通机密客户端、公开客户端
        fpClient = await registerOAuthClient(site.url, adminJar, "203.0.113.10", {
            name: "小说站",
            redirectUris: ["https://novels.example/callback"],
            type: "confidential",
            skipConsent: true,
            firstPartySessionIntrospect: true,
        });
        secondFpClient = await registerOAuthClient(site.url, adminJar, "203.0.113.10", {
            name: "集市",
            redirectUris: ["https://market.example/callback"],
            type: "confidential",
            skipConsent: true,
            firstPartySessionIntrospect: true,
        });
        skipConsentOnlyClient = await registerOAuthClient(site.url, adminJar, "203.0.113.10", {
            name: "免确认普通客户端",
            redirectUris: ["https://other.example/callback"],
            type: "confidential",
            skipConsent: true,
        });
        publicClient = await registerOAuthClient(site.url, adminJar, "203.0.113.10", {
            name: "桌面应用",
            redirectUris: ["http://127.0.0.1:8123/callback"],
            type: "public",
            skipConsent: true,
        });
    }, SETUP_TIMEOUT_MS);

    it("独立能力边界：skipConsent=true 不授予一方检验；公开客户端不可开启且调用回 403；换码按能力发 grant_id", async () => {
        const userJar = cookieJar();
        expect((await login(site.url, "fpwriter", USER_PASSWORD, {jar: userJar, from: "203.0.113.20"})).status).toBe(200);

        // 普通免确认机密客户端换码不含 grant_id，且调 session-check 回 403 forbidden
        const reqNormal = authorizationRequest(skipConsentOnlyClient);
        const sNormal = await step(site.url, userJar, reqNormal.url, skipConsentOnlyClient);
        expect(sNormal.kind).toBe("redirect-back");
        const exchangedNormal = await exchangeCode(site.url, skipConsentOnlyClient, sNormal.location.searchParams.get("code")!, reqNormal.verifier);
        expect(exchangedNormal.status).toBe(200);
        expect("grant_id" in (JSON.parse(exchangedNormal.text) as Record<string, unknown>)).toBe(false);

        const forbiddenNormal = await firstPartyPost(
            site.url,
            IDENTITY_PATHS.oauthFirstPartySessionCheck,
            basicAuthHeader(skipConsentOnlyClient.clientId, skipConsentOnlyClient.clientSecret!),
            {grantId: "any"},
        );
        expect(forbiddenNormal.status).toBe(403);
        expect(forbiddenNormal.body).toEqual({error: {code: "forbidden"}});

        // 公开客户端开启能力被拒 409 client_public，调用 session-check 回 403 forbidden
        const patchPub = await identityRequest(site.url, identityPath.adminOAuthClient(publicClient.clientId), {
            method: "PATCH",
            jar: adminJar,
            from: "203.0.113.10",
            body: {firstPartySessionIntrospect: true},
        });
        expect(patchPub.status).toBe(409);
        expect(patchPub.body).toEqual({error: {code: "client_public"}});

        const forbiddenPub = await firstPartyPost(
            site.url,
            IDENTITY_PATHS.oauthFirstPartySessionCheck,
            basicAuthHeader(publicClient.clientId, ""),
            {grantId: "any"},
        );
        expect(forbiddenPub.status).toBe(403);
        expect(forbiddenPub.body).toEqual({error: {code: "forbidden"}});

        // 一方客户端换码成功并校验通过，跨客户端无法读取或撤销
        const grantId = await issueGrantId(site.url, userJar, fpClient);
        const checked = await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId});
        expect(checked.status).toBe(200);
        expect(checked.headers.get("cache-control")).toBe("no-store");
        expect(Value.Check(FirstPartySessionCheckResponse, checked.body)).toBe(true);
        expect(checked.body).toEqual({
            active: true,
            user: {id: userId, username: "fpwriter", displayName: "fpwriter", role: "user"},
        });

        const crossCheck = await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(secondFpClient.clientId, secondFpClient.clientSecret!), {grantId});
        expect(crossCheck.body).toEqual({active: false, reason: "revoked"});
        const crossRevoke = await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionRevoke, basicAuthHeader(secondFpClient.clientId, secondFpClient.clientSecret!), {grantId});
        expect(crossRevoke.status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId})).body).toMatchObject({active: true});

        // 账号中心退出单次会话不吊销一方 grantId
        expect((await identityRequest(site.url, IDENTITY_PATHS.logout, {method: "POST", jar: userJar, from: "203.0.113.20"})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId})).body).toMatchObject({active: true});

        // 客户端主动登出撤销（幂等）
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionRevoke, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionRevoke, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId})).body).toEqual({active: false, reason: "revoked"});
    });

    it("按用户查封禁位（输出 19、验收 24）：只认本客户端登录过的用户，不存在的与别的客户端的用户不可区分；鉴权失败与体不合规的回码", async () => {
        const userJar = cookieJar();
        expect((await login(site.url, "fpwriter", USER_PASSWORD, {jar: userJar, from: "203.0.113.21"})).status).toBe(200);
        await issueGrantId(site.url, userJar, fpClient);
        const ask = (client: RegisteredClient, userIds: number[]) =>
            firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartyUserStatus, basicAuthHeader(client.clientId, client.clientSecret!), {userIds});

        const own = await ask(fpClient, [999_999, userId]);
        expect(own.status).toBe(200);
        expect(own.headers.get("cache-control")).toBe("no-store");
        expect(Value.Check(FirstPartyUserStatusResponse, own.body)).toBe(true);
        expect(own.body).toEqual({
            users: [
                {id: userId, known: true, banned: false},
                {id: 999_999, known: false, banned: false},
            ],
        });
        // 另一个一方客户端没为这个用户换过码：看不到他，与不存在的 id 一样。
        expect((await ask(secondFpClient, [userId])).body).toEqual({users: [{id: userId, known: false, banned: false}]});

        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartyUserStatus, null, {userIds: [userId]})).status).toBe(401);
        expect((await ask(skipConsentOnlyClient, [userId])).status).toBe(403);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartyUserStatus, basicAuthHeader(publicClient.clientId, ""), {userIds: [userId]})).status).toBe(403);
        expect((await ask(fpClient, [])).status).toBe(400);
        expect((await ask(fpClient, [userId, userId])).status).toBe(400);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartyUserStatus, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {userIds: [userId], grantId: "g"})).status).toBe(400);
    });

    it("撤权传播、换密钥、停用客户端与条款升级（验收 23）", async () => {
        const loginAsWriter = async (password: string, ip: string): Promise<CookieJar> => {
            const jar = cookieJar();
            const res = await login(site.url, "fpwriter", password, {jar, from: ip});
            expect(res.status).toBe(200);
            return jar;
        };

        // 1. 自己改密撤销
        const jar1 = await loginAsWriter(USER_PASSWORD, "203.0.113.30");
        const gPwd = await issueGrantId(site.url, jar1, fpClient);
        expect(
            (
                await identityRequest(site.url, IDENTITY_PATHS.mePassword, {
                    method: "POST",
                    jar: jar1,
                    from: "203.0.113.30",
                    body: {currentPassword: USER_PASSWORD, newPassword: USER_NEW_PASSWORD},
                })
            ).status,
        ).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gPwd})).body).toEqual({
            active: false,
            reason: "revoked",
        });

        // 2. 管理员重置密码撤销
        const gReset = await issueGrantId(site.url, jar1, fpClient);
        const resetRes = await identityRequest(site.url, identityPath.adminUserAction(userId, "reset-password"), {
            method: "POST",
            jar: adminJar,
            from: "203.0.113.10",
        });
        expect(resetRes.status).toBe(200);
        const resetPassword = (resetRes.body as {password: string}).password;
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gReset})).body).toEqual({
            active: false,
            reason: "revoked",
        });

        // 3. 管理员结束全部会话撤销
        const jar2 = await loginAsWriter(resetPassword, "203.0.113.31");
        const gAll = await issueGrantId(site.url, jar2, fpClient);
        expect((await identityRequest(site.url, identityPath.adminUserAction(userId, "revoke-sessions"), {method: "POST", jar: adminJar, from: "203.0.113.10"})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gAll})).body).toEqual({
            active: false,
            reason: "revoked",
        });

        // 4. 改角色撤销
        const jar3 = await loginAsWriter(resetPassword, "203.0.113.32");
        const gRole = await issueGrantId(site.url, jar3, fpClient);
        expect(
            (await identityRequest(site.url, identityPath.adminUserAction(userId, "role"), {method: "POST", jar: adminJar, from: "203.0.113.10", body: {role: "admin"}})).status,
        ).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gRole})).body).toEqual({
            active: false,
            reason: "revoked",
        });
        // 还原普通用户角色
        expect(
            (await identityRequest(site.url, identityPath.adminUserAction(userId, "role"), {method: "POST", jar: adminJar, from: "203.0.113.10", body: {role: "user"}})).status,
        ).toBe(200);

        // 5. 封禁（banned）再解封（仍 revoked）
        const jar4 = await loginAsWriter(resetPassword, "203.0.113.33");
        const gBan = await issueGrantId(site.url, jar4, fpClient);
        expect((await identityRequest(site.url, identityPath.adminUserAction(userId, "ban"), {method: "POST", jar: adminJar, from: "203.0.113.10"})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gBan})).body).toEqual({
            active: false,
            reason: "banned",
        });
        expect((await identityRequest(site.url, identityPath.adminUserAction(userId, "unban"), {method: "POST", jar: adminJar, from: "203.0.113.10"})).status).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, fpClient.clientSecret!), {grantId: gBan})).body).toEqual({
            active: false,
            reason: "revoked",
        });

        // 6. 换密钥不吊销凭证：旧密钥 401，新密钥仍 active: true
        const jar5 = await loginAsWriter(resetPassword, "203.0.113.34");
        const gRotate = await issueGrantId(site.url, jar5, fpClient);
        const oldSecret = fpClient.clientSecret!;
        const rotated = await identityRequest(site.url, identityPath.adminOAuthClientRotate(fpClient.clientId), {method: "POST", jar: adminJar, from: "203.0.113.10"});
        expect(rotated.status).toBe(200);
        const newSecret = (rotated.body as RotateSecretResponse).clientSecret;
        fpClient = {...fpClient, clientSecret: newSecret};
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, oldSecret), {grantId: gRotate})).status).toBe(401);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, newSecret), {grantId: gRotate})).body).toMatchObject({active: true});

        // 7. 停用客户端立即失效，重新启用后旧凭证仍 revoked
        expect(
            (await identityRequest(site.url, identityPath.adminOAuthClient(fpClient.clientId), {method: "PATCH", jar: adminJar, from: "203.0.113.10", body: {disabled: true}})).status,
        ).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, newSecret), {grantId: gRotate})).status).toBe(401);
        expect(
            (await identityRequest(site.url, identityPath.adminOAuthClient(fpClient.clientId), {method: "PATCH", jar: adminJar, from: "203.0.113.10", body: {disabled: false}})).status,
        ).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, newSecret), {grantId: gRotate})).body).toEqual({
            active: false,
            reason: "revoked",
        });

        // 8. 提高条款版本重启：回 consent_required，补交同意后恢复 active: true
        const gTerms = await issueGrantId(site.url, jar5, fpClient);
        expect(await site.stop()).toBe(0);
        site = await sandbox.start({dataDir, env: {...IDENTITY_SITE_ENV, NB_SITE_IDENTITY_TERMS_VERSION: NEXT_TERMS_VERSION}});
        await site.ready();
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, newSecret), {grantId: gTerms})).body).toEqual({
            active: false,
            reason: "consent_required",
        });
        expect(
            (
                await identityRequest(site.url, IDENTITY_PATHS.meConsent, {
                    method: "POST",
                    jar: jar5,
                    from: "203.0.113.34",
                    body: {termsVersion: NEXT_TERMS_VERSION, overseasStorage: true},
                })
            ).status,
        ).toBe(200);
        expect((await firstPartyPost(site.url, IDENTITY_PATHS.oauthFirstPartySessionCheck, basicAuthHeader(fpClient.clientId, newSecret), {grantId: gTerms})).body).toMatchObject({
            active: true,
            user: {id: userId, username: "fpwriter", role: "user"},
        });
    }, SETUP_TIMEOUT_MS);
});
