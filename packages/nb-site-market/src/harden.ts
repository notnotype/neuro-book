/**
 * 把本进程设成不可转储（`prctl(PR_SET_DUMPABLE, 0)`）：同一用户下的检查子进程读不到本进程内存里的私钥与 `/proc/<pid>/environ`。
 * 只在 Linux 上有效；做不到时记一条告警，服务照常。
 */

import {dlopen, FFIType} from "bun:ffi";

import type {MarketLog} from "./log";

const PR_SET_DUMPABLE = 4;

export function disableDumping(log: MarketLog): void {
    if (process.platform !== "linux") return;
    try {
        const libc = dlopen("libc.so.6", {
            prctl: {args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.i32},
        });
        const result = libc.symbols.prctl(PR_SET_DUMPABLE, 0n, 0n, 0n, 0n);
        libc.close();
        if (result !== 0) log.warn("market.dumpable", "prctl PR_SET_DUMPABLE failed", {result});
    } catch (error) {
        log.warn("market.dumpable", "cannot call prctl", {errorType: error instanceof Error ? error.name : typeof error});
    }
}
