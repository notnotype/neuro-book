/**
 * 小说站前端能导入什么（规则与理由在本包的 `AGENTS.md`），写法与账号站的 `nb-site-web/tests/boundary.test.ts` 相同。
 *
 * - `src/` 的源码与样式：`@notnotype/*` 只许 nb-ui、阅读器包、Markdown 的两个包（写作台的富文本编辑器用：语言与编解码器在 `nb-markdown`，
 *   写作字数口径在 `nb-markdown-core`；`nb-markdown` 只开 `./editor`、`./language`、`./chip`、`./locales` 与两个样式入口）、共用外壳包与小说站合同包的 `./constants`；合同包的入口 `.` 带着全部 schema 与 TypeBox 的运行时。
 *   第三方包不限；不许 `bun:`、`node:`。样式里 `@source` 的相对路径不出本包。
 * - `tests/`、`e2e/`、`build/` 与两个构建配置跑在 Bun 或 Node 里：另许 `bun:`、`node:`、测试支持包与合同包的整个入口（假接口按 schema
 *   核对回应）。
 * - 相对导入不出本包。
 * - 清单：运行时依赖里的工作区包只许 nb-ui、阅读器包、Markdown 的两个包、共用外壳包与合同包，开发依赖里只许测试支持包。
 *
 * 扫描的写法与它的取舍见 `@notnotype/neuro-book-test-support/import-boundary`。
 */

import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {offendingSpecifiers, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const PACKAGE_ROOT = join(import.meta.dir, "..");

// nb-markdown 只开写作台编辑器用到的子路径：`.`、`./prompt`、`./display`、`./lab-sources` 等会把展示器与提示词编辑器整包拉进访客入口。
// nb-markdown-core 只开 `.`（写作字数与方言表）。要用别的子路径时，先看它对入口体积的影响再加进来。
const BROWSER_WORKSPACE = /^@notnotype\/(?:nb-ui(?:\/|$)|nb-reader(?:\/|$)|nb-markdown-core$|nb-markdown\/(?:editor|language|chip|locales|markdown\.css|tailwind\.css)$|nb-site-shell\/|nb-site-novels-contract\/constants$)/u;
const BUN_WORKSPACE = /^@notnotype\/(?:nb-ui|nb-reader|nb-markdown(?:-core)?|nb-site-shell|nb-site-novels-contract|neuro-book-test-support)(?:\/|$)/u;
const BROWSER_RULE: ImportRule = {packages: [BROWSER_WORKSPACE, /^(?!@notnotype\/|bun:|node:)/u], within: PACKAGE_ROOT};
const BUN_RULE: ImportRule = {packages: [BUN_WORKSPACE, /^(?!@notnotype\/)/u], within: PACKAGE_ROOT};

const RUNTIME_WORKSPACE = [
    "@notnotype/nb-ui",
    "@notnotype/nb-reader",
    "@notnotype/nb-markdown",
    "@notnotype/nb-markdown-core",
    "@notnotype/nb-site-shell",
    "@notnotype/nb-site-novels-contract",
];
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

describe("小说站前端的依赖边界", () => {
    it("清单里的工作区包只有 nb-ui、阅读器包、Markdown 的两个包、共用外壳包与合同包，开发依赖另有测试支持包", () => {
        expect(manifestViolations(JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as Manifest)).toEqual([]);
    });

    it("源码、样式、测试与构建配置只导入名单上的工作区包与第三方包", () => {
        const files = scannedFiles();
        expect(files.some(({file}) => file.endsWith(".css"))).toBe(true);
        expect(files.flatMap(({file, rule}) => offending(file, readFileSync(file, "utf8"), rule).map((specifier) => `${relative(PACKAGE_ROOT, file)}: ${specifier}`))).toEqual([]);
    });

    it("反例：服务端与别的站点的包、合同包的整包入口、浏览器代码里的平台内置模块、样式里导入别的包都被拦下", () => {
        const main = join(PACKAGE_ROOT, "src", "main.ts");
        for (const specifier of ["@notnotype/nb-site-novels", "@notnotype/nb-site-server", "@notnotype/nb-site-web", "@notnotype/nb-site-identity-contract/constants", "@notnotype/nb-site-novels-contract", "@notnotype/nb-markdown-extra", "@notnotype/nb-markdown", "@notnotype/nb-markdown/prompt", "@notnotype/nb-markdown/display", "@notnotype/nb-markdown/lab-sources", "@notnotype/nb-markdown/editor/extra", "@notnotype/nb-markdown-core/marked", "@notnotype/neuro-book", "@notnotype/neuro-book-test-support/tmp", "node:fs", "bun:sqlite"]) {
            expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: [specifier]});
        }
        for (const specifier of ["@notnotype/nb-ui/theme", "@notnotype/nb-markdown/editor", "@notnotype/nb-markdown/language", "@notnotype/nb-markdown/chip", "@notnotype/nb-markdown/locales", "@notnotype/nb-markdown/markdown.css", "@notnotype/nb-markdown/tailwind.css", "@notnotype/nb-markdown-core", "@tiptap/core", "@notnotype/nb-site-shell/transition", "@notnotype/nb-site-novels-contract/constants", "vue"]) {
            expect({specifier, offending: offendingSpecifiers(main, importStatement(specifier), BROWSER_RULE)}).toEqual({specifier, offending: []});
        }
        const css = join(PACKAGE_ROOT, "src", "app.css");
        const outside = ["@notnotype/neuro-book/web/tailwind.css", "../../neuro-book/src"];
        expect(offending(css, `@import ${JSON.stringify(outside[0])};\n@source ${JSON.stringify(outside[1])};`, BROWSER_RULE)).toEqual(outside);
        expect(manifestViolations({dependencies: {"@notnotype/nb-site-novels": "workspace:*"}, devDependencies: {"@notnotype/nb-runtime": "workspace:*"}})).toEqual([
            "dependencies -> @notnotype/nb-site-novels",
            "devDependencies -> @notnotype/nb-runtime",
        ]);
    });
});
