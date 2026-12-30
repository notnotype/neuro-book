/**
 * Vitest 与 Playwright 的进程并发上限单一定义（docs/testing/README.md 的“重任务锁”）。
 *
 * 本机多会话并行开发时，不加限制的测试运行器会按核数拉起大量 worker / 浏览器进程，把机器压到高负载并导致其它会话超时误报。
 * 这里给出保守的本机默认值（Vitest 2、Playwright 1），允许经环境变量放宽，同时保证 CI 并发与 master 原配置完全一致：
 * - Playwright 全仓配置在 master 原即为 workers: 1，CI 默认保持 1（避免端口、状态根与浏览器并行冲突）；
 * - Vitest 包配置在 master 未设 maxWorkers，CI 默认返回 undefined（沿用 Vitest 默认并发）；
 * - 像 scripts/vitest.config.ts 这样在 master 原本写死 maxWorkers: 2 的配置，可通过 ciDefault: 2 在 CI 保持原值。
 *
 * 注意 Vitest 4.1+ 的一项行为：Vitest 在解析完配置文件后会执行
 * `if (process.env.VITEST_MAX_WORKERS) resolved.maxWorkers = Number.parseInt(process.env.VITEST_MAX_WORKERS)`，
 * 这会让 `VITEST_MAX_WORKERS=2` 覆盖配置里由 `NBOOK_VITEST_MAX_WORKERS` 放宽的值，并把 `50%` 错解成 50、`0` 错解成 0。
 * 因此当 `vitestMaxWorkers()` 直接读取 `process.env` 时，会消费并移除 `process.env.VITEST_MAX_WORKERS`（同时模块内缓存原值以防配置重载丢失），
 * 让 Vitest 严格按本函数返回的 `maxWorkers`（整数、按核数算的百分比或 undefined）运行。
 */

export const DEFAULT_LOCAL_VITEST_MAX_WORKERS = 2;
export const DEFAULT_LOCAL_PLAYWRIGHT_WORKERS = 1;

export const VITEST_MAX_WORKERS_ENV = "NBOOK_VITEST_MAX_WORKERS";
export const VITEST_MAX_WORKERS_FALLBACK_ENV = "VITEST_MAX_WORKERS";
export const PLAYWRIGHT_WORKERS_ENV = "NBOOK_PLAYWRIGHT_WORKERS";
export const PLAYWRIGHT_WORKERS_FALLBACK_ENV = "PLAYWRIGHT_WORKERS";

export interface WorkerLimitOptions {
    /** CI 环境未显式设置覆盖变量时的缺省并发值；Vitest 默认 undefined，Playwright 默认 1。 */
    readonly ciDefault?: number | string;
}

const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/u;
const PERCENTAGE_PATTERN = /^(?:[1-9]\d?|100)%$/u;

// 仅在配置加载阶段消费并删除 `process.env.VITEST_MAX_WORKERS` 时缓存其原始值，避免 watch 模式重载配置时丢失。
let consumedProcessVitestMaxWorkers: string | undefined;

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

/**
 * Vitest `test.maxWorkers` 的默认值：本机为 2，CI 为 `options.ciDefault`（缺省 undefined，沿用 Vitest 默认并发）。
 * 可通过 `NBOOK_VITEST_MAX_WORKERS` 或 `VITEST_MAX_WORKERS` 覆盖（前者优先；正整数、1%-100% 百分比或 `0` 表示不限）。
 */
export function vitestMaxWorkers(
    env: NodeJS.ProcessEnv = process.env,
    options?: WorkerLimitOptions,
): number | string | undefined {
    const isLiveProcessEnv = env === process.env;
    const rawFallback = env[VITEST_MAX_WORKERS_FALLBACK_ENV];
    if (isLiveProcessEnv && rawFallback !== undefined && rawFallback.trim() !== "") {
        consumedProcessVitestMaxWorkers = rawFallback;
        // 阻止 Vitest 在 resolveConfig 末尾用 parseInt(process.env.VITEST_MAX_WORKERS) 覆盖本函数算出的值。
        delete process.env[VITEST_MAX_WORKERS_FALLBACK_ENV];
    }

    const primary = env[VITEST_MAX_WORKERS_ENV]?.trim();
    if (primary !== undefined && primary !== "") return parseWorkerLimit(primary, VITEST_MAX_WORKERS_ENV);

    const effectiveFallback = (rawFallback ?? (isLiveProcessEnv ? consumedProcessVitestMaxWorkers : undefined))?.trim();
    if (effectiveFallback !== undefined && effectiveFallback !== "") {
        return parseWorkerLimit(effectiveFallback, VITEST_MAX_WORKERS_FALLBACK_ENV);
    }

    return isCiEnvironment(env) ? options?.ciDefault : DEFAULT_LOCAL_VITEST_MAX_WORKERS;
}

/**
 * Playwright `workers` 的默认值：本机为 1，CI 缺省保持 1（与 master 一致，避免多 worker 争用端口与状态根）。
 * 可通过 `NBOOK_PLAYWRIGHT_WORKERS` 或 `PLAYWRIGHT_WORKERS` 覆盖（前者优先；正整数、1%-100% 百分比或 `0` 表示不限）。
 */
export function playwrightWorkers(
    env: NodeJS.ProcessEnv = process.env,
    options?: WorkerLimitOptions,
): number | string | undefined {
    const primary = env[PLAYWRIGHT_WORKERS_ENV]?.trim();
    if (primary !== undefined && primary !== "") return parseWorkerLimit(primary, PLAYWRIGHT_WORKERS_ENV);

    const fallback = env[PLAYWRIGHT_WORKERS_FALLBACK_ENV]?.trim();
    if (fallback !== undefined && fallback !== "") return parseWorkerLimit(fallback, PLAYWRIGHT_WORKERS_FALLBACK_ENV);

    return isCiEnvironment(env) ? (options?.ciDefault ?? DEFAULT_LOCAL_PLAYWRIGHT_WORKERS) : DEFAULT_LOCAL_PLAYWRIGHT_WORKERS;
}
