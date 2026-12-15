/**
 * 把 `nbook` 命令行与项目宿主构建到临时目录（与 `build:server` 同样的布局），给真实进程的测试用：`src/cli/cli.test.ts` 与
 * `plugin-sdk/dev.test.ts`（`nbooke dev` 经 PATH 上的 `nbook` 工作）共用这一步。只由测试使用。
 */

import {cp, mkdir, symlink, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";

import {SERVER_EXTERNALS} from "../../../scripts/pack-app";
import {AGENT_SKILL_DIRECTORY} from "../integrate";

const PACKAGE_ROOT = resolve(import.meta.dir, "..", "..", "..");

export interface BuiltCli {
    /** 构建出的入口 `nbook.js`；用 `bun <nbook>` 运行。 */
    readonly nbook: string;
    /** 只有 `index.html` 的页面根：服务端要一个页面目录，测试不看页面。放在应用旁的 `web/`，缺省的页面根查找也找得到。 */
    readonly web: string;
}

/** 在 `root` 下建 `app/`（`server/` 里是构建产物，`web/` 是页面根，`node_modules` 链到仓库的）。 */
export async function buildCli(root: string): Promise<BuiltCli> {
    const server = join(root, "app", "server");
    const externals = SERVER_EXTERNALS.flatMap((pattern) => ["--external", pattern]);
    // 命令行开代码分割（入口 cli/main.ts 的说明）：入口是 nbook.js，本体在旁边的 chunk 里。
    for (const [entry, output] of [["src/cli/main.ts", ["--splitting", "--outdir", server, "--entry-naming", "nbook.js", "--chunk-naming", "nbook-[hash].[ext]"]], ["src/project/main.ts", ["--outfile", join(server, "project.js")]], ["src/plugins/agent/backend/eval/kernel-entry.ts", ["--outfile", join(server, "eval-kernel.js")]]] as const) {
        const built = Bun.spawnSync(["bun", "build", entry, "--target", "bun", ...externals, ...output], {cwd: PACKAGE_ROOT, stderr: "pipe"});
        if (built.exitCode !== 0) throw new Error(`构建 ${entry} 失败：${built.stderr.toString()}`);
    }
    // OMP 不打进 bundle，装包时由 npm 装（scripts/pack-app.ts 的 SERVER_EXTERNALS）：把本仓库的 node_modules 链到应用旁边，相当于装过。
    await symlink(resolve(PACKAGE_ROOT, "../../node_modules"), join(root, "app", "node_modules"), "dir");
    // 随包的资源按“往上第一个有 package.json 的目录”找（backend/package-root.ts）：给 app/ 一个，再放上 `nbook integrate` 要装的 Skill。
    await writeFile(join(root, "app", "package.json"), JSON.stringify({name: "nbook-test-app", type: "module"}));
    await cp(join(PACKAGE_ROOT, ...AGENT_SKILL_DIRECTORY), join(root, "app", ...AGENT_SKILL_DIRECTORY), {recursive: true});
    const web = join(root, "app", "web");
    await mkdir(web, {recursive: true});
    await writeFile(join(web, "index.html"), "<!doctype html><title>nbook test</title>");
    return {nbook: join(server, "nbook.js"), web};
}
