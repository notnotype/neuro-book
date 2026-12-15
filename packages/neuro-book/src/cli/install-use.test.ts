/**
 * 终端里的 `nbook` 登记在用桌面安装（docs/specs/runtime/cli.md 输出 26、验收 18，desktop-update.md 输出 12）：真实的锁文件与 nb-flock，
 * “壳持独占”“壳在探测”由另起的子进程持锁（`desktop/testing/install-holder.ts`）。命令行本体用真实进程跑：把测试进程的 Bun 复制到
 * `<通道根>/app/bin/bun`，让 `process.execPath` 满足“桌面安装自带的 Bun”的判据。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {constants} from "node:fs";
import {copyFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {Subprocess} from "bun";

import {CLI_USE_LOCK_FILE, INSTALL_LOCK_FILE} from "nbook/shared/install-locks";

import {desktopChannelRoot, registerInstallUse} from "./install-use";
import {buildCli} from "./testing/build-cli";

const HOLDER = join(import.meta.dir, "..", "desktop", "testing", "install-holder.ts");

let tmp = "";
let nbook = "";
let sequence = 0;
const children = new Set<Subprocess<"pipe", "pipe", "inherit">>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "install-use");
    ({nbook} = await buildCli(tmp));
});
afterEach(async () => {
    for (const child of children) {
        child.stdin.end();
        await child.exited;
    }
    children.clear();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Channel {
    readonly root: string;
    /** 通道根里 `app/bin/bun`：与桌面安装里的程序同一个相对位置。 */
    readonly bun: string;
}

/** 造一个桌面安装的通道根；`installLock` 为真时壳已建好 `nbook-install.lock`（建好就不删）。 */
async function channel(options: {installLock: boolean} = {installLock: true}): Promise<Channel> {
    sequence += 1;
    const root = join(tmp, `channel-${String(sequence)}`);
    const bin = join(root, "app", "bin");
    await mkdir(bin, {recursive: true});
    if (options.installLock) await writeFile(join(root, INSTALL_LOCK_FILE), "");
    const bun = join(bin, process.platform === "win32" ? "bun.exe" : "bun");
    // 优先写时复制：Bun 约一百兆，在 btrfs、APFS 上不占时间；不支持的文件系统退回普通复制。
    await copyFile(process.execPath, bun, constants.COPYFILE_FICLONE);
    return {root, bun};
}

/** 另一个进程取 `which` 这把锁；交回它拿没拿到，拿到的持有到 `release()` 或测试结束。 */
async function holder(root: string, mode: "shared" | "exclusive", which: "install" | "cli-use" = "install"): Promise<{held: boolean; release(): Promise<void>}> {
    const child = Bun.spawn([process.execPath, HOLDER, root, mode, which], {stdin: "pipe", stdout: "pipe", stderr: "inherit"});
    children.add(child);
    const reader = child.stdout.getReader();
    const {value} = await reader.read();
    reader.releaseLock();
    return {
        held: new TextDecoder().decode(value).trim() === "held",
        async release() {
            child.stdin.end();
            await child.exited;
            children.delete(child);
        },
    };
}

/** 用 `bun` 运行打包后的 `nbook status --json`（不要求实例，成功时 `running: false`）。 */
async function runStatus(channelBun: string, stateRoot: string): Promise<{exit: number; result: Record<string, unknown>; stderr: string}> {
    const child = Bun.spawn([channelBun, nbook, "--json", "--state-root", stateRoot, "status"], {env: {...process.env, NBOOK_STATE_ROOT: undefined}, stdout: "pipe", stderr: "pipe"});
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return {exit, result: JSON.parse(stdout.split("\n")[0] ?? "{}") as Record<string, unknown>, stderr};
}

describe("判据：只对桌面安装自带的 Bun 生效", () => {
    it("在通道根的 app/bin 下且壳已建好安装锁：认出通道根；锁文件不在、或不在 app/bin 下：什么都不做", async () => {
        const installed = await channel();
        expect(desktopChannelRoot(installed.bun)).toBe(installed.root);
        const unlocked = await channel({installLock: false});
        expect(desktopChannelRoot(unlocked.bun)).toBeNull();
        expect(desktopChannelRoot(join(installed.root, "elsewhere", "bun"))).toBeNull();
        expect(desktopChannelRoot(join(installed.root, "app", "bun"))).toBeNull();
        // npm 或 bun 全局装的 `nbook` 用户自己的 Bun（~/.bun/bin/bun）：上一级不叫 app。
        expect(desktopChannelRoot(join(tmp, ".bun", "bin", "bun"))).toBeNull();
    });

    it("不满足判据时不碰锁文件：安装锁不在时不建任何一把", async () => {
        const unlocked = await channel({installLock: false});
        expect(await registerInstallUse(unlocked.bun)).toEqual({kind: "not-desktop"});
        expect(await readdir(unlocked.root)).toEqual(["app"]);
    });
});

