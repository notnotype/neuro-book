/**
 * 第三方插件的安装、升级、卸载、启停与启动时的切换和回收（docs/specs/runtime/plugin-install.md）：真实临时目录上的
 * 插件文件夹与状态根，“重启”就是再调一次 `prepareInstalledPlugins` 并用它的结果建新的插件管理。服务端运行时命令行同时
 * 安装用真实子进程。插件包查询（`packages.ts`）按启动时登记的插件找版本目录里的目录，也在这里测。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, readdir, readFile, realpath, rm, stat, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {lock} from "@notnotype/nb-file-lock";
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {Origin} from "../shared/origin";
import type {PlatformProfile} from "../shared/profile";
import {acmeAt, ACME_PROFILE} from "../testing/profile";
import {readMarketBans} from "./markets/bans";
import {serializeSources} from "./markets/store";
import {createPluginInventory} from "./inventory";
import type {PluginInventory} from "./inventory";
import {createPluginPackages} from "./packages";
import {installedPlugins, prepareInstalledPlugins} from "./startup";
import type {StartupPlugins} from "./startup";
import {directoryDigest} from "./version-dir";

const PRODUCT = ACME_PROFILE.productVersion;
const BUILTIN = [{id: "acme.settings", version: PRODUCT}];

let tmp = "";
let cases = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugin-install", "第三方插件的安装与启动");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface World {
    readonly base: string;
    readonly root: string;
    /** `<状态根>/plugin-sources`：市场缓存里的封禁列表在这里（封禁用例写它）。 */
    readonly sourcesRoot: string;
    readonly diagnostics: DiagnosticInput[];
    startup: StartupPlugins;
    inventory: PluginInventory;
    /** 模拟重启：上一次的服务端退出，再处理待生效变化、回收残留，换成新的插件集合与插件管理。 */
    /** 不给 `pluginApiSince` 时兼容起点等于产品版本（只看当前版本）。 */
    /** `profile` 整份换掉档案（例如换一张宿主特性表）；只给版本时按 `acmeAt` 换版本。 */
    restart(options?: {readonly productVersion?: string; readonly pluginApiSince?: string; readonly safeMode?: boolean; readonly profile?: PlatformProfile}): Promise<StartupPlugins>;
    /** 在 `base/sources/<name>` 写一个插件文件夹。 */
    source(name: string, manifest: Record<string, unknown>, files?: Readonly<Record<string, string>>): Promise<string>;
    record(): Promise<unknown>;
}

async function world(initial: PlatformProfile = acmeAt(PRODUCT)): Promise<World> {
    cases += 1;
    const base = join(tmp, `case-${String(cases)}`);
    const root = join(base, "state", "plugins");
    const sourcesRoot = join(base, "state", "plugin-sources");
    await mkdir(join(base, "sources"), {recursive: true});
    const diagnostics: DiagnosticInput[] = [];
    const make = (startup: StartupPlugins, profile: PlatformProfile): PluginInventory => createPluginInventory({root, profile, builtin: BUILTIN, startup, record: (input) => diagnostics.push(input), bans: () => readMarketBans(sourcesRoot, profile)});
    const self: World = {
        base,
        root,
        sourcesRoot,
        diagnostics,
        startup: {safeMode: false, registryProblem: null, plugins: []},
        inventory: make({safeMode: false, registryProblem: null, plugins: []}, initial),
        restart: async (options = {}) => {
            const profile = options.profile ?? (options.productVersion === undefined && options.pluginApiSince === undefined ? initial : acmeAt(options.productVersion ?? PRODUCT, options.pluginApiSince));
            const prepared = await prepareInstalledPlugins({root, profile, safeMode: options.safeMode ?? false, sourcesRoot});
            prepared.connectDiagnostics((input) => diagnostics.push(input));
            self.startup = prepared.startup;
            self.inventory = make(prepared.startup, profile);
            return prepared.startup;
        },
        source: async (name, manifest, files = {}) => {
            const directory = join(base, "sources", name);
            await mkdir(directory, {recursive: true});
            await writeFile(join(directory, "package.json"), JSON.stringify(manifest));
            for (const [path, text] of Object.entries(files)) {
                await mkdir(join(directory, path, ".."), {recursive: true});
                await writeFile(join(directory, path), text);
            }
            return directory;
        },
        record: async () => JSON.parse(await readFile(join(root, "plugins.json"), "utf8")),
    };
    return self;
}

/** 登记表里一项除版本与状态外的字段（来源、固定与指纹的缺省值）。 */
const ENTRY_FIELDS = {pendingVersion: null, deleteData: false, origin: {kind: "local", path: null, file: false}, pinned: false, contentHash: null, pendingContentHash: null, extra: null};

function manifest(version = "1.0.0", extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        publisher: "example",
        name: "hello",
        version,
        engines: {acme: ">=0.1.0"},
        contributes: [{capability: "settings.properties", id: "example.hello/greeting", declaration: {schema: {type: "string"}, default: "hi", layers: ["user", "project"], applies: "now"}}],
        ...extra,
    };
}

async function exists(path: string): Promise<boolean> {
    return stat(path).then(() => true, () => false);
}

async function namesIn(path: string): Promise<string[]> {
    return (await readdir(path).catch(() => [])).sort();
}

function itemOf(listed: Awaited<ReturnType<PluginInventory["list"]>>, id: string) {
    if (!listed.ok) throw new Error(`列表失败：${listed.code}`);
    return listed.value.plugins.find((plugin) => plugin.id === id);
}

