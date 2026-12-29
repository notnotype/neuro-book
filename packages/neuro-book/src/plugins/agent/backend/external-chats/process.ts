/**
 * 起用户本机的官方外部 Agent 进程（`codex app-server`、`agy acp` 与只读子命令）。进程树归 `@notnotype/owned-process`：停止时整棵结束，
 * 应用被强行结束时也不留孤儿。外部程序用用户自己的登录与配置，环境照原样继承，只去掉 NeuroBook 自己的 `NBOOK_*`。
 */

import {access, constants, stat} from "node:fs/promises";

import {spawnOwnedProcess} from "@notnotype/owned-process";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {PRODUCT_VERSION} from "nbook/shared/product";

import {CodexRpc} from "./rpc";
import type {CodexRpcOptions} from "./rpc";
import type {ChatFailure} from "../../shared/external-chats";

export const HANDSHAKE_MS = 30_000;
export const LOGIN_TIMEOUT_MS = 5 * 60_000;
const CLI_STDOUT_LIMIT = 256 * 1024;

export interface CodexProcess {
    readonly rpc: CodexRpc;
    /** 外部程序的版本；看不出为 null。 */
    readonly version: string | null;
    /** 进程树已经结束；不会 reject。 */
    readonly ended: Promise<void>;
    terminate(): Promise<void>;
}

export type LocatedExecutable = {readonly executable: string} | {readonly executable: null; readonly failure: "not-installed" | "invalid-path"};
export type LocatedCodex = LocatedExecutable;

/**
 * 设置里写了路径就只认它，写的不是能运行的文件时是 `invalid-path`，不退回去自动找：用户指定了哪一个，就不能悄悄换成别的。
 * 没写时在 `PATH` 里按 `defaultCommand` 找（Windows 上会找到 npm 装的 `.cmd`）。
 */
export async function locateExecutable(configured: string, defaultCommand: string, env: NodeJS.ProcessEnv): Promise<LocatedExecutable> {
    const path = configured.trim();
    if (path !== "") {
        // Windows 没有可执行位，`X_OK` 在那里等于看文件在不在。
        const runnable = await stat(path).then(async (stats) => stats.isFile() && await access(path, constants.X_OK).then(() => true), () => false).catch(() => false);
        return runnable ? {executable: path} : {executable: null, failure: "invalid-path"};
    }
    const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
    const found = Bun.which(defaultCommand, {PATH: key === undefined ? "" : env[key] ?? ""});
    return found === null ? {executable: null, failure: "not-installed"} : {executable: found};
}

export function locateCodex(configured: string, env: NodeJS.ProcessEnv): Promise<LocatedCodex> {
    return locateExecutable(configured, "codex", env);
}

export function cleanEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
    return Object.fromEntries(Object.entries(env).filter(([name]) => !name.toUpperCase().startsWith("NBOOK_")));
}

/** Windows 不能直接创建 `.cmd` 的进程，要经 `cmd.exe`。 */
export function commandOf(executable: string, subargs: readonly string[]): {readonly command: string; readonly args: string[]} {
    if (process.platform === "win32" && /\.(?:cmd|bat)$/iu.test(executable)) return {command: process.env["ComSpec"] ?? "cmd.exe", args: ["/d", "/c", executable, ...subargs]};
    return {command: executable, args: [...subargs]};
}

/** 运行一次只读短命令（如 `agy login --status`、`agy usage --json`），带超时收口。 */
export async function runCliCommand(executable: string, subargs: readonly string[], options: {readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly clock: RuntimeClock; readonly timeoutMs: number}): Promise<{readonly exitCode: number | null; readonly stdout: string; readonly timedOut: boolean}> {
    const lease = spawnOwnedProcess({
        ...commandOf(executable, subargs),
        cwd: options.cwd,
        env: cleanEnv(options.env),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
        windowsHide: true,
    });
    let timedOut = false;
    const cancelTimer = options.clock.schedule(() => {
        timedOut = true;
        void lease.terminate("shutdown").catch(() => undefined);
    }, options.timeoutMs);
    const chunks: Buffer[] = [];
    let total = 0;
    const readStdout = (async () => {
        try {
            for await (const chunk of lease.stdout!) {
                const buffer = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array);
                const remain = CLI_STDOUT_LIMIT - total;
                if (remain <= 0) continue;
                const slice = buffer.byteLength > remain ? buffer.subarray(0, remain) : buffer;
                chunks.push(slice);
                total += slice.byteLength;
            }
        } catch {
            // 终止或管道关闭时停在已收到的字节即可。
        }
    })();
    try {
        const [, result] = await Promise.all([readStdout, lease.completion.catch(() => null)]);
        return {exitCode: result?.exitCode ?? null, stdout: Buffer.concat(chunks).toString("utf8"), timedOut};
    } finally {
        cancelTimer();
    }
}

