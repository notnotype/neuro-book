/**
 * 合并推送：触发多少次都只算一次，两次推送之间至少隔 `intervalMs`；算的时候又触发了，算完再推一次。推整份的远程事件用它限频：
 * Agent 的 `treeChanged`、`jobsChanged`（subagents.md 输出 22、jobs.md 输出 9），后台任务的 `changed`（workbench/background-tasks.md 输出 9）。
 * 个别要马上到窗口的变化用 `triggerNow()` 跳过间隔。只用注入的时钟计时，前后端都能用。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

export class PushThrottle<T> {
    #timer: (() => void) | null = null;
    #running = false;
    #dirty = false;
    /** 算的途中收到过 `triggerNow()`：算完不等间隔直接再算。 */
    #immediate = false;
    #closed = false;
    #last = Number.NEGATIVE_INFINITY;

    /** `failed`：计算抛错时调用（写诊断）；下一次触发照常重算。 */
    constructor(private readonly options: {readonly clock: RuntimeClock; readonly intervalMs: number; readonly compute: () => T | Promise<T>; readonly push: (value: T) => void; readonly failed: (error: unknown) => void}) {}

    trigger(): void {
        if (this.#closed) return;
        if (this.#running) {
            this.#dirty = true;
            return;
        }
        if (this.#timer !== null) return;
        const {clock, intervalMs} = this.options;
        this.#timer = clock.schedule(() => void this.#flush(), Math.max(0, this.#last + intervalMs - clock.now()));
    }

    /**
     * 不等间隔：取消在等的计时，立即重算并推送。正在算时记一笔，算完立刻再算一次。给“窗口马上要看到”的变化用，调用方自己保证
     * 触发不密（例如已经按内容去重），否则就失去了限频。
     */
    triggerNow(): void {
        if (this.#closed) return;
        if (this.#running) {
            this.#dirty = true;
            this.#immediate = true;
            return;
        }
        this.#timer?.();
        this.#timer = null;
        void this.#flush();
    }

    close(): void {
        this.#closed = true;
        this.#timer?.();
        this.#timer = null;
    }

    async #flush(): Promise<void> {
        this.#timer = null;
        if (this.#closed) return;
        this.#running = true;
        this.#dirty = false;
        try {
            const value = await this.options.compute();
            this.#last = this.options.clock.now();
            if (!this.#closed) this.options.push(value);
        } catch (error) {
            this.options.failed(error);
        } finally {
            this.#running = false;
        }
        if (this.#immediate) {
            this.#immediate = false;
            this.#dirty = false;
            void this.#flush();
        } else if (this.#dirty) this.trigger();
    }
}
