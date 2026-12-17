/**
 * 手动推进的产品时钟（`RuntimeClock` 的真实实现，不是替身库）：`schedule` 只登记，`advance` 才按到期顺序触发。
 * 触发的回调里再 `schedule` 的新定时器，若到期时刻落在本次推进范围内也会在同一次 `advance` 里触发。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

interface Timer {
    readonly dueAt: number;
    readonly callback: () => void;
    cancelled: boolean;
}

export class ManualClock implements RuntimeClock {
    #now: number;
    readonly #timers: Timer[] = [];

    constructor(startMs: number) {
        this.#now = startMs;
    }

    now(): number {
        return this.#now;
    }

    schedule(callback: () => void, ms: number): () => void {
        const timer: Timer = {dueAt: this.#now + ms, callback, cancelled: false};
        this.#timers.push(timer);
        return () => {
            timer.cancelled = true;
        };
    }

    /** 把时间推进 `ms` 毫秒，按到期时刻先后触发定时器。 */
    advance(ms: number): void {
        const target = this.#now + ms;
        for (;;) {
            const due = this.#timers
                .filter((timer) => !timer.cancelled && timer.dueAt <= target)
                .sort((a, b) => a.dueAt - b.dueAt)[0];
            if (due === undefined) break;
            due.cancelled = true;
            this.#now = Math.max(this.#now, due.dueAt);
            due.callback();
        }
        this.#now = target;
    }

    pendingCount(): number {
        return this.#timers.filter((timer) => !timer.cancelled).length;
    }
}
