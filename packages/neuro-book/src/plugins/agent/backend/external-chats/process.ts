/**
 * 起一个用户本机的 `codex app-server`。进程树归 `@notnotype/owned-process`：停止时整棵结束，应用被强行结束时也不留孤儿。
 * Codex 用用户自己的登录与配置，环境照原样继承，只去掉 NeuroBook 自己的 `NBOOK_*`。
 */

import {access, constants, stat} from "node:fs/promises";

import {spawnOwnedProcess} from "@notnotype/owned-process";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {PRODUCT_VERSION} from "nbook/shared/product";

import {CodexRpc} from "./rpc";
import type {CodexRpcOptions} from "./rpc";

const HANDSHAKE_MS = 30_000;

export interface CodexProcess {
    readonly rpc: CodexRpc;
    /** Codex 的版本，取自握手的 `userAgent`（`<客户端>/<版本> (…)`）；看不出为 null。 */
    readonly version: string | null;
    /** 进程树已经结束；不会 reject。 */
    readonly ended: Promise<void>;
    terminate(): Promise<void>;
}

export type LocatedCodex = {readonly executable: string} | {readonly executable: null; readonly failure: "not-installed" | "invalid-path"};

/**
 * 设置里写了路径就只认它，写的不是能运行的文件时是 `invalid-path`，不退回去自动找：用户指定了哪一个，就不能悄悄换成别的。
 * 没写时在 `PATH` 里找（Windows 上会找到 npm 装的 `codex.cmd`）。
 */
export async function locateCodex(configured: string, env: NodeJS.ProcessEnv): Promise<LocatedCodex> {
    const path = configured.trim();
    if (path !== "") {
        // Windows 没有可执行位，`X_OK` 在那里等于看文件在不在。
        const runnable = await stat(path).then(async (stats) => stats.isFile() && await access(path, constants.X_OK).then(() => true), () => false).catch(() => false);
        return runnable ? {executable: path} : {executable: null, failure: "invalid-path"};
    }
    const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
    const found = Bun.which("codex", {PATH: key === undefined ? "" : env[key] ?? ""});
    return found === null ? {executable: null, failure: "not-installed"} : {executable: found};
}

/** Windows 不能直接创建 `.cmd` 的进程，要经 `cmd.exe`。 */
function commandOf(executable: string): {readonly command: string; readonly args: string[]} {
    if (process.platform === "win32" && /\.(?:cmd|bat)$/iu.test(executable)) return {command: process.env["ComSpec"] ?? "cmd.exe", args: ["/d", "/c", executable, "app-server"]};
    return {command: executable, args: ["app-server"]};
}

/** 起进程并握手；任何一步不成都先收掉进程再抛错。 */
export async function startCodex(executable: string, options: {readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly clock: RuntimeClock} & Pick<CodexRpcOptions, "onNotification" | "onRequest">): Promise<CodexProcess> {
    const lease = spawnOwnedProcess({
        ...commandOf(executable),
        cwd: options.cwd,
        env: Object.fromEntries(Object.entries(options.env).filter(([name]) => !name.toUpperCase().startsWith("NBOOK_"))),
        stdin: "pipe",
        stdout: "pipe",
        // Codex 的日志在它自己的目录里；这里不留，免得把请求里的口令带进诊断。
        stderr: "ignore",
        windowsHide: true,
    });
    const rpc = new CodexRpc({stdin: lease.stdin!, stdout: lease.stdout!, clock: options.clock, onNotification: options.onNotification, onRequest: options.onRequest});
    const ended = lease.completion.then(() => undefined, () => undefined).then(() => rpc.close());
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
