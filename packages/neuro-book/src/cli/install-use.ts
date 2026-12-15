/**
 * 终端里的 `nbook` 登记“在用这份桌面安装”（docs/specs/runtime/cli.md 输出 26，docs/specs/runtime/desktop-update.md 输出 12）。
 *
 * 桌面版的“在终端里使用 nbook”装的 `nbook` 由这份安装自带的 Bun 运行，而桌面更新换上时要整个替换 `app\`，正在运行的
 * `bun.exe` 换不掉。所以这种运行在做任何事之前取两把共享锁，持到进程退出（句柄跟着进程走，不必也不能主动放）：
 *
 * 1. `nbook-cli-use.lock`：只让壳在安装锁的独占失败之后认出占用者是终端里的 `nbook`（通知“关掉它以后再打开时安装”）；
 * 2. `nbook-install.lock`：真正挡住换上。
 *
 * 任何一把的 `tryLock` 得 null，都按“壳正在换上”处理：放掉已经取到的那一把、不等不重试（多跑一秒就多占着要被替换的文件）。
 * 第一把得 null 是壳取安装独占失败后正在探测 cli-use 的独占（几毫秒），第二把得 null 是壳正持安装独占发起换上；两种都不能
 * 当作“锁坏了照常运行”，否则壳会把这次运行误判成别的壳在用。`tryLock` 抛错（锁文件打不开、权限、杀毒软件占着）才照常运行，
 * 标准错误与 `--json` 的 `warnings` 里留一条 `install-lock-failed`；这次运行没有登记，壳可能照常发起换上。
 *
 * 只对桌面安装自带的 Bun 起的 `nbook` 生效：`process.execPath` 在 `<通道根>/app/bin/` 下，且通道根里已经有壳建好的
 * `nbook-install.lock`。npm 或 bun 全局装的 `nbook` 用的是用户自己的 Bun，什么都不做、也不建锁文件。
 */

import {existsSync} from "node:fs";
import {basename, dirname, join} from "node:path";

import {CLI_USE_LOCK_FILE, INSTALL_LOCK_FILE} from "nbook/shared/install-locks";

/** 持有到进程退出：只为不让引用悄悄消失，从不主动放。 */
const held: Array<{release(): void}> = [];

/** `execPath` 属于哪份桌面安装：交回通道根；不是桌面安装自带的 Bun（或锁文件还没建）时 null。 */
export function desktopChannelRoot(execPath: string): string | null {
    const bin = dirname(execPath);
    const app = dirname(bin);
    // Windows 的路径不分大小写；别的平台只有测试会走到这里，同样按小写比。
    if (basename(bin).toLowerCase() !== "bin" || basename(app).toLowerCase() !== "app") return null;
    const channelRoot = dirname(app);
    return existsSync(join(channelRoot, INSTALL_LOCK_FILE)) ? channelRoot : null;
}

export type InstallUse =
    /** 不是桌面安装自带的 Bun：什么都没做。 */
    | {readonly kind: "not-desktop"}
    /** 两把共享锁都取到了，持到进程退出。 */
    | {readonly kind: "registered"}
    /** 某一把得 null：壳正在换上（或正在判断占用者）；已取到的那把已放掉。 */
    | {readonly kind: "updating"}
    /** `tryLock` 抛错：没有登记，已取到的那把已放掉。 */
    | {readonly kind: "lock-failed"; readonly error: Error};

export async function registerInstallUse(execPath: string): Promise<InstallUse> {
    const channelRoot = desktopChannelRoot(execPath);
    if (channelRoot === null) return {kind: "not-desktop"};
    // 判据满足时才加载锁库：npm 装的 `nbook` 与 `--version` 不为它付 FFI 的代价。
    const {tryLock} = await import("@notnotype/nb-flock");
    let cliUse: {release(): void} | null = null;
    try {
        cliUse = tryLock(join(channelRoot, CLI_USE_LOCK_FILE), {shared: true});
        if (cliUse === null) return {kind: "updating"};
        const install = tryLock(join(channelRoot, INSTALL_LOCK_FILE), {shared: true});
        if (install === null) {
            cliUse.release();
            return {kind: "updating"};
        }
        held.push(cliUse, install);
        return {kind: "registered"};
    } catch (error) {
        cliUse?.release();
        return {kind: "lock-failed", error: error instanceof Error ? error : new Error(String(error))};
    }
}
