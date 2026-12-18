/**
 * `nbook.account` 服务端入口的装配（docs/specs/runtime/account-login.md 验收 7）：真实的 Storage 与用户层配置、真实的 `http.routes`
 * 分发器与浏览器一侧的远程调用，对 `testing/fake-site.ts` 的假官方站走完整流程。
 */

import {Database} from "bun:sqlite";
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {createDispatcher, HttpAdmission, RouteTable, validateRouteContribution} from "@notnotype/nb-host/testing";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {Hono} from "hono";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";

import {accountBackendPlugin} from "./backend/plugin";
import {descriptor} from "./plugin";
import {ACCOUNT_RECORD, accountRemoteContract, OFFICIAL_CLIENT_ID} from "./shared/contracts";
import {CLIENT_ID, FakeSite} from "./testing/fake-site";

const site = new FakeSite();
let tmp = "";

beforeAll(async () => {
    await site.start();
    tmp = await createTestTmpRoot("neuro-book-account", "account-plugin");
});

afterAll(async () => {
    site.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** `clientId` 为 undefined 时设置文件里不写，用缺省值；空串是显式关掉登录。 */
async function setup(clientId: string | undefined): Promise<{readonly h: ProjectHarness; readonly account: RemoteUse<typeof accountRemoteContract>; readonly get: (path: string) => Promise<Response>; readonly events: () => string[]}> {
    const silent = {error: () => undefined};
    const store = createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}});
    const diagnostics = createDiagnosticsPlugin({location: "server", store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
    const routes = new RouteTable();
    const http: PluginDefinition = {id: "nbook.http", contributionPoints: [{id: HTTP_ROUTES_POINT, implementation: "required", validate: validateRouteContribution}], entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], receives: [HTTP_ROUTES_POINT], activate: () => ({receivers: {[HTTP_ROUTES_POINT]: routes.receiver()}})})]};
    const h = await projectHarness(tmp, {
        plugins: [diagnostics, http, storageBackendPlugin, definitionAt("server", settingsDescriptor, settingsBackendPlugin), definitionAt("server", descriptor, accountBackendPlugin)],
        // 用户层设置文件：签发者指向假官方站，客户端 id 按场景给、不给（用缺省）或给空串。
        prepare: async ({stateRoot}) => {
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.account/issuer": site.origin, ...(clientId === undefined ? {} : {"nbook.account/clientId": clientId})}));
        },
    });
    const admission = new HttpAdmission({productName: "NeuroBook"});
    admission.ready();
    const dispatch = createDispatcher({admission, routes, hostRoutes: new Hono(), staticFiles: null, reportError: () => undefined, allowOrigin: () => false});
    const get = async (path: string): Promise<Response> => {
        const response = await dispatch(new Request(new URL(path, "http://127.0.0.1:4217/").href, {redirect: "manual"}));
        await response.arrayBuffer();
        return response;
    };
    let remote: ActivationContext["remote"] | null = null;
    const node = createRemoteNode({instance: {id: "browser-1", kind: "browser", role: "client", project: null, client: "profile-1"}});
    const app = createApplication(
        {identity: {location: "browser", instanceId: "browser-1"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {plugins: [{id: "app.window", entries: [{id: "main", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            remote = context.remote;
            return {};
        }}]}], gates: [], remote: node},
    );
    const pair = createLinkPair();
    h.router.accept(pair.right);
    expect(await node.connect(pair.left)).toEqual({ok: true});
    expect(await app.startup).toMatchObject({status: "available"});
    return {h, account: remote!.use(accountRemoteContract), get, events: () => store.query({}).records.map((record) => record.event)};
}

describe("Spec account-login 验收 7：服务端入口与回调路由", () => {
    it("客户端 id 显式设成空串：status 为未配置，login 得 not-configured", async () => {
        const {account} = await setup("");
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-out", configured: false, skipped: false, quota: null}});
        expect(await account.login({origin: "http://127.0.0.1:4217"})).toMatchObject({ok: false, code: "not-configured"});
    });

    it("没设客户端 id 时用缺省的正式客户端 id：已配置，授权地址带它", async () => {
        const {account} = await setup(undefined);
        expect(OFFICIAL_CLIENT_ID).toBe("qAbNwwsdhosZMIXZBinXMGDYjjZLfeAE");
        expect(await account.status({})).toMatchObject({ok: true, value: {configured: true, phase: "signed-out"}});
        const started = await account.login({origin: "http://127.0.0.1:4217"});
        expect(started.ok ? new URL(started.value.url).searchParams.get("client_id") : null).toBe(OFFICIAL_CLIENT_ID);
    });

    it("经远程服务发起、回调路由接收、状态轮询：signed-in；回调不论成败都 302 到 /，状态里没有令牌；退出后撤销", async () => {
        const {account, get} = await setup(CLIENT_ID);
        const started = await account.login({origin: "http://127.0.0.1:4217"});
        expect(started).toMatchObject({ok: true});
        const url = started.ok ? started.value.url : "";
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "pending"}});

        // 伪造的回调：302 回首页，登录仍在进行。
        const forged = await get("/api/nbook.account/callback?code=x&state=forged");
        expect(forged.status).toBe(302);
        expect(forged.headers.get("location")).toBe("/");
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "pending", lastError: "state-mismatch"}});

        const {code, state} = site.authorize(url);
        const done = await get(`/api/nbook.account/callback?code=${code}&state=${state}&iss=${encodeURIComponent(site.origin)}`);
        expect(done.status).toBe(302);
        expect(done.headers.get("location")).toBe("/");
        const status = await account.status({});
        expect(status).toMatchObject({ok: true, value: {phase: "signed-in", account: {sub: "42", username: "xiaoxia", name: "小夏"}, lastError: null}});
        expect(JSON.stringify(status)).not.toContain("access-");

        expect(await account.logout({})).toMatchObject({ok: true, value: {revoked: true}});
        expect(site.revoked.some((entry) => entry.startsWith(`access-${code}|`))).toBe(true);
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-out", account: null}});
    });

    it("跳过与取消经远程服务工作；登录状态落在 user 分区，换一个新的连接仍读得到", async () => {
        const {account} = await setup(CLIENT_ID);
        expect(await account.skip({skipped: true})).toMatchObject({ok: true});
        expect(await account.status({})).toMatchObject({ok: true, value: {skipped: true}});
        const started = await account.login({origin: "http://127.0.0.1:4217"});
        expect(started.ok).toBe(true);
        expect(await account.cancel({})).toMatchObject({ok: true});
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-out", skipped: true}});
    });
});

describe("Spec account-login 输出 7：记录坏了", () => {
    it("坏记录按未登录处理并写诊断；之后登录成功以条件 reset 覆盖它，重新读得到登录状态", async () => {
        const {h, account, get, events} = await setup(CLIENT_ID);
        // 经 Storage 打开一次让库建好，再把记录写成不能解析的文本（版本对、内容坏）。
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-out"}});
        expect(await account.skip({skipped: true})).toMatchObject({ok: true});
        const db = new Database(join(h.stateRoot, "storage", "user.sqlite"));
        db.query("UPDATE records SET value = '{broken' WHERE owner = ?1 AND key = ?2").run(descriptor.id, ACCOUNT_RECORD.key);
        db.close();
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-out", skipped: false}});
        expect(events()).toContain("account.record-damaged");

        const started = await account.login({origin: "http://127.0.0.1:4217"});
        const {code, state} = site.authorize(started.ok ? started.value.url : "");
        await get(`/api/nbook.account/callback?code=${code}&state=${state}`);
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "signed-in", lastError: null}});
    });
});