describe("安装与列表（输出 1、2、9）", () => {
    it("安装写入登记表为已启用、复制到版本目录；本次运行列为“重启后安装”，重启后登记它的描述", async () => {
        const w = await world();
        const source = await w.source("hello", manifest("1.0.0", {displayName: "Hello", description: "打个招呼"}), {"README.md": "说明"});
        const installed = await w.inventory.install(source);
        expect(installed).toMatchObject({ok: true, value: {id: "example.hello", version: "1.0.0", source: "third-party", state: "enabled", pending: [{kind: "install"}], notLoaded: null}});
        expect(await w.record()).toEqual({schema: "acme.plugins/v2", plugins: {"example.hello": {
            version: "1.0.0",
            pendingVersion: null,
            state: "enabled",
            deleteData: false,
            origin: {kind: "local", path: await realpath(source), file: false},
            pinned: false,
            contentHash: await directoryDigest(join(w.root, "example.hello", "1.0.0")),
            pendingContentHash: null,
            extra: null,
        }}});
        expect(await namesIn(join(w.root, "example.hello", "1.0.0"))).toEqual(["README.md", "package.json"]);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);

        const listed = await w.inventory.list();
        expect(itemOf(listed, "acme.settings")).toEqual({id: "acme.settings", version: PRODUCT, source: "builtin", state: "enabled", pending: [], notLoaded: null, displayName: null, description: null, problems: []});
        // 第三方插件的显示名与说明取行上那个版本的清单（这里是重启后要装上的版本）。
        expect(itemOf(listed, "example.hello")).toMatchObject({displayName: "Hello", description: "打个招呼", problems: []});

        const startup = await w.restart();
        expect(startup.plugins).toEqual([{
            id: "example.hello",
            version: "1.0.0",
            state: "enabled",
            notLoaded: null,
            descriptor: {id: "example.hello", version: "1.0.0", locations: [], contributions: manifest().contributes as never},
            installed: {id: "example.hello", version: "1.0.0", root: join(w.root, "example.hello", "1.0.0"), digest: expect.stringMatching(/^[0-9a-f]{16}$/u), manifest: manifest("1.0.0", {displayName: "Hello", description: "打个招呼"})},
        }]);
        expect(itemOf(await w.inventory.list(), "example.hello")?.pending).toEqual([]);
    });

    it("兼容起点：插件的范围与起点到当前版本有交集就兼容，安装与启动同一个判断", async () => {
        const w = await world(acmeAt("0.13.0", "0.12.1"));
        const install = async (name: string, range: string) => w.inventory.install(await w.source(name, {...manifest(), name, contributes: [], engines: {acme: range}}));
        // 按旧版本写的、没写上限的、写当前 minor 的都能装。
        expect(await install("built-on-old", "^0.12.1")).toMatchObject({ok: true});
        expect(await install("open-ended", ">=0.1.0")).toMatchObject({ok: true});
        expect(await install("current", "^0.13.0")).toMatchObject({ok: true});
        // 起点之前的、要更新版本的不能装；说明里写出兼容起点。
        const before = await install("before-floor", "^0.11.0");
        expect(before).toMatchObject({ok: false, code: "incompatible-engine"});
        expect(before.ok ? "" : before.detail).toBe("插件要求 Acme ^0.11.0，当前是 0.13.0（兼容 0.12.1 起的插件）");
        expect(await install("newer", "^0.13.5")).toMatchObject({ok: false, code: "incompatible-engine"});

        const startup = await w.restart();
        expect(startup.plugins.filter((plugin) => plugin.notLoaded !== null)).toEqual([]);
        // 插件 API 破了、起点提到 0.13.0：按 0.12 写的不再登记，写当前 minor 的照常。
        const raised = await w.restart({productVersion: "0.13.0", pluginApiSince: "0.13.0"});
        const codes = Object.fromEntries(raised.plugins.map((plugin) => [plugin.id, plugin.notLoaded?.code ?? null]));
        expect(codes).toEqual({"example.built-on-old": "incompatible-engine", "example.current": null, "example.open-ended": null});
        expect(raised.plugins.find((plugin) => plugin.id === "example.built-on-old")?.notLoaded?.detail).toBe("要求 Acme ^0.12.1，当前是 0.13.0");
    });

    it("宿主特性：要宿主没有的特性时拒装、说明写缺什么；装上以后宿主不再有这个特性时不加载；没写 hostFeatures 的照常", async () => {
        const withStages: PlatformProfile = {...acmeAt(PRODUCT), hostFeatures: new Set(["acme.views", "acme.stages"])};
        const plain = await world();
        const missing = await plain.inventory.install(await plain.source("staged", {...manifest(), name: "staged", contributes: [], hostFeatures: ["acme.views", "acme.stages"]}));
        expect(missing).toMatchObject({ok: false, code: "incompatible-engine"});
        expect(missing.ok ? "" : missing.detail).toBe("插件需要 acme.stages，当前 Acme 没有");
        expect(await plain.inventory.install(await plain.source("old", {...manifest(), name: "old", contributes: []}))).toMatchObject({ok: true});

        const w = await world(withStages);
        expect(await w.inventory.install(await w.source("staged", {...manifest(), name: "staged", contributes: [], hostFeatures: ["acme.stages"]}))).toMatchObject({ok: true});
        expect((await w.restart()).plugins.find((plugin) => plugin.id === "example.staged")?.notLoaded).toBeNull();
        const without = await w.restart({profile: acmeAt(PRODUCT)});
        expect(without.plugins.find((plugin) => plugin.id === "example.staged")?.notLoaded).toEqual({code: "incompatible-engine", detail: "需要 acme.stages，当前 Acme 没有"});
    });

    it("拒绝：保留 id、不兼容、清单无效（带字段）、同一版本、源不存在、源在插件目录里、缺入口文件；都不留下文件与记录", async () => {
        const w = await world();
        const reserved = await w.inventory.install(await w.source("reserved", {...manifest(), publisher: "acme"}));
        expect(reserved).toMatchObject({ok: false, code: "manifest-invalid"});
        expect(reserved.ok ? [] : reserved.problems).toEqual([expect.stringMatching(/^publisher：/u)]);
        expect(await w.inventory.install(await w.source("future", manifest("1.0.0", {engines: {acme: ">=2.0.0"}})))).toMatchObject({ok: false, code: "incompatible-engine"});
        const invalid = await w.inventory.install(await w.source("invalid", manifest("1.0")));
        expect(invalid).toMatchObject({ok: false, code: "manifest-invalid"});
        expect(invalid.ok ? [] : invalid.problems).toEqual([expect.stringMatching(/^version：/u)]);
        expect(await w.inventory.install(join(w.base, "sources", "nothing"))).toMatchObject({ok: false, code: "path-rejected"});
        expect(await w.inventory.install(await w.source("no-entry", manifest("1.0.0", {entries: {ui: {location: "browser", main: "dist/ui.js"}}})))).toMatchObject({ok: false, code: "entry-missing"});
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);

        const source = await w.source("hello", manifest());
        expect(await w.inventory.install(source)).toMatchObject({ok: true});
        expect(await w.inventory.install(source)).toMatchObject({ok: false, code: "already-installed"});
        expect(await w.inventory.install(join(w.root, "example.hello", "1.0.0"))).toMatchObject({ok: false, code: "path-rejected"});
        expect(await namesIn(w.root)).toEqual([".staging", "example.hello", "plugins.json"]);
        expect(await namesIn(join(w.root, "example.hello"))).toEqual(["1.0.0"]);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);
    });

    it("安装源在插件目录里时拒绝，目录名以 .. 开头的子目录也算在里面", async () => {
        const w = await world();
        const inside = join(w.root, "..stash", "hello");
        await mkdir(inside, {recursive: true});
        await writeFile(join(inside, "package.json"), JSON.stringify(manifest()));
        expect(await w.inventory.install(inside)).toMatchObject({ok: false, code: "path-rejected"});
    });
});

describe("插件包里的目录（plugin-code-loading 的插件包查询）", () => {
    it("只交回本次启动登记的插件当前版本目录里的目录：真实路径；写法不对、出了目录、是文件、不存在、经过链接、不是登记的插件都是 null；显示名取清单", async () => {
        const w = await world();
        const installed = await w.inventory.install(await w.source("hello", manifest("1.0.0", {displayName: "Hello"}), {"skills/pdf/SKILL.md": "---\nname: pdf\n---\n", "skills/readme.txt": "说明"}));
        if (!installed.ok) throw new Error(JSON.stringify(installed));
        const packages = createPluginPackages(installedPlugins(await w.restart()), ACME_PROFILE.format);
        const version = await realpath(join(w.root, "example.hello", "1.0.0"));
        expect(await packages.directory("example.hello", "skills")).toBe(join(version, "skills"));
        expect(await packages.directory("example.hello", "skills/pdf")).toBe(join(version, "skills", "pdf"));
        for (const path of ["skills/readme.txt", "missing", "", "/skills", "skills/", "./skills", "skills/../skills", "../hello", "skills\\pdf", "file:skills"]) {
            expect([path, await packages.directory("example.hello", path)]).toEqual([path, null]);
        }
        // 安装时拒绝链接；装好之后有人在版本目录里放了链接，查询同样不跟随。
        await symlink(join(version, "skills"), join(version, "linked"));
        expect(await packages.directory("example.hello", "linked/pdf")).toBeNull();
        expect(await packages.directory("example.other", "skills")).toBeNull();
        // 按相对路径找普通文件：同样的写法规则，目录与链接都不算。
        expect(await packages.file("example.hello", "skills/readme.txt")).toBe(join(version, "skills", "readme.txt"));
        for (const path of ["skills", "skills/pdf", "missing.txt", "/skills/readme.txt", "skills/../skills/readme.txt", "linked/SKILL.md"]) {
            expect([path, await packages.file("example.hello", path)]).toEqual([path, null]);
        }
        await symlink(join(version, "skills", "readme.txt"), join(version, "readme-link.txt"));
        expect(await packages.file("example.hello", "readme-link.txt")).toBeNull();
        expect([packages.title("example.hello"), packages.title("example.other")]).toEqual(["Hello", null]);
    });
});

