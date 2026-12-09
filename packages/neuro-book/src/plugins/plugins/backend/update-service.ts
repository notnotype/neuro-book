/**
 * 检查更新的单次执行与节流（docs/specs/runtime/plugin-sources.md 输出 15、17 和“状态与转换”的时序）：自动检查（`update-schedule`）
 * 与插件页的手动检查都经这里，所以：
 * - 同一时刻只有一次检查：进行中再请求，得到的是同一次检查的结果，不会并发两次；
 * - 手动检查两次之间至少隔一分钟，间隔内不联网，交回上次的结果（`throttled`）；自动检查不受这条限制，也不占手动的间隔；
 *   固定或取消固定会改变哪些插件要查，所以这之后的下一次手动检查不受间隔限制（`releaseManualInterval`，plugin-sources 输出 17）；
 * - `stop()` 中止进行中的检查并等它结束（服务端停止不等检查自然完成）；之后的检查不再联网，交回上次的结果；
 * - 调用方给的 `signal` 同样中止这一次检查：自动检查的调度器停止时靠它，不必等 `stop()` 先被调用。进行中的检查被后来的请求
 *   共用，所以它被中止时，共用它的请求拿到的也是中止后的结果。
 *
 * 检查结果落在检查状态里（`updates.json`）；落盘失败只记诊断，不让检查失败。
 */

import type {UpdateChecker, UpdateStore, UpdateTarget} from "nbook/plugin-platform/backend/sources/updates";

/** 插件页两次手动检查的最短间隔。 */
export const MANUAL_CHECK_INTERVAL_MS = 60_000;

export interface UpdateServiceOptions {
    readonly store: UpdateStore;
    readonly checker: UpdateChecker;
    /** 登记表里的全部第三方插件；读不到时抛出，这一次检查失败。 */
    readonly targets: () => Promise<ReadonlyArray<UpdateTarget>>;
    readonly now: () => number;
    /**
     * 每次检查开始时先做的事（plugin-marketplace 输出 5：先刷新全部启用的市场，再检查更新）。它失败不拦检查：沿用旧缓存，
     * 失败的原因由它自己记诊断。
     */
    readonly beforeCheck?: () => Promise<void>;
}

export interface CheckOutcome {
    /** 上次检查结束的时刻；一次也没查成过为 null。 */
    readonly checkedAt: number | null;
    /** 手动检查被间隔挡住，没有联网，交回的是上次的结果。 */
    readonly throttled: boolean;
}

export interface UpdateService {
    check(kind: "auto" | "manual", signal?: AbortSignal): Promise<CheckOutcome>;
    /** 固定状态变了：下一次手动检查放行，不等满一分钟。只放行一次，那次检查开始后间隔照常计。 */
    releaseManualInterval(): void;
    stop(): Promise<void>;
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
    const abort = new AbortController();
    let inflight: Promise<void> | null = null;
    let lastManualAt: number | null = null;

    const run = async (signal: AbortSignal | undefined): Promise<void> => {
        await options.beforeCheck?.();
        const targets = await options.targets();
        await options.checker.check(targets, signal === undefined ? abort.signal : AbortSignal.any([abort.signal, signal]));
        await options.store.save();
    };

    return {
        check: async (kind, signal) => {
            if (abort.signal.aborted) return {checkedAt: options.store.checkedAt(), throttled: false};
            if (inflight === null) {
                if (kind === "manual") {
                    if (lastManualAt !== null && options.now() - lastManualAt < MANUAL_CHECK_INTERVAL_MS) return {checkedAt: options.store.checkedAt(), throttled: true};
                    lastManualAt = options.now();
                }
                inflight = run(signal).finally(() => {
                    inflight = null;
                });
            }
            await inflight;
            return {checkedAt: options.store.checkedAt(), throttled: false};
        },
        releaseManualInterval: () => void (lastManualAt = null),
        stop: async () => {
            abort.abort();
            await inflight?.catch(() => undefined);
        },
    };
}
