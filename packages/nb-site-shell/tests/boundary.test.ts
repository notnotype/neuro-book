/**
 * 本包的导入与清单边界，理由在本包的 `AGENTS.md`：
 *
 * - `src/` 的产品代码只导入 nb-ui、vue、vue-router，不用 `bun:`、`node:`。
 * - `src/` 下的几个子目录互不导入：站点按子路径分代码块，一条相对导入就把组件带进访客的入口块。
 * - `src/appearance/` 另外只许对 nb-ui 做 `import type`：它是纯 TS。
 * - 清单里的运行时依赖只有 nb-ui。
 */

import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {offendingSpecifiers, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const PACKAGE_ROOT = join(import.meta.dir, "..");
const SOURCE_ROOT = join(PACKAGE_ROOT, "src");
const SECTIONS = ["appearance", "brand", "discover", "shell", "transition"] as const;

const NB_UI = /^@notnotype\/nb-ui(?:\/|$)/u;
const BROWSER_PACKAGES = [NB_UI, /^vue$/u, /^vue-router$/u];
/** 组件测试与配置另可用测试工具、测试支持包与平台内置模块。 */
const TEST_PACKAGES = [...BROWSER_PACKAGES, /^bun:test$/u, /^node:[a-z_/]+$/u, /^vitest(?:\/|$)/u, /^@vue\/test-utils$/u, /^@vitejs\/plugin-vue$/u, /^@notnotype\/neuro-book-test-support\/[a-z-]+$/u];

function productRule(section: (typeof SECTIONS)[number]): ImportRule {
    const within = join(SOURCE_ROOT, section);
    return section === "appearance" ? {packages: [], typeOnly: [NB_UI], within} : {packages: BROWSER_PACKAGES, within};
}

function filesUnder(directory: string, pattern: RegExp): string[] {
    return readdirSync(directory, {withFileTypes: true, recursive: true})
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name));
}

/** 样式里的 `@import`、`@source` 先改写成导入语句，与脚本同样判断；注释里的用法示例不算。 */
function offending(file: string, text: string, rule: ImportRule): string[] {
    if (!file.endsWith(".css")) return offendingSpecifiers(file, text, rule);
    const specifiers = [...text.replace(/\/\*[\s\S]*?\*\//gu, " ").matchAll(/@(?:import|source)\s+(?:not\s+)?["']([^"']+)["']/gu)].map((match) => match[1]!);
    return offendingSpecifiers(file, specifiers.map(importStatement).join("\n"), rule);
}

/** 反例的源码文字由这里拼出：直接写成字面量，本文件自己的扫描会把它们当成真的导入。 */
function importStatement(specifier: string): string {
    return `import ${JSON.stringify(specifier)};`;
}

function ruleFor(file: string): ImportRule {
    if (file.endsWith(".test.ts") || !file.startsWith(`${SOURCE_ROOT}/`)) return {packages: TEST_PACKAGES, within: PACKAGE_ROOT};
    const section = SECTIONS.find((name) => file.startsWith(`${join(SOURCE_ROOT, name)}/`));
    // `src/` 根上只有样式入口，没有归属的文件不许导入任何包。
    return section === undefined ? {packages: [], within: SOURCE_ROOT} : productRule(section);
}

function scannedFiles(): string[] {
    return [...filesUnder(SOURCE_ROOT, /\.(?:ts|vue|css)$/u), ...filesUnder(join(PACKAGE_ROOT, "tests"), /\.ts$/u), join(PACKAGE_ROOT, "vitest.config.ts")];
}

interface Manifest {
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly peerDependencies?: Readonly<Record<string, string>>;
    readonly devDependencies?: Readonly<Record<string, string>>;
}

const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as Manifest;

describe("nb-site-shell 的边界", () => {
    it("运行时依赖只有 nb-ui，vue 与 vue-router 由宿主提供，开发依赖里的工作区包只有测试支持包", () => {
        expect(Object.keys(manifest.dependencies ?? {})).toEqual(["@notnotype/nb-ui"]);
        expect(Object.keys(manifest.peerDependencies ?? {})).toEqual(["vue", "vue-router"]);
        expect(Object.keys(manifest.devDependencies ?? {}).filter((name) => name.startsWith("@notnotype/"))).toEqual(["@notnotype/neuro-book-test-support"]);
    });

    it("子目录与上面的名单一一对应：新开的子目录要先写进规则", () => {
        const directories = readdirSync(SOURCE_ROOT, {withFileTypes: true}).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
        expect(directories.sort()).toEqual([...SECTIONS]);
    });

    it("源码、样式与测试没有越界的导入", () => {
        const findings = scannedFiles().flatMap((file) => offending(file, readFileSync(file, "utf8"), ruleFor(file)).map((specifier) => `${relative(PACKAGE_ROOT, file)}: ${specifier}`));
        expect(findings).toEqual([]);
    });

    it("反例：别的工作区包与第三方包、子目录之间的相对导入、外观项在运行时导入 nb-ui、样式里指到包外都被拦下", () => {
        const shell = join(SOURCE_ROOT, "shell", "SectionLayout.vue");
        for (const specifier of ["@notnotype/nb-site-web", "pinia", "node:fs", "../transition", "../brand/BrandMark.vue", "../../../nb-site-web/src/main"]) {
            expect({specifier, offending: offendingSpecifiers(shell, importStatement(specifier), ruleFor(shell))}).toEqual({specifier, offending: [specifier]});
        }
        for (const specifier of ["@notnotype/nb-ui/components", "vue-router", "./SiteAvatar.vue"]) {
            expect({specifier, offending: offendingSpecifiers(shell, importStatement(specifier), ruleFor(shell))}).toEqual({specifier, offending: []});
        }

        const appearance = join(SOURCE_ROOT, "appearance", "index.ts");
        expect(offendingSpecifiers(appearance, importStatement("@notnotype/nb-ui/components"), ruleFor(appearance))).toEqual(["@notnotype/nb-ui/components"]);
        expect(offendingSpecifiers(appearance, `import type {DropdownMenuItemData} from ${JSON.stringify("@notnotype/nb-ui/components")};`, ruleFor(appearance))).toEqual([]);

        const css = join(SOURCE_ROOT, "tailwind.css");
        expect(offending(css, `@source ${JSON.stringify("../../nb-site-web/src")};`, ruleFor(css))).toEqual(["../../nb-site-web/src"]);
    });
});