describe("复制范围（输入与前置条件、场景 10）", () => {
    it("files 按 npm 规则：命中目录递归、glob 与排除项、总带 package.json、总排除 node_modules；没有 files 时整目录", async () => {
        const w = await world();
        const source = await w.source("ranged", manifest("1.0.0", {files: ["dist", "*.md", "!dist/test"], entries: {ui: {location: "browser", main: "dist/ui.js"}}}), {
            "dist/ui.js": "",
            "dist/deep/chunk.js": "",
            "dist/test/case.js": "",
            "dist/node_modules/x.js": "",
            "README.md": "",
            "src/ui.ts": "",
        });
        expect(await w.inventory.install(source)).toMatchObject({ok: true});
        const target = join(w.root, "example.hello", "1.0.0");
        expect(await namesIn(target)).toEqual(["README.md", "dist", "package.json"]);
        expect(await namesIn(join(target, "dist"))).toEqual(["deep", "ui.js"]);

        const whole = await w.source("whole", manifest("2.0.0"), {"lib/a.js": "", "node_modules/dep/index.js": "", ".git/HEAD": ""});
        expect(await w.inventory.install(whole)).toMatchObject({ok: true});
        expect(await namesIn(join(w.root, "example.hello", "2.0.0"))).toEqual(["lib", "package.json"]);

        // npm 总是包含的：README、LICENSE 与 main 指向的文件，即使 files 为空。
        const always = await w.source("always", manifest("3.0.0", {files: [], main: "index.js"}), {"index.js": "", "README.md": "", "LICENSE": "", "notes.txt": ""});
        expect(await w.inventory.install(always)).toMatchObject({ok: true});
        expect(await namesIn(join(w.root, "example.hello", "3.0.0"))).toEqual(["LICENSE", "README.md", "index.js", "package.json"]);

        // 总是包含的只是文件：main 指向目录、README 是目录时都不递归复制，目录里的链接也不在范围内。
        const directories = await w.source("always-directories", manifest("4.0.0", {files: [], main: "lib"}), {"lib/a.js": "", "README.md/inner.txt": ""});
        await symlink(join(directories, "lib", "a.js"), join(directories, "lib", "link.js"));
        expect(await w.inventory.install(directories)).toMatchObject({ok: true});
        expect(await namesIn(join(w.root, "example.hello", "4.0.0"))).toEqual(["package.json"]);
    });

    it("files 写了 npm 的扩展 glob：清单无效，不静默少复制", async () => {
        const w = await world();
        const source = await w.source("extglob", manifest("1.0.0", {files: ["+(dist|lib)"]}), {"dist/a.js": "", "lib/b.js": ""});
        expect(await w.inventory.install(source)).toMatchObject({ok: false, code: "manifest-invalid"});
        expect(await w.inventory.install(await w.source("negated-extglob", manifest("1.0.0", {files: ["dist", "!(src)"]}), {"dist/a.js": ""}))).toMatchObject({ok: false, code: "manifest-invalid"});
        // 没有配对的括号不是扩展 glob，是文件名里的普通字符。
        const literal = await w.source("literal", manifest("1.0.0", {files: ["x@(draft.txt"]}), {"x@(draft.txt": ""});
        expect(await w.inventory.install(literal)).toMatchObject({ok: true});
        expect(await namesIn(join(w.root, "example.hello", "1.0.0"))).toEqual(["package.json", "x@(draft.txt"]);
    });

    it("复制范围内的符号链接被拒：中间目录、末级文件、package.json 本身；范围外的链接不影响安装", async () => {
        const w = await world();
        const outside = join(w.base, "outside");
        await mkdir(outside, {recursive: true});
        await writeFile(join(outside, "ui.js"), "");

        const middle = await w.source("middle", manifest("1.0.0", {files: ["lib/ui.js"]}));
        await symlink(outside, join(middle, "lib"));
        expect(await w.inventory.install(middle)).toMatchObject({ok: false, code: "path-rejected"});

        const leaf = await w.source("leaf", manifest("1.0.0", {files: ["dist"]}), {"dist/a.js": ""});
        await symlink(join(outside, "ui.js"), join(leaf, "dist", "ui.js"));
        expect(await w.inventory.install(leaf)).toMatchObject({ok: false, code: "path-rejected"});

        const linkedManifest = join(w.base, "sources", "linked-manifest");
        await mkdir(linkedManifest, {recursive: true});
        await writeFile(join(outside, "package.json"), JSON.stringify(manifest()));
        await symlink(join(outside, "package.json"), join(linkedManifest, "package.json"));
        expect(await w.inventory.install(linkedManifest)).toMatchObject({ok: false, code: "path-rejected"});

        const unrelated = await w.source("unrelated", manifest("1.0.0", {files: ["dist"]}), {"dist/a.js": ""});
        await symlink(outside, join(unrelated, "docs"));
        expect(await w.inventory.install(unrelated)).toMatchObject({ok: true});

        // 排除项剪掉的目录不在范围内，里面的链接同样不影响安装。
        const excluded = await w.source("excluded", manifest("2.0.0", {files: ["dist", "!dist/tests"]}), {"dist/a.js": ""});
        await mkdir(join(excluded, "dist", "tests"), {recursive: true});
        await symlink(join(outside, "ui.js"), join(excluded, "dist", "tests", "link.js"));
        expect(await w.inventory.install(excluded)).toMatchObject({ok: true});
        expect(await namesIn(join(w.base, "state", "plugins", "example.hello", "2.0.0", "dist"))).toEqual(["a.js"]);
        expect(await namesIn(join(w.base, "state", "plugins", ".staging"))).toEqual([]);
    });

    it("复制中途失败：copy-failed，准备目录删除，不留登记表记录", async () => {
        const w = await world();
        const source = await w.source("unreadable", manifest(), {"secret.js": ""});
        await chmod(join(source, "secret.js"), 0o000);
        try {
            expect(await w.inventory.install(source)).toMatchObject({ok: false, code: "copy-failed"});
        } finally {
            await chmod(join(source, "secret.js"), 0o644);
        }
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);
        expect(await exists(join(w.root, "example.hello"))).toBe(false);
    });
});

describe("消息目录（catalog-invalid）", () => {
    const L10N = {l10n: {source: "zh-CN", locales: ["zh-CN", "en-US"]}};
    const GOOD = {"locales/zh-CN.json": JSON.stringify({manifest: {displayName: "你好"}}), "locales/en-US.json": JSON.stringify({manifest: {displayName: "Hello"}})};

    it("清单列出的目录随复制范围装进版本目录；装好之后目录坏了，重启照常登记（目录问题由窗口报告）", async () => {
        const w = await world();
        const source = await w.source("catalogs", manifest("1.0.0", {...L10N, files: ["locales"]}), GOOD);
        expect(await w.inventory.inspect(source)).toMatchObject({ok: true, value: {relation: "install"}});
        expect(await w.inventory.install(source)).toMatchObject({ok: true});
        const target = join(w.root, "example.hello", "1.0.0");
        expect(await namesIn(join(target, "locales"))).toEqual(["en-US.json", "zh-CN.json"]);

        await writeFile(join(target, "locales", "en-US.json"), "{坏了");
        await rm(join(target, "locales", "zh-CN.json"));
        const startup = await w.restart();
        expect(startup.plugins.map((plugin) => [plugin.id, plugin.notLoaded])).toEqual([["example.hello", null]]);
    });

    it("手写清单的坏目录：预览与安装都返回 catalog-invalid，逐条问题带文件与键路径；不留下文件与记录", async () => {
        const w = await world();
        const cases: Array<[string, Readonly<Record<string, string>>, RegExp]> = [
            ["leaf", {...GOOD, "locales/en-US.json": JSON.stringify({menu: {open: 1}})}, /^locales\/en-US\.json：menu\.open：/u],
            ["json", {...GOOD, "locales/en-US.json": "{"}, /^locales\/en-US\.json：不是合法的 JSON/u],
            ["source", {"locales/en-US.json": GOOD["locales/en-US.json"]}, /^locales\/zh-CN\.json：清单 l10n\.locales 列出了这种语言，但没有这个文件/u],
            ["colon", {...GOOD, "locales/zh-CN.json": JSON.stringify({"menu:open": "打开"})}, /^locales\/zh-CN\.json：menu:open：键不能含 :/u],
            ["nesting", {...GOOD, "locales/zh-CN.json": JSON.stringify({open: "见 $t(other)"})}, /^locales\/zh-CN\.json：open：值不能含 \$t\(/u],
            ["proto", {...GOOD, "locales/zh-CN.json": "{\"menu\":{\"__proto__\":\"x\"}}"}, /^locales\/zh-CN\.json：menu\.__proto__：键不能是 __proto__/u],
        ];
        for (const [name, files, problem] of cases) {
            const source = await w.source(name, manifest("1.0.0", L10N), files);
            for (const result of [await w.inventory.inspect(source), await w.inventory.install(source)]) {
                expect(result).toMatchObject({ok: false, code: "catalog-invalid"});
                expect(result.ok ? [] : result.problems).toEqual([expect.stringMatching(problem)]);
            }
        }
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);
        expect(await exists(join(w.root, "example.hello"))).toBe(false);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);
    });

    it("files 漏了目录文件：安装源里的目录没问题，预览通过；复制范围里缺目录，安装拒绝，不留下版本目录与登记", async () => {
        const w = await world();
        const source = await w.source("omitted", manifest("1.0.0", {...L10N, files: ["dist"], entries: {ui: {location: "browser", main: "dist/ui.js"}}}), {...GOOD, "dist/ui.js": ""});
        expect(await w.inventory.inspect(source)).toMatchObject({ok: true});
        const installed = await w.inventory.install(source);
        expect(installed).toMatchObject({ok: false, code: "catalog-invalid"});
        expect(installed.ok ? [] : installed.problems).toEqual([expect.stringMatching(/^locales\/zh-CN\.json：/u), expect.stringMatching(/^locales\/en-US\.json：/u)]);
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);
        expect(await exists(join(w.root, "example.hello"))).toBe(false);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);
    });
});

