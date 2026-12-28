/**
 * 包内依赖方向（packages/neuro-book/AGENTS.md 目录约定）：前端代码不引后端与 Bun/Node；后端不引前端；
 * 共用目录、插件描述与产品清单不引任何一侧；跨插件的运行时导入只能指向对方的 `shared/contracts.ts`，类型照旧可以
 * `import type`（docs/adr/0025-service-keys-by-id.md；例外：Lab 的场景可以在运行时引用别的插件的前端与共用代码，用来
 * 挂载它们的组件、建场景自己的局部宿主；Lab 只在开发模式加载）。场景放在 Lab 的 `fixtures/`、草稿区与各插件的 `web/lab/`：
 * 插件的 `web/lab/` 只经 `plugins/lab/web/scene-kit` 用 Lab，除了 Lab 与别的 `web/lab/`，谁都不引 `web/lab/`（类型也不引），
 * 生产构建才到不了它们（docs/specs/ui/component-lab.md 的“输入边界”）；只有开发监督进程与构建预设（`plugin-platform/build/`，产品代码不引用它）能引 Vite；测试库只在测试里用；
 * 开发清单与开发插件（Lab）只经开发入口引用（后端、项目子进程与前端各一个），前端开发入口只能动态加载，生产构建才不含它们。
 * `src/ui/` 是宿主与插件共用的前端组件，只用前端库与共用代码；`import.meta.glob` 只给 Lab 的组件索引用：
 * 它把扫描到的模块全部带进构建图，用在别处会把整片目录打进产品。
 * 前端误引后端代码时打包与类型检查不一定失败（Bun 能解析两侧），所以按导入语句检查。
 * 测试文件与 `testing/` 不受限：它们要在同一进程里搭真实后端或运行环境。反过来，产品代码不引用 `testing/`、内核的
 * `@notnotype/nb-runtime/<机制>/testing` 入口与作者包的源 `plugin-sdk/`（含示例，docs/testing/README.md 的“测试文件组织”）：它们不进产品构建。
 * 示例插件（`plugin-sdk/examples/plugins/`）按第三方插件的写法：宿主与内置插件的东西只经 SDK（`@notnotype/nb-plugin-sdk`）取，
 * 跨示例插件只引用对方的 `shared/contracts.ts`；它们的路径相对 src，带 `../plugin-sdk/examples/` 前缀。
 * 状态迁移的令牌（`server/state-migrations/token.ts`）在产品代码里只由迁移运行器在运行时引用：`startServer` 要求令牌，
 * 只有运行器能铸造，新的进程入口才绕不过迁移（docs/specs/runtime/state-migrations.md 输出 1）；别处只引类型。
 */

import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {dirname, join, relative, resolve} from "node:path";

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import ts from "typescript";

import {productPlugins} from "./manifest";
import {METRICS_POINT} from "./plugins/stats/shared/contracts";
import {projectPluginDefinitions} from "./project/plugins";
import {SDK_ENTRIES} from "./sdk/entries";
import {serverPluginDefinitions} from "./server/plugins";
import {sourceImports} from "./testing/source-imports";
import {browserPluginDefinitions} from "./web/plugins";

const SRC = join(import.meta.dir);
const EXAMPLE_PLUGINS = join(SRC, "..", "plugin-sdk", "examples", "plugins");

interface ImportUse {
    readonly file: string;
    readonly specifier: string;
    readonly typeOnly: boolean;
    /** `import("…")`：运行时加载，按运行时导入判定。 */
    readonly dynamic?: boolean;
}

/** `import.meta.glob` 的使用位置（相对 src）。 */
function globUsers(files: ReadonlyArray<string>): string[] {
    return files.filter((file) => readFileSync(file, "utf8").includes("import.meta.glob")).map((file) => relative(SRC, file));
}

const globAllowed = (file: string): boolean => file.startsWith("plugins/lab/web/");

function sourceFiles(directory: string): string[] {
    return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === "testing" ? [] : sourceFiles(path);
        return /\.(ts|vue)$/u.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
    });
}

/** 一个目录自己的源码文件，不进下级。 */
const sourceFilesIn = (directory: string): string[] => readdirSync(directory, {withFileTypes: true}).filter((entry) => entry.isFile() && /\.(ts|vue)$/u.test(entry.name) && !entry.name.endsWith(".test.ts")).map((entry) => join(directory, entry.name));

const directoriesIn = (directory: string): string[] => readdirSync(directory, {withFileTypes: true}).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

function importsOf(file: string): ImportUse[] {
    const at = relative(SRC, file);
    return sourceImports(file, readFileSync(file, "utf8")).map(({specifier, typeOnly, dynamic}) => ({file: at, specifier, typeOnly, ...(dynamic ? {dynamic} : {})}));
}

/** 导入目标在 src 内的相对路径；包名与 node 内置返回 null。 */
function targetInSrc(use: ImportUse): string | null {
    if (use.specifier.startsWith("nbook/")) return use.specifier.slice("nbook/".length);
    if (use.specifier.startsWith(".")) return relative(SRC, resolve(SRC, dirname(use.file), use.specifier));
    return null;
}

