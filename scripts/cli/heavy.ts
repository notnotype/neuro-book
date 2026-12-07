#!/usr/bin/env bun
/**
 * 重任务锁：`bun scripts/cli/heavy.ts [--label <名字>] [--slots <N>] -- <命令 参数…>`。
 *
 * 本机几个会话常同时跑类型检查、构建、e2e 与整批测试，每个 tsc 或 vue-tsc 程序约 2.5 GB，叠起来负载到 20 以上，
 * 用例因超时误报。这里在系统临时根下放 N 个槽文件（缺省 2），重命令先抢到任意一个槽才开跑，抢不到就等。
 * 规则与已知限制见 docs/testing/README.md 的“重任务锁”。
 *
 * 实现上要守住的几点：
 * - 槽是 nb-flock 的进程级文件锁：持有者进程怎么结束，系统都会放锁，所以不判旧、不按 pid 回收。
 *   槽旁边的 `slot-<i>.json` 只给等待者展示谁占着（标签、pid、开始时间），不参与任何判断。展示文件与锁文件分开：
 *   Windows 的 LockFileEx 锁着第一个字节，别的句柄读不了锁文件。
 * - 锁由本进程持有，不传给被包住的命令：本进程被 SIGKILL 时槽立刻放掉，而命令（孤儿）还会继续跑到结束，这段时间
 *   它不占槽。这是已知限制，换来的是不会因孤儿而让槽永久丢失。
 * - 子进程环境里带 `NBOOK_HEAVY_HELD=1`：命令里再调 heavy（例如包脚本里包着的 typecheck）时直接运行，否则外层占着
 *   槽等里层、里层等外层的槽，槽数小时就死锁。
 */
import {spawn} from "node:child_process";
import {constants} from "node:os";
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {tryLock, type FileLock} from "@notnotype/nb-flock";
import {resolveAgentScratchPath} from "@notnotype/neuro-book-test-support/paths";

const DEFAULT_SLOTS = 2;
const POLL_MS = 1_000;
const NOTICE_INTERVAL_MS = 30_000;
const USAGE = "用法：bun scripts/cli/heavy.ts [--label <名字>] [--slots <N>] -- <命令 参数…>";

type HeavyArguments = {readonly label: string; readonly slots: number; readonly command: readonly string[]};

/** 槽文件里展示用的持有者信息。 */
type HolderInfo = {readonly label: string; readonly pid: number; readonly startedAt: string};

function fail(message: string, code = 2): never {
    console.error(message);
    process.exit(code);
}

function parseSlots(text: string, source: string): number {
    if (!/^\d+$/u.test(text)) fail(`${source} 要是不小于 0 的整数，收到 ${text}`);
    return Number(text);
}

/**
 * 解析参数。命令从 `--` 之后开始；`bun heavy.ts -- 命令` 会被 Bun 自己吃掉紧跟脚本名的 `--`（实测 Bun 1.4.4），
 * 所以第一个不是 `--label`、`--slots` 的参数也当作命令的开头，两种写法等价。
 */
function parseArguments(argv: readonly string[], env: NodeJS.ProcessEnv): HeavyArguments {
    let label: string | undefined;
    let slots: number | undefined;
    let index = 0;
    for (; index < argv.length; index += 2) {
        const option = argv[index];
        if (option !== "--label" && option !== "--slots") break;
        const value = argv[index + 1];
        if (value === undefined || value === "--") fail(`${option} 缺少值\n${USAGE}`);
        if (option === "--label") label = value;
        else slots = parseSlots(value, "--slots");
    }
    const command = argv.slice(argv[index] === "--" ? index + 1 : index);
    if (command.length === 0) fail(USAGE);
    const fromEnvironment = env.NBOOK_HEAVY_SLOTS;
    return {
        label: label ?? command.join(" ").slice(0, 80),
        slots: slots ?? (fromEnvironment !== undefined && fromEnvironment !== "" ? parseSlots(fromEnvironment, "NBOOK_HEAVY_SLOTS") : DEFAULT_SLOTS),
        command,
    };
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function readHolder(directory: string, slot: number): string {
    try {
        const info = JSON.parse(readFileSync(join(directory, `slot-${String(slot)}.json`), "utf8")) as HolderInfo;
        return `${info.label}（pid ${String(info.pid)}）`;
    } catch {
        // 刚抢到的持有者还没写完展示文件，或文件被删：只影响提示，不影响抢槽。
        return "未知";
    }
}

/** 轮流尝试每个槽，抢不到就每秒重试；第一次抢不到立刻写提示，之后每 30 秒一次。 */
async function acquireSlot(directory: string, slots: number, label: string): Promise<{lock: FileLock; slot: number}> {
    let lastNotice = Number.NEGATIVE_INFINITY;
    for (;;) {
        for (let slot = 0; slot < slots; slot += 1) {
            const lock = tryLock(join(directory, `slot-${String(slot)}.lock`));
            if (lock !== null) return {lock, slot};
        }
        const now = Date.now();
        if (now - lastNotice >= NOTICE_INTERVAL_MS) {
            lastNotice = now;
            const holders = Array.from({length: slots}, (_, slot) => readHolder(directory, slot));
            console.error(`等重任务槽：${label}，占着的：${holders.join("、")}`);
        }
        await sleep(POLL_MS);
    }
}

/** 先写临时文件再改名，读的一方看不到写了一半的内容。 */
function publishHolder(directory: string, slot: number, info: HolderInfo): void {
    const target = join(directory, `slot-${String(slot)}.json`);
    const temporary = `${target}.${String(process.pid)}.tmp`;
    writeFileSync(temporary, JSON.stringify(info));
    renameSync(temporary, target);
}

/** 运行命令，继承标准输入输出；转发收到的终止信号；返回要用的退出码。 */
function runCommand(command: readonly string[]): Promise<number> {
    return new Promise((resolve) => {
        const child = spawn(command[0] as string, command.slice(1), {stdio: "inherit", env: {...process.env, NBOOK_HEAVY_HELD: "1"}});
        const forward = (signal: NodeJS.Signals): void => void child.kill(signal);
        const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
        for (const signal of signals) process.on(signal, forward);
        let settled = false;
        const settle = (code: number): void => {
            if (settled) return;
            settled = true;
            for (const signal of signals) process.off(signal, forward);
            resolve(code);
        };
        child.once("error", (error) => {
            console.error(`无法启动 ${command[0] as string}：${error.message}`);
            settle(127);
        });
        child.once("close", (code, signal) => settle(code ?? 128 + (signal === null ? 0 : (constants.signals[signal] ?? 0))));
    });
}

if (import.meta.main) {
    const {label, slots, command} = parseArguments(process.argv.slice(2), process.env);
    if (slots === 0 || process.env.NBOOK_HEAVY_HELD === "1") {
        process.exitCode = await runCommand(command);
    } else {
        const directory = resolveAgentScratchPath("heavy-lock");
        mkdirSync(directory, {recursive: true});
        const {lock, slot} = await acquireSlot(directory, slots, label);
        try {
            publishHolder(directory, slot, {label, pid: process.pid, startedAt: new Date().toISOString()});
            process.exitCode = await runCommand(command);
        } finally {
            // 先删展示文件再放锁：放锁后的等待者不会读到已结束的持有者。
            rmSync(join(directory, `slot-${String(slot)}.json`), {force: true});
            lock.release();
        }
    }
}
