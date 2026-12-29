import {execFile} from "node:child_process";
import {readFile} from "node:fs/promises";
import {cpus} from "node:os";
import {promisify} from "node:util";
import type {HostTelemetrySnapshot, QuotaSnapshot} from "./types.js";

const execFileAsync = promisify(execFile);

/**
 * 宿主机只读遥测与 Orca 配额采样器：
 * - 读取 `/proc/meminfo` 与 `/proc/loadavg`（纯只读文件，不启重进程）；
 * - 维护 60–90 秒未舍入 KiB 环形滑窗（入窗间隔 >= 5s，跨窗 >= 30s 才算每分钟均值；冷启动不短窗外推，除非累计净增已超 256 MiB）；
 * - 当策略 `quotaSource === "orca-account-api"` 时只调用固定命令 `orca account list --json`（严禁执行配置里的任意 shell 命令）。
 */

export type SwapWindowSample = {
    readonly swapUsedKiB: number;
    readonly sampledAtMs: number;
};

const MIN_SAMPLE_SPACING_MS = 5_000;
const MIN_RATE_SPAN_MS = 30_000;
const TARGET_WINDOW_MS = 60_000;
const MAX_WINDOW_AGE_MS = 90_000;
const COLD_START_SPIKE_MIB = 256;

/** 60–90s Swap 滑窗速率计算器（MF-1）：隔离高频轮询与舍入放大，消除 `-7050M/m` 与瞬时 26 MiB 误降档。 */
export class SwapRateWindow {
    private samples: SwapWindowSample[] = [];

    record(swapUsedKiB: number, nowMs: number): number {
        const cleanKiB = Math.max(0, swapUsedKiB);
        const last = this.samples.at(-1);
        if (!last || (nowMs - last.sampledAtMs) >= MIN_SAMPLE_SPACING_MS) {
            this.samples.push({swapUsedKiB: cleanKiB, sampledAtMs: nowMs});
        }
        const cutoff = nowMs - MAX_WINDOW_AGE_MS;
        this.samples = this.samples.filter((s) => s.sampledAtMs >= cutoff);
        return this.computeRateMiBPerMin(cleanKiB, nowMs);
    }

    computeRateMiBPerMin(currentSwapUsedKiB: number, nowMs: number): number {
        if (this.samples.length === 0) return 0;
        const oldest = this.samples[0]!;
        const maxSpanMs = nowMs - oldest.sampledAtMs;

        // 冷启动窗口未满 30s：绝不拿极短 dt 外推放大；仅当窗口期内累计净增已超 256 MiB 时如实上报净增
        if (maxSpanMs < MIN_RATE_SPAN_MS) {
            const deltaMiB = (currentSwapUsedKiB - oldest.swapUsedKiB) / 1024;
            return deltaMiB > COLD_START_SPIKE_MIB ? Number(deltaMiB.toFixed(1)) : 0;
        }

        // 在满足 >= 30s 跨度的历史样本里，挑选最接近 60s 前的基线样本
        let baseline = oldest;
        let bestDist = Math.abs((nowMs - oldest.sampledAtMs) - TARGET_WINDOW_MS);
        for (const s of this.samples) {
            const span = nowMs - s.sampledAtMs;
            if (span < MIN_RATE_SPAN_MS) continue;
            const dist = Math.abs(span - TARGET_WINDOW_MS);
            if (dist < bestDist) {
                baseline = s;
                bestDist = dist;
            }
        }
        const elapsedMin = (nowMs - baseline.sampledAtMs) / 60_000;
        if (elapsedMin <= 0) return 0;
        const deltaMiB = (currentSwapUsedKiB - baseline.swapUsedKiB) / 1024;
        return Number((deltaMiB / elapsedMin).toFixed(1));
    }

    size(): number {
        return this.samples.length;
    }
}

