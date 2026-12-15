/**
 * “在终端里使用 nbook”的 Windows 端口（docs/specs/runtime/desktop-shell.md 输出 41）：判定、`Path` 的编辑规则与串行在核心
 * `src/desktop/terminal-command.ts`，启动脚本的文件在 `terminal-command-files.ts`，这里只做要碰系统的事——读、写当前用户的
 * `Path`，与只广播。各是一条固定的 PowerShell 命令（同桌面快捷方式端口：参数经环境变量传，`-EncodedCommand`），异步起子进程，壳主线程不阻塞。
 *
 * 为什么广播 `WM_SETTINGCHANGE` 放在 PowerShell 子进程里写完之后的同一个进程：`desktop/src/bun/win32.ts` 开头写明窗口归 Electrobun 的
 * 原生 UI 线程，跨线程同步发消息会等那个线程，而它可能在等 Bun 主线程，所以那个文件一律用 `PostMessageW`；`HWND_BROADCAST` 会向壳自己
 * 的窗口同步发，正是这条死锁路径，且 5000 毫秒是每个窗口的上限、不是总时限。子进程里发，壳只等一个子进程。三条脚本的内容在
 * `src/desktop/terminal-command-scripts.ts`。
 *
 * 不用 `setx`（会把 `Path` 展开成字面值、截到 1024 字符）、不用 .NET 的 `SetEnvironmentVariable`（写出来的一律是 `REG_SZ`，原有的
 * `%变量%` 引用就此失效）。单次至多 20 秒，超时杀掉：写脚本先编译广播用的类型再写，所以被杀不会落在“已写、未广播”之间；万一落在那里，下次启动读到已有这一段时再广播一次
 * （`broadcast`）。
 */

import {execFile} from "node:child_process";
import {realpathSync} from "node:fs";
import {join} from "node:path";

import {parsePathRead} from "../../../src/desktop/terminal-command";
import type {LauncherScripts, PathBroadcast, PathKind, PathRead, PathWrite, ScriptsResult, TerminalCommandPort} from "../../../src/desktop/terminal-command";
import {launcherFiles} from "../../../src/desktop/terminal-command-files";
import {BROADCAST_SCRIPT, powershellFailureReason, READ_SCRIPT, WRITE_SCRIPT} from "../../../src/desktop/terminal-command-scripts";

const READ_ENCODED = Buffer.from(READ_SCRIPT, "utf16le").toString("base64");
const WRITE_ENCODED = Buffer.from(WRITE_SCRIPT, "utf16le").toString("base64");
const BROADCAST_ENCODED = Buffer.from(BROADCAST_SCRIPT, "utf16le").toString("base64");
const WRITE_OUTCOMES = new Set(["changed", "written", "written-broadcast-timeout"]);
const POWERSHELL_TIMEOUT_MS = 20_000;

function runPowerShell(encoded: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<{readonly ok: true; readonly stdout: string} | {readonly ok: false; readonly reason: string}> {
    const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    return new Promise((resolve) => {
        execFile(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {env, signal, windowsHide: true, encoding: "utf8", timeout: POWERSHELL_TIMEOUT_MS, maxBuffer: 1024 * 1024}, (error, stdout, stderr) => {
            if (error === null) {
                resolve({ok: true, stdout});
                return;
            }
            // 不用 `error.message`：它含整条命令行（带几 KB 的 base64），真正的原因在后面。
            const failure = error as {name?: string; killed?: boolean; code?: unknown};
            resolve({ok: false, reason: powershellFailureReason({aborted: failure.name === "AbortError", killed: failure.killed === true, timeoutSeconds: POWERSHELL_TIMEOUT_MS / 1000, code: failure.code, stderr})});
        });
    });
}

/** 取目录的真实路径（长名、符号链接与重定向都解开）；取不到（目录还不存在、没有权限）时原样返回。 */
export function realPathOr(path: string): string {
    try {
        return realpathSync.native(path);
    } catch {
        return path;
    }
}

export interface WindowsTerminalCommandOptions {
    /** `<状态根>\bin`：两个脚本放在这里。 */
    readonly directory: string;
    /** 脚本内容；通道根不在 `%LOCALAPPDATA%` 下时 null（不写脚本，记诊断）。 */
    readonly scripts: LauncherScripts | null;
}

export function createWindowsTerminalCommandPort(options: WindowsTerminalCommandOptions): TerminalCommandPort & {launcherPresent(): boolean} {
    const files = launcherFiles(options.directory, options.scripts);
    return {
        launcherPresent: () => files.present(),
        writeScripts: (): Promise<ScriptsResult> => files.write(),
        removeScripts: () => files.remove(),
        async readPath(signal): Promise<PathRead> {
            const run = await runPowerShell(READ_ENCODED, {...process.env}, signal);
            if (!run.ok) return run;
            return parsePathRead(run.stdout);
        },
        async writePath(change, signal): Promise<PathWrite> {
            const env = {...process.env, NBOOK_PATH_EXPECTED: change.expected, NBOOK_PATH_VALUE: change.value, NBOOK_PATH_KIND: change.kind satisfies PathKind};
            const run = await runPowerShell(WRITE_ENCODED, env, signal);
            if (!run.ok) return run;
            const outcome = run.stdout.replace(/^\uFEFF/u, "").trim().split(/\r?\n/u).at(-1) ?? "";
            if (!WRITE_OUTCOMES.has(outcome)) return {ok: false, reason: `unexpected output ${JSON.stringify(outcome)}`};
            return {ok: true, outcome: outcome as "changed" | "written" | "written-broadcast-timeout"};
        },
        async broadcast(signal): Promise<PathBroadcast> {
            const run = await runPowerShell(BROADCAST_ENCODED, {...process.env}, signal);
            if (!run.ok) return run;
            const outcome = run.stdout.replace(/^\uFEFF/u, "").trim().split(/\r?\n/u).at(-1) ?? "";
            if (outcome !== "written" && outcome !== "written-broadcast-timeout") return {ok: false, reason: `unexpected output ${JSON.stringify(outcome)}`};
            return {ok: true, outcome};
        },
    };
}
