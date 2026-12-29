import {execFile} from "node:child_process";
import {readFile} from "node:fs/promises";
import {cpus} from "node:os";
import {promisify} from "node:util";
import type {HostTelemetrySnapshot, QuotaSnapshot} from "./types.js";

const execFileAsync = promisify(execFile);

/**
 * 宿主机只读遥测与 Orca 配额采样器：
 * - 读取 `/proc/meminfo` 与 `/proc/loadavg`（纯只读文件，不启重进程）；
 * - 当策略 `quotaSource === "orca-account-api"` 时只调用固定命令 `orca account list --json`（严禁执行配置里的任意 shell 命令）。
 */

export async function sampleHostTelemetry(options: {
    now?: Date;
    previousSwapUsedGiB?: number | null;
    previousSampledAtMs?: number | null;
} = {}): Promise<HostTelemetrySnapshot> {
    const now = options.now ?? new Date();
    const sampledAt = now.toISOString();
    const cpuCores = Math.max(1, cpus().length);

    try {
        const [memText, loadText] = await Promise.all([
            readFile("/proc/meminfo", "utf8"),
            readFile("/proc/loadavg", "utf8"),
        ]);
        const mem = parseMeminfo(memText);
        const [load1m, load5m, load15m] = parseLoadavg(loadText);
        const swapUsedGiB = Math.max(0, mem.swapTotalGiB - mem.swapFreeGiB);

        let swapGrowthMiBPerMin = 0;
        if (options.previousSwapUsedGiB !== null && options.previousSwapUsedGiB !== undefined && options.previousSampledAtMs) {
            const elapsedMin = Math.max(0.1, (now.getTime() - options.previousSampledAtMs) / 60_000);
            swapGrowthMiBPerMin = Number((((swapUsedGiB - options.previousSwapUsedGiB) * 1024) / elapsedMin).toFixed(1));
        }

        return {
            sampledAt,
            stale: false,
            cpuCores,
            totalMemoryGiB: Number(mem.totalMemoryGiB.toFixed(2)),
            availableMemoryGiB: Number(mem.availableMemoryGiB.toFixed(2)),
            swapTotalGiB: Number(mem.swapTotalGiB.toFixed(2)),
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

function parseMeminfo(text: string): {totalMemoryGiB: number; availableMemoryGiB: number; swapTotalGiB: number; swapFreeGiB: number} {
    const readKiB = (key: string): number => {
        const match = new RegExp(`^${key}:\\s+(\\d+)\\s+kB$`, "mu").exec(text);
        return match ? Number(match[1]) : 0;
    };
    const toGiB = (kib: number) => kib / (1024 * 1024);
    const total = toGiB(readKiB("MemTotal"));
    const avail = toGiB(readKiB("MemAvailable"));
    const swapTotal = toGiB(readKiB("SwapTotal"));
    const swapFree = toGiB(readKiB("SwapFree"));
    return {
        totalMemoryGiB: Math.max(0.1, total),
        availableMemoryGiB: Math.max(0, avail),
        swapTotalGiB: Math.max(0, swapTotal),
        swapFreeGiB: Math.max(0, swapFree),
    };
}

function parseLoadavg(text: string): [number, number, number] {
    const parts = text.trim().split(/\s+/u);
    return [Number(parts[0] ?? 0) || 0, Number(parts[1] ?? 0) || 0, Number(parts[2] ?? 0) || 0];
}

/** 调用固定只读命令 `orca account list --json` 采样渠道配额；失败时返回空数组并由调用方标陈旧。 */
export async function sampleOrcaQuotas(options: {timeoutMs?: number; now?: Date} = {}): Promise<{quotas: QuotaSnapshot[]; warning: string | null}> {
    const nowIso = (options.now ?? new Date()).toISOString();
    try {
        const {stdout} = await execFileAsync("orca", ["account", "list", "--json"], {
            timeout: options.timeoutMs ?? 4_000,
            maxBuffer: 2 * 1024 * 1024,
        });
        const parsed = JSON.parse(stdout) as {result?: {rateLimits?: Record<string, unknown>}; rateLimits?: Record<string, unknown>};
        const limits = parsed.result?.rateLimits ?? parsed.rateLimits ?? {};
        const quotas: QuotaSnapshot[] = [];

        const claude = limits.claude as {session?: {usedPercent?: number; resetsAt?: string}; weekly?: {usedPercent?: number; resetsAt?: string}} | undefined;
        if (claude) {
            quotas.push({
                provider: "claude",
                bucket: "claude:max-5x",
                sampledAt: nowIso,
                stale: false,
                fiveHourUsedPct: typeof claude.session?.usedPercent === "number" ? claude.session.usedPercent : null,
                fiveHourResetAt: claude.session?.resetsAt ?? null,
                sevenDayUsedPct: typeof claude.weekly?.usedPercent === "number" ? claude.weekly.usedPercent : null,
                sevenDayResetAt: claude.weekly?.resetsAt ?? null,
                status: "healthy",
                activeModeNote: null,
            });
        }

        const agy = limits.antigravity as {buckets?: Array<{id?: string; name?: string; session?: {usedPercent?: number; resetsAt?: string}; weekly?: {usedPercent?: number; resetsAt?: string}}>} | undefined;
        if (Array.isArray(agy?.buckets)) {
            for (const b of agy.buckets) {
                const name = b.id ?? b.name ?? "unknown";
                quotas.push({
                    provider: "antigravity",
                    bucket: `antigravity:${name}`,
                    sampledAt: nowIso,
                    stale: false,
                    fiveHourUsedPct: typeof b.session?.usedPercent === "number" ? b.session.usedPercent : null,
                    fiveHourResetAt: b.session?.resetsAt ?? null,
                    sevenDayUsedPct: typeof b.weekly?.usedPercent === "number" ? b.weekly.usedPercent : null,
                    sevenDayResetAt: b.weekly?.resetsAt ?? null,
                    status: "healthy",
                    activeModeNote: null,
                });
            }
        }

        const codex = limits.codex as {session?: {usedPercent?: number; resetsAt?: string}; weekly?: {usedPercent?: number; resetsAt?: string}} | undefined;
        if (codex) {
            quotas.push({
                provider: "codex",
                bucket: "codex:default",
                sampledAt: nowIso,
                stale: false,
                fiveHourUsedPct: typeof codex.session?.usedPercent === "number" ? codex.session.usedPercent : null,
                fiveHourResetAt: codex.session?.resetsAt ?? null,
                sevenDayUsedPct: typeof codex.weekly?.usedPercent === "number" ? codex.weekly.usedPercent : null,
                sevenDayResetAt: codex.weekly?.resetsAt ?? null,
                status: "healthy",
                activeModeNote: null,
            });
        }

        return {quotas, warning: null};
    } catch (error) {
        return {
            quotas: [],
            warning: `orca account list 采样不可用：${error instanceof Error ? error.message : String(error)}`,
        };
    }
}
