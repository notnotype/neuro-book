#!/usr/bin/env bun
/**
 * 把提交前钩子修过空白的路径在真实暂存区里对齐到新提交（原因见 `pre-commit.ts` 的文件头）。
 * 只处理工作区内容与新提交完全相同的路径：那时暂存区里修之前的版本已经没有用处；
 * 工作区还有别的改动时不动它，只提示。出错只警告。
 */
import {spawnSync} from "node:child_process";
import {existsSync, readFileSync, rmSync} from "node:fs";
import {FIXED_PATHS_FILE} from "./pre-commit";

function git(args: readonly string[]): {status: number; stdout: string} {
    const result = spawnSync("git", args, {encoding: "utf8"});
    return {status: result.status ?? 1, stdout: result.stdout ?? ""};
}

function main(): void {
    const record = git(["rev-parse", "--git-path", FIXED_PATHS_FILE]).stdout.trim();
    if (record === "" || !existsSync(record)) return;
    const paths = [...new Set(readFileSync(record, "utf8").split("\n").filter(Boolean))];
    rmSync(record, {force: true});
    for (const path of paths) {
        const committed = git(["rev-parse", `HEAD:${path}`]).stdout.trim();
        const working = git(["hash-object", "--", path]).stdout.trim();
        const staged = git(["rev-parse", `:${path}`]).stdout.trim();
        if (committed === "" || staged === committed) continue;
        if (working !== committed) {
            console.error(`post-commit：${path} 的暂存项还是修空白之前的版本，工作区另有改动，没有自动对齐`);
            continue;
        }
        if (git(["reset", "-q", "--", path]).status !== 0) console.error(`post-commit：没能把 ${path} 的暂存项对齐到新提交`);
    }
}

if (import.meta.main) {
    try {
        main();
    } catch (error) {
        console.error(`post-commit：对齐暂存项出错：${error instanceof Error ? error.message : String(error)}`);
    }
}
