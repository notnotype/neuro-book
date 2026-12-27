/**
 * 无模型确定性定时直采执行器 `RadarDirectScheduler`（docs/specs/radar/data-layer.md 输出 15、验收 6）。
 *
 * 核心不变量：
 * 1. 全程零大模型调用，不依赖 `bots.schedule` 发聊天消息，不受会话繁忙、压缩或费用上限阻碍；
 * 2. 强制以 `unattended: true, allowCdp: false, triggerKind: "schedule"` 执行已授权公开榜 Mode A 直连采集，
 *    遇验证挑战 `0s` 立即跳过、不开窗不抢焦点；
 * 3. 按 `(scheduleId, plannedAt, targetBoardsHash)` 持久化幂等去重，分别记录 `plannedAt`、`startedAt`、`observedAt`、`publishedAt`；
 * 4. 机器休眠多日后唤醒、重复唤醒或跨午夜恢复时，**至多补采当前真实观测时刻（`observedAt`）对应的当日 1 份切片**，
 *    错过的历史日历日保持真实缺口，严禁将今日采集结果回填至昨日或更早的 `snapshotDate`。
 */

import {createHash} from "node:crypto";

import type {DirectScheduleConfig, RadarRunRecord} from "./contracts";
import {formatLocalDateStamp} from "./manual/parser";
import type {RadarStoragePort} from "./storage-port";

export interface ScheduledCollectRunner {
    collectBoards(options: {
        readonly platforms?: readonly string[];
        readonly boardIds?: readonly string[];
        readonly snapshotDate: string;
        readonly observedAt: string;
        readonly plannedAt: string;
        readonly allowCdp: false;
        readonly unattended: true;
        readonly triggerKind: "schedule";
        readonly signal?: AbortSignal;
    }): Promise<RadarRunRecord>;
}

export interface RadarDirectSchedulerOptions {
    readonly store: RadarStoragePort;
    readonly runner: ScheduledCollectRunner;
    readonly clock?: {
        now(): number;
        timezone?(): string;
    };
    readonly checkIntervalMs?: number;
    /** 定时采集失败；`attempt` 是今天第几次失败（读写数据库就抛错时为 0）。 */
    readonly onError?: (error: unknown, attempt: number) => void;
}

const MAX_DAILY_ATTEMPTS = 3;

export interface ScheduleTickResult {
    readonly triggered: boolean;
    readonly reason: "disabled" | "before_scheduled_time" | "already_executed_today" | "running" | "executed" | "failed";
    readonly plannedAt: string | null;
    readonly observedAt: string | null;
    readonly run: RadarRunRecord | null;
}

function getZonedDateTimeParts(ms: number, timeZone: string): {
    readonly dateStamp: string;
    readonly hour: number;
    readonly minute: number;
} {
    const d = new Date(ms);
    try {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
        }).formatToParts(d);
        const year = parts.find((p) => p.type === "year")?.value ?? String(d.getUTCFullYear());
        const month = parts.find((p) => p.type === "month")?.value ?? String(d.getUTCMonth() + 1).padStart(2, "0");
        const day = parts.find((p) => p.type === "day")?.value ?? String(d.getUTCDate()).padStart(2, "0");
        const hour = Number(parts.find((p) => p.type === "hour")?.value ?? d.getUTCHours());
        const minute = Number(parts.find((p) => p.type === "minute")?.value ?? d.getUTCMinutes());
        return {
            dateStamp: `${year}-${month}-${day}`,
            hour: Number.isFinite(hour) ? hour : 0,
            minute: Number.isFinite(minute) ? minute : 0,
        };
    } catch {
        return {
            dateStamp: formatLocalDateStamp(d),
            hour: d.getHours(),
            minute: d.getMinutes(),
        };
    }
}

export function computeTargetBoardsHash(config: DirectScheduleConfig): string {
    const payload = JSON.stringify({
        platforms: [...config.platforms].sort(),
        boardIds: [...config.boardIds].sort(),
    });
    return createHash("sha256").update(payload, "utf8").digest("hex").slice(0, 16);
}

export class RadarDirectScheduler {
    private readonly store: RadarStoragePort;
    private readonly runner: ScheduledCollectRunner;
    private readonly clock: {now(): number; timezone?(): string};
    private readonly checkIntervalMs: number;
    private timer: ReturnType<typeof setInterval> | null = null;
    private readonly onError: RadarDirectSchedulerOptions["onError"];
    private inFlight: Promise<ScheduleTickResult> | null = null;
    /** 每个当日认领失败过几次；只在进程内记，重启后重新给机会。 */
    private readonly failures = new Map<string, number>();
    private abortController: AbortController | null = null;

    constructor(options: RadarDirectSchedulerOptions) {
        this.store = options.store;
        this.onError = options.onError;
        this.runner = options.runner;
        this.clock = options.clock ?? {now: () => Date.now()};
        this.checkIntervalMs = Math.max(5_000, options.checkIntervalMs ?? 60_000);
    }

    getConfig(scheduleId: string = "default"): DirectScheduleConfig {
        const stored = this.store.isInitialized() ? this.store.getDirectScheduleConfig(scheduleId) : null;
        if (stored !== null) return stored;
        return {
            scheduleId,
            enabled: false,
            dailyHour: 8,
            dailyMinute: 30,
            timezone: this.clock.timezone?.() ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"),
            platforms: ["fanqie", "qidian", "jjwxc", "qimao", "ciweimao"],
            boardIds: [],
            lastTriggeredAt: null,
            lastRunId: null,
        };
    }

