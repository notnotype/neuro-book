/**
 * 自动检查更新的时机（docs/specs/runtime/plugin-sources.md 输出 15）：`autoCheck` 开着时，服务端就绪 60 秒后看一次，之后每小时看
 * 一次；每次“看”只在距上次检查满 24 小时时才真的检查。每小时看而不是 24 小时一次，是为了让电脑睡眠、唤醒之后最迟一小时内补上，
 * 而不是再等满一天。
 *
 * 时钟是注入的（宿主的 `clockKey`）：定时器到点时用 `clock.now()` 重新比较，睡眠期间错过的定时器醒来只触发一次，不补跑。
 * 同一时刻只有一次检查在进行；`stop()` 取消定时器、中止进行中的检查并等它结束。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

export const UPDATE_SCHEDULE = Object.freeze({
    firstLookMs: 60_000,
    lookEveryMs: 60 * 60_000,
    checkEveryMs: 24 * 60 * 60_000,
});

export interface UpdateScheduleOptions {
    readonly clock: RuntimeClock;
    /** `autoCheck` 设置此刻的值；每次看的时候读，用户关掉后下一次看就不查。 */
    readonly enabled: () => boolean;
    /** 上次检查结束的时刻；没查过为 null。 */
    readonly lastCheckedAt: () => number | null;
    /** 做一次检查；`signal` 在 `stop()` 时中止。 */
    readonly check: (signal: AbortSignal) => Promise<unknown>;
    /** 检查本身抛出了没有预料到的错误（来源失败不抛，只记在检查状态里）。 */
    readonly onError: (error: unknown) => void;
}

export interface UpdateSchedule {
    start(): void;
    stop(): Promise<void>;
}

export function createUpdateSchedule(options: UpdateScheduleOptions): UpdateSchedule {
    const abort = new AbortController();
    let cancelTimer: (() => void) | null = null;
    let running: Promise<void> | null = null;
    let stopped = false;

    const arm = (ms: number): void => {
        if (!stopped) cancelTimer = options.clock.schedule(look, ms);
    };

    function look(): void {
        cancelTimer = null;
        const last = options.lastCheckedAt();
        const due = options.enabled() && (last === null || options.clock.now() - last >= UPDATE_SCHEDULE.checkEveryMs);
        // 上一次检查还没结束（网络很慢）就不再叠一次：下一小时再看。
        if (due && running === null) {
            running = options.check(abort.signal).then(
                () => undefined,
                (error: unknown) => {
                    if (!abort.signal.aborted) options.onError(error);
                },
            ).finally(() => {
                running = null;
            });
        }
        arm(UPDATE_SCHEDULE.lookEveryMs);
    }

    return {
        start: () => arm(UPDATE_SCHEDULE.firstLookMs),
        stop: async () => {
            stopped = true;
            cancelTimer?.();
            cancelTimer = null;
            abort.abort();
            await running;
        },
    };
}
