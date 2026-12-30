import {mkdir, readdir, rm, stat} from "node:fs/promises";
import {randomBytes} from "node:crypto";
import {basename, join} from "node:path";
import {
    acquireHeavySlot,
    shouldSkipVitestHeavySlot,
    type HeavySlot,
} from "@notnotype/neuro-book-test-support/heavy-lock";
import {
    resolveAgentTempRoot,
    resolveAgentTestRoot,
    resolveSystemTempRoot,
} from "@notnotype/neuro-book-test-support/paths";
import {TEST_HOST_PATHS_DIR} from "@notnotype/neuro-book-test-support/test-path";
import {TEST_RUN_ID_ENV} from "@notnotype/neuro-book-test-support/process";

export {vitestMaxWorkers} from "@notnotype/neuro-book-test-support/runner-limits";

const STALE_WINDOW_MS = 24 * 60 * 60 * 1000;
const TEST_RUN_DIR = "vitest";

/** Vitest `globalSetup` 传入的最小项目上下文形状，不依赖 Vitest 内部实现类。 */
export interface VitestGlobalSetupProject {
    readonly config?: {readonly root?: string};
    readonly vitest?: {
        readonly config?: {
            readonly watch?: boolean;
            readonly ui?: boolean;
            readonly testNamePattern?: RegExp | string;
        };
    };
}

let activeHeavySlot: HeavySlot | null = null;

/**
 * Vitest worker setup：把所有 os.tmpdir()/mkdtemp(tmpdir()) 收敛到受控 Agent Temp。
 * 该模块由各配置同时作为 globalSetup 和 setupFiles 使用；worker import 时
 * `NBOOK_TEST_RUN_ID` 已由 global setup 设置，直接配置当前 run 根。
 */
configureWorkerTempRoot();

function vitestSlotLabel(root: string | undefined): string {
    const name = root ? basename(root) : basename(process.cwd());
    return `vitest:${name || "tests"}`;
}

async function releaseActiveHeavySlot(): Promise<void> {
    const slot = activeHeavySlot;
    activeHeavySlot = null;
    if (slot !== null) await slot.release();
}

/** Vitest globalSetup：先按规则占重任务槽，再建立 run id 并回收超时的旧 run 根。 */
export async function setup(project?: VitestGlobalSetupProject): Promise<void> {
    const vitestConfig = project?.vitest?.config;
    const skipHeavy = shouldSkipVitestHeavySlot({
        watch: vitestConfig?.watch,
        ui: vitestConfig?.ui,
        testNamePattern: vitestConfig?.testNamePattern,
        argv: process.argv.slice(2),
        env: process.env,
    });
    if (!skipHeavy && activeHeavySlot === null) {
        activeHeavySlot = await acquireHeavySlot({label: vitestSlotLabel(project?.config?.root)});
    }

    try {
        // Worker 会把 TMPDIR/TEMP/TMP 改写到 run 根；必须先固定宿主锚点，
        // 否则 worker 内 resolveAgentTempRoot() 漂移到 run 根，testHostPath() 指向未创建的 test-paths。
        process.env.NBOOK_HOST_SYSTEM_TEMP_ROOT ??= resolveSystemTempRoot();
        const runId = process.env[TEST_RUN_ID_ENV] ?? randomBytes(4).toString("hex");
        process.env[TEST_RUN_ID_ENV] = runId;
        const root = resolveAgentTestRoot(runId);
        await mkdir(root, {recursive: true});
        process.env.NBOOK_TEST_TMPDIR = root;
        await mkdir(join(resolveAgentTempRoot(), TEST_HOST_PATHS_DIR), {recursive: true});

        const testRoot = join(resolveAgentTempRoot(), TEST_RUN_DIR);
        await mkdir(testRoot, {recursive: true});
        const now = Date.now();
        const entries = await readdir(testRoot, {withFileTypes: true}).catch(() => []);
        await Promise.all(entries.map(async (entry) => {
            if (!entry.isDirectory() || entry.name === runId) return;
            const candidate = join(testRoot, entry.name);
            const info = await stat(candidate).catch(() => null);
            if (info?.isDirectory() && now - info.mtimeMs > STALE_WINDOW_MS) {
                await rm(candidate, {recursive: true, force: true}).catch(() => undefined);
            }
        }));
    } catch (error) {
        await releaseActiveHeavySlot();
        throw error;
    }
}

/** Vitest global teardown：删除当前 run 的受控根，并释放本次运行占用的重任务槽。 */
export async function teardown(): Promise<void> {
    try {
        const runId = process.env[TEST_RUN_ID_ENV];
        if (!runId) return;
        await rm(resolveAgentTestRoot(runId), {recursive: true, force: true}).catch(() => undefined);
    } finally {
        await releaseActiveHeavySlot();
    }
}

function configureWorkerTempRoot(): void {
    const runId = process.env[TEST_RUN_ID_ENV];
    if (!runId) return;
    const controlledRoot = resolveAgentTestRoot(runId);
    process.env.TMPDIR = controlledRoot;
    process.env.TEMP = controlledRoot;
    process.env.TMP = controlledRoot;
    process.env.NBOOK_TEST_TMPDIR = controlledRoot;
}
