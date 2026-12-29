import {spawn, type ChildProcess} from "node:child_process";
import {closeSync, openSync} from "node:fs";
import {mkdir, open, readFile} from "node:fs/promises";
import {delimiter, dirname, join, resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {NbdevError} from "../core/errors.js";
import {processStartTicks} from "../core/procfs.js";
import {
    PROC_SCHEMA,
    collectDescendants,
    currentBootId,
    evaluateRun,
    listProcRuns,
    mergeRefs,
    newRunId,
    readProcRecord,
    readProcRecords,
    stopRunProcesses,
    updateProcRecord,
    withProcsLock,
    writeProcRecord,
    type ProcRecord,
    type ProcRef,
    type RunView,
    type StartedBy,
} from "../core/procs.js";
import {AGENT_LOCAL_ROOT} from "../core/registry.js";
import type {CheckoutInfo} from "../core/repo.js";
import {findExecutable, readPackageScripts, reusable, urlReady} from "../dev/dev-ops.js";
import {LineSplitter, compileReadyPattern, createReadyMatcher, readyStatus, stripAnsi} from "../dev/ready.js";
import {SAMPLE_ENV} from "../dev/sample.js";

/**
 * 面板内置的 Lab 开发服务受管进程池（w00022/t30 Phase 1）：
 * - 复用 `core/procs.ts` 与 `dev/dev-ops.ts`，优先复用目标 checkout 上已在跑的 dev 服务；
 * - 受管进程标记 `startedBy.key = "panel:dev-pool"`，驱逐与空闲休眠绝不误杀活跃 Agent CLI 监管的服务；
 * - 15 GiB 宿主机内存护栏：默认单活（`MAX_PANEL_MANAGED_DEVS = 1`，同 `pageSessionId` 双 checkout 对比临时上限 2），
 *   切板严格串行换班（先停无租约旧实例，再启新实例），启动前查 `/proc/meminfo` `MemAvailable`（`< 2.2 GiB` 先清闲置，
 *   仍 `< 1.5 GiB` 返回 `mem_low` 支持手动覆盖），10 分钟无前台可见心跳自动优雅休眠；
 * - spawn 子进程时将 `dirname(process.execPath)` 注入 `PATH` 首部，兼容 systemd 精简环境。
 */

export const PANEL_DEV_POOL_OWNER_KEY = "panel:dev-pool";
export const DEFAULT_DEV_PACKAGE = "packages/neuro-book";
export const DEFAULT_LIGHT_DEV_SCRIPT = "dev:lab-embed";
export const DEFAULT_DEV_SCRIPT = "dev";
export const MAX_PANEL_MANAGED_DEVS = 1;
export const MAX_SAME_PAGE_DUAL_DEVS = 2;
export const DEFAULT_LEASE_TTL_MS = 75_000;
export const DEFAULT_IDLE_MS = 600_000;
export const DEFAULT_READY_TIMEOUT_MS = 180_000;
export const MEM_WARM_DUAL_THRESHOLD_MIB = 4608; // 4.5 GiB：轻模式内存充裕时默认热留 2 个实例，减少切板冷启
export const MEM_CLEANUP_THRESHOLD_MIB = 2253; // 2.2 GiB
export const MEM_BLOCK_THRESHOLD_MIB = 1536; // 1.5 GiB

const DEFAULT_GRACE_MS = 5_000;
const STOP_ALL_WAIT_TIMEOUT_MS = 3_000;
const TAIL_INTERVAL_MS = 80;
const SNAPSHOT_INTERVAL_MS = 2_000;
const PROBE_TIMEOUT_MS = 2_000;
const PROBE_INTERVAL_MS = 150;
const FAILURE_LATCH_MS = 5_000;

export type LabEnsureStatus = "ready" | "starting" | "missing_checkout" | "mem_low" | "failed";

export type LabEnsureResult = {
    status: LabEnsureStatus;
    checkoutKey: string;
    baseUrl: string | null;
    runId?: string | null;
    availableMiB?: number;
    message?: string;
};

export type LabPoolManagedRun = {
    runId: string;
    checkoutKey: string;
    script: string;
    state: "starting" | "running" | "orphaned";
    url: string | null;
    startedAt: string;
    lightMode: boolean;
};

export type LabPoolStatus = {
    managed: LabPoolManagedRun[];
    availableMiB: number | null;
    warmLimit: number;
};

export type PanelDevPoolOptions = {
    mainRoot: string;
    env: NodeJS.ProcessEnv;
    log: (message: string) => void;
    packageDir?: string;
    script?: string;
    readyPattern?: string | null;
    idleMs?: number;
    leaseTtlMs?: number;
    graceMs?: number;
    readyTimeoutMs?: number;
    now?: () => number;
    readMemAvailableMiB?: () => Promise<number | null>;
};

type PageLease = {
    checkouts: Set<string>;
    updatedAt: number;
};

type ManagedEntry = {
    runId: string;
    checkoutKey: string;
    checkoutRoot: string;
    child: ChildProcess;
    record: ProcRecord;
    stopping: boolean;
    done: Promise<void>;
    snapshotTimer: ReturnType<typeof setInterval>;
};

/** 读 `/proc/meminfo` 的 `MemAvailable`（MiB）；非 Linux 或读不到时返回 null。 */
export async function readMemAvailableMiB(): Promise<number | null> {
    try {
        const text = await readFile("/proc/meminfo", "utf8");
        const match = /^MemAvailable:\s+(\d+)\s+kB$/mu.exec(text);
        if (!match) return null;
        const kb = Number(match[1]);
        return Number.isFinite(kb) ? Math.floor(kb / 1024) : null;
    } catch {
        return null;
    }
}

/** 把 `dirname(execPath)` 注入 `PATH` 首部，避免 systemd 缺省 PATH 找不到 `bun`。 */
export function prependExecDirToPath(pathEnv: string | undefined, execPath: string): string {
    const execDir = dirname(execPath);
    const parts = (pathEnv ?? "").split(delimiter).filter(Boolean);
    if (parts[0] === execDir) return parts.join(delimiter);
    return [execDir, ...parts.filter((part) => part !== execDir)].join(delimiter);
}

async function probeStatus(url: string): Promise<number | null> {
    try {
        const response = await fetch(url, {signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: "manual"});
        await response.body?.cancel();
        return response.status;
    } catch {
        return null;
    }
}

async function tailLogSnippet(logPath: string, maxBytes = 1024): Promise<string> {
    try {
        const text = await readFile(logPath, "utf8");
        const tail = text.length > maxBytes ? text.slice(-maxBytes) : text;
        const lines = stripAnsi(tail).split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
        return lines.slice(-6).join("\n");
    } catch {
        return "";
    }
}

function parseIdleMs(env: NodeJS.ProcessEnv, fallback: number): number {
    const raw = env.NBDEV_DEV_IDLE_MS;
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export class PanelDevPool {
    private readonly mainRoot: string;
    private readonly env: NodeJS.ProcessEnv;
    private readonly log: (message: string) => void;
    private readonly packageDir: string;
    private readonly scriptOverride: string | null;
    private readonly readyPattern: string | null;
    private readonly idleMs: number;
    private readonly leaseTtlMs: number;
    private readonly graceMs: number;
    private readonly readyTimeoutMs: number;
    private readonly now: () => number;
    private readonly readMemMiB: () => Promise<number | null>;

    private readonly leases = new Map<string, PageLease>();
    private readonly lastUsedAt = new Map<string, number>();
    private readonly managed = new Map<string, ManagedEntry>();
    private readonly failedRuns = new Map<string, {runId: string; message: string; at: number}>();
    private transition: Promise<void> = Promise.resolve();
    private idleTimer: ReturnType<typeof setInterval> | null = null;
    private stopped = false;

    constructor(options: PanelDevPoolOptions) {
        this.mainRoot = options.mainRoot;
        this.env = options.env;
        this.log = options.log;
        this.packageDir = options.packageDir ?? DEFAULT_DEV_PACKAGE;
        this.scriptOverride = options.script ?? null;
        this.readyPattern = options.readyPattern ?? null;
        this.idleMs = options.idleMs ?? parseIdleMs(options.env, DEFAULT_IDLE_MS);
        this.leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
        this.graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
        this.readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
        this.now = options.now ?? (() => Date.now());
        this.readMemMiB = options.readMemAvailableMiB ?? readMemAvailableMiB;

        const sweepInterval = Math.min(30_000, Math.max(50, Math.floor(this.idleMs / 4)));
        this.idleTimer = setInterval(() => {
            void this.sweepIdle().catch((error: unknown) => {
                this.log(`PanelDevPool 空闲回收失败：${error instanceof Error ? error.message : String(error)}`);
            });
        }, sweepInterval);
        this.idleTimer.unref?.();
    }

    /** 串行化启停换班操作：旧受管实例彻底停掉并释放内存后才拉起新实例。 */
    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const result = this.transition.then(task, task);
        this.transition = result.then(() => undefined, () => undefined);
        return result;
    }

    private pruneExpiredLeases(): void {
        const cutoff = this.now() - this.leaseTtlMs;
        for (const [sessionId, lease] of this.leases) {
            if (lease.updatedAt < cutoff) this.leases.delete(sessionId);
        }
    }

    private activeLeasedCheckouts(): Set<string> {
        this.pruneExpiredLeases();
        const active = new Set<string>();
        for (const lease of this.leases.values()) {
            for (const key of lease.checkouts) active.add(key);
        }
        return active;
    }

    private recordLease(pageSessionId: string, checkoutKey: string): void {
        this.pruneExpiredLeases();
        const ts = this.now();
        const existing = this.leases.get(pageSessionId);
        if (existing) {
            existing.checkouts.add(checkoutKey);
            existing.updatedAt = ts;
        } else {
            this.leases.set(pageSessionId, {checkouts: new Set([checkoutKey]), updatedAt: ts});
        }
        this.lastUsedAt.set(checkoutKey, ts);
    }

    /**
     * 同一个浏览器评审板页面同时声明了 2 个不同 checkout（Before/After 真机对比）时允许上限 2；
     * 轻模式（`dev:lab-embed`，无后端进程、内存减半）在宿主机可用内存 > 4.5 GiB 时也允许热留 2 个实例，减少切板冷启；
     * 其余场景严守单活 1。
     */
    private maxManagedFor(pageSessionId: string, targetCheckoutKey: string, availableMiB: number | null, usingLightMode: boolean): number {
        this.pruneExpiredLeases();
        const own = this.leases.get(pageSessionId);
        if (own) {
            const distinct = new Set(own.checkouts);
            distinct.add(targetCheckoutKey);
            if (distinct.size >= 2) return MAX_SAME_PAGE_DUAL_DEVS;
        }
        if (usingLightMode && availableMiB !== null && availableMiB > MEM_WARM_DUAL_THRESHOLD_MIB) {
            return MAX_SAME_PAGE_DUAL_DEVS;
        }
        return MAX_PANEL_MANAGED_DEVS;
    }

    private matchesKey(run: Pick<ProcRecord, "checkout" | "package" | "script">, checkoutRoot: string): boolean {
        if (run.checkout !== checkoutRoot || run.package !== this.packageDir) return false;
        if (this.scriptOverride !== null) return run.script === this.scriptOverride;
        return run.script === DEFAULT_LIGHT_DEV_SCRIPT || run.script === DEFAULT_DEV_SCRIPT;
    }

    /** 决定本次拉起使用的脚本：默认优先纯前端轻模式 `dev:lab-embed`，旧分支回退 `dev`。 */
    private async resolveLaunchScript(checkoutRoot: string): Promise<{script: string; lightMode: boolean} | {error: string}> {
        const packageRoot = join(checkoutRoot, this.packageDir);
        let scripts: Record<string, unknown>;
        try {
            scripts = await readPackageScripts(packageRoot);
        } catch (error) {
            return {error: error instanceof Error ? error.message : String(error)};
        }
        if (this.scriptOverride !== null) {
            if (typeof scripts[this.scriptOverride] !== "string") {
                return {error: `${packageRoot}/package.json 里没有脚本 ${this.scriptOverride}`};
            }
            return {script: this.scriptOverride, lightMode: this.scriptOverride === DEFAULT_LIGHT_DEV_SCRIPT};
        }
        if (typeof scripts[DEFAULT_LIGHT_DEV_SCRIPT] === "string") {
            return {script: DEFAULT_LIGHT_DEV_SCRIPT, lightMode: true};
        }
        if (typeof scripts[DEFAULT_DEV_SCRIPT] === "string") {
            return {script: DEFAULT_DEV_SCRIPT, lightMode: false};
        }
        return {error: `${packageRoot}/package.json 里没有脚本 ${DEFAULT_LIGHT_DEV_SCRIPT} 或 ${DEFAULT_DEV_SCRIPT}`};
    }

    private isPanelOwned(run: Pick<ProcRecord, "startedBy">): boolean {
        return run.startedBy?.key === PANEL_DEV_POOL_OWNER_KEY;
    }

    /** 前台租约心跳或释放。 */
    lease(input: {pageSessionId: string; checkouts: readonly string[]; action: "heartbeat" | "release"}): string[] {
        this.pruneExpiredLeases();
        const ts = this.now();
        if (input.action === "heartbeat") {
            const set = new Set(input.checkouts.filter((key) => key.trim() !== ""));
            if (set.size === 0) {
                this.leases.delete(input.pageSessionId);
            } else {
                this.leases.set(input.pageSessionId, {checkouts: set, updatedAt: ts});
                for (const key of set) this.lastUsedAt.set(key, ts);
            }
        } else {
            const existing = this.leases.get(input.pageSessionId);
            if (existing) {
                if (input.checkouts.length === 0) {
                    this.leases.delete(input.pageSessionId);
                } else {
                    for (const key of input.checkouts) existing.checkouts.delete(key);
                    if (existing.checkouts.size === 0) this.leases.delete(input.pageSessionId);
                }
            }
        }
        return [...this.activeLeasedCheckouts()].sort();
    }

    /** 查询活跃受管与租约状态（供测试与诊断）。 */
    activeCheckouts(): string[] {
        return [...this.activeLeasedCheckouts()].sort();
    }

    /** 确保存活的 Lab 开发服务；按需唤醒、单飞去重、LRU 换班与内存熔断。 */
    async ensure(input: {
        checkout: CheckoutInfo;
        checkoutKey: string;
        pageSessionId: string;
        forceLowMem?: boolean;
        retry?: boolean;
    }): Promise<LabEnsureResult> {
        if (this.stopped) {
            return {status: "failed", checkoutKey: input.checkoutKey, baseUrl: null, message: "面板正在停止"};
        }
        const {checkout, checkoutKey, pageSessionId} = input;
        this.recordLease(pageSessionId, checkoutKey);

        // 快路径：先查已有可复用运行，不阻塞于其它 checkout 的换班队列，也不在队列外执行破坏性停进程。
        const fast = await this.checkReusable(checkout.root, checkoutKey, false);
        if (fast) return fast;

        return this.enqueue(async () => {
            if (this.stopped) {
                return {status: "failed", checkoutKey, baseUrl: null, message: "面板正在停止"};
            }
            // 单飞去重：进入串行队列后再核对一次，并发同 checkout 只拉起一份，并在队列内回收无响应受管实例。
            const again = await this.checkReusable(checkout.root, checkoutKey, true);
            if (again) return again;

            // 最近刚启动失败的锁存：让 800ms 轮询拿到明确的 failed 终态，用户点重试（retry: true）时立即清除。
            const recentFailure = this.failedRuns.get(checkoutKey);
            if (recentFailure) {
                if (!input.retry && this.now() - recentFailure.at < FAILURE_LATCH_MS) {
                    return {status: "failed", checkoutKey, baseUrl: null, runId: recentFailure.runId, message: recentFailure.message};
                }
                this.failedRuns.delete(checkoutKey);
            }

            // 清理本 checkout 上已死的残余运行（leader_exited）。
            await this.cleanupDeadForCheckout(checkout.root);

            // 15 GiB 内存护栏：启动前读 /proc/meminfo MemAvailable。
            let availableMiB = await this.readMemMiB();
            if (availableMiB !== null && availableMiB < MEM_CLEANUP_THRESHOLD_MIB) {
                await this.evictUnleased(checkoutKey);
                availableMiB = await this.readMemMiB();
            }
            if (availableMiB !== null && availableMiB < MEM_BLOCK_THRESHOLD_MIB && !input.forceLowMem) {
                const gib = (availableMiB / 1024).toFixed(1);
                return {
                    status: "mem_low",
                    checkoutKey,
                    baseUrl: null,
                    availableMiB,
                    message: `宿主机可用内存偏低（剩余 ${gib} GiB），已暂缓自动拉起开发服务`,
                };
            }

            // 先决定本次拉起脚本（默认优先轻模式 dev:lab-embed），以便准确计算热留容量上限。
            const resolvedScript = await this.resolveLaunchScript(checkout.root);
            if ("error" in resolvedScript) {
                this.failedRuns.set(checkoutKey, {runId: "", message: resolvedScript.error, at: this.now()});
                return {status: "failed", checkoutKey, baseUrl: null, message: resolvedScript.error};
            }

            // 容量护栏：先同步停掉超出上限的旧 panel:dev-pool 受管实例，再拉起新实例（串行换班）。
            const limit = this.maxManagedFor(pageSessionId, checkoutKey, availableMiB, resolvedScript.lightMode);
            await this.evictToCapacity(limit, checkoutKey);

            // 启动新受管实例。
            return this.spawnManaged(checkout, checkoutKey, resolvedScript.script);
        });
    }

    /** 检查目标 checkout 上是否已有可复用的运行；仅当 `allowStop` 为 true（串行队列内）才回收无响应实例。 */
    private async checkReusable(checkoutRoot: string, checkoutKey: string, allowStop: boolean): Promise<LabEnsureResult | null> {
        const {runs} = await listProcRuns(this.mainRoot);
        const matching = runs
            .filter((run) => this.matchesKey(run, checkoutRoot) && reusable(run))
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

        for (const run of matching) {
            if (run.readyAt && run.url) {
                if (await urlReady(run.url)) {
                    this.lastUsedAt.set(checkoutKey, this.now());
                    return {status: "ready", checkoutKey, baseUrl: run.url, runId: run.runId};
                }
                // 登记已就绪但地址连不上：归面板或孤儿所有时，快路径交回队列内回收，避免并发绕过 enqueue 停进程。
                if (this.isPanelOwned(run) || run.state === "orphaned") {
                    if (!allowStop) return null;
                    await this.stopRunRecord(run, `${PANEL_DEV_POOL_OWNER_KEY}（探活无响应回收）`);
                    continue;
                }
                return {
                    status: "failed",
                    checkoutKey,
                    baseUrl: null,
                    runId: run.runId,
                    message: `已有开发服务 ${run.runId}（${run.url}）无响应，请先手动 nbdev dev stop ${run.runId}`,
                };
            }
            // 仍在启动中
            return {status: "starting", checkoutKey, baseUrl: run.url, runId: run.runId};
        }
        return null;
    }

    private async cleanupDeadForCheckout(checkoutRoot: string): Promise<void> {
        const {runs} = await listProcRuns(this.mainRoot);
        for (const run of runs) {
            if (!this.matchesKey(run, checkoutRoot)) continue;
            if (run.state === "orphaned" && run.reason === "leader_exited") {
                await this.stopRunRecord(run, `${PANEL_DEV_POOL_OWNER_KEY}（收残留）`);
            }
        }
    }

    /** 驱逐所有无活跃租约的 `panel:dev-pool` 受管实例与孤儿实例（绝不碰活跃 Agent CLI 监管的进程）。 */
    private async evictUnleased(keepCheckoutKey: string): Promise<void> {
        const leased = this.activeLeasedCheckouts();
        const {runs} = await listProcRuns(this.mainRoot);
        const victims = runs
            .filter((run) => run.state !== "ended" && run.checkoutKey !== keepCheckoutKey && (this.isPanelOwned(run) || run.state === "orphaned"))
            .filter((run) => !leased.has(run.checkoutKey))
            .sort((a, b) => (this.lastUsedAt.get(a.checkoutKey) ?? 0) - (this.lastUsedAt.get(b.checkoutKey) ?? 0));
        for (const victim of victims) {
            await this.stopRunRecord(victim, `${PANEL_DEV_POOL_OWNER_KEY}（低内存清理）`);
        }
    }

    /** 严格按 LRU 把其他 `panel:dev-pool` 活跃受管实例压到 `limit - 1` 以下，再启新实例。 */
    private async evictToCapacity(limit: number, targetCheckoutKey: string): Promise<void> {
        const leased = this.activeLeasedCheckouts();
        const {runs} = await listProcRuns(this.mainRoot);
        const others = runs.filter(
            (run) => run.state !== "ended" && run.checkoutKey !== targetCheckoutKey && this.isPanelOwned(run),
        );
        const targetAllowedOthers = Math.max(0, limit - 1);
        if (others.length <= targetAllowedOthers) return;

        // 优先驱逐无租约的旧实例，再按 LRU（lastUsedAt 升序）驱逐。
        const sorted = [...others].sort((a, b) => {
            const aLeased = leased.has(a.checkoutKey) ? 1 : 0;
            const bLeased = leased.has(b.checkoutKey) ? 1 : 0;
            if (aLeased !== bLeased) return aLeased - bLeased;
            const aTime = this.lastUsedAt.get(a.checkoutKey) ?? Date.parse(a.startedAt);
            const bTime = this.lastUsedAt.get(b.checkoutKey) ?? Date.parse(b.startedAt);
            return aTime - bTime;
        });

        const toEvict = sorted.slice(0, others.length - targetAllowedOthers);
        for (const victim of toEvict) {
            this.log(`PanelDevPool LRU 回收受管开发服务 ${victim.checkoutKey}（${victim.runId}）`);
            await this.stopRunRecord(victim, `${PANEL_DEV_POOL_OWNER_KEY}（LRU 换班回收）`);
        }
    }

    private async spawnManaged(checkout: CheckoutInfo, checkoutKey: string, launchScript: string): Promise<LabEnsureResult> {
        const packageRoot = join(checkout.root, this.packageDir);

        const childEnv: NodeJS.ProcessEnv = {
            ...this.env,
            PATH: prependExecDirToPath(this.env.PATH, process.execPath),
        };
        delete childEnv[SAMPLE_ENV];

        const [setpriv, setsid] = await Promise.all([findExecutable("setpriv", childEnv), findExecutable("setsid", childEnv)]);
        if (!setpriv || !setsid) {
            const message = "找不到 setpriv 或 setsid（util-linux），无法安全托管开发服务";
            this.failedRuns.set(checkoutKey, {runId: "", message, at: this.now()});
            return {status: "failed", checkoutKey, baseUrl: null, message};
        }

        const bootId = await currentBootId();
        const supervisorTicks = await processStartTicks(process.pid);
        if (supervisorTicks === null) {
            return {status: "failed", checkoutKey, baseUrl: null, message: "读不到面板进程启动时刻（/proc）"};
        }
        const startedBy: StartedBy = {
            key: PANEL_DEV_POOL_OWNER_KEY,
            agent: "panel",
            label: "auto",
            process: {pid: process.pid, startTicks: supervisorTicks},
        };

        let child: ChildProcess | null = null;
        let childExited: Promise<{code: number | null; signal: NodeJS.Signals | null; spawnError: Error | null}> | null = null;
        let freshRecord: ProcRecord | null = null;
        let reusedRun: RunView | null = null;

        const terminateUnregisteredChild = (orphan: ChildProcess | null): void => {
            if (!orphan) return;
            orphan.stdin?.destroy();
            if (orphan.exitCode !== null || orphan.signalCode !== null) return;
            const pid = orphan.pid;
            if (pid !== undefined) {
                try {
                    process.kill(-pid, "SIGTERM");
                } catch {
                    // ignore
                }
            }
            try {
                orphan.kill("SIGKILL");
            } catch {
                // ignore
            }
        };

        try {
            await withProcsLock(this.mainRoot, async () => {
                const {records} = await readProcRecords(this.mainRoot);
                for (const existing of records) {
                    if (!this.matchesKey(existing, checkout.root)) continue;
                    const evaluation = await evaluateRun(existing, bootId);
                    if (reusable(evaluation)) {
                        reusedRun = {...existing, ...evaluation};
                        return;
                    }
                }

                const runId = newRunId();
                const logPath = resolve(this.mainRoot, AGENT_LOCAL_ROOT, "logs", "dev", `${checkoutKey}-${runId}.log`);
                await mkdir(resolve(logPath, ".."), {recursive: true});
                const fd = openSync(logPath, "wx", 0o600);
                const argv = [setpriv, "--pdeathsig", "TERM", "--", setsid, process.execPath, "run", launchScript];
                try {
                    child = spawn(argv[0]!, argv.slice(1), {cwd: packageRoot, env: childEnv, stdio: ["pipe", fd, fd]});
                } finally {
                    closeSync(fd);
                }
                // 同步绑定 error 与 exit，避免后续异步 I/O 期间子进程秒退导致 exit 事件丢失或未捕获 error 击溃面板。
                const spawnedRef = child;
                let settled = false;
                childExited = new Promise<{code: number | null; signal: NodeJS.Signals | null; spawnError: Error | null}>((resolveExit) => {
                    const finish = (payload: {code: number | null; signal: NodeJS.Signals | null; spawnError: Error | null}) => {
                        if (settled) return;
                        settled = true;
                        resolveExit(payload);
                    };
                    spawnedRef.on("error", (err) => finish({code: null, signal: null, spawnError: err}));
                    spawnedRef.once("exit", (code, signal) => finish({code, signal, spawnError: null}));
                    if (spawnedRef.exitCode !== null || spawnedRef.signalCode !== null) {
                        finish({code: spawnedRef.exitCode, signal: spawnedRef.signalCode, spawnError: null});
                    }
                });

                const pid = child.pid;
                if (pid === undefined) throw new NbdevError("tool_missing", `起不来：${argv.join(" ")}`);
                const startTicks = await processStartTicks(pid);
                if (startTicks === null) throw new NbdevError("dev_exited", `开发服务刚起就退出了，日志：${logPath}`);

                freshRecord = {
                    schema: PROC_SCHEMA,
                    runId,
                    kind: "dev",
                    checkout: checkout.root,
                    checkoutKey,
                    package: this.packageDir,
                    script: launchScript,
                    argv: ["bun", "run", launchScript],
                    readyPattern: this.readyPattern,
                    sample: false,
                    workId: null,
                    taskId: null,
                    logPath,
                    bootId,
                    startedAt: new Date().toISOString(),
                    startedBy,
                    supervisor: {pid: process.pid, startTicks: supervisorTicks},
                    pid,
                    pgid: pid,
                    startTicks,
                    descendants: [],
                    url: null,
                    readyAt: null,
                    lastProbeStatus: null,
                    stoppingAt: null,
                    stoppedBy: null,
                    endedAt: null,
                    endedReason: null,
                    exitCode: null,
                    signal: null,
                    leftovers: null,
                    leftoverPids: [],
                };
                await writeProcRecord(this.mainRoot, freshRecord);
            });
        } catch (error) {
            terminateUnregisteredChild(child);
            const message = error instanceof Error ? error.message : String(error);
            this.failedRuns.set(checkoutKey, {runId: "", message, at: this.now()});
            return {status: "failed", checkoutKey, baseUrl: null, message};
        }

        if (reusedRun !== null) {
            const picked = reusedRun as RunView;
            if (picked.readyAt && picked.url && await urlReady(picked.url)) {
                return {status: "ready", checkoutKey, baseUrl: picked.url, runId: picked.runId};
            }
            return {status: "starting", checkoutKey, baseUrl: picked.url, runId: picked.runId};
        }

        const spawned = freshRecord!;
        const spawnedChild = child!;
        this.lastUsedAt.set(checkoutKey, this.now());
        this.attachManagedWatcher(spawned, spawnedChild, childExited!);
        this.log(`PanelDevPool 已拉起 ${checkoutKey} 开发服务（${spawned.runId}）`);
        return {status: "starting", checkoutKey, baseUrl: null, runId: spawned.runId};
    }

    /** 后台监管受管子进程：读日志认就绪、定期快照后代、启动超时回收、退出收口与失败记录。 */
    private attachManagedWatcher(
        initial: ProcRecord,
        child: ChildProcess,
        exited: Promise<{code: number | null; signal: NodeJS.Signals | null; spawnError: Error | null}>,
    ): void {
        let record = initial;
        let leaderGone = child.exitCode !== null || child.signalCode !== null;
        let timedOut = false;
        void exited.then(() => {
            leaderGone = true;
        });

        const update = async (mutate: (entry: ProcRecord) => void) => {
            const next = await updateProcRecord(this.mainRoot, initial.runId, mutate, 2_000).catch(() => null);
            if (next) record = next;
        };

        const snapshotTimer = setInterval(() => {
            void (async () => {
                if (leaderGone || record.pid === null || record.startTicks === null) return;
                const found = await collectDescendants([{pid: record.pid, startTicks: record.startTicks}], record.descendants, record.pgid);
                const merged = mergeRefs(record.descendants, found);
                if (merged.length !== record.descendants.length) {
                    await update((entry) => {
                        entry.descendants = mergeRefs(entry.descendants, found);
                    });
                }
            })().catch(() => undefined);
        }, SNAPSHOT_INTERVAL_MS);
        snapshotTimer.unref?.();

        const entry: ManagedEntry = {
            runId: initial.runId,
            checkoutKey: initial.checkoutKey,
            checkoutRoot: initial.checkout,
            child,
            record: initial,
            stopping: false,
            snapshotTimer,
            done: Promise.resolve(),
        };

        const watchReady = async () => {
            const matcher = createReadyMatcher(this.readyPattern ? compileReadyPattern(this.readyPattern) : null);
            const splitter = new LineSplitter();
            const decoder = new TextDecoder();
            const startedAt = this.now();
            let offset = 0;
            let urlNoted = false;
            let nextProbe = 0;
            const handle = await open(initial.logPath, "r");
            try {
                while (!leaderGone && !entry.stopping && !this.stopped) {
                    if (this.now() - startedAt >= this.readyTimeoutMs) {
                        timedOut = true;
                        entry.stopping = true;
                        const snippet = await tailLogSnippet(initial.logPath);
                        const summary = `开发服务启动超时（超过 ${Math.ceil(this.readyTimeoutMs / 1000)} 秒未就绪）${snippet ? `\n${snippet}` : ""}`;
                        this.failedRuns.set(initial.checkoutKey, {runId: initial.runId, message: summary, at: this.now()});
                        this.log(`PanelDevPool 启动超时，回收 ${initial.checkoutKey}（${initial.runId}）`);
                        const latestRec = await updateProcRecord(this.mainRoot, initial.runId, (rec) => {
                            rec.stoppingAt ??= new Date().toISOString();
                            rec.stoppedBy = `${PANEL_DEV_POOL_OWNER_KEY}（启动超时回收）`;
                        }, 2_000).catch(() => null) ?? record;
                        await stopRunProcesses(latestRec, {graceMs: this.graceMs}).catch(() => undefined);
                        return;
                    }
                    const buffer = Buffer.alloc(64 * 1024);
                    for (;;) {
                        const {bytesRead} = await handle.read(buffer, 0, buffer.length, offset);
                        if (bytesRead === 0) break;
                        offset += bytesRead;
                        for (const line of splitter.push(decoder.decode(buffer.subarray(0, bytesRead), {stream: true}))) {
                            matcher.feed(stripAnsi(line));
                        }
                    }
                    const progress = matcher.progress();
                    if (progress.url && !urlNoted) {
                        urlNoted = true;
                        await update((rec) => {
                            rec.url = progress.url;
                        });
                    }
                    if (progress.url && progress.ready && Date.now() >= nextProbe) {
                        const status = await probeStatus(progress.url);
                        if (status !== null && readyStatus(status)) {
                            const readyUrl = progress.url;
                            await update((rec) => {
                                rec.url = readyUrl;
                                rec.readyAt ??= new Date().toISOString();
                                rec.lastProbeStatus = status;
                            });
                            entry.record = record;
                            this.failedRuns.delete(initial.checkoutKey);
                            return;
                        }
                        nextProbe = Date.now() + PROBE_INTERVAL_MS;
                    }
                    await sleep(TAIL_INTERVAL_MS);
                }
            } finally {
                await handle.close();
            }
        };

        const readyPromise = watchReady().catch(() => undefined);

        entry.done = (async () => {
            try {
                const {code, signal, spawnError} = await exited;
                await readyPromise;

                const members = await collectDescendants([], record.descendants, record.pgid);
                if (members.length > 0) {
                    await update((rec) => {
                        rec.descendants = mergeRefs(rec.descendants, members);
                    });
                }
                const latest = await readProcRecord(this.mainRoot, initial.runId) ?? record;
                const wasStopping = entry.stopping || latest.stoppingAt !== null;
                let leftoverPids: number[] = [];
                let leftoverRefs: ProcRef[] = [];
                const evaluation = await evaluateRun({...latest, endedAt: null}, latest.bootId);
                if (evaluation.groupAlive || evaluation.aliveDescendants.length > 0) {
                    const outcome = await stopRunProcesses(latest, {graceMs: this.graceMs});
                    leftoverPids = outcome.leftoverPids;
                    leftoverRefs = outcome.snapshot.filter((ref) => outcome.leftoverPids.includes(ref.pid));
                }

                await update((rec) => {
                    if (leftoverPids.length === 0) rec.endedAt ??= new Date().toISOString();
                    else rec.descendants = mergeRefs(rec.descendants, leftoverRefs);
                    rec.endedReason ??= wasStopping ? "stopped" : "exited";
                    rec.exitCode = code;
                    rec.signal = signal;
                    rec.leftoverPids = leftoverPids;
                });

                if (!timedOut && !wasStopping && latest.readyAt === null) {
                    const snippet = await tailLogSnippet(initial.logPath);
                    const reason = spawnError ? spawnError.message : `exit=${code ?? signal ?? "unknown"}`;
                    const summary = `开发服务提前退出（${reason}）${snippet ? `\n${snippet}` : ""}`;
                    this.failedRuns.set(initial.checkoutKey, {runId: initial.runId, message: summary, at: this.now()});
                }
            } finally {
                clearInterval(snapshotTimer);
                child.stdin?.destroy();
                this.managed.delete(initial.runId);
            }
        })();

        this.managed.set(initial.runId, entry);
    }

    private async stopRunRecord(record: ProcRecord, stoppedBy: string): Promise<void> {
        const entry = this.managed.get(record.runId);
        if (entry) entry.stopping = true;
        const latest = await updateProcRecord(this.mainRoot, record.runId, (rec) => {
            rec.stoppingAt ??= new Date().toISOString();
            rec.stoppedBy = stoppedBy;
        }, 2_000).catch(() => null) ?? record;

        const outcome = await stopRunProcesses(latest, {graceMs: this.graceMs});
        if (entry) {
            await Promise.race([entry.done, sleep(2_000)]);
        }
        await updateProcRecord(this.mainRoot, record.runId, (rec) => {
            rec.endedReason ??= "stopped";
            rec.leftoverPids = outcome.leftoverPids;
            if (outcome.leftoverPids.length > 0) {
                rec.descendants = mergeRefs(rec.descendants, outcome.snapshot.filter((ref) => outcome.leftoverPids.includes(ref.pid)));
            } else {
                rec.endedAt ??= new Date().toISOString();
            }
        }, 2_000).catch(() => undefined);
    }

    /** 回收超过 `idleMs` 无前台可见租约续期的 `panel:dev-pool` 受管实例。 */
    async sweepIdle(): Promise<string[]> {
        if (this.stopped) return [];
        return this.enqueue(async () => {
            const leased = this.activeLeasedCheckouts();
            const cutoff = this.now() - this.idleMs;
            const {runs} = await listProcRuns(this.mainRoot);
            const stopped: string[] = [];
            for (const run of runs) {
                if (run.state === "ended" || !this.isPanelOwned(run)) continue;
                if (leased.has(run.checkoutKey)) continue;
                const lastUsed = this.lastUsedAt.get(run.checkoutKey) ?? Date.parse(run.startedAt);
                if (lastUsed > cutoff) continue;
                this.log(`PanelDevPool 空闲休眠受管开发服务 ${run.checkoutKey}（${run.runId}）`);
                await this.stopRunRecord(run, `${PANEL_DEV_POOL_OWNER_KEY}（空闲休眠）`);
                stopped.push(run.runId);
            }
            return stopped;
        });
    }

    /** 查询当前活跃的 `panel:dev-pool` 受管服务与宿主机可用内存余量（供 `/api/meta` 状态槽展示）。 */
    async statusSnapshot(): Promise<LabPoolStatus> {
        const [{runs}, availableMiB] = await Promise.all([
            listProcRuns(this.mainRoot),
            this.readMemMiB(),
        ]);
        const managed: LabPoolManagedRun[] = runs
            .filter((run) => run.state !== "ended" && this.isPanelOwned(run))
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
            .map((run) => ({
                runId: run.runId,
                checkoutKey: run.checkoutKey,
                script: run.script,
                state: run.state as "starting" | "running" | "orphaned",
                url: run.url,
                startedAt: run.startedAt,
                lightMode: run.script === DEFAULT_LIGHT_DEV_SCRIPT,
            }));
        const warmLimit = availableMiB !== null && availableMiB > MEM_WARM_DUAL_THRESHOLD_MIB
            ? MAX_SAME_PAGE_DUAL_DEVS
            : MAX_PANEL_MANAGED_DEVS;
        return {managed, availableMiB, warmLimit};
    }

    /** 立即休眠全部 `panel:dev-pool` 受管服务（绝不触碰外部 Agent CLI 服务）；之后仍可按需重新唤醒。 */
    async sleepAll(): Promise<{stopped: string[]; availableMiB: number | null}> {
        if (this.stopped) return {stopped: [], availableMiB: await this.readMemMiB()};
        return this.enqueue(async () => {
            this.leases.clear();
            const stopped: string[] = [];
            const seen = new Set<string>();
            const entries = [...this.managed.values()];
            for (const entry of entries) {
                seen.add(entry.runId);
                this.log(`PanelDevPool 立即休眠受管开发服务 ${entry.checkoutKey}（${entry.runId}）`);
                await this.stopRunRecord(entry.record, `${PANEL_DEV_POOL_OWNER_KEY}（手动立即休眠）`);
                stopped.push(entry.runId);
            }
            const {runs} = await listProcRuns(this.mainRoot);
            for (const run of runs) {
                if (run.state === "ended" || !this.isPanelOwned(run) || seen.has(run.runId)) continue;
                this.log(`PanelDevPool 立即休眠受管开发服务 ${run.checkoutKey}（${run.runId}）`);
                await this.stopRunRecord(run, `${PANEL_DEV_POOL_OWNER_KEY}（手动立即休眠）`);
                stopped.push(run.runId);
            }
            const availableMiB = await this.readMemMiB();
            return {stopped, availableMiB};
        });
    }

    /** 面板退出时收口全部 `panel:dev-pool` 受管实例，不留孤儿进程。 */
    async stopAll(): Promise<void> {
        this.stopped = true;
        if (this.idleTimer !== null) {
            clearInterval(this.idleTimer);
            this.idleTimer = null;
        }
        await this.enqueue(async () => {
            const entries = [...this.managed.values()];
            for (const entry of entries) {
                await this.stopRunRecord(entry.record, `${PANEL_DEV_POOL_OWNER_KEY}（面板退出）`);
            }
            // 另核对磁盘上登记为本面板进程拉起的受管运行，确保零遗漏。
            const {runs} = await listProcRuns(this.mainRoot);
            for (const run of runs) {
                if (run.state === "ended" || !this.isPanelOwned(run)) continue;
                if (run.supervisor.pid !== process.pid) continue;
                await this.stopRunRecord(run, `${PANEL_DEV_POOL_OWNER_KEY}（面板退出）`);
            }
            await Promise.race([
                Promise.all(entries.map((entry) => entry.done)),
                sleep(STOP_ALL_WAIT_TIMEOUT_MS),
            ]);
        });
    }
}
