/** 外部会话的读写锁：`shared` 并发、`exclusive` 独占、先到先排、排队时取消当场出队。 */

import {describe, expect, test} from "bun:test";

import {ExternalCallCancelled, SessionLock} from "./lock";

const never = new AbortController().signal;

describe("外部会话的读写锁", () => {
    test("两个 shared 同时持有", async () => {
        const lock = new SessionLock();
        const first = await lock.acquire("shared", never);
        const second = await lock.acquire("shared", never);
        expect(lock.state).toEqual({shared: 2, exclusive: false, waiting: 0});
        first();
        second();
        expect(lock.state).toEqual({shared: 0, exclusive: false, waiting: 0});
    });

    test("exclusive 等在途的 shared 结束后才拿到；排在它后面的 shared 不插队", async () => {
        const lock = new SessionLock();
        const reader = await lock.acquire("shared", never);
        const order: string[] = [];
        const writer = lock.acquire("exclusive", never).then((release) => {
            order.push("writer");
            return release;
        });
        const lateReader = lock.acquire("shared", never).then((release) => {
            order.push("late-reader");
            return release;
        });
        expect(lock.state).toEqual({shared: 1, exclusive: false, waiting: 2});
        reader();
        const releaseWriter = await writer;
        // 写者持有期间后到的读者仍在排队。
        expect(order).toEqual(["writer"]);
        expect(lock.state).toEqual({shared: 0, exclusive: true, waiting: 1});
        releaseWriter();
        (await lateReader)();
        expect(order).toEqual(["writer", "late-reader"]);
        expect(lock.state).toEqual({shared: 0, exclusive: false, waiting: 0});
    });

    test("两个 exclusive 串行：第二个等第一个释放", async () => {
        const lock = new SessionLock();
        const first = await lock.acquire("exclusive", never);
        let secondHeld = false;
        const second = lock.acquire("exclusive", never).then((release) => {
            secondHeld = true;
            return release;
        });
        expect(lock.state.waiting).toBe(1);
        expect(secondHeld).toBe(false);
        first();
        (await second)();
        expect(secondHeld).toBe(true);
    });

    test("排队的调用被取消：当场出队并抛 ExternalCallCancelled，后面的不受拖累", async () => {
        const lock = new SessionLock();
        const holder = await lock.acquire("exclusive", never);
        const controller = new AbortController();
        const cancelled = lock.acquire("exclusive", controller.signal);
        const survivor = lock.acquire("shared", never);
        expect(lock.state.waiting).toBe(2);
        controller.abort();
        await expect(cancelled).rejects.toBeInstanceOf(ExternalCallCancelled);
        expect(lock.state.waiting).toBe(1);
        holder();
        (await survivor)();
        expect(lock.state).toEqual({shared: 0, exclusive: false, waiting: 0});
    });

    test("队首的 exclusive 被取消后，它后面等着的 shared 可以放行", async () => {
        const lock = new SessionLock();
        const reader = await lock.acquire("shared", never);
        const controller = new AbortController();
        const writer = lock.acquire("exclusive", controller.signal);
        const lateReader = lock.acquire("shared", never);
        controller.abort();
        await expect(writer).rejects.toBeInstanceOf(ExternalCallCancelled);
        (await lateReader)();
        reader();
        expect(lock.state).toEqual({shared: 0, exclusive: false, waiting: 0});
    });

    test("取锁时信号已触发：直接抛，不占位；已拿到锁的不受之后的取消影响", async () => {
        const lock = new SessionLock();
        const aborted = AbortSignal.abort();
        await expect(lock.acquire("shared", aborted)).rejects.toBeInstanceOf(ExternalCallCancelled);
        expect(lock.state).toEqual({shared: 0, exclusive: false, waiting: 0});
        const controller = new AbortController();
        const release = await lock.acquire("exclusive", controller.signal);
        controller.abort();
        expect(lock.state.exclusive).toBe(true);
        release();
        release();
        expect(lock.state.exclusive).toBe(false);
    });
});
