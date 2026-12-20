/**
 * 从版本标签取出旧代码，在临时目录里配好依赖，真的跑旧的世界宿主。
 *
 * 旧代码用当前检出的外部依赖，只有当时的工作区包换成取出来的那一份。驱动存成 `.txt`：它导入的是旧版的模块，当前版本的类型检查
 * 读不了它。
 */

import {cp, mkdir, readdir, rm, symlink} from "node:fs/promises";
import {join, resolve} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

export const REF = "v0.20.1";
const PACKAGES = ["nb-canon", "nb-time", "nb-markdown-core", "nb-file-lock", "nb-flock", "nb-runtime", "neuro-book-test-support"];
export const packageRoot = resolve(import.meta.dir, "..", "..");
const repository = resolve(packageRoot, "..", "..");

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

export interface OldCode {
    /** 这次运行的临时目录，`use` 结束后整个删掉。 */
    readonly temporary: string;
    /** 在旧代码里跑这个目录下的一个驱动。 */
    drive(driver: string, args: readonly string[]): Promise<void>;
}

export async function withOldCode(name: string, use: (old: OldCode) => Promise<void>): Promise<void> {
    const temporary = await createTestTmpRoot(name);
    try {
        const app = await checkout(temporary);
        await use({
            temporary,
            async drive(driver, args) {
                await cp(join(import.meta.dir, driver), join(app, "driver.ts"));
                await run(["bun", "run", "driver.ts", ...args], app);
            },
        });
    } finally {
        await rm(temporary, {recursive: true, force: true});
    }
}
