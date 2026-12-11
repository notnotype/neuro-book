/**
 * NeuroBook 的分发字面量只写在 `./neurobook.ts`（签名文件的两个标记在 `./format.ts`）：扫仓库里各包的产品源码，别处出现整个
 * 等于这些值的字符串就失败，免得两边各写一份、改了一处另一处还在用旧值。
 *
 * 不查的：测试与测试支持代码、e2e 与 Lab（照着真实的值造样本）、只在较长文字里提到它们的界面文案与说明、旧应用。
 */

import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {MARKETPLACE_SIGNATURE, NEUROBOOK_DISTRIBUTION} from "./neurobook";

const PACKAGES = join(import.meta.dir, "../..");
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "testing", "lab", "e2e", "fixtures"]);
const {packageSchema, packageInfoFile, packageExtension, marketSchema, marketFile} = NEUROBOOK_DISTRIBUTION;
const LITERALS = [packageSchema, packageInfoFile, packageExtension, marketSchema, marketFile, MARKETPLACE_SIGNATURE.schema, MARKETPLACE_SIGNATURE.context];
const OWNERS = new Set(["nb-plugin-format/src/neurobook.ts", "nb-plugin-format/src/format.ts"]);

function sourceFiles(directory: string): string[] {
    return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(path);
        return /\.(?:ts|tsx|vue)$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
    });
}

/** 整个字符串字面量等于某个值的行。 */
function offending(text: string): string[] {
    return text.split("\n").filter((line) => LITERALS.some((value) => [`"${value}"`, `'${value}'`].some((quoted) => line.includes(quoted))));
}

describe("NeuroBook 的分发字面量", () => {
    it("只写在 neurobook.ts 与 format.ts", () => {
        const roots = readdirSync(PACKAGES)
            .filter((name) => name !== "neuro-book-legacy")
            .flatMap((name) => ["src", "plugin-sdk"].map((part) => join(PACKAGES, name, part)))
            .filter((root) => existsSync(root));
        const files = roots.flatMap(sourceFiles);
        expect(files.map((file) => relative(PACKAGES, file))).toContain("neuro-book/src/plugin-platform-profile.ts");
        const found = files
            .filter((file) => !OWNERS.has(relative(PACKAGES, file)))
            .flatMap((file) => offending(readFileSync(file, "utf8")).map((line) => `${relative(PACKAGES, file)}：${line.trim()}`));
        expect(found).toEqual([]);
    });

    it("检查拦得住两种引号的写法，不拦较长文字里的提及", () => {
        expect(offending(`const a = "${packageInfoFile}";\nconst b = '${marketSchema}';`)).toHaveLength(2);
        expect(offending(`const hint = "支持 ${packageExtension} 插件包";`)).toEqual([]);
    });
});
