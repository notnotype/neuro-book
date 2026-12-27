/**
 * `nbook start` 的父进程（docs/specs/runtime/cli.md 输出 14）：状态根上没有实例时，拉起一个服务端子进程（`nbook start
 * --serve-child`，`start.ts`）并看着它；服务端为立即重启以退出码 77 退出时，用上一轮实际监听的两个端口、同样的安全模式与
 * 一次性的 `--restarted` 再拉起一个。终端拥有服务端的寿命：父进程从不自己决定重启，只认 77。
 *
 * 本模块只依赖 Bun 与启动环境快照，不加载服务端、产品清单与 OMP：子进程的环境就是父进程启动时的环境，模型服务读进来的
 * `.env` 不进子进程的启动快照（models/service.md 输出 1）。
 *
 * 三条要一起看的约束：
 * - 停止只经子进程的标准输入（`stop` 一行）转发。SIGINT、SIGTERM、SIGHUP 都是这样处理，终端的 Ctrl-C 同时也送到子进程，
 *   服务端的停止对重复来源幂等。Windows 没有 SIGTERM 与 SIGHUP，标准输入是可移植的那一条。
 * - “要停”一旦记下就不再拉起：子进程之后以 77 结束也按 0；两轮之间（上一个已退出、下一个还没拉起）到的信号同样。
 *   处理器在第一个子进程拉起之后才装，之前（含 `existing-instance.ts` 的等待）保持缺省动作，Ctrl-C 立即结束。
 * - 父进程被强制结束时没有人转发 `stop`，子进程靠标准输入管道关闭有序停止（`--stop-stdin`，同开发监督进程的后端）。
 */

import {join} from "node:path";

import {startupEnv} from "nbook/server/startup-env";
import {SUPERVISOR_PID_ENV} from "nbook/shared/run-form";

import type {Output} from "./output";

/** 用户要停止的三个信号：父进程登记处理器，子进程被它们结束也算有序的停止。 */
const STOP_SIGNALS: ReadonlyArray<NodeJS.Signals> = ["SIGINT", "SIGTERM", "SIGHUP"];

/** 服务端为重启而结束的退出码，同 `@notnotype/nb-host/server` 的 `RESTART_EXIT_CODE`；本模块不导入 nb-host。 */
const RESTART_EXIT_CODE = 77;

/** 子进程就绪后经 IPC 交来的实际监听地址。 */
export interface ReadyReport {
    readonly url: string | null;
    readonly rpcUrl: string;
    readonly pid: number;
}

export interface ChildHandle {
    readonly pid: number;
    /** 子进程交来的就绪地址；还没交为 null。 */
    ready(): ReadyReport | null;
    /** 退出码；被信号结束为 null。 */
    readonly exited: Promise<number | null>;
    /** 结束子进程的信号；不是被信号结束为 null。在 `exited` 结算之后读。 */
    readonly signalCode: NodeJS.Signals | null;
    /** 经标准输入请求有序停止；进程已退出或管道已断开时无副作用。 */
    requestStop(): void;
}

/** 父进程接触外部世界的三处：拉子进程、收停止信号、可选监听自身标准输入关闭。测试换成可控的替身，真实进程的行为由 `cli.test.ts` 覆盖。 */
export interface SuperviseEnvironment {
    spawn(args: readonly string[]): ChildHandle;
    /** 登记停止信号的处理器，交回取消登记的函数。 */
    onSignals(handler: () => void): () => void;
    /** 登记父进程自身标准输入结束的处理器（`--watch-stdin`），交回取消登记的函数。 */
    onStdinEnd?(handler: () => void): () => void;
}

export interface SuperviseOptions {
    readonly stateRoot: string;
    readonly json: boolean;
    /** 用户给的端口；第一轮照传，之后各轮改用子进程报来的实际端口。 */
    readonly port: number | undefined;
    readonly rpcPort: number | undefined;
    readonly open: boolean;
    readonly safeMode: boolean;
    /** 为 true 时，父进程自身的标准输入关闭即触发有序停止（供外部工具把服务寿命绑在管道上）。 */
    readonly watchStdin?: boolean;
}

interface Ports {
    readonly http: number | undefined;
    readonly rpc: number | undefined;
}

/**
 * 子进程的命令行。全局选项写在子命令前；服务端是否接受重启请求由子进程看自己有没有 IPC 通道（`start.ts`）。重启那一轮不带 `--json`：标准输出
 * 已经有第一轮写的那一个结果对象，这一轮的失败与提示只写标准错误的文字。
 */
function childArguments(options: SuperviseOptions, ports: Ports, restarted: boolean): string[] {
    return [
        "--state-root", options.stateRoot,
        ...(options.json && !restarted ? ["--json"] : []),
        "start", "--serve-child",
        ...(ports.http === undefined ? [] : ["--port", String(ports.http)]),
        ...(ports.rpc === undefined ? [] : ["--rpc-port", String(ports.rpc)]),
        ...(options.open ? [] : ["--no-open"]),
        ...(options.safeMode ? ["--safe-mode"] : []),
        ...(restarted ? ["--restarted"] : []),
    ];
}

function portOf(address: string | null): number | undefined {
    if (address === null) return undefined;
    const port = Number(new URL(address).port);
    return Number.isInteger(port) && port > 0 ? port : undefined;
}

