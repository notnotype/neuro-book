/**
 * 公开页上一个“块”（精选、分类、列表、详情）的读取：加载、成功、空、失败四态，加上取消、丢弃旧响应与 `rate_limited` 的倒计时。
 *
 * - 每次 `run` 取消上一个在途请求并换序号，晚到的旧响应不落地；组件卸载时取消并停掉倒计时。
 * - 失败时保留上一次成功的内容（`data` 不清）：筛选条件换了又撞上限流，旧结果仍在，页面按 `state` 决定怎么画。
 * - `rate_limited` 带 `Retry-After` 时 `retryIn` 从那个秒数倒数到 0，到 0 之前页面把重试停用；没带时按 30 秒。
 */
import {computed, getCurrentInstance, onBeforeUnmount, ref, shallowRef} from "vue";

import type {ApiResult, MarketApiFailure} from "../http/api";

export type BlockState = "loading" | "ready" | "empty" | "error";

const DEFAULT_RETRY_SECONDS = 30;

export function useCatalogBlock<T>(load: (signal: AbortSignal) => Promise<ApiResult<T>>, isEmpty: (data: T) => boolean = () => false) {
    const state = ref<BlockState>("loading");
    const data = shallowRef<T | null>(null);
    const failure = shallowRef<MarketApiFailure | null>(null);
    const retryIn = ref(0);
    /** 有请求在途（含带着旧内容的重新读取）：页面用它画进度，不改 `state`。 */
    const pending = ref(false);
    let controller: AbortController | null = null;
    let sequence = 0;
    let timer: ReturnType<typeof setInterval> | null = null;

    function stopCountdown(): void {
        if (timer !== null) clearInterval(timer);
        timer = null;
        retryIn.value = 0;
    }

    function startCountdown(seconds: number): void {
        stopCountdown();
        retryIn.value = seconds;
        timer = setInterval(() => {
            retryIn.value -= 1;
            if (retryIn.value <= 0) stopCountdown();
        }, 1000);
    }

    async function run(): Promise<void> {
        controller?.abort();
        const mine = new AbortController();
        controller = mine;
        const id = ++sequence;
        stopCountdown();
        pending.value = true;
        // 已有内容时（换筛选条件、翻页）保持原内容在场，只在第一次读取时才是 loading；块的 `data-state` 由页面按 `loading` 与 `data` 一起判断。
        if (data.value === null) state.value = "loading";
        const result = await load(mine.signal);
        if (id !== sequence) return;
        pending.value = false;
        if (result.ok) {
            data.value = result.value;
            failure.value = null;
            state.value = isEmpty(result.value) ? "empty" : "ready";
            return;
        }
        // 被自己取消的不是失败。
        if (result.failure.kind === "aborted") return;
        failure.value = result.failure;
        state.value = "error";
        if (result.failure.kind === "code" && result.failure.code === "rate_limited") startCountdown(result.failure.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS);
    }

    const canRetry = computed(() => retryIn.value <= 0);

    if (getCurrentInstance() !== null) {
        onBeforeUnmount(() => {
            sequence += 1;
            pending.value = false;
            controller?.abort();
            stopCountdown();
        });
    }

    return {state, data, failure, retryIn, canRetry, pending, run};
}
