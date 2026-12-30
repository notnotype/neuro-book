/**
 * Node 测试运行器（Vitest / Playwright）的轻量持锁子进程（由 Bun 执行）。
 *
 * 为什么不直接依赖 `@notnotype/nb-flock`：
 * `nb-flock` 的测试已反向 devDepend 本包，再由本包依赖 `nb-flock` 会在 workspace 依赖图里形成环。
 * 这里直接经 `bun:ffi` 调用与 `nb-flock`、`scripts/cli/heavy.ts`、`~/.agents/bin/heavy` 相同的系统接口
 * （POSIX `flock` / Windows `LockFileEx`），锁同一目录的 `slot-<i>.lock` 与 `slot-<i>.json`。
 *
 * 生命周期约定：
 * - 父进程（Node）通过 `stdin` 管道与本进程相连；拿到槽后向 `stdout` 写一行 `acquired <slot>`，然后阻塞等待 `stdin` 结束。
 * - 正常结束时父进程关闭 `stdin`，本进程先删 `slot-<i>.json` 再放锁退出。
 * - 父进程被 `SIGKILL` 时，操作系统立即关闭管道写端，本进程收到 `stdin` `end` 立刻清理并退出（无论正在等槽还是已持有槽）；
 *   若本进程自身被 `SIGKILL`，操作系统也会立刻关闭文件描述符释放锁。
 */