export interface OfficialLoginRun {
    readonly result: Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}>;
    terminate(): Promise<void>;
}

/**
 * 受控唤起本机官方程序的浏览器登录子命令（如 `codex login`、`agy login`）：
 * 三路标准流全部设为 `ignore`，应用既不读取也不落盘任何凭据、令牌或授权码，仅等待官方程序退出码并支持超时与停机收口。
 */
export function spawnOfficialLogin(
    executable: string,
    subargs: readonly string[],
    options: {readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly clock: RuntimeClock; readonly timeoutMs?: number},
): OfficialLoginRun {
    let lease: ReturnType<typeof spawnOwnedProcess>;
    try {
        lease = spawnOwnedProcess({
            ...commandOf(executable, subargs),
            cwd: options.cwd,
            env: cleanEnv(options.env),
            stdin: "ignore",
            stdout: "ignore",
            stderr: "ignore",
            windowsHide: true,
        });
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return {
            result: Promise.resolve({ok: false, failure: {code: "start-failed", detail}}),
            terminate: () => Promise.resolve(),
        };
    }
    let timedOut = false;
    const cancelTimer = options.clock.schedule(() => {
        timedOut = true;
        void lease.terminate("shutdown").catch(() => undefined);
    }, options.timeoutMs ?? LOGIN_TIMEOUT_MS);
    const result = lease.completion
        .then(
            (outcome): {readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure} => (
                !timedOut && outcome.exitCode === 0
                    ? {ok: true}
                    : {ok: false, failure: {code: "not-logged-in"}}
            ),
            (): {readonly ok: false; readonly failure: ChatFailure} => ({ok: false, failure: {code: "not-logged-in"}}),
        )
        .finally(cancelTimer);
    return {
        result,
        terminate: async () => {
            cancelTimer();
            await lease.terminate("shutdown").catch(() => undefined);
            await result.catch(() => undefined);
        },
    };
}

/** 起进程并握手；任何一步不成都先收掉进程再抛错。 */
export async function startCodex(executable: string, options: {readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly clock: RuntimeClock} & Pick<CodexRpcOptions, "onNotification" | "onRequest" | "onClose">): Promise<CodexProcess> {
    const lease = spawnOwnedProcess({
        ...commandOf(executable, ["app-server"]),
        cwd: options.cwd,
        env: cleanEnv(options.env),
        stdin: "pipe",
        stdout: "pipe",
        // Codex 的日志在它自己的目录里；这里不留，免得把请求里的口令带进诊断。
        stderr: "ignore",
        windowsHide: true,
    });
    const rpc = new CodexRpc({stdin: lease.stdin!, stdout: lease.stdout!, clock: options.clock, onNotification: options.onNotification, onRequest: options.onRequest, onClose: options.onClose});
    const ended = lease.completion.then(() => undefined, () => undefined).then(async () => {
        const timer = setTimeout(() => lease.stdout?.destroy(), 200);
        timer.unref?.();
        await rpc.drained;
        clearTimeout(timer);
        rpc.close();
    });
    const terminate = async (): Promise<void> => {
        await lease.terminate("shutdown").catch(() => undefined);
        await ended;
    };
    let version: string | null;
    try {
        // `thread/memoryMode/set` 要声明实验接口才有。
        const {userAgent} = await rpc.request("initialize", {clientInfo: {name: "neurobook", title: "NeuroBook", version: PRODUCT_VERSION}, capabilities: {experimentalApi: true, requestAttestation: false}}, HANDSHAKE_MS);
        version = typeof userAgent === "string" ? /^[^/]*\/(\S+)/u.exec(userAgent)?.[1] ?? null : null;
        rpc.notify("initialized");
    } catch (error) {
        await terminate();
        throw error;
    }
    return {rpc, version, ended, terminate};
}
