/**
 * “在终端里使用 nbook”的 Windows 端口（docs/specs/runtime/desktop-shell.md 输出 41）：判定、`Path` 的编辑规则与串行在核心
 * `src/desktop/terminal-command.ts`，启动脚本的文件在 `terminal-command-files.ts`，这里只做两件要碰系统的事——读与写当前用户的
 * `Path`。各是一条固定的 PowerShell 命令（同桌面快捷方式端口：参数经环境变量传，`-EncodedCommand`），异步起子进程，壳主线程不阻塞。
 *
 * 为什么广播 `WM_SETTINGCHANGE` 放在 PowerShell 子进程里写完之后的同一个进程：`desktop/src/bun/win32.ts` 开头写明窗口归 Electrobun 的
 * 原生 UI 线程，跨线程同步发消息会等那个线程，而它可能在等 Bun 主线程，所以那个文件一律用 `PostMessageW`；`HWND_BROADCAST` 会向壳自己
 * 的窗口同步发，正是这条死锁路径，且 5000 毫秒是每个窗口的上限、不是总时限。子进程里发，壳只等一个子进程。
 *
 * 不用 `setx`（会把 `Path` 展开成字面值、截到 1024 字符）、不用 .NET 的 `SetEnvironmentVariable`（写出来的一律是 `REG_SZ`，原有的
 * `%变量%` 引用就此失效）。单次至多 20 秒，超时杀掉：可能落在“已写、未广播”之间，记成失败，下次启动读到已有这一段后纠正。
 */

import {execFile} from "node:child_process";
import {join} from "node:path";

import {parsePathRead} from "../../../src/desktop/terminal-command";
import type {LauncherScripts, PathKind, PathRead, PathWrite, ScriptsResult, TerminalCommandPort} from "../../../src/desktop/terminal-command";
import {launcherFiles} from "../../../src/desktop/terminal-command-files";

/** 读：`{raw, kind}` 的 JSON。没有 `Path` 这个值时原文是空串、类型按可展开字符串（写进去就是新建）。 */
const READ_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')
if ($null -eq $key) { throw 'HKCU\Environment cannot be opened' }
try {
    $raw = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -eq $raw) { $raw = ''; $kind = 'ExpandString' } else { $kind = $key.GetValueKind('Path').ToString() }
} finally { $key.Dispose() }
ConvertTo-Json -Compress -InputObject ([ordered]@{raw = [string]$raw; kind = $kind})
`;

/**
 * 写：参数是读到的原文、新值与原类型（`NBOOK_PATH_EXPECTED`、`NBOOK_PATH_VALUE`、`NBOOK_PATH_KIND`）。先重读比较，不同就不写、交回
 * `changed`；相同就按原类型写，随后在同一个进程里广播 `WM_SETTINGCHANGE`（`SMTO_ABORTIFHUNG`，每个窗口至多 5 秒）。
 * 这里没有拼接规则：新值是 TS 算好的。
 */
const WRITE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$expected = [string]$env:NBOOK_PATH_EXPECTED
$value = [string]$env:NBOOK_PATH_VALUE
$kind = [string]$env:NBOOK_PATH_KIND
if ($kind -ne 'String' -and $kind -ne 'ExpandString') { throw "unexpected value type $kind" }
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
if ($null -eq $key) { throw 'HKCU\Environment cannot be opened' }
try {
    $current = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -eq $current) { $current = '' }
    if (-not [string]::Equals([string]$current, $expected, [StringComparison]::Ordinal)) { 'changed'; exit 0 }
    $key.SetValue('Path', $value, [Microsoft.Win32.RegistryValueKind]$kind)
} finally { $key.Dispose() }
Add-Type -Namespace NBook -Name Broadcast -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result);
'@
$result = [UIntPtr]::Zero
$sent = [NBook.Broadcast]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)
if ($sent -eq [IntPtr]::Zero) { 'written-broadcast-timeout' } else { 'written' }
`;

const READ_ENCODED = Buffer.from(READ_SCRIPT, "utf16le").toString("base64");
const WRITE_ENCODED = Buffer.from(WRITE_SCRIPT, "utf16le").toString("base64");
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
            const killed = (error as {killed?: boolean}).killed === true ? ` (killed after ${String(POWERSHELL_TIMEOUT_MS / 1000)} seconds)` : "";
            resolve({ok: false, reason: `${error.message}${killed}${stderr.trim() === "" ? "" : ` stderr=${stderr.trim().slice(0, 500)}`}`});
        });
    });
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
    };
}
