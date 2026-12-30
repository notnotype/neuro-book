/**
 * Node / Bun 测试运行器共用的重任务锁客户端（docs/testing/README.md 的“重任务锁”）。
 *
 * 与 `scripts/cli/heavy.ts` 及 `~/.agents/bin/heavy` 共用同一目录（`<AgentTempRoot>/heavy-lock/`）的 `slot-<i>.lock`
 * 与 `slot-<i>.json`。由轻量 Bun 持锁子进程（`heavy-lock-holder.ts`）持有 OS 级文件锁：
 * - 外层已持有槽（`NBOOK_HEAVY_HELD=1`）时直接跳过，避免嵌套死锁；
 * - 本进程抢到槽后为自身环境写入 `NBOOK_HEAVY_HELD=1`（释放时恢复），使测试 worker 与子命令不重复占槽；
 * - 宿主进程被 `SIGKILL` 时管道写端立即关闭，持锁子进程随即清理并退出，锁立刻释放。
 */

import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";
import {isCiEnvironment} from "@notnotype/neuro-book-test-support/runner-limits";

export const HEAVY_SLOTS_ENV = "NBOOK_HEAVY_SLOTS";
export const HEAVY_HELD_ENV = "NBOOK_HEAVY_HELD";
export const DEFAULT_HEAVY_SLOTS = 2;

// 占槽时才算：Vitest 的 DOM 环境也会加载本模块（setupFiles），那里 `import.meta.url` 被 Vite 换成 http 地址，加载时就转会抛错。
const holderScript = (): string => fileURLToPath(new URL("./heavy-lock-holder.ts", import.meta.url));
const LINE_LOCATION_PATTERN = /(?::\d+){1,2}$/u;
const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:[\\/]/u;

/** 持有的重任务槽句柄；测试结束后调用 `release()` 放槽。 */
export interface HeavySlot {
    readonly slot: number;
    release(): Promise<void>;
}

export interface AcquireHeavySlotOptions {
    readonly label: string;
    readonly env?: NodeJS.ProcessEnv;
    /** 覆盖锁目录；默认 `<AgentTempRoot>/heavy-lock`。 */
    readonly directory?: string;
    /** 写入展示文件 `slot-<i>.json` 的 pid；默认当前进程 pid。 */
    readonly ownerPid?: number;
}

export interface VitestHeavySkipInput {
    readonly watch?: boolean;
    readonly ui?: boolean;
    readonly testNamePattern?: RegExp | string;
    readonly argv?: readonly string[];
    readonly env?: NodeJS.ProcessEnv;
}

export interface PlaywrightHeavySkipInput {
    readonly argv?: readonly string[];
    readonly env?: NodeJS.ProcessEnv;
}

/**
 * 解析当前生效的重任务槽数：`NBOOK_HEAVY_SLOTS` 显式设置时优先（须为非负整数，`0` 表示不限）；
 * 未设置时 CI 环境返回 `0`（不排队、零开销），本机返回缺省 `2`。
 */
export function resolveHeavySlots(env: NodeJS.ProcessEnv = process.env): number {
    const raw = env[HEAVY_SLOTS_ENV]?.trim();
    if (raw !== undefined && raw !== "") {
        if (!/^\d+$/u.test(raw)) {
            throw new Error(`${HEAVY_SLOTS_ENV} must be a non-negative integer; received: ${raw}`);
        }
        return Number(raw);
    }
    return isCiEnvironment(env) ? 0 : DEFAULT_HEAVY_SLOTS;
}

function isTruthyFlag(value: string | undefined): boolean {
    const normalized = value?.trim().toLowerCase();
    return normalized !== undefined && normalized !== "" && normalized !== "0" && normalized !== "false";
}

function hasLineLocation(argument: string): boolean {
    const candidate = WINDOWS_DRIVE_PREFIX.test(argument) ? argument.slice(2) : argument;
    return LINE_LOCATION_PATTERN.test(candidate);
}

