import {spawn, type ChildProcess} from "node:child_process";
import {rm} from "node:fs/promises";
import {fileURLToPath} from "node:url";

import {afterEach, beforeEach, describe, expect, it} from "vitest";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

// 真实子进程、真实的 nb-flock：槽文件放在每个用例自己的临时根里（经 TMPDIR 指过去），不碰开发者本机的真实槽。
// 被包住的命令是 `bun -e` 的小脚本；“占着槽”靠读标准输入直到 EOF，测试结束标准输入就放它走，不按时长等。
const HEAVY = fileURLToPath(new URL("./heavy.ts", import.meta.url));
const HOLD = "console.log('started ' + process.argv[1]); await Bun.stdin.text(); console.log('finished ' + process.argv[1]);";
// 慢机器上冷启动 bun 加载 nb-flock 可能要几秒。
const SLOW = {timeoutMs: 30_000, intervalMs: 20};

type Run = {
    readonly child: ChildProcess;
    readonly pid: number;
    stdout(): string;
    stderr(): string;
    /** 关掉标准输入：占着槽的命令读到 EOF 就结束。 */
    endInput(): void;
    exited: Promise<{code: number | null; signal: NodeJS.Signals | null}>;
};

let tmpRoot = "";
const runs: Run[] = [];

beforeEach(async () => {
    tmpRoot = await createTestTmpRoot("heavy-lock", "scripts/cli/heavy.test.ts");
});

afterEach(async () => {
    for (const run of runs.splice(0)) {
        run.endInput();
        run.child.kill("SIGKILL");
        await run.exited;
    }
    await rm(tmpRoot, {recursive: true, force: true});
});

/** 起一次 `heavy.ts`。环境只给明确列出的变量；`env` 里值为 undefined 的键不传。 */
function heavy(args: readonly string[], env: Record<string, string | undefined> = {}): Run {
    const child = spawn("bun", ["--no-env-file", HEAVY, ...args], {
        env: {PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? tmpRoot, TMPDIR: tmpRoot, ...Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined))},
        stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => void (stdout += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => void (stderr += chunk.toString()));
    const exited = new Promise<{code: number | null; signal: NodeJS.Signals | null}>((resolve) => child.once("close", (code, signal) => resolve({code, signal})));
    const run: Run = {child, pid: child.pid as number, stdout: () => stdout, stderr: () => stderr, endInput: () => child.stdin?.end(), exited};
    runs.push(run);
    return run;
}

/** 占着槽直到标准输入结束的命令。 */
function hold(name: string, extra: readonly string[] = [], env: Record<string, string | undefined> = {}): Run {
    return heavy(["--label", name, ...extra, "--", "bun", "-e", HOLD, name], env);
}

async function started(run: Run, name: string): Promise<void> {
    await waitUntil(`${name} 开跑`, () => run.stdout().includes(`started ${name}`), SLOW);
}