const has = (path: string, segment: string): boolean => path.split("/").includes(segment);
/** 后端代码：服务端与项目子进程两个宿主，以及插件的 `backend/`（两种进程共用）。 */
const isBackend = (path: string): boolean => path.startsWith("server/") || path.startsWith("project/") || has(path, "backend");
/** 插件目录（`plugins/<插件>` 或 `../plugin-sdk/examples/plugins/<插件>`）；同名的内置插件与示例插件是两个插件。 */
const pluginOf = (path: string): string | null => /^((?:\.\.\/plugin-sdk\/examples\/)?plugins\/[^/]+)\//u.exec(path)?.[1] ?? null;
const isExample = (path: string): boolean => path.startsWith("../plugin-sdk/examples/");
const isSkillScript = (path: string): boolean => /^(?:\.\.\/plugin-sdk\/examples\/)?plugins\/[^/]+\/skills\//u.test(path);
/** 作者包的源（`plugin-sdk/`）：作者命令、模板、示例；产品代码不引用它。 */
const isPluginSdk = (path: string): boolean => path.startsWith("../plugin-sdk/");
const isPlatformModule = (specifier: string): boolean => specifier.startsWith("node:") || specifier === "bun" || specifier.startsWith("bun:");
const isFrontendPackage = (specifier: string): boolean => specifier === "vue" || specifier.startsWith("vue/") || specifier.startsWith("@vitejs/");
const TEST_LIBRARIES = ["vitest", "@vue/test-utils", "happy-dom", "@playwright/test"];
/** 静态引用开发清单的只有这几个开发入口；开发插件的代码另外允许开发清单引用它的描述。 */
const DEVELOPMENT_ENTRIES = ["server/development-main.ts", "project/development-main.ts", "web/development-plugins.ts", "web/development-lab-embed.ts"];
const isDevelopmentPlugin = (path: string): boolean => path.startsWith("plugins/lab/");
const isPluginContracts = (target: string): boolean => /^(?:\.\.\/plugin-sdk\/examples\/)?plugins\/[^/]+\/shared\/contracts(?:\.ts)?$/u.test(target);
/** 路径段含 `testing`：本包的测试支持目录，或内核的 `@notnotype/nb-runtime/<机制>/testing` 入口。 */
const importsTesting = (use: ImportUse, target: string | null): boolean => use.specifier.split("/").includes("testing") || (target !== null && has(target, "testing"));
/** 插件自己的场景目录 `plugins/<插件>/web/lab/`：只在开发版里经 Lab 的总登记表加载。目录本身也算（`import "./lab"` 解析到它的 index）。 */
const isLabScene = (path: string): boolean => /^plugins\/[^/]+\/web\/lab(?:\/|$)/u.test(path);
/** 插件场景用 Lab 的唯一入口。 */
const isSceneKit = (target: string): boolean => target === "plugins/lab/web/scene-kit" || target === "plugins/lab/web/scene-kit.ts";
/** Lab 的场景、草稿区（界面评审的静态稿）与插件的场景可以引别的插件的界面与共用代码（含别的插件的 `web/lab/`）：它们只在开发版里有。 */
const labSceneMayImport = (file: string, target: string): boolean => (file.startsWith("plugins/lab/web/fixtures/") || file.startsWith("plugins/lab/web/drafts/") || isLabScene(file)) && /^plugins\/[^/]+\/(?:web|shared)\//u.test(target);
/**
 * nb-canon 的主入口带着整个内核，`node` 子路径要 `node:fs`：浏览器代码在运行时只能引 `schema` 子路径与条目文法 `grammar`
 * （阅读视图对源文跑同一份文法，canon.rendering 输出 7），别的只引类型。主入口在 Vite 开发模式下曾加载不了（当时的 MDX 解析链里
 * 有没有缺省导出的 CommonJS 包），引了它整个窗口起不来（t31 S5 时踩到）。
 */
const isCanonKernelEntry = (specifier: string): boolean => specifier === "@notnotype/nb-canon" || specifier === "@notnotype/nb-canon/node";
/** 状态迁移的令牌模块；只有迁移运行器在运行时引它（铸造令牌）。 */
const isMigrationToken = (target: string): boolean => target === "server/state-migrations/token" || target === "server/state-migrations/token.ts";
const isTestLibrary = (specifier: string): boolean => TEST_LIBRARIES.some((name) => specifier === name || specifier.startsWith(`${name}/`));
/**
 * 示例插件按第三方插件写：宿主与内置插件的东西只经 SDK 取，此外只有宿主模块表共享的包与 TypeBox
 * （docs/specs/runtime/plugin-code-loading.md 输出 2、plugin-api.md 的“SDK”）。外置构建时它们就只能这样导入。
 */
const EXAMPLE_PACKAGES: ReadonlyArray<string> = [...SDK_ENTRIES.map((entry) => entry.specifier), "vue", "@vue/reactivity", "typebox"];
/**
 * 从应用抽出去的工作区包与只能在后端用的工作区包，按子路径登记运行位置：`targetInSrc` 把包名一律当作“不在 src 内”，不登记的话前端引后端的包拦不住。
 * 抽出新包或给它加子路径时在这里登记；没登记的包不参加前后端判定。`neutral` 与没登记的判定相同（哪里都能引），写出来是为了
 * 让表列全每个子路径、登记时想过一遍它在哪运行。
 */
const PACKAGE_SIDES: ReadonlyArray<{readonly specifier: string; readonly side: "backend" | "web" | "neutral"}> = [
    {specifier: "@notnotype/nb-file-lock", side: "backend"},
    {specifier: "@notnotype/nb-flock", side: "backend"},
    {specifier: "@notnotype/nb-host/server", side: "backend"},
    {specifier: "@notnotype/nb-host/web", side: "web"},
    {specifier: "@notnotype/nb-host/socket", side: "neutral"},
    {specifier: "@notnotype/nb-host/http/contracts", side: "neutral"},
    {specifier: "@notnotype/nb-markdown-core", side: "neutral"},
    {specifier: "@notnotype/nb-markdown-core/marked", side: "neutral"},
    {specifier: "@notnotype/nb-models/config", side: "neutral"},
    {specifier: "@notnotype/nb-models/contract", side: "neutral"},
    {specifier: "@notnotype/nb-models/core", side: "backend"},
    {specifier: "@notnotype/nb-plugin-format/format", side: "neutral"},
    {specifier: "@notnotype/nb-plugin-format/signature", side: "backend"},
    {specifier: "@notnotype/nb-plugin-format/package", side: "neutral"},
    {specifier: "@notnotype/nb-plugin-format/marketplace", side: "neutral"},
    {specifier: "@notnotype/nb-plugin-format/neurobook", side: "neutral"},
    {specifier: "@notnotype/nb-plugin-format/fetch", side: "backend"},
    {specifier: "@notnotype/nb-plugin-format/archive", side: "backend"},
    {specifier: "@notnotype/nb-plugin-format/manifest-file", side: "backend"},
    {specifier: "@notnotype/nb-plugin-format/github", side: "backend"},
    {specifier: "@notnotype/nb-page-agent", side: "web"},
    {specifier: "@notnotype/nb-page-agent/api", side: "neutral"},
    {specifier: "@notnotype/nb-page-agent/attrs", side: "neutral"},
    {specifier: "@notnotype/nb-page-agent/capture", side: "web"},
    {specifier: "@notnotype/nb-radar", side: "backend"},
    {specifier: "@notnotype/nb-radar/contracts", side: "neutral"},
    {specifier: "@notnotype/nb-radar/bun-sqlite", side: "backend"},
    {specifier: "@notnotype/nb-workflow", side: "backend"},
    {specifier: "@notnotype/nb-workflow/bun-sqlite", side: "backend"},
    {specifier: "@notnotype/nb-workflow/protocol", side: "neutral"},
    {specifier: "@notnotype/nb-workflow-ui", side: "neutral"},
    {specifier: "@notnotype/nb-workflow-ui/vue", side: "web"},
    // 统计的合同包：主入口带写入口与收集清单的 schema（连同 TypeBox 的运行时），按合同包自己的规则只给后端与测试；
    // 前端与 shared/ 只从 `./constants` 取（不导入 TypeBox 的常量与全部类型）。统计模块包只在测试里起写入口。
    {specifier: "@notnotype/nb-site-telemetry-contract", side: "backend"},
    {specifier: "@notnotype/nb-site-telemetry-contract/constants", side: "neutral"},
    {specifier: "@notnotype/nb-site-telemetry", side: "backend"},
    // 问卷的合同包同上：主入口（清单与答卷的 schema、校验）给后端与测试，前端与 shared/ 只从 `./constants` 取。问卷模块包只在测试里起收件端。
    {specifier: "@notnotype/nb-site-feedback-contract", side: "backend"},
    {specifier: "@notnotype/nb-site-feedback-contract/constants", side: "neutral"},
    {specifier: "@notnotype/nb-site-feedback", side: "backend"},
];
const packageSide = (specifier: string): "backend" | "web" | "neutral" | null => PACKAGE_SIDES.find((entry) => specifier === entry.specifier)?.side ?? null;

