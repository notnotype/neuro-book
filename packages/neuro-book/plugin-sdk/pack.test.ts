/**
 * 生成的 SDK 包能在仓库外使用（docs/specs/runtime/plugin-api.md 的“SDK”）：装进一个只有 vue、typebox、TypeScript 与
 * vue-tsc 的作者项目，普通 tsconfig 下类型检查通过（不跳过库文件，含单文件组件里用的 SDK 组件），构建预设的类型也能用，
 * 构建期实现能执行；类型导出的名字钉住，增删要改这里。作者文档、附表与它引用的 Spec 随包，包里 Markdown 的相对链接都打得开。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";

import {existsSync} from "node:fs";
import {mkdir, readdir, readFile, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join, relative, resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {moduleExports} from "@notnotype/neuro-book-test-support/module-exports";

import {AUTHOR_PACKAGES} from "./dependencies";
import {assertOutsideLibraryTypes, buildSdk, clearPreviousSdk} from "./pack";
import type {BuiltSdk} from "./pack";
import {authorDirectory} from "./testing/author";
import {registeredFactory, runFactory} from "./testing/browser-artifact";
import {builtSdk} from "./testing/sdk";

let tmp = "";
let project = "";
let built: BuiltSdk;
/** 作者项目里装好的 SDK 包（从 tarball 解开的）。 */
let installed = "";

/**
 * 作者的插件源码：两端的入口、设置项、page 分区、宿主能力与界面文字都从 SDK 取；服务端与浏览器的入口分模块写（服务端产物
 * 不能带浏览器的 SDK）。
 */
const AUTHOR_SOURCES: Readonly<Record<string, string>> = {
    "src/shared.ts": `import {definePlugin} from "@notnotype/nb-plugin-sdk";
import {section, setting} from "@notnotype/nb-plugin-sdk/settings";
import type {SettingsSectionDeclaration} from "@notnotype/nb-plugin-sdk/settings";
import {pluginText} from "@notnotype/nb-plugin-sdk/text";
import type {Text} from "@notnotype/nb-plugin-sdk/text";
import {Type} from "typebox";

export const plugin = definePlugin({id: "acme.hello", version: "1.0.0", locations: ["server", "browser"]});
// 文字引用：键按目录的类型核对，复数形归到不带后缀的键。服务端入口也引用本模块，\`/text\` 两端都能用。
export interface Catalog {greeting: {hello: string; files_one: string; files_other: string}}
export const text = pluginText<Catalog>(plugin.id);
export const files: Text = text("greeting.files", {count: 2});
// @ts-expect-error 目录里没有这个键。
export const typo = text("greeting.helo");
// list 分区与设置项：顶层声明，写进插件描述。
export const list = section(plugin, {name: "list", title: "你好", icon: "i-lucide-smile", groups: [{id: "basic", title: {"zh-CN": "基本", "en-US": "Basic"}}]});
export const greeting = setting(plugin, {name: "greeting", schema: Type.String(), default: "hi", title: "问候", layers: ["user"], applies: "now", section: list, group: "basic"});
// @ts-expect-error list 分区没有 layout（那是 page 分区的字段）。
export const wrong: SettingsSectionDeclaration = {title: {"zh-CN": "错", "en-US": "Wrong"}, icon: "i-lucide-x", category: "plugins", layout: "fill"};
export const descriptor = plugin.descriptor([greeting, list]);
`,
    "src/backend.ts": `import {hostClockKey} from "@notnotype/nb-plugin-sdk";
import {defineStore} from "@notnotype/nb-plugin-sdk/state";

import {plugin} from "./shared";

export const counter = defineStore("counter", () => ({state: {count: 0}, actions: {}}));
export const server = plugin.definition([plugin.entry({location: "server", dependencies: [{key: hostClockKey}], activate: (context) => {
    const now: number = context.services.require(hostClockKey).now();
    void now;
    return {};
}})]);
`,
    "src/web.ts": `import {command} from "@notnotype/nb-plugin-sdk/commands";
import {settingsKey} from "@notnotype/nb-plugin-sdk/settings";
import {choices, settingsPage} from "@notnotype/nb-plugin-sdk/settings/browser";
import type {OptionSource} from "@notnotype/nb-plugin-sdk/settings/browser";
import {statusItem, view} from "@notnotype/nb-plugin-sdk/workbench";
import type {ItemImplementation} from "@notnotype/nb-plugin-sdk/workbench";
// 静态导入单文件组件：构建预设读入口定义时会执行到它对 SDK 组件的导入，组件的构建期实现要在 SDK 包里。
import HelloView from "./HelloView.vue";
import {plugin} from "./shared";

const panel = view(plugin, {name: "panel", title: {"zh-CN": "你好", "en-US": "Hello"}, icon: "i-lucide-smile", load: async () => HelloView});
const page = settingsPage(plugin, {name: "main", title: "你好", icon: "i-lucide-smile", load: async () => ({default: {}})});
// 选项来源：给设置项的下拉列表供数据。
const voices = choices(plugin, {name: "voices"});
const options = (): OptionSource<string> => ({status: "ready", items: [{value: "calm", label: {"zh-CN": "平静", "en-US": "Calm"}}]});
const say = command(plugin, {name: "say", title: "打招呼", description: "Say hello", effect: "read"});
const status = statusItem(plugin, {name: "status", title: "你好", order: 100, command: say});
const item: ItemImplementation = {text: () => "hi", tooltip: () => "hello", state: () => "normal"};
export const browser = plugin.definition([plugin.entry({
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: settingsKey}],
    contributions: {panel, page, voices, say, status},
    activate: () => ({contributions: {
        panel: panel.implement(() => ({greeting: "hi"})),
        page: page.implement(),
        voices: voices.implement(options),
        say: say.implement(() => ({ok: true, value: null})),
        status: status.implement(item),
    }}),
})]);
`,
    "src/HelloView.vue": `<script setup lang="ts">
import {Button} from "@notnotype/nb-plugin-sdk/components";
import {usePluginText} from "@notnotype/nb-plugin-sdk/text/browser";
import type {ViewContext} from "@notnotype/nb-plugin-sdk/workbench";

import type {Catalog} from "./shared";

const props = defineProps<{context: ViewContext; greeting: string}>();
const text = usePluginText<Catalog>("acme.hello");
</script>

<template>
    <div class="hello"><Button variant="primary">{{ props.greeting }}</Button><span>{{ props.context.id }}</span><span>{{ text("greeting.hello") }}</span></div>
</template>

<style scoped>
.hello {
    padding: var(--space-4);
}
</style>
`,
    // 作者自己的构建脚本：用构建预设的类型，不是入口定义（不在 nbook.definitions 里）。
    "src/build.ts": `import {buildPlugin, PluginBuildError} from "@notnotype/nb-plugin-sdk/build";
import type {BuildPluginOptions, BuildPluginResult} from "@notnotype/nb-plugin-sdk/build";

const options: BuildPluginOptions = {root: ".", outDir: "dist", alias: [{find: /^~\\//u, replacement: "./src/"}]};
export async function run(): Promise<BuildPluginResult | ReadonlyArray<string>> {
    try {
        return await buildPlugin(options);
    } catch (error) {
        if (error instanceof PluginBuildError) return error.problems.map((problem) => \`\${problem.path}：\${problem.message}\`);
        throw error;
    }
}
`,
};

