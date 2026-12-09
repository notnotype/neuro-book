/**
 * 前端只经三个合同包认识后端（ADR 0059 决策 2、4）：前端直接导入模块的实现，模块拆成单独的服务或换语言重写时前端就跟着坏；
 * 合同包换语言后仍然留着。按白名单检查，规则与理由在本包的 `AGENTS.md`，与合同测试包的 `boundary.test.ts` 同一种写法：
 * 以后新增的模块包、应用包、内核包不在名单上，进前端就失败，不用等谁想起来改禁止名单。
 *
 * - `src/` 的源码（`.ts`、`.vue`，连同将来放在这里的组件测试）：`@notnotype/*` 只许 nb-ui、两个前端共用的外壳包（都含子路径）与三个合同包各自的
 *   `./constants`（反馈合同包的规则函数也从这里导出，不带 TypeBox），第三方包不限；不许 `bun:`、`node:`，它们在浏览器里没有，要到构建或运行时才失败。合同包的入口 `.` 带着全部
 *   schema 与 TypeBox 的运行时，只取一个常量也会整个打进访客的入口块（账号合同包，B2 审查第 11 条）或看板块（统计合同包，
 *   B5 审查第 12 条），两处都量过；反馈合同包同理（管理面板的问卷页）。
 * - ECharts（连同它的渲染库 ZRender）只许 `src/pages/admin/dashboard/charts/echarts.ts` 在运行时导入，别处只许 `import type`：
 *   按需导入的清单在那一个文件里，别处一条 `import "echarts"` 就把整包（约 390 KB gzip）带进来，导入了图表模块的页面也会把它带进
 *   自己的块。体积与“只在看板的块里”另由 `tests/build.test.ts` 量。
 * - Markdown 库（`marked`）不许浏览器代码导入：条款正文在构建时由 `build/legal-docs.ts` 转成 HTML，浏览器里不用它（计划 3.11）。
 *   它是开发依赖，只由构建插件用；产物里有没有它另由 `tests/build.test.ts` 按来源查。
 * - `src/` 的样式：`@import` 的包照上一条；`@source` 的相对路径不出本包。样式里的 `@import` 能把别的包的源码带进来。
 * - `tests/`、`e2e/`（Playwright，由 Node 跑）、`build/`（构建插件）与包根的 `vite.config.ts`、`vitest.config.ts`：跑在 Bun 或 Node 里，另许 `bun:`、`node:`
 *   与测试支持包。
 * - `e2e/real/`（真实冒烟，起真的 `nb-site serve`）另许合同测试包的 `./testing`：起进程、造管理员、扮演 OAuth 客户端的底座，与合同测试
 *   同一套。只许这一个子路径（不带 `bun:test` 钩子、能在 Node 里跑），只许这个目录：别处的测试与浏览器代码照样拦下。
 * - 相对导入不出本包。
 * - 清单：`dependencies`（及 `peerDependencies`、`optionalDependencies`）里的工作区包只许 nb-ui、外壳包与三个合同包，
 *   `devDependencies` 里的只许测试支持包与合同测试包（后者只给 `e2e/real/`）。
 *
 * 扫描的写法与它的取舍见 `@notnotype/neuro-book-test-support/import-boundary`。
 */

