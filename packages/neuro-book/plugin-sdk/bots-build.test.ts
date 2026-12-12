/**
 * bot 预设构建步骤的依赖闭包（docs/specs/runtime/plugin-api.md 的“作者工具”）：它随 SDK 包发给作者，不能把 bot 的
 * 远程合同（`botsContract`、`@notnotype/nb-runtime/remote`）带进去，否则作者工具要多装这些，构建也慢。
 * 靠 `bots/shared/preset` 与 `bots/backend/preset-files` 两个叶子做到；这里按真实的导入语句走一遍闭包（相对导入与仓库常用的
 * `nbook/` 别名都跟随），闭包里的文件与包只能是下面列出的：有人把叶子改回引用 `contracts`，或在叶子里新加了别的依赖时失败，
 * 要加依赖就在名单里显式写上，并想一想它会不会让 SDK 的 `build.js` 变重或带进远程合同。
 */

import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {dirname, join, relative, resolve} from "node:path";

import {describe, expect, it} from "bun:test";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const ENTRY = join(PACKAGE_ROOT, "plugin-sdk/bots-build.ts");

/** 闭包里允许出现的仓库内文件：两个叶子，加上构建核对复用的平台叶子（找文件、数打包范围、来源与路径规则）。 */
const ALLOWED_FILES = [
    "plugin-sdk/bots-build.ts",
    "src/plugin-platform/backend/copy.ts",
    "src/plugin-platform/backend/installed.ts",
    "src/plugin-platform/backend/plugin-files.ts",
    "src/plugin-platform/backend/record.ts",
    "src/plugin-platform/shared/origin.ts",
    "src/plugin-platform/shared/plugin-files.ts",
    "src/plugins/bots/backend/preset-files.ts",
    "src/plugins/bots/shared/preset.ts",
];

/** 闭包里允许出现的包（不含 `node:`、`bun:`）。 */
const ALLOWED_PACKAGES = ["@notnotype/nb-file-lock", "@notnotype/nb-plugin-format/package", "@notnotype/nb-runtime/plugin-manifest", "typebox", "typebox/value"];

/** 解析导入到真实文件：相对导入，或 `nbook/` 别名（tsconfig 里指向 `src/`）；`.ts`，或目录下的 `index.ts`。找不到返回 null（例如只有类型的导入）。 */
function resolveImport(from: string, specifier: string): string | null {
    const base = specifier.startsWith("nbook/") ? resolve(PACKAGE_ROOT, "src", specifier.slice("nbook/".length)) : resolve(dirname(from), specifier);
    for (const candidate of [base, `${base}.ts`, join(base, "index.ts")]) if (candidate.endsWith(".ts") && existsSync(candidate)) return candidate;
    return null;
}

/** 从入口出发走所有运行时导入（`scanImports` 不含只有类型的导入），返回仓库内文件与裸包名两个集合。 */
async function closureOf(entry: string): Promise<{files: Set<string>; packages: Set<string>}> {
    const transpiler = new Bun.Transpiler({loader: "ts"});
    const files = new Set<string>();
    const packages = new Set<string>();
    const queue = [entry];
    while (queue.length > 0) {
        const file = queue.pop() as string;
        if (files.has(file)) continue;
        files.add(file);
        for (const {path} of transpiler.scanImports(await readFile(file, "utf8"))) {
            if (path.startsWith(".") || path.startsWith("nbook/")) {
                const next = resolveImport(file, path);
                if (next !== null) queue.push(next);
            } else if (!path.startsWith("node:") && !path.startsWith("bun:")) packages.add(path);
        }
    }
    return {files, packages};
}

describe("bot 预设构建的依赖闭包", () => {
    it("不经过 bots 的远程合同，也不依赖 nb-runtime 的远程层：闭包里只有名单上的文件与包", async () => {
        const {files, packages} = await closureOf(ENTRY);
        const names = [...files].map((file) => relative(PACKAGE_ROOT, file)).sort();
        // 叶子在闭包里，说明遍历确实走到了（否则下面的否定断言会空过）；`nbook/` 别名写的导入也被跟随（平台叶子在闭包里就靠它）。
        expect(names).toEqual(expect.arrayContaining(["src/plugins/bots/shared/preset.ts", "src/plugins/bots/backend/preset-files.ts", "src/plugin-platform/shared/origin.ts"]));
        expect(names.filter((name) => !ALLOWED_FILES.includes(name))).toEqual([]);
        expect([...packages].filter((name) => !ALLOWED_PACKAGES.includes(name)).sort()).toEqual([]);
    });
});
