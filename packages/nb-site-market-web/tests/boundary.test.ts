/**
 * 市场网页能导入什么（规则与理由在本包的 `AGENTS.md`），写法与小说站前端的 `nb-site-novels-web/tests/boundary.test.ts` 相同。
 *
 * - `src/` 的源码与样式：`@notnotype/*` 只许 nb-ui、共用外壳包、`nb-layout` 的 `./vue`、`./style.css` 与 `./text`（精选板的可排序列表）
 *   和合同包的 `./constants`；合同包的入口 `.` 带着全部 schema 与 TypeBox 的运行时。第三方包不限；不许 `bun:`、`node:`。样式里 `@source` 的相对路径不出本包。
 * - `tests/`、`e2e/`、`build/` 与两个构建配置跑在 Bun 或 Node 里：另许 `bun:`、`node:`、测试支持包与合同包的整个入口（假接口按 schema 核对回应）。
 * - 相对导入不出本包。
 * - 清单：运行时依赖里的工作区包只许上面几个，开发依赖里只许测试支持包。
 *
 * 扫描的写法与它的取舍见 `@notnotype/neuro-book-test-support/import-boundary`。
 */

import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {offendingSpecifiers, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const PACKAGE_ROOT = join(import.meta.dir, "..");

const BROWSER_WORKSPACE = /^@notnotype\/(?:nb-ui(?:\/|$)|nb-site-shell\/|nb-layout\/(?:vue|style\.css|text)$|nb-site-market-contract\/constants$)/u;
const BUN_WORKSPACE = /^@notnotype\/(?:nb-ui|nb-layout|nb-site-shell|nb-site-market-contract|neuro-book-test-support)(?:\/|$)/u;
const BROWSER_RULE: ImportRule = {packages: [BROWSER_WORKSPACE, /^(?!@notnotype\/|bun:|node:)/u], within: PACKAGE_ROOT};
const BUN_RULE: ImportRule = {packages: [BUN_WORKSPACE, /^(?!@notnotype\/)/u], within: PACKAGE_ROOT};

const RUNTIME_WORKSPACE = ["@notnotype/nb-ui", "@notnotype/nb-layout", "@notnotype/nb-site-shell", "@notnotype/nb-site-market-contract"];
const DEV_WORKSPACE = ["@notnotype/neuro-book-test-support"];

type Manifest = Readonly<Partial<Record<"dependencies" | "peerDependencies" | "optionalDependencies" | "devDependencies", Readonly<Record<string, string>>>>>;

function filesUnder(directory: string, pattern: RegExp): string[] {
    const root = join(PACKAGE_ROOT, directory);
    if (!existsSync(root)) return [];
    return readdirSync(root, {withFileTypes: true, recursive: true})
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name));
}

function scannedFiles(): {readonly file: string; readonly rule: ImportRule}[] {
    return [
        ...filesUnder("src", /\.(?:ts|vue|css)$/u).map((file) => ({file, rule: BROWSER_RULE})),
        ...["tests", "e2e", "build"].flatMap((directory) => filesUnder(directory, /\.ts$/u)).map((file) => ({file, rule: BUN_RULE})),
        ...["vite.config.ts", "vitest.config.ts"].map((name) => ({file: join(PACKAGE_ROOT, name), rule: BUN_RULE})),
    ];
}

/** 反例的源码文字由这里拼出：直接写成字面量，本文件自己的扫描会把它们当成真的导入。 */
function importStatement(specifier: string): string {
    return `import ${JSON.stringify(specifier)};`;
}

/** 样式里的 `@import`、`@source`（含 `@source not`）先改写成导入语句，再与脚本同样判断。 */
function offending(file: string, text: string, rule: ImportRule): string[] {
    if (!file.endsWith(".css")) return offendingSpecifiers(file, text, rule);
    const specifiers = [...text.matchAll(/@(?:import|source)\s+(?:not\s+)?["']([^"']+)["']/gu)].map((match) => match[1]!);
    return offendingSpecifiers(file, specifiers.map(importStatement).join("\n"), rule);
}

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

describe("市场网页的依赖边界", () => {
    it("清单里的工作区包只有 nb-ui、nb-layout、共用外壳包与合同包，开发依赖另有测试支持包", () => {
        expect(manifestViolations(JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as Manifest)).toEqual([]);
    });

    it("源码、样式、测试与构建配置只导入名单上的工作区包与第三方包", () => {
        const files = scannedFiles();
        expect(files.some(({file}) => file.endsWith(".css"))).toBe(true);
        expect(files.flatMap(({file, rule}) => offending(file, readFileSync(file, "utf8"), rule).map((specifier) => `${relative(PACKAGE_ROOT, file)}: ${specifier}`))).toEqual([]);
    });

    it("反例：服务端与别的站点的包、合同包的整包入口、nb-layout 的整包入口、浏览器代码里的平台内置模块、样式里导入别的包都被拦下", () => {
        const main = join(PACKAGE_ROOT, "src", "main.ts");
        for (const specifier of ["@notnotype/nb-site-market", "@notnotype/nb-site-server", "@notnotype/nb-site-web", "@notnotype/nb-site-novels-contract/constants", "@notnotype/nb-site-market-contract", "@notnotype/nb-layout", "@notnotype/nb-layout/core", "@notnotype/neuro-book", "@notnotype/neuro-book-test-support/tmp", "node:fs", "bun:sqlite"]) {
            expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: [specifier]});
        }
        for (const specifier of ["@notnotype/nb-ui/theme", "@notnotype/nb-layout/vue", "@notnotype/nb-layout/style.css", "@notnotype/nb-layout/text", "@notnotype/nb-site-shell/transition", "@notnotype/nb-site-market-contract/constants", "vue"]) {
            expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: []});
        }
        const css = join(PACKAGE_ROOT, "src", "app.css");
        const outside = ["@notnotype/neuro-book/web/tailwind.css", "../../neuro-book/src"];
        expect(offending(css, `@import ${JSON.stringify(outside[0])};\n@source ${JSON.stringify(outside[1])};`, BROWSER_RULE)).toEqual(outside);
        expect(manifestViolations({dependencies: {"@notnotype/nb-site-market": "workspace:*"}, devDependencies: {"@notnotype/nb-runtime": "workspace:*"}})).toEqual([
            "dependencies -> @notnotype/nb-site-market",
            "devDependencies -> @notnotype/nb-runtime",
        ]);
    });
});