function violationsOf(uses: ReadonlyArray<ImportUse>): string[] {
    const found: string[] = [];
    for (const use of uses) {
        const target = targetInSrc(use);
        const where = `${use.file} → ${use.specifier}`;
        const web = has(use.file, "web") || use.file.startsWith("ui/");
        const server = isBackend(use.file);
        const neutral = use.file.startsWith("shared/") || has(use.file, "shared") || /^(?:\.\.\/plugin-sdk\/examples\/)?plugins\/[^/]+\/plugin\.ts$/u.test(use.file) || use.file === "manifest.ts" || use.file === "development-manifest.ts";
        const plotBeatsCore = use.file.startsWith("plugins/plot/core/beats/");
        const side = packageSide(use.specifier);
        if ((web || plotBeatsCore) && (isPlatformModule(use.specifier) || (target !== null && isBackend(target)) || side === "backend")) found.push(`前端引用了后端或运行平台：${where}`);
        if ((web || neutral || plotBeatsCore) && !use.typeOnly && isCanonKernelEntry(use.specifier)) found.push(`浏览器代码在运行时引用了 nb-canon 的主入口或 node 子路径（改用 @notnotype/nb-canon/schema）：${where}`);
        if (server && (isFrontendPackage(use.specifier) || (target !== null && has(target, "web")) || side === "web")) found.push(`后端引用了前端：${where}`);
        if (neutral && ((target !== null && (isBackend(target) || has(target, "web"))) || side === "backend" || side === "web")) found.push(`共用代码引用了一侧的实现：${where}`);
        const from = pluginOf(use.file);
        const to = target === null ? null : pluginOf(target);
        if (from !== null && to !== null && from !== to && !use.typeOnly && !isPluginContracts(target as string) && !labSceneMayImport(use.file, target as string)) {
            found.push(`跨插件的运行时导入只能指向对方的 shared/contracts.ts：${where}`);
        }
        if ((use.specifier === "vite" || use.specifier.startsWith("vite/")) && !use.file.startsWith("server/dev/") && !use.file.startsWith("plugin-platform/build/")) found.push(`只有开发监督进程与构建预设能引用 Vite：${where}`);
        if (target !== null && target.startsWith("plugin-platform/build/") && !use.file.startsWith("plugin-platform/build/")) found.push(`构建预设只给作者工具用，产品代码不引用：${where}`);
        if (isTestLibrary(use.specifier)) found.push(`产品代码引用了测试库：${where}`);
        if (use.specifier === "proper-lockfile" || use.specifier.startsWith("proper-lockfile/")) found.push(`锁只经 @notnotype/nb-file-lock 取（锁的过期参数只有那一份）：${where}`);
        if (importsTesting(use, target)) found.push(`产品代码引用了测试支持代码（testing/ 或内核的 */testing 入口）：${where}`);
        if (target !== null && isPluginSdk(target) && !isPluginSdk(use.file)) found.push(`产品代码引用了作者包 plugin-sdk/：${where}`);
        // 插件里 Skill 的脚本（`plugins/<插件>/skills/`）不是插件代码：Bun 单独运行它，构建把它连同 npm 依赖打成单文件（docs/specs/agent/skills.md 输出 30）。
        if (isExample(use.file) && !isSkillScript(use.file) && ((target !== null && !isExample(target)) || (target === null && !EXAMPLE_PACKAGES.includes(use.specifier)))) {
            found.push(`示例插件只能引用 SDK、宿主共享的包与示例插件：${where}`);
        }
        if (target === "development-manifest" && !DEVELOPMENT_ENTRIES.includes(use.file)) found.push(`只有开发入口能引用开发清单：${where}`);
        if (target !== null && isDevelopmentPlugin(target) && !isDevelopmentPlugin(use.file) && use.file !== "development-manifest.ts" && !DEVELOPMENT_ENTRIES.includes(use.file) && !(isLabScene(use.file) && isSceneKit(target))) {
            found.push(`只有开发入口能引用开发插件（插件的场景只经 plugins/lab/web/scene-kit）：${where}`);
        }
        if (target !== null && isLabScene(target) && !isLabScene(use.file) && !isDevelopmentPlugin(use.file)) found.push(`只有 Lab 与插件的场景能引用 web/lab/：${where}`);
        if (use.file.startsWith("ui/") && target !== null && !target.startsWith("ui/") && !target.startsWith("shared/")) found.push(`共享前端组件只能引用 ui/ 与 shared/：${where}`);
        if ((target === "web/development-plugins" || target === "web/development-lab-embed") && !(use.dynamic === true && use.file === "web/main.ts")) found.push(`前端开发入口只能由 web/main.ts 在 import.meta.env.DEV 分支里动态加载：${where}`);
        if (target !== null && isMigrationToken(target) && !use.typeOnly && use.file !== "server/state-migrations/runner.ts") found.push(`状态迁移的令牌只由迁移运行器铸造，别处只引类型：${where}`);
    }
    return found;
}

