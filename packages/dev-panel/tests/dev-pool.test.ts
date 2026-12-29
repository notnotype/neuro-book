import {afterEach, describe, expect, test} from "bun:test";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {listProcRuns} from "../src/core/procs.js";
import {listCheckouts, type CheckoutInfo} from "../src/core/repo.js";
import {
    PANEL_DEV_POOL_OWNER_KEY,
    PanelDevPool,
    prependExecDirToPath,
    type LabEnsureResult,
} from "../src/server/dev-pool.js";
import {CLI_PATH, cleanupFixtures, createFixture, type Fixture} from "./git-fixture.js";
import {spawnMarked, stopProcess} from "./processes.js";

const FAKE_DEV = resolve(import.meta.dirname, "fixtures", "fake-dev.ts");

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) {
        await close();
    }
    await cleanupFixtures();
});

async function setupFakeApp(checkoutRoot: string, extraEnv: Record<string, string> = {}): Promise<{pidFile: string}> {
    const appDir = join(checkoutRoot, "packages", "neuro-book");
    await mkdir(appDir, {recursive: true});
    const pidFile = join(appDir, "fake-dev-pids.txt");
    const envPairs = Object.entries({FAKE_DEV_READY_MS: "50", FAKE_DEV_PIDS: pidFile, ...extraEnv})
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join(" ");
    await writeFile(
        join(appDir, "package.json"),
        `${JSON.stringify({name: "fake-nbook", scripts: {dev: `${envPairs} ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_DEV)}`}}, null, 2)}\n`,
    );
    return {pidFile};
}

function isPidAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

async function readTrackedPids(pidFile: string): Promise<number[]> {
    try {
        const text = await readFile(pidFile, "utf8");
        return text
            .split(/\r?\n/u)
            .map((line) => Number(line.trim().split(/\s+/u)[1]))
            .filter((pid) => Number.isInteger(pid) && pid > 0);
    } catch {
        return [];
    }
}

async function checkoutMap(fixture: Fixture): Promise<Map<string, CheckoutInfo>> {
    const checkouts = await listCheckouts(fixture.main);
    const map = new Map<string, CheckoutInfo>();
    for (const entry of checkouts) {
        const key = entry.isMain ? "main" : entry.root.split("/").at(-1)!;
        map.set(key, entry);
    }
    return map;
}

async function ensureUntilReady(
    pool: PanelDevPool,
    checkout: CheckoutInfo,
    checkoutKey: string,
    pageSessionId: string,
    opts: {forceLowMem?: boolean; retry?: boolean} = {},
): Promise<LabEnsureResult> {
    let latest: LabEnsureResult | null = null;
    await waitUntil(
        `${checkoutKey} 开发服务就绪`,
        async () => {
            latest = await pool.ensure({checkout, checkoutKey, pageSessionId, ...opts});
            return latest.status === "ready" || latest.status === "failed" || latest.status === "mem_low";
        },
        {timeoutMs: 15_000, intervalMs: 60},
    );
    return latest!;
}