describe("消息目录的读取边界（catalog-invalid）", () => {
    const L10N = {l10n: {source: "zh-CN", locales: ["zh-CN"]}};

    it("目录文件不是合法 UTF-8：预览与安装都拒绝，不把坏字节换成 U+FFFD 后放行", async () => {
        const w = await world();
        const source = await w.source("bad-utf8", manifest("1.0.0", L10N), {"locales/zh-CN.json": "x"});
        await writeFile(join(source, "locales", "zh-CN.json"), Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]));
        for (const result of [await w.inventory.inspect(source), await w.inventory.install(source)]) {
            expect(result).toMatchObject({ok: false, code: "catalog-invalid"});
            expect(result.ok ? [] : result.problems).toEqual(["locales/zh-CN.json：不是合法的 UTF-8"]);
        }
    });

    it("locales 本身是指向插件目录之外的符号链接：预览与安装都归为 catalog-invalid", async () => {
        const w = await world();
        const source = await w.source("linked", manifest("1.0.0", L10N), {"other/zh-CN.json": JSON.stringify({a: "b"})});
        await symlink(join(source, "other"), join(source, "locales"));
        for (const result of [await w.inventory.inspect(source), await w.inventory.install(source)]) {
            expect(result).toMatchObject({ok: false, code: "catalog-invalid"});
            expect(result.ok ? [] : result.problems).toEqual(["locales：是符号链接"]);
        }
    });
});

describe("升级（输出 8、场景 12、16）", () => {
    it("安装另一版本记为待切换；待切换期间再换版本时先改登记表、再删被取代的目录；重启后切到新版本、删旧目录", async () => {
        const w = await world();
        expect(await w.inventory.install(await w.source("v1", manifest("1.0.0")))).toMatchObject({ok: true});
        await w.restart();
        const v2 = await w.inventory.install(await w.source("v2", manifest("2.0.0")));
        expect(v2).toMatchObject({ok: true, value: {version: "1.0.0", pending: [{kind: "upgrade", version: "2.0.0"}]}});
        const v3 = await w.inventory.install(await w.source("v3", manifest("3.0.0")));
        expect(v3).toMatchObject({ok: true, value: {version: "1.0.0", pending: [{kind: "upgrade", version: "3.0.0"}]}});
        expect(await namesIn(join(w.root, "example.hello"))).toEqual(["1.0.0", "3.0.0"]);
        // 与当前版本或待切换版本相同而内容不同都拒绝：待切换不能靠再装旧版本撤销（内容相同只换来源，见下一组）。
        // 确认之前的预览：只读，区分升级与降级，冲突照样报出。
        expect(await w.inventory.inspect(await w.source("v4", manifest("4.0.0")))).toMatchObject({ok: true, value: {id: "example.hello", version: "4.0.0", installed: "1.0.0", relation: "upgrade", blocked: [], unchecked: []}});
        expect(await w.inventory.inspect(await w.source("v0", manifest("0.9.0")))).toMatchObject({ok: true, value: {id: "example.hello", version: "0.9.0", installed: "1.0.0", relation: "downgrade", blocked: [], unchecked: []}});
        expect(await w.inventory.inspect(await w.source("v3-peek", manifest("3.0.0"), {"other.txt": "不同的内容"}))).toMatchObject({ok: false, code: "already-installed"});
        // 只差构建元数据的版本不是降级；`v1.0.0` 这类非规范写法不是合法版本，免得同一版本装成两个目录。
        expect(await w.inventory.inspect(await w.source("v1-build", manifest("1.0.0+build.2")))).toMatchObject({ok: true, value: {relation: "upgrade", blocked: [], unchecked: []}});
        expect(await w.inventory.inspect(await w.source("v1-alias", manifest("v1.0.0")))).toMatchObject({ok: false, code: "manifest-invalid"});
        expect(await namesIn(join(w.root, "example.hello"))).toEqual(["1.0.0", "3.0.0"]);
        expect(await w.inventory.install(await w.source("v1-again", manifest("1.0.0"), {"other.txt": "不同的内容"}))).toMatchObject({ok: false, code: "already-installed"});
        expect(await w.inventory.install(await w.source("v3-again", manifest("3.0.0"), {"other.txt": "不同的内容"}))).toMatchObject({ok: false, code: "already-installed"});

        const startup = await w.restart();
        expect(startup.plugins).toMatchObject([{id: "example.hello", version: "3.0.0", state: "enabled"}]);
        expect(await w.record()).toMatchObject({plugins: {"example.hello": {version: "3.0.0", pendingVersion: null}}});
        expect(await namesIn(join(w.root, "example.hello"))).toEqual(["3.0.0"]);
        expect(w.diagnostics.some((record) => record.event === "plugins.upgrade.switched")).toBe(true);
    });

    it("登记表记下目录指纹与来源：指纹是准备目录的 directoryDigest，待切换版本的指纹重启时挪进 contentHash，被取代的待切换版本的指纹随它换掉", async () => {
        const w = await world();
        const digestOf = (version: string) => directoryDigest(join(w.root, "example.hello", version));
        const entry = async () => ((await w.record()) as {plugins: Record<string, Record<string, unknown>>}).plugins["example.hello"]!;

        const first = await w.source("v1", manifest("1.0.0"), {"a.txt": "一"});
        await w.inventory.install(first);
        expect(await entry()).toMatchObject({contentHash: await digestOf("1.0.0"), pendingContentHash: null, pinned: false});
        await w.restart();

        const second = await w.source("v2", manifest("2.0.0"), {"a.txt": "二"});
        await w.inventory.install(second);
        const afterSecond = await entry();
        expect(afterSecond).toMatchObject({contentHash: await digestOf("1.0.0"), pendingContentHash: await digestOf("2.0.0"), origin: {kind: "local", path: await realpath(second)}});
        expect(afterSecond.pendingContentHash).not.toBe(afterSecond.contentHash);

        // 再换一个待切换版本：指纹与来源都跟着换成最后一次安装的。
        const third = await w.source("v3", manifest("3.0.0"), {"a.txt": "三"});
        await w.inventory.install(third);
        expect(await entry()).toMatchObject({contentHash: await digestOf("1.0.0"), pendingContentHash: await digestOf("3.0.0"), origin: {kind: "local", path: await realpath(third)}});

        await w.restart();
        expect(await entry()).toMatchObject({version: "3.0.0", pendingVersion: null, contentHash: await digestOf("3.0.0"), pendingContentHash: null});
    });

    it("首次安装后、重启之前又换了版本：列表写重启后要装上的版本", async () => {
        const w = await world();
        await w.inventory.install(await w.source("v1", manifest("1.0.0")));
        await w.inventory.setEnabled("example.hello", false);
        const v2 = await w.inventory.install(await w.source("v2", manifest("2.0.0")));
        expect(v2).toMatchObject({ok: true, value: {version: "2.0.0", pending: [{kind: "install"}, {kind: "disable"}]}});
        expect(itemOf(await w.inventory.list(), "example.hello")).toMatchObject({version: "2.0.0", pending: [{kind: "install"}, {kind: "disable"}]});
        expect((await w.restart()).plugins).toMatchObject([{id: "example.hello", version: "2.0.0", state: "disabled"}]);
    });

    it("已禁用的插件升级后仍为已禁用，只切换文件与登记", async () => {
        const w = await world();
        await w.inventory.install(await w.source("v1", manifest("1.0.0")));
        await w.restart();
        await w.inventory.setEnabled("example.hello", false);
        await w.inventory.install(await w.source("v2", manifest("2.0.0")));
        const startup = await w.restart();
        expect(startup.plugins).toEqual([{id: "example.hello", version: "2.0.0", state: "disabled", descriptor: null, installed: null, notLoaded: null}]);
    });
});

