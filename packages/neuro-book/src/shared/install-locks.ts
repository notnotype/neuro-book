/**
 * 桌面安装的两个锁文件名（docs/specs/runtime/desktop-update.md 术语“安装的使用与换上”、输出 12）。都在更新器的通道根
 * （`%LOCALAPPDATA%\<标识>\<频道>\`）里，在换上时被整个替换的 `app\` 目录之外；壳与命令行都要用，所以放在 shared。
 *
 * - `nbook-install.lock`：在用这份安装的进程各持一把共享锁，到进程退出为止；壳发起换上要拿独占，有人在用就拿不到。
 * - `nbook-cli-use.lock`：只有终端里由这份安装的 Bun 运行的 `nbook` 持共享锁。它不挡换上，只让壳在安装锁的独占失败之后能
 *   认出“占用者是终端里的 nbook”，推迟换上时通知（输出 12）。
 *
 * 锁文件建好就不删（nb-flock 锁的是文件，删了再建是另一把锁）。
 */

export const INSTALL_LOCK_FILE = "nbook-install.lock";
export const CLI_USE_LOCK_FILE = "nbook-cli-use.lock";
