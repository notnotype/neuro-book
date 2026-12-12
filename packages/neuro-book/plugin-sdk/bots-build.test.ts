/**
 * bot 预设构建步骤的依赖闭包（docs/specs/runtime/plugin-api.md 的“作者工具”）：它随 SDK 包发给作者，不能把 bot 的
 * 远程合同（`botsContract`、`@notnotype/nb-runtime/remote`）带进去，否则作者工具要多装这些，构建也慢。
 * 靠 `bots/shared/preset` 与 `bots/backend/preset-files` 两个叶子做到；这里按真实的导入语句走一遍闭包，有人把叶子改回
 * 引用 `contracts` 时失败。
 */

import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {dirname, join, relative, resolve} from "node:path";

import {describe, expect, it} from "bun:test";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const ENTRY = join(PACKAGE_ROOT, "plugin-sdk/bots-build.ts");

/** 解析相对导入到真实文件（`.ts`，或目录下的 `index.ts`）；找不到返回 null（例如只有类型的导入）。 */
function resolveRelative(from: string, specifier: string): string | null {
    const base = resolve(dirname(from), specifier);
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
            if (path.startsWith(".")) {
                const next = resolveRelative(file, path);
                if (next !== null) queue.push(next);
            } else if (!path.startsWith("node:") && !path.startsWith("bun:")) packages.add(path);
        }
    }
    return {files, packages};
}

describe("bot 预设构建的依赖闭包", () => {
    it("不经过 bots 的远程合同，也不依赖 nb-runtime 的远程层", async () => {
        const {files, packages} = await closureOf(ENTRY);
        const names = [...files].map((file) => relative(PACKAGE_ROOT, file));
        // 叶子在闭包里，说明遍历确实走到了（否则下面的否定断言会空过）。
        expect(names).toEqual(expect.arrayContaining(["src/plugins/bots/shared/preset.ts", "src/plugins/bots/backend/preset-files.ts"]));
        expect(names.filter((name) => /bots\/shared\/contracts\.ts$|bots\/backend\/(presets|service|remote)\.ts$/.test(name))).toEqual([]);
        expect([...packages].filter((name) => name.startsWith("@notnotype/nb-runtime/remote"))).toEqual([]);
    });
});