/**
 * 通用的第三方插件管理（`src/plugin-platform/`，docs/modules/monorepo-boundaries.md）：将来要抽成通用包的部分，只依赖内核与
 * 列名的通用件，不引用应用的插件、合同与档案；“这是哪个应用”的事实都由调用方交来的平台档案给出，源码里不写应用名。
 * 构建预设所在的 `build/` 另可以用打包器。测试与 `testing/` 不受限。
 * nb-plugin-format 的 `./neurobook` 不在列：它是应用的取值。
 * `@notnotype/owned-process`：git 来源（`backend/sources/git.ts`）经它起子进程，中止时整棵进程树一起结束。
 */
const PLATFORM_ALLOWED_PACKAGES = /^(?:@notnotype\/nb-runtime\/[a-z-]+|@notnotype\/nb-file-lock|@notnotype\/owned-process|@notnotype\/nb-plugin-format\/(?:format|signature|package|marketplace|fetch|archive|manifest-file|github)|typebox|typebox\/value|semver|fflate|fast-xml-parser|bun|node:.+)$/u;
const PLATFORM_BUILD_PACKAGES = /^(?:vite|rolldown|@vitejs\/plugin-vue|vue\/compiler-sfc|@iconify\/utils)$/u;
const APP_NAMES = /nbook|neurobook/iu;

function platformViolations(uses: ReadonlyArray<ImportUse>): string[] {
    return uses.flatMap((use) => {
        if (!use.file.startsWith("plugin-platform/")) return [];
        const target = targetInSrc(use);
        if (target === null) {
            if (PLATFORM_ALLOWED_PACKAGES.test(use.specifier)) return [];
            if (use.file.startsWith("plugin-platform/build/") && PLATFORM_BUILD_PACKAGES.test(use.specifier)) return [];
            return [`通用插件管理只能用内核与列名的包：${use.file} -> ${use.specifier}`];
        }
        if (target.startsWith("plugin-platform/")) return [];
        return [`通用插件管理不引用应用的代码：${use.file} -> ${use.specifier}`];
    });
}