import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {offendingSpecifiers, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const PACKAGE_ROOT = join(import.meta.dir, "..");

/** 浏览器代码能导入的工作区包：nb-ui 与外壳包含子路径，三个合同包只许不带 schema 的 `./constants`。 */
const BROWSER_WORKSPACE = /^@notnotype\/(?:(?:nb-ui|nb-site-shell)(?:\/|$)|nb-site-(?:identity|telemetry|feedback)-contract\/constants$)/u;
/** 跑在 Bun 或 Node 里的测试与配置能导入的工作区包（含子路径）：fixture 要用账号合同的 schema 检查形状。 */
const FRONTEND_WORKSPACE = /^@notnotype\/(?:nb-ui|nb-site-shell|nb-site-identity-contract|nb-site-telemetry-contract|nb-site-feedback-contract)(?:\/|$)/u;
/** 工作区包与平台内置模块以外的说明符，即第三方包。 */
const THIRD_PARTY = /^(?!@notnotype\/|bun:|node:)/u;
/** ECharts 与 ZRender（含子路径）。 */
const ECHARTS = /^(?:echarts|zrender)(?:\/|$)/u;
/** 浏览器代码里除 ECharts 与 Markdown 库之外的第三方包。 */
const BROWSER_THIRD_PARTY = /^(?!@notnotype\/|bun:|node:|(?:echarts|zrender|marked)(?:\/|$))/u;
const BROWSER_RULE: ImportRule = {packages: [BROWSER_WORKSPACE, BROWSER_THIRD_PARTY], typeOnly: [ECHARTS], within: PACKAGE_ROOT};
/** 全站唯一在运行时导入 ECharts 的文件。 */
const ECHARTS_FILE = join(PACKAGE_ROOT, "src", "pages", "admin", "dashboard", "charts", "echarts.ts");
const ECHARTS_RULE: ImportRule = {...BROWSER_RULE, packages: [...BROWSER_RULE.packages, ECHARTS]};
const BUN_RULE: ImportRule = {packages: [FRONTEND_WORKSPACE, THIRD_PARTY, /^bun:[a-z]+$/u, /^node:[a-z_/]+$/u, /^@notnotype\/neuro-book-test-support\/[a-z-]+$/u], within: PACKAGE_ROOT};
/** 真实冒烟的目录；那里另许合同测试包的公开入口 `./testing`。 */
const REAL_E2E_DIR = join(PACKAGE_ROOT, "e2e", "real");
const REAL_E2E_RULE: ImportRule = {...BUN_RULE, packages: [...BUN_RULE.packages, /^@notnotype\/nb-site-contract-tests\/testing$/u]};

const RUNTIME_WORKSPACE = ["@notnotype/nb-ui", "@notnotype/nb-site-shell", "@notnotype/nb-site-identity-contract", "@notnotype/nb-site-telemetry-contract", "@notnotype/nb-site-feedback-contract"];
const DEV_WORKSPACE = ["@notnotype/neuro-book-test-support", "@notnotype/nb-site-contract-tests"];

interface Manifest {
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly peerDependencies?: Readonly<Record<string, string>>;
    readonly optionalDependencies?: Readonly<Record<string, string>>;
    readonly devDependencies?: Readonly<Record<string, string>>;
}

function filesUnder(directory: string, pattern: RegExp): string[] {
    return readdirSync(join(PACKAGE_ROOT, directory), {withFileTypes: true, recursive: true})
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name));
}

/**
 * 要扫的文件与各自的规则：`src/` 下的照浏览器的规则（`echarts.ts` 另许 ECharts），`tests/`、`e2e/`、`build/` 与两个构建配置照 Bun 的
 * （`e2e/real/` 另许合同测试包的 `./testing`）。
 */
function scannedFiles(): {readonly file: string; readonly rule: ImportRule}[] {
    return [
        ...filesUnder("src", /\.(?:ts|vue|css)$/u).map((file) => ({file, rule: file === ECHARTS_FILE ? ECHARTS_RULE : BROWSER_RULE})),
        ...filesUnder("tests", /\.ts$/u).map((file) => ({file, rule: BUN_RULE})),
        ...filesUnder("e2e", /\.ts$/u).map((file) => ({file, rule: file.startsWith(`${REAL_E2E_DIR}/`) ? REAL_E2E_RULE : BUN_RULE})),
        ...filesUnder("build", /\.ts$/u).map((file) => ({file, rule: BUN_RULE})),
        {file: join(PACKAGE_ROOT, "vite.config.ts"), rule: BUN_RULE},
        {file: join(PACKAGE_ROOT, "vitest.config.ts"), rule: BUN_RULE},
    ];
}

/** 反例的源码文字由这里拼出：直接写成字面量，本文件自己的扫描会把它们当成真的导入。 */
function importStatement(specifier: string): string {
    return `import ${JSON.stringify(specifier)};`;
}

/** 样式里的一条 `@import`、`@source`；同上，拼出来，免得本文件的扫描把它当成导入。 */
function cssRule(at: "import" | "source", specifier: string): string {
    return `@${at} ${JSON.stringify(specifier)};`;
}

/**
 * 一份源码里越界的说明符。样式文件里的 `@import`、`@source`（含 `@source not`）先改写成导入语句，再与脚本同样判断：
 * 包名照规则查，相对路径（`@source` 的通配写法也是）解析后不能出本包。
 */
