/**
 * 模块的子进程（`SiteModule.workers`）：命令行由 `ModuleContext.workerCommand` 给出，`cli.ts` 在装任何处理之前分流到这里。
 * 标准输出归 worker 与父进程的约定，所以这里不记日志；不装停止信号的处理，父进程发信号就直接结束。
 */

import {errorType, writeFailure, writeStderr} from "./log";
import type {SiteModule} from "./module";

/** 子进程命令行里的第一个业务参数；不进 `--help`。 */
export const WORKER_ARGUMENT = "__worker";

/** 返回退出码。 */
export async function runWorker(modules: readonly SiteModule[], moduleName: string | undefined, name: string | undefined): Promise<number> {
    try {
        const worker = modules.find((module) => module.name === moduleName)?.workers?.[name ?? ""];
        if (worker === undefined) {
            writeFailure(writeStderr, {code: "unknown_worker", message: "no such worker"});
            return 1;
        }
        return await worker();
    } catch (error) {
        writeFailure(writeStderr, {code: "internal", message: "worker threw", fields: {errorType: errorType(error)}});
        return 1;
    }
}
