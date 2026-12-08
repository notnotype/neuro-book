/**
 * 自动检查的时机（update-schedule.ts，plugin-sources 输出 15、验收 6）：时钟是注入的手动时钟，检查是一个记数的替身，所以只验证
 * 什么时候“该检查”，不联网、不等真实时间。真实的检查器与服务在 update-service.test.ts 与 plugins.test.ts。
 */

import {describe, expect, it} from "bun:test";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createUpdateSchedule, UPDATE_SCHEDULE} from "./update-schedule";

const HOUR = UPDATE_SCHEDULE.lookEveryMs;

/** 一个检查替身：记下调用与取消信号；`finish` 之前不结束；结束时像真实的检查那样记下“上次检查”的时刻。 */
function harness(options: {readonly enabled?: () => boolean; readonly hold?: boolean} = {}) {
    const clock = new ManualClock();
    const state = {last: null as number | null, calls: 0, signals: [] as AbortSignal[], errors: [] as unknown[], failWith: null as Error | null};
    let gate = Promise.withResolvers<void>();
    const schedule = createUpdateSchedule({
        clock,
        enabled: options.enabled ?? (() => true),
        lastCheckedAt: () => state.last,
        check: async (signal) => {
            state.calls += 1;
            state.signals.push(signal);
            if (options.hold === true) await gate.promise;
            if (state.failWith !== null) throw state.failWith;
            state.last = clock.now();
        },
        onError: (error) => state.errors.push(error),
    });
    return {clock, state, schedule, release: () => gate.resolve(), reset: () => void (gate = Promise.withResolvers<void>())};
}

/** 一小时一小时地前进：回调里新登记的计时要到下一次 `advance` 才触发，所以不能一步跨多个小时来模拟“每小时看一次”。 */
async function hours(clock: ManualClock, count: number, settled: () => Promise<void>): Promise<void> {
    for (let index = 0; index < count; index += 1) {
        clock.advance(HOUR);
        await settled();
    }
}

describe("自动检查的时机", () => {
    it("就绪 60 秒后检查一次；24 小时内每小时看一次都不再查；满 24 小时再查", async () => {
        const {clock, state, schedule} = harness();
        schedule.start();

        clock.advance(UPDATE_SCHEDULE.firstLookMs - 1);
        expect(state.calls).toBe(0);
        clock.advance(1);
        await waitUntil("第一次检查结束", () => state.last === UPDATE_SCHEDULE.firstLookMs);
        expect(state.calls).toBe(1);

        // 之后每小时看一次：23 次都不到 24 小时。
        await hours(clock, 23, () => Promise.resolve());
        expect(state.calls).toBe(1);
        // 第 24 小时，距上次检查正好满 24 小时。
        clock.advance(HOUR);
        await waitUntil("第二次检查结束", () => state.calls === 2 && state.last === UPDATE_SCHEDULE.firstLookMs + 24 * HOUR);
        await schedule.stop();
    });

    it("睡眠醒来：错过的定时器只触发一次，只查一次", async () => {
        const {clock, state, schedule} = harness();
        schedule.start();
        clock.advance(UPDATE_SCHEDULE.firstLookMs);
        await waitUntil("第一次检查结束", () => state.last !== null);

        // 电脑睡了 30 小时：醒来时定时器只触发一次，那一刻距上次检查已超过 24 小时。
        clock.advance(30 * HOUR);
        await waitUntil("补查一次", () => state.calls === 2 && state.last === UPDATE_SCHEDULE.firstLookMs + 30 * HOUR);
        expect(state.calls).toBe(2);
        await schedule.stop();
    });

    it("自动检查关着时不查；打开之后下一次看就查", async () => {
        let on = false;
        const {clock, state, schedule} = harness({enabled: () => on});
        schedule.start();
        clock.advance(UPDATE_SCHEDULE.firstLookMs);
        await hours(clock, 30, () => Promise.resolve());
        expect(state.calls).toBe(0);

        on = true;
        clock.advance(HOUR);
        await waitUntil("打开后补查", () => state.calls === 1);
        await schedule.stop();
    });

    it("检查还没结束时不叠一次：同一时刻只有一次检查", async () => {
        const {clock, state, schedule, release} = harness({hold: true});
        schedule.start();
        clock.advance(UPDATE_SCHEDULE.firstLookMs);
        expect(state.calls).toBe(1);

        await hours(clock, 30, () => Promise.resolve());
        expect(state.calls).toBe(1);

        release();
        await schedule.stop();
    });

    it("停止：取消定时器、中止进行中的检查并等它结束；之后不再检查", async () => {
        const {clock, state, schedule, release} = harness({hold: true});
        schedule.start();
        clock.advance(UPDATE_SCHEDULE.firstLookMs);
        expect(state.signals[0]!.aborted).toBe(false);

        const stopping = schedule.stop();
        expect(state.signals[0]!.aborted).toBe(true);
        release();
        await stopping;

        await hours(clock, 30, () => Promise.resolve());
        expect(state.calls).toBe(1);
        expect(state.errors).toEqual([]);
    });

    it("检查抛出没预料到的错误：交给 onError，下一小时照常再看；被停止中止的不算错误", async () => {
        const {clock, state, schedule} = harness();
        state.failWith = new Error("boom");
        schedule.start();
        clock.advance(UPDATE_SCHEDULE.firstLookMs);
        await waitUntil("错误交给 onError", () => state.errors.length === 1);
        expect(state.errors[0]).toBe(state.failWith);

        // 失败没有记“上次检查”，所以下一个小时就再试。
        clock.advance(HOUR);
        await waitUntil("下一小时再试", () => state.calls === 2);
        await schedule.stop();
    });
});
