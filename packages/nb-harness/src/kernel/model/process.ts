/**
 * 进程中断与终止时的收尾（session.md 输出 16）。宿主登记之后，在回调里对每个打开的会话调用
 * `closeSession(session, {reason: "interrupted"})`，在跑的运行按 `interrupted` 收口再退出。
 *
 * 用的是 OMP（`@oh-my-pi/pi-utils` 的 postmortem）的进程级处理：收到 SIGINT、SIGTERM、SIGHUP 先跑登记过的清理回调（同一轮里
 * 同时开始，最多等 10 秒），再以 128 加信号号退出进程（130、143、129）。OMP 从 18.15.0 起导入时不再装它们，要调
 * `installProcessHandlers`；这里在第一次登记时装，不装的话回调不会被调用，信号直接杀掉进程。
 *
 * 装上之后不再卸下，而且连同未处理异常的处理一起装：它们会硬退出，宿主自己的 `process.on(信号)` 拦不住。所以自己管停止的宿主
 * （用 `process-guard.ts` 的服务端）不要用这里的登记。
 */

import {postmortem} from "@oh-my-pi/pi-utils";

/** 登记中断（SIGINT）时的收尾；返回解除登记的函数。正常退出时不调用回调。 */
export function onProcessInterrupt(callback: () => void | Promise<void>): () => void {
    postmortem.installProcessHandlers();
    return postmortem.register("nb-harness-interrupt", (reason) => (reason === postmortem.Reason.SIGINT ? callback() : undefined));
}

export type TerminationSignal = "SIGINT" | "SIGTERM" | "SIGHUP";

const SIGNAL_OF: Partial<Record<string, TerminationSignal>> = {
    [postmortem.Reason.SIGINT]: "SIGINT",
    [postmortem.Reason.SIGTERM]: "SIGTERM",
    [postmortem.Reason.SIGHUP]: "SIGHUP",
};

/**
 * 长驻的宿主（例如独立服务）自己决定收到终止信号后怎么停、以什么退出码退出：回调完成后进程以它返回的退出码退出，
 * 不再等 postmortem 用 128 加信号号退出。同一轮清理里别的登记与它同时开始，回调完成时还没完成的会被截断，所以只在
 * 进程里只有这一处要慢慢收尾时用。返回解除登记的函数；正常退出时不调用回调。
 */
export function onProcessTermination(callback: (signal: TerminationSignal) => Promise<number>): () => void {
    postmortem.installProcessHandlers();
    return postmortem.register("nb-harness-termination", async (reason) => {
        const signal = SIGNAL_OF[reason];
        if (signal === undefined) return;
        process.exit(await callback(signal));
    });
}
