/**
 * 生成旧格式世界的转换样本（docs/specs/canon/conversion.md 验收 1 到 4）：从版本标签取出旧代码，在临时目录里真的跑旧的世界宿主
 * 写出日志，连同旧引擎读出的各章末尾的值，放进 `src/cli/convert-world/testing/fixtures/<名字>/`。日志不手写：手写的只会是
 * 我们以为旧版会写的样子。
 *
 *   bun scripts/world-fixtures/make.ts                      # 全部样本
 *   bun scripts/world-fixtures/make.ts --only rework        # 只生成一部，别的样本不动
 *   bun scripts/world-fixtures/make.ts --scale <输出目录>    # 另外生成规模样本（200 章、约 4000 拍），不进仓库
 *
 * 旧代码用当前检出的外部依赖，只有当时的工作区包换成取出来的那一份。每次生成的时间戳与随机 id 不同，重新生成后样本整份替换。
 */

import {cp, mkdir, readdir, rename, rm, symlink, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {parseArgs} from "node:util";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

const REF = "v0.20.1";
const PACKAGES = ["nb-canon", "nb-time", "nb-markdown-core", "nb-file-lock", "nb-flock", "nb-runtime", "neuro-book-test-support"];
const packageRoot = resolve(import.meta.dir, "..", "..");
const repository = resolve(packageRoot, "..", "..");
const fixtures = join(packageRoot, "src", "cli", "convert-world", "testing", "fixtures");

async function run(command: readonly string[], cwd: string): Promise<void> {
    const child = Bun.spawn([...command], {cwd, stdout: "inherit", stderr: "inherit"});
    const code = await child.exited;
    if (code !== 0) throw new Error(`${command.join(" ")} 以 ${String(code)} 退出`);
}

/** 取出旧代码并配好 `node_modules`：外部依赖指向当前检出，工作区包指向取出来的旧包。 */
async function checkout(target: string): Promise<string> {
    const archive = join(target, "old.tar");
    await run(["/usr/bin/git", "archive", "--output", archive, REF, "packages/neuro-book/src", "packages/neuro-book/package.json", "packages/neuro-book/tsconfig.json", ...PACKAGES.map((name) => `packages/${name}`)], repository);
    await run(["tar", "-xf", archive, "-C", target], target);
    const modules = join(target, "node_modules");
    await mkdir(join(modules, "@notnotype"), {recursive: true});
    for (const name of await readdir(join(repository, "node_modules"))) if (name !== "@notnotype") await symlink(join(repository, "node_modules", name), join(modules, name));
    for (const name of await readdir(join(repository, "packages"))) {
        const old = PACKAGES.includes(name) || name === "neuro-book";
        await symlink(join(old ? target : repository, "packages", name), join(modules, "@notnotype", name));
    }
    return join(target, "packages", "neuro-book");
}

const {values} = parseArgs({options: {scale: {type: "string"}, only: {type: "string"}}});
const temporary = await createTestTmpRoot("world-fixtures");
try {
    const app = await checkout(temporary);
    await cp(join(import.meta.dir, `driver.${REF}.txt`), join(app, "driver.ts"));
    if (values.scale !== undefined) {
        await run(["bun", "run", "driver.ts", resolve(values.scale), "scale"], app);
    } else {
        const out = join(temporary, "out");
        await mkdir(out);
        await run(["bun", "run", "driver.ts", out, ...(values.only === undefined ? [] : [values.only])], app);
        for (const name of await readdir(out)) {
            const target = join(fixtures, name);
            await rm(target, {recursive: true, force: true});
            await mkdir(target, {recursive: true});
            // 目录名不用 `.nbook`：它在仓库里是被忽略的运行时目录。
            await cp(join(out, name, "project", "manuscripts.binder"), join(target, "manuscripts.binder"), {recursive: true});
            await cp(join(out, name, "project", ".nbook", "world", "log"), join(target, "log"), {recursive: true});
            await cp(join(out, name, "project", ".nbook", "project.json"), join(target, "project.json"));
            await rename(join(out, name, "readings.json"), join(target, "readings.json"));
        }
        await writeFile(join(fixtures, "README.md"), `# 旧格式世界的样本\n\n由 \`scripts/world-fixtures/make.ts\` 用 ${REF} 的代码真实生成，不要手改；怎么生成、各部作品写了什么见那个目录里的 \`driver.${REF}.txt\`。\`readings.json\` 是旧引擎读出的各章末尾的值。\n`);
    }
} finally {
    await rm(temporary, {recursive: true, force: true});
}
