/**
 * 桌面版把 `nbook` 放上 PATH（docs/specs/runtime/desktop-shell.md 输出 41，只在 Windows）：判定、启动脚本的内容、当前用户 `Path`
 * 的编辑规则、串行同步。真正读写注册表与广播的是 Windows 端口（`desktop/src/bun/terminal-command.ts`，一条固定的 PowerShell 命令），
 * 写脚本文件的是 `terminal-command-files.ts`。
 *
 * 拼新 `Path` 的规则只在这里有一份（`editUserPath`）：PowerShell 只读原文、比较后写、广播，不含拼接规则，所以规则都能在别的平台上
 * 测。读与写之间别的程序（安装器、nvm）可能改过 `Path`，端口在写之前重读比较，不同就交回 `changed`，这里按新读到的重算，至多 3 次。
 *
 * 动作串行，同一时刻只做一件，排队的只留最新的一个（同 `desktop-shortcut.ts`）：两次相反的改动若并行，先发的“加”可能落在后发的
 * “去”之后。进入停止中后不再做新的，在做的那一次至多等 `close` 给的时限，到时结束它起的 PowerShell。
 */

import {win32} from "node:path";

export type TerminalAction = "ensure-present" | "ensure-absent";

export interface TerminalCommandFacts {
    readonly platform: string;
    /** 这次运行是安装版（`isInstalledRun`）。 */
    readonly installed: boolean;
    /** 状态根来自缺省位置（没设 `NBOOK_STATE_ROOT`、不是便携）。 */
    readonly defaultStateRoot: boolean;
    /** 应用标识是正式标识（`OFFICIAL_DESKTOP_IDENTIFIER`）：测试包与正式包共用缺省状态根，各写各的会轮流把脚本改指自己。 */
    readonly official: boolean;
}

export interface TerminalCommandDecision {
    /** 页面交来的值。 */
    readonly value: boolean;
    /** 本进程里上一次收到的值；这次运行第一次收到为 null。 */
    readonly previous: boolean | null;
    readonly facts: TerminalCommandFacts;
    /** `<状态根>\bin` 下现在有没有这两个脚本之一：启动时就是关的，只有有残留才去清。 */
    readonly launcherPresent: boolean;
}

export interface TerminalCommandPlan {
    readonly action: TerminalAction | null;
    /** 值是开的、但这次运行不处理时的原因（壳的日志里说明，输出 41 的生效条件）；其余为 null。 */
    readonly skipped: string | null;
}

/** 生效条件（输出 41）：Windows、安装版、缺省状态根、正式标识。不成立时返回第一个不满足的原因。 */
export function terminalCommandUnsupported(facts: TerminalCommandFacts): string | null {
    if (facts.platform !== "win32") return "only Windows is supported";
    if (!facts.installed) return "not an installed run";
    if (!facts.defaultStateRoot) return "the state root is not the default one";
    if (!facts.official) return "the application identifier is not the official one";
    return null;
}

/**
 * 做不做、做哪一个。开着时：这次运行第一次收到的值与从关改成开都确保有（更新换上后核对脚本内容，输出 41“每次启动第一次收到‘开’时核对”）。
 * 关着时：从开改成关确保没有；启动时就是关的只在还有残留的脚本时才去清（不为每个没开过它的用户每次启动都起一次 PowerShell）。
 */
export function terminalCommandPlan(decision: TerminalCommandDecision): TerminalCommandPlan {
    const unsupported = terminalCommandUnsupported(decision.facts);
    if (unsupported !== null) return {action: null, skipped: decision.value && decision.previous !== true ? unsupported : null};
    if (decision.value) return {action: decision.previous === true ? null : "ensure-present", skipped: null};
    if (decision.previous === true) return {action: "ensure-absent", skipped: null};
    return {action: decision.previous === null && decision.launcherPresent ? "ensure-absent" : null, skipped: null};
}

export interface LauncherScripts {
    /** `nbook.cmd`：CRLF 行尾，只含 ASCII，给 cmd 与 PowerShell（经 `PATHEXT` 找到）。 */
    readonly cmd: string;
    /** 不带扩展名的 sh 脚本：LF 行尾，给 Git Bash。 */
    readonly sh: string;
}

/** 通道根下的相对目录只允许这些字符：进了批处理与 sh 脚本的引号里，不让它带出 `%`、`"`、`&` 之类的东西，也保持纯 ASCII。 */
const CHANNEL_SEGMENT = /^[A-Za-z0-9._-]+$/u;

