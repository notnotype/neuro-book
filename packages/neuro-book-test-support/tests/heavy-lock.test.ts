import {spawn, type ChildProcess} from "node:child_process";
import {rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {afterEach, beforeEach, describe, expect, it} from "vitest";

import {
    resolveHeavySlots,
    shouldSkipPlaywrightHeavySlot,
    shouldSkipVitestHeavySlot,
} from "../src/heavy-lock";
import {createTestTmpRoot} from "../src/tmp";
import {waitUntil} from "../src/wait";

// 真实 Node / Bun 子进程、真实文件锁：锁目录通过 TMPDIR 隔离在每个用例自己的临时根里，不碰本机真实槽。
// 占槽进程拿到槽后输出标记并阻塞读 stdin 直到 EOF，测试关闭 stdin 即优雅放槽，不按固定时长等。
const HEAVY_LOCK_MODULE = fileURLToPath(new URL("../src/heavy-lock.ts", import.meta.url));
const VITEST_MODULE = fileURLToPath(new URL("../src/vitest.ts", import.meta.url));
const PLAYWRIGHT_MODULE = fileURLToPath(new URL("../src/playwright.ts", import.meta.url));
const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const REPO_HEAVY_CLI = resolve(REPO_ROOT, "scripts/cli/heavy.ts");
const TSX_IMPORT = resolve(REPO_ROOT, "node_modules/tsx/dist/esm/index.mjs");
const VITEST_BIN = resolve(REPO_ROOT, "node_modules/vitest/vitest.mjs");
const PLAYWRIGHT_BIN = resolve(REPO_ROOT, "node_modules/playwright/cli.js");

const SLOW = {timeoutMs: 30_000, intervalMs: 25};

type Run = {
    readonly child: ChildProcess;
    readonly pid: number;
    stdout(): string;
    stderr(): string;
    endInput(): void;
    exited: Promise<{code: number | null; signal: NodeJS.Signals | null}>;
};

let tmpRoot = "";
const runs: Run[] = [];

beforeEach(async () => {
    tmpRoot = await createTestTmpRoot("heavy-lock-support", "packages/neuro-book-test-support/tests/heavy-lock.test.ts");
});

afterEach(async () => {
    for (const run of runs.splice(0)) {
        run.endInput();
        run.child.kill("SIGKILL");
        await run.exited;
    }
    await rm(tmpRoot, {recursive: true, force: true});
});

function baseEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
    const clean: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? tmpRoot,
        TMPDIR: tmpRoot,
        TEMP: tmpRoot,
        TMP: tmpRoot,
    };
    for (const [key, value] of Object.entries(extra)) {
        if (value !== undefined) clean[key] = value;
    }
    return clean;
}

function spawnTracked(command: string, args: readonly string[], env: Record<string, string | undefined> = {}): Run {
    const child = spawn(command, [...args], {
        env: baseEnv(env),
        stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
    });
    const exited = new Promise<{code: number | null; signal: NodeJS.Signals | null}>((resolveExit) => {
        child.once("close", (code, signal) => resolveExit({code, signal}));
    });
    const run: Run = {
        child,
        pid: child.pid as number,
        stdout: () => stdout,
        stderr: () => stderr,
        endInput: () => child.stdin?.end(),
        exited,
    };
    runs.push(run);
    return run;
}

/** 启动一个真实的 Node 进程调用 `acquireHeavySlot`，拿到槽后打印状态并等待 stdin 结束。 */
function holdViaNode(label: string, env: Record<string, string | undefined> = {}): Run {
    const script = `
        import {acquireHeavySlot} from ${JSON.stringify(HEAVY_LOCK_MODULE)};
        const slot = await acquireHeavySlot({label: ${JSON.stringify(label)}});
        console.log(slot === null ? "skipped " + ${JSON.stringify(label)} : "acquired " + ${JSON.stringify(label)} + " held=" + process.env.NBOOK_HEAVY_HELD);
        await new Promise((resolve) => {
            process.stdin.resume();
            process.stdin.once("end", resolve);
        });
        await slot?.release();
        console.log("released " + ${JSON.stringify(label)});
    `;
    return spawnTracked(process.execPath, ["--import", TSX_IMPORT, "--input-type=module", "-e", script], env);
}