describe("来源与预览的新事实（plugin-sources 输出 11、13、14）", () => {
    const entryOf = async (w: World) => ((await w.record()) as {plugins: Record<string, Record<string, unknown>>}).plugins["example.hello"]!;

    it("预览带发布者、显示名、仓库、贡献摘要与来源；首次安装没有已装来源；调用方给的来源与固定写进登记表，不给时是源文件夹", async () => {
        const w = await world();
        const source = await w.source("hello", manifest("1.0.0", {displayName: "Hello", repository: "https://example.com/hello"}));
        const archive: Origin = {kind: "local", path: null, file: true};
        expect(await w.inventory.inspect(source, {origin: archive})).toMatchObject({ok: true, value: {
            id: "example.hello", publisher: "example", displayName: "Hello", repository: "https://example.com/hello",
            contributes: {serverCode: false, browserCode: false, agentTools: 0},
            origin: archive, originFrom: null, modified: false, repositoryChanged: false, previousRepository: null, addedContributions: {serverCode: false, agentTools: 0},
        }});
        // 不给来源时预览的来源是源文件夹的真实路径。
        expect(await w.inventory.inspect(source)).toMatchObject({ok: true, value: {origin: {kind: "local", path: await realpath(source), file: false}}});
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);

        expect(await w.inventory.install(source, {origin: archive, pinned: true})).toMatchObject({ok: true});
        expect(await entryOf(w)).toMatchObject({origin: archive, pinned: true});
    });

    it("列表里第三方插件带发布者、仓库与贡献摘要（与预览同取法），内置插件没有这三项", async () => {
        const w = await world();
        const source = await w.source("hello", manifest("1.0.0", {displayName: "Hello", repository: "https://example.com/hello"}));
        expect(await w.inventory.install(source)).toMatchObject({ok: true});
        const listed = await w.inventory.list();
        expect(itemOf(listed, "example.hello")).toMatchObject({publisher: "example", repository: "https://example.com/hello", contributes: {serverCode: false, browserCode: false, agentTools: 0}});
        const builtin = itemOf(listed, "acme.settings");
        expect(builtin).not.toHaveProperty("publisher");
        expect(builtin).not.toHaveProperty("repository");
        expect(builtin).not.toHaveProperty("contributes");
    });

    it("升级预览：已装目标版本的来源、已装目录被改过、仓库地址变了、新增的服务端代码与 Agent 工具个数", async () => {
        const w = await world();
        const tools = (count: number) => Array.from({length: count}, (_, index) => ({capability: "agent.tools", id: `example.hello/tool-${String(index)}`, declaration: {}}));
        const first = await w.source("v1", manifest("1.0.0", {repository: "https://example.com/hello", contributes: tools(1)}));
        expect(await w.inventory.install(first)).toMatchObject({ok: true});
        await w.restart();
        const next = await w.source("v2", manifest("2.0.0", {repository: "https://example.com/other", contributes: tools(3), entries: {server: {location: "server", main: "dist/server.js"}}}), {"dist/server.js": "export {};"});

        expect(await w.inventory.inspect(next)).toMatchObject({ok: true, value: {
            relation: "upgrade",
            originFrom: {kind: "local", path: await realpath(first), file: false},
            modified: false, repositoryChanged: true, previousRepository: "https://example.com/hello", addedContributions: {serverCode: true, agentTools: 2},
        }});

        // 已装目录里的文件被改过：指纹与登记的不符。
        await writeFile(join(w.root, "example.hello", "1.0.0", "package.json"), JSON.stringify(manifest("1.0.0", {repository: "https://example.com/hello", contributes: tools(1), description: "手改过"})));
        expect(await w.inventory.inspect(next)).toMatchObject({ok: true, value: {modified: true}});
        // 去掉仓库地址也算变了；已装版本没写地址时换成什么都不算。
        const noRepository = await w.source("v3", manifest("3.0.0", {contributes: tools(1)}));
        expect(await w.inventory.inspect(noRepository)).toMatchObject({ok: true, value: {repositoryChanged: true, repository: null, previousRepository: "https://example.com/hello"}});
    });

    it("同版本只换来源：内容相同时预览为 same-content、安装只改登记表的来源与固定、不复制；内容不同仍是 already-installed", async () => {
        const w = await world();
        const first = await w.source("first", manifest("1.0.0"), {"a.txt": "一"});
        expect(await w.inventory.install(first)).toMatchObject({ok: true});
        await w.restart();
        const before = await entryOf(w);

        // 内容相同的另一个文件夹：来源换了、版本目录没动。
        const copy = await w.source("copy", manifest("1.0.0"), {"a.txt": "一"});
        const preview = await w.inventory.inspect(copy);
        expect(preview).toMatchObject({ok: true, value: {relation: "same-content", installed: "1.0.0", originFrom: {kind: "local", path: await realpath(first)}, origin: {kind: "local", path: await realpath(copy)}}});
        expect(await entryOf(w)).toEqual(before);
        const marker = join(w.root, "example.hello", "1.0.0", "marker.txt");
        await writeFile(marker, "留着");
        // 目录被手改过之后内容不再相同：同版本换来源回到 already-installed。
        expect(await w.inventory.install(copy)).toMatchObject({ok: false, code: "already-installed"});
        await rm(marker);

        const changed = await w.inventory.install(copy, {pinned: true});
        expect(changed).toMatchObject({ok: true, value: {id: "example.hello", version: "1.0.0", pending: []}});
        expect(await entryOf(w)).toMatchObject({version: "1.0.0", pendingVersion: null, origin: {kind: "local", path: await realpath(copy)}, pinned: true, contentHash: before.contentHash});
        expect(await namesIn(join(w.root, "example.hello"))).toEqual(["1.0.0"]);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);

        // 来源与上次相同，或内容不同：照旧 already-installed。
        expect(await w.inventory.install(copy, {pinned: true})).toMatchObject({ok: false, code: "already-installed"});
        const other = await w.source("other", manifest("1.0.0"), {"a.txt": "二"});
        expect(await w.inventory.inspect(other)).toMatchObject({ok: false, code: "already-installed"});
        expect(await w.inventory.install(other)).toMatchObject({ok: false, code: "already-installed"});
    });

    it("同版本换来源时目标是待切换版本：只改待切换版本的指纹，不动当前版本", async () => {
        const w = await world();
        await w.inventory.install(await w.source("v1", manifest("1.0.0")));
        await w.restart();
        await w.inventory.install(await w.source("v2", manifest("2.0.0"), {"a.txt": "二"}));
        const before = await entryOf(w);
        const again = await w.source("v2-again", manifest("2.0.0"), {"a.txt": "二"});
        expect(await w.inventory.inspect(again)).toMatchObject({ok: true, value: {relation: "same-content", installed: "2.0.0"}});
        expect(await w.inventory.install(again)).toMatchObject({ok: true, value: {version: "1.0.0", pending: [{kind: "upgrade", version: "2.0.0"}]}});
        expect(await entryOf(w)).toMatchObject({version: "1.0.0", pendingVersion: "2.0.0", origin: {kind: "local", path: await realpath(again)}, contentHash: before.contentHash, pendingContentHash: before.pendingContentHash});
    });

    it("复制范围与插件包、上传同一套路径与上限规则：Windows 保留名是 path-rejected，超过单个文件上限是 copy-failed；都不复制、不登记", async () => {
        const w = await world();
        expect(await w.inventory.install(await w.source("reserved", manifest("1.0.0"), {"aux.txt": "x"}))).toMatchObject({ok: false, code: "path-rejected"});
        expect(await w.inventory.install(await w.source("big", manifest("1.0.0"), {"data.bin": "x".repeat(32 * 1024 * 1024 + 1)}))).toMatchObject({ok: false, code: "copy-failed"});
        expect(await exists(join(w.root, "plugins.json"))).toBe(false);
        expect(await namesIn(join(w.root, ".staging"))).toEqual([]);
    });
});