export async function sampleHostTelemetry(options: {
    now?: Date;
    swapWindow?: SwapRateWindow;
} = {}): Promise<HostTelemetrySnapshot> {
    const now = options.now ?? new Date();
    const nowMs = now.getTime();
    const sampledAt = now.toISOString();
    const cpuCores = Math.max(1, cpus().length);

    try {
        const [memText, loadText] = await Promise.all([
            readFile("/proc/meminfo", "utf8"),
            readFile("/proc/loadavg", "utf8"),
        ]);
        const mem = parseMeminfo(memText);
        const [load1m, load5m, load15m] = parseLoadavg(loadText);
        const swapUsedKiB = Math.max(0, mem.swapTotalKiB - mem.swapFreeKiB);
        const swapTotalGiB = mem.swapTotalKiB / (1024 * 1024);
        const swapUsedGiB = swapUsedKiB / (1024 * 1024);

        const swapGrowthMiBPerMin = options.swapWindow
            ? options.swapWindow.record(swapUsedKiB, nowMs)
            : 0;

        return {
            sampledAt,
            stale: false,
            cpuCores,
            totalMemoryGiB: Number(mem.totalMemoryGiB.toFixed(2)),
            availableMemoryGiB: Number(mem.availableMemoryGiB.toFixed(2)),
            swapTotalGiB: Number(swapTotalGiB.toFixed(2)),
            swapUsedGiB: Number(swapUsedGiB.toFixed(2)),
            swapGrowthMiBPerMin,
            load1m,
            load5m,
            load15m,
            limitingGate: "hardCap",
        };
    } catch {
        return {
            sampledAt,
            stale: true,
            cpuCores,
            totalMemoryGiB: 1,
            availableMemoryGiB: 0,
            swapTotalGiB: 0,
            swapUsedGiB: 0,
            swapGrowthMiBPerMin: 0,
            load1m: 0,
            load5m: 0,
            load15m: 0,
            limitingGate: "staleTelemetry",
        };
    }
}

function parseMeminfo(text: string): {
    totalMemoryGiB: number;
    availableMemoryGiB: number;
    swapTotalKiB: number;
    swapFreeKiB: number;
} {
    const readKiB = (key: string): number => {
        const match = new RegExp(`^${key}:\\s+(\\d+)\\s+kB$`, "mu").exec(text);
        return match ? Number(match[1]) : 0;
    };
    const toGiB = (kib: number) => kib / (1024 * 1024);
    const total = toGiB(readKiB("MemTotal"));
    const avail = toGiB(readKiB("MemAvailable"));
    return {
        totalMemoryGiB: Math.max(0.1, total),
        availableMemoryGiB: Math.max(0, avail),
        swapTotalKiB: Math.max(0, readKiB("SwapTotal")),
        swapFreeKiB: Math.max(0, readKiB("SwapFree")),
    };
}

function parseLoadavg(text: string): [number, number, number] {
    const parts = text.trim().split(/\s+/u);
    return [Number(parts[0] ?? 0) || 0, Number(parts[1] ?? 0) || 0, Number(parts[2] ?? 0) || 0];
}

/** 将 Unix 毫秒/秒数字或日期字符串安全规范为 ISO 8601 字符串，杜绝 `Date.parse(number)` 变 `NaN`。 */
export function normalizeTimestampIso(raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "number") {
        if (!Number.isFinite(raw) || raw <= 0) return null;
        // 小于 1e11 视为 Unix 秒，否则视为毫秒
        const ms = raw < 1e11 ? raw * 1000 : raw;
        const d = new Date(ms);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const parsed = Date.parse(trimmed);
        return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
    }
    return null;
}

type FlatBucket = {
    id?: string;
    name?: string;
    usedPercent?: number | null;
    windowMinutes?: number | null;
    resetsAt?: unknown;
    session?: {usedPercent?: number | null; resetsAt?: unknown} | null;
    weekly?: {usedPercent?: number | null; resetsAt?: unknown} | null;
};

type ProviderLimit = {
    status?: string;
    updatedAt?: unknown;
    session?: {usedPercent?: number | null; resetsAt?: unknown} | null;
    weekly?: {usedPercent?: number | null; resetsAt?: unknown} | null;
    buckets?: FlatBucket[];
};

