#!/usr/bin/env bun
/**
 * 让 Git 用仓库里的钩子（`scripts/git/hooks/`）。worktree 共用 `.git/config`，设一次对所有检出生效；
 * 相对路径按各自检出的根解析，没有这个目录的旧分支上 Git 找不到钩子，直接跳过。
 * 不在 Git 检出里（例如解压的源码包）时什么也不做，不让安装失败。
 */
import {spawnSync} from "node:child_process";

const inside = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {encoding: "utf8"});
if (inside.status === 0 && inside.stdout.trim() === "true") {
    const current = spawnSync("git", ["config", "--get", "core.hooksPath"], {encoding: "utf8"}).stdout.trim();
    if (current !== "" && current !== "scripts/git/hooks") {
        console.error(`core.hooksPath 已设为 ${current}，没有改它；要用仓库的钩子请改成 scripts/git/hooks`);
    } else if (current === "") {
        const set = spawnSync("git", ["config", "core.hooksPath", "scripts/git/hooks"], {encoding: "utf8"});
        if (set.status !== 0) console.error(`没能设置 core.hooksPath：${set.stderr}`);
    }
}