/** 去掉导入语句之后仍出现应用名的行：导入说明符里的 `nbook/` 是应用的路径别名，不算。 */
function appNameLines(file: string): string[] {
    const at = relative(SRC, file);
    return readFileSync(file, "utf8").split("\n").flatMap((line, index) => {
        const code = line.replace(/(?:from|import)\s*\(?\s*["'][^"']+["']/gu, "");
        return APP_NAMES.test(code) ? [`${at}:${String(index + 1)}：${line.trim()}`] : [];
    });
}

describe("通用插件管理的边界", () => {
    const sources = sourceFiles(join(SRC, "plugin-platform"));

    it("只依赖内核与列名的通用件，不引用应用的插件、合同与档案", () => {
        expect(sources.length).toBeGreaterThan(10);
        expect(platformViolations(sources.flatMap(importsOf))).toEqual([]);
    });

    it("源码里不写应用名：这是哪个应用由平台档案给出", () => {
        expect(sources.flatMap(appNameLines)).toEqual([]);
    });

    it("每条规则都能拦下对应的违规", () => {
        const use = (file: string, specifier: string): ImportUse => ({file, specifier, typeOnly: false});
        const cases = [
            use("plugin-platform/backend/inventory.ts", "nbook/plugins/plugins/shared/contracts"),
            use("plugin-platform/backend/record.ts", "nbook/plugin-platform-profile"),
            use("plugin-platform/web/plugin-code.ts", "nbook/sdk/index"),
            use("plugin-platform/backend/loader.ts", "vite"),
            use("plugin-platform/shared/types.ts", "vue"),
            // 锁一律经 nb-file-lock 取，锁参数只有一份。
            use("plugin-platform/backend/startup.ts", "proper-lockfile"),
            use("plugin-platform/backend/record.ts", "@notnotype/nb-plugin-format/neurobook"),
        ];
        expect(cases.map((item) => platformViolations([item]).length)).toEqual(cases.map(() => 1));
        expect(platformViolations([
            use("plugin-platform/build/build-plugin.ts", "vite"),
            use("plugin-platform/backend/record.ts", "@notnotype/nb-file-lock"),
            use("plugin-platform/backend/record.ts", "@notnotype/nb-runtime/plugin-manifest"),
            use("plugin-platform/backend/startup.ts", "./record"),
        ])).toEqual([]);
        expect(APP_NAMES.test("const name = \"NeuroBook\";".replace(/(?:from|import)\s*\(?\s*["'][^"']+["']/gu, ""))).toBe(true);
    });
});

describe("包内依赖方向", () => {
    // 规则逐条导入判定、不跨文件，按目录分开跑结论一样。全部源码合成一条要解析两千多个文件，冷启动就要约 4 秒，机器一忙就超过
    // 单条用例的上限；分开以后每条只解析自己那一片，失败时也直接看到是哪个目录。目录名现读，新增的目录自动在内。
    const PLUGINS = join(SRC, "plugins");
    const areas: ReadonlyArray<readonly [string, () => string[]]> = [
        ["src 下的单个文件", () => sourceFilesIn(SRC)],
        ...directoriesIn(SRC).filter((name) => name !== "plugins" && name !== "testing").map((name): readonly [string, () => string[]] => [name, () => sourceFiles(join(SRC, name))]),
        ["plugins 下的单个文件", () => sourceFilesIn(PLUGINS)],
        ...directoriesIn(PLUGINS).map((name): readonly [string, () => string[]] => [`plugins/${name}`, () => sourceFiles(join(PLUGINS, name))]),
        ["示例插件", () => sourceFiles(EXAMPLE_PLUGINS)],
    ];

    it.each(areas)("前后端、共用代码与插件之间只按目录约定引用：%s", (_name, files) => {
        expect(violationsOf(files().flatMap(importsOf))).toEqual([]);
    });

    it("分开的几片合起来就是全部源码", () => {
        expect(areas.flatMap(([, files]) => files()).sort()).toEqual([...sourceFiles(SRC), ...sourceFiles(EXAMPLE_PLUGINS)].sort());
    });

    it("装配运行实例一律经 src/application.ts：内核的 createApplication 只在那里导入（漏传平台档案时内置插件的贡献会被拒）", () => {
        const KERNEL_CREATE = /import\s*\{[^}]*\bcreateApplication\b[^}]*\}\s*from\s*["']@notnotype\/nb-runtime\/application["']/u;
        const everywhere = (directory: string): string[] => readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "dist" ? [] : everywhere(path);
            return /\.(ts|vue)$/u.test(entry.name) ? [path] : [];
        });
        const root = resolve(SRC, "..");
        const users = ["src", "plugin-sdk", "scripts", "e2e"].flatMap((directory) => everywhere(join(root, directory))).filter((file) => file !== import.meta.path && KERNEL_CREATE.test(readFileSync(file, "utf8"))).map((file) => relative(root, file));
        expect(users).toEqual(["src/application.ts"]);
        expect(KERNEL_CREATE.test('import {createInstanceTable, createApplication} from "@notnotype/nb-runtime/application";')).toBe(true);
    });

    it("产品里的 Hono 应用都把错误交回分发层（Hono 缺省吞掉错误、回纯文本 500）", () => {
        const swallowing = sourceFiles(SRC).filter((file) => !file.includes("/testing/")).filter((file) => {
            const text = readFileSync(file, "utf8");
            return text.split("new Hono").length !== text.split(/\.onError\(rethrowRouteError\)/u).length;
        }).map((file) => relative(SRC, file));
        expect(swallowing).toEqual([]);
    });

    it("import.meta.glob 只出现在 Lab", () => {
        expect(globUsers(sourceFiles(SRC)).filter((file) => !globAllowed(file))).toEqual([]);
        expect(globUsers(sourceFiles(SRC))).toContain("plugins/lab/web/component-index.ts");
        expect(globAllowed("web/main.ts")).toBe(false);
    });

    it("每条规则都能拦下对应的违规（防止解析或判定失效后永远通过）", () => {
        const use = (file: string, specifier: string, typeOnly = false): ImportUse => ({file, specifier, typeOnly});
        const cases: ReadonlyArray<ImportUse> = [
            use("web/host/window.ts", "nbook/server/start"),
            use("web/host/window.ts", "node:fs"),
            use("plugins/files/backend/plugin.ts", "../web/view"),
            use("plugins/files/backend/plugin.ts", "vue"),
            use("project/start.ts", "vue"),
            use("web/host/window.ts", "nbook/plugins/storage/backend/plugin"),
            use("shared/browser-bootstrap.ts", "@notnotype/nb-host/server"),
            use("plugins/workbench/web/plugin.ts", "nbook/plugins/editor/web/plugin"),
            use("web/main.ts", "vite"),
            use("server/start.ts", "nbook/plugin-platform/build/build-plugin"),
            use("web/host/window.ts", "@vue/test-utils"),
            use("server/main.ts", "nbook/development-manifest"),
            use("web/plugins.ts", "nbook/plugins/lab/web/plugin"),
            use("web/main.ts", "./development-plugins"),
            {file: "web/mount.ts", specifier: "./development-plugins", typeOnly: false, dynamic: true},
            use("ui/JsonViewer.vue", "nbook/web/host/window"),
            use("ui/JsonViewer.vue", "node:fs"),
            use("plugins/lab/web/fixtures/SettingsRowFixture.vue", "nbook/plugins/commands/plugin"),
            use("plugins/workbench/web/lab/lab-command-scene.ts", "nbook/plugins/commands/plugin"),
            use("plugins/lab/web/LabShell.vue", "nbook/plugins/workbench/web/commands/keymap"),
            use("plugins/projects/web/plugin.ts", "nbook/plugins/workbench/web/contracts"),
            use("plugins/projects/web/plugin.ts", "nbook/plugins/commands/shared/registry"),
            use("server/start.ts", "nbook/server/testing/test-plugins"),
            use("plugins/storage/backend/plugin.ts", "./testing/partition-writer"),
            use("web/host/window.ts", "@notnotype/nb-runtime/remote/testing"),
            use("server/main.ts", "../../plugin-sdk/examples/plugins/notes/backend/plugin"),
            use("server/start.ts", "../../plugin-sdk/build"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "../../clock/backend/plugin"),
            use("../plugin-sdk/examples/plugins/notes/web/plugin.ts", "../backend/plugin"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "../web/plugin"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "nbook/plugins/storage/shared/contracts"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "@notnotype/nb-runtime/plugins"),
            use("../plugin-sdk/examples/plugins/notes/web/plugin.ts", "@notnotype/nb-ui/composables"),
            use("plugins/canon/web/rows.ts", "@notnotype/nb-canon"),
            use("plugins/canon/shared/components.ts", "@notnotype/nb-canon/node"),
            use("plugins/plot/core/beats/read.ts", "@notnotype/nb-canon"),
            use("plugins/plot/core/beats/beats.ts", "@notnotype/nb-canon/node"),
            use("plugins/plot/core/beats/helpers.ts", "node:crypto"),
            use("web/host/window.ts", "@notnotype/nb-file-lock"),
            use("plugins/files/shared/contracts.ts", "@notnotype/nb-file-lock", true),
            use("web/host/window.ts", "@notnotype/nb-host/server"),
            use("server/start.ts", "@notnotype/nb-host/web"),
            use("plugins/files/shared/contracts.ts", "@notnotype/nb-host/web"),
            use("web/host/window.ts", "@notnotype/nb-models/core"),
            use("plugins/files/backend/rooted.ts", "proper-lockfile"),
            // 插件的场景只经 scene-kit 用 Lab；产品代码（含同一插件、只引类型）不引 web/lab/。
            use("plugins/canon/web/lab/fixtures.ts", "nbook/plugins/lab/web/lab-subject"),
            use("plugins/canon/web/lab/ConfirmBarFixture.vue", "../../../lab/web/LabFixtureControls.vue"),
            use("plugins/canon/web/entry-page.ts", "./lab/fixtures"),
            use("plugins/canon/web/entry-page.ts", "./lab"),
            use("plugins/canon/web/entry-page.ts", "./lab/canon-text", true),
            use("plugins/plot/web/plugin.ts", "nbook/plugins/canon/web/lab/canon-text", true),
            use("server/process.ts", "./state-migrations/token"),
            use("server/start.ts", "nbook/server/state-migrations/token.ts"),
        ];
        expect(cases.map((item) => violationsOf([item]).length)).toEqual(cases.map(() => 1));
        expect(violationsOf([
            use("plugins/workbench/web/plugin.ts", "nbook/plugins/editor/web/plugin", true),
            use("plugins/projects/web/plugin.ts", "nbook/plugins/workbench/shared/contracts"),
            use("plugins/storage/web/plugin.ts", "nbook/plugins/commands/shared/contracts"),
            use("server/development-main.ts", "nbook/development-manifest"),
            use("project/development-main.ts", "nbook/development-manifest"),
            use("development-manifest.ts", "./plugins/lab/plugin"),
            use("web/development-plugins.ts", "nbook/plugins/lab/web/plugin"),
            use("plugins/workbench/web/lab/lab-command-scene.ts", "nbook/plugins/commands/shared/registry"),
            use("plugins/lab/web/fixtures/SettingsRowFixture.vue", "nbook/plugins/workbench/web/components/WorkbenchCommandPalette.vue"),
            use("plugins/workbench/web/lab/LabCommandSceneLayer.vue", "nbook/plugins/workbench/web/components/WorkbenchCommandPalette.vue"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "@notnotype/nb-plugin-sdk"),
            use("../plugin-sdk/examples/plugins/skill-pack/skills/word-count/scripts/count.ts", "yaml"),
            use("../plugin-sdk/examples/plugins/snippets/web/plugin.ts", "@notnotype/nb-plugin-sdk/settings/browser"),
            use("../plugin-sdk/examples/plugins/counter/backend/plugin.ts", "@vue/reactivity"),
            use("../plugin-sdk/examples/plugins/notes/backend/plugin.ts", "../../clock/shared/contracts"),
            use("../plugin-sdk/examples/plugins/notes/web/plugin.ts", "../shared/contracts"),
            use("plugins/canon/web/rows.ts", "@notnotype/nb-canon", true),
            use("plugins/canon/web/rows.ts", "@notnotype/nb-canon/schema"),
            use("plugins/plot/core/beats/read.ts", "@notnotype/nb-canon", true),
            use("plugins/plot/core/beats/read.ts", "@notnotype/nb-canon/schema"),
            use("plugins/canon/web/components/entry-text.ts", "@notnotype/nb-canon/grammar"),
            use("plugins/canon/backend/remote.ts", "@notnotype/nb-canon"),
            use("plugins/files/backend/rooted.ts", "@notnotype/nb-file-lock"),
            use("plugins/files/shared/contracts.ts", "@notnotype/nb-host/socket"),
            use("web/host/connection.ts", "@notnotype/nb-host/web"),
            use("server/start.ts", "@notnotype/nb-host/socket"),
            use("plugins/models/web/models-store.ts", "@notnotype/nb-models/contract"),
            use("plugins/models/backend/plugin.ts", "@notnotype/nb-models/core"),
            use("plugins/canon/web/lab/fixtures.ts", "nbook/plugins/lab/web/scene-kit"),
            use("plugins/canon/web/lab/ConfirmBarFixture.vue", "../../../lab/web/scene-kit"),
            use("plugins/canon/web/lab/fixtures.ts", "../components/ConfirmBar.vue", true),
            use("plugins/network/web/lab/NetworkPageFixture.vue", "nbook/plugins/models/web/models-store"),
            use("plugins/editor/web/lab/EditorAreaFixture.vue", "nbook/plugins/explorer/web/lab/memory-files"),
            use("plugins/lab/web/fixtures/nb-agent-ui/composer-host.ts", "nbook/plugins/prompt/web/lab/menu"),
            use("server/state-migrations/runner.ts", "./token"),
            use("server/start.ts", "./state-migrations/token", true),
        ])).toEqual([]);

        expect(importsOf(join(SRC, "web", "main.ts")).some((item) => item.specifier === "./development-plugins" && item.dynamic === true)).toBe(true);
        expect(violationsOf(importsOf(join(SRC, "web", "main.ts")))).toEqual([]);
        const parsed = importsOf(join(SRC, "web", "host", "window.ts"));
        expect(parsed.some((item) => item.specifier === "nbook/shared/browser-bootstrap" && !item.typeOnly)).toBe(true);
        expect(parsed.some((item) => item.specifier === "nbook/manifest" && item.typeOnly)).toBe(true);
        // 示例插件确实在扫描范围里，路径带 `../plugin-sdk/examples/` 前缀。
        const example = importsOf(join(EXAMPLE_PLUGINS, "notes", "backend", "plugin.ts"));
        expect(example.some((item) => item.file === "../plugin-sdk/examples/plugins/notes/backend/plugin.ts" && item.specifier === "../shared/contracts")).toBe(true);
    });
});