const VITEST_OPTIONS_WITH_VALUE = new Set([
    "-c",
    "--config",
    "-r",
    "--root",
    "--dir",
    "--mode",
    "--environment",
    "--pool",
    "--maxWorkers",
    "--max-workers",
    "--minWorkers",
    "--min-workers",
    "--reporter",
    "--reporters",
    "--outputFile",
    "--output-file",
    "--project",
    "--shard",
    "--sequence",
    "--testTimeout",
    "--hookTimeout",
    "--bail",
    "--retry",
    "--changed",
    "-t",
    "--testNamePattern",
    "--test-name-pattern",
]);

/**
 * 判断本次 Vitest 运行是否应跳过重任务锁：
 * 监听/UI 模式、IDE 扩展或单用例过滤（`-t`/`--testNamePattern`、`file:line`）不占槽；
 * 整包或整文件 `vitest run` 占槽。
 */
export function shouldSkipVitestHeavySlot(input: VitestHeavySkipInput): boolean {
    if (input.watch === true || input.ui === true) return true;
    if (input.testNamePattern !== undefined) return true;
    const env = input.env ?? process.env;
    if (isTruthyFlag(env.VITEST_VSCODE)) return true;

    const args = input.argv ?? [];
    let seenPositional = false;
    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index] as string;
        if (argument === "--ui" || argument === "--watch" || argument === "-w") return true;
        if (argument === "-t" || argument === "--testNamePattern" || argument === "--test-name-pattern") return true;
        if (argument.startsWith("--testNamePattern=") || argument.startsWith("--test-name-pattern=")) return true;
        if (argument.startsWith("--watch=") && !argument.endsWith("=false") && !argument.endsWith("=0")) return true;
        if (argument.startsWith("-")) {
            const name = argument.split("=", 1)[0] as string;
            if (VITEST_OPTIONS_WITH_VALUE.has(name) && !argument.includes("=")) index += 1;
            continue;
        }
        // 只把第一个位置参数等于 "list" 当作 `vitest list` 子命令；`vitest run list` 是按文件名过滤，不能跳过。
        if (!seenPositional && argument === "list") return true;
        seenPositional = true;
        if (hasLineLocation(argument)) return true;
    }
    return false;
}

const PLAYWRIGHT_OPTIONS_WITH_VALUE = new Set([
    "-c",
    "--config",
    "--reporter",
    "--project",
    "-j",
    "--workers",
    "--timeout",
    "--retries",
    "--repeat-each",
    "--output",
    "--trace",
    "--max-failures",
    "--global-timeout",
    "--shard",
    "--tsconfig",
    "--grep-invert",
    "-gv",
    "-g",
    "--grep",
    "--update-snapshots",
    "-u",
    "--ignore-snapshots-from",
    "--pass-with-no-tests-from",
    "--ui-host",
    "--ui-port",
]);

const PLAYWRIGHT_SKIP_FLAGS = new Set(["--list", "--ui", "--ui-host", "--ui-port", "--debug", "--watch", "-g", "--grep"]);

/**
 * 判断本次 Playwright 运行是否应跳过重任务锁：
 * VS Code 扩展启动的常驻 `playwright test-server`、列表/UI/调试/监听模式、VS Code 复用上下文模式、
 * 显式 `-g`/`--grep` 或 `file:line` 单用例定位不占槽；整文件或整包 `playwright test` 占槽。
 */
export function shouldSkipPlaywrightHeavySlot(input: PlaywrightHeavySkipInput): boolean {
    const env = input.env ?? process.env;
    if (isTruthyFlag(env.PWDEBUG) || env.PW_TEST_REUSE_CONTEXT === "1") return true;

    const argv = input.argv ?? [];
    // `playwright test-server` 是 IDE 扩展拉起的常驻服务：空闲时不会调 teardown，占槽会把槽长期锁死。
    const subcommandStart = argv.length >= 2 && !argv[0]?.startsWith("-") && !argv[1]?.startsWith("-") ? 2 : 0;
    const firstSubcommand = argv.slice(subcommandStart).find((argument) => !argument.startsWith("-"));
    if (firstSubcommand === "test-server") return true;

    const testIndex = argv.indexOf("test", subcommandStart);
    const args = testIndex >= 0 ? argv.slice(testIndex + 1) : argv.slice(subcommandStart);
    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index] as string;
        if (argument.startsWith("-")) {
            const name = argument.split("=", 1)[0] as string;
            if (PLAYWRIGHT_SKIP_FLAGS.has(name)) return true;
            if (PLAYWRIGHT_OPTIONS_WITH_VALUE.has(name) && !argument.includes("=")) index += 1;
            continue;
        }
        if (hasLineLocation(argument)) return true;
    }
    return false;
}

