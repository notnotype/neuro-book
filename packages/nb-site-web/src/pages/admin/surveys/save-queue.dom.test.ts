/**
 * 出题页的保存队列（`save-queue.ts`）：停顿到点才发、在途时合并、发出之后的改动、`stale_revision` 停下、别的失败可重试、草稿不合规则
 * 时不发、`flush` 的先后。前几组用手动时钟推进；最后一组不换时钟也不换停顿，接上产品的浏览器时钟（`host/clock.ts` 的 `browserClock`）
 * 与 `SAVE_PAUSE_MS`，核对真实计时下改了之后停够了才发，等的是 `send` 被调用，不按固定时长等。
 * 放在 happy-dom 里跑，是因为时钟模块的类型要窗口；页面上的保存状态与请求在 `SurveyEditPage.dom.test.ts`。
 */

import {describe, expect, it} from "vitest";

import type {Failure, Result} from "../../../http/core";
import {browserClock} from "../../../host/clock";
import {manualClock} from "../../../testing/manual-clock";
import {createSaveQueue, SAVE_PAUSE_MS} from "./save-queue";

/** 一个手动回答的 `send`：每次调用记下 `revision`，由测试决定什么时候、回什么。 */
function controlledSend(): {
    readonly calls: number[];
    readonly send: (revision: number) => Promise<Result<{readonly revision: number}>>;
    answer(result: Result<{readonly revision: number}>): void;
} {
    const calls: number[] = [];
    const waiting: ((result: Result<{readonly revision: number}>) => void)[] = [];
    return {
        calls,
        send: (revision) => {
            calls.push(revision);
            return new Promise((resolve) => waiting.push(resolve));
        },
        answer(result) {
            const next = waiting.shift();
            if (next === undefined) throw new Error("没有在途的保存");
            next(result);
        },
    };
}

/** 让在途的 `send` 回来之后的几步微任务跑完。 */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const ok = (revision: number): Result<{readonly revision: number}> => ({ok: true, value: {revision}});
const fail = (failure: Failure): Result<{readonly revision: number}> => ({ok: false, failure});

describe("保存队列", () => {
    it("停顿到点才发；每改一次重新计时", () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 3, send: send.send, canSend: () => true});
        queue.edited();
        clock.advance(SAVE_PAUSE_MS - 1);
        queue.edited();
        clock.advance(SAVE_PAUSE_MS - 1);
        expect(send.calls).toEqual([]);
        clock.advance(1);
        expect(send.calls).toEqual([3]);
        expect(queue.state.value).toBe("saving");
    });

    it("在途时又到了时机：只记一笔，回来后马上再发一次，带上一次回应的 revision；同一时刻只有一个在途", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 3, send: send.send, canSend: () => true});
        queue.edited();
        queue.trigger();
        queue.edited();
        queue.trigger();
        queue.trigger();
        expect(send.calls).toEqual([3]);
        send.answer(ok(4));
        await settle();
        expect(send.calls).toEqual([3, 4]);
        send.answer(ok(5));
        await settle();
        expect({state: queue.state.value, revision: queue.revision.value, pending: queue.pending.value}).toEqual({state: "saved", revision: 5, pending: false});
        expect(queue.savedAt.value).toBe(0);
    });

    it("发出之后才改的不算存过：回来后仍有没存上的改动", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 1, send: send.send, canSend: () => true});
        queue.edited();
        queue.trigger();
        queue.edited();
        send.answer(ok(2));
        await settle();
        expect(queue.pending.value).toBe(true);
        expect(send.calls).toEqual([1]);
    });

    it("stale_revision：停下，之后的改动与时机都不再发，flush 回 false", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 1, send: send.send, canSend: () => true});
        queue.edited();
        queue.trigger();
        send.answer(fail({kind: "code", code: "stale_revision", status: 409}));
        await settle();
        expect(queue.state.value).toBe("stale");
        queue.edited();
        clock.advance(SAVE_PAUSE_MS * 3);
        queue.trigger();
        expect(await queue.flush()).toBe(false);
        expect(send.calls).toEqual([1]);
    });

    it("别的失败停在 failed，带着失败；下一次时机照常重发", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 1, send: send.send, canSend: () => true});
        queue.edited();
        queue.trigger();
        const unavailable: Failure = {kind: "code", code: "unavailable", status: 503};
        send.answer(fail(unavailable));
        await settle();
        expect({state: queue.state.value, failure: queue.failure.value}).toEqual({state: "failed", failure: unavailable});
        queue.trigger();
        expect(send.calls).toEqual([1, 1]);
        send.answer(ok(2));
        await settle();
        expect({state: queue.state.value, failure: queue.failure.value}).toEqual({state: "saved", failure: undefined});
    });

    it("草稿不合规则（canSend 为假）时不发，flush 回 false；合了照常发", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        let valid = false;
        const queue = createSaveQueue({clock, revision: 1, send: send.send, canSend: () => valid});
        queue.edited();
        clock.advance(SAVE_PAUSE_MS);
        expect(await queue.flush()).toBe(false);
        expect(send.calls).toEqual([]);
        valid = true;
        const flushed = queue.flush();
        send.answer(ok(2));
        expect(await flushed).toBe(true);
    });

    it("flush 先等在途的那次，再把之后的改动发完", async () => {
        const clock = manualClock(0);
        const send = controlledSend();
        const queue = createSaveQueue({clock, revision: 1, send: send.send, canSend: () => true});
        queue.edited();
        queue.trigger();
        queue.edited();
        const flushed = queue.flush();
        send.answer(ok(2));
        await settle();
        expect(send.calls).toEqual([1, 2]);
        send.answer(ok(3));
        expect(await flushed).toBe(true);
        expect(queue.pending.value).toBe(false);
    });
});

describe("保存队列与产品的时钟", () => {
    it("改了之后停 SAVE_PAUSE_MS 发出", async () => {
        let sentAt: number | undefined;
        let release = (): void => undefined;
        const sent = new Promise<void>((resolve) => {
            release = resolve;
        });
        const queue = createSaveQueue({
            clock: browserClock(window),
            revision: 1,
            send: () => {
                sentAt = Date.now();
                release();
                return Promise.resolve({ok: true, value: {revision: 2}});
            },
            canSend: () => true,
        });
        const editedAt = Date.now();
        queue.edited();
        await sent;
        queue.dispose();
        // 计时器可能早一两毫秒到点。
        expect(sentAt! - editedAt).toBeGreaterThanOrEqual(SAVE_PAUSE_MS - 5);
    });
});