/**
 * 两个启动脚本的内容。路径都写成 `%LOCALAPPDATA%` 之下的相对写法：`nbook.cmd` 由 cmd 按控制台代码页读，中文用户名的字面路径会读坏
 * （推断，Windows 真机验）。频道目录只从这次运行的通道根算，不写固定串。通道根不在 `localAppData` 下、或相对部分不是 ASCII 的
 * 简单名字时交回 null（调用方不写，记诊断）。`resolve` 在比较前把两个路径各取一次真实路径：`LOCALAPPDATA` 可能是 8.3 短名或经过重定向，
 * 通道根是长名，不取的话相对部分以 `..` 起头，永远写不出。
 *
 * `nbook.cmd` 的退出照 npm cmd-shim：`endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & ...` 这一行让 Ctrl-C 时 cmd 不问
 * “终止批处理操作吗”，`nbook start` 的“按 Ctrl-C 停止”照常；`endLocal` 之后 `%_prog%` 仍能展开，是因为整行在执行前已经展开。
 */
export function launcherScripts(options: {readonly channelRoot: string; readonly localAppData: string; readonly resolve?: (path: string) => string}): LauncherScripts | null {
    const resolve = options.resolve ?? ((path: string) => path);
    const relative = win32.relative(resolve(options.localAppData), resolve(options.channelRoot));
    if (relative === "" || win32.isAbsolute(relative)) return null;
    const segments = relative.split("\\");
    if (segments.some((segment) => segment === ".." || !CHANNEL_SEGMENT.test(segment))) return null;
    const windowsRoot = `%LOCALAPPDATA%\\${segments.join("\\")}\\app`;
    const shellRoot = `$LOCALAPPDATA/${segments.join("/")}/app`;
    const prog = `${windowsRoot}\\bin\\bun.exe`;
    const entry = `${windowsRoot}\\Resources\\app\\neurobook\\server\\nbook.js`;
    const cmd = ["@ECHO off", "SETLOCAL", `SET "_prog=${prog}"`, `SET "_entry=${entry}"`, 'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%_entry%" %*', ""].join("\r\n");
    const sh = ["#!/bin/sh", `exec "${shellRoot}/bin/bun.exe" "${shellRoot}/Resources/app/neurobook/server/nbook.js" "$@"`, ""].join("\n");
    return {cmd, sh};
}

/** Windows 的 `Path` 值最长 32,767 个字符（系统对环境变量值的上限）。 */
export const PATH_LIMIT = 32_767;

/** 展开 `%变量%`（不分大小写，没有定义的原样保留，同 `ExpandEnvironmentVariables`）。 */
export function expandEnvironment(text: string, env: Readonly<Record<string, string | undefined>>): string {
    const lowered = new Map(Object.entries(env).map(([name, value]) => [name.toLowerCase(), value] as const));
    return text.replace(/%([^%;]+)%/gu, (whole, name: string) => lowered.get(name.toLowerCase()) ?? whole);
}

/** 比较两段是否同一目录：展开变量、去首尾引号与末尾 `\`、不分大小写。只处理这几样，`/` 与 `\`、`..`、8.3 短名不同的写法算不同。 */
function samePathSegment(segment: string, wanted: string, expand: (text: string) => string): boolean {
    const normal = (text: string): string => expand(text).trim().replace(/^"+|"+$/gu, "").replace(/\\+$/u, "").toLowerCase();
    return normal(segment) === normal(wanted);
}

export type PathEdit =
    /** 要加的已经在（或要去的没有）：不写。 */
    | {readonly kind: "present" | "absent"}
    | {readonly kind: "added" | "removed"; readonly value: string}
    /** 加完超过 32,767 字符：不写。 */
    | {readonly kind: "too-long"; readonly length: number};

/**
 * `Path` 的增删（输出 41）。按 `;` 切分，去掉空段，其余各段原样保留；加是追加在末尾（不抢在用户自己装的 `nbook` 前面），已有等价的
 * 一段就不加；去只去掉与 `directory` 等价的段，其余逐字不变。`expand` 由端口给（用壳进程的环境展开 `%变量%`）。
 */