import {dlopen, FFIType, ptr} from "bun:ffi";
import {closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

const POLL_MS = 250;
const NOTICE_INTERVAL_MS = 30_000;

interface FileLock {
    release(): void;
}

type HolderInfo = {readonly label: string; readonly pid: number; readonly startedAt: string};

const LOCK_EX = 2;
const LOCK_NB = 4;

let posixFlock: ((fd: number, operation: number) => number) | undefined;

function loadPosixFlock(): (fd: number, operation: number) => number {
    if (posixFlock) return posixFlock;
    const library = process.platform === "darwin" ? "libSystem.B.dylib" : process.platform === "linux" ? "libc.so.6" : null;
    if (!library) throw new Error(`heavy lock is not supported on ${process.platform} (needs flock)`);
    const {symbols} = dlopen(library, {flock: {args: [FFIType.i32, FFIType.i32], returns: FFIType.i32}});
    posixFlock = symbols.flock as unknown as (fd: number, operation: number) => number;
    return posixFlock;
}

function tryLockPosix(path: string): FileLock | null {
    const fd = openSync(path, "a");
    if (loadPosixFlock()(fd, LOCK_EX | LOCK_NB) !== 0) {
        closeSync(fd);
        return null;
    }
    let released = false;
    return {
        release() {
            if (released) return;
            released = true;
            closeSync(fd);
        },
    };
}

// Win32 常量与 packages/nb-flock/src/index.ts 一致：访问权限必须无符号右移，否则传给 u32 会变负数导致 ERROR_ACCESS_DENIED。
const GENERIC_READ_WRITE = (0x80000000 | 0x40000000) >>> 0;
const FILE_SHARE_READ_WRITE_DELETE = 0x1 | 0x2 | 0x4;
const OPEN_ALWAYS = 4;
const FILE_ATTRIBUTE_NORMAL = 0x80;
const LOCKFILE_FAIL_IMMEDIATELY = 0x1;
const LOCKFILE_EXCLUSIVE_LOCK = 0x2;
const INVALID_HANDLE_VALUE = -1n;
const ERROR_LOCK_VIOLATION = 33;
const OVERLAPPED_SIZE = 32;

type Kernel32 = {
    CreateFileW(name: number, access: number, share: number, security: null, disposition: number, flags: number, template: null): bigint;
    LockFileEx(handle: bigint, flags: number, reserved: number, low: number, high: number, overlapped: number): number;
    CloseHandle(handle: bigint): number;
    GetLastError(): number;
};

let kernel32: Kernel32 | undefined;

function loadKernel32(): Kernel32 {
    if (kernel32) return kernel32;
    const {symbols} = dlopen("kernel32.dll", {
        CreateFileW: {args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.i64},
        LockFileEx: {args: [FFIType.i64, FFIType.u32, FFIType.u32, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.i32},
        CloseHandle: {args: [FFIType.i64], returns: FFIType.i32},
        GetLastError: {args: [], returns: FFIType.u32},
    });
    kernel32 = symbols as unknown as Kernel32;
    return kernel32;
}

function tryLockWindows(path: string): FileLock | null {
    const api = loadKernel32();
    const name = Buffer.from(`${path}\0`, "utf16le");
    const handle = api.CreateFileW(ptr(name), GENERIC_READ_WRITE, FILE_SHARE_READ_WRITE_DELETE, null, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, null);
    if (handle === INVALID_HANDLE_VALUE) throw new Error(`cannot open lock file ${path} (Win32 error ${String(api.GetLastError())})`);
    const overlapped = new Uint8Array(OVERLAPPED_SIZE);
    if (api.LockFileEx(handle, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, ptr(overlapped)) === 0) {
        const code = api.GetLastError();
        api.CloseHandle(handle);
        if (code === ERROR_LOCK_VIOLATION) return null;
        throw new Error(`cannot lock ${path} (Win32 error ${String(code)})`);
    }
    let released = false;
    return {
        release() {
            if (released) return;
            released = true;
            api.CloseHandle(handle);
        },
    };
}

function tryLock(path: string): FileLock | null {
    return process.platform === "win32" ? tryLockWindows(path) : tryLockPosix(path);
}

function readHolder(directory: string, slot: number): string {
    try {
        const info = JSON.parse(readFileSync(join(directory, `slot-${String(slot)}.json`), "utf8")) as HolderInfo;
        return `${info.label}（pid ${String(info.pid)}）`;
    } catch {
        return "未知";
    }
}

function publishHolder(directory: string, slot: number, info: HolderInfo): void {
    const target = join(directory, `slot-${String(slot)}.json`);
    const temporary = `${target}.${String(process.pid)}.tmp`;
    writeFileSync(temporary, JSON.stringify(info));
    renameSync(temporary, target);
}

function parsePositiveInteger(value: string | undefined, name: string): number {
    if (value === undefined || !/^[1-9]\d*$/u.test(value)) {
        throw new Error(`${name} must be a positive integer; received: ${String(value)}`);
    }
    return Number(value);
}

async function main(): Promise<void> {
    const [directory, slotsRaw, label, ownerPidRaw] = process.argv.slice(2);
    if (!directory || !label) {
        throw new Error("usage: heavy-lock-holder.ts <directory> <slots> <label> <ownerPid>");
    }
    const slots = parsePositiveInteger(slotsRaw, "slots");
    const ownerPid = parsePositiveInteger(ownerPidRaw, "ownerPid");

    mkdirSync(directory, {recursive: true});

    let closing = false;
    let activeLock: FileLock | null = null;
    let activeSlot = -1;
    let wakeWaiter: (() => void) | null = null;

    const releaseAndExit = (code: number): void => {
        if (closing && activeLock === null) {
            process.exit(code);
        }
        closing = true;
        wakeWaiter?.();
        if (activeLock !== null) {
            const lock = activeLock;
            const slot = activeSlot;
            activeLock = null;
            activeSlot = -1;
            // 先删展示文件再放锁，避免等待者抢到后仍读到已退出的持有者。
            rmSync(join(directory, `slot-${String(slot)}.json`), {force: true});
            lock.release();
        }
        process.exit(code);
    };

    // 无论正在等槽还是已持有槽，只要父进程关闭 stdin（正常结束或 SIGKILL）或收到信号，立刻收口退出。
    process.stdin.resume();
    process.stdin.once("end", () => releaseAndExit(0));
    process.stdin.once("close", () => releaseAndExit(0));
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
        process.once(signal, () => releaseAndExit(0));
    }

    let lastNotice = Number.NEGATIVE_INFINITY;
    while (!closing) {
        for (let slot = 0; slot < slots; slot += 1) {
            const lock = tryLock(join(directory, `slot-${String(slot)}.lock`));
            if (lock !== null) {
                if (closing) {
                    lock.release();
                    return;
                }
                activeLock = lock;
                activeSlot = slot;
                publishHolder(directory, slot, {label, pid: ownerPid, startedAt: new Date().toISOString()});
                process.stdout.write(`acquired ${String(slot)}\n`);
                // 保持进程存活直到 stdin 结束或收到终止信号；定时器仅作事件循环保活。
                await new Promise<void>((resolve) => {
                    wakeWaiter = resolve;
                });
                return;
            }
        }
        const now = Date.now();
        if (now - lastNotice >= NOTICE_INTERVAL_MS) {
            lastNotice = now;
            const holders = Array.from({length: slots}, (_, slot) => readHolder(directory, slot));
            console.error(`等重任务槽：${label}，占着的：${holders.join("、")}`);
        }
        await new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
                wakeWaiter = null;
                resolve();
            }, POLL_MS);
            wakeWaiter = () => {
                clearTimeout(timer);
                wakeWaiter = null;
                resolve();
            };
        });
    }
}

await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
});