/** Markdown 行内链接里的相对路径（去掉锚点并解码）；绝对地址与页内锚点不算。 */
function relativeLinks(markdown: string): string[] {
    return [...markdown.matchAll(/\]\(([^()\s]+)\)/gu)]
        .map((match) => match[1]!)
        .filter((url) => !/^[a-z][a-z0-9+.-]*:/iu.test(url) && !url.startsWith("#"))
        .map((url) => decodeURIComponent(url.split("#", 1)[0]!));
}

/** `.d.ts` 末尾 `export {…}` 里导出的名字（`a as b` 取 b，去掉 `type`）。 */
function declaredExports(text: string): string[] {
    const list = /export \{([^}]*)\};?\s*$/u.exec(text.trimEnd())?.[1];
    if (list === undefined) throw new Error("声明文件末尾没有 export 列表");
    return list.split(",").map((item) => item.trim().replace(/^type /u, "").split(" as ").at(-1)!.trim()).filter((name) => name !== "").sort();
}

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-sdk", "pack");
    built = await builtSdk();
    // 作者项目：装上 SDK 的 tarball 与作者机器上要有的包（peer 依赖、TypeScript 与构建预设的依赖，链到仓库里同一份，不联网）。
    project = await authorDirectory(join(tmp, "author"), built.tarball);
    installed = join(project, "node_modules/@notnotype/nb-plugin-sdk");
    await mkdir(join(project, "src"), {recursive: true});
    await writeFile(join(project, "tsconfig.json"), JSON.stringify({compilerOptions: {target: "ES2022", module: "ESNext", moduleResolution: "bundler", strict: true, noEmit: true, skipLibCheck: false, lib: ["ES2020", "DOM"]}, include: ["src"]}));
    for (const [path, text] of Object.entries(AUTHOR_SOURCES)) await writeFile(join(project, path), text);
    await writeFile(join(project, "package.json"), JSON.stringify({publisher: "acme", name: "hello", version: "1.0.0", type: "module", nbook: {definitions: ["src/backend.ts", "src/web.ts"]}}));
    await writeFile(join(project, "plugin.ts"), `export {descriptor} from "./src/shared";\n`);
}, 240_000);

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