/**
 * 运行到服务端最终结束，交回 `nbook` 的退出码：子进程的退出码，但从不是 77；子进程被停止信号结束是 0，被别的信号结束或重新拉起失败是 1。
 * 重新拉起失败（端口被占、启动失败、状态根被别的 `nbook start` 抢先认领）不再重试，已打开的窗口停在离线。
 */
export async function supervise(options: SuperviseOptions, output: Output, environment: SuperviseEnvironment = systemEnvironment): Promise<number> {
    let stopRequested = false;
    let current: ChildHandle | null = null;
    let unsubscribe = (): void => undefined;
    let ports: Ports = {http: options.port, rpc: options.rpcPort};
    let restarted = false;
    try {
        for (;;) {
            let child: ChildHandle;
            try {
                child = environment.spawn(childArguments(options, ports, restarted));
            } catch (error) {
                output.hint(`nbook：没能拉起服务端子进程：${error instanceof Error ? error.message : String(error)}`);
                return 1;
            }
            current = child;
            if (!restarted) {
                const requestStop = (): void => {
                    stopRequested = true;
                    current?.requestStop();
                };
                const offSignals = environment.onSignals(requestStop);
                const offStdin = options.watchStdin === true && environment.onStdinEnd !== undefined ? environment.onStdinEnd(requestStop) : (): void => undefined;
                unsubscribe = () => {
                    offSignals();
                    offStdin();
                };
            }
            const code = await child.exited;
            current = null;
            const ready = child.ready();
            // 子进程退出到这里继续之间到的信号（重启空档）也已记进 stopRequested：这一条在拉起下一个之前核对它。
            if (code === RESTART_EXIT_CODE && ready !== null && !stopRequested) {
                ports = {http: portOf(ready.url) ?? ports.http, rpc: portOf(ready.rpcUrl) ?? ports.rpc};
                restarted = true;
                continue;
            }
            // 子进程被停止信号结束：终端的 Ctrl-C 同时送到父子两个进程，子进程在服务端装好处理器之前收到就是缺省动作（被信号结束，没有
            // 退出码），这也是用户要的停止，按 0。不看 stopRequested：两个进程各收各的，父进程可能先看到子进程退出、后运行自己的信号
            // 处理器。被别的信号结束（例如 SIGKILL）仍是 1。
            if (child.signalCode !== null && STOP_SIGNALS.includes(child.signalCode)) return 0;
            // 要停之后的 77 是排空中用户又要停，按 0。
            if (stopRequested) return code === RESTART_EXIT_CODE ? 0 : code ?? 1;
            if (restarted && ready === null) {
                output.hint(`NeuroBook 重启没有成功（子进程退出码 ${String(code)}），详情见 ${join(options.stateRoot, "logs")}。`);
                return 1;
            }
            if (code === null) {
                output.hint(`NeuroBook 的服务端进程被信号结束，详情见 ${join(options.stateRoot, "logs")}。`);
                return 1;
            }
            return code === RESTART_EXIT_CODE ? 1 : code;
        }
    } finally {
        unsubscribe();
    }
}

const systemEnvironment: SuperviseEnvironment = {
    spawn(args) {
        let ready: ReadyReport | null = null;
        // `Bun.main` 是 nbook 的入口脚本：应用包里是 `server/nbook.js`，源码运行时是 `cli/main.ts`。
        const child = Bun.spawn([process.execPath, Bun.main, ...args], {
            env: {...startupEnv, [SUPERVISOR_PID_ENV]: String(process.pid)},
            stdin: "pipe",
            stdout: "inherit",
            stderr: "inherit",
            ipc: (message: unknown) => {
                if (isReadyReport(message)) ready ??= message;
            },
        });
        return {
            pid: child.pid,
            ready: () => ready,
            exited: child.exited.then(() => child.exitCode),
            get signalCode() {
                return child.signalCode;
            },
            requestStop() {
                if (child.exitCode !== null || child.signalCode !== null) return;
                try {
                    child.stdin.write("stop\n");
                    void child.stdin.flush();
                } catch {
                    // 管道已断开：子进程正在退出，它的退出照常结算。
                }
            },
        };
    },
    onSignals(handler) {
        const registered: NodeJS.Signals[] = [];
        for (const name of STOP_SIGNALS) {
            try {
                process.on(name, handler);
                registered.push(name);
            } catch {
                // 平台没有这个信号（Windows 没有 SIGHUP）：另外几条与标准输入照样能停。
            }
        }
        return () => {
            for (const name of registered) process.off(name, handler);
        };
    },
    onStdinEnd(handler) {
        if (process.stdin.readableEnded || process.stdin.destroyed) {
            queueMicrotask(handler);
            return () => undefined;
        }
        let fired = false;
        const once = (): void => {
            if (fired) return;
            fired = true;
            handler();
        };
        const discard = (): void => undefined;
        process.stdin.on("data", discard);
        process.stdin.on("end", once);
        process.stdin.on("close", once);
        process.stdin.on("error", once);
        process.stdin.resume();
        return () => {
            process.stdin.off("data", discard);
            process.stdin.off("end", once);
            process.stdin.off("close", once);
            process.stdin.off("error", once);
            process.stdin.pause();
            process.stdin.unref?.();
        };
    },
};

function isReadyReport(message: unknown): message is ReadyReport {
    if (typeof message !== "object" || message === null) return false;
    const {url, rpcUrl, pid} = message as Record<string, unknown>;
    return (url === null || typeof url === "string") && typeof rpcUrl === "string" && typeof pid === "number";
}
