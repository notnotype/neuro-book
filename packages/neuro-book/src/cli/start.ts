/**
 * `nbook start` 的服务端一侧（docs/specs/runtime/cli.md 的“start”输出 14）：在本进程里认领状态根并运行服务端。`nbook start` 的
 * 父进程（`supervise.ts`）以 `--serve-child` 拉起本进程，父进程负责等已有实例、转发停止信号并在服务端为重启以 77 退出时再拉起；
 * 本进程看着状态根：空闲就认领运行，已有实例就照 `existing-instance.ts` 报告。
 *
 * 为一次说好的重启再拉起的那一轮（`restarted`）不写结果对象、不开浏览器，只在标准错误写一行“NeuroBook 已重启”。每一轮就绪后
 * 都经 IPC 把实际监听的地址交给父进程，下一轮用同样的端口。
 */

import {join} from "node:path";

import {productPlugins} from "nbook/manifest";
import {readServerConfig, ServerConfigError} from "nbook/server/config";
import {claimNeuroBook} from "nbook/server/instance";
import type {StateRootClaim} from "nbook/server/instance";
import {runServerProcess} from "nbook/server/process";
import {claimReport} from "nbook/server/state-startup";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {awaitFreeStateRoot, openBrowser, report} from "./existing-instance";
import type {StartContext, StartOptions} from "./existing-instance";
import {CliFailure} from "./output";
import type {ReadyReport} from "./supervise";

/** 服务端配置不合法的英文诊断，按码；中文的整句（带收到的值）由 `ServerConfigError` 给，只在终端里显示。 */
const CONFIG_FAILURES: Readonly<Record<string, string>> = {
    "unknown-argument": "The server does not know one of its arguments",
    "missing-state-root": "NBOOK_STATE_ROOT is missing",
    "invalid-duration": "A project time limit (NBOOK_PROJECT_*_MS) is not a valid number of milliseconds",
    "invalid-port": "NBOOK_PORT or NBOOK_RPC_PORT is not an integer from 0 to 65535",
    "non-loopback-host": "NBOOK_HOST is not a loopback address",
    "invalid-origin": "NBOOK_ALLOWED_ORIGINS has an entry that is not a loopback http origin",
};

/** 打包产物里 Web 产物在 `server/` 旁的 `web/`；源码运行时用包里构建好的 `dist/web`。 */
function defaultWebRoot(): string {
    return import.meta.path.endsWith(".js") ? join(import.meta.dir, "..", "web") : join(import.meta.dir, "..", "..", "dist", "web");
}

export async function start(context: StartContext, options: StartOptions): Promise<void> {
    const taken = await awaitFreeStateRoot<StateRootClaim>(context, options, async () => {
        const claimed = await claimNeuroBook({stateRoot: context.stateRoot, kind: "product", report: claimReport});
        if (claimed.ok) return {taken: claimed.claim};
        if (claimed.reason === "unwritable") throw new CliFailure("state-root-unwritable", {zh: `状态根 ${context.stateRoot} 不可写：${claimed.detail}`, en: `The state root ${context.stateRoot} is not writable: ${claimed.detail}`}, 1, {stateRoot: context.stateRoot});
        if (claimed.reason === "failed") throw new CliFailure("claim-failed", {zh: `无法认领状态根 ${context.stateRoot}：${claimed.detail}`, en: `Cannot claim the state root ${context.stateRoot}: ${claimed.detail}`}, 1, {stateRoot: context.stateRoot});
        // 没应答或被别人抢先认领了：下一轮去问它。
        return "again";
    });
    if (taken !== null) await serve(taken.taken, context, options);
}

async function serve(claim: StateRootClaim, context: StartContext, options: StartOptions): Promise<never> {
    const env: Record<string, string | undefined> = {...context.env, NBOOK_STATE_ROOT: context.stateRoot, NBOOK_WEB_ROOT: context.env.NBOOK_WEB_ROOT?.trim() || defaultWebRoot()};
    if (options.port !== undefined) {
        env.NBOOK_PORT = String(options.port);
        // 只给 HTTP 端口时 RPC 端口跟着它走：固定的 4218 可能正被另一个状态根的实例占着。
        if (options.rpcPort === undefined) env.NBOOK_RPC_PORT = String(options.port === 0 ? 0 : options.port + 1);
    }
    if (options.rpcPort !== undefined) env.NBOOK_RPC_PORT = String(options.rpcPort);
    let config;
    try {
        // 本进程是父进程拉起的：标准输入关闭或写 `stop` 即有序停止（父进程被强制结束时不留孤儿）。只有父进程用 IPC 拉起时才有人托管，
        // 才接受重启请求；手动直接运行 `--serve-child` 时没有 IPC 通道，插件页不能给“立即重启”（77 退出了没人拉起）。
        const supervised = typeof process.send === "function";
        config = readServerConfig(["--stop-stdin", ...(supervised ? ["--restart-supervised"] : []), ...(options.restarted === true ? ["--restarted"] : [])], env, context.cwd);
    } catch (error) {
        await claim.release();
        if (error instanceof ServerConfigError) throw new CliFailure(`config-${error.code}`, {zh: error.message, en: CONFIG_FAILURES[error.code] ?? `The server configuration is invalid (${error.code})`}, 2);
        throw error;
    }
    // 安全模式与服务端入口同一个开关：插件准备读进程环境（plugin-install 的“输入与前置条件”）。
    if (options.safeMode) process.env.NEURO_BOOK_SAFE_MODE = "1";
    return runServerProcess(productPlugins, {
        config,
        claim,
        quiet: true,
        onReady: ({url, rpcUrl}) => {
            // 先交地址再写输出：父进程重启时用它，不用等输出写完。没有 IPC 通道（手动直接运行本进程）时没有父进程可报告。
            const ready: ReadyReport = {url, rpcUrl, pid: process.pid};
            process.send?.(ready);
            if (options.restarted === true) {
                context.output.hint("NeuroBook 已重启。");
                return;
            }
            report({url, rpcUrl, pid: process.pid, version: PRODUCT_VERSION}, true, context, process.ppid);
            context.output.hint("前台运行中，按 Ctrl-C 停止。");
            if (url !== null) void openBrowser(url, context, options);
        },
        onStopped: (exitCode) => context.output.hint(exitCode === 0 ? "NeuroBook 已停止。" : `NeuroBook 已停止（退出码 ${String(exitCode)}，详情见 ${join(context.stateRoot, "logs")}）。`),
        // 进程的退出码由 runServerProcess 定（迁移没有放行时是 78 或 79，cli.md 输出 8），这里只写结果对象。
        onStartupFailed: ({message, causes}) => {
            const first = causes.find((cause) => cause.message !== null)?.message ?? message;
            const migrating = causes[0]?.source === "state-migration";
            context.output.failure(new CliFailure("startup-failed", {zh: `${migrating ? "数据整理没有完成" : "服务端启动失败"}：${first}（详情见上面的致命诊断与 ${join(context.stateRoot, "logs")}）`, en: `${migrating ? "The state migration did not finish" : "The server failed to start"}: ${first} (see causes and ${join(context.stateRoot, "logs")})`}, 1, {stateRoot: context.stateRoot, causes}));
        },
    });
}