describe("生成的 SDK 包", () => {
    it("peer 依赖是 vue、@vue/reactivity（与 vue 同一范围，两者成对发布）与 typebox；./build 带类型", async () => {
        const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8")) as {peerDependencies: Record<string, string>; exports: Record<string, Record<string, string>>};
        expect(Object.keys(manifest.peerDependencies).sort()).toEqual(["@vue/reactivity", "typebox", "vue"]);
        expect(manifest.peerDependencies["@vue/reactivity"]).toBe(manifest.peerDependencies.vue!);
        expect(manifest.exports["./build"]).toEqual({types: "./build.d.ts", import: "./build.js"});
    });

    it("发布用的元数据：许可、源码仓库、公开访问；tarball 里带 AGPL 的 LICENSE 与打进去的第三方包的许可（自家 MIT 的 nb-layout 也列）", async () => {
        const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8")) as Record<string, unknown>;
        expect(manifest).toMatchObject({license: "AGPL-3.0-only", repository: {directory: "packages/neuro-book/plugin-sdk"}, publishConfig: {access: "public"}, files: expect.arrayContaining(["LICENSE", "THIRD-PARTY-NOTICES.md"])});
        expect(manifest).toMatchObject({keywords: expect.arrayContaining(["neurobook", "plugin"]), homepage: expect.stringContaining("plugin-sdk"), bugs: {url: expect.stringContaining("/issues")}});
        expect(await readFile(join(installed, "LICENSE"), "utf8")).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
        const notices = await readFile(join(installed, "THIRD-PARTY-NOTICES.md"), "utf8");
        expect(notices).toContain("## 构建期实现");
        // 自家与发布包同许可（AGPL）的包不列；许可不同的自家包（MIT 的 nb-layout，SDK 把它打进 components.js）要列（ADR 0054 第 5 条）。
        const ownListed = [...notices.matchAll(/^### (@notnotype\/[^@]+)@[^（]+（([^）]+)）$/gmu)].map((match) => `${match[1]} ${match[2]}`);
        expect(ownListed).toEqual(["@notnotype/nb-layout MIT"]);
    });

    it("tarball 里有示例插件的源码与模板（含 `_gitignore`）；不带场景测试、场地、测试文件与构建产物；模板的开发依赖带上作者项目自己装的包", async () => {
        const files = (await readdir(installed, {recursive: true})).map((file) => file.split("\\").join("/"));
        expect(files).toEqual(expect.arrayContaining(["examples/plugins/focus/plugin.ts", "examples/plugins/focus/web/FocusPanel.vue", "examples/external/declarative/package.json", "template/_gitignore", "template/_package.json"]));
        expect(files.filter((file) => file.startsWith("examples/") && (/^examples\/(scenarios|testing)\//u.test(file) || file.endsWith(".test.ts") || file.split("/").includes("dist")))).toEqual([]);
        const template = JSON.parse(await readFile(join(installed, "template/_package.json"), "utf8")) as {devDependencies: Record<string, string>};
        expect(Object.keys(template.devDependencies).sort()).toEqual(["@notnotype/nb-plugin-sdk", ...AUTHOR_PACKAGES].sort());
        expect(Object.values(template.devDependencies).filter((range) => range.includes("__") && range !== "^__SDK_VERSION__")).toEqual([]);
    });

    it("输出目录是上次生成的 SDK 包：清空，旧文件不留", async () => {
        const previous = join(tmp, "previous");
        await mkdir(previous, {recursive: true});
        await writeFile(join(previous, "package.json"), JSON.stringify({name: "@notnotype/nb-plugin-sdk", version: "0.0.0"}));
        await writeFile(join(previous, "stale.js"), "");
        await clearPreviousSdk(previous);
        expect(existsSync(previous)).toBe(false);
    });

    it("带作者文档、导出、组件与主题变量三份附表和作者文档引用的 Spec；包里 Markdown 的相对链接都能打开，指向包外的改成文字", async () => {
        const sdk = installed;
        const exportsDoc = await readFile(join(sdk, "docs/exports.md"), "utf8");
        // 每个子路径一节，写明服务端能不能用；名字取自入口文件。
        expect(exportsDoc).toContain("## `@notnotype/nb-plugin-sdk/storage`");
        expect(exportsDoc).toContain("`defineRecord`");
        expect(exportsDoc).toMatch(/## `@notnotype\/nb-plugin-sdk\/workbench`\n\n- 服务端入口能不能用：不能/u);
        expect(await readFile(join(sdk, "docs/components.md"), "utf8")).toContain("`Button`");
        const tokens = await readFile(join(sdk, "docs/tokens.md"), "utf8");
        expect(tokens).toContain("`--space-2`");
        expect(tokens).toContain("`--accent-main`");
        // nb-ui 给布局组件的桥接不列给插件作者（docs/specs/theme/system.md 的“布局组件的桥接”）。
        expect(tokens).not.toContain("--nb-layout-");
        // 作者文档有两份：怎么写的 README 与发布规范的 GUIDELINES。仓库里的每份都指向 docs/specs/ 的 Spec 或另一份作者文档，
        // Spec 在包里都有副本，作者文档之间的链接保持原样。
        const specsRoot = fileURLToPath(new URL("../../../docs/specs/", import.meta.url));
        const referenced = new Set<string>();
        for (const doc of ["README.md", "GUIDELINES.md"]) {
            const source = fileURLToPath(new URL(`./${doc}`, import.meta.url));
            const sourceLinks = relativeLinks(await readFile(source, "utf8"));
            for (const url of sourceLinks) {
                if (url === "README.md" || url === "GUIDELINES.md") continue;
                referenced.add(relative(specsRoot, resolve(dirname(source), url)));
            }
            // 包里的文档不指向包外：作者装的包里只有这些文件，链接数不变（改写不增删链接）。
            const links = relativeLinks(await readFile(join(sdk, doc), "utf8"));
            expect(links.length).toBe(sourceLinks.length);
            expect(links.filter((url) => relative(sdk, resolve(sdk, url)).startsWith("..") || !existsSync(resolve(sdk, url)))).toEqual([]);
        }
        expect(referenced.size).toBeGreaterThan(0);
        expect([...referenced].filter((spec) => !existsSync(join(sdk, "specs", spec)))).toEqual([]);
        // 插件规范随包，逐条标出由谁检查、链接到的 Spec 是同一份副本；README 指向它。
        const guidelines = await readFile(join(sdk, "GUIDELINES.md"), "utf8");
        expect(guidelines).toContain("## 1. 命名");
        expect(guidelines).toContain("nbook-tts");
        expect(guidelines).toContain("](specs/runtime/plugin-manifest.md");
        expect(await readFile(join(sdk, "README.md"), "utf8")).toContain("](GUIDELINES.md)");
        expect((JSON.parse(await readFile(join(sdk, "package.json"), "utf8")) as {files: string[]}).files).toContain("GUIDELINES.md");
        // Spec 副本里指向没随包的文档的链接改成文字：包里的链接都打得开，包外的那份写明在仓库里的路径。
        const broken: string[] = [];
        for (const file of await readdir(join(sdk, "specs"), {recursive: true})) {
            if (!file.endsWith(".md")) continue;
            const text = await readFile(join(sdk, "specs", file), "utf8");
            for (const url of relativeLinks(text)) {
                const target = resolve(dirname(join(sdk, "specs", file)), url);
                if (relative(sdk, target).startsWith("..") || !existsSync(target)) broken.push(`${file} → ${url}`);
            }
        }
        expect(broken).toEqual([]);
        expect(await readFile(join(sdk, "specs/runtime/plugin-api.md"), "utf8")).toContain("（仓库里的 `docs/adr/");
    });

    it("输出目录不是空的、也不是上次生成的 SDK 包：拒绝，不删里面的文件", async () => {
        const other = join(tmp, "not-sdk");
        await mkdir(other, {recursive: true});
        await writeFile(join(other, "package.json"), JSON.stringify({name: "my-project"}));
        await expect(buildSdk(other)).rejects.toThrow("不清理");
        expect(await readdir(other)).toEqual(["package.json"]);
    });

    it("输出目录是声明的临时目录或在它里面（含经符号链接的别名）：构建前拒绝，什么都不写；兄弟目录照常", async () => {
        // 默认的临时目录：拒绝在任何写入之前，输出目录不会被建出来。
        const inside = join(fileURLToPath(new URL("../dist/.sdk-types", import.meta.url)), "author-output");
        await expect(buildSdk(inside)).rejects.toThrow("声明的临时目录");
        expect(existsSync(inside)).toBe(false);
        // 换一个临时目录测别名：`alias` 是指向 `real` 的符号链接，经它给的输出目录真实位置在临时目录里。
        const real = join(tmp, "overlap/real");
        await mkdir(real, {recursive: true});
        await symlink(real, join(tmp, "overlap/alias"));
        const scratch = join(real, ".sdk-types");
        for (const out of [scratch, join(scratch, "nested/out"), join(tmp, "overlap/alias/.sdk-types"), join(tmp, "overlap/alias/.sdk-types/out")]) {
            await expect(assertOutsideLibraryTypes(out, scratch)).rejects.toThrow("声明的临时目录");
        }
        for (const out of [join(real, "plugin-sdk"), join(real, ".sdk-types-other"), real]) {
            await assertOutsideLibraryTypes(out, scratch);
        }
    });

    it("仓库外的作者项目用普通 tsconfig 类型检查通过，声明文件本身也检查（不跳过库文件），单文件组件里的 SDK 组件有类型", async () => {
        const result = Bun.spawnSync({cmd: ["node", join(project, "node_modules/vue-tsc/bin/vue-tsc.js"), "-p", project], cwd: project, stdout: "pipe", stderr: "pipe"});
        expect(`${result.stdout.toString()}${result.stderr.toString()}`).toBe("");
        expect(result.exitCode).toBe(0);
    }, 60_000);

    it("插件描述里用 /agent 的 agentSkills 声明 Skill：作者的普通 tsconfig（DOM、没有 Node 类型）照样类型检查通过", async () => {
        await writeFile(join(project, "src/skills-descriptor.ts"), `import {definePlugin} from "@notnotype/nb-plugin-sdk";\nimport {agentSkills} from "@notnotype/nb-plugin-sdk/agent";\nconst plugin = definePlugin({id: "acme.hello", version: "1.0.0", locations: []});\nexport const descriptor = plugin.descriptor([agentSkills(\`\${plugin.id}.skills\`, {directory: "skills"})]);\n`);
        try {
            const result = Bun.spawnSync({cmd: ["node", join(project, "node_modules/vue-tsc/bin/vue-tsc.js"), "-p", project], cwd: project, stdout: "pipe", stderr: "pipe"});
            expect(`${result.stdout.toString()}${result.stderr.toString()}`).toBe("");
        } finally {
            await rm(join(project, "src/skills-descriptor.ts"));
        }
    }, 60_000);

    it("声明文件写错的地方会被类型检查拦下：page 分区少了必填的 icon", async () => {
        await writeFile(join(project, "src/wrong.ts"), `import {settingsPage} from "@notnotype/nb-plugin-sdk/settings/browser";\nimport {plugin} from "./shared";\nsettingsPage(plugin, {name: "x", title: "x", load: async () => ({default: {}})});\n`);
        try {
            const result = Bun.spawnSync({cmd: ["node", join(project, "node_modules/vue-tsc/bin/vue-tsc.js"), "-p", project], cwd: project, stdout: "pipe"});
            expect(result.stdout.toString()).toContain("'icon'");
        } finally {
            await rm(join(project, "src/wrong.ts"));
        }
    }, 60_000);

    it("作者 API 写错时，类型检查的诊断写明是哪一项：漏写、多写、浏览器助手写进服务端入口、视图属性名写错、没声明的依赖、设置项名、要参数的命令、没声明 remoteProvides", async () => {
        await writeFile(join(project, "src/wrong-entry.ts"), `import {definePlugin, hostClockKey, provideRemote, remoteService} from "@notnotype/nb-plugin-sdk";
import {setting} from "@notnotype/nb-plugin-sdk/settings";
import {Type} from "typebox";
import {command} from "@notnotype/nb-plugin-sdk/commands";
import {view} from "@notnotype/nb-plugin-sdk/workbench";
import HelloView from "./HelloView.vue";
const plugin = definePlugin({id: "acme.hello", version: "1.0.0", locations: ["server", "browser"]});
const say = command(plugin, {name: "say", title: "x", description: "x", effect: "write"});
const ping = command(plugin, {name: "ping", title: "x", description: "x", effect: "read"});
const panel = view(plugin, {name: "panel", title: "x", icon: "i-lucide-x", load: async () => HelloView});
const lazyPanel = view(plugin, {name: "lazy", title: "x", icon: "i-lucide-x", load: () => import("./HelloView.vue")});
const echo = remoteService(plugin, {name: "echo", version: 1, provider: "server", callers: ["browser"], methods: {get: {input: Type.Object({}), output: Type.String(), effect: "read"}}});
export const missing = plugin.entry({location: "server", contributions: {say, ping}, activate: () => ({contributions: {say: say.implement(() => ({ok: true, value: null}))}})});
export const extra = plugin.entry({location: "server", contributions: {say}, activate: () => ({contributions: {say: say.implement(() => ({ok: true, value: null})), surplus: ping.implement(() => ({ok: true, value: null}))}})});
export const misplaced = plugin.entry({location: "server", contributions: {panel}, activate: () => ({contributions: {panel: panel.implement()}})});
export const props = lazyPanel.implement(() => ({greting: "hi"}));
export const undeclared = plugin.entry({location: "server", activate: (context) => { void context.services.require(hostClockKey); return {}; }});
export const kebab = setting(plugin, {name: "daily-goal", schema: Type.Integer(), default: 0, title: "x"});
export const needsArgs = command(plugin, {name: "add", title: "x", description: "x", effect: "write", args: Type.Object({words: Type.Integer()})});
export const noProvides = plugin.entry({location: "server", activate: async () => ({remote: [provideRemote(echo, () => ({methods: {get: () => ({ok: true, value: "x"})}}))]})});
`);
        try {
            const result = Bun.spawnSync({cmd: ["node", join(project, "node_modules/vue-tsc/bin/vue-tsc.js"), "-p", project, "--pretty", "false"], cwd: project, stdout: "pipe"});
            // 一条诊断是“文件(行,列): error …”一行，加上它下面缩进的说明链。
            const diagnostics = result.stdout.toString().split(/\n(?=\S)/u);
            const at = (row: number): string => diagnostics.filter((text) => text.startsWith(`src/wrong-entry.ts(${String(row)},`)).join("\n");
            expect(at(13)).toContain("'ping'");
            expect(at(14)).toContain("多写的贡献实现：surplus");
            expect(at(15)).toContain("只能写进浏览器入口：panel");
            expect(at(16)).toContain("greting");
            // 规则提前到编辑器：报错里写着问题与改法。
            expect(at(17)).toContain("这个服务没有写进入口的 dependencies");
            expect(at(18)).toContain("设置项名用小驼峰（点分段）：daily-goal");
            expect(at(19)).toContain("命令参数有必填项");
            expect(at(20)).toContain("入口没有声明 remoteProvides");
        } finally {
            await rm(join(project, "src/wrong-entry.ts"));
        }
    }, 60_000);

    it("构建期实现能在作者项目里执行，运行时导出与源码的导出面相同", async () => {
        const probe = join(project, "probe.mjs");
        await writeFile(probe, `const index = await import("@notnotype/nb-plugin-sdk");\nconsole.log(JSON.stringify(Object.keys(index).sort()));\n`);
        const result = Bun.spawnSync({cmd: ["bun", probe], cwd: project, stdout: "pipe", stderr: "pipe"});
        expect(result.stderr.toString()).toBe("");
        expect(JSON.parse(result.stdout.toString())).toEqual(Object.keys(await import("../src/sdk/index")).sort());
    }, 60_000);

    it("类型导出的名字", async () => {
        const actual = Object.fromEntries(await Promise.all(Object.keys(DECLARED).map(async (file) => [file, declaredExports(await readFile(join(installed, `${file}.d.ts`), "utf8"))] as const)));
        expect(actual).toEqual(Object.fromEntries(Object.entries(DECLARED).map(([file, names]) => [file, [...names].sort()])));
        // 组件子路径的声明与源码里逐个列出的名单一致：nb-ui 入口里别的导出不会混进来。
        // 读语法树：再导出的名字与就地声明的弃用别名（`export type 旧名 = 新名`，见 components.ts）都算。
        const listed = moduleExports(await readFile(fileURLToPath(new URL("../src/sdk/components.ts", import.meta.url)), "utf8")).map((item) => item.name);
        expect(declaredExports(await readFile(join(installed, "components.d.ts"), "utf8"))).toEqual([...listed].sort());
        // nb-ui 的模板类型补充（任何组件都接受 ARIA 属性与 role）随组件声明一起交给作者，打开模板严格检查的作者才不会被误报。
        const components = await readFile(join(installed, "components.d.ts"), "utf8");
        expect(components).toContain('declare module "vue"');
        // 弃用别名带着 @deprecated 进了声明文件，作者的编辑器才会划线。
        expect(components).toMatch(/@deprecated 改用 `SashGestureSource`[\s\S]*?SplitterGestureSource/u);
        expect(components).toContain('"aria-description"?: string;');
        // nb-layout 的组件带着它的稳定性标注（w00026 t48），作者悬停时看得到。
        const nestedGrid = /\b(_default(?:\$\d+)?) as NestedGrid\b/u.exec(components)?.[1];
        expect(nestedGrid).toBeDefined();
        expect(components).toContain(`/** @experimental */\ndeclare const ${nestedGrid}:`);
        // 非组件的 nb-layout 名字的标注来自源码 JSDoc，随声明一起进来。
        expect(components).toMatch(/\* @experimental\s*\*\/\s*(?:type|interface) GridIssue\b/u);
    });

    it("仓库外用生成的包里的构建预设构建插件：清单合格，产物只引用宿主共享的模块", async () => {
        const {buildPlugin} = await import(join(installed, "build.js")) as typeof import("./build");
        const out = join(tmp, "hello-dist");
        const result = await buildPlugin({root: project, outDir: out});
        expect(result.files).toEqual(["browser.js", "browser.js.map", "package.json", "server.js", "server.js.map", "style.css"]);
        const manifest = manifestFormat.read(JSON.parse(await readFile(join(out, "package.json"), "utf8")));
        if (manifest.status !== "valid") throw new Error(JSON.stringify(manifest.problems));
        expect(manifest.manifest.entries.map((entry) => entry.id)).toEqual(["server", "browser"]);
        expect(manifest.manifest.contributes.map((item) => item.id)).toEqual(["acme.hello/greeting", "acme.hello.list"]);
        // 像宿主那样执行浏览器产物，看工厂经 require 真的取了哪些模块。
        const {required} = await runFactory(await registeredFactory(await readFile(join(out, "browser.js"), "utf8")));
        // 单文件组件编译后引用 vue。
        expect([...new Set(required)].sort()).toEqual([
            "@notnotype/nb-plugin-sdk",
            "@notnotype/nb-plugin-sdk/commands",
            "@notnotype/nb-plugin-sdk/components",
            "@notnotype/nb-plugin-sdk/settings",
            "@notnotype/nb-plugin-sdk/settings/browser",
            // 文字的两个入口也由宿主共享：插件取到的翻译端口是窗口注入的那一个。
            "@notnotype/nb-plugin-sdk/text",
            "@notnotype/nb-plugin-sdk/text/browser",
            "@notnotype/nb-plugin-sdk/workbench",
            // 共享模块里的 shared.ts 写设置项的 schema。
            "typebox",
            "vue",
        ]);
    }, 120_000);

    it("仓库外用生成的包里的 /bots 与构建预设构建带 bot 预设的插件：预设的文件进产物、清单有贡献与宿主特性；删掉头像构建失败并写明预设与字段", async () => {
        // 另一个作者项目：只有顶层声明，没有入口（plugin.ts 里的描述就是作者写的那样）。
        const root = await authorDirectory(join(tmp, "author-bot"), built.tarball);
        await writeFile(join(root, "package.json"), JSON.stringify({publisher: "acme", name: "robot", version: "1.0.0", type: "module"}));
        await writeFile(join(root, "plugin.ts"), `import {definePlugin} from "@notnotype/nb-plugin-sdk";
import {botPreset} from "@notnotype/nb-plugin-sdk/bots";

const plugin = definePlugin({id: "acme.robot", version: "1.0.0", locations: []});
export const descriptor = plugin.descriptor([
    botPreset("acme.robot.helper", {name: "小助", avatar: "preset/avatar.png", persona: "preset/persona.md", profile: "acme.robot.profile", memorySeed: "preset/memory"}),
]);
`);
        await mkdir(join(root, "preset/memory"), {recursive: true});
        await writeFile(join(root, "preset/persona.md"), "人设");
        await writeFile(join(root, "preset/avatar.png"), "图");
        await writeFile(join(root, "preset/memory/notes.md"), "种子");

        const {buildPlugin, PluginBuildError} = await import(join(installed, "build.js")) as typeof import("./build");
        const out = join(tmp, "robot-dist");
        const result = await buildPlugin({root, outDir: out});
        expect(result.files.filter((file) => file !== "package.json")).toEqual(["preset/avatar.png", "preset/memory/notes.md", "preset/persona.md"]);
        expect(await readFile(join(out, "preset/persona.md"), "utf8")).toBe("人设");
        expect(await readFile(join(out, "preset/memory/notes.md"), "utf8")).toBe("种子");
        const manifest = manifestFormat.read(JSON.parse(await readFile(join(out, "package.json"), "utf8")));
        if (manifest.status !== "valid") throw new Error(JSON.stringify(manifest.problems));
        expect(manifest.manifest.contributes.map((item) => [item.capability, item.id])).toEqual([["bots.presets", "acme.robot.helper"]]);
        expect(manifest.manifest.hostFeatures).toEqual(["bots.presets"]);

        // 头像不在了：构建失败，问题的位置与文字写明是哪条预设的哪个字段。
        await rm(join(root, "preset/avatar.png"));
        const failed = await buildPlugin({root, outDir: join(tmp, "robot-dist-bad")}).then(() => null, (error: unknown) => error);
        expect(failed).toBeInstanceOf(PluginBuildError);
        expect((failed as InstanceType<typeof PluginBuildError>).problems).toEqual([{path: "contributes.acme.robot.helper", message: expect.stringContaining("预设 acme.robot.helper 的 avatar：")}]);
        expect(existsSync(join(tmp, "robot-dist-bad/package.json"))).toBe(false);
    }, 120_000);
});

/** 每个子路径的声明文件导出的名字（类型与值），组件子路径另行对照源码。 */
const DECLARED: Readonly<Record<string, ReadonlyArray<string>>> = {
    "index": ["ActivationContext", "AuthorActivationContext", "AuthorEntry", "AuthorEntryOutput", "BoundImplementation", "ContributionDeclaration", "ContributionDescriptor", "ContributionHandle", "ContributionHelper", "ContributionPointDefinition", "ContributionReceiver", "DiagnosticsService", "EventSource", "PluginBuilder", "PluginDefinition", "PluginDescriptor", "PluginEntryDefinition", "RemoteContract", "RemoteOutcome", "RemoteResult", "RemoteResultFor", "RemoteSink", "RemoteSubscribeOptions", "RemoteSubscription", "RuntimeClock", "ServiceKey", "StateRoot", "defineEntry", "definePlugin", "defineRemoteService", "defineServiceKey", "diagnosticsKey", "eventSource", "fail", "hostClockKey", "hostStateRootKey", "ok", "orThrow", "provideRemote", "provideService", "provideServicePerConsumer", "remoteService"],
    "text": ["CatalogKey", "LocaleMap", "Text", "TextParams", "TextRef", "pluginText"],
    "text/browser": ["BoundText", "TextPort", "usePluginText", "useText"],
    "state": ["definePublicState", "defineStore"],
    "storage": ["RecordDefinition", "RecordHandle", "RecordSnapshot", "Revision", "StorageFailure", "StorageService", "UpdateResult", "WriteResult", "defineRecord", "storageKey"],
    "files": ["Baseline", "CallOptions", "CommitExpect", "CommitOptions", "ReadPath", "ServerFilesResult", "StagedSink", "WorkspaceFiles", "baselineOf", "workspaceFilesKey"],
    "bots": ["BOT_PRESETS_POINT", "BotPresetDeclaration", "botPreset"],
    "radar": [
        "AccessTier",
        "AcquisitionMode",
        "AuthorNoteSeparation",
        "AuthorWorkCountBasis",
        "BoardCoverageKind",
        "BoardEndpointKind",
        "BoardKind",
        "BoardPeriodKind",
        "BoardResetRule",
        "CanonicalLinkBasis",
        "CapabilitySupport",
        "ChapterObservationVisibility",
        "ChapterParagraph",
        "ChapterTocItem",
        "CommentLevel",
        "ContentUsageScope",
        "DerivedRatioSpec",
        "DualChannelCapability",
        "ExtraMetricsMap",
        "FetchChapterOptions",
        "FetchedBoardPayload",
        "FetchedBookReviewsBundle",
        "FetchedChapterCommentsBundle",
        "FetchedChapterPayload",
        "FlexibleChannelCapability",
        "FormerTitleRecord",
        "GenderChannel",
        "ItemStatus",
        "ManualClaimStatus",
        "MetricAllowedOp",
        "MetricDescriptor",
        "MetricFormatKind",
        "MetricPrecisionKind",
        "MetricTemporalKind",
        "MetricValue",
        "MetricValueKind",
        "NormalizedRankEntry",
        "NormalizedWork",
        "ObservationVisibilityLevel",
        "PartVisibility",
        "PlatformCapabilities",
        "PlatformId",
        "ProviderBudget",
        "ProviderContext",
        "RADAR_SOURCES_POINT",
        "RadarBoardDescriptor",
        "RadarCdpPageExecutor",
        "RadarCdpPageSession",
        "RadarCdpWithPageOptions",
        "RadarErrorCode",
        "RadarFetchFailure",
        "RadarFetchOutcome",
        "RadarFetchSuccess",
        "RadarHttpExecutor",
        "RadarHttpRequestInit",
        "RadarHttpResult",
        "RadarSourceDeclaration",
        "RadarSourceHelper",
        "RadarSourceProvider",
        "RadarText",
        "RawCommentInput",
        "RawParagraphCommentBundleInput",
        "ReasonCode",
        "SentimentBucket",
        "SentimentSource",
        "SerialStatus",
        "radarSource",
    ],
    "roleplay": ["CardErrorKind", "CardGrant", "CardRoll", "CardServicesDeclaration", "CardServicesImplementation", "CardSnapshot", "CardSnapshotField", "CardTheme", "CardTurnEvent", "ContextContributorDeclaration", "ContextContributorImplementation", "ContextInput", "DiceProviderDeclaration", "DiceProviderImplementation", "NBCardClient", "ROLEPLAY_CARD_SERVICES_POINT", "ROLEPLAY_CONTEXT_POINT", "ROLEPLAY_DICE_POINT", "ROLEPLAY_HOOKS_POINT", "ROLEPLAY_REGEX_POINT", "ROLEPLAY_RULESETS_POINT", "ROLEPLAY_WIDGETS_POINT", "RegexRulesDeclaration", "RoleplayApi", "RoleplayHelper", "RollFacts", "RulesetDeclaration", "StageWidgetContext", "StageWidgetDeclaration", "StageWidgetImplementation", "TurnHooksDeclaration", "TurnHooksImplementation", "VarOp", "cardServices", "contextContributor", "diceProvider", "regexRules", "roleplayKey", "ruleset", "stageWidget", "turnHooks"],
    "settings": ["SETTINGS_CHOICES_POINT", "SETTINGS_PAGES_POINT", "SETTINGS_SECTIONS_POINT", "SectionHelper", "SettingDefinition", "SettingLayer", "SettingWriteResult", "SettingsChoicesDeclaration", "SettingsFailure", "SettingsPageDeclaration", "SettingsSectionCategory", "SettingsSectionDeclaration", "SettingsService", "defineSetting", "displayLocale", "section", "setting", "settingsChoicesEvent", "settingsKey"],
    "settings/browser": ["ChoicesHelper", "OptionSource", "SettingsChoicesImplementation", "SettingsPageActions", "SettingsPageContext", "SettingsPageHelper", "SettingsPageList", "SettingsPageWriteFailure", "SettingsRow", "SettingsSaveBar", "choices", "settingsPage"],
    "commands": ["COMMANDS_POINT", "CommandDeclaration", "CommandFailure", "CommandFailureCode", "CommandHelper", "CommandImplementation", "CommandResult", "CommandService", "command", "commandServiceKey"],
    "workbench": ["ItemDeclaration", "ItemImplementation", "OPEN_VIEW_COMMAND", "PropsOf", "SceneProviderHelper", "SceneProviderImplementation", "SceneRequest", "SceneResult", "StatusItemHelper", "ThemeDeclaration", "ViewContainerDeclaration", "ViewContext", "ViewDeclaration", "ViewHelper", "ViewImplementation", "ViewLocation", "WORKBENCH_STATUSBAR_ITEMS_POINT", "WORKBENCH_THEMES_POINT", "WORKBENCH_THEME_SCENES_POINT", "WORKBENCH_VIEWS_POINT", "WORKBENCH_VIEW_CONTAINERS_POINT", "sceneProvider", "statusItem", "view"],
};
