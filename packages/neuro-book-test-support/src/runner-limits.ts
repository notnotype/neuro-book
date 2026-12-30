/**
 * Vitest 与 Playwright 的进程并发上限单一定义（docs/testing/README.md 的“重任务锁”）。
 *
 * 本机多会话并行开发时，不加限制的测试运行器会按核数拉起大量 worker / 浏览器进程，把机器压到高负载并导致其它会话超时误报。
 * 这里给出保守的本机默认值（Vitest 2、Playwright 1），允许经环境变量放宽，且在 CI 环境保持运行器原有并发（返回 undefined）。
 */

export const DEFAULT_LOCAL_VITEST_MAX_WORKERS = 2;
export const DEFAULT_LOCAL_PLAYWRIGHT_WORKERS = 1;

export const VITEST_MAX_WORKERS_ENV = "NBOOK_VITEST_MAX_WORKERS";
export const VITEST_MAX_WORKERS_FALLBACK_ENV = "VITEST_MAX_WORKERS";
export const PLAYWRIGHT_WORKERS_ENV = "NBOOK_PLAYWRIGHT_WORKERS";
export const PLAYWRIGHT_WORKERS_FALLBACK_ENV = "PLAYWRIGHT_WORKERS";

const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/u;
const PERCENTAGE_PATTERN = /^(?:[1-9]\d?|100)%$/u;

/** 判断当前是否处于 CI 环境（标准 `CI` 环境变量非空且不为 `0` / `false`）。 */
export function isCiEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
    const raw = env.CI?.trim().toLowerCase();
    return raw !== undefined && raw !== "" && raw !== "0" && raw !== "false";
}

function parseWorkerLimit(raw: string, source: string): number | string | undefined {
    const value = raw.trim();
    if (value === "0") return undefined;
    if (POSITIVE_INTEGER_PATTERN.test(value)) return Number(value);
    if (PERCENTAGE_PATTERN.test(value)) return value;
    throw new Error(`${source} must be a positive integer, percentage (1%-100%), or 0 for unlimited; received: ${raw}`);
}

function resolveWorkerLimit(
    env: NodeJS.ProcessEnv,
    primaryEnv: string,
    fallbackEnv: string,
    localDefault: number,
): number | string | undefined {
    const primary = env[primaryEnv]?.trim();
    if (primary !== undefined && primary !== "") return parseWorkerLimit(primary, primaryEnv);
    const fallback = env[fallbackEnv]?.trim();
    if (fallback !== undefined && fallback !== "") return parseWorkerLimit(fallback, fallbackEnv);
    return isCiEnvironment(env) ? undefined : localDefault;
}

/**
 * Vitest `test.maxWorkers` 的默认值：本机为 2，CI 为 undefined（沿用 Vitest 默认并发）。
 * 可通过 `NBOOK_VITEST_MAX_WORKERS` 或 `VITEST_MAX_WORKERS` 覆盖（前者优先；正整数、1%-100% 百分比或 `0` 表示不限）。
 */
export function vitestMaxWorkers(env: NodeJS.ProcessEnv = process.env): number | string | undefined {
    return resolveWorkerLimit(env, VITEST_MAX_WORKERS_ENV, VITEST_MAX_WORKERS_FALLBACK_ENV, DEFAULT_LOCAL_VITEST_MAX_WORKERS);
}

/**
 * Playwright `workers` 的默认值：本机为 1，CI 为 undefined（沿用 Playwright 默认并发）。
 * 可通过 `NBOOK_PLAYWRIGHT_WORKERS` 或 `PLAYWRIGHT_WORKERS` 覆盖（前者优先；正整数、1%-100% 百分比或 `0` 表示不限）。
 */
export function playwrightWorkers(env: NodeJS.ProcessEnv = process.env): number | string | undefined {
    return resolveWorkerLimit(env, PLAYWRIGHT_WORKERS_ENV, PLAYWRIGHT_WORKERS_FALLBACK_ENV, DEFAULT_LOCAL_PLAYWRIGHT_WORKERS);
}