/**
 * 统计插件从不联网（docs/specs/stats/local.md 输出 15）：按导入图与源码里的网络入口检查，运行期不拦截。查的是 `plugins/stats/`
 * 下的产品源码（不含测试、`testing/` 与 Lab 场景 `web/lab/`），只看直接导入：被引的共用代码与别的插件的合同由各自的规则管。
 * Lab 场景只在开发版里经 Lab 的总登记表加载，产品代码引不到它（开发插件的规则管）。
 *
 * 导入用白名单（黑名单列不全第三方包），按现在用到的收窄：内核的几个公开入口、TypeBox、统计视图用的 Vue 与 nb-ui 的组件与翻译端口、
 * 统计页的图用的 ECharts 按需入口（只画图，不发请求；地图数据由调用方注册，统计不用；只有 `web/charts/echarts.ts` 引它）、应用的共用代码 `shared/`、设置页的零件 `ui/settings/`、别的插件的 `shared/contracts.ts` 与本插件自己的文件。只引类型的导入编译后
 * 不剩代码，不查（插件描述的类型来自产品清单）。以后要用别的包时在这里登记。
 */
const STATS_PLUGIN = "plugins/stats/";
const STATS_LAB = "plugins/stats/web/lab/";
const STATS_ECHARTS = "plugins/stats/web/charts/echarts.ts";
const STATS_ALLOWED_PACKAGES = /^(?:@notnotype\/nb-runtime\/(?:diagnostics|plugins|remote|services)|@notnotype\/nb-ui\/(?:components|text-port)|echarts\/(?:charts|components|core|renderers)|typebox|vue)$/u;

function statsImportViolations(uses: ReadonlyArray<ImportUse>): string[] {
    return uses.flatMap((use) => {
        if (!use.file.startsWith(STATS_PLUGIN) || use.typeOnly) return [];
        const target = targetInSrc(use);
        const allowed = target === null
            ? STATS_ALLOWED_PACKAGES.test(use.specifier)
            : target.startsWith(STATS_PLUGIN) || target.startsWith("shared/") || target.startsWith("ui/settings/") || isPluginContracts(target);
        if (!allowed) return [`统计插件只能引用列名的包、共用代码、设置页零件、别的插件的合同与自己的文件：${use.file} → ${use.specifier}`];
        // ECharts 跟着统计页的块懒加载：别处一静态导入，它就进了窗口的入口块。
        if (use.specifier.startsWith("echarts/") && use.file !== STATS_ECHARTS) return [`统计插件只在 ${STATS_ECHARTS} 里导入 ECharts：${use.file} → ${use.specifier}`];
        return [];
    });
}

