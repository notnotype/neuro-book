/**
 * `release:prepare` 的一项只读检查：生产写入口地址定下之后，发布流水线的冒烟作业起的发行构建会出网、显示遥测告知，所以每个冒烟作业都要
 * 在作业级设 `NBOOK_TELEMETRY=off`（docs/specs/telemetry/client.md“输入与前置条件”）。地址还空着时发行构建本来就不发，跳过。
 * 冒烟脚本自己启动时也查一遍（`smokeTelemetryProblem`）：这里的扫描是第二道，防的是作业改了写法、脚本那一道之外的步骤也起应用。
 *
 * 地址按 `build.ts` 里那一行读（写法见那里的注释）；冒烟作业是有一步的 `run` 调了 `release:smoke` 或 `desktop/scripts/smoke*` 的作业，
 * 作业调用本仓库的另一个工作流（`uses: ./.github/workflows/x.yml`）时按那个工作流里的作业看。读不出那一行、一个冒烟作业都没找到时
 * 也报：检查跟不上文件的写法时不能静默放过。
 */

import {parse} from "yaml";

export const TELEMETRY_BUILD_TS = "packages/neuro-book/src/plugins/telemetry/backend/build.ts";
export const RELEASE_WORKFLOW = ".github/workflows/release.yml";

/**
 * 关掉遥测的环境变量。名字与取值是跨版本的合同，定义在应用包里（`packages/neuro-book/src/shared/telemetry-env.ts`）；脚本不跨包引
 * 源码，在这里照抄，两边要一起改。
 */
const TELEMETRY_ENV = "NBOOK_TELEMETRY";

const ORIGIN_LINE = /^export const PRODUCTION_INGEST_ORIGIN = "([^"]*)";$/mu;
const SMOKE_RUN = /release:smoke|desktop\/scripts\/smoke/u;
const LOCAL_WORKFLOW = /^\.\/(\.github\/workflows\/[^@]+\.ya?ml)$/u;

type Job = {readonly uses?: unknown; readonly env?: unknown; readonly steps?: unknown};

/**
 * 冒烟脚本启动时的检查（`release:smoke`）：`env` 里遥测没关就交回给人看的错误，关了交回 null。不看生产写入口地址定没定：冒烟起的
 * 发行构建照样会显示告知，地址定下之后还会出网，脚本不该靠那一行的写法放行。
 */
export function smokeTelemetryProblem(env: Readonly<Record<string, string | undefined>>): string | null {
    if (turnsOffValue(env[TELEMETRY_ENV])) return null;
    return `遥测没有关：冒烟起的发行构建会显示遥测告知，生产写入口地址定下之后还会出网。先设 ${TELEMETRY_ENV}=off 再跑：发布流水线在跑冒烟的作业级 env 里写 ${TELEMETRY_ENV}: "off"（不只写在某一步上）；本机在命令前加 ${TELEMETRY_ENV}=off（PowerShell 先执行 $env:${TELEMETRY_ENV} = "off"）`;
}

/** `build.ts` 里的生产写入口地址；读不出那一行为 null。 */
export function productionIngestOrigin(buildTs: string): string | null {
    return ORIGIN_LINE.exec(buildTs)?.[1] ?? null;
}

/**
 * 交回问题（空数组是通过）。`workflows` 是工作流文件的路径（仓库根相对，如 `.github/workflows/release.yml`）到内容；要有
 * `release.yml` 与它调用的本仓库工作流。
 */
export function telemetrySmokeProblems(input: {readonly buildTs: string; readonly workflows: ReadonlyMap<string, string>}): string[] {
    const origin = productionIngestOrigin(input.buildTs);
    if (origin === null) return [`${TELEMETRY_BUILD_TS} 里读不出 PRODUCTION_INGEST_ORIGIN 那一行：没法判冒烟要不要关掉遥测`];
    if (origin === "") return [];
    const problems: string[] = [];
    const smokeJobs: string[] = [];
    const visit = (path: string, via: string | null): void => {
        const text = input.workflows.get(path);
        if (text === undefined) {
            problems.push(`读不到 ${path}${via === null ? "" : `（${via} 调用的工作流）`}`);
            return;
        }
        const jobs = (parse(text) as {jobs?: Record<string, Job>} | null)?.jobs ?? {};
        for (const [name, job] of Object.entries(jobs)) {
            const label = `${path} 的 ${name}`;
            const local = typeof job.uses === "string" ? LOCAL_WORKFLOW.exec(job.uses)?.[1] : undefined;
            if (local !== undefined) {
                // 只跟一层：被调用的工作流再调别的时不再跟（本仓库没有这样的）。
                if (via === null) visit(local, label);
                continue;
            }
            if (!runsSmoke(job)) continue;
            smokeJobs.push(label);
            if (!turnsOff(job.env)) problems.push(`${label} 跑冒烟，作业级没有设 ${TELEMETRY_ENV}: "off"：生产写入口地址已定，冒烟起的发行构建会出网`);
        }
    };
    visit(RELEASE_WORKFLOW, null);
    if (smokeJobs.length === 0 && problems.length === 0) problems.push(`${RELEASE_WORKFLOW} 里没找到冒烟作业（调用 release:smoke 或 desktop/scripts/smoke* 的步骤）：检查跟不上工作流的写法了`);
    return problems;
}

function runsSmoke(job: Job): boolean {
    if (!Array.isArray(job.steps)) return false;
    return job.steps.some((step: unknown) => typeof step === "object" && step !== null && typeof (step as {run?: unknown}).run === "string" && SMOKE_RUN.test((step as {run: string}).run));
}

/** 作业级的 `env` 关掉了遥测。 */
function turnsOff(env: unknown): boolean {
    if (typeof env !== "object" || env === null) return false;
    return turnsOffValue((env as Record<string, unknown>)[TELEMETRY_ENV]);
}

/** 与应用读它的方式相同（`envTurnsOff`）：去掉首尾空白、不分大小写，是 `off`。 */
function turnsOffValue(value: unknown): boolean {
    return typeof value === "string" && value.trim().toLowerCase() === "off";
}