function readPct(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const UPSTREAM_CACHE_MAX_AGE_MS = 2 * 60 * 60 * 1000;

function isUpstreamStale(updatedAt: unknown, nowMs: number): boolean {
    const iso = normalizeTimestampIso(updatedAt);
    if (!iso) return false;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return false;
    return (nowMs - ms) > UPSTREAM_CACHE_MAX_AGE_MS;
}

/** 纯函数解析真实 `orca account list --json` 输出（支持扁平 `antigravity.buckets` 配对组装与 Unix 毫秒时间戳转 ISO）。 */
export function parseOrcaAccountList(stdout: string, nowIso = new Date().toISOString()): QuotaSnapshot[] {
    const parsed = JSON.parse(stdout) as {
        result?: {rateLimits?: Record<string, ProviderLimit | undefined>};
        rateLimits?: Record<string, ProviderLimit | undefined>;
    };
    const limits = parsed.result?.rateLimits ?? parsed.rateLimits ?? {};
    const quotas: QuotaSnapshot[] = [];
    const nowMs = Date.parse(nowIso) || Date.now();

    const agy = limits.antigravity;
    if (agy && agy.status !== "unavailable") {
        // sampledAt 记录本次成功向 orca CLI 采样的时刻；Orca 自身上游缓存常按 5-15 分钟刷新，
        // 仅在上游 updatedAt 明显过旧（> 2h）时标 stale，避免误把实时在线桶判成 unknown。
        const agyStale = isUpstreamStale(agy.updatedAt, nowMs);
        if (Array.isArray(agy.buckets) && agy.buckets.length > 0) {
            // 将扁平 4 项（gemini-5h + gemini-weekly、3p-5h + 3p-weekly）配对组装为策略桶名
            const paired = new Map<string, {
                bucket: string;
                fiveHourUsedPct: number | null;
                fiveHourResetAt: string | null;
                sevenDayUsedPct: number | null;
                sevenDayResetAt: string | null;
                note: string | null;
            }>();
            const mapBucketTarget = (id: string): {bucket: string; window: "5h" | "7d" | "both"; note: string | null} => {
                const lower = id.toLowerCase();
                if (lower === "gemini-5h") return {bucket: "antigravity:gemini-weekly", window: "5h", note: "Gemini 主力桶"};
                if (lower === "gemini-weekly") return {bucket: "antigravity:gemini-weekly", window: "7d", note: "Gemini 主力桶"};
                if (lower === "3p-5h") return {bucket: "antigravity:3p-claude-gpt", window: "5h", note: "3p 备选桶"};
                if (lower === "3p-weekly") return {bucket: "antigravity:3p-claude-gpt", window: "7d", note: "3p 备选桶"};
                if (lower.endsWith("-5h")) return {bucket: `antigravity:${lower.slice(0, -3)}`, window: "5h", note: null};
                if (lower.endsWith("-weekly")) return {bucket: `antigravity:${lower.slice(0, -7)}`, window: "7d", note: null};
                return {bucket: `antigravity:${id}`, window: "both", note: null};
            };

            for (const b of agy.buckets) {
                const rawId = b.id ?? b.name ?? "unknown";
                const mapped = mapBucketTarget(rawId);
                const cur = paired.get(mapped.bucket) ?? {
                    bucket: mapped.bucket,
                    fiveHourUsedPct: null,
                    fiveHourResetAt: null,
                    sevenDayUsedPct: null,
                    sevenDayResetAt: null,
                    note: mapped.note,
                };
                if (b.session || b.weekly) {
                    if (b.session) {
                        cur.fiveHourUsedPct = readPct(b.session.usedPercent);
                        cur.fiveHourResetAt = normalizeTimestampIso(b.session.resetsAt);
                    }
                    if (b.weekly) {
                        cur.sevenDayUsedPct = readPct(b.weekly.usedPercent);
                        cur.sevenDayResetAt = normalizeTimestampIso(b.weekly.resetsAt);
                    }
                } else {
                    const pct = readPct(b.usedPercent);
                    const reset = normalizeTimestampIso(b.resetsAt);
                    const isWeekly = mapped.window === "7d" || (typeof b.windowMinutes === "number" && b.windowMinutes >= 1440);
                    if (isWeekly) {
                        cur.sevenDayUsedPct = pct;
                        cur.sevenDayResetAt = reset;
                    } else {
                        cur.fiveHourUsedPct = pct;
                        cur.fiveHourResetAt = reset;
                    }
                }
                paired.set(mapped.bucket, cur);
            }

            for (const item of paired.values()) {
                quotas.push({
                    provider: "antigravity",
                    bucket: item.bucket,
                    sampledAt: nowIso,
                    stale: agyStale,
                    fiveHourUsedPct: item.fiveHourUsedPct,
                    fiveHourResetAt: item.fiveHourResetAt,
                    sevenDayUsedPct: item.sevenDayUsedPct,
                    sevenDayResetAt: item.sevenDayResetAt,
                    status: "healthy",
                    activeModeNote: item.note,
                });
            }
        } else if (agy.session || agy.weekly) {
            quotas.push({
                provider: "antigravity",
                bucket: "antigravity:gemini-weekly",
                sampledAt: nowIso,
                stale: agyStale,
                fiveHourUsedPct: readPct(agy.session?.usedPercent),
                fiveHourResetAt: normalizeTimestampIso(agy.session?.resetsAt),
                sevenDayUsedPct: readPct(agy.weekly?.usedPercent),
                sevenDayResetAt: normalizeTimestampIso(agy.weekly?.resetsAt),
                status: "healthy",
                activeModeNote: null,
            });
        }
    }

    const claude = limits.claude;
    if (claude && claude.status !== "unavailable" && (claude.session || claude.weekly)) {
        quotas.push({
            provider: "claude",
            bucket: "claude:max-5x",
            sampledAt: nowIso,
            stale: isUpstreamStale(claude.updatedAt, nowMs),
            fiveHourUsedPct: readPct(claude.session?.usedPercent),
            fiveHourResetAt: normalizeTimestampIso(claude.session?.resetsAt),
            sevenDayUsedPct: readPct(claude.weekly?.usedPercent),
            sevenDayResetAt: normalizeTimestampIso(claude.weekly?.resetsAt),
            status: "healthy",
            activeModeNote: null,
        });
    }

    const codex = limits.codex;
    if (codex && codex.status !== "unavailable" && (codex.session || codex.weekly)) {
        quotas.push({
            provider: "codex",
            bucket: "codex:default",
            sampledAt: nowIso,
            stale: isUpstreamStale(codex.updatedAt, nowMs),
            fiveHourUsedPct: readPct(codex.session?.usedPercent),
            fiveHourResetAt: normalizeTimestampIso(codex.session?.resetsAt),
            sevenDayUsedPct: readPct(codex.weekly?.usedPercent),
            sevenDayResetAt: normalizeTimestampIso(codex.weekly?.resetsAt),
            status: "healthy",
            activeModeNote: null,
        });
    }

    return quotas;
}

/** 调用固定只读命令 `orca account list --json` 采样渠道配额（默认 12s 超时）；失败时返回空数组并透出告警。 */
export async function sampleOrcaQuotas(options: {timeoutMs?: number; now?: Date} = {}): Promise<{quotas: QuotaSnapshot[]; warning: string | null}> {
    const nowIso = (options.now ?? new Date()).toISOString();
    try {
        const {stdout} = await execFileAsync("orca", ["account", "list", "--json"], {
            timeout: options.timeoutMs ?? 12_000,
            maxBuffer: 2 * 1024 * 1024,
        });
        const quotas = parseOrcaAccountList(stdout, nowIso);
        return {
            quotas,
            warning: quotas.length === 0 ? "orca account list 未返回任何可用渠道配额" : null,
        };
    } catch (error) {
        return {
            quotas: [],
            warning: `orca account list 采样不可用：${error instanceof Error ? error.message : String(error)}`,
        };
    }
}