describe("PanelDevPool（w00022/t30 Phase 1 受管进程池与内存护栏）", () => {
    test("prependExecDirToPath 把 execPath 所在目录放到 PATH 最前面且不重复", () => {
        expect(prependExecDirToPath("/usr/bin:/bin", "/opt/bun/bin/bun")).toBe("/opt/bun/bin:/usr/bin:/bin");
        expect(prependExecDirToPath("/opt/bun/bin:/usr/bin", "/opt/bun/bin/bun")).toBe("/opt/bun/bin:/usr/bin");
        expect(prependExecDirToPath("/usr/bin:/opt/bun/bin:/bin", "/opt/bun/bin/bun")).toBe("/opt/bun/bin:/usr/bin:/bin");
        expect(prependExecDirToPath(undefined, "/opt/bun/bin/bun")).toBe("/opt/bun/bin");
    });

    test("单飞去重 + 复用已有服务 + 退出收口零残留（含孙进程）", async () => {
        const fixture = await createFixture("dev-pool-singleflight");
        const {pidFile} = await setupFakeApp(fixture.main);
        const checkouts = await checkoutMap(fixture);
        const mainCheckout = checkouts.get("main")!;

        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            readMemAvailableMiB: async () => 8192,
        });
        closers.push(() => pool.stopAll());

        // 并发对同一 checkout 触发 3 次 ensure，只应拉起 1 个受管进程。
        const [r1, r2, r3] = await Promise.all([
            pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-1"}),
            pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-1"}),
            pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-1"}),
        ]);
        const runIds = new Set([r1.runId, r2.runId, r3.runId].filter(Boolean));
        expect(runIds.size).toBe(1);

        const ready = await ensureUntilReady(pool, mainCheckout, "main", "page-1");
        expect(ready.status).toBe("ready");
        expect(ready.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u);

        const {runs} = await listProcRuns(fixture.main);
        const active = runs.filter((run) => run.state === "running");
        expect(active).toHaveLength(1);
        expect(active[0]?.startedBy?.key).toBe(PANEL_DEV_POOL_OWNER_KEY);

        // 再次调用直接复用同一 runId，不再拉起新服务。
        const reused = await pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-2"});
        expect([reused.status, reused.runId, reused.baseUrl]).toEqual(["ready", ready.runId, ready.baseUrl]);

        const trackedPids = await readTrackedPids(pidFile);
        expect(trackedPids.length).toBeGreaterThanOrEqual(2); // main + sleep 孙进程

        await pool.stopAll();
        await waitUntil("全部受管子进程及孙进程退出", () => trackedPids.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});
    }, 30_000);

    test("单活 LRU 串行换班（MAX_PANEL_MANAGED_DEVS=1）与同页双 checkout 对比临时上限 2", async () => {
        const fixture = await createFixture("dev-pool-lru");
        const wtA = await fixture.addWorktree("wt-alpha", "feat/alpha");
        const wtB = await fixture.addWorktree("wt-beta", "feat/beta");
        const pidMain = (await setupFakeApp(fixture.main)).pidFile;
        await setupFakeApp(wtA);
        await setupFakeApp(wtB);
        const checkouts = await checkoutMap(fixture);

        let clock = 1_000_000;
        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            now: () => clock,
            readMemAvailableMiB: async () => 8192,
        });
        closers.push(() => pool.stopAll());

        // 页面 1 唤醒 main
        const mainReady = await ensureUntilReady(pool, checkouts.get("main")!, "main", "page-1");
        expect(mainReady.status).toBe("ready");
        const mainPids = await readTrackedPids(pidMain);

        // 页面 1 切板释放 main，新页面 2 唤醒 wt-alpha：串行换班，旧 main 实例应先被停掉。
        pool.lease({pageSessionId: "page-1", checkouts: ["main"], action: "release"});
        clock += 1_000;
        const alphaReady = await ensureUntilReady(pool, checkouts.get("wt-alpha")!, "wt-alpha", "page-2");
        expect(alphaReady.status).toBe("ready");
        await waitUntil("旧 main 实例被 LRU 回收", () => mainPids.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});

        // 同一个 pageSessionId（page-2）同时请求第二个 checkout（wt-beta，双分支对比）：上限临时扩为 2，两者同时存活。
        clock += 1_000;
        const betaReady = await ensureUntilReady(pool, checkouts.get("wt-beta")!, "wt-beta", "page-2");
        expect(betaReady.status).toBe("ready");
        const {runs} = await listProcRuns(fixture.main);
        const aliveKeys = runs
            .filter((run) => run.state === "running" && run.startedBy?.key === PANEL_DEV_POOL_OWNER_KEY)
            .map((run) => run.checkoutKey)
            .sort();
        expect(aliveKeys).toEqual(["wt-alpha", "wt-beta"]);

        await pool.stopAll();
    }, 45_000);

    test("属主隔离：绝不误杀外部 Agent CLI 监管的 dev 服务，并优先复用外部服务", async () => {
        const fixture = await createFixture("dev-pool-owner-isolation");
        const wtA = await fixture.addWorktree("wt-agent", "feat/agent");
        await setupFakeApp(fixture.main);
        await setupFakeApp(wtA);
        const checkouts = await checkoutMap(fixture);

        // 外部 Agent（bob）经真实 CLI 在 main 上起一个 dev 服务
        const extProc = await spawnMarked(
            process.execPath,
            [CLI_PATH, "dev", "start", "--checkout", "main", "--package", "packages/neuro-book", "--script", "dev", "--as", "bob", "--json"],
            {cwd: fixture.main},
        );
        closers.push(async () => {
            await stopProcess(extProc);
        });

        const externalRun = await waitUntil(
            "外部 Agent CLI 启动的 dev 服务就绪",
            async () => {
                const {runs} = await listProcRuns(fixture.main);
                return runs.find((run) => run.state === "running" && run.startedBy?.key === "external:bob" && run.readyAt !== null && run.url !== null) ?? null;
            },
            {timeoutMs: 15_000, intervalMs: 60},
        );

        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            readMemAvailableMiB: async () => 8192,
        });
        closers.push(() => pool.stopAll());

        // 请求 main 时直接复用外部 Agent 的 dev 服务，不另起一份。
        const reused = await pool.ensure({checkout: checkouts.get("main")!, checkoutKey: "main", pageSessionId: "page-1"});
        expect([reused.status, reused.runId, reused.baseUrl]).toEqual(["ready", externalRun.runId, externalRun.url]);

        // 切到 wt-agent 起面板受管服务后，外部 Agent 在 main 上的服务必须依然存活。
        pool.lease({pageSessionId: "page-1", checkouts: ["main"], action: "release"});
        const wtReady = await ensureUntilReady(pool, checkouts.get("wt-agent")!, "wt-agent", "page-2");
        expect(wtReady.status).toBe("ready");

        const {runs} = await listProcRuns(fixture.main);
        const extRun = runs.find((run) => run.runId === externalRun.runId);
        expect(extRun?.state).toBe("running");

        // 面板退出 stopAll() 时也绝不碰外部 Agent 的 dev 服务。
        await pool.stopAll();
        const afterStop = (await listProcRuns(fixture.main)).runs.find((run) => run.runId === externalRun.runId);
        expect(afterStop?.state).toBe("running");

        // 最后通过 CLI 清理外部 Agent 服务，核对零残留。
        const stopRes = await fixture.cli(["dev", "stop", externalRun.runId, "--as", "bob", "--force", "--json"]);
        expect(stopRes.exitCode).toBe(0);
    }, 45_000);

    test("低内存熔断（MemAvailable < 1.5 GiB 返回 mem_low；forceLowMem 可手动覆盖）与空闲休眠（sweepIdle）", async () => {
        const fixture = await createFixture("dev-pool-mem-idle");
        const {pidFile} = await setupFakeApp(fixture.main);
        const checkouts = await checkoutMap(fixture);
        const mainCheckout = checkouts.get("main")!;

        let clock = 5_000_000;
        let fakeMemMiB = 1024; // 1.0 GiB < 1.5 GiB
        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            idleMs: 600_000,
            leaseTtlMs: 75_000,
            now: () => clock,
            readMemAvailableMiB: async () => fakeMemMiB,
        });
        closers.push(() => pool.stopAll());

        // 内存不足默认拦截，返回 mem_low 且不拉起进程
        const blocked = await pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-1"});
        expect(blocked.status).toBe("mem_low");
        expect(blocked.availableMiB).toBe(1024);
        expect((await listProcRuns(fixture.main)).runs).toHaveLength(0);

        // 带 forceLowMem: true 手动覆盖启动
        const forced = await ensureUntilReady(pool, mainCheckout, "main", "page-1", {forceLowMem: true});
        expect(forced.status).toBe("ready");
        const pids = await readTrackedPids(pidFile);
        expect(pids.length).toBeGreaterThanOrEqual(1);

        // 有活跃心跳时 sweepIdle 不回收
        clock += 50_000;
        pool.lease({pageSessionId: "page-1", checkouts: ["main"], action: "heartbeat"});
        expect(await pool.sweepIdle()).toEqual([]);

        // 超过 idleMs（10 分钟）且租约过期后，sweepIdle 自动优雅休眠
        clock += 650_000;
        const swept = await pool.sweepIdle();
        expect(swept).toEqual([forced.runId!]);
        await waitUntil("空闲休眠后全部进程退出", () => pids.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});
        fakeMemMiB = 8192;
        expect(fakeMemMiB).toBe(8192);
    }, 30_000);

    test("P0-1 回归：子进程立即 exit 1 秒退时不丢 exit 事件、迅速收敛为 failed 且 stopAll() 快速返回不死锁", async () => {
        const fixture = await createFixture("dev-pool-early-exit");
        const appDir = join(fixture.main, "packages", "neuro-book");
        await mkdir(appDir, {recursive: true});
        await writeFile(
            join(appDir, "package.json"),
            `${JSON.stringify({name: "early-exit-nbook", scripts: {dev: "sh -c 'echo boom >&2; exit 1'"}}, null, 2)}\n`,
        );
        const checkouts = await checkoutMap(fixture);
        const mainCheckout = checkouts.get("main")!;

        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            readMemAvailableMiB: async () => 8192,
        });
        closers.push(() => pool.stopAll());

        const outcome = await ensureUntilReady(pool, mainCheckout, "main", "page-early");
        expect(outcome.status).toBe("failed");

        const stopStarted = Date.now();
        await pool.stopAll();
        expect(Date.now() - stopStarted).toBeLessThan(2_500);
    }, 20_000);

    test("P2-3 回归：启动超时（readyTimeoutMs）自动回收卡死受管进程并收敛为 failed，零残留", async () => {
        const fixture = await createFixture("dev-pool-ready-timeout");
        const {pidFile} = await setupFakeApp(fixture.main, {FAKE_DEV_STYLE: "none"});
        const checkouts = await checkoutMap(fixture);
        const mainCheckout = checkouts.get("main")!;

        let clock = 9_000_000;
        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            readyTimeoutMs: 500,
            graceMs: 1_000,
            now: () => clock,
            readMemAvailableMiB: async () => 8192,
        });
        closers.push(() => pool.stopAll());

        const first = await pool.ensure({checkout: mainCheckout, checkoutKey: "main", pageSessionId: "page-timeout"});
        expect(first.status).toBe("starting");

        await waitUntil("假开发进程已拉起", async () => (await readTrackedPids(pidFile)).length >= 1, {timeoutMs: 10_000, intervalMs: 50});
        const trackedPids = await readTrackedPids(pidFile);

        // 推进注入时钟超过 readyTimeoutMs，触发启动超时回收。
        clock += 1_000;
        const failed = await ensureUntilReady(pool, mainCheckout, "main", "page-timeout");
        expect(failed.status).toBe("failed");
        expect(failed.message).toContain("超时");
        await waitUntil("超时回收后子进程与孙进程全部退出", () => trackedPids.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});
    }, 30_000);

    test("Phase 3 轻模式优先（dev:lab-embed）+ 充裕内存热留上限 2 + sleepAll 立即休眠且可再次唤醒", async () => {
        const fixture = await createFixture("dev-pool-light-mode");
        const wtA = await fixture.addWorktree("wt-light-a", "feat/light-a");
        const wtB = await fixture.addWorktree("wt-light-b", "feat/light-b");

        const setupLightApp = async (checkoutRoot: string) => {
            const appDir = join(checkoutRoot, "packages", "neuro-book");
            await mkdir(appDir, {recursive: true});
            const pidFile = join(appDir, "fake-light-pids.txt");
            const lightCmd = `FAKE_DEV_READY_MS=30 FAKE_DEV_PIDS=${JSON.stringify(pidFile)} FAKE_DEV_STYLE=listhen ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_DEV)}`;
            const fullCmd = `FAKE_DEV_READY_MS=30 FAKE_DEV_PIDS=${JSON.stringify(pidFile)} ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_DEV)}`;
            await writeFile(
                join(appDir, "package.json"),
                `${JSON.stringify({name: "fake-light-nbook", scripts: {"dev:lab-embed": lightCmd, dev: fullCmd}}, null, 2)}\n`,
            );
            return {pidFile};
        };

        const mainPids = (await setupLightApp(fixture.main)).pidFile;
        const aPids = (await setupLightApp(wtA)).pidFile;
        await setupLightApp(wtB);
        const checkouts = await checkoutMap(fixture);

        let clock = 2_000_000;
        let fakeMemMiB = 6144; // 6.0 GiB > 4.5 GiB：轻模式允许热留 2 个实例
        const pool = new PanelDevPool({
            mainRoot: fixture.main,
            env: process.env,
            log: () => undefined,
            now: () => clock,
            readMemAvailableMiB: async () => fakeMemMiB,
        });
        closers.push(() => pool.stopAll());

        // 1. 存在 dev:lab-embed 时优先使用轻模式
        const rMain = await ensureUntilReady(pool, checkouts.get("main")!, "main", "p1");
        expect(rMain.status).toBe("ready");
        const snap1 = await pool.statusSnapshot();
        expect(snap1.managed).toHaveLength(1);
        expect(snap1.managed[0]?.script).toBe("dev:lab-embed");
        expect(snap1.managed[0]?.lightMode).toBe(true);
        expect(snap1.warmLimit).toBe(2);

        // 2. 切板到 wt-light-a（内存 > 4.5 GiB）：热留 2 个轻实例，main 不被立即回收
        pool.lease({pageSessionId: "p1", checkouts: ["main"], action: "release"});
        clock += 1_000;
        const rA = await ensureUntilReady(pool, checkouts.get("wt-light-a")!, "wt-light-a", "p2");
        expect(rA.status).toBe("ready");
        const snap2 = await pool.statusSnapshot();
        expect(snap2.managed.map((m) => m.checkoutKey).sort()).toEqual(["main", "wt-light-a"]);

        // 3. 切板到第 3 个 checkout（wt-light-b）：超出上限 2，按 LRU 回收最早的 main
        const mainTracked = await readTrackedPids(mainPids);
        pool.lease({pageSessionId: "p2", checkouts: ["wt-light-a"], action: "release"});
        clock += 1_000;
        const rB = await ensureUntilReady(pool, checkouts.get("wt-light-b")!, "wt-light-b", "p3");
        expect(rB.status).toBe("ready");
        await waitUntil("第 3 个切板按 LRU 回收最早的 main 轻实例", () => mainTracked.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});

        // 4. 立即休眠（sleepAll）停掉全部受管实例，且之后仍可重新唤醒
        const aTracked = await readTrackedPids(aPids);
        const slept = await pool.sleepAll();
        expect(slept.stopped.length).toBeGreaterThanOrEqual(2);
        await waitUntil("sleepAll 回收 wt-light-a 全部进程", () => aTracked.every((pid) => !isPidAlive(pid)), {timeoutMs: 10_000, intervalMs: 50});
        expect((await pool.statusSnapshot()).managed).toHaveLength(0);

        // 内存降至 3 GiB（<= 4.5 GiB）后热留上限回落为 1，并仍可重新唤醒
        fakeMemMiB = 3072;
        const rewoke = await ensureUntilReady(pool, checkouts.get("main")!, "main", "p4");
        expect(rewoke.status).toBe("ready");
        expect((await pool.statusSnapshot()).warmLimit).toBe(1);

        await pool.stopAll();
    }, 45_000);
});
