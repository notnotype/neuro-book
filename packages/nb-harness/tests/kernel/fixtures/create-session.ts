/**
 * 测试用的子进程：用 JSONL 存储新建一个会话（会话头与一条 `sessionCreated` 一起写下，session.md 输出 29）后关闭，
 * 在标准输出打一行结果：`created <进程号>`，或失败的码。`sessionCreated` 的初始参数里记着进程号，父进程据此认出日志是谁写的。
 * 带 `replace` 时先只读已有的会话头，拿它作为 `replaces` 补写只有会话头的日志（输出 30）。
 * 用法：bun create-session.ts <根目录> <会话 id> [replace]
 */

import {createJsonlStore, type SessionHeader} from "@notnotype/nb-harness/kernel";

const [root, id, mode] = process.argv.slice(2) as [string, string, "replace" | undefined];
const store = createJsonlStore({root});
const header: SessionHeader = {format: 1, id, createdAt: Date.now(), profile: "builtin.test", questions: "user"};
const first = [{id: "e1", seq: 1, at: 1, parent: null, scope: "path" as const, kind: "ctrl" as const, type: "sessionCreated", version: 1, source: "kernel", data: {initial: {by: process.pid}}}];
let replaces: SessionHeader | undefined;
if (mode === "replace") {
    const read = await store.header(id);
    if (!read.ok) {
        console.log(read.code);
        process.exit(2);
    }
    replaces = read.value;
}
const created = await store.create(header, first, replaces === undefined ? undefined : {replaces});
if (!created.ok) {
    console.log(created.code);
    process.exit(2);
}
await store.close(created.value);
console.log(`created ${process.pid}`);