describe("启停与卸载（输出 3、4、场景 13、14、16）", () => {
    it("启用与禁用互相覆盖；内置插件 builtin-fixed；未安装 not-installed", async () => {
        const w = await world();
        await w.inventory.install(await w.source("hello", manifest()));
        await w.restart();
        expect(await w.inventory.setEnabled("example.hello", false)).toMatchObject({ok: true, value: {state: "disabled", pending: [{kind: "disable"}]}});
        expect(await w.inventory.setEnabled("example.hello", true)).toMatchObject({ok: true, value: {state: "enabled", pending: []}});
        await w.inventory.setEnabled("example.hello", false);
        expect((await w.restart()).plugins).toMatchObject([{state: "disabled", descriptor: null}]);
        expect(await w.inventory.setEnabled("acme.settings", false)).toMatchObject({ok: false, code: "builtin-fixed"});
        expect(await w.inventory.uninstall("acme.settings")).toMatchObject({ok: false, code: "builtin-fixed"});
        expect(await w.inventory.setEnabled("example.missing", true)).toMatchObject({ok: false, code: "not-installed"});
        expect(await w.inventory.uninstall("example.missing")).toMatchObject({ok: false, code: "not-installed"});
    });

    it("卸载只标记卸载中、本次不删文件；卸载中再安装或启停被拒；重启后删目录并移除记录", async () => {
        const w = await world();
        const source = await w.source("hello", manifest());
        await w.inventory.install(source);
        await w.restart();
        expect(await w.inventory.uninstall("example.hello")).toMatchObject({ok: true, value: {state: "uninstalling", pending: [{kind: "uninstall"}]}});
        expect(await exists(join(w.root, "example.hello", "1.0.0", "package.json"))).toBe(true);
        expect(await w.inventory.install(source)).toMatchObject({ok: false, code: "uninstall-pending"});
        expect(await w.inventory.install(await w.source("v2", manifest("2.0.0")))).toMatchObject({ok: false, code: "uninstall-pending"});
        expect(await w.inventory.setEnabled("example.hello", true)).toMatchObject({ok: false, code: "uninstall-pending"});

        expect((await w.restart()).plugins).toEqual([]);
        expect(await w.record()).toEqual({schema: "acme.plugins/v2", plugins: {}});
        expect(await exists(join(w.root, "example.hello"))).toBe(false);
        expect(await w.inventory.install(source)).toMatchObject({ok: true});
    });
});

describe("启动时的登记（输出 6、7）与回收（提交点表）", () => {
    it("不兼容、清单无效、入口文件缺失与安全模式不登记，原因可查，用户状态不变；有入口的插件照常登记", async () => {
        const w = await world();
        await w.inventory.install(await w.source("hello", manifest()));
        await w.inventory.install(await w.source("entries", {...manifest(), name: "entries", contributes: [], entries: {ui: {location: "browser", main: "ui.js"}}}, {"ui.js": ""}));
        await w.inventory.install(await w.source("broken", {...manifest(), name: "broken"}));
        await writeFile(join(w.root, "example.broken", "1.0.0", "package.json"), "{");
        await w.inventory.install(await w.source("lost", {...manifest(), name: "lost", contributes: [], entries: {ui: {location: "browser", main: "ui.js"}}}, {"ui.js": ""}));
        await rm(join(w.root, "example.lost", "1.0.0", "ui.js"));

        const startup = await w.restart();
        expect(startup.plugins.map((plugin) => [plugin.id, plugin.notLoaded?.code ?? null, plugin.descriptor === null])).toEqual([
            ["example.broken", "manifest-invalid", true],
            ["example.entries", null, false],
            ["example.hello", null, false],
            // 安装时有、之后被删掉的入口文件：与安装时同一个码。
            ["example.lost", "entry-missing", true],
        ]);

        const older = await w.restart({productVersion: "0.0.9"});
        expect(older.plugins.find((plugin) => plugin.id === "example.hello")).toMatchObject({state: "enabled", descriptor: null, notLoaded: {code: "incompatible-engine"}});
        expect(itemOf(await w.inventory.list(), "example.hello")).toMatchObject({state: "enabled", notLoaded: {code: "incompatible-engine"}});

        const safe = await w.restart({safeMode: true});
        expect(safe.plugins.every((plugin) => plugin.descriptor === null && plugin.notLoaded?.code === "safe-mode")).toBe(true);
        expect((await w.inventory.list()).ok && (await w.inventory.list())).toMatchObject({value: {safeMode: true}});
        // 安全模式下可以禁用与卸载。
        expect(await w.inventory.setEnabled("example.hello", false)).toMatchObject({ok: true});
        expect(await w.inventory.uninstall("example.broken")).toMatchObject({ok: true});
    });

    it("回收：没被引用的版本目录、没有记录的插件目录、登记表的临时文件、没持锁的准备目录；别的进程持锁的准备目录保留", async () => {
        const w = await world();
        await w.inventory.install(await w.source("hello", manifest()));
        await mkdir(join(w.root, "example.hello", "0.9.0"), {recursive: true});
        await mkdir(join(w.root, "example.ghost", "1.0.0"), {recursive: true});
        await writeFile(join(w.root, ".plugins.json.0000.tmp"), "{");
        await mkdir(join(w.root, ".staging", "crashed"), {recursive: true});
        await mkdir(join(w.root, ".staging", "preparing"), {recursive: true});
        const held = join(w.root, ".staging", "preparing.lock");
        const release = await lock(held, {realpath: false, lockfilePath: held});
        try {
            await w.restart();
            expect(await namesIn(w.root)).toEqual([".staging", "example.hello", "plugins.json"]);
            expect(await namesIn(join(w.root, "example.hello"))).toEqual(["1.0.0"]);
            expect(await namesIn(join(w.root, ".staging"))).toEqual(["preparing", "preparing.lock"]);
        } finally {
            await release();
        }
    });

    it("登记表无效：不加载任何第三方插件、不动任何文件；管理操作 registry-failed", async () => {
        const w = await world();
        await w.inventory.install(await w.source("hello", manifest()));
        await writeFile(join(w.root, "plugins.json"), JSON.stringify({schema: "acme.plugins/v0"}));
        const startup = await w.restart();
        expect(startup).toMatchObject({plugins: [], registryProblem: expect.stringContaining("acme.plugins/v2")});
        expect(await exists(join(w.root, "example.hello", "1.0.0", "package.json"))).toBe(true);
        expect(await w.inventory.list()).toMatchObject({ok: false, code: "registry-failed"});
        expect(await w.inventory.install(await w.source("other", {...manifest(), name: "other"}))).toMatchObject({ok: false, code: "registry-failed"});
        expect(JSON.parse(await readFile(join(w.root, "plugins.json"), "utf8"))).toEqual({schema: "acme.plugins/v0"});
    });

    it("来源的种类认不出时只那一项按本地处理，整表照常可用；预留的 extra 写回时原样带上；没有待切换版本却有它的指纹则整表不可用", async () => {
        const w = await world();
        const source = await w.source("hello", manifest("1.0.0"));
        await w.inventory.install(source);
        const entry = ((await w.record()) as {plugins: Record<string, Record<string, unknown>>}).plugins["example.hello"]!;
        const written = (change: Record<string, unknown>) => writeFile(join(w.root, "plugins.json"), JSON.stringify({schema: "acme.plugins/v2", plugins: {"example.hello": {...entry, ...change}}}));

        await written({origin: {kind: "from-the-future", url: "x"}, extra: {signature: "abc"}});
        expect((await w.restart()).registryProblem).toBeNull();
        expect(await w.inventory.setEnabled("example.hello", false)).toMatchObject({ok: true});
        expect(await w.record()).toMatchObject({plugins: {"example.hello": {state: "disabled", origin: {kind: "local", path: null, file: false}, extra: {signature: "abc"}}}});

        await written({pendingVersion: null, pendingContentHash: "0123456789abcdef"});
        expect((await w.restart()).registryProblem).toEqual(expect.any(String));
    });

    it("登记表里的 id 或版本不能当路径用：整表不可用，启动不删安装根之外的任何东西", async () => {
        const w = await world();
        const victim = join(w.base, "state", "user-data");
        await mkdir(victim, {recursive: true});
        await writeFile(join(victim, "keep.txt"), "作品数据");
        await mkdir(w.root, {recursive: true});
        for (const plugins of [
            {"../user-data": {...ENTRY_FIELDS, version: "1.0.0", state: "uninstalling"}},
            {"example.hello": {...ENTRY_FIELDS, version: "../../user-data", state: "enabled"}},
        ]) {
            await writeFile(join(w.root, "plugins.json"), JSON.stringify({schema: "acme.plugins/v2", plugins}));
            expect((await w.restart()).registryProblem).toEqual(expect.any(String));
            expect(await readFile(join(victim, "keep.txt"), "utf8")).toBe("作品数据");
        }
    });

    it("安装根里的目录换成了指向外面的符号链接：安装与回收都不跟着链接删改", async () => {
        const w = await world();
        const victim = join(w.base, "state", "user-data");
        await mkdir(join(victim, "1.0.0"), {recursive: true});
        await mkdir(join(victim, "draft"), {recursive: true});
        await writeFile(join(victim, "1.0.0", "keep.txt"), "作品数据");
        await writeFile(join(victim, "draft", "keep.txt"), "作品数据");
        await mkdir(w.root, {recursive: true});
        await symlink(victim, join(w.root, "example.hello"));
        expect(await w.inventory.install(await w.source("hello", manifest()))).toMatchObject({ok: false, code: "copy-failed"});
        await rm(join(w.root, ".staging"), {recursive: true});
        await symlink(victim, join(w.root, ".staging"));
        await w.restart();
        expect(await namesIn(victim)).toEqual(["1.0.0", "draft"]);
        expect(await readFile(join(victim, "1.0.0", "keep.txt"), "utf8")).toBe("作品数据");
        expect(await readFile(join(victim, "draft", "keep.txt"), "utf8")).toBe("作品数据");
    });
});