describe("命令行取两把共享锁", () => {
    it("取到两把共享锁并持到进程退出：别的进程取不到独占，共享照常取到；放不放由进程结束决定", async () => {
        const installed = await channel();
        expect(await registerInstallUse(installed.bun)).toEqual({kind: "registered"});
        // 这个测试进程就是持有者：不论哪一把，别的进程要独占都被挡住，要共享（别的壳、别的 nbook）不受影响。
        expect((await holder(installed.root, "exclusive", "install")).held).toBe(false);
        expect((await holder(installed.root, "exclusive", "cli-use")).held).toBe(false);
        const other = await holder(installed.root, "shared", "install");
        expect(other.held).toBe(true);
        await other.release();
    });

    it("壳持安装锁的独占（正在换上）：updating，已取到的 cli-use 放掉", async () => {
        const installed = await channel();
        const shell = await holder(installed.root, "exclusive", "install");
        expect(shell.held).toBe(true);
        expect(await registerInstallUse(installed.bun)).toEqual({kind: "updating"});
        await shell.release();
        // 壳放手之后 cli-use 上没有残留的共享锁：独占能取到。
        const probe = await holder(installed.root, "exclusive", "cli-use");
        expect(probe.held).toBe(true);
    });

    it("壳持 cli-use 的独占（正在探测）：updating，不留任何一把锁", async () => {
        const installed = await channel();
        const shell = await holder(installed.root, "exclusive", "cli-use");
        expect(shell.held).toBe(true);
        expect(await registerInstallUse(installed.bun)).toEqual({kind: "updating"});
        await shell.release();
        expect((await holder(installed.root, "exclusive", "install")).held).toBe(true);
    });

    it("锁文件打不开（cli-use 的位置是个目录）：lock-failed，不是 updating；安装锁没有被占着", async () => {
        const installed = await channel();
        await mkdir(join(installed.root, CLI_USE_LOCK_FILE));
        const outcome = await registerInstallUse(installed.bun);
        expect(outcome.kind).toBe("lock-failed");
        expect((await holder(installed.root, "exclusive", "install")).held).toBe(true);
    });
});

describe("真实的 nbook 进程", () => {
    it("壳持安装锁的独占：以 1 退出、码 desktop-updating，没有结果之外的输出，两把锁都没留下", async () => {
        const installed = await channel();
        const shell = await holder(installed.root, "exclusive", "install");
        expect(shell.held).toBe(true);
        const run = await runStatus(installed.bun, join(tmp, "state-updating"));
        expect(run.exit).toBe(1);
        expect(run.result).toMatchObject({ok: false, code: "desktop-updating"});
        await shell.release();
        expect((await holder(installed.root, "exclusive", "cli-use")).held).toBe(true);
    });

    it("壳在探测 cli-use 的独占：同样以 desktop-updating 退出，安装锁没被占着", async () => {
        const installed = await channel();
        const shell = await holder(installed.root, "exclusive", "cli-use");
        expect(shell.held).toBe(true);
        const run = await runStatus(installed.bun, join(tmp, "state-probing"));
        expect(run.exit).toBe(1);
        expect(run.result).toMatchObject({ok: false, code: "desktop-updating"});
        await shell.release();
        expect((await holder(installed.root, "exclusive", "install")).held).toBe(true);
    });

    it("没人持锁：照常运行，命令结束后两把锁都放了", async () => {
        const installed = await channel();
        const run = await runStatus(installed.bun, join(tmp, "state-free"));
        expect(run.exit).toBe(0);
        expect(run.result).toMatchObject({ok: true, running: false});
        expect(run.result.warnings).toBeUndefined();
        expect((await holder(installed.root, "exclusive", "install")).held).toBe(true);
    });

    it("锁文件打不开：照常运行，标准错误有警告，--json 的 warnings 带 install-lock-failed", async () => {
        const installed = await channel();
        await mkdir(join(installed.root, CLI_USE_LOCK_FILE));
        const run = await runStatus(installed.bun, join(tmp, "state-lock-failed"));
        expect(run.exit).toBe(0);
        expect(run.result).toMatchObject({ok: true, running: false, warnings: [{code: "install-lock-failed"}]});
        expect(run.stderr).toContain("警告");
    });

    it("不是桌面安装自带的 Bun（npm 装的 nbook）：即使通道根的锁被占着也不受影响，不建锁文件", async () => {
        const installed = await channel({installLock: false});
        // 通道根里没有壳建好的安装锁：判据不成立，同一个 Bun 照常运行且不碰锁。
        const run = await runStatus(installed.bun, join(tmp, "state-npm"));
        expect(run.exit).toBe(0);
        expect(run.result).toMatchObject({ok: true, running: false});
        expect(await readdir(installed.root)).toEqual(["app"]);
    });
});