/** 启动一个真实的 `scripts/cli/heavy.ts` 进程占槽，直到 stdin 结束。 */
function holdViaHeavyCli(label: string, extraArgs: readonly string[] = [], env: Record<string, string | undefined> = {}): Run {
    const inner = "console.log('started ' + process.argv[1]); await Bun.stdin.text(); console.log('finished ' + process.argv[1]);";
    return spawnTracked("bun", ["--no-env-file", REPO_HEAVY_CLI, "--label", label, ...extraArgs, "--", "bun", "-e", inner, label], env);
}

async function waitAcquired(run: Run, label: string): Promise<void> {
    await waitUntil(`${label} 拿到重任务槽`, () => run.stdout().includes(`acquired ${label}`), SLOW);
}

describe("heavy-lock 跨运行器重任务锁", () => {
    it("同时起三个进程只放两个，第三个等待并说明谁占着，放掉一个后立即补位", async () => {
        const first = holdViaNode("vitest:pkg-a");
        const second = holdViaNode("playwright:pkg-b");
        await waitAcquired(first, "vitest:pkg-a");
        await waitAcquired(second, "playwright:pkg-b");

        // 拿到槽后本进程自动写入 NBOOK_HEAVY_HELD=1。
        expect(first.stdout()).toContain("held=1");
        expect(second.stdout()).toContain("held=1");

        const third = holdViaNode("vitest:pkg-c");
        const notice = await waitUntil(
            "第三个进程写出等待提示",
            () => third.stderr().split("\n").find((line) => line.includes("等重任务槽")),
            SLOW,
        );
        expect(notice).toContain("vitest:pkg-c");
        expect(notice).toContain(`vitest:pkg-a（pid ${String(first.pid)}）`);
        expect(notice).toContain(`playwright:pkg-b（pid ${String(second.pid)}）`);
        expect(third.stdout()).toBe("");

        first.endInput();
        await waitAcquired(third, "vitest:pkg-c");
        expect(second.stdout()).not.toContain("released");

        third.endInput();
        second.endInput();
        expect(await third.exited).toEqual({code: 0, signal: null});
        expect(await second.exited).toEqual({code: 0, signal: null});
    });

    it("与 scripts/cli/heavy.ts 共用同一组槽文件互相算数", async () => {
        const fromCli = holdViaHeavyCli("cli:typecheck");
        await waitUntil("heavy.ts 占槽开始", () => fromCli.stdout().includes("started cli:typecheck"), SLOW);

        const fromNode = holdViaNode("vitest:web");
        await waitAcquired(fromNode, "vitest:web");

        const waiting = holdViaNode("playwright:e2e");
        const notice = await waitUntil(
            "第三个等待者看到 heavy.ts 与 Node 两个持有者",
            () => waiting.stderr().split("\n").find((line) => line.includes("等重任务槽")),
            SLOW,
        );
        expect(notice).toContain(`cli:typecheck（pid ${String(fromCli.pid)}）`);
        expect(notice).toContain(`vitest:web（pid ${String(fromNode.pid)}）`);

        fromCli.endInput();
        await waitAcquired(waiting, "playwright:e2e");
        waiting.endInput();
        fromNode.endInput();
        expect(await waiting.exited).toEqual({code: 0, signal: null});
    });

    it("嵌套调用不死锁：外层已由 heavy 包裹或已持槽时，里层直接通过", async () => {
        // 槽数设为 1：任何二次抢槽都会永久互等死锁。
        const nestedNode = `
            import {acquireHeavySlot} from ${JSON.stringify(HEAVY_LOCK_MODULE)};
            import {spawnSync} from "node:child_process";
            const outer = await acquireHeavySlot({label: "outer-node"});
            if (outer === null) throw new Error("expected outer slot");
            const innerSameProcess = await acquireHeavySlot({label: "inner-same-process"});
            const innerHeavyCli = spawnSync("bun", ["--no-env-file", ${JSON.stringify(REPO_HEAVY_CLI)}, "--slots", "1", "--", "bun", "-e", "console.log('inner-cli-ok')"], {
                env: process.env,
                encoding: "utf8",
            });
            await outer.release();
            console.log(JSON.stringify({
                innerSameProcessNull: innerSameProcess === null,
                innerCliCode: innerHeavyCli.status,
                innerCliOut: innerHeavyCli.stdout.trim(),
                restoredHeld: process.env.NBOOK_HEAVY_HELD ?? null,
            }));
        `;
        const run = spawnTracked(process.execPath, ["--import", TSX_IMPORT, "--input-type=module", "-e", nestedNode], {NBOOK_HEAVY_SLOTS: "1"});
        expect(await run.exited).toEqual({code: 0, signal: null});
        expect(JSON.parse(run.stdout().trim())).toEqual({
            innerSameProcessNull: true,
            innerCliCode: 0,
            innerCliOut: "inner-cli-ok",
            restoredHeld: null,
        });

        // 外层经 heavy.ts 占满唯一槽，里层直接跑 Vitest setup 与 Playwright globalSetup 均不死锁。
        const innerRunners = `
            import {setup, teardown} from ${JSON.stringify(VITEST_MODULE)};
            import pwGlobalSetup from ${JSON.stringify(PLAYWRIGHT_MODULE)};
            await setup({config: {root: "/tmp/pkg-a"}, vitest: {config: {watch: false, ui: false}}});
            await teardown();
            const pwTeardown = await pwGlobalSetup({configFile: "/tmp/pkg-a/e2e/playwright.config.ts"});
            await pwTeardown();
            console.log("nested-runners-ok");
        `;
        const wrapped = spawnTracked(
            "bun",
            ["--no-env-file", REPO_HEAVY_CLI, "--slots", "1", "--", process.execPath, "--import", TSX_IMPORT, "--input-type=module", "-e", innerRunners],
            {NBOOK_HEAVY_SLOTS: "1"},
        );
        expect(await wrapped.exited).toEqual({code: 0, signal: null});
        expect(wrapped.stdout().trim()).toBe("nested-runners-ok");
    });

    it.skipIf(process.platform === "win32")("持有槽的 Node 进程被 SIGKILL 后锁立即释放，等待者接着开跑", async () => {
        const first = holdViaNode("vitest:killed");
        const second = holdViaNode("vitest:steady");
        await waitAcquired(first, "vitest:killed");
        await waitAcquired(second, "vitest:steady");

        const third = holdViaNode("playwright:after-kill");
        await waitUntil("第三个进程进入等待", () => third.stderr().includes("等重任务槽"), SLOW);
        expect(third.stdout()).toBe("");

        first.child.kill("SIGKILL");
        expect((await first.exited).signal).toBe("SIGKILL");

        await waitAcquired(third, "playwright:after-kill");
        third.endInput();
        second.endInput();
        expect(await third.exited).toEqual({code: 0, signal: null});
    });

    it("CI 环境默认不占槽、不被已有槽位阻塞；显式 NBOOK_HEAVY_SLOTS 仍可覆盖", async () => {
        expect(resolveHeavySlots({})).toBe(2);
        expect(resolveHeavySlots({CI: "true"})).toBe(0);
        expect(resolveHeavySlots({CI: "true", NBOOK_HEAVY_SLOTS: "1"})).toBe(1);
        expect(() => resolveHeavySlots({NBOOK_HEAVY_SLOTS: "-1"})).toThrow(/NBOOK_HEAVY_SLOTS/u);

        const first = holdViaNode("local-1");
        const second = holdViaNode("local-2");
        await waitAcquired(first, "local-1");
        await waitAcquired(second, "local-2");

        // 槽已占满，但 CI=true 时直接跳过重任务锁，立刻通过。
        const ciRun = holdViaNode("ci-vitest", {CI: "true"});
        await waitUntil("CI 进程直接跳过占槽", () => ciRun.stdout().includes("skipped ci-vitest"), SLOW);
        expect(ciRun.stderr()).toBe("");
        ciRun.endInput();
        expect(await ciRun.exited).toEqual({code: 0, signal: null});
    });

    it("监听模式与 IDE 单跑一个用例跳过占槽，整包或整文件直接跑则占槽", async () => {
        // Vitest 判定规则
        expect(shouldSkipVitestHeavySlot({watch: true, argv: []})).toBe(true);
        expect(shouldSkipVitestHeavySlot({ui: true, argv: ["run"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({testNamePattern: /single/u, argv: ["run"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({argv: ["run", "-t", "single"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({argv: ["run", "--testNamePattern=single"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({argv: ["run", "src/a.dom.test.ts:42"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({argv: ["list"]})).toBe(true);
        expect(shouldSkipVitestHeavySlot({argv: ["run"], env: {VITEST_VSCODE: "1"}})).toBe(true);

        expect(shouldSkipVitestHeavySlot({watch: false, ui: false, argv: ["run"], env: {}})).toBe(false);
        expect(shouldSkipVitestHeavySlot({watch: false, ui: false, argv: ["run", "src/a.dom.test.ts"], env: {}})).toBe(false);
        expect(shouldSkipVitestHeavySlot({watch: false, ui: false, argv: ["run", "list"], env: {}})).toBe(false);
        expect(shouldSkipVitestHeavySlot({watch: false, ui: false, argv: ["run", "--watch=false"], env: {}})).toBe(false);

        // Playwright 判定规则
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test-server", "-c", "e2e/playwright.config.ts"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "--list"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "--ui"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "--debug"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "-g", "single"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "--grep=single"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "a.e2e.ts:18"], env: {}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test"], env: {PWDEBUG: "1"}})).toBe(true);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test"], env: {PW_TEST_REUSE_CONTEXT: "1"}})).toBe(true);

        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test"], env: {}})).toBe(false);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "-c", "e2e/playwright.config.ts", "a.e2e.ts"], env: {}})).toBe(false);
        expect(shouldSkipPlaywrightHeavySlot({argv: ["node", "pw", "test", "test-server.e2e.ts"], env: {}})).toBe(false);

        // 真实占满 2 槽时，单用例定位的 Playwright globalSetup 不被卡住。
        const first = holdViaNode("slot-a");
        const second = holdViaNode("slot-b");
        await waitAcquired(first, "slot-a");
        await waitAcquired(second, "slot-b");

        const singleCaseScript = `
            import pwGlobalSetup from ${JSON.stringify(PLAYWRIGHT_MODULE)};
            process.argv = ["node", "playwright", "test", "e2e/sample.e2e.ts:12"];
            const teardown = await pwGlobalSetup({configFile: "/tmp/pkg/e2e/playwright.config.ts"});
            await teardown();
            console.log("single-case-passed");
        `;
        const singleRun = spawnTracked(process.execPath, ["--import", TSX_IMPORT, "--input-type=module", "-e", singleCaseScript]);
        expect(await singleRun.exited).toEqual({code: 0, signal: null});
        expect(singleRun.stdout().trim()).toBe("single-case-passed");
        expect(singleRun.stderr()).toBe("");
    });

    it("直接起的真实 Vitest 进程在槽满时排队等待并在放槽后通过；传 -t 单用例则直接放行", async () => {
        const configPath = join(tmpRoot, "vitest.config.mjs");
        const testPath = join(tmpRoot, "sample.test.mjs");
        await writeFile(
            configPath,
            `export default { test: { root: ${JSON.stringify(tmpRoot)}, include: ["sample.test.mjs"], maxWorkers: 1, globalSetup: [${JSON.stringify(VITEST_MODULE)}], setupFiles: [${JSON.stringify(VITEST_MODULE)}] } };\n`,
        );
        await writeFile(
            testPath,
            `import {it, expect} from "vitest";\nit("one", () => expect(1).toBe(1));\nit("two", () => expect(2).toBe(2));\n`,
        );

        const first = holdViaNode("holder-1");
        const second = holdViaNode("holder-2");
        await waitAcquired(first, "holder-1");
        await waitAcquired(second, "holder-2");

        // 单用例过滤（-t one）不被卡住，立刻跑完。
        const single = spawnTracked(process.execPath, [VITEST_BIN, "run", "--config", configPath, "-t", "one"]);
        expect(await single.exited).toEqual({code: 0, signal: null});
        expect(single.stderr()).not.toContain("等重任务槽");

        // 直接跑整套 vitest run 会排队并写出占槽者，放掉一个槽后立即通过。
        const full = spawnTracked(process.execPath, [VITEST_BIN, "run", "--config", configPath]);
        const notice = await waitUntil(
            "直接起的 Vitest 写出等待提示",
            () => full.stderr().split("\n").find((line) => line.includes("等重任务槽")),
            SLOW,
        );
        expect(notice).toContain(`holder-1（pid ${String(first.pid)}）`);
        expect(notice).toContain(`holder-2（pid ${String(second.pid)}）`);

        first.endInput();
        expect(await full.exited).toEqual({code: 0, signal: null});
        second.endInput();
    }, 60_000);

    it("VS Code 起的真实 playwright test-server 常驻服务不排队、不占槽", async () => {
        const pwConfigPath = join(tmpRoot, "playwright.config.mjs");
        const pwSpecPath = join(tmpRoot, "sample.e2e.mjs");
        await writeFile(
            pwConfigPath,
            `import {playwrightGlobalSetup, playwrightWorkers} from ${JSON.stringify(PLAYWRIGHT_MODULE)};\n`
                + `export default { testDir: ${JSON.stringify(tmpRoot)}, testMatch: "*.e2e.mjs", workers: playwrightWorkers(), globalSetup: playwrightGlobalSetup };\n`,
        );
        await writeFile(
            pwSpecPath,
            `import {test, expect} from "@playwright/test";\ntest("noop", async () => { expect(1).toBe(1); });\n`,
        );

        // 先占满全部 2 个槽。
        const first = holdViaNode("busy-1");
        const second = holdViaNode("busy-2");
        await waitAcquired(first, "busy-1");
        await waitAcquired(second, "busy-2");

        // 启动真实的 playwright test-server，连上 WebSocket 调 runGlobalSetup。
        const server = spawnTracked(process.execPath, [PLAYWRIGHT_BIN, "test-server", "-c", pwConfigPath]);
        const wsUrl = await waitUntil(
            "playwright test-server 输出监听地址",
            () => /Listening on (ws:\/\/\S+)/u.exec(server.stdout())?.[1],
            SLOW,
        );

        const setupResult = await new Promise<{status: string; env: [string, string | null][]}>((resolveSetup, rejectSetup) => {
            const ws = new WebSocket(wsUrl);
            ws.addEventListener("error", (event) => rejectSetup(new Error(`ws error: ${String(event)}`)));
            ws.addEventListener("open", () => {
                ws.send(JSON.stringify({id: 1, method: "runGlobalSetup", params: {}}));
            });
            ws.addEventListener("message", (event) => {
                const payload = JSON.parse(String(event.data)) as {id?: number; result?: {status: string; env: [string, string | null][]}; error?: {message?: string}};
                if (payload.id !== 1) return;
                ws.close();
                if (payload.error) rejectSetup(new Error(payload.error.message ?? "runGlobalSetup failed"));
                else resolveSetup(payload.result as {status: string; env: [string, string | null][]});
            });
        });

        expect(setupResult.status).toBe("passed");
        expect(server.stderr()).not.toContain("等重任务槽");
        // 返回给 IDE 扩展的环境里不应带上 NBOOK_HEAVY_HELD=1，且释放一个已有槽后新任务能立即拿到槽。
        expect(setupResult.env.find(([key]) => key === "NBOOK_HEAVY_HELD")).toBeUndefined();

        first.endInput();
        const third = holdViaNode("after-test-server");
        await waitAcquired(third, "after-test-server");

        third.endInput();
        second.endInput();
        server.child.kill("SIGINT");
        await Promise.all([third.exited, second.exited, server.exited]);
    }, 60_000);
});