describe("服务端运行时命令行写登记表（场景 15）", () => {
    it("两个进程（服务端的插件页与命令行，或两个命令行）同时安装不同插件，登记表两条都在", async () => {
        const w = await world();
        const sources = [
            await w.source("a", {...manifest(), name: "alpha"}, Object.fromEntries(Array.from({length: 40}, (_, index) => [`dist/${String(index)}.js`, "x".repeat(4096)]))),
            await w.source("b", {...manifest(), name: "beta"}, Object.fromEntries(Array.from({length: 40}, (_, index) => [`dist/${String(index)}.js`, "y".repeat(4096)]))),
        ];
        const children = sources.map((source) => Bun.spawn({
            cmd: [process.execPath, join(import.meta.dir, "testing", "install-child.ts"), w.root, source],
            stdout: "pipe",
            stderr: "pipe",
        }));
        const outputs = await Promise.all(children.map(async (child) => ({code: await child.exited, out: await new Response(child.stdout).text(), err: await new Response(child.stderr).text()})));
        for (const output of outputs) expect(output, output.err).toMatchObject({code: 0, out: expect.stringContaining("\"ok\":true")});
        expect(Object.keys(((await w.record()) as {plugins: Record<string, unknown>}).plugins).sort()).toEqual(["example.alpha", "example.beta"]);
    });

    it("安装根只读：拿不到登记表锁，照常只读启动并登记插件，原因进诊断", async () => {
        const w = await world();
        await w.inventory.install(await w.source("v1", manifest("1.0.0"), {"web.js": "v1"}));
        await chmod(w.root, 0o555);
        try {
            const startup = await w.restart();
            expect(startup.plugins.map((plugin) => plugin.id)).toEqual(["example.hello"]);
            expect(w.diagnostics.map((record) => record.event)).toContain("plugins.startup.unlocked");
        } finally {
            await chmod(w.root, 0o755);
        }
    });

    it("升级预览：同一插件的几个入口原因不同，各占一行，范围与服务只跟着自己的入口", async () => {
        const w = await world();
        const plugin = (name: string, version: string, extra: Record<string, unknown> = {}) => ({...manifest(version), name, contributes: [], ...extra});
        await w.inventory.install(await w.source("tts1", plugin("tts", "1.0.0", {entries: {main: {location: "server", main: "main.js", provides: ["example.tts/voice", "example.tts/other"]}}}), {"main.js": ""}));
        await w.inventory.install(await w.source("reader", plugin("reader", "1.0.0", {
            entries: {a: {location: "server", main: "a.js", requires: ["example.tts/voice"]}, b: {location: "server", main: "b.js", requires: ["example.tts/other"]}},
            pluginVersions: {"example.tts": "^1.0.0"},
        }), {"a.js": "", "b.js": ""}));
        await w.restart();
        // tts 升到范围外、并且不再提供 other：reader 的 a 入口版本不符，b 入口缺服务，各占一行。
        const preview = await w.inventory.inspect(await w.source("tts2", plugin("tts", "2.0.0", {entries: {main: {location: "server", main: "main.js", provides: ["example.tts/voice"]}}}), {"main.js": ""}));
        expect(preview).toMatchObject({ok: true, value: {blocked: [
            {plugin: "example.reader", entries: ["a"], reason: "version-mismatch", range: "^1.0.0"},
            {plugin: "example.reader", entries: ["b"], reason: "missing-service", service: "example.tts/other"},
        ]}});
    });

    it("升级预览列出重启后会受阻的插件（plugin-install 输出 8.1）：版本不符的与经它传递受阻的；禁用的不算；读不了清单的列为没核对", async () => {
        const w = await world();
        const entry = (extra: Record<string, unknown>) => ({entries: {main: {location: "server", main: "main.js", ...extra}}});
        const plugin = (name: string, version: string, extra: Record<string, unknown> = {}) => ({...manifest(version), name, contributes: [], ...extra});
        await w.inventory.install(await w.source("tts1", plugin("tts", "1.0.0", entry({provides: ["example.tts/voice"]})), {"main.js": ""}));
        await w.inventory.install(await w.source("reader", plugin("reader", "1.0.0", {...entry({requires: ["example.tts/voice"], provides: ["example.reader/text"]}), pluginVersions: {"example.tts": "^1.0.0"}}), {"main.js": ""}));
        await w.inventory.install(await w.source("panel", plugin("panel", "1.0.0", entry({requires: ["example.reader/text"]})), {"main.js": ""}));
        await w.inventory.install(await w.source("off", plugin("off", "1.0.0", {...entry({requires: ["example.tts/voice"]}), pluginVersions: {"example.tts": "^1.0.0"}}), {"main.js": ""}));
        await w.inventory.install(await w.source("broken", plugin("broken", "1.0.0"), {}));
        await w.restart();
        expect(await w.inventory.setEnabled("example.off", false)).toMatchObject({ok: true});
        await writeFile(join(w.root, "example.broken", "1.0.0", "package.json"), "{");

        const preview = await w.inventory.inspect(await w.source("tts2", plugin("tts", "2.0.0", entry({provides: ["example.tts/voice"]})), {"main.js": ""}));
        expect(preview).toMatchObject({ok: true, value: {
            id: "example.tts",
            version: "2.0.0",
            installed: "1.0.0",
            relation: "upgrade",
            blocked: [
                {plugin: "example.panel", entries: ["main"], reason: "provider-blocked"},
                {plugin: "example.reader", entries: ["main"], reason: "version-mismatch", range: "^1.0.0"},
            ],
            unchecked: ["example.broken"],
        }});
        // 范围接受的新版本：没有受阻的。
        expect(await w.inventory.inspect(await w.source("tts11", plugin("tts", "1.1.0", entry({provides: ["example.tts/voice"]})), {"main.js": ""}))).toMatchObject({ok: true, value: {blocked: []}});
        // 新版本不再提供、或挪到别的位置提供：依赖它的入口重启后缺服务。
        expect(await w.inventory.inspect(await w.source("tts12", plugin("tts", "1.2.0", entry({})), {"main.js": ""}))).toMatchObject({ok: true, value: {blocked: [
            {plugin: "example.panel", entries: ["main"], reason: "provider-blocked"},
            {plugin: "example.reader", entries: ["main"], reason: "missing-service", service: "example.tts/voice"},
        ]}});
        expect(await w.inventory.inspect(await w.source("tts13", plugin("tts", "1.3.0", {entries: {main: {location: "project", main: "main.js", provides: ["example.tts/voice"]}}}), {"main.js": ""}))).toMatchObject({ok: true, value: {blocked: [
            {plugin: "example.panel", entries: ["main"], reason: "provider-blocked"},
            {plugin: "example.reader", entries: ["main"], reason: "missing-service", service: "example.tts/voice"},
        ]}});
        // 已安装目录里的清单被换成别的插件：重启后它不登记，预览列为没核对，不拿它推导。
        await writeFile(join(w.root, "example.panel", "1.0.0", "package.json"), JSON.stringify(plugin("other", "1.0.0", entry({}))));
        expect(await w.inventory.inspect(await w.source("tts14", plugin("tts", "1.4.0", entry({provides: ["example.tts/voice"]})), {"main.js": ""}))).toMatchObject({ok: true, value: {blocked: [], unchecked: ["example.broken", "example.panel"]}});
        // 升级一个禁用的插件：重启后它仍禁用，依赖方前后一样，不列。
        expect(await w.inventory.inspect(await w.source("off2", plugin("off", "2.0.0", {...entry({requires: ["example.tts/voice"]}), pluginVersions: {"example.tts": "^9.0.0"}}), {"main.js": ""}))).toMatchObject({ok: true, value: {blocked: []}});
    });
});


