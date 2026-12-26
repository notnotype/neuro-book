/**
 * 让宿主保住自己的进程级处理，在有序停止时跑 OMP 登记的清理，并让进程里的 SQLite 从头用同一种文件锁。
 *
 * OMP 18.14 及之前，`@oh-my-pi/pi-utils` 一被求值（导入 `pi-ai`、`pi-catalog` 等几乎任何 OMP 包都会带上它），就在主线程装上
 * SIGINT、SIGTERM、SIGHUP、`uncaughtException`、`unhandledRejection` 的处理：跑完它登记的清理就以 130、143、129 或致命错误
 * 硬退出，抢在宿主自己的有序停止之前。18.15.0 起上游改成要显式安装（can1357/oh-my-pi#17674），求值时只挂 `exit`，这里通常什么
 * 都摘不到。接管留着作保险：OMP 日更，哪天又在求值时挂上，宿主的有序停止也不会被抢先。本模块不静态导入任何 OMP 模块：先记下这几个事件上已有的监听，再动态导入 `pi-utils`，把这次
 * 求值新挂上的监听摘掉，交回一个让宿主在自己停止时跑 OMP 清理的函数。`exit` 上的监听留着（它只是不等结果地跑一遍清理）。
 *
 * SQLite 的锁：Linux 上 OMP 第一次开它自己的库时，把整个进程的 SQLite 从 POSIX 记录锁换成 OFD 锁（can1357/oh-my-pi#15586：POSIX 锁会被
 * 同进程里对同一文件的任何一次关闭放掉）。在那之前开的连接还拿着旧锁，与自己后来的新锁互相挡住，关库时合不回 WAL、留下 `-wal` 文件。
 * 所以在这里先换好，宿主之后开的库从头就用新锁。
 *
 * 前提与失效条件：
 * - 要在宿主开任何 SQLite 库之前调用。
 * - 要在进程里第一次求值 `pi-utils` 之前调用（宿主入口的前几条导入里），之后再调什么都摘不到。
 * - 只摘求值时挂上的；之后有人调 `postmortem.installProcessHandlers`（`onProcessInterrupt`、`onProcessTermination` 会调），硬退出
 *   照样发生，自己管停止的宿主不要用它们。
 */

const EVENTS = ["SIGINT", "SIGTERM", "SIGHUP", "uncaughtException", "unhandledRejection"] as const;

export type OmpProcessEvent = (typeof EVENTS)[number];

export interface OmpProcessGuard {
    /** 摘掉的监听所在的事件（每个事件摘掉几个）；空表示 OMP 求值时没有挂（18.15.0 起），或 `pi-utils` 在调用之前已经求值过。 */
    readonly detached: Readonly<Partial<Record<OmpProcessEvent, number>>>;
    /** 跑一遍 OMP 用 `postmortem.register` 登记的清理（OMP 自己最多等 10 秒）；宿主有序停止结算之后、退出之前调用。 */
    cleanup(): Promise<void>;
}

export async function takeOverOmpProcessHandlers(): Promise<OmpProcessGuard> {
    const before = new Map(EVENTS.map((event) => [event, new Set(process.listeners(event))]));
    const {postmortem} = await import("@oh-my-pi/pi-utils");
    const detached: Partial<Record<OmpProcessEvent, number>> = {};
    for (const event of EVENTS) {
        const known = before.get(event)!;
        for (const listener of process.listeners(event)) {
            if (known.has(listener)) continue;
            process.off(event, listener as (...args: unknown[]) => void);
            detached[event] = (detached[event] ?? 0) + 1;
        }
    }
    const {ensureSqliteLockShim} = await import("@oh-my-pi/pi-utils/sqlite");
    ensureSqliteLockShim();
    return {detached, cleanup: () => postmortem.cleanup()};
}
