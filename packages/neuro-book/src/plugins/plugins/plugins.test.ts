/**
 * `nbook.plugins/registry` 经内核远程调用（docs/specs/runtime/plugin-install.md 输出 1–4 与失败码表）：真实的服务端
 * 运行实例与窗口运行实例经路由连起来，窗口里的插件只用合同。安装、启停与卸载的文件系统细节由
 * `src/plugin-platform/backend/plugins.test.ts` 覆盖，这里核对合同的输入输出与失败码到得了窗口。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {zipSync} from "fflate";
import {mkdir, readdir, readFile, realpath, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {createRemoteNode, createRemoteRouter} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {createPluginInventory, pluginInventoryKey} from "nbook/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {FAKE_ATOM_TAGS, FakeGithub} from "nbook/plugin-platform/testing/fake-github";
import type {PackageInfo} from "nbook/plugin-platform/shared/package-format";
import {createPluginUploads, pluginUploadsKey} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {encodeFrameHeader} from "nbook/plugin-platform/shared/plugin-upload";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {serverRestartKey, startupEnvKey} from "nbook/shared/host";
import type {ServerRestart} from "nbook/shared/host";

import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {standaloneSettings} from "nbook/plugins/settings/testing/standalone";

import {descriptor} from "./plugin";
import {pluginsBackendPlugin} from "./backend/plugin";
import {pluginsRegistryContract} from "./shared/contracts";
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
            capabilities: [...standalone.capabilities, {
                id: "host.startup-env",
                key: startupEnvKey,
                create: () => ({env: Object.freeze({[PLUGIN_SOURCES_TEST_ENV]: "1"})}),
            }, {
                id: "host.plugin-inventory",
                key: pluginInventoryKey,
                create: () => createPluginInventory({root: join(base, "state", "plugins"), profile: NEUROBOOK_PROFILE, builtin: [{id: "nbook.plugins", version: "0.1.0"}], startup: NO_INSTALLED_PLUGINS, record: () => undefined}),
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
            plugins: [silentDiagnostics("server", "hub"), ...standalone.plugins, definitionAt("server", networkDescriptor, networkBackendPlugin), definitionAt("server", descriptor, pluginsBackendPlugin)],
            gates: [],
            remote: hubNode,
        },
    );
    apps.push(hub);
    expect(await hub.startup).toMatchObject({status: "available", failures: []});
    const router = createRemoteRouter(hubNode, {bindProject: async () => ({ok: false, reason: "project-unavailable", message: "没有项目"})});

    const node = createRemoteNode({instance: {id: "window-1", kind: "browser", role: "client", project: null, client: "profile-1"}});
    const pair = createLinkPair();
    router.accept(pair.right);
    expect(await node.connect(pair.left)).toEqual({ok: true});
    let captured: ActivationContext | null = null;
    const page: PluginDefinition = {id: "test.page", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        captured = context;
        return {};
    }}]};
    const window = createApplication(
        {identity: {location: "browser", instanceId: "window-1", client: "profile-1"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {capabilities: [], plugins: [page], gates: [], remote: node},
    );
    apps.push(window);
    expect(await window.startup).toMatchObject({status: "available"});
    const registry = (captured as unknown as ActivationContext).remote.use(pluginsRegistryContract);
    return {base, registry, uploads, window};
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
    it("列表、安装、禁用、卸载经合同往返；内置插件标为内置", async () => {
        const {base, registry} = await world();
        const source = join(base, "hello");
        await mkdir(source, {recursive: true});
        await writeFile(join(source, "package.json"), JSON.stringify({publisher: "example", name: "hello", version: "1.0.0", engines: {neurobook: ">=0.1.0"}}));

        expect(await registry.list({})).toEqual({ok: true, value: {safeMode: false, restart: {available: true}, plugins: [{id: "nbook.plugins", version: "0.1.0", source: "builtin", state: "enabled", pending: [], notLoaded: null, displayName: null, description: null, problems: []}]}});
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
        expect(await readdir(join(base, "state", "plugins", "example.packed", "1.0.0"))).toEqual(["dist", "package.json"]);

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
    const withMirror = (): WorldOptions => ({userSettings: {"nbook.plugins/mirrors": github.mirrors}});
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

    it("失败按码到达窗口：git 与市场写法尚未支持、认不出的写法 source-invalid；没有兼容版本 no-compatible-version；sha256 不符不留暂存", async () => {
        const {base, registry} = await world(undefined, withMirror());
        for (const source of ["git+https://example.com/o/r.git#v1.0.0", "example.stage-demo", "???"]) {
            expect(await registry.stage({source})).toMatchObject({ok: false, code: "source-invalid", detail: {detail: expect.any(String)}});
        }
        expect((await registry.stage({source: "git+https://example.com/o/r.git"}))).toMatchObject({detail: {detail: expect.stringContaining("尚未支持")}});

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
