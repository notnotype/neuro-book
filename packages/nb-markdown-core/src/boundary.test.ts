/**
 * 包的依赖边界（packages/nb-markdown-core/AGENTS.md，ADR 0066 决策 4）：
 * - 根入口 `.`（`src/*.ts`）运行时只引 `entities`，不引 `marked` 与 `src/marked/`；
 * - 全包（含 `./marked`）只引 `entities`、`marked`、`marked-cjk-friendly`，零 Vue / TipTap / TypeBox / DOM / `node:*` / `bun:*` / 宿主源码；
 * - 所有第三方导入都在 `package.json` 的 `dependencies` 中声明。
 */

import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync, statSync} from "node:fs";
import {dirname, join, resolve} from "node:path";

import {scanImports, sourceFiles, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const PACKAGE_JSON = JSON.parse(readFileSync(join(SOURCE_ROOT, "..", "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
};

const ALLOWED_PACKAGES = ["entities", "marked", "marked-cjk-friendly"] as const;
const exactly = (name: string): RegExp => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?:/.*)?$`, "u");

const rootFiles = readdirSync(SOURCE_ROOT, {withFileTypes: true})
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts"))
    .map((entry) => join(SOURCE_ROOT, entry.name));

const rootRule: ImportRule = {packages: [/^entities$/u], within: SOURCE_ROOT};
const allRule: ImportRule = {packages: ALLOWED_PACKAGES.map(exactly), within: SOURCE_ROOT};

describe("nb-markdown-core 导入边界", () => {
    it("package.json dependencies 仅包含 entities、marked、marked-cjk-friendly", () => {
        expect(Object.keys(PACKAGE_JSON.dependencies ?? {}).sort()).toEqual([...ALLOWED_PACKAGES].sort());
    });

    it("根入口 `.`（src/*.ts）运行时只引 entities，不引 marked 或 src/marked/", () => {
        expect(scanImports(rootFiles, rootRule)).toEqual([]);
        const intoSubdirectories = rootFiles.flatMap((file) =>
            [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*"(\.[^"]*)"/gu)]
                .map((match) => match[1]!)
                .filter((specifier) => {
                    const target = resolve(dirname(file), specifier);
                    return dirname(target) !== SOURCE_ROOT || (existsSync(target) && statSync(target).isDirectory());
                })
                .map((specifier) => `${file}: ${specifier}`),
        );
        expect(intoSubdirectories).toEqual([]);
    });

    it("全包仅导入白名单依赖与本包源码，不含 Vue/TipTap/TypeBox/node:/bun:", () => {
        expect(scanImports(sourceFiles(SOURCE_ROOT), allRule)).toEqual([]);
    });
});