export function editUserPath(raw: string, directory: string, operation: "add" | "remove", expand: (text: string) => string): PathEdit {
    const segments = raw.split(";").filter((segment) => segment !== "");
    const matches = segments.map((segment) => samePathSegment(segment, directory, expand));
    if (operation === "add") {
        if (matches.some(Boolean)) return {kind: "present"};
        const value = [...segments, directory].join(";");
        return value.length > PATH_LIMIT ? {kind: "too-long", length: value.length} : {kind: "added", value};
    }
    if (!matches.some(Boolean)) return {kind: "absent"};
    return {kind: "removed", value: segments.filter((_segment, index) => !matches[index]).join(";")};
}

export type PathKind = "String" | "ExpandString";

export type PathRead = {readonly ok: true; readonly raw: string; readonly kind: PathKind} | {readonly ok: false; readonly reason: string};

/**
 * 解析读 `Path` 的 PowerShell 命令的输出：一个 JSON 对象 `{raw, kind}`。输出前面可能带 U+FEFF（PowerShell 的 UTF-8 编码对象缺省带
 * BOM）：不去掉的话 `JSON.parse` 直接失败，或者（取原文的别的写法）原文永远与重读的不等，每次都是 `changed`。
 */
export function parsePathRead(stdout: string): PathRead {
    const text = stdout.replace(/^\uFEFF/u, "").trim();
    let document: unknown;
    try {
        document = JSON.parse(text);
    } catch {
        return {ok: false, reason: `unexpected output ${JSON.stringify(text.slice(0, 200))}`};
    }
    if (typeof document !== "object" || document === null) return {ok: false, reason: "unexpected output: not an object"};
    const {raw, kind} = document as Record<string, unknown>;
    if (typeof raw !== "string" || (kind !== "String" && kind !== "ExpandString")) return {ok: false, reason: `unexpected value type ${JSON.stringify(kind)}`};
    return {ok: true, raw, kind};
}

/** 端口写 `Path` 的结果：`changed` 是读到的原文在重读比较时已被别的程序改过，没有写。 */
export type PathWrite = {readonly ok: true; readonly outcome: "written" | "written-broadcast-timeout" | "changed"} | {readonly ok: false; readonly reason: string};

/** 端口只广播的结果。 */
export type PathBroadcast = {readonly ok: true; readonly outcome: "written" | "written-broadcast-timeout"} | {readonly ok: false; readonly reason: string};

/** 写启动脚本的结果；`usable` 为真：目录里已经有可用的脚本（内容可能是旧的），失败只记诊断。 */
export type ScriptsResult = {readonly ok: true} | {readonly ok: false; readonly reason: string; readonly usable: boolean};

export interface TerminalCommandPort {
    /** 写两个脚本（内容不同才写）；通道根不在 `%LOCALAPPDATA%` 下等写不出的情形按失败交回。 */
    writeScripts(): Promise<ScriptsResult>;
    /** 删这两个名字的脚本（只删这两个），没有的不算失败；失败只记诊断。 */
    removeScripts(): Promise<{readonly ok: boolean; readonly reason?: string}>;
    /** 读当前用户 `Path` 的原文（不展开变量）与值类型。 */
    readPath(signal: AbortSignal): Promise<PathRead>;
    /** 重读与 `expected` 比较，相同才写 `value`（保持 `kind`）并广播环境变量已变；不同交回 `changed`。 */
    writePath(change: {readonly expected: string; readonly value: string; readonly kind: PathKind}, signal: AbortSignal): Promise<PathWrite>;
    /** 只广播环境变量已变（幂等）：`Path` 里已经有这一段时补一次，补上上次写完被杀、没来得及广播的。 */
    broadcast(signal: AbortSignal): Promise<PathBroadcast>;
}

export interface TerminalCommandSyncOptions {
    /** 要加到 `Path` 或从 `Path` 去掉的目录（`<状态根>\bin`）。 */
    readonly directory: string;
    readonly expand: (text: string) => string;
    readonly report: (line: string) => void;
    /** 放上 PATH 失败（输出 41“失败的反馈”）：每次运行至多调一次，参数是原因。 */
    readonly onFailure: (reason: string) => void;
}

export interface TerminalCommandSync {
    /** 排一个动作；前一个还在做时只留最新的一个。关闭之后不再接。 */
    request(action: TerminalAction): void;
    /** 不再接新动作，丢掉排队的；在做的那一次最多等 `deadlineMs`，到时 abort 它，再等它结束。 */
    close(deadlineMs: number): Promise<void>;
}

/** 重读重算的次数上限（输出 41）。 */
export const PATH_ATTEMPTS = 3;

