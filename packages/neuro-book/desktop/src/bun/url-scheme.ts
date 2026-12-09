/**
 * `nbook:` 协议在 Windows 上的登记（docs/specs/runtime/desktop-shell.md，t06）：命令列表与该不该登记由核心的 `url-scheme.ts` 定，
 * 这里只异步执行 `reg`（不阻塞主进程的事件循环，窗口显示之后才调）。不是 Windows 时什么都不做。
 */

import {spawn} from "node:child_process";

import {urlSchemeCommands} from "../../../src/desktop/url-scheme";

/** 一条 `reg` 命令：成功交回 null，失败交回原因（stderr 的文字只进日志）。 */
function runReg(args: string[]): Promise<string | null> {
    return new Promise((resolve) => {
        const child = spawn("reg", args, {windowsHide: true, stdio: ["ignore", "ignore", "pipe"]});
        let stderr = "";
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk: string) => {
            stderr += chunk;
        });
        child.on("error", (error) => resolve(`reg ${args[0]!} failed to start: ${error.message}`));
        child.on("close", (code) => resolve(code === 0 ? null : `reg ${args[0]!} ${args[1]!} exited ${String(code)}: ${stderr.trim()}`));
    });
}

/** 按顺序写完四个值；第一个失败就停，交回原因，调用方只记日志。 */
export async function registerUrlScheme(launcher: string): Promise<string | null> {
    if (process.platform !== "win32") return null;
    for (const args of urlSchemeCommands(launcher)) {
        const problem = await runReg(args);
        if (problem !== null) return problem;
    }
    return null;
}