    configure(patch: Partial<DirectScheduleConfig> & {readonly scheduleId?: string}): DirectScheduleConfig {
        const current = this.getConfig(patch.scheduleId ?? "default");
        const next: DirectScheduleConfig = {
            scheduleId: current.scheduleId,
            enabled: patch.enabled ?? current.enabled,
            dailyHour: patch.dailyHour ?? current.dailyHour,
            dailyMinute: patch.dailyMinute ?? current.dailyMinute,
            timezone: patch.timezone ?? current.timezone,
            platforms: patch.platforms !== undefined ? [...patch.platforms] : current.platforms,
            boardIds: patch.boardIds !== undefined ? [...patch.boardIds] : current.boardIds,
            lastTriggeredAt: patch.lastTriggeredAt !== undefined ? patch.lastTriggeredAt : current.lastTriggeredAt,
            lastRunId: patch.lastRunId !== undefined ? patch.lastRunId : current.lastRunId,
        };
        return this.store.saveDirectScheduleConfig(next);
    }

    startBackgroundLoop(): void {
        if (this.timer !== null) return;
        this.abortController = new AbortController();
        this.timer = setInterval(() => {
            // tick 读写数据库本身也可能抛错（例如别的进程持锁），不能成为无人处理的 rejection。
            void this.tick().catch((err: unknown) => this.onError?.(err, 0));
        }, this.checkIntervalMs);
        this.timer.unref?.();
    }

    stop(): void {
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
        this.abortController?.abort();
        this.abortController = null;
    }

    /**
     * 检查当前时刻是否到达今日直采锚点并按需触发一次无模型直连采集。
     * 即使休眠跨越了多个日历日，也只检查当前真实日期 `todayParts.dateStamp` 对应的单一锚点，绝不回补历史缺日。
     */
    async tick(scheduleId: string = "default"): Promise<ScheduleTickResult> {
        if (this.inFlight !== null) {
            return {triggered: false, reason: "running", plannedAt: null, observedAt: null, run: null};
        }
        const config = this.getConfig(scheduleId);
        if (!config.enabled) {
            return {triggered: false, reason: "disabled", plannedAt: null, observedAt: null, run: null};
        }

        const nowMs = this.clock.now();
        const todayParts = getZonedDateTimeParts(nowMs, config.timezone);
        const nowMinutesOfDay = todayParts.hour * 60 + todayParts.minute;
        const plannedMinutesOfDay = config.dailyHour * 60 + config.dailyMinute;
        const plannedAt = `${todayParts.dateStamp}T${String(config.dailyHour).padStart(2, "0")}:${String(config.dailyMinute).padStart(2, "0")}:00 (${config.timezone})`;

        if (nowMinutesOfDay < plannedMinutesOfDay) {
            return {triggered: false, reason: "before_scheduled_time", plannedAt, observedAt: null, run: null};
        }

        const targetBoardsHash = computeTargetBoardsHash(config);
        const startedIso = new Date(nowMs).toISOString();
        const claimed = this.store.recordScheduleTrigger({
            scheduleId: config.scheduleId,
            plannedAt,
            targetBoardsHash,
            startedAt: startedIso,
        });
        if (!claimed) {
            return {triggered: false, reason: "already_executed_today", plannedAt, observedAt: null, run: null};
        }

        const execTask = (async (): Promise<ScheduleTickResult> => {
            const observedMs = this.clock.now();
            const observedIso = new Date(observedMs).toISOString();
            const realSnapshotDate = getZonedDateTimeParts(observedMs, config.timezone).dateStamp;
            let run;
            try {
                run = await this.runner.collectBoards({
                    platforms: config.platforms.length > 0 ? config.platforms : undefined,
                    boardIds: config.boardIds.length > 0 ? config.boardIds : undefined,
                    snapshotDate: realSnapshotDate,
                    observedAt: observedIso,
                    plannedAt,
                    allowCdp: false,
                    unattended: true,
                    triggerKind: "schedule",
                    signal: this.abortController?.signal,
                });
            } catch (err) {
                const key = `${config.scheduleId}:${plannedAt}:${targetBoardsHash}`;
                const attempts = (this.failures.get(key) ?? 0) + 1;
                this.failures.set(key, attempts);
                if (attempts < MAX_DAILY_ATTEMPTS) {
                    this.store.releaseScheduleTrigger({scheduleId: config.scheduleId, plannedAt, targetBoardsHash});
                }
                this.onError?.(err, attempts);
                return {triggered: false, reason: "failed", plannedAt, observedAt: observedIso, run: null};
            }
            const publishedIso = new Date(this.clock.now()).toISOString();
            this.store.completeScheduleTrigger({
                scheduleId: config.scheduleId,
                plannedAt,
                targetBoardsHash,
                observedAt: observedIso,
                publishedAt: publishedIso,
                runId: run.runId,
            });
            return {
                triggered: true,
                reason: "executed",
                plannedAt,
                observedAt: observedIso,
                run,
            };
        })();

        this.inFlight = execTask;
        try {
            return await execTask;
        } finally {
            this.inFlight = null;
        }
    }
}
