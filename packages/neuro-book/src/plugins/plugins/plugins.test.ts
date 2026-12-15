/**
 * `nbook.plugins/registry` 经内核远程调用（docs/specs/runtime/plugin-install.md 输出 1–4 与失败码表）：真实的服务端
 * 运行实例与窗口运行实例经路由连起来，窗口里的插件只用合同。安装、启停与卸载的文件系统细节由
 * `src/plugin-platform/backend/plugins.test.ts` 覆盖，这里核对合同的输入输出与失败码到得了窗口。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {encodeFrameHeader} from "@notnotype/nb-plugin-format/package";
import type {PackageInfo} from "@notnotype/nb-plugin-format/package";
import {zipSync} from "fflate";
import {mkdir, readdir, readFile, realpath, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode, createRemoteRouter} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {createPluginInventory, pluginInventoryKey} from "nbook/plugin-platform/backend/inventory";
import {readMarketBans} from "nbook/plugin-platform/backend/markets/bans";
import {NO_INSTALLED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {FAKE_ATOM_TAGS, FakeGithub} from "nbook/plugin-platform/testing/fake-github";
import {FakeMarket, marketIndexDocument} from "nbook/plugin-platform/testing/fake-market";
import {publish} from "nbook/plugin-platform/testing/market-packages";
import {createPluginUploads, pluginUploadsKey} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {canUpdateWithoutConfirm} from "nbook/plugin-platform/shared/update-reminders";
import type {InstallPreview} from "nbook/plugin-platform/shared/types";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {clockKey, serverRestartKey, startupEnvKey} from "nbook/shared/host";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import {testTextPort} from "nbook/shared/testing/text-port";
import type {ServerRestart} from "nbook/shared/host";

import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {standaloneSettings} from "nbook/plugins/settings/testing/standalone";

import {descriptor} from "./plugin";
import {pluginsBackendPlugin} from "./backend/plugin";
import {noticesEntry} from "./web/notices";
import {pluginsCatalogs} from "./web/text";
import {PLUGINS_SECTION, pluginMarketsContract, pluginMarketsKey, pluginsRegistryContract} from "./shared/contracts";
import type {PluginMarketSearch} from "./shared/contracts";
import {PLUGIN_SOURCES_TEST_ENV} from "./shared/settings";

let tmp = "";
let cases = 0;
const apps: Application[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugins-contract", "nbook.plugins 的远程合同");
});

afterEach(async () => {
    for (const app of apps.splice(0).reverse()) expect(await app.stop()).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function silentDiagnostics(location: string, instanceId: string): PluginDefinition {
    const silent = {error: () => undefined};
    return createDiagnosticsPlugin({location, store: createDiagnosticsStore({identity: {location, instanceId}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
}

/** 宿主的立即重启（真实的装配在 `src/server/restart.test.ts`）：这里只核对合同方法与它的映射，所以记下被请求的 `force`。 */
function hostRestart(outcome: Awaited<ReturnType<ServerRestart["request"]>>, availability: Pick<ServerRestart, "available" | "unavailableReason"> = {available: true, unavailableReason: null}): {readonly restart: ServerRestart; readonly requests: boolean[]} {
    const requests: boolean[] = [];
    return {requests, restart: {...availability, request: ({force}) => {
        requests.push(force);
        return Promise.resolve(outcome);
    }}};
}

interface WorldOptions {
    /** 用户层设置文件（`<状态根>/settings.json`）的内容；缺省只关掉系统代理探测，让本机假 GitHub 直连。 */
    readonly userSettings?: Record<string, unknown>;
    /** 服务端的时钟；缺省是系统时钟。检查更新的节流与自动检查的时机要用手动时钟。 */
    readonly clock?: RuntimeClock;
    /** 启动环境变量（加在 `NBOOK_PLUGIN_SOURCES_TEST=1` 之上）：官方市场的地址从这里指到假市场。 */
    readonly env?: Record<string, string>;
    /** 服务端另装的插件（测试用来依赖 `nbook.plugins` 交出的服务）。 */
    readonly serverPlugins?: ReadonlyArray<PluginDefinition>;
}

/**
 * 服务端装 `nbook.plugins`，窗口里一个只用合同的插件；返回它的合同客户端与临时目录。服务端带真实的配置服务（读状态根的
 * 用户层设置文件）与网络出口：`stage` 经它们取镜像表与发请求；`NBOOK_PLUGIN_SOURCES_TEST=1` 让假 GitHub（回环地址）的应答地址可用。
 */
async function world(restart: ServerRestart = hostRestart({ok: true}).restart, options: WorldOptions = {}) {
    cases += 1;
    const base = join(tmp, `case-${String(cases)}`);
    await mkdir(join(base, "state"), {recursive: true});
    await writeFile(join(base, "state", "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", ...options.userSettings}));
    const standalone = standaloneSettings("server", base);
    // 能力在第一次被依赖时才建；测试要直接用它造上传，所以先建好、能力只交出这一份。
    const uploads = createPluginUploads({root: join(base, "state", "plugin-uploads"), clock: systemClock, record: () => undefined, packageExtension: NEUROBOOK_PROFILE.packageExtension});
    const hubNode = createRemoteNode({instance: {id: "hub", kind: "server", role: "hub", project: null, client: null}});
    const hub = createApplication(
        {identity: {location: "server", instanceId: "hub"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [...standalone.capabilities.filter((capability) => options.clock === undefined || capability.key !== clockKey), ...(options.clock === undefined ? [] : [{id: "host.clock", key: clockKey, create: () => options.clock!}]), {
                id: "host.startup-env",
                key: startupEnvKey,
                create: () => ({env: Object.freeze({[PLUGIN_SOURCES_TEST_ENV]: "1", ...options.env})}),
            }, {
                id: "host.plugin-inventory",
                key: pluginInventoryKey,
                create: () => createPluginInventory({root: join(base, "state", "plugins"), profile: NEUROBOOK_PROFILE, builtin: [{id: "nbook.plugins", version: "0.1.0"}], startup: NO_INSTALLED_PLUGINS, record: () => undefined, bans: () => readMarketBans(join(base, "state", "plugin-sources"), NEUROBOOK_PROFILE)}),
            }, {
                id: "host.server-restart",
                key: serverRestartKey,
                create: () => restart,
            }, {
                id: "host.plugin-uploads",
                key: pluginUploadsKey,
                create: () => uploads,
                release: (created: PluginUploads) => created.stop(),
            }],
            plugins: [silentDiagnostics("server", "hub"), ...standalone.plugins, definitionAt("server", networkDescriptor, networkBackendPlugin), definitionAt("server", descriptor, pluginsBackendPlugin), ...(options.serverPlugins ?? [])],
            gates: [],
            remote: hubNode,
        },
    );
    apps.push(hub);
    expect(await hub.startup).toMatchObject({status: "available", failures: []});
    const router = createRemoteRouter(hubNode, {bindProject: async () => ({ok: false, reason: "project-unavailable", message: "没有项目"})});

    /** 再开一个窗口（浏览器端的实例）：`extra` 是窗口里另装的插件；交回它的合同客户端。 */
    const openWindow = async (id: string, extra: ReadonlyArray<PluginDefinition> = []) => {
        const node = createRemoteNode({instance: {id, kind: "browser", role: "client", project: null, client: "profile-1"}});
        const pair = createLinkPair();
        router.accept(pair.right);
        expect(await node.connect(pair.left)).toEqual({ok: true});
        let captured: ActivationContext | null = null;
        const page: PluginDefinition = {id: `test.page-${id}`, entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            captured = context;
            return {};
        }}]};
        const window = createApplication(
            {identity: {location: "browser", instanceId: id, client: "profile-1"}, stopSignal: new AbortController().signal, emergency: () => undefined},
            {capabilities: [], plugins: [page, ...extra], gates: [], remote: node},
        );
        apps.push(window);
        expect(await window.startup).toMatchObject({status: "available"});
        const remote = (captured as unknown as ActivationContext).remote;
        return {registry: remote.use(pluginsRegistryContract), markets: remote.use(pluginMarketsContract), window};
    };
    const first = await openWindow("window-1");
    return {base, registry: first.registry, markets: first.markets, uploads, window: first.window, hub, openWindow};
}

/** 一个上传的文件夹：分帧的请求体交给上传暂存区，交回它的 id。 */
async function uploaded(uploads: PluginUploads, files: Record<string, string>): Promise<string> {
    const parts: Uint8Array[] = [];
    for (const [path, content] of Object.entries(files)) parts.push(encodeFrameHeader(path, new TextEncoder().encode(content).length), new TextEncoder().encode(content));
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
    }
    return (await uploads.receive(new Blob([bytes]).stream())).id;
}

/** 一个插件包（zip）的字节：根上是清单与文件。 */
function packageBytes(files: Record<string, string>): Uint8Array {
    return zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)])));
}

const MANIFEST = (name: string, version = "1.0.0") => JSON.stringify({publisher: "example", name, version, engines: {neurobook: ">=0.1.0"}});

