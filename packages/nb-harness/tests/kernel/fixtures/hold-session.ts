/**
 * 测试用的子进程：打开一个会话并一直持有，打开成功后在标准输出打一行 `held`，失败时打出码并退出。
 * 带 `lock` 时不打开，只拿会话锁并一直持有：等于别的进程正在新建或补写这个会话（session.md 输出 30、31），
 * 只有会话头的日志打不开，要这样占住它的锁。
 * 用法：bun hold-session.ts <根目录> <会话 id> [lock]
 */

import {join} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import {createJsonlStore} from "@notnotype/nb-harness/kernel";

const [root, id, mode] = process.argv.slice(2) as [string, string, "lock" | undefined];
// 一直持有，直到被父进程结束。锁与句柄挂在全局上留住引用：没关的文件句柄被垃圾回收时 Bun 报错退出；
// 只靠闭包里的 `void handle` 留不住，转译时会被当成无用代码删掉。
const held = globalThis as {heldSession?: unknown};
if (mode === "lock") {
    held.heldSession = tryLock(join(root, id, "session.lock"));
} else {
    const opened = await createJsonlStore({root}).open(id);
    held.heldSession = opened.ok ? opened.value : opened.code;
}
if (typeof held.heldSession === "string" || held.heldSession === null) {
    console.log(held.heldSession ?? "session-busy");
    process.exit(2);
}
console.log("held");
setInterval(() => undefined, 1 << 30);