/**
 * 源码里的网络入口：这几个全局名（含 `globalThis.fetch`、`navigator.sendBeacon` 这类写法，属性名同名也算）、任何位置的标识符 `Bun`、
 * 直接调用的 `require(…)` 与动态 `import(…)`（拼出来的模块名白名单查不到；`context.services.require` 这样的方法不算）。动态导入只放过
 * 字面量的相对路径（统计视图懒加载自己的组件，`import("./components/StatsPage.vue")`）：它和静态导入一样记进导入图，目标由上面的
 * 白名单查。
 * 按语法树查，注释与普通字符串里的字样不算；`x["fetch"]` 这样按字符串取的也算。
 *
 * `Bun` 不论怎么用都算：统计插件用不到 Bun 的任何接口，而只查 `Bun.connect` 一类的属性访问拦不住别名（`const runtime = Bun`）、
 * 解构（`const {connect} = Bun`）与变量下标（`Bun[method]`）。剩下拦不住的是不写出这个名字的取法（`globalThis["B" + "un"]`）。
 */
const NETWORK_NAMES = new Set(["fetch", "WebSocket", "XMLHttpRequest", "EventSource", "sendBeacon", "Bun"]);
const isRelativeLiteral = (node: ts.Node | undefined): boolean => node !== undefined && ts.isStringLiteralLike(node) && node.text.startsWith(".");

function networkUses(path: string, text: string): string[] {
    const code = path.endsWith(".vue") ? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gu)].map((match) => match[1]!).join("\n") : text;
    const source = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found: string[] = [];
    const report = (node: ts.Node, what: string): void => {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        found.push(`${path}:${String(line)}：${what}`);
    };
    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && NETWORK_NAMES.has(node.text)) report(node, node.text);
        else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && NETWORK_NAMES.has(node.argumentExpression.text)) report(node, node.argumentExpression.text);
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && !isRelativeLiteral(node.arguments[0])) report(node, "import(…)");
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") report(node, "require(…)");
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/**
 * 指标声明的位置（stats/local.md 输入、`plugins/stats/README.md`）：`nbook.stats.metrics` 的贡献只写在插件描述的顶层 `contributions`。
 * 写在某个位置的插件定义或入口上，只有那一处登记，统计的服务端看不到，记数按“未声明”丢弃、不报错。查三处产品定义表（描述的
 * 顶层贡献由 `definitionAt` 并入，表里的定义还没并）。
 */
function misplacedMetricDeclarations(tables: Readonly<Record<string, Readonly<Record<string, PluginDefinition>>>>): string[] {
    return Object.entries(tables).flatMap(([location, definitions]) => Object.values(definitions).flatMap((definition) => [
        ...(definition.contributions ?? []).filter((item) => item.capability === METRICS_POINT).map((item) => `${location} ${definition.id} 的定义：${item.id}`),
        ...definition.entries.flatMap((entry) => (entry.contributions ?? []).filter((item) => item.capability === METRICS_POINT).map((item) => `${location} ${definition.id}/${entry.id} 的入口：${item.id}`)),
    ]));
}

describe("统计插件的边界", () => {
    const sources = sourceFiles(join(SRC, "plugins", "stats")).filter((file) => !relative(SRC, file).startsWith(STATS_LAB));

    it("只引用列名的包、共用代码、设置页零件、别的插件的合同与自己的文件", () => {
        expect(sources.length).toBeGreaterThan(5);
        expect(statsImportViolations(sources.flatMap(importsOf))).toEqual([]);
    });

    it("源码里没有网络入口（fetch、WebSocket、XMLHttpRequest、EventSource、sendBeacon、Bun、动态导入）", () => {
        expect(sources.flatMap((file) => networkUses(relative(SRC, file), readFileSync(file, "utf8")))).toEqual([]);
    });

    it("nbook.stats.metrics 只写在插件描述的顶层", () => {
        expect(misplacedMetricDeclarations({server: serverPluginDefinitions, project: projectPluginDefinitions, browser: browserPluginDefinitions})).toEqual([]);
        // 顶层确实有这类声明：规则查的是它们会被误挪去的地方。
        expect(productPlugins.filter((plugin) => (plugin.contributions ?? []).some((item) => item.capability === METRICS_POINT)).map((plugin) => plugin.id)).toEqual(expect.arrayContaining(["nbook.stats", "nbook.models", "nbook.projects"]));
    });

    it("每条规则都能拦下对应的违规", () => {
        const use = (file: string, specifier: string, typeOnly = false): ImportUse => ({file, specifier, typeOnly});
        const imports: ReadonlyArray<ImportUse> = [
            use("plugins/stats/backend/engine.ts", "node:http"),
            use("plugins/stats/client/sender.ts", "@notnotype/nb-host/web"),
            use("plugins/stats/backend/engine.ts", "@notnotype/nb-runtime/application"),
            use("plugins/stats/web/text.ts", "@notnotype/nb-agent-ui"),
            use("plugins/stats/web/components/StatsPage.vue", "@notnotype/nb-ui/theme"),
            use("plugins/stats/web/plugin.ts", "nbook/ui/workbench/WorkbenchShell.vue"),
            use("plugins/stats/web/plugin.ts", "nbook/plugins/projects/shared/word-metrics"),
            {file: "plugins/stats/web/plugin.ts", specifier: "../../files/web/plugin", typeOnly: false, dynamic: true},
            use("plugins/stats/backend/plugin.ts", "nbook/plugins/storage/backend/plugin"),
            use("plugins/stats/backend/plugin.ts", "../../files/backend/rooted"),
            {file: "plugins/stats/backend/engine.ts", specifier: "node:net", typeOnly: false, dynamic: true},
        ];
        expect(imports.map((item) => statsImportViolations([item]).length)).toEqual(imports.map(() => 1));
        expect(statsImportViolations([
            use("plugins/stats/plugin.ts", "nbook/manifest", true),
            use("plugins/stats/backend/engine.ts", "./records"),
            use("plugins/stats/backend/engine.ts", "../shared/contracts"),
            use("plugins/stats/web/text.ts", "../locales/en-US.json"),
            use("plugins/stats/backend/engine.ts", "nbook/shared/local-date"),
            use("plugins/stats/backend/plugin.ts", "nbook/plugins/storage/shared/contracts"),
            use("plugins/stats/client/sender.ts", "@notnotype/nb-runtime/remote"),
            use("plugins/stats/shared/contracts.ts", "typebox"),
            use("plugins/stats/web/dashboard-store.ts", "vue"),
            use("plugins/stats/web/components/StatsPage.vue", "@notnotype/nb-ui/components"),
            use("plugins/stats/web/components/StatsPage.vue", "@notnotype/nb-ui/text-port"),
            use("plugins/stats/web/plugin.ts", "nbook/ui/settings/settings-page"),
            use("plugins/stats/web/dashboard.ts", "nbook/plugins/projects/shared/word-metrics", true),
            {file: "plugins/stats/web/plugin.ts", specifier: "./components/StatsPage.vue", typeOnly: false, dynamic: true},
            use("plugins/files/backend/rooted.ts", "node:fs"),
        ])).toEqual([]);

        const network = [
            "void fetch(\"https://example.com\");",
            "void globalThis.fetch(url);",
            "const socket = new WebSocket(url);",
            "const request = new XMLHttpRequest();",
            "const events = new EventSource(url);",
            "navigator.sendBeacon(url, body);",
            "void self[\"fetch\"](url);",
            "void Bun.connect({hostname: \"x\", port: 1, socket: {}});",
            "Bun.listen({hostname: \"x\", port: 1, socket: {}});",
            "Bun.serve({port: 1});",
            "const runtime = Bun; runtime.connect({hostname: \"x\", port: 1, socket: {}});",
            "const {connect} = Bun; void connect({hostname: \"x\", port: 1, socket: {}});",
            "const method = \"connect\"; void Bun[method]({hostname: \"x\", port: 1, socket: {}});",
            "const http = await import(\"node:http\");",
            "const name = \"node:\" + \"http\"; await import(name);",
            "const net = require(\"node:net\");",
        ];
        expect(network.map((code) => networkUses("plugins/stats/backend/engine.ts", code).length)).toEqual(network.map(() => 1));
        expect(networkUses("plugins/stats/backend/engine.ts", "// 不用 fetch、WebSocket，也不 import(\"node:http\")\n/** Bun.connect */\nconst word = \"fetch\";\nconst stats = context.services.require(statsKey);")).toEqual([]);
        // 字面量的相对路径放过（目标归导入白名单查）；包名、拼出来的名字照样拦（上面的反例）。
        expect(networkUses("plugins/stats/web/plugin.ts", "const page = await import(\"./components/StatsPage.vue\");")).toEqual([]);
        expect(networkUses("plugins/stats/web/plugin.ts", "const page = await import(`./components/${name}.vue`);")).toHaveLength(1);

        const metric = {capability: METRICS_POINT, id: "test.wrong.opened", declaration: {}};
        const entry = {id: "server", location: "server" as const, activationEvents: [], activate: () => ({})};
        expect(misplacedMetricDeclarations({server: {a: {id: "test.wrong", contributions: [metric], entries: []}}})).toHaveLength(1);
        expect(misplacedMetricDeclarations({project: {a: {id: "test.wrong", entries: [{...entry, location: "project", contributions: [metric]}]}}})).toHaveLength(1);
        expect(misplacedMetricDeclarations({server: {a: {id: "test.right", entries: [{...entry, contributions: [{capability: "nbook.http.routes", id: "test.right", declaration: {}}]}]}}})).toEqual([]);
    });
});