describe("nbook.plugins/registry", () => {
    it("合同是 nbook.plugins/registry 版本 10：取得与更新的失败码含索引签名的两个", () => {
        expect(pluginsRegistryContract.id).toBe("nbook.plugins/registry");
        expect(pluginsRegistryContract.version).toBe(10);
        expect(Object.keys(pluginsRegistryContract.methods.stage.errors)).toEqual(expect.arrayContaining(["index-signature-invalid", "index-expired"]));
        expect(Object.keys(pluginsRegistryContract.methods)).toEqual(expect.arrayContaining(["notices", "ackNotice"]));
        expect(Object.keys(pluginsRegistryContract.events)).toContain("noticesChanged");
    });

    it("列表、安装、禁用、卸载经合同往返；内置插件标为内置", async () => {
        const {base, registry} = await world();
        const source = join(base, "hello");
        await mkdir(source, {recursive: true});
        await writeFile(join(source, "package.json"), JSON.stringify({publisher: "example", name: "hello", version: "1.0.0", engines: {neurobook: ">=0.1.0"}}));

        expect(await registry.list({})).toEqual({ok: true, value: {safeMode: false, restart: {available: true}, checkedAt: null, plugins: [{id: "nbook.plugins", version: "0.1.0", source: "builtin", state: "enabled", pending: [], notLoaded: null, displayName: null, description: null, problems: []}]}});
        expect(await registry.inspect({path: source})).toMatchObject({ok: true, value: {id: "example.hello", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: [], publisher: "example", origin: {kind: "local", file: false}}});
        expect(await registry.install({path: source})).toMatchObject({ok: true, value: {plugin: {id: "example.hello", pending: [{kind: "install"}]}}});
        expect(await registry.disable({id: "example.hello"})).toMatchObject({ok: true, value: {plugin: {state: "disabled", pending: [{kind: "install"}, {kind: "disable"}]}}});
        expect(await registry.uninstall({id: "example.hello"})).toMatchObject({ok: true, value: {plugin: {state: "uninstalling", pending: [{kind: "uninstall"}]}}});
    });

    it("上传的文件夹：预览不删它，安装成功后服务端删掉它；失效的上传（不存在、已安装用掉的）以 path-rejected 拒绝", async () => {
        const {base, registry, uploads} = await world();
        const id = await uploaded(uploads, {"package.json": JSON.stringify({publisher: "example", name: "dropped", version: "1.0.0", engines: {neurobook: ">=0.1.0"}}), "dist/index.js": "export {};\n"});
        const uploadsRoot = join(base, "state", "plugin-uploads");

        expect(await registry.inspect({upload: id})).toMatchObject({ok: true, value: {id: "example.dropped", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: [], origin: {kind: "local", path: null, file: false}}});
        expect(await readdir(uploadsRoot)).toEqual([id]);
        expect(await registry.install({upload: id})).toMatchObject({ok: true, value: {plugin: {id: "example.dropped", pending: [{kind: "install"}]}}});
        expect(await readdir(uploadsRoot)).toEqual([]);
        // 已装好的插件的文件在安装目录里，不是暂存目录；再用同一个 id 就是失效。
        expect(await registry.install({upload: id})).toMatchObject({ok: false, code: "path-rejected", detail: {detail: expect.stringContaining("失效")}});
        expect(await registry.inspect({upload: "00000000-0000-4000-8000-000000000000"})).toMatchObject({ok: false, code: "path-rejected"});
        expect(await registry.inspect({upload: "../plugins"})).toMatchObject({ok: false, code: "path-rejected"});
        // 路径与上传二者给一个：两个都给、都不给都是 path-rejected，不碰文件系统。
        expect(await registry.inspect({path: base, upload: id})).toMatchObject({ok: false, code: "path-rejected", detail: {detail: expect.stringContaining("其中一个")}});
        expect(await registry.install({})).toMatchObject({ok: false, code: "path-rejected"});
    });

    it("上传单个插件包：服务端解包后预览与安装，来源是“本地插件包、没有路径”；包不合格在上传时就被拒绝，不留暂存", async () => {
        const {base, registry, uploads} = await world();
        const uploadsRoot = join(base, "state", "plugin-uploads");
        const bytes = packageBytes({"package.json": MANIFEST("packed"), "dist/index.js": "export {};\n"});
        const received = await uploads.receive(new Blob([encodeFrameHeader("packed-1.0.0.nbook.zip", bytes.length), bytes]).stream());
        expect(received).toMatchObject({files: 2});

        expect(await registry.inspect({upload: received.id})).toMatchObject({ok: true, value: {id: "example.packed", relation: "install", origin: {kind: "local", path: null, file: true}}});
        expect(await registry.install({upload: received.id})).toMatchObject({ok: true, value: {plugin: {id: "example.packed", pending: [{kind: "install"}]}}});
        expect(await readdir(uploadsRoot)).toEqual([]);
        expect(JSON.parse(await readFile(join(base, "state", "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.packed": {origin: {kind: "local", path: null, file: true}}}});
        expect((await readdir(join(base, "state", "plugins", "example.packed", "1.0.0"))).sort()).toEqual(["dist", "package.json"]);

        const broken = packageBytes({"package.json": MANIFEST("broken"), "../escape.txt": "x"});
        await expect(uploads.receive(new Blob([encodeFrameHeader("broken.nbook.zip", broken.length), broken]).stream())).rejects.toMatchObject({code: "package-invalid"});
        expect(await readdir(uploadsRoot)).toEqual([]);
    });

    it("路径是 .nbook.zip：服务端解到暂存目录再预览与安装，来源记路径与“是包”；解包失败是 package-invalid，登记表不变；用完不留暂存", async () => {
        const {base, registry} = await world();
        const uploadsRoot = join(base, "state", "plugin-uploads");
        await mkdir(base, {recursive: true});
        const file = join(base, "packed-1.0.0.nbook.zip");
        await writeFile(file, packageBytes({"package.json": MANIFEST("packed")}));

        expect(await registry.inspect({path: file})).toMatchObject({ok: true, value: {id: "example.packed", relation: "install", origin: {kind: "local", path: await realpath(file), file: true}}});
        expect(await registry.install({path: file})).toMatchObject({ok: true, value: {plugin: {id: "example.packed"}}});
        expect(JSON.parse(await readFile(join(base, "state", "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.packed": {origin: {kind: "local", path: await realpath(file), file: true}}}});
        expect(await readdir(uploadsRoot)).toEqual([]);

        const garbage = join(base, "garbage.nbook.zip");
        await writeFile(garbage, "not a zip");
        expect(await registry.inspect({path: garbage})).toMatchObject({ok: false, code: "package-invalid", detail: {detail: expect.any(String)}});
        expect(await registry.install({path: garbage})).toMatchObject({ok: false, code: "package-invalid"});
        expect(await registry.install({path: join(base, "missing.nbook.zip")})).toMatchObject({ok: false, code: "path-rejected"});
        expect(await readdir(uploadsRoot)).toEqual([]);
    });

    it("发出安装之后立刻关掉窗口：服务端的安装照常做完，暂存的上传被删掉", async () => {
        const {base, registry, uploads, window} = await world();
        const id = await uploaded(uploads, {"package.json": JSON.stringify({publisher: "example", name: "closing", version: "1.0.0", engines: {neurobook: ">=0.1.0"}})});
        const uploadsRoot = join(base, "state", "plugin-uploads");
        // 服务端开始用这个上传（安装已经到了服务端）才关窗：关得更早，请求根本没发出去，测不到“发出之后”。
        const started = Promise.withResolvers<void>();
        const realUse = uploads.use.bind(uploads);
        uploads.use = ((id: string, fn: (directory: string) => Promise<unknown>) => {
            started.resolve();
            return realUse(id, fn);
        }) as PluginUploads["use"];
        void registry.install({upload: id}).catch(() => undefined);
        await started.promise;
        expect(await window.stop()).toMatchObject({status: "closed"});
        await waitUntil("暂存的上传被删掉", async () => (await readdir(uploadsRoot)).length === 0);
        // 安装确实做完了：安装目录里有它。
        expect(await readdir(join(base, "state", "plugins"))).toContain("example.closing");
    });

    it("上传的文件夹里的插件不合格：清单无效照常给 manifest-invalid 与逐条问题，安装失败后上传照样被删", async () => {
        const {base, registry, uploads} = await world();
        const id = await uploaded(uploads, {"package.json": JSON.stringify({publisher: "example", name: "Broken", version: "1.0.0", engines: {neurobook: ">=0.1.0"}})});
        expect(await registry.inspect({upload: id})).toMatchObject({ok: false, code: "manifest-invalid", detail: {problems: [expect.stringMatching(/^name：/u)]}});
        expect(await registry.install({upload: id})).toMatchObject({ok: false, code: "manifest-invalid"});
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
    });

    it("业务失败按失败码到达窗口：清单无效与目录无效带逐条问题，其余只带说明", async () => {
        const {base, registry} = await world();
        const source = join(base, "broken");
        await mkdir(source, {recursive: true});
        await writeFile(join(source, "package.json"), JSON.stringify({publisher: "example", name: "Broken", version: "1.0.0", engines: {neurobook: ">=0.1.0"}}));
        const catalogs = join(base, "catalogs");
        await mkdir(join(catalogs, "locales"), {recursive: true});
        await writeFile(join(catalogs, "package.json"), JSON.stringify({publisher: "example", name: "catalogs", version: "1.0.0", engines: {neurobook: ">=0.1.0"}, l10n: {source: "zh-CN", locales: ["zh-CN"]}}));
        await writeFile(join(catalogs, "locales", "zh-CN.json"), JSON.stringify({title: 1}));

        expect(await registry.install({path: source})).toMatchObject({ok: false, code: "manifest-invalid", detail: {problems: [expect.stringMatching(/^name：/u)]}});
        for (const result of [await registry.inspect({path: catalogs}), await registry.install({path: catalogs})]) {
            expect(result).toMatchObject({ok: false, code: "catalog-invalid", detail: {problems: [expect.stringMatching(/^locales\/zh-CN\.json：title：/u)]}});
        }
        expect(await registry.install({path: join(base, "nothing")})).toMatchObject({ok: false, code: "path-rejected", detail: {detail: expect.any(String)}});
        expect(await registry.enable({id: "nbook.plugins"})).toMatchObject({ok: false, code: "builtin-fixed"});
        expect(await registry.uninstall({id: "example.none"})).toMatchObject({ok: false, code: "not-installed"});
    });

    it("restart：列表带可不可重启与原因；请求转给宿主，force 原样传，受理时成功", async () => {
        const unsupervised = hostRestart({ok: false, code: "restart-unavailable"}, {available: false, unavailableReason: "not-supervised"});
        expect(await (await world(unsupervised.restart)).registry.list({})).toMatchObject({ok: true, value: {restart: {available: false, reason: "not-supervised"}}});
        const safe = hostRestart({ok: false, code: "restart-unavailable"}, {available: false, unavailableReason: "safe-mode"});
        expect(await (await world(safe.restart)).registry.list({})).toMatchObject({ok: true, value: {restart: {available: false, reason: "safe-mode"}}});

        const accepted = hostRestart({ok: true});
        const {registry} = await world(accepted.restart);
        expect(await registry.list({})).toMatchObject({ok: true, value: {restart: {available: true}}});
        expect(await registry.restart({force: false})).toEqual({ok: true, value: {}});
        expect(await registry.restart({force: true})).toEqual({ok: true, value: {}});
        expect(accepted.requests).toEqual([false, true]);
    });

    it("restart 的失败按失败码到达窗口：不可重启只带说明，有在跑的工作带工作清单", async () => {
        const refused = await (await world(hostRestart({ok: false, code: "restart-unavailable"}).restart)).registry.restart({force: false});
        expect(refused).toMatchObject({ok: false, code: "restart-unavailable", detail: {detail: expect.any(String)}});

        const work = {items: [{plugin: "example.writer", project: "book-1", text: "整理第三章"}], failed: [{plugin: null, project: "book-2"}]};
        const busy = await (await world(hostRestart({ok: false, code: "work-running", work}).restart)).registry.restart({force: false});
        expect(busy).toEqual({ok: false, code: "work-running", detail: {work}});
    });
});

/** 假 GitHub 上一个 Release 的包与包说明：包是真实的插件包（zip），包说明的 sha256 与大小按包算。 */
function release(version: string, overrides: Partial<PackageInfo> = {}, files: Record<string, string> = {}): {readonly info: PackageInfo; readonly bytes: Uint8Array} {
    const bytes = packageBytes({"package.json": MANIFEST("stage-demo", version), ...files});
    return {
        bytes,
        info: {
            schema: NEUROBOOK_PROFILE.packageSchema,
            id: "example.stage-demo",
            version,
            engines: {neurobook: ">=0.1.0"},
            contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
            file: `example.stage-demo-${version}${NEUROBOOK_PROFILE.packageExtension}`,
            size: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            ...overrides,
        },
    };
}

describe("nbook.plugins/registry 的 stage（plugin-sources 输出 3 到 13）", () => {
    const [newest, middle, oldest] = FAKE_ATOM_TAGS as unknown as [string, string, string];
    let github: FakeGithub;
    beforeAll(() => {
        github = new FakeGithub("vuejs/core", NEUROBOOK_PROFILE.packageInfoFile);
    });
    afterAll(() => {
        github.stop();
    });
    beforeEach(() => {
        github.releases = new Map();
        github.requests = [];
        github.gate = null;
    });

    /** 镜像表只写在用户层设置文件里，把 github.com 指到假服务。 */
    /** 官方站已上线（档案的 live 为 true）：不接它会去连真实地址，所以指到假站上一个没有索引的路径，等于官方市场取不到。 */
    const withMirror = (): WorldOptions => ({userSettings: {"nbook.plugins/mirrors": github.mirrors}, env: {[NEUROBOOK_PROFILE.officialMarket.urlEnv]: `${github.origin}/no-official-market.json`}});
    const put = (tag: string, version: string, overrides: Partial<PackageInfo> = {}): void => {
        const made = release(version, overrides);
        github.releases.set(tag, made);
    };
    const registryJson = async (base: string) => JSON.parse(await readFile(join(base, "state", "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, {origin: unknown; pinned: boolean}>};

    it("三个 Release（最新的不兼容）：装上最新兼容的，预览带 GitHub 来源，装后登记表记来源且不固定；列表带 origin 与 pinned", async () => {
        const {base, registry} = await world(undefined, withMirror());
        put(newest, "1.2.0", {engines: {neurobook: "^99.0.0"}});
        put(middle, "1.1.0");
        put(oldest, "1.0.0");

        const staged = await registry.stage({source: "vuejs/core"});
        expect(staged).toMatchObject({ok: true, value: {origin: {kind: "github", repo: "vuejs/core", tag: middle}}});
        // 不在 toMatchObject 里用 expect.any 去匹配要接着用的值：它会把收到的对象里那个字段替换成匹配器。
        const upload = (staged as {value: {upload: string}}).value.upload;
        expect(typeof upload).toBe("string");
        expect(await registry.inspect({upload})).toMatchObject({ok: true, value: {id: "example.stage-demo", version: "1.1.0", relation: "install", origin: {kind: "github", repo: "vuejs/core", tag: middle}, originFrom: null}});
        expect(await registry.install({upload})).toMatchObject({ok: true, value: {plugin: {id: "example.stage-demo", origin: {kind: "github", tag: middle}, pinned: false}}});
        expect(await registryJson(base)).toMatchObject({plugins: {"example.stage-demo": {origin: {kind: "github", repo: "vuejs/core", tag: middle}, pinned: false}}});
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
        expect(await registry.list({})).toMatchObject({ok: true, value: {plugins: expect.arrayContaining([expect.objectContaining({id: "example.stage-demo", pinned: false, origin: expect.objectContaining({kind: "github"})})])}});
        // 内置插件没有来源与固定。
        const listed = await registry.list({});
        expect(listed.ok && listed.value.plugins.find((item) => item.source === "builtin")).not.toHaveProperty("origin");
    });

    it("@版本装上即固定；粘贴的 Release 页面地址按其中的标签原样取（标签与版本不一致也行），同样固定", async () => {
        const {base, registry} = await world(undefined, withMirror());
        put("v1.0.0", "1.0.0");
        const pinned = await registry.stage({source: "github:vuejs/core@1.0.0"});
        expect(pinned).toMatchObject({ok: true, value: {origin: {kind: "github", tag: "v1.0.0"}}});
        expect(await registry.install({upload: (pinned as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {plugin: {pinned: true}}});
        expect((await registryJson(base)).plugins["example.stage-demo"]).toMatchObject({pinned: true, origin: {tag: "v1.0.0"}});

        put("release-2025", "1.1.0");
        const page = await registry.stage({source: "https://github.com/vuejs/core/releases/tag/release-2025"});
        expect(page).toMatchObject({ok: true, value: {origin: {kind: "github", tag: "release-2025"}}});
        expect(await registry.inspect({upload: (page as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {version: "1.1.0", relation: "upgrade", installed: "1.0.0", originFrom: {kind: "github", tag: "v1.0.0"}}});
    });

    it("获取中取消：中止请求、暂存区里不留文件；取消之后服务端还能继续暂存", async () => {
        const {base, registry} = await world(undefined, withMirror());
        put(newest, "1.0.0");
        const gate = Promise.withResolvers<void>();
        github.gate = gate.promise;
        const abort = new AbortController();
        const pending = registry.stage({source: "vuejs/core"}, {signal: abort.signal});
        await waitUntil("包的下载请求到了假服务", () => github.requests.some((item) => item.path.includes("/releases/download/") && item.path.endsWith(".nbook.zip")));
        abort.abort();
        await pending.catch(() => undefined);
        gate.resolve();
        await waitUntil("暂存区里没有文件", async () => (await readdir(join(base, "state", "plugin-uploads"))).length === 0);

        github.gate = null;
        expect(await registry.stage({source: "vuejs/core"})).toMatchObject({ok: true});
    });

    it("失败按码到达窗口：认不出的写法与带凭据的地址 source-invalid、没有市场可找 source-not-found；没有兼容版本 no-compatible-version；sha256 不符不留暂存", async () => {
        const {base, registry, markets} = await world(undefined, withMirror());
        for (const source of ["???", "https://user:token@github.com/vuejs/core"]) {
            expect(await registry.stage({source})).toMatchObject({ok: false, code: "source-invalid", detail: {detail: expect.any(String)}});
        }
        // 只写 id 是市场写法；官方市场停用、也没有添加第三方市场时没有地方可找。
        expect(await markets.setOfficialEnabled({enabled: false})).toEqual({ok: true, value: {}});
        expect(await registry.stage({source: "example.stage-demo"})).toMatchObject({ok: false, code: "source-not-found", detail: {detail: expect.stringContaining("没有可用的插件市场")}});

        put(newest, "2.0.0", {engines: {neurobook: "^99.0.0"}});
        expect(await registry.stage({source: "vuejs/core"})).toMatchObject({ok: false, code: "no-compatible-version", detail: {detail: expect.stringContaining("2.0.0")}});
        expect(await registry.stage({source: "vuejs/no-such-repo"})).toMatchObject({ok: false, code: "source-not-found"});

        github.releases.set("v1.0.0", {...release("1.0.0"), info: {...release("1.0.0").info, sha256: "0".repeat(64)}});
        expect(await registry.stage({source: "vuejs/core@1.0.0"})).toMatchObject({ok: false, code: "checksum-mismatch"});
        // 包说明与包对不上（sha256 与大小都是别的包的、清单里是另一个版本）：整包不合格。
        const swapped = release("1.3.0");
        const other = release("1.4.0");
        github.releases.set("v1.3.0", {info: {...swapped.info, size: other.bytes.length, sha256: createHash("sha256").update(other.bytes).digest("hex")}, bytes: other.bytes});
        expect(await registry.stage({source: "vuejs/core@1.3.0"})).toMatchObject({ok: false, code: "package-invalid"});
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
    });

    it("包说明与包里的清单对不上（O-6）：id 不符、版本不符各自整包 package-invalid，暂存区不留目录；对得上的照常暂存", async () => {
        const {base, registry} = await world(undefined, withMirror());
        // 包说明里的 sha256、大小都是这个包的（核对得过），只有 id 或版本与包里清单写的不同；`@版本` 与包说明自己写的版本一致才选得中。
        const mismatches: ReadonlyArray<{readonly tag: string; readonly packaged: string; readonly overrides: Partial<PackageInfo>; readonly detail: string}> = [
            {tag: "v1.0.0", packaged: "1.0.0", overrides: {id: "example.other-demo"}, detail: "example.other-demo@1.0.0，包里的清单是 example.stage-demo@1.0.0"},
            {tag: "v1.1.1", packaged: "1.1.0", overrides: {version: "1.1.1"}, detail: "example.stage-demo@1.1.1，包里的清单是 example.stage-demo@1.1.0"},
        ];
        for (const {tag, packaged, overrides, detail} of mismatches) {
            const made = release(packaged);
            // 包说明里的文件名要与它自己的 id、版本对上，否则这个 Release 在读包说明时就被当作没有包说明跳过（source-not-found），到不了解包。
            const info = {...made.info, ...overrides};
            github.releases.set(tag, {...made, info: {...info, file: `${info.id}-${info.version}${NEUROBOOK_PROFILE.packageExtension}`}});
            expect(await registry.stage({source: `vuejs/core@${tag.slice(1)}`})).toMatchObject({ok: false, code: "package-invalid", detail: {detail: expect.stringContaining(detail)}});
            expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
        }

        put("v1.2.0", "1.2.0");
        expect(await registry.stage({source: "vuejs/core@1.2.0"})).toMatchObject({ok: true});
    });

    it("服务端停止（S-2）：进行中的暂存下载被中止，停止不等下载自然结束，暂存区里不留目录", async () => {
        const {base, registry, hub} = await world(undefined, withMirror());
        put(newest, "1.0.0");
        const gate = Promise.withResolvers<void>();
        github.gate = gate.promise;
        github.abortedDownloads = [];
        const pending = registry.stage({source: "vuejs/core"});
        // 停止之后窗口的这次调用怎么结束不是这里要断言的（链路也随服务端关了）；只保证它不成为未处理的拒绝。
        void pending.catch(() => undefined);
        await waitUntil("包的下载请求到了假服务", () => github.requests.some((item) => item.path.includes("/releases/download/") && item.path.endsWith(".nbook.zip")));

        // 真实的停止路径；闸门一直关着，下载自己不会结束。afterEach 不再停它第二次。
        apps.splice(apps.indexOf(hub), 1);
        expect(await hub.stop()).toMatchObject({status: "closed"});
        await waitUntil("假服务看到下载被中止", () => github.abortedDownloads.length === 1);
        expect(github.abortedDownloads[0]).toContain("/releases/download/");
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);

        gate.resolve();
        github.gate = null;
    });

    it("本地路径不暂存：交回 path 与本地来源，之后照旧用 inspect、install 的 path", async () => {
        const {base, registry} = await world(undefined, withMirror());
        const file = join(base, "local-1.0.0.nbook.zip");
        await mkdir(base, {recursive: true});
        await writeFile(file, packageBytes({"package.json": MANIFEST("local-demo")}));
        const staged = await registry.stage({source: file});
        expect(staged).toMatchObject({ok: true, value: {path: file, origin: {kind: "local", path: file, file: true}}});
        expect(staged).not.toHaveProperty("value.upload");
        expect(await registry.install({path: file})).toMatchObject({ok: true, value: {plugin: {id: "example.local-demo", origin: {kind: "local", file: true}}}});
    });
});

describe("nbook.plugins/registry 的 stage：市场来源（plugin-marketplace 输出 6、7）", () => {
    const OFFICIAL_URL = "https://off.example/off.json";
    let market: FakeMarket;
    beforeAll(() => {
        market = new FakeMarket();
    });
    afterAll(() => {
        market.stop();
    });
    beforeEach(() => {
        market.documents.clear();
        market.requests.length = 0;
    });

    /** 官方市场经环境变量指到假市场；包与索引的主机经镜像表指过去。 */
    const withMarket = (): WorldOptions => ({
        env: market.officialEnv(NEUROBOOK_PROFILE, OFFICIAL_URL),
        userSettings: {"nbook.plugins/mirrors": ["off.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
    });
    const putOfficial = (id: string, version: string, publisher?: string): void => {
        market.put("/off.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official", {displayName: "官方市场", plugins: [{id, displayName: id, ...(publisher === undefined ? {} : {publisher: {name: publisher}}), versions: [publish(NEUROBOOK_PROFILE, market, "official", id, version)]}]})});
    };

    it("按 id 从官方市场装：预览带市场与来源，装后登记表记索引地址与 sha256 且不固定；指定版本才固定", async () => {
        putOfficial("example.market-demo", "1.0.0");
        const {base, registry} = await world(undefined, withMarket());

        const staged = await registry.stage({source: "example.market-demo"});
        expect(staged).toMatchObject({ok: true, value: {origin: {kind: "market", market: OFFICIAL_URL}}});
        const upload = (staged as {value: {upload: string}}).value.upload;
        const previewed = await registry.inspect({upload});
        expect(previewed).toMatchObject({ok: true, value: {id: "example.market-demo", version: "1.0.0", origin: {kind: "market", market: OFFICIAL_URL}, market: {key: "official", official: true, displayName: "官方市场"}}});
        // 发布者以清单为准、与索引一致时不另列。
        expect(previewed).not.toHaveProperty("value.market.marketPublisher");
        expect(await registry.install({upload})).toMatchObject({ok: true, value: {plugin: {id: "example.market-demo", origin: {kind: "market", market: OFFICIAL_URL}, pinned: false}}});
        const registered = JSON.parse(await readFile(join(base, "state", "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, {origin: {sha256: string}; pinned: boolean}>};
        expect(registered.plugins["example.market-demo"]!.origin.sha256).toMatch(/^[0-9a-f]{64}$/u);

        // 另一个干净的场地：同一个插件不能再装一次。
        const other = await world(undefined, withMarket());
        const pinned = await other.registry.stage({source: "example.market-demo@1.0.0"});
        expect(pinned).toMatchObject({ok: true, value: {origin: {kind: "market"}}});
        expect(await other.registry.install({upload: (pinned as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {plugin: {pinned: true}}});
    });

    it("索引自称的发布者与清单的不同：预览里另列 marketPublisher", async () => {
        putOfficial("example.market-demo", "1.0.0", "Someone Else");
        const {registry} = await world(undefined, withMarket());
        const staged = await registry.stage({source: "official:example.market-demo"});
        expect(await registry.inspect({upload: (staged as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {publisher: "example", market: {marketPublisher: "Someone Else"}}});
    });

    it("市场里没有的 id 与不存在的市场按码到达窗口", async () => {
        putOfficial("example.market-demo", "1.0.0");
        const {registry} = await world(undefined, withMarket());
        expect(await registry.stage({source: "example.absent"})).toMatchObject({ok: false, code: "source-not-found"});
        expect(await registry.stage({source: "nope:example.market-demo"})).toMatchObject({ok: false, code: "market-missing"});
    });
});

describe("nbook.plugins/registry 的封禁（plugin-marketplace 输出 9 到 13，验收 6）", () => {
    const OFFICIAL_URL = "https://off.example/off.json";
    const ID = "example.market-demo";
    let market: FakeMarket;
    beforeAll(() => {
        market = new FakeMarket();
    });
    afterAll(() => {
        market.stop();
    });
    beforeEach(() => {
        market.documents.clear();
        market.requests.length = 0;
    });

    const blocked = (versions: string, reason: string) => ({id: ID, versions, reason, at: "2026-12-08"});
    /** 官方市场的索引：上架这些版本、封禁这些范围。 */
    const putIndex = (versions: string[], bans: ReadonlyArray<ReturnType<typeof blocked>> = []): void => {
        market.put("/off.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official", {blocked: bans, plugins: [{id: ID, displayName: "Demo", versions: versions.map((version) => publish(NEUROBOOK_PROFILE, market, "official", ID, version))}]})});
    };
    const setup = (clock: ManualClock) => world(undefined, {
        clock,
        env: market.officialEnv(NEUROBOOK_PROFILE, OFFICIAL_URL, () => clock.now()),
        userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": ["off.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
    });
    const upload = (staged: unknown): string => (staged as {value: {upload: string}}).value.upload;
    const bannedOf = async (registry: Awaited<ReturnType<typeof world>>["registry"]) => {
        const listed = await registry.list({});
        if (!listed.ok) throw new Error("list 失败");
        return listed.value.plugins.find((plugin) => plugin.id === ID)?.banned;
    };

    it("拒装：被封禁的版本装不上（指定版本给 plugin-banned），选版本时跳过被封禁的，没有可装的是 no-compatible-version", async () => {
        putIndex(["1.0.0", "1.1.0"], [blocked("<1.1.0", "旧版有漏洞")]);
        const {registry} = await setup(new ManualClock());
        expect(await registry.stage({source: `${ID}@1.0.0`})).toMatchObject({ok: false, code: "plugin-banned"});
        const staged = await registry.stage({source: ID});
        expect(await registry.inspect({upload: upload(staged)})).toMatchObject({ok: true, value: {version: "1.1.0"}});

        putIndex(["1.0.0", "1.1.0"], [blocked("*", "整个下架")]);
        const {registry: other} = await setup(new ManualClock());
        expect(await other.stage({source: ID})).toMatchObject({ok: false, code: "no-compatible-version"});
        expect(await other.stage({source: `${ID}@1.1.0`})).toMatchObject({ok: false, code: "plugin-banned"});
    });

    it("检查更新发现新封禁：列表带 banned、待通知一条、开着的窗口收到推送；确认之后不再送；撤销封禁后 banned 消失", async () => {
        putIndex(["1.0.0"]);
        const clock = new ManualClock();
        const {registry} = await setup(clock);
        expect(await registry.install({upload: upload(await registry.stage({source: ID}))})).toMatchObject({ok: true});
        expect(await bannedOf(registry)).toBeUndefined();
        expect(await registry.notices({})).toEqual({ok: true, value: {items: []}});

        const pushed: Array<ReadonlyArray<{readonly id: string; readonly version: string; readonly market: string; readonly reason: string}>> = [];
        const subscribed = await registry.events.noticesChanged.subscribe({}, (payload) => void pushed.push(payload.items));
        expect(subscribed.ok).toBe(true);

        putIndex(["1.0.0"], [blocked("*", "有漏洞")]);
        clock.advance(60_000);
        expect(await registry.checkUpdates({})).toMatchObject({ok: true});
        expect(await bannedOf(registry)).toEqual([{market: "official", reason: "有漏洞"}]);
        const pending = await registry.notices({});
        expect(pending).toMatchObject({ok: true, value: {items: [{id: ID, version: "1.0.0", market: "official", reason: "有漏洞"}]}});
        await waitUntil("窗口收到封禁推送", () => pushed.length > 0);
        expect(pushed[0]).toMatchObject([{id: ID, market: "official"}]);

        // 没确认之前每次都送（窗口刷新、命令行刷新后补发）；确认之后不再送，再检查也不重新记。
        expect(await registry.notices({})).toEqual(pending);
        expect(await registry.ackNotice({id: ID, version: "1.0.0", market: "official"})).toEqual({ok: true, value: {}});
        expect(await registry.notices({})).toEqual({ok: true, value: {items: []}});
        clock.advance(60_000);
        await registry.checkUpdates({});
        expect(await registry.notices({})).toEqual({ok: true, value: {items: []}});

        putIndex(["1.0.0"]);
        clock.advance(60_000);
        await registry.checkUpdates({});
        expect(await bannedOf(registry)).toBeUndefined();
    });

    it("已禁用的插件被封禁时不通知；确认一条不存在的通知不算错", async () => {
        putIndex(["1.0.0"]);
        const clock = new ManualClock();
        const {registry} = await setup(clock);
        expect(await registry.install({upload: upload(await registry.stage({source: ID}))})).toMatchObject({ok: true});
        expect(await registry.disable({id: ID})).toMatchObject({ok: true});
        putIndex(["1.0.0"], [blocked("*", "有漏洞")]);
        clock.advance(60_000);
        await registry.checkUpdates({});
        expect(await registry.notices({})).toEqual({ok: true, value: {items: []}});
        expect(await registry.ackNotice({id: ID, version: "9.9.9", market: "official"})).toEqual({ok: true, value: {}});
    });
});

describe("封禁通知的浏览器入口（plugin-marketplace 输出 12）", () => {
    const OFFICIAL_URL = "https://off.example/off.json";
    const ID = "example.market-demo";
    let market: FakeMarket;
    beforeAll(() => {
        market = new FakeMarket();
    });
    afterAll(() => {
        market.stop();
    });
    beforeEach(() => {
        market.documents.clear();
    });

    const putIndex = (bans: unknown[] = []): void => {
        market.put("/off.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official", {blocked: bans, plugins: [{id: ID, displayName: "Demo", versions: [publish(NEUROBOOK_PROFILE, market, "official", ID, "1.0.0")]}]})});
    };
    const ban = {id: ID, versions: "*", reason: "有漏洞", at: "2026-12-08"};
    const upload = (staged: unknown): string => (staged as {value: {upload: string}}).value.upload;

    /** 窗口里装封禁通知的入口，另装工作台真实的通知服务与只记 `execute` 的命令服务。 */
    function noticeWindow(id: string, options: {readonly withNotifications?: boolean} = {}) {
        const text = testTextPort("zh-CN", {"nbook.plugins": pluginsCatalogs});
        const notifications = createNotifications(() => undefined, text);
        const executed: Array<[string, unknown]> = [];
        const commands = {execute: (command: string, args?: unknown) => {
            executed.push([command, args]);
            return Promise.resolve({ok: true, value: undefined});
        }} as unknown as CommandService;
        const workbench: PluginDefinition = {id: "nbook.workbench", entries: [defineEntry({id: "notifications", location: "browser", activationEvents: ["onStartup"], provides: [notificationsKey], activate: () => ({services: [provideService(notificationsKey, notifications)]})})]};
        const commandPlugin: PluginDefinition = {id: "nbook.commands", entries: [defineEntry({id: "service", location: "browser", activationEvents: ["onStartup"], provides: [commandServiceKey], activate: () => ({services: [provideService(commandServiceKey, commands)]})})]};
        const plugins = [silentDiagnostics("browser", id), ...(options.withNotifications === false ? [] : [workbench]), commandPlugin, {id: descriptor.id, entries: [noticesEntry]} satisfies PluginDefinition];
        const entries = () => notifications.center.entries.value;
        return {plugins, notifications, executed, entries, text};
    }
    /** 装上插件，再让索引封禁它并检查更新：服务端记下一条待通知的封禁。 */
    async function banned(restart: ServerRestart) {
        putIndex();
        const clock = new ManualClock();
        const opened = await world(restart, {
            clock,
            env: market.officialEnv(NEUROBOOK_PROFILE, OFFICIAL_URL, () => clock.now()),
            userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": ["off.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
        });
        expect(await opened.registry.install({upload: upload(await opened.registry.stage({source: ID}))})).toMatchObject({ok: true});
        putIndex([ban]);
        clock.advance(60_000);
        expect(await opened.registry.checkUpdates({})).toMatchObject({ok: true});
        return opened;
    }

    it("窗口打开时服务端已有待通知的封禁（命令行刷新、没人开着时记下的）：发一条警告通知，写明插件、市场与原因；通知显示后确认，服务端不再把它算作待通知", async () => {
        const {restart, requests} = hostRestart({ok: true});
        const opened = await banned(restart);
        const window = noticeWindow("window-2");
        await opened.openWindow("window-2", window.plugins);
        await waitUntil("发了封禁通知", () => window.entries().length === 1);
        const [entry] = window.entries();
        expect(entry!.tone).toBe("warning");
        // 官方市场在界面上写“官方市场”，不写它的 key。
        expect(window.text.t(entry!.message)).toBe(`${ID} 已被官方市场封禁：有漏洞。下次启动起不再加载。`);
        expect(window.text.t(entry!.action!.label)).toBe("立即重启");
        await waitUntil("通知已确认", async () => {
            const pending = await opened.registry.notices({});
            return pending.ok && pending.value.items.length === 0;
        });
        window.notifications.center.run(entry!.id);
        await waitUntil("请求了重启", () => requests.length === 1);
        expect(requests).toEqual([false]);
    });

    it("第三方市场的封禁写索引里的名字，索引没有名字时写 key", async () => {
        const ALPHA_URL = "https://alpha.example/alpha.json";
        const TOOL = "example.alpha-tool";
        const alphaIndex = (overrides: Record<string, unknown>) => market.put("/alpha.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "alpha", {plugins: [{id: TOOL, displayName: "Alpha tool", versions: [publish(NEUROBOOK_PROFILE, market, "alpha", TOOL, "1.0.0")]}], ...overrides})});
        const messageFor = async (indexName: Record<string, unknown>): Promise<string> => {
            alphaIndex(indexName);
            const clock = new ManualClock();
            const opened = await world(undefined, {
                clock,
                userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": ["alpha.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
            });
            expect(await opened.markets.add({source: ALPHA_URL})).toMatchObject({ok: true});
            expect(await opened.registry.install({upload: upload(await opened.registry.stage({source: `alpha:${TOOL}`}))})).toMatchObject({ok: true});
            alphaIndex({...indexName, blocked: [{id: TOOL, versions: "*", reason: "有漏洞", at: "2026-12-08"}]});
            clock.advance(60_000);
            expect(await opened.markets.refresh({key: "alpha"})).toMatchObject({ok: true});
            const window = noticeWindow("window-2");
            await opened.openWindow("window-2", window.plugins);
            await waitUntil("发了封禁通知", () => window.entries().length === 1);
            return window.text.t(window.entries()[0]!.message);
        };

        expect(await messageFor({displayName: "阿尔法"})).toBe(`${TOOL} 已被 阿尔法 封禁：有漏洞。下次启动起不再加载。`);
        expect(await messageFor({})).toBe(`${TOOL} 已被 alpha 封禁：有漏洞。下次启动起不再加载。`);
    });

    it("现在不能重启时动作是“去插件页”，点了打开设置窗口的插件页；重启要用户确认时也转去插件页", async () => {
        const {restart} = hostRestart({ok: true}, {available: false, unavailableReason: "not-supervised"});
        const opened = await banned(restart);
        const window = noticeWindow("window-2");
        await opened.openWindow("window-2", window.plugins);
        await waitUntil("发了封禁通知", () => window.entries().length === 1);
        const [entry] = window.entries();
        expect(window.text.t(entry!.action!.label)).toBe("去插件页");
        window.notifications.center.run(entry!.id);
        await waitUntil("打开了插件页", () => window.executed.length === 1);
        expect(window.executed).toEqual([[OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION}]]);

        const confirm = hostRestart({ok: false, code: "work-running", detail: "有工作在跑", work: {sources: [], unknown: []}} as never);
        const second = await banned(confirm.restart);
        const another = noticeWindow("window-2");
        await second.openWindow("window-2", another.plugins);
        await waitUntil("发了封禁通知", () => another.entries().length === 1);
        another.notifications.center.run(another.entries()[0]!.id);
        await waitUntil("打开了插件页", () => another.executed.length === 1);
        expect(another.executed[0]![0]).toBe(OPEN_SETTINGS_COMMAND);
    });

    it("窗口开着时检查更新发现新封禁：服务端推来，窗口发通知；没有通知服务的窗口不取、不确认", async () => {
        putIndex();
        const clock = new ManualClock();
        const opened = await world(undefined, {
            clock,
            env: market.officialEnv(NEUROBOOK_PROFILE, OFFICIAL_URL, () => clock.now()),
            userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": ["off.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
        });
        expect(await opened.registry.install({upload: upload(await opened.registry.stage({source: ID}))})).toMatchObject({ok: true});
        const window = noticeWindow("window-2");
        const bare = noticeWindow("window-3", {withNotifications: false});
        await opened.openWindow("window-2", window.plugins);
        await opened.openWindow("window-3", bare.plugins);
        expect(window.entries()).toHaveLength(0);

        putIndex([ban]);
        clock.advance(60_000);
        await opened.registry.checkUpdates({});
        await waitUntil("开着的窗口发了通知", () => window.entries().length === 1);
        expect(bare.entries()).toHaveLength(0);
    });
});

/** 测试用的 git：不读开发者本机的全局配置，只管造仓库。 */
function git(cwd: string, ...args: string[]): string {
    const result = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com"},
        stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} 失败：${result.stderr.toString()}`);
    return result.stdout.toString().trim();
}

/** 构建好的清单在仓库根、入口文件在 `dist/`：这是 git 来源要的形状（plugin-sources 输出 8）。 */
async function commitVersion(repo: string, version: string): Promise<string> {
    await mkdir(join(repo, "dist"), {recursive: true});
    await writeFile(join(repo, "package.json"), JSON.stringify({publisher: "example", name: "git-demo", version, engines: {neurobook: ">=0.1.0"}, entries: {ui: {location: "browser", main: "dist/ui.js"}}, contributes: []}));
    await writeFile(join(repo, "dist", "ui.js"), `export const version = "${version}";\n`);
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", version);
    return git(repo, "rev-parse", "HEAD");
}

describe("nbook.plugins/markets（plugin-marketplace 输出 2 到 5、14，边界与兼容）", () => {
    const OFFICIAL_URL = "https://off.example/off.json";
    const ALPHA_URL = "https://alpha.example/alpha.json";
    const ID = "example.market-demo";
    let market: FakeMarket;
    beforeAll(() => {
        market = new FakeMarket();
    });
    afterAll(() => {
        market.stop();
    });
    beforeEach(() => {
        market.documents.clear();
        market.requests.length = 0;
    });

    const mirrors = () => ["off.example", "alpha.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}));
    const setup = (options: {readonly serverPlugins?: ReadonlyArray<PluginDefinition>} = {}) => world(undefined, {
        env: market.officialEnv(NEUROBOOK_PROFILE, OFFICIAL_URL),
        userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": mirrors()},
        ...(options.serverPlugins === undefined ? {} : {serverPlugins: options.serverPlugins}),
    });
    const putOfficial = (plugins: ReadonlyArray<{readonly id: string; readonly displayName?: string; readonly keywords?: string[]; readonly versions?: string[]}>, bans: unknown[] = []): void => {
        market.put("/off.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official", {displayName: "官方市场", blocked: bans, plugins: plugins.map((plugin) => ({id: plugin.id, ...(plugin.displayName === undefined ? {} : {displayName: plugin.displayName}), ...(plugin.keywords === undefined ? {} : {keywords: plugin.keywords}), versions: (plugin.versions ?? ["1.0.0"]).map((version) => publish(NEUROBOOK_PROFILE, market, "official", plugin.id, version))}))})});
    };
    const putAlpha = (): void => market.put("/alpha.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "alpha", {displayName: "阿尔法", plugins: [{id: "example.alpha-tool", displayName: "Alpha tool", versions: [publish(NEUROBOOK_PROFILE, market, "alpha", "example.alpha-tool", "1.0.0")]}]})});
    const upload = (staged: unknown): string => (staged as {value: {upload: string}}).value.upload;

    it("方法的读写：会改市场源文件或缓存的是 write，只读缓存的是 read（与 registry 的写方法同一类检查）", () => {
        const effects = Object.fromEntries(Object.entries(pluginMarketsContract.methods).map(([name, method]) => [name, method.effect]));
        expect(effects).toEqual({list: "read", add: "write", remove: "write", setOfficialEnabled: "write", refresh: "write", browse: "read", search: "read"});
        expect(pluginMarketsContract.id).toBe("nbook.plugins/markets");
        expect(pluginMarketsContract.version).toBe(2);
    });

    it("list：官方市场刷新前没有缓存、刷新后写状态与插件数；警告文字是目录里的文字引用", async () => {
        putOfficial([{id: ID}]);
        const {markets} = await setup();
        expect(await markets.list({})).toMatchObject({ok: true, value: {
            markets: [{key: "official", official: true, enabled: true, state: "failed", fetchedAt: null, pluginCount: null}],
            warning: {kind: "text", ns: "nbook.plugins", key: "market.warning"},
        }});
        expect(await markets.refresh({key: "official"})).toMatchObject({ok: true, value: {results: [{key: "official", ok: true, kind: "updated", pluginCount: 1}]}});
        expect(await markets.list({})).toMatchObject({ok: true, value: {markets: [{key: "official", state: "fresh", pluginCount: 1}]}});
    });

    it("add：取到并校验后才写；list 给状态、时刻、插件数与问题数；重复、写法不对、取不到各给码，什么都不写", async () => {
        putAlpha();
        putOfficial([{id: ID}]);
        const {markets} = await setup();
        expect(await markets.refresh({key: "official"})).toMatchObject({ok: true, value: {results: [{key: "official", ok: true, kind: "updated", pluginCount: 1}]}});
        expect(await markets.add({source: ALPHA_URL})).toMatchObject({ok: true, value: {market: {key: "alpha", url: ALPHA_URL, state: "fresh", displayName: "阿尔法", pluginCount: 1, official: false}}});
        const listed = await markets.list({});
        expect(listed).toMatchObject({ok: true, value: {markets: [
            {key: "official", state: "fresh", displayName: "官方市场", pluginCount: 1, url: OFFICIAL_URL, error: null},
            {key: "alpha", state: "fresh", displayName: "阿尔法", pluginCount: 1},
        ]}});
        const fetchedAt = (listed as {value: {markets: Array<{fetchedAt: number | null}>}}).value.markets.map((each) => each.fetchedAt);
        expect(fetchedAt.every((at) => typeof at === "number")).toBe(true);

        expect(await markets.add({source: ALPHA_URL})).toMatchObject({ok: false, code: "market-exists"});
        expect(await markets.add({source: "ftp://x.example/a.json"})).toMatchObject({ok: false, code: "source-invalid"});
        expect(await markets.add({source: "https://alpha.example/missing.json"})).toMatchObject({ok: false, code: "market-unreachable"});
        market.put("/bad.json", {body: {schema: "nope", plugins: []}});
        expect(await markets.add({source: "https://alpha.example/bad.json"})).toMatchObject({ok: false, code: "index-invalid"});
        expect((await markets.list({}) as {value: {markets: unknown[]}}).value.markets).toHaveLength(2);
    });

    it("add 带公钥：公钥经远程合同传到市场管理，钥不对时添加失败、什么都不写，对了按签名添加", async () => {
        putAlpha();
        const key = generateSigningKey();
        market.sign(new URL(ALPHA_URL).pathname, {format: NEUROBOOK_PROFILE.marketSignature, privateKeyPem: key.privateKeyPem});
        const {markets} = await setup();
        expect(await markets.add({source: ALPHA_URL, publicKey: generateSigningKey().publicKey.text})).toMatchObject({ok: false, code: "index-signature-invalid"});
        expect(await markets.add({source: ALPHA_URL, publicKey: "ed25519:abc"})).toMatchObject({ok: false, code: "public-key-invalid"});
        expect((await markets.list({}) as {value: {markets: unknown[]}}).value.markets).toHaveLength(1);
        expect(await markets.add({source: ALPHA_URL, publicKey: key.publicKey.text})).toMatchObject({ok: true, value: {market: {key: "alpha", state: "fresh"}}});
    });

    it("刷新失败沿用旧副本：list 的状态是 stale，带失败的码；再次成功回到 fresh；refresh 不给 key 时只刷新启用且已开放的，未知 key 在结果里是 market-missing", async () => {
        putOfficial([{id: ID}]);
        const {markets} = await setup();
        await markets.refresh({});
        market.put("/off.json", {body: "不是 JSON", status: 200});
        expect(await markets.refresh({key: "official"})).toMatchObject({ok: true, value: {results: [{key: "official", ok: false, code: "index-invalid"}]}});
        expect(await markets.list({})).toMatchObject({ok: true, value: {markets: [{key: "official", state: "stale", pluginCount: 1, error: {code: "index-invalid"}}]}});
        putOfficial([{id: ID}]);
        await markets.refresh({});
        expect(await markets.list({})).toMatchObject({ok: true, value: {markets: [{key: "official", state: "fresh", error: null}]}});
        expect(await markets.refresh({key: "nope"})).toMatchObject({ok: true, value: {results: [{key: "nope", ok: false, code: "market-missing"}]}});
    });

    it("remove：删第三方市场与它的缓存；官方不能删（market-official），没有的 key 是 market-missing；setOfficialEnabled 停用后不浏览不刷新", async () => {
        putAlpha();
        putOfficial([{id: ID, displayName: "Demo"}]);
        const {markets} = await setup();
        await markets.refresh({});
        await markets.add({source: ALPHA_URL});
        expect(await markets.remove({key: "official"})).toMatchObject({ok: false, code: "market-official"});
        expect(await markets.remove({key: "nope"})).toMatchObject({ok: false, code: "market-missing"});
        expect(await markets.remove({key: "alpha"})).toEqual({ok: true, value: {}});
        expect((await markets.list({}) as {value: {markets: Array<{key: string}>}}).value.markets.map((each) => each.key)).toEqual(["official"]);

        expect(await markets.setOfficialEnabled({enabled: false})).toEqual({ok: true, value: {}});
        expect(await markets.list({})).toMatchObject({ok: true, value: {markets: [{key: "official", enabled: false}]}});
        expect(await markets.search({query: "demo", limit: 10})).toEqual({ok: true, value: {items: [], total: 0}});
        market.requests.length = 0;
        expect(await markets.refresh({})).toMatchObject({ok: true, value: {results: []}});
        expect(await markets.refresh({key: "official"})).toMatchObject({ok: true, value: {results: [{key: "official", kind: "disabled"}]}});
        expect(market.requests).toEqual([]);
        expect(await markets.setOfficialEnabled({enabled: true})).toEqual({ok: true, value: {}});
    });

    it("search 与 browse：排序与范围；不兼容的版本、封禁、已装与待生效的安装；只读缓存不联网", async () => {
        putAlpha();
        putOfficial([
            {id: ID, displayName: "Market demo", keywords: ["demo"]},
            {id: "example.banned-one", displayName: "Demo banned"},
            {id: "example.future", displayName: "Demo future", versions: ["1.0.0"]},
        ], [{id: "example.banned-one", versions: "*", reason: "有漏洞", at: "2026-12-08"}]);
        const {registry, markets} = await setup();
        await markets.refresh({});
        await markets.add({source: ALPHA_URL});
        market.requests.length = 0;

        const found = await markets.search({query: "demo", limit: 10});
        expect(found).toMatchObject({ok: true, value: {total: 2}});
        const items = (found as {value: {items: Array<{id: string; market: {key: string}; latest: {version: string} | null; installed: unknown; contributes: unknown}>}}).value.items;
        // 前缀（显示名以 demo 开头）的 future 在前；id 与显示名里含有 demo 的 market-demo 在后。被封禁的不列出。
        expect(items.map((item) => item.id)).toEqual(["example.future", ID]);
        expect(items[0]).toMatchObject({market: {key: "official"}, latest: {version: "1.0.0"}, installed: null, contributes: {serverCode: false, views: 0}});
        expect(await markets.search({query: "", limit: 1})).toMatchObject({ok: true, value: {total: 3}});
        expect((await markets.search({query: "", limit: 1}) as {value: {items: unknown[]}}).value.items).toHaveLength(1);

        expect(await markets.browse({key: "alpha"})).toMatchObject({ok: true, value: {total: 1, items: [{id: "example.alpha-tool", market: {key: "alpha", displayName: "阿尔法", official: false}}]}});
        expect(await markets.browse({key: "official", query: "future"})).toMatchObject({ok: true, value: {total: 1, items: [{id: "example.future"}]}});
        expect(await markets.browse({key: "nope"})).toMatchObject({ok: false, code: "market-missing"});
        expect(market.requests).toEqual([]);

        // 装上之后（重启前）搜索带已装版本与“重启后安装”的待生效变化。
        expect(await registry.install({upload: upload(await registry.stage({source: ID}))})).toMatchObject({ok: true});
        market.requests.length = 0;
        const after = await markets.search({query: ID, limit: 10});
        expect(after).toMatchObject({ok: true, value: {items: [{id: ID, installed: {version: "1.0.0", pending: [{kind: "install"}], fromThisMarket: true}}]}});
        expect(market.requests).toEqual([]);
    });

    it("读不了市场源文件时 list、search、refresh 都是 markets-file-failed，不当作没有市场", async () => {
        putOfficial([{id: ID}]);
        const {base, markets} = await setup();
        await markets.refresh({});
        await writeFile(join(base, "state", "plugin-sources", "markets.json"), "不是 JSON");
        expect(await markets.list({})).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await markets.search({query: "", limit: 5})).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await markets.refresh({})).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await markets.setOfficialEnabled({enabled: false})).toMatchObject({ok: false, code: "markets-file-failed"});
    });

    it("一个市场的缓存写不进：刷新仍成功，那一项写 markets-file-failed，别的市场照常", async () => {
        putAlpha();
        putOfficial([{id: ID}]);
        const {base, markets} = await setup();
        await markets.refresh({});
        expect(await markets.add({source: ALPHA_URL})).toMatchObject({ok: true});
        // 别的进程占着这个市场的缓存锁。
        await mkdir(join(base, "state", "plugin-sources", "markets", "alpha.lock"));
        expect(await markets.refresh({})).toMatchObject({ok: true, value: {results: [{key: "official", ok: true}, {key: "alpha", ok: false, code: "markets-file-failed"}]}});
    }, 30_000);

    it("手动刷新发现封禁：已安装的插件记为待通知并推给开着的窗口（与每日检查同一条路）", async () => {
        putOfficial([{id: ID}]);
        const {registry, markets} = await setup();
        expect(await registry.install({upload: upload(await registry.stage({source: ID}))})).toMatchObject({ok: true});
        const pushed: number[] = [];
        expect((await registry.events.noticesChanged.subscribe({}, (payload) => void pushed.push(payload.items.length))).ok).toBe(true);
        putOfficial([{id: ID}], [{id: ID, versions: "*", reason: "有漏洞", at: "2026-12-08"}]);
        expect(await markets.refresh({})).toMatchObject({ok: true});
        await waitUntil("窗口收到封禁推送", () => pushed.length > 0);
        expect(await registry.notices({})).toMatchObject({ok: true, value: {items: [{id: ID, market: "official", reason: "有漏洞"}]}});
    });

    it("服务 pluginMarketsKey 交出 search，给别的服务端插件用：不经远程合同，结果与合同一致", async () => {
        putOfficial([{id: ID, displayName: "Market demo"}]);
        const captured: {service?: PluginMarketSearch} = {};
        const consumer: PluginDefinition = {id: "test.market-consumer", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: pluginMarketsKey}],
            activate: (context) => {
                captured.service = context.services.require(pluginMarketsKey);
                return {};
            },
        })]};
        const {markets} = await setup({serverPlugins: [consumer]});
        await markets.refresh({});
        const service = captured.service!;
        expect(service).toBeDefined();
        const viaService = await service.search({query: "demo", limit: 5});
        expect(viaService).toMatchObject({ok: true, total: 1, items: [{id: ID}]});
        const viaRemote = await markets.search({query: "demo", limit: 5});
        expect((viaRemote as {value: unknown}).value).toEqual({items: (viaService as {items: unknown[]}).items, total: 1});
        expect(await service.search({query: "", limit: 5, market: "nope"})).toMatchObject({ok: false, code: "market-missing"});
    });
});

describe("nbook.plugins/registry 的 stage：git 来源（plugin-sources 输出 8、12，验收 5）", () => {
    let repo = "";
    let commits: {readonly first: string; readonly second: string} | null = null;
    // 用例会把 TMPDIR 指到自己的目录，免得检查“没留下克隆”时看到别的进程的目录。
    const savedTmpdir = process.env.TMPDIR;
    afterEach(() => {
        if (savedTmpdir === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = savedTmpdir;
    });
    beforeAll(async () => {
        repo = join(tmp, "git-demo-repo");
        await mkdir(repo, {recursive: true});
        git(repo, "init", "-q", "-b", "main");
        const first = await commitVersion(repo, "1.0.0");
        git(repo, "tag", "v1.0.0");
        const second = await commitVersion(repo, "1.1.0");
        git(repo, "tag", "v1.1.0");
        git(repo, "branch", "dev");
        commits = {first, second};
    });
    const registryJson = async (base: string) => JSON.parse(await readFile(join(base, "state", "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, {origin: unknown; pinned: boolean}>};

    it("git+file:// 本机仓库：取最新的标签，暂存、预览与安装；登记表 origin.kind 是 git，不固定；暂存里没有 .git", async () => {
        const {base, registry, uploads} = await world();
        const staged = await registry.stage({source: `git+file://${repo}`});
        expect(staged).toMatchObject({ok: true, value: {origin: {kind: "git", url: `file://${repo}`, ref: "v1.1.0", commit: commits!.second}}});
        const upload = (staged as {value: {upload: string}}).value.upload;
        const files = await uploads.use(upload, async (directory) => readdir(directory));
        expect(files).toEqual({ok: true, value: expect.not.arrayContaining([".git"])});
        expect(await registry.inspect({upload})).toMatchObject({ok: true, value: {id: "example.git-demo", version: "1.1.0", relation: "install", origin: {kind: "git", ref: "v1.1.0"}}});
        expect(await registry.install({upload})).toMatchObject({ok: true, value: {plugin: {id: "example.git-demo", origin: {kind: "git", ref: "v1.1.0"}, pinned: false}}});
        expect((await registryJson(base)).plugins["example.git-demo"]).toMatchObject({pinned: false, origin: {kind: "git", url: `file://${repo}`, ref: "v1.1.0", commit: commits!.second}});
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
    });

    it("分支与提交装上即固定，显式写的标签也固定；取到的版本是它们各自的", async () => {
        const {base, registry} = await world();
        const branch = await registry.stage({source: `git+file://${repo}#dev`});
        expect(branch).toMatchObject({ok: true, value: {origin: {kind: "git", ref: "dev", commit: commits!.second}}});
        expect(await registry.install({upload: (branch as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {plugin: {pinned: true}}});
        expect((await registryJson(base)).plugins["example.git-demo"]).toMatchObject({pinned: true});

        const first = await registry.stage({source: `git+file://${repo}#${commits!.first}`});
        expect(first).toMatchObject({ok: true, value: {origin: {kind: "git", commit: commits!.first}}});
        expect(await registry.inspect({upload: (first as {value: {upload: string}}).value.upload})).toMatchObject({ok: true, value: {version: "1.0.0", relation: "downgrade", installed: "1.1.0"}});
        const tag = await registry.stage({source: `git+file://${repo}#v1.0.0`});
        expect(tag).toMatchObject({ok: true, value: {origin: {ref: "v1.0.0", commit: commits!.first}}});
    });

    it("失败按码到达窗口：不兼容 no-compatible-version（带可写 #旧标签 的提示）、没有构建产物 source-not-built、不存在的标签 git-failed；带凭据的 https 地址 source-invalid；不留暂存", async () => {
        const {base, registry} = await world();
        const scratch = join(base, "scratch");
        await mkdir(scratch, {recursive: true});
        process.env.TMPDIR = scratch;
        const incompatible = join(tmp, "git-incompatible");
        await mkdir(incompatible, {recursive: true});
        git(incompatible, "init", "-q", "-b", "main");
        await commitVersion(incompatible, "1.0.0");
        await writeFile(join(incompatible, "package.json"), JSON.stringify({publisher: "example", name: "git-demo", version: "2.0.0", engines: {neurobook: "^99.0.0"}, entries: {ui: {location: "browser", main: "dist/ui.js"}}, contributes: []}));
        git(incompatible, "add", "-A");
        git(incompatible, "commit", "-q", "-m", "2.0.0");
        git(incompatible, "tag", "v2.0.0");
        expect(await registry.stage({source: `git+file://${incompatible}`})).toMatchObject({ok: false, code: "no-compatible-version", detail: {detail: expect.stringContaining("#<旧标签>")}});

        const source = join(tmp, "git-source-only");
        await mkdir(source, {recursive: true});
        git(source, "init", "-q", "-b", "main");
        await writeFile(join(source, "package.json"), JSON.stringify({name: "x", version: "1.0.0"}));
        git(source, "add", "-A");
        git(source, "commit", "-q", "-m", "src");
        git(source, "tag", "v1.0.0");
        expect(await registry.stage({source: `git+file://${source}`})).toMatchObject({ok: false, code: "source-not-built"});

        expect(await registry.stage({source: `git+file://${repo}#v9.9.9`})).toMatchObject({ok: false, code: "git-failed"});
        for (const url of ["https://user:token@example.com/o/r.git", "git+https://token@example.com/o/r.git#v1.0.0"]) {
            const refused = await registry.stage({source: url});
            expect(refused).toMatchObject({ok: false, code: "source-invalid"});
            expect(JSON.stringify(refused)).not.toContain("token");
        }
        expect(await readdir(join(base, "state", "plugin-uploads")).catch(() => [])).toEqual([]);
        // 失败的取得不留下系统临时目录里的克隆（临时目录指到这个用例自己的目录，不受别的进程影响）。
        expect(await readdir(scratch)).toEqual([]);
    });
});

describe("nbook.plugins/registry 的检查更新与一键更新（plugin-sources 输出 15 到 18、验收 6 与 7）", () => {
    const [rc, stable, older] = FAKE_ATOM_TAGS as unknown as [string, string, string];
    const ID = "example.stage-demo";
    let github: FakeGithub;
    beforeAll(() => {
        github = new FakeGithub("vuejs/core", NEUROBOOK_PROFILE.packageInfoFile);
    });
    afterAll(() => {
        github.stop();
    });
    beforeEach(() => {
        github.releases = new Map();
        github.requests = [];
    });

    /** 手动时钟，镜像表指到假 GitHub；自动检查缺省关掉，免得推进时钟时它插进来数请求。 */
    const manual = (autoCheck = false) => {
        const clock = new ManualClock();
        return {clock, options: {clock, userSettings: {"nbook.plugins/mirrors": github.mirrors, "nbook.plugins/autoCheck": autoCheck}} satisfies WorldOptions};
    };
    const put = (tag: string, version: string, files: Record<string, string> = {}): void => void github.releases.set(tag, release(version, {}, files));
    const atomRequests = (): number => github.requests.filter((request) => request.path.endsWith("releases.atom")).length;

    /** 装上 1.0.0（来自旧标签的 Release）。 */
    async function installed(registry: Awaited<ReturnType<typeof world>>["registry"]): Promise<void> {
        put(older, "1.0.0");
        const staged = await registry.stage({source: "vuejs/core"});
        expect(await registry.install({upload: (staged as {value: {upload: string}}).value.upload})).toMatchObject({ok: true});
        // 安装自己读过一次 Atom：之后数请求只数检查的。
        github.requests = [];
    }
    const entryOf = async (registry: Awaited<ReturnType<typeof world>>["registry"], id = ID) => {
        const listed = await registry.list({});
        if (!listed.ok) throw new Error("list 失败");
        return {listed: listed.value, entry: listed.value.plugins.find((plugin) => plugin.id === id)!};
    };
    const upload = (staged: unknown): string => (staged as {value: {upload: string}}).value.upload;

    it("检查标出可更新；更新时目标又移动了，装的是最新的；没有提醒时直接可装，装后检查结果作废", async () => {
        const {clock, options} = manual();
        const {base, registry} = await world(undefined, options);
        await installed(registry);
        expect((await entryOf(registry)).entry.update).toBeNull();
        expect((await entryOf(registry)).listed.checkedAt).toBeNull();

        put(stable, "1.1.0");
        expect(await registry.checkUpdates({})).toEqual({ok: true, value: {checkedAt: 0, throttled: false}});
        expect((await entryOf(registry)).entry.update).toEqual({latest: "1.1.0", newestIncompatible: null, checkedAt: 0, error: null});

        // 检查之后作者又发了 1.2.0：一键更新重新求，装的是它。
        put(rc, "1.2.0");
        const staged = await registry.stageUpdate({id: ID});
        expect(staged).toMatchObject({ok: true, value: {upToDate: false, origin: {kind: "github", repo: "vuejs/core", tag: rc}}});
        const preview = await registry.inspect({upload: upload(staged)});
        expect(preview).toMatchObject({ok: true, value: {version: "1.2.0", installed: "1.0.0", relation: "upgrade"}});
        expect(canUpdateWithoutConfirm((preview as {value: InstallPreview}).value)).toBe(true);

        expect(await registry.install({upload: upload(staged)})).toMatchObject({ok: true, value: {plugin: {pending: [{kind: "install"}], origin: {tag: rc}}}});
        // 目标版本变了，旧的检查结果作废，等下次检查。
        expect((await entryOf(registry)).entry.update).toBeNull();
        clock.advance(60_000);
        await registry.checkUpdates({});
        expect((await entryOf(registry)).entry.update).toEqual({latest: "1.2.0", newestIncompatible: null, checkedAt: 60_000, error: null});
        // 已经是最新：一键更新什么也不暂存。
        expect(await registry.stageUpdate({id: ID})).toEqual({ok: true, value: {upToDate: true}});
        expect(await readdir(join(base, "state", "plugin-uploads"))).toEqual([]);
    });

    it("市场来源：检查前先刷新市场，上架了新版本就标出可更新，一键更新装它；插件下架记 delisted，已装的照常", async () => {
        const market = new FakeMarket();
        try {
            const officialUrl = "https://off.example/off.json";
            const index = (...versions: string[]) => market.put("/off.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official", {plugins: versions.length === 0 ? [] : [{id: "example.market-demo", displayName: "Demo", versions: versions.map((version) => publish(NEUROBOOK_PROFILE, market, "official", "example.market-demo", version))}]})});
            index("1.0.0");
            const clock = new ManualClock();
            const {registry} = await world(undefined, {
                clock,
                env: market.officialEnv(NEUROBOOK_PROFILE, officialUrl, () => clock.now()),
                userSettings: {"nbook.plugins/autoCheck": false, "nbook.plugins/mirrors": ["off.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}))},
            });
            const staged = await registry.stage({source: "example.market-demo"});
            expect(await registry.install({upload: upload(staged)})).toMatchObject({ok: true});

            index("1.0.0", "1.1.0");
            clock.advance(60_000);
            expect(await registry.checkUpdates({})).toMatchObject({ok: true, value: {throttled: false}});
            expect((await entryOf(registry, "example.market-demo")).entry.update).toMatchObject({latest: "1.1.0", error: null});
            const updated = await registry.stageUpdate({id: "example.market-demo"});
            expect(updated).toMatchObject({ok: true, value: {upToDate: false, origin: {kind: "market", market: officialUrl}}});
            expect(await registry.inspect({upload: upload(updated)})).toMatchObject({ok: true, value: {version: "1.1.0", installed: "1.0.0", relation: "upgrade", market: {key: "official"}}});

            index();
            clock.advance(60_000);
            await registry.checkUpdates({});
            expect((await entryOf(registry, "example.market-demo")).entry.update).toMatchObject({latest: null, error: {code: "delisted"}});
        } finally {
            market.stop();
        }
    });

    it("手动检查两次至少隔 1 分钟：间隔内不联网；固定的不查，取消固定后再查", async () => {
        const {clock, options} = manual();
        const {registry} = await world(undefined, options);
        await installed(registry);
        put(stable, "1.1.0");

        await registry.checkUpdates({});
        expect(atomRequests()).toBe(1);
        clock.advance(59_999);
        expect(await registry.checkUpdates({})).toEqual({ok: true, value: {checkedAt: 0, throttled: true}});
        expect(atomRequests()).toBe(1);

        clock.advance(1);
        expect(await registry.setPinned({id: ID, pinned: true})).toMatchObject({ok: true, value: {plugin: {pinned: true}}});
        await registry.checkUpdates({});
        expect(atomRequests()).toBe(1);
        expect((await entryOf(registry)).entry).toMatchObject({pinned: true, update: null});
        expect(await registry.stageUpdate({id: ID})).toMatchObject({ok: false, code: "source-invalid"});

        clock.advance(60_000);
        expect(await registry.setPinned({id: ID, pinned: false})).toMatchObject({ok: true, value: {plugin: {pinned: false}}});
        await registry.checkUpdates({});
        expect(atomRequests()).toBe(2);
        expect((await entryOf(registry)).entry.update).toMatchObject({latest: "1.1.0"});

        // 固定或取消固定之后的下一次手动检查不等满间隔（plugin-sources 输出 17），只放行一次。
        expect(await registry.setPinned({id: ID, pinned: true})).toMatchObject({ok: true});
        expect(await registry.checkUpdates({})).toMatchObject({ok: true, value: {throttled: false}});
        expect(await registry.checkUpdates({})).toMatchObject({ok: true, value: {throttled: true}});
    });

    it("本地改动、来源变了、新增服务端代码各要确认", async () => {
        const {options} = manual();
        const {base, registry} = await world(undefined, options);
        await installed(registry);

        // 新版本只是换标签：直接可装。
        put(stable, "1.1.0");
        const plain = await registry.inspect({upload: upload(await registry.stageUpdate({id: ID}))});
        expect(canUpdateWithoutConfirm((plain as {value: InstallPreview}).value)).toBe(true);

        // 安装目录里的文件被改过。
        await writeFile(join(base, "state", "plugins", ID, "1.0.0", "notes.txt"), "手改的");
        const modified = await registry.inspect({upload: upload(await registry.stageUpdate({id: ID}))});
        expect(modified).toMatchObject({ok: true, value: {modified: true}});
        expect(canUpdateWithoutConfirm((modified as {value: InstallPreview}).value)).toBe(false);
        await rm(join(base, "state", "plugins", ID, "1.0.0", "notes.txt"));

        // 新版本新增了服务端代码。
        put(rc, "1.3.0", {"package.json": JSON.stringify({publisher: "example", name: "stage-demo", version: "1.3.0", engines: {neurobook: ">=0.1.0"}, entries: {server: {location: "server", main: "server.js"}}}), "server.js": "export {};\n"});
        const code = await registry.inspect({upload: upload(await registry.stageUpdate({id: ID}))});
        expect(code).toMatchObject({ok: true, value: {version: "1.3.0", addedContributions: {serverCode: true}}});
        expect(canUpdateWithoutConfirm((code as {value: InstallPreview}).value)).toBe(false);

        // 同一个插件换了一个来源（这里是本地文件夹）装上来。
        const folder = join(base, "elsewhere");
        await mkdir(folder, {recursive: true});
        await writeFile(join(folder, "package.json"), MANIFEST("stage-demo", "1.5.0"));
        const moved = await registry.inspect({path: folder});
        expect(moved).toMatchObject({ok: true, value: {relation: "upgrade", originFrom: {kind: "github"}, origin: {kind: "local"}}});
        expect(canUpdateWithoutConfirm((moved as {value: InstallPreview}).value)).toBe(false);
    });

    it("失败按码到达窗口：没装的插件 not-installed；本地来源的插件没有可更新的来源 source-invalid；仓库里换了别的插件 package-invalid", async () => {
        const {options} = manual();
        const {base, registry} = await world(undefined, options);
        expect(await registry.stageUpdate({id: "example.nothing"})).toMatchObject({ok: false, code: "not-installed"});
        expect(await registry.setPinned({id: "example.nothing", pinned: true})).toMatchObject({ok: false, code: "not-installed"});

        const folder = join(base, "local-plugin");
        await mkdir(folder, {recursive: true});
        await writeFile(join(folder, "package.json"), MANIFEST("local-demo", "1.0.0"));
        expect(await registry.install({path: folder})).toMatchObject({ok: true});
        expect(await registry.stageUpdate({id: "example.local-demo"})).toMatchObject({ok: false, code: "source-invalid"});

        await installed(registry);
        put(stable, "1.1.0");
        github.releases.set(stable, {...release("1.1.0"), info: {...release("1.1.0").info, id: "example.someone-else", file: `example.someone-else-1.1.0${NEUROBOOK_PROFILE.packageExtension}`}});
        expect(await registry.stageUpdate({id: ID})).toMatchObject({ok: false, code: "package-invalid"});
    });

    it("自动检查：开着时就绪 60 秒后查一次；关着时到点也不联网，手动检查才联网", async () => {
        const on = manual(true);
        const {registry} = await world(undefined, on.options);
        await installed(registry);
        put(stable, "1.1.0");
        on.clock.advance(60_000);
        await waitUntil("自动检查把结果写进状态", async () => (await entryOf(registry)).entry.update !== null);
        expect((await entryOf(registry)).entry.update).toMatchObject({latest: "1.1.0"});

        github.requests = [];
        const off = manual(false);
        const second = await world(undefined, off.options);
        await installed(second.registry);
        github.requests = [];
        off.clock.advance(60_000);
        for (let hour = 0; hour < 25; hour += 1) off.clock.advance(3_600_000);
        expect(github.requests).toEqual([]);
        await second.registry.checkUpdates({});
        expect(atomRequests()).toBe(1);
    });

    it("git 来源：检查标出新标签；一键更新取到新版本；分支装上的固定，取消固定后改为跟踪最新标签", async () => {
        const {clock, options} = manual();
        const repo = join(tmp, "git-update-repo");
        await mkdir(repo, {recursive: true});
        git(repo, "init", "-q", "-b", "main");
        await commitVersion(repo, "1.0.0");
        git(repo, "tag", "v1.0.0");
        await commitVersion(repo, "1.1.0");
        git(repo, "branch", "dev");
        const {registry} = await world(undefined, options);
        const gitId = "example.git-demo";

        const staged = await registry.stage({source: `git+file://${repo}#dev`});
        expect(await registry.install({upload: upload(staged)})).toMatchObject({ok: true, value: {plugin: {pinned: true}}});
        await registry.checkUpdates({});
        expect((await entryOf(registry, gitId)).entry).toMatchObject({pinned: true, update: null});

        git(repo, "tag", "v1.1.0");
        await commitVersion(repo, "1.2.0");
        git(repo, "tag", "v1.2.0");
        expect(await registry.setPinned({id: gitId, pinned: false})).toMatchObject({ok: true});
        clock.advance(60_000);
        await registry.checkUpdates({});
        expect((await entryOf(registry, gitId)).entry.update).toMatchObject({latest: "1.2.0", error: null});

        const update = await registry.stageUpdate({id: gitId});
        expect(update).toMatchObject({ok: true, value: {upToDate: false, origin: {kind: "git", ref: "v1.2.0"}}});
        expect(await registry.inspect({upload: upload(update)})).toMatchObject({ok: true, value: {version: "1.2.0", installed: "1.1.0", relation: "upgrade"}});
    });
});