export function createTerminalCommandSync(port: TerminalCommandPort, options: TerminalCommandSyncOptions): TerminalCommandSync {
    const stop = new AbortController();
    let pending: TerminalAction | null = null;
    let running: Promise<void> | null = null;
    let closed = false;
    let failureNotified = false;

    const fail = (action: TerminalAction, reason: string): void => {
        options.report(`desktop.terminal-command.failed action=${action} ${reason}`);
        // 只在“放上”失败时通知：文字是“没能把 nbook 放上 PATH”；去掉失败只记诊断，下次启动读到仍在会再试。
        if (action === "ensure-present" && !failureNotified) {
            failureNotified = true;
            options.onFailure(reason);
        }
    };

    /** 读、算、比较后写；返回结果名，失败时 `reason`。 */
    const editPath = async (operation: "add" | "remove"): Promise<{readonly outcome: string} | {readonly reason: string}> => {
        for (let attempt = 1; attempt <= PATH_ATTEMPTS; attempt += 1) {
            if (stop.signal.aborted) return {reason: "aborted"};
            const read = await port.readPath(stop.signal);
            if (!read.ok) return {reason: `cannot read Path: ${read.reason}`};
            const edit = editUserPath(read.raw, options.directory, operation, options.expand);
            switch (edit.kind) {
                case "absent":
                    return {outcome: edit.kind};
                case "present": {
                    // 已经有这一段不等于别的程序已经看到：上一次可能写完就被杀（超时、关壳的截止），没来得及广播。补一次，便宜且幂等；
                    // 广播失败只记诊断，`Path` 本身是对的，没有用户能做的事。
                    const broadcast = await port.broadcast(stop.signal);
                    if (!broadcast.ok) {
                        options.report(`desktop.terminal-command.broadcast-failed ${broadcast.reason}`);
                        return {outcome: "present-broadcast-failed"};
                    }
                    return {outcome: broadcast.outcome === "written" ? "present" : "present-broadcast-timeout"};
                }
                case "too-long":
                    return {reason: `the new Path would be ${String(edit.length)} characters, over the limit of ${String(PATH_LIMIT)}`};
                case "added":
                case "removed": {
                    const written = await port.writePath({expected: read.raw, value: edit.value, kind: read.kind}, stop.signal);
                    if (!written.ok) return {reason: `cannot write Path: ${written.reason}`};
                    if (written.outcome === "changed") {
                        options.report(`desktop.terminal-command.path-changed attempt=${String(attempt)}`);
                        continue;
                    }
                    return {outcome: written.outcome === "written" ? edit.kind : `${edit.kind}-broadcast-timeout`};
                }
            }
        }
        return {reason: `Path kept changing while it was being edited (${String(PATH_ATTEMPTS)} attempts)`};
    };

    const perform = async (action: TerminalAction): Promise<void> => {
        if (action === "ensure-present") {
            const scripts = await port.writeScripts();
            if (!scripts.ok) {
                // 目录里已经有脚本时（例如 nbook.cmd 正被 cmd 读着、换不掉）只记诊断，下次启动再试；一个也没有就没必要加 Path。
                options.report(`desktop.terminal-command.scripts-failed ${scripts.reason}`);
                if (!scripts.usable) return fail(action, scripts.reason);
            }
        }
        const result = await editPath(action === "ensure-present" ? "add" : "remove");
        if ("reason" in result) return fail(action, result.reason);
        options.report(`desktop.terminal-command.${result.outcome} action=${action}`);
        if (action === "ensure-absent") {
            const removed = await port.removeScripts();
            if (!removed.ok) options.report(`desktop.terminal-command.scripts-remove-failed ${removed.reason ?? ""}`);
        }
    };

    const drain = async (): Promise<void> => {
        while (pending !== null && !closed) {
            const action = pending;
            pending = null;
            try {
                await perform(action);
            } catch (error) {
                fail(action, error instanceof Error ? error.message : String(error));
            }
        }
        running = null;
    };

    return {
        request(action) {
            if (closed) return;
            pending = action;
            running ??= drain();
        },
        async close(deadlineMs) {
            closed = true;
            pending = null;
            const inFlight = running;
            if (inFlight === null) return;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const expired = new Promise<"expired">((resolve) => {
                timer = setTimeout(() => resolve("expired"), deadlineMs);
            });
            const first = await Promise.race([inFlight.then(() => "done" as const), expired]);
            clearTimeout(timer);
            if (first === "expired") {
                stop.abort();
                await inFlight;
            }
        },
    };
}
