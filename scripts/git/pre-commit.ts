#!/usr/bin/env bun
/**
 * 提交前修掉 `git diff --cached --check` 会报的空白问题（行尾空白、文件末尾多余的空行），再重新暂存。
 *
 * 以前靠规则要求“提交前单独跑一次 diff --check”，实际常被 `&&` 串在后面、报错时提交静默没发生。
 * 只修 Git 自己判为有问题的文件，所以 `.gitattributes` 豁免了空白检查的文件不会被动到。
 * 同一个文件还有没暂存的改动时跳过：重新暂存会把那部分一起带进提交（主工作区的暂存区几个会话共用）。
 * 任何意外都只警告、不拦提交：钩子出错不该让提交做不成。
 *
 * `git commit -- <路径>` 时 Git 在临时暂存区上提交、钩子改的也是它，真实暂存区里还留着修之前的版本；
 * 之后别人一次不带路径的提交会把它提交回去。所以这里把修过的路径记进 `FIXED_PATHS_FILE`，
 * 由提交后钩子（`post-commit.ts`，那时真实暂存区的锁已经放开）把它们的暂存项对齐到新提交。
 */
import {spawnSync} from "node:child_process";
import {appendFileSync, readFileSync, writeFileSync} from "node:fs";

/** 本次提交修过的路径，`.git` 目录下的相对名；提交后钩子读完即删。 */
export const FIXED_PATHS_FILE = "nb-pre-commit-fixed";

function git(args: readonly string[]): {status: number; stdout: string} {
    const result = spawnSync("git", args, {encoding: "utf8"});
    return {status: result.status ?? 1, stdout: result.stdout ?? ""};
}

/** `git diff --check` 每个问题一行“路径:行号: 说明”，后面跟着出问题的那一行；只取第一种行里的路径。 */
export function pathsWithWhitespaceErrors(checkOutput: string): string[] {
    const paths = new Set<string>();
    for (const line of checkOutput.split(/\r?\n/u)) {
        const match = /^(.+?):\d+: /u.exec(line);
        if (match && !line.startsWith("+") && !line.startsWith("-")) paths.add(match[1] as string);
    }
    return [...paths];
}

/** 去掉每行行尾的空格与制表符（保留原来的换行符），文件末尾只留一个换行。 */
export function stripWhitespaceErrors(text: string): string {
    const stripped = text.replace(/[ \t]+(?=\r?\n|$)/gu, "");
    return stripped.replace(/(?:\r?\n)+$/u, (ending) => (ending.startsWith("\r\n") ? "\r\n" : "\n"));
}

function main(): void {
    const check = git(["diff", "--cached", "--check"]);
    if (check.status === 0) return;
    const unstaged = new Set(git(["diff", "--name-only"]).stdout.split(/\r?\n/u).filter(Boolean));
    for (const path of pathsWithWhitespaceErrors(check.stdout)) {
        if (unstaged.has(path)) {
            console.error(`pre-commit：${path} 还有没暂存的改动，没有自动修空白，请自己处理`);
            continue;
        }
        writeFileSync(path, stripWhitespaceErrors(readFileSync(path, "utf8")));
        if (git(["add", "--", path]).status !== 0) console.error(`pre-commit：重新暂存 ${path} 失败`);
        else {
            console.error(`pre-commit：已去掉 ${path} 的行尾空白与末尾空行`);
            appendFileSync(git(["rev-parse", "--git-path", FIXED_PATHS_FILE]).stdout.trim(), `${path}\n`);
        }
    }
    if (git(["diff", "--cached", "--check"]).status !== 0) console.error("pre-commit：暂存区仍有空白问题，见 git diff --cached --check；提交照常进行");
}

if (import.meta.main) {
    try {
        main();
    } catch (error) {
        console.error(`pre-commit：自动修空白出错，提交照常进行：${error instanceof Error ? error.message : String(error)}`);
    }
}