describe("封禁（plugin-marketplace 输出 9 到 13，验收 6）", () => {
    const ALPHA = "https://alpha.example/alpha.json";
    const BETA = "https://beta.example/beta.json";
    const fromMarket = (market: string): Origin => ({kind: "market", market, sha256: "a".repeat(64)});
    const ban = (versions: string, reason: string) => ({id: "example.hello", versions, reason, at: "2026-12-08"});

    /** 某个市场缓存里的封禁文件（刷新时另存的那份）；不给 `blocked` 时删掉它。 */
    async function writeBans(w: World, key: string, url: string, blocked: unknown[]): Promise<void> {
        await mkdir(join(w.sourcesRoot, "markets"), {recursive: true});
        await writeFile(join(w.sourcesRoot, "markets", `${key}.bans.json`), JSON.stringify({url, blocked}));
    }
    /** 市场源文件：官方市场之外还有这些第三方市场。 */
    async function listMarkets(w: World, markets: ReadonlyArray<{readonly key: string; readonly url: string}>): Promise<void> {
        await mkdir(w.sourcesRoot, {recursive: true});
        await writeFile(join(w.sourcesRoot, "markets.json"), serializeSources(ACME_PROFILE, {official: {enabled: true}, markets: markets.map((market) => ({...market, addedAt: "2026-12-08T00:00:00Z"}))}));
    }
    const hello = (w: World, version: string, origin: Origin) => w.source(`hello-${version}`, manifest(version)).then((path) => w.inventory.install(path, {origin}));
    const loaded = (startup: StartupPlugins) => startup.plugins.find((plugin) => plugin.id === "example.hello")!;

    it("官方封禁：重启后不登记，原因与市场可查，用户状态不变；换到没被封禁的版本、封禁撤销之后重启恢复", async () => {
        const w = await world();
        await hello(w, "1.0.0", {kind: "local", path: null, file: false});
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban("<1.5.0", "有漏洞")]);

        const banned = loaded(await w.restart());
        expect(banned).toMatchObject({state: "enabled", descriptor: null, installed: null, notLoaded: {code: "banned", bans: [{market: "official", reason: "有漏洞"}]}});
        expect(itemOf(await w.inventory.list(), "example.hello")).toMatchObject({state: "enabled", notLoaded: {code: "banned"}, banned: [{market: "official", reason: "有漏洞"}]});
        // 登记表本身没有封禁的痕迹。
        expect(JSON.stringify(await w.record())).not.toContain("有漏洞");

        // 装一个没被封禁的新版本（拒装只针对被封的版本），重启后切过去就恢复。
        expect(await hello(w, "1.5.0", {kind: "local", path: null, file: false})).toMatchObject({ok: true});
        expect(loaded(await w.restart())).toMatchObject({version: "1.5.0", notLoaded: null});

        // 封禁覆盖到新版本、再撤销：撤销之后重启恢复。
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban("*", "整个下架")]);
        expect(loaded(await w.restart()).notLoaded?.code).toBe("banned");
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", []);
        expect(loaded(await w.restart())).toMatchObject({notLoaded: null});
        expect(loaded(w.startup).descriptor).not.toBeNull();
    });

    it("官方封禁对所有同 id 的插件生效，即使官方市场被停用；第三方市场的封禁只对来源是它的插件生效，移除这个市场后恢复", async () => {
        const w = await world();
        await hello(w, "1.0.0", fromMarket(BETA));
        await listMarkets(w, [{key: "alpha", url: ALPHA}, {key: "beta", url: BETA}]);
        await writeBans(w, "alpha", ALPHA, [ban("*", "alpha 的封禁")]);
        // alpha 封的是别的市场装的插件：不作数。
        expect(loaded(await w.restart()).notLoaded).toBeNull();

        // 换成 alpha 来源的版本（装的时候它还没被封），封禁之后的下一次启动才不加载。
        await writeBans(w, "alpha", ALPHA, [ban(">=2.0.0", "还没封到这个版本")]);
        await hello(w, "1.1.0", fromMarket(ALPHA));
        expect(loaded(await w.restart())).toMatchObject({version: "1.1.0", notLoaded: null});
        await writeBans(w, "alpha", ALPHA, [ban("*", "alpha 的封禁")]);
        expect(loaded(await w.restart())).toMatchObject({version: "1.1.0", notLoaded: {code: "banned", bans: [{market: "alpha"}]}});
        // 移除 alpha：封禁文件即使还在也不再算数，下次启动恢复。
        await listMarkets(w, [{key: "beta", url: BETA}]);
        expect(loaded(await w.restart()).notLoaded).toBeNull();

        // 官方封禁：来源是本地也封；官方市场停用后照样算数。
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban("*", "官方封禁")]);
        await writeFile(join(w.sourcesRoot, "markets.json"), serializeSources(ACME_PROFILE, {official: {enabled: false}, markets: []}));
        expect(loaded(await w.restart()).notLoaded).toMatchObject({code: "banned", bans: [{market: "official"}]});
    });

    it("几个市场同时封禁时全部列出；预发布版本被通配符命中", async () => {
        const w = await world();
        await hello(w, "2.0.0-rc.1", fromMarket(ALPHA));
        await listMarkets(w, [{key: "alpha", url: ALPHA}]);
        await writeBans(w, "alpha", ALPHA, [ban("*", "第三方的原因")]);
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban("<3.0.0", "官方的原因")]);
        expect(loaded(await w.restart()).notLoaded).toMatchObject({code: "banned", bans: [{market: "official", reason: "官方的原因"}, {market: "alpha", reason: "第三方的原因"}]});
    });

    it("封禁文件读不懂：当作没有封禁，插件照常登记，原因记进诊断", async () => {
        const w = await world();
        await hello(w, "1.0.0", {kind: "local", path: null, file: false});
        await mkdir(join(w.sourcesRoot, "markets"), {recursive: true});
        await writeFile(join(w.sourcesRoot, "markets", "official.bans.json"), "{坏的");
        expect(loaded(await w.restart()).notLoaded).toBeNull();
        expect(w.diagnostics.map((input) => input.event)).toContain("plugins.markets.bans-invalid");
    });

    it("拒装：被封禁的版本装不上，不留文件与记录；启用一个被封禁的插件照常写登记表，只是重启后仍不加载", async () => {
        const w = await world();
        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban(">=1.0.0 <2.0.0", "有漏洞")]);
        expect(await hello(w, "1.2.0", {kind: "local", path: null, file: false})).toMatchObject({ok: false, code: "plugin-banned"});
        expect(await namesIn(w.root)).not.toContain("example.hello");
        expect(await hello(w, "2.0.0", fromMarket(ALPHA))).toMatchObject({ok: true});

        await writeBans(w, "official", "https://market.acme.example/acme-marketplace.json", [ban("*", "整个下架")]);
        expect(loaded(await w.restart()).notLoaded?.code).toBe("banned");
        expect(await w.inventory.setEnabled("example.hello", false)).toMatchObject({ok: true});
        expect(await w.inventory.setEnabled("example.hello", true)).toMatchObject({ok: true});
        expect(itemOf(await w.inventory.list(), "example.hello")).toMatchObject({state: "enabled", notLoaded: {code: "banned"}});
    });
});