describe("heavy 重任务锁", () => {
    it("两个槽被占满时第三个命令等到有人结束才开跑，并在标准错误里写出谁占着", async () => {
        const first = hold("first");
        const second = hold("second");
        await started(first, "first");
        await started(second, "second");

        const third = hold("third");
        const notice = await waitUntil("第三个命令写出等待提示", () => third.stderr().split("\n").find((line) => line.includes("等重任务槽")), SLOW);
        expect(notice).toContain("third");
        expect(notice).toContain(`first（pid ${String(first.pid)}）`);
        expect(notice).toContain(`second（pid ${String(second.pid)}）`);
        // 提示已经写出，说明它抢了一圈没抢到；此时命令没有跑。
        expect(third.stdout()).toBe("");

        first.endInput();
        await started(third, "third");
        expect(second.stdout()).not.toContain("finished");
        third.endInput();
        expect(await third.exited).toEqual({code: 0, signal: null});
    });

    it("持有者被 SIGKILL 后槽由系统放掉，等着的命令接着跑", async () => {
        const first = hold("first");
        const second = hold("second");
        await started(first, "first");
        await started(second, "second");
        const third = hold("third");
        await waitUntil("第三个命令写出等待提示", () => third.stderr().includes("等重任务槽"), SLOW);

        first.child.kill("SIGKILL");
        expect((await first.exited).signal).toBe("SIGKILL");
        await started(third, "third");
    });

    it("命令的退出码原样转发，被信号终止时按 128 加信号号退出", async () => {
        const failing = heavy(["--", "bun", "-e", "process.exit(7)"]);
        expect(await failing.exited).toEqual({code: 7, signal: null});

        const killed = heavy(["--", "bun", "-e", "process.kill(process.pid, 'SIGTERM'); await Bun.stdin.text();"]);
        expect(await killed.exited).toEqual({code: 143, signal: null});
    });

    it("命令继承标准输入输出：标准输出与标准错误各走各的", async () => {
        const run = heavy(["--", "bun", "-e", "console.log('to-out ' + await Bun.stdin.text()); console.error('to-err');"]);
        run.child.stdin?.end("from-in");
        expect(await run.exited).toEqual({code: 0, signal: null});
        expect(run.stdout()).toBe("to-out from-in\n");
        expect(run.stderr()).toBe("to-err\n");
    });

    it("没有命令或命令不存在时以非零退出并说明原因", async () => {
        const none = heavy(["--label", "x"]);
        expect((await none.exited).code).toBe(2);
        expect(none.stderr()).toContain("用法");

        const missing = heavy(["--", "nbook-heavy-no-such-command"]);
        expect((await missing.exited).code).toBe(127);
        expect(missing.stderr()).toContain("nbook-heavy-no-such-command");
    });

    it("嵌套调用不死锁：持有槽的命令里再调 heavy，里层直接运行", async () => {
        // 只有一个槽：里层若还去抢，就会等外层一辈子。
        const outer = heavy(["--slots", "1", "--", "bun", "--no-env-file", HEAVY, "--slots", "1", "--", "bun", "-e", "console.log('inner ran')"]);
        expect(await outer.exited).toEqual({code: 0, signal: null});
        expect(outer.stdout()).toBe("inner ran\n");
    });

    it("NBOOK_HEAVY_HELD=1 时不抢槽，槽被占满也直接运行", async () => {
        const only = hold("only", ["--slots", "1"]);
        await started(only, "only");

        const bypass = heavy(["--slots", "1", "--", "bun", "-e", "console.log('ran')"], {NBOOK_HEAVY_HELD: "1"});
        expect(await bypass.exited).toEqual({code: 0, signal: null});
        expect(bypass.stdout()).toBe("ran\n");
    });

    it("槽数：缺省 2，环境变量 NBOOK_HEAVY_SLOTS 可改，--slots 优先，0 表示不限", async () => {
        const one = hold("one", [], {NBOOK_HEAVY_SLOTS: "1"});
        await started(one, "one");

        // 环境变量说只有 1 个槽：第二个要等。
        const waiting = hold("waiting", [], {NBOOK_HEAVY_SLOTS: "1"});
        await waitUntil("第二个命令写出等待提示", () => waiting.stderr().includes("等重任务槽"), SLOW);
        expect(waiting.stdout()).toBe("");

        // --slots 2 盖过环境变量，第二个槽空着。
        const flagged = hold("flagged", ["--slots", "2"], {NBOOK_HEAVY_SLOTS: "1"});
        await started(flagged, "flagged");

        // 0 不限。
        const unlimited = hold("unlimited", [], {NBOOK_HEAVY_SLOTS: "0"});
        await started(unlimited, "unlimited");
    });

    it("槽数写错时拒绝运行", async () => {
        const run = heavy(["--slots", "many", "--", "bun", "-e", "console.log('ran')"]);
        expect((await run.exited).code).toBe(2);
        expect(run.stdout()).toBe("");
        expect(run.stderr()).toContain("--slots");

        const fromEnvironment = heavy(["--", "bun", "-e", "console.log('ran')"], {NBOOK_HEAVY_SLOTS: "-1"});
        expect((await fromEnvironment.exited).code).toBe(2);
        expect(fromEnvironment.stderr()).toContain("NBOOK_HEAVY_SLOTS");
    });
});