/**
 * 取书只经 `shared/book-ref.ts`（docs/specs/canon/agent-tools.md 输出 27、28；t34 计划“取书只在一处”）：设定与剧情插件的后端（给 Agent 的
 * 工具与 eval 方法在其中），不自己读会话所属的作品（`session.project`）、不自己取项目租约（`.acquire(`）。各写一份，失败码、文字与租约的
 * 释放就会各走各的。会话对象原样交给 `withBook`，调用方不解构它。
 * 这是文本扫描：拦得住照抄一份的写法，拦不住换个名字绕开。
 */
const BOOK_BACKEND_DIRECTORIES = ["plugins/canon/backend", "plugins/plot/backend"];
const BOOK_ACCESS = /\bsession\.project\b|\.acquire\(/u;

/** 去掉块注释与行注释（注释里提到这两种写法不算）。字符串里的 `//` 会被误当注释，只会少报、不会多报。 */
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|[^:"'`])\/\/.*$/gmu, "$1");

function directBookAccess(file: string, text: string): string[] {
    return withoutComments(text).split("\n").flatMap((line, index) => (BOOK_ACCESS.test(line) ? [`${file}:${String(index + 1)}：${line.trim()}`] : []));
}

/** 这些目录里的非测试源文件，不只 `agent-*.ts`：世界服务、远程节点等别的文件里读会话所属的作品或自取租约，同样是各写一份（目录不存在时为空）。 */
function bookBackendFiles(): string[] {
    return BOOK_BACKEND_DIRECTORIES.flatMap((directory) => {
        let names: string[];
        try {
            names = readdirSync(join(SRC, directory));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
            throw error;
        }
        return names.filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => `${directory}/${name}`);
    });
}

describe("取书只经 book-ref", () => {
    const files = bookBackendFiles();
    const accessOf = (file: string): string[] => directBookAccess(file, readFileSync(join(SRC, file), "utf8"));

    it("设定与剧情插件的后端源文件里没有直接取书的写法（session.project、.acquire(）", () => {
        // 范围含 agent-*.ts 与同目录的别的源文件（remote.ts、world-host.ts 等）。
        expect(files).toEqual(expect.arrayContaining(["plugins/canon/backend/agent-core.ts", "plugins/canon/backend/agent-tools.ts", "plugins/canon/backend/remote.ts", "plugins/plot/backend/server.ts"]));
        expect(files.flatMap(accessOf)).toEqual([]);
    });

    it("取书的实现只在 shared/book-ref.ts：规则没有因取书搬去别处而空过", () => {
        expect(directBookAccess("shared/book-ref.ts", readFileSync(join(SRC, "shared", "book-ref.ts"), "utf8")).length).toBeGreaterThan(0);
    });

    it("规则能拦下违规，放过注释里的提及", () => {
        const bad = ["const p = session.project;", "const acquired = await projects.acquire(project);", "execute: (args) => run(session.project)", "    .acquire(x);"];
        expect(bad.map((code) => directBookAccess("x.ts", code).length)).toEqual(bad.map(() => 1));
        expect(directBookAccess("x.ts", "// 不读 session.project，也不 .acquire(\n/** 取书经 withBook，不写 session.project */\nconst book = await withBook(services.projects, session.projectId, args.project);")).toEqual([]);
    });
});