function offending(file: string, text: string, rule: ImportRule): string[] {
    if (!file.endsWith(".css")) return offendingSpecifiers(file, text, rule);
    const specifiers = [...text.matchAll(/@(?:import|source)\s+(?:not\s+)?["']([^"']+)["']/gu)].map((match) => match[1]!);
    return offendingSpecifiers(file, specifiers.map(importStatement).join("\n"), rule);
}

function findings(): string[] {
    return scannedFiles().flatMap(({file, rule}) => offending(file, readFileSync(file, "utf8"), rule).map((specifier) => `${relative(PACKAGE_ROOT, file)}: ${specifier}`));
}

/** 清单里不在名单上的工作区包，写成 `字段 -> 包名`。`workspace:` 版本与 `@notnotype/` 名字都算工作区包。 */
function manifestViolations(manifest: Manifest): string[] {
    const workspace = (field: keyof Manifest, allowed: readonly string[]): string[] =>
        Object.entries(manifest[field] ?? {})
            .filter(([name, version]) => (version.startsWith("workspace:") || name.startsWith("@notnotype/")) && !allowed.includes(name))
            .map(([name]) => `${field} -> ${name}`);
    return [
        ...workspace("dependencies", RUNTIME_WORKSPACE),
        ...workspace("peerDependencies", RUNTIME_WORKSPACE),
        ...workspace("optionalDependencies", RUNTIME_WORKSPACE),
        ...workspace("devDependencies", DEV_WORKSPACE),
    ];
}

