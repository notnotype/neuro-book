/**
 * 出题页的保存队列（w00053 t04 计划 3.4“保存”；决定 11：自动保存）。草稿整份替换（`PUT`，带读到的 `revision`），规则是：
 *
 * - 同一时刻至多一个 `PUT` 在途。在途期间又到了保存的时机（停顿、失焦、Ctrl+S），记一笔“还要再存”，这一次回来后马上再发，
 *   期间的改动都合进那一次；带的是上一次回应里的 `revision`。
 * - 保存的时机：改动后停 `SAVE_PAUSE_MS`（每改一次重新计时）、失焦、Ctrl+S、点“重试”。页面把这几种都接到 `trigger`。
 * - `stale_revision`（别人改过这份草稿）：队列停下，之后的改动与时机都不再发，直到页面重新读出、建一条新的队列。
 * - 别的失败：停在 `failed`，下一次时机照常重发。
 * - 草稿不合规则时（`canSend` 为假）不发：服务端会整份拒收，发了也存不上；规则由页面判，原因写在页面上。
 *
 * “改过了”按版本号判：每次 `edited` 加一，发出时记下当时的版本，成功回来后它就是已存的版本。发出之后才改的，不算存过。
 * 时间取注入的时钟（`host/clock.ts`），组件测试手动推进；产品用浏览器的时钟，`tests/surveys.test.ts` 有一条直接用它。
 */

import {computed, shallowRef} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {Failure, Result} from "../../../http/core";
import type {SiteClock} from "../../../host/clock";

/** 停顿多久保存（计划 3.4）。 */
export const SAVE_PAUSE_MS = 1_200;

/** 保存状态格的底层状态，也是 `data-survey-save-state` 的取值（计划第 8 节）。 */
export type SaveState = "saved" | "saving" | "failed" | "stale";

export interface SaveQueueOptions {
    readonly clock: SiteClock;
    /** 读出草稿时的 `revision`。 */
    readonly revision: number;
    /** 发一次保存：用调用那一刻的草稿内容加 `revision`。 */
    readonly send: (revision: number) => Promise<Result<{readonly revision: number}>>;
    /** 现在的草稿能不能发（合不合草稿的规则）。 */
    readonly canSend: () => boolean;
}

export interface SaveQueue {
    readonly state: Readonly<ShallowRef<SaveState>>;
    /** 最近一次存上的时刻（毫秒）；这一页还没存过时是 `undefined`。 */
    readonly savedAt: Readonly<ShallowRef<number | undefined>>;
    /** `failed` 时的失败；别的状态下是 `undefined`。 */
    readonly failure: Readonly<ShallowRef<Failure | undefined>>;
    /** 下一次保存要带的 `revision`（发布也带它）。 */
    readonly revision: Readonly<ShallowRef<number>>;
    /** 有没存上的改动（含在途的那一次）。 */
    readonly pending: ComputedRef<boolean>;
    /** 草稿改了：重新计时，停顿到点时保存。`stale` 之后不再计时。 */
    edited(): void;
    /** 现在就保存（失焦、Ctrl+S、重试）。有一次在途时记下，等它回来再发。 */
    trigger(): void;
    /**
     * 存到没有没存上的改动为止（离开、发布之前）：在途的等它回来，还有改动就再发。都存上了 resolve `true`；
     * 失败、冲突、草稿不合规则发不出去时 resolve `false`。失败只重发一次，不在这里反复重试。
     */
    flush(): Promise<boolean>;
    /** 停掉计时、作废在途的回答（页面卸载、重新读出时）。 */
    dispose(): void;
}

export function createSaveQueue(options: SaveQueueOptions): SaveQueue {
    const state = shallowRef<SaveState>("saved");
    const savedAt = shallowRef<number>();
    const failure = shallowRef<Failure>();
    const revision = shallowRef(options.revision);
    const version = shallowRef(0);
    const savedVersion = shallowRef(0);
    const inFlight = shallowRef<Promise<void>>();
    const pending = computed(() => version.value !== savedVersion.value || inFlight.value !== undefined);

    let stopTimer: (() => void) | undefined;
    let again = false;
    let disposed = false;

    function cancelTimer(): void {
        stopTimer?.();
        stopTimer = undefined;
    }

    /** 发一次；回来时又有人要过保存（`again`）就接着发。只由 `start` 调用，所以同一时刻只有一个在跑。 */
    async function run(): Promise<void> {
        for (;;) {
            again = false;
            if (disposed || state.value === "stale" || version.value === savedVersion.value || !options.canSend()) return;
            const sending = version.value;
            state.value = "saving";
            failure.value = undefined;
            const result = await options.send(revision.value);
            if (disposed) return;
            if (!result.ok) {
                const stale = result.failure.kind === "code" && result.failure.code === "stale_revision";
                state.value = stale ? "stale" : "failed";
                failure.value = stale ? undefined : result.failure;
                again = false;
                return;
            }
            revision.value = result.value.revision;
            savedVersion.value = sending;
            savedAt.value = options.clock.now();
            state.value = "saved";
            if (!again) return;
        }
    }

    function start(): Promise<void> {
        const running = run().finally(() => {
            if (inFlight.value === running) inFlight.value = undefined;
        });
        inFlight.value = running;
        return running;
    }

    function trigger(): void {
        cancelTimer();
        if (disposed || state.value === "stale") return;
        if (inFlight.value !== undefined) {
            again = true;
            return;
        }
        void start();
    }

    return {
        state,
        savedAt,
        failure,
        revision,
        pending,
        edited() {
            if (disposed) return;
            version.value += 1;
            if (state.value === "stale") return;
            cancelTimer();
            stopTimer = options.clock.every(SAVE_PAUSE_MS, trigger);
        },
        trigger,
        async flush() {
            cancelTimer();
            const running = inFlight.value;
            if (running !== undefined) {
                again = true;
                await running;
                if (state.value === "failed") return false;
            }
            for (;;) {
                if (disposed || state.value === "stale") return false;
                if (version.value === savedVersion.value && inFlight.value === undefined) return true;
                if (!options.canSend()) return false;
                await (inFlight.value ?? start());
                if (state.value !== "saved") return false;
            }
        },
        dispose() {
            disposed = true;
            cancelTimer();
        },
    };
}
