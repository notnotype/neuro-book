/**
 * “在终端里使用 nbook”（docs/specs/runtime/desktop-shell.md 输出 41）里 Windows 端口起的三条固定 PowerShell 命令的脚本：读 `Path`、
 * 写 `Path`、只广播。放在核心而不是端口文件里，是为了在别的平台上也能测它们的结构（真机上才能跑，见 plan 的 Windows 真机清单）。
 *
 * 三条脚本共同的约束：
 * - 出错不靠终止性错误冒出去：`-EncodedCommand` 起的 powershell.exe 在 stderr 被重定向时，终止性错误与进度流会序列化成
 *   `#< CLIXML <Objs …>` 的 XML，用户看到的“原因”就是一段 XML。所以整段包在 `try … catch`，catch 里用 `[Console]::Error.WriteLine`
 *   直接写一行纯文本再 `exit 1`；`$ProgressPreference` 关掉进度流。端口只读 stderr 的第一行当原因（`powershellFailureReason`）。
 * - 参数一律走环境变量，脚本里没有拼接用户数据。
 */

/** 编译 P/Invoke 的 `SendMessageTimeout`：现场用 csc 编译，冷启动加杀毒软件扫描时要数秒，所以总在任何写入之前做（失败时什么也没写）。 */
const ADD_BROADCAST_TYPE = String.raw`Add-Type -Namespace NBook -Name Broadcast -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result);
'@`;

/** 向所有顶层窗口广播 `WM_SETTINGCHANGE`（`SMTO_ABORTIFHUNG`，每个窗口至多 5 秒），输出 `written` 或 `written-broadcast-timeout`。 */
const BROADCAST = String.raw`$result = [UIntPtr]::Zero
$sent = [NBook.Broadcast]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)
if ($sent -eq [IntPtr]::Zero) { 'written-broadcast-timeout' } else { 'written' }`;

const PREAMBLE = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)`;

const CATCH = String.raw`catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}`;

/** 读：`{raw, kind}` 的 JSON。没有 `Path` 这个值时原文是空串、类型按可展开字符串（写进去就是新建）。 */
export const READ_SCRIPT = String.raw`${PREAMBLE}
try {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')
    if ($null -eq $key) { throw 'HKCU\Environment cannot be opened' }
    try {
        $raw = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if ($null -eq $raw) { $raw = ''; $kind = 'ExpandString' } else { $kind = $key.GetValueKind('Path').ToString() }
    } finally { $key.Dispose() }
    ConvertTo-Json -Compress -InputObject ([ordered]@{raw = [string]$raw; kind = $kind})
} ${CATCH}
`;

/**
 * 写：参数是读到的原文、新值与原类型（`NBOOK_PATH_EXPECTED`、`NBOOK_PATH_VALUE`、`NBOOK_PATH_KIND`）。先编译广播用的类型（失败时还没写），
 * 再重读比较，不同就不写、交回 `changed`；相同就按原类型写，随后在同一个进程里广播。这里没有拼接规则：新值是 TS 算好的。
 * 编译放在写之前：写完被杀（20 秒超时、关壳的截止）会留下“已写、未广播”，新开的终端要等注销才看得到。
 */
export const WRITE_SCRIPT = String.raw`${PREAMBLE}
try {
    $expected = [string]$env:NBOOK_PATH_EXPECTED
    $value = [string]$env:NBOOK_PATH_VALUE
    $kind = [string]$env:NBOOK_PATH_KIND
    if ($kind -ne 'String' -and $kind -ne 'ExpandString') { throw "unexpected value type $kind" }
    ${ADD_BROADCAST_TYPE}
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    if ($null -eq $key) { throw 'HKCU\Environment cannot be opened' }
    try {
        $current = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if ($null -eq $current) { $current = '' }
        if (-not [string]::Equals([string]$current, $expected, [StringComparison]::Ordinal)) { 'changed'; exit 0 }
        $key.SetValue('Path', $value, [Microsoft.Win32.RegistryValueKind]$kind)
    } finally { $key.Dispose() }
    ${BROADCAST}
} ${CATCH}
`;

/** 只广播：`Path` 里已经有这一段时补一次，让上次“已写、未广播”就被杀的结果在这次启动纠正过来；幂等。 */
export const BROADCAST_SCRIPT = String.raw`${PREAMBLE}
try {
    ${ADD_BROADCAST_TYPE}
    ${BROADCAST}
} ${CATCH}
`;

/**
 * 起 PowerShell 失败时给用户看的原因：只取 stderr 的第一行，不带命令行（`execFile` 的 `error.message` 含整段 base64 的 `-EncodedCommand`，
 * 真正的原因会被后面的截断截掉）。脚本的 catch 写的是纯文本；脚本没来得及捕获的失败（语法错、受限语言模式）仍可能是 CLIXML，
 * 取其中 `<S S="Error">` 的文字。
 */
export function powershellFailureReason(failure: {readonly aborted: boolean; readonly killed: boolean; readonly timeoutSeconds: number; readonly code: unknown; readonly stderr: string}): string {
    if (failure.aborted) return "aborted";
    if (failure.killed) return `killed after ${String(failure.timeoutSeconds)} seconds`;
    const line = firstErrorLine(failure.stderr);
    const code = typeof failure.code === "number" || typeof failure.code === "string" ? String(failure.code) : "unknown";
    return `${typeof failure.code === "number" ? `exit code ${code}` : code}${line === "" ? "" : `: ${line}`}`;
}

function firstErrorLine(stderr: string): string {
    const text = stderr.trim().startsWith("#< CLIXML") ? clixmlErrorText(stderr) : stderr;
    const line = text.split(/\r?\n/u).map((part) => part.trim()).find((part) => part !== "");
    return line === undefined ? "" : line.slice(0, 500);
}

/** CLIXML 里 `<S S="Error">…</S>` 的文字，`_x000D_` 一类转义与 XML 实体还原。 */
function clixmlErrorText(clixml: string): string {
    const parts = [...clixml.matchAll(/<S S="Error">([\s\S]*?)<\/S>/gu)].map((match) => match[1] ?? "");
    return parts.join("")
        .replace(/_x([0-9A-Fa-f]{4})_/gu, (_whole, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
        .replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&quot;/gu, '"').replace(/&apos;/gu, "'").replace(/&amp;/gu, "&");
}
