/**
 * 出题页的保存队列（w00053 t04 计划 3.4“保存”；决定 11：自动保存）。草稿整份替换（`PUT`，带读到的 `revision`），规则是：
 *
 * - 同一时刻至多一个 `PUT` 在途。在途期间又到了保存的时机（停顿、失焦、Ctrl+S），记一笔“还要再存”，这一次回来后马上再发，
 *   期间的改动都合进那一次；带的是上一次回应里的 `revision`。
 * - 保存的时机：改动后停 `SAVE_PAUSE_MS`（每改一次重新计时）、失焦、Ctrl+S、点“重试”。页面把这几种都接到 `trigger`。
 * - `stale_revision`（别人改过这份草稿）：队列停下，之后的改动与时机都不再发，直到页面重新读出、建一条新的队列。
 * - 别的失败：停在 `failed`，下一次时机照常重发。
 * - 结果不明的失败（`network`、`malformed`：请求可能已经在服务端生效，只是回应没到）：记下那次发出的内容。之后重发撞上
 *   `stale_revision` 时，先读一次服务端那一份（`readBack`）：与记下的某一次相同，说明是自己那次生效了，认它的 `revision`
 *   接着存后面的改动；不同（或读不到）才是别人改过，进 `stale`。服务端回了码的失败（`unavailable` 这类）没有生效，不记。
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

/** 结果不明之后核对服务端那一份要用的三样（见文件头）。`Body` 是一次保存发出的内容。 */
export interface SaveReadBack<Body> {
    /** 此刻要发的内容，与 `send` 在同一刻读的是同一份。每次发出前取一次。 */
    readonly snapshot: () => Body;
    /** 读服务端那一份：读到时回它的 `revision` 与内容；读不到（失败、已经不是草稿）回 `undefined`，按冲突处理。 */
    readonly read: () => Promise<{readonly revision: number; readonly body: Body} | undefined>;
    readonly same: (a: Body, b: Body) => boolean;
}

export interface SaveQueueOptions<Body = unknown> {
    readonly clock: SiteClock;
    /** 读出草稿时的 `revision`。 */
    readonly revision: number;
    /** 发一次保存：用调用那一刻的草稿内容加 `revision`。 */
    readonly send: (revision: number) => Promise<Result<{readonly revision: number}>>;
    /** 现在的草稿能不能发（合不合草稿的规则）。 */
    readonly canSend: () => boolean;
    /** 不给时结果不明的失败之后撞上 `stale_revision` 照常进 `stale`。 */
    readonly readBack?: SaveReadBack<Body>;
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

/** 结果不明的失败：没拿到回应（`network`）或回应读不懂（`malformed`，例如代理超时回的网页）。服务端回了码的都没有生效。 */
function uncertain(failure: Failure): boolean {
    return failure.kind !== "code";
}

export function createSaveQueue<Body = unknown>(options: SaveQueueOptions<Body>): SaveQueue {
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
    /**
     * 上一次成功之后、结果不明的那几次发出的内容与当时的版本。服务端至多生效了其中一次（生效之后 `revision` 变了，后面的都会撞
     * `stale_revision`），所以撞上之后拿服务端那一份逐个比。成功一次就清掉：成功说明这些都没生效。
     */
    let unsure: {readonly body: Body; readonly version: number}[] = [];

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
            const body = options.readBack?.snapshot();
            state.value = "saving";
            failure.value = undefined;
            const result = await options.send(revision.value);
            if (disposed) return;
            if (!result.ok) {
                const stale = result.failure.kind === "code" && result.failure.code === "stale_revision";
                if (stale && (await adoptOwn())) {
                    if (disposed) return;
                    continue;
                }
                if (disposed) return;
                if (!stale && uncertain(result.failure) && body !== undefined) unsure.push({body, version: sending});
                state.value = stale ? "stale" : "failed";
                failure.value = stale ? undefined : result.failure;
                again = false;
                return;
            }
            unsure = [];
            saved(result.value.revision, sending);
            if (!again) return;
        }
    }

    function saved(nextRevision: number, at: number): void {
        revision.value = nextRevision;
        savedVersion.value = at;
        savedAt.value = options.clock.now();
        state.value = "saved";
    }

    /**
     * 撞上 `stale_revision` 时看是不是自己那次结果不明的保存生效了：是就认服务端的 `revision`，那次的版本算存上了，回 `true`
     * 让 `run` 接着发之后的改动；否则回 `false`，照常进 `stale`。
     */
    async function adoptOwn(): Promise<boolean> {
        const readBack = options.readBack;
        if (readBack === undefined || unsure.length === 0) return false;
        const candidates = unsure;
        unsure = [];
        const server = await readBack.read();
        if (server === undefined) return false;
        const own = candidates.find((entry) => readBack.same(entry.body, server.body));
        if (own === undefined) return false;
        saved(server.revision, own.version);
        return true;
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