describe("前端的依赖边界", () => {
    it("清单里的工作区包只有 nb-ui、外壳包、三个合同包，开发依赖另有测试支持包与合同测试包", () => {
        expect(manifestViolations(JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as Manifest)).toEqual([]);
    });

    it("源码、样式、测试与构建配置只导入名单上的工作区包与第三方包；浏览器代码不导入平台内置模块", () => {
        expect(scannedFiles().filter(({file}) => file.endsWith(".css")).length).toBeGreaterThan(0);
        expect(findings()).toEqual([]);
    });

    it("反例：别的工作区包、浏览器代码里的平台内置模块与三个合同包的整包入口、图表模块以外导入 ECharts、浏览器代码导入 Markdown 库、样式里导入别的包都被拦下；nb-ui、外壳包、合同包允许的入口与第三方包不算", () => {
        const main = join(PACKAGE_ROOT, "src", "main.ts");
        const blocked = [
            "@notnotype/nb-site-identity",
            "@notnotype/nb-site-server/package.json",
            "@notnotype/nb-site-billing",
            "@notnotype/neuro-book",
            "@notnotype/nb-runtime",
            "@notnotype/nb-site-contract-tests",
            "bun:sqlite",
            "node:fs",
            "@notnotype/nb-site-identity-contract",
            "@notnotype/nb-site-identity-contract/src/fields",
            "@notnotype/nb-site-telemetry-contract",
            "@notnotype/nb-site-telemetry-contract/src/ingest",
            "@notnotype/nb-site-feedback",
            "@notnotype/nb-site-feedback-contract",
            "@notnotype/nb-site-feedback-contract/src/rules",
        ];
        for (const specifier of blocked) expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: [specifier]});
        for (const specifier of ["@notnotype/nb-ui/theme", "@notnotype/nb-site-shell/shell", "@notnotype/nb-site-shell/tailwind.css", "@notnotype/nb-site-identity-contract/constants", "@notnotype/nb-site-telemetry-contract/constants", "@notnotype/nb-site-feedback-contract/constants", "vue"]) {
            expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: []});
        }

        // ECharts：别处只许 `import type`，运行时导入（整包、子路径、ZRender、动态导入）都被拦下；`echarts.ts` 自己可以。
        const page = join(PACKAGE_ROOT, "src", "pages", "admin", "DashboardPage.vue");
        for (const specifier of ["echarts", "echarts/core", "zrender/lib/zrender"]) {
            expect({specifier, offending: offendingSpecifiers(page, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: [specifier]});
            expect({specifier, offending: offendingSpecifiers(ECHARTS_FILE, importStatement(specifier), ECHARTS_RULE)}).toEqual({specifier, offending: []});
        }
        expect(offendingSpecifiers(page, `const lazy = () => import(${JSON.stringify("echarts")});`, BROWSER_RULE)).toEqual(["echarts"]);
        expect(offendingSpecifiers(page, `import type {ComposeOption} from ${JSON.stringify("echarts/core")};`, BROWSER_RULE)).toEqual([]);
        expect(offendingSpecifiers(page, importStatement("echarts-for-vue"), BROWSER_RULE)).toEqual([]);

        // Markdown 库：浏览器代码不许导入（含子路径与动态导入），构建插件可以。
        const legalPage = join(PACKAGE_ROOT, "src", "pages", "legal", "LegalPage.vue");
        for (const specifier of ["marked", "marked/lib/marked.esm.js"]) {
            expect({specifier, offending: offendingSpecifiers(legalPage, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: [specifier]});
        }
        expect(offendingSpecifiers(legalPage, `const lazy = () => import(${JSON.stringify("marked")});`, BROWSER_RULE)).toEqual(["marked"]);
        expect(offendingSpecifiers(legalPage, importStatement("marked-highlight-like"), BROWSER_RULE)).toEqual([]);
        expect(offendingSpecifiers(join(PACKAGE_ROOT, "build", "legal-docs.ts"), importStatement("marked"), BUN_RULE)).toEqual([]);

        const test = join(PACKAGE_ROOT, "tests", "build.test.ts");
        expect(offendingSpecifiers(test, importStatement("node:fs/promises"), BUN_RULE)).toEqual([]);
        expect(offendingSpecifiers(test, importStatement("@notnotype/nb-site-identity-contract"), BUN_RULE)).toEqual([]);
        expect(offendingSpecifiers(test, importStatement("@notnotype/neuro-book"), BUN_RULE)).toEqual(["@notnotype/neuro-book"]);

        // 合同测试包：只有 `e2e/real/` 能导入它的 `./testing`；整包入口、别的子路径、别处的测试都被拦下，浏览器代码更不行（上面的名单）。
        const real = join(REAL_E2E_DIR, "site.ts");
        expect(scannedFiles().find(({file}) => file === real)?.rule).toBe(REAL_E2E_RULE);
        expect(offendingSpecifiers(real, importStatement("@notnotype/nb-site-contract-tests/testing"), REAL_E2E_RULE)).toEqual([]);
        for (const specifier of ["@notnotype/nb-site-contract-tests", "@notnotype/nb-site-contract-tests/src/testing/site", "@notnotype/nb-site-server"]) {
            expect({specifier, offending: offendingSpecifiers(real, importStatement(specifier), REAL_E2E_RULE)}).toEqual({specifier, offending: [specifier]});
        }
        const fakeE2e = join(PACKAGE_ROOT, "e2e", "login.e2e.ts");
        expect(scannedFiles().find(({file}) => file === fakeE2e)?.rule).toBe(BUN_RULE);
        for (const file of [test, fakeE2e]) expect(offendingSpecifiers(file, importStatement("@notnotype/nb-site-contract-tests/testing"), BUN_RULE)).toEqual(["@notnotype/nb-site-contract-tests/testing"]);
        expect(offendingSpecifiers(main, importStatement("@notnotype/nb-site-contract-tests/testing"), BROWSER_RULE)).toEqual(["@notnotype/nb-site-contract-tests/testing"]);

        const css = join(PACKAGE_ROOT, "src", "app.css");
        const cssText = [cssRule("import", "@notnotype/neuro-book/web/tailwind.css"), cssRule("source", "../../neuro-book/src"), cssRule("import", "tailwindcss")].join("\n");
        expect(offending(css, cssText, BROWSER_RULE)).toEqual([
            "@notnotype/neuro-book/web/tailwind.css",
            "../../neuro-book/src",
        ]);

        expect(manifestViolations({dependencies: {"@notnotype/nb-site-telemetry": "workspace:*", "@notnotype/nb-site-telemetry-contract": "workspace:*", vue: "^3"}})).toEqual([
            "dependencies -> @notnotype/nb-site-telemetry",
        ]);
        expect(manifestViolations({dependencies: {"@notnotype/nb-site-contract-tests": "workspace:*"}})).toEqual(["dependencies -> @notnotype/nb-site-contract-tests"]);
        expect(manifestViolations({devDependencies: {"@notnotype/nb-runtime": "workspace:*"}, peerDependencies: {"@notnotype/neuro-book": "workspace:*"}})).toEqual([
            "peerDependencies -> @notnotype/neuro-book",
            "devDependencies -> @notnotype/nb-runtime",
        ]);
    });
});
