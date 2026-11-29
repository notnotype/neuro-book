/**
 * 崩溃的判法（docs/specs/telemetry/client.md 输出 12；docs/specs/stats/local.md 输出 17）：服务端入口激活时在发送状态里写“运行中”标记
 * `{runId, startedAt, touchedAt}`，每 15 分钟更新 `touchedAt`，入口停止时删掉。下一次激活时看到别的 `runId` 留下的标记，说明上一次
 * 运行没有走到停止：系统在 `touchedAt` 之后开过机，按关机或重启处理，不算；否则算一次崩溃，记进本机统计的 `nbook.telemetry.crashes`，
 * 并（使用统计开着时）排一条 `crash` 事件。
 *
 * `runId` 是进程内存里的随机串（`PROCESS_RUN_ID`，产品装配取它）：同一进程里入口重新激活时沿用同一个，看到自己的标记不算崩溃。
 *
 * 判定、写下新标记与排事件在同一次写入里完成，写下之后才记本机统计：写不下时什么都不记，旧标记留着，下一次激活再判；记数在写下之后
 * 才做，所以同一次崩溃至多记一次（记数之前进程又被结束则少记一次）。
 *
 * 已知限制（client.md 输出 12）：注销不重启、被任务管理器结束都算崩溃；崩溃记在发现它的那个本机日。入口停止时删标记，之后进程在收尾中
 * 被结束不算崩溃。
 */

import {randomBytes} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {StatsService} from "nbook/plugins/stats/shared/contracts";

import {CRASHES_METRIC} from "../shared/contracts";
import {withEvent} from "./events";
import type {EventSender} from "./events";
import type {SendStateStore, Warn} from "./pending";
import type {CrashMarker, PendingEvent} from "./records";

/** 隔多久更新一次 `touchedAt`。 */
export const CRASH_TOUCH_INTERVAL_MS = 15 * 60_000;

/** 这个进程的运行串：模块载入时定下，进程里的每一代入口共用。只用来认出“标记是不是本进程写的”，不标识这台机器。 */
export const PROCESS_RUN_ID: string = randomBytes(16).toString("base64url");

/** 上一次运行留下的标记怎么算：没有、本进程自己的、关机或重启、崩溃。 */
export type MarkerVerdict = "none" | "same-run" | "shutdown" | "crash";

/** `bootedAt` 是系统这一次开机的时刻（毫秒）；晚于标记最后一次更新的，说明在那之后重启过。 */
export function judgeMarker(marker: CrashMarker | null, runId: string, bootedAt: number): MarkerVerdict {
    if (marker === null) return "none";
    if (marker.runId === runId) return "same-run";
    return bootedAt > marker.touchedAt ? "shutdown" : "crash";
}

export interface CrashWatchOptions {
    readonly clock: RuntimeClock;
    readonly runId: string;
    /** 装配参数：系统这一次开机的时刻（毫秒）。产品取 `Date.now() - os.uptime() * 1000`。 */
    readonly bootedAt: () => number;
    readonly state: SendStateStore;
    readonly events: EventSender;
    /** 本机统计的记数服务；不可用时为 null。 */
    readonly stats: StatsService | null;
    readonly warn: Warn;
}

export class CrashWatch {
    readonly #options: CrashWatchOptions;
    #queue: Promise<void> = Promise.resolve();
    #touchTimer: (() => void) | null = null;
    #startedAt = 0;
    #stopped = false;

    constructor(options: CrashWatchOptions) {
        this.#options = options;
    }

    /** 判上一次运行，写下这一次的标记，开始定时更新。写不下时这次运行不留标记（见文件头）。 */
    async start(): Promise<void> {
        const {clock, runId, state} = this.#options;
        const now = clock.now();
        const bootedAt = this.#options.bootedAt();
        // 事件先组好（编号随之定下）：写入可能因冲突重算，组一次就够。
        const event: PendingEvent | null = this.#options.events.eligible() ? this.#options.events.create("crash") : null;
        // 条件写冲突时 `change` 会按新读到的值重算，所以结果按最后一次算的为准。
        const outcome: {verdict: MarkerVerdict; added: boolean; dropped: PendingEvent | null} = {verdict: "none", added: false, dropped: null};
        const updated = await state.update((value) => {
            const verdict = judgeMarker(value.crashMarker, runId, bootedAt);
            const startedAt = verdict === "same-run" && value.crashMarker !== null ? value.crashMarker.startedAt : now;
            this.#startedAt = startedAt;
            const next = {...value, crashMarker: {runId, startedAt, touchedAt: now}};
            const placed = verdict === "crash" && event !== null ? withEvent(next, event) : null;
            outcome.verdict = verdict;
            outcome.added = placed !== null;
            outcome.dropped = placed?.dropped ?? null;
            return placed?.state ?? next;
        });
        if (!updated.ok) {
            this.#options.warn("telemetry.state-unwritable", "the running marker could not be written; crashes of this run will not be noticed", {step: "crash-start", detail: updated.detail});
            return;
        }
        if (outcome.verdict === "crash") {
            this.#count();
            if (outcome.added) await this.#options.events.added(outcome.dropped);
        }
        this.#scheduleTouch();
    }

    /** 停止：不再更新，删掉本进程的标记。由入口停止时调，Storage 在这之后才停。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#touchTimer?.();
        this.#touchTimer = null;
        await this.#queue;
        const {runId, state} = this.#options;
        const updated = await state.update((value) => (value.crashMarker?.runId === runId ? {...value, crashMarker: null} : value));
        // 删不掉：下一次激活会把这次运行当成崩溃（进程不同时）；记下来，不挡停止。
        if (!updated.ok) this.#options.warn("telemetry.state-unwritable", "the running marker could not be removed; the next start may count a crash", {step: "crash-stop", detail: updated.detail});
    }

    #count(): void {
        const {stats} = this.#options;
        if (stats === null) {
            this.#options.warn("telemetry.stats-unavailable", "local stats are unavailable; the crash is not counted");
            return;
        }
        try {
            stats.count(CRASHES_METRIC);
        } catch (error) {
            // 记数门面在统计的提供者停了之后再调会抛（门面作废）：这次不记。
            this.#options.warn("telemetry.stats-unavailable", "local stats are unavailable; the crash is not counted", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
        }
    }

    #scheduleTouch(): void {
        if (this.#stopped) return;
        this.#touchTimer = this.#options.clock.schedule(() => {
            this.#touchTimer = null;
            // 一步失败不该让停止时等队列的那一步也失败：记一条诊断，继续。
            this.#queue = this.#queue
                .then(() => this.#touch())
                .catch((error: unknown) => {
                    this.#options.warn("telemetry.sender-failed", "updating the running marker failed", {error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)});
                })
                .then(() => this.#scheduleTouch());
        }, CRASH_TOUCH_INTERVAL_MS);
    }

    async #touch(): Promise<void> {
        if (this.#stopped) return;
        const {clock, runId, state} = this.#options;
        const touchedAt = clock.now();
        const startedAt = this.#startedAt;
        const updated = await state.update((value) => ({...value, crashMarker: {runId, startedAt, touchedAt}}));
        if (!updated.ok) this.#options.warn("telemetry.state-unwritable", "the running marker could not be updated", {step: "crash-touch", detail: updated.detail});
    }
}