/**
 * 抢占一个重任务槽。外层已占槽（`NBOOK_HEAVY_HELD=1`）或槽数为 `0`（含 CI 缺省）时返回 `null`。
 * 抢不到槽会等待并在标准错误打印当前占槽者；抢到后在本进程标记 `NBOOK_HEAVY_HELD=1`，放槽时恢复。
 */
export async function acquireHeavySlot(options: AcquireHeavySlotOptions): Promise<HeavySlot | null> {
    const env = options.env ?? process.env;
    if (env[HEAVY_HELD_ENV] === "1") return null;
    const slots = resolveHeavySlots(env);
    if (slots === 0) return null;

    const directory = options.directory ?? resolve(resolveAgentTempRoot(env), "heavy-lock");
    mkdirSync(directory, {recursive: true});
    const ownerPid = options.ownerPid ?? process.pid;

    const child = spawn("bun", ["--no-env-file", holderScript(), directory, String(slots), options.label, String(ownerPid)], {
        env,
        stdio: ["pipe", "pipe", "inherit"],
    });

    const exited = new Promise<{code: number | null; signal: NodeJS.Signals | null}>((resolveExit) => {
        child.once("close", (code, signal) => resolveExit({code, signal}));
    });

    const slot = await new Promise<number>((resolveSlot, rejectSlot) => {
        let buffer = "";
        let settled = false;
        const finishError = (error: Error): void => {
            if (settled) return;
            settled = true;
            rejectSlot(error);
        };
        child.once("error", (error) => {
            const hint =
                typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"
                    ? " (ensure `bun` is in PATH, or set NBOOK_HEAVY_SLOTS=0 to bypass the heavy-lock queue)"
                    : ` (set ${HEAVY_SLOTS_ENV}=0 to bypass the heavy-lock queue)`;
            finishError(new Error(`failed to start heavy-lock holder via bun: ${error.message}${hint}`, {cause: error}));
        });
        child.stdout.on("data", (chunk: Buffer) => {
            if (settled) return;
            buffer += chunk.toString("utf8");
            const newline = buffer.indexOf("\n");
            if (newline < 0) return;
            const line = buffer.slice(0, newline).trim();
            const match = /^acquired (\d+)$/u.exec(line);
            if (!match) {
                child.stdin.end();
                finishError(new Error(`unexpected heavy-lock holder response: ${line}`));
                return;
            }
            settled = true;
            resolveSlot(Number(match[1]));
        });
        child.once("close", (code, signal) => {
            finishError(
                new Error(
                    `heavy-lock holder exited before acquiring a slot (code=${String(code)}, signal=${String(signal)})`,
                ),
            );
        });
    });

    const mutateCurrentEnv = options.env === undefined || options.env === process.env;
    const previousHeld = mutateCurrentEnv ? process.env[HEAVY_HELD_ENV] : undefined;
    if (mutateCurrentEnv) process.env[HEAVY_HELD_ENV] = "1";

    let released = false;
    return {
        slot,
        async release(): Promise<void> {
            if (released) return;
            released = true;
            if (mutateCurrentEnv) {
                if (previousHeld === undefined) delete process.env[HEAVY_HELD_ENV];
                else process.env[HEAVY_HELD_ENV] = previousHeld;
            }
            child.stdin.end();
            // 正常情况下子进程收到 stdin EOF 后几毫秒内退出；超时时兜底 SIGTERM。
            let timer: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<void>((resolveTimeout) => {
                timer = setTimeout(() => {
                    child.kill("SIGTERM");
                    resolveTimeout();
                }, 5_000);
                timer.unref();
            });
            await Promise.race([exited, timeout]);
            if (timer !== undefined) clearTimeout(timer);
        },
    };
}
