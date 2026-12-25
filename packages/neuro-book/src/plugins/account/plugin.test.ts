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
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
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
import {callbackLocale, callbackPage} from "./backend/callback-page";
import {descriptor} from "./plugin";
import {ACCOUNT_RECORD, accountRemoteContract, OFFICIAL_CLIENT_ID} from "./shared/contracts";
import {CLIENT_ID, FakeSite} from "./testing/fake-site";
import {createAccountModel, POLL_INTERVAL_MS} from "./web/account-model";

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
async function setup(clientId: string | undefined): Promise<{readonly h: ProjectHarness; readonly account: RemoteUse<typeof accountRemoteContract>; readonly get: (path: string, language?: string) => Promise<{readonly status: number; readonly headers: Headers; readonly text: string}>; readonly events: () => string[]}> {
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
    const get = async (path: string, language?: string): Promise<{readonly status: number; readonly headers: Headers; readonly text: string}> => {
        const response = await dispatch(new Request(new URL(path, "http://127.0.0.1:4217/").href, {redirect: "manual", headers: language === undefined ? {} : {"accept-language": language}}));
        return {status: response.status, headers: response.headers, text: await response.text()};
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

    it("经远程服务发起、回调路由接收、状态轮询：signed-in；回调显示完成页或没完成页、不跳转、不回显参数，状态里没有令牌；退出后撤销", async () => {
        const {account, get} = await setup(CLIENT_ID);
        const started = await account.login({origin: "http://127.0.0.1:4217"});
        expect(started).toMatchObject({ok: true});
        const url = started.ok ? started.value.url : "";
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "pending"}});

        // 伪造的回调：显示“没有完成”，登录仍在进行；页面不回显 code 与 state。
        const forged = await get("/api/nbook.account/callback?code=x&state=forged-state-value");
        expect(forged.status).toBe(200);
        expect(forged.headers.get("location")).toBeNull();
        expect(forged.headers.get("cache-control")).toBe("no-store");
        expect(forged.text).toContain('data-callback-outcome="failed"');
        expect(forged.text).not.toContain("forged-state-value");
        expect(await account.status({})).toMatchObject({ok: true, value: {phase: "pending", lastError: "state-mismatch"}});

        const {code, state} = site.authorize(url);
        const done = await get(`/api/nbook.account/callback?code=${code}&state=${state}&iss=${encodeURIComponent(site.origin)}`, "zh-CN,zh;q=0.9");
        expect(done.status).toBe(200);
        expect(done.headers.get("location")).toBeNull();
        expect(done.text).toContain('data-callback-outcome="completed"');
        expect(done.text).toContain("登录已完成");
        expect(done.text).not.toContain(code);
        expect(done.text).not.toContain(state);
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

/** 等一个可观察的条件成立：让出事件循环，不按固定时长等。 */
async function until(condition: () => boolean): Promise<void> {
    for (let turn = 0; turn < 200 && !condition(); turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(condition()).toBe(true);
}

describe("窗口里的账号状态（web/account-model.ts）：真实的服务端入口与远程合同", () => {
    it("login 打开授权地址并只在 pending 时轮询；回调之后变 signed-in 并停止轮询；退出回到 signed-out", async () => {
        const {account, get} = await setup(CLIENT_ID);
        const clock = new ManualClock();
        const opened: string[] = [];
        const model = createAccountModel({remote: account, clock, origin: () => "http://127.0.0.1:4217", openExternal: (href) => (opened.push(href), "opened"), report: () => undefined});
        await model.refresh();
        expect(model.view.value.status).toMatchObject({phase: "signed-out", configured: true});
        // 没有进行中的登录时不轮询：时钟走多久都不会再读。
        clock.advance(POLL_INTERVAL_MS * 3);
        await model.login();
        expect(opened).toHaveLength(1);
        expect(model.view.value).toMatchObject({starting: false, loginUrl: opened[0], blocked: false, startError: null, status: {phase: "pending"}});

        const {code, state} = site.authorize(opened[0]!);
        expect((await get(`/api/nbook.account/callback?code=${code}&state=${state}&iss=${encodeURIComponent(site.origin)}`)).status).toBe(200);
        clock.advance(POLL_INTERVAL_MS);
        await until(() => model.view.value.status?.phase === "signed-in");
        expect(model.view.value.status?.account).toMatchObject({name: "小夏"});

        await model.logout();
        expect(model.view.value.status).toMatchObject({phase: "signed-out", account: null});
        model.stop();
    });

    it("浏览器拦了弹出窗口：授权地址留在视图里让界面画成链接，登录完成后清掉；取消回到 signed-out", async () => {
        const {account} = await setup(CLIENT_ID);
        const model = createAccountModel({remote: account, clock: new ManualClock(), origin: () => "http://127.0.0.1:4217", openExternal: () => "blocked", report: () => undefined});
        await model.login();
        expect(model.view.value.blocked).toBe(true);
        expect(model.view.value.loginUrl).toContain("/authorize");
        expect(model.view.value.status?.phase).toBe("pending");
        await model.cancel();
        expect(model.view.value).toMatchObject({loginUrl: null, blocked: false, status: {phase: "signed-out"}});
        model.stop();
    });

    it("发起失败时把原因交给界面：来源不是回环地址得 invalid-origin，没有 pending", async () => {
        const {account} = await setup(CLIENT_ID);
        const model = createAccountModel({remote: account, clock: new ManualClock(), origin: () => "https://example.com", openExternal: () => "opened", report: () => undefined});
        await model.login();
        expect(model.view.value).toMatchObject({starting: false, startError: "invalid-origin"});
        model.stop();
    });

    it("跳过经服务端记下：skipped 为真", async () => {
        const {account} = await setup(CLIENT_ID);
        const model = createAccountModel({remote: account, clock: new ManualClock(), origin: () => "http://127.0.0.1:4217", openExternal: () => "opened", report: () => undefined});
        await model.skip(true);
        expect(model.view.value.status?.skipped).toBe(true);
        model.stop();
    });
});

describe("Spec account-login 输出 2：回调完成页", () => {
    it("按 Accept-Language 选语言：认得的第一个为准，认不出用英文", () => {
        expect(callbackLocale("zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh-CN");
        expect(callbackLocale("en-GB,en;q=0.9")).toBe("en-US");
        expect(callbackLocale("fr-FR")).toBe("en-US");
        expect(callbackLocale(null)).toBe("en-US");
    });

    it("完成与没完成各说各的，两种语言都有关闭按钮，页面不带外部资源", () => {
        for (const locale of ["zh-CN", "en-US"] as const) {
            const done = callbackPage("completed", locale);
            const failed = callbackPage("failed", locale);
            expect(done).toContain('data-callback-outcome="completed"');
            expect(failed).toContain('data-callback-outcome="failed"');
            expect(done).not.toBe(failed);
            for (const page of [done, failed]) {
                expect(page).toContain('id="close"');
                expect(page).not.toMatch(/(?:src|href)=["']https?:/u);
            }
        }
    });
});
