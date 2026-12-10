/** 同步引擎：假接口加内存存储，验证拉取后的本机、推送批次、去抖与失败后的重算。规则本身在 reading-sync-plan.dom.test.ts。 */
import {beforeEach, describe, expect, it, vi} from "vitest";
import type {PushReadingPositionsRequest, ReadingSyncResponse} from "@notnotype/nb-site-novels-contract/constants";

import type {ApiResult} from "../http/api";
import {createReadingSync, READER_PREFS_STAMP_KEY, type ReadingSyncOptions} from "./reading-sync";
import {listReadingPositions, READER_PREFS_KEY, readReadingPosition, writeReadingPosition} from "./storage";

class MemoryStorage implements Storage {
    private readonly map = new Map<string, string>();
    get length(): number {
        return this.map.size;
    }
    key(index: number): string | null {
        return [...this.map.keys()][index] ?? null;
    }
    getItem(key: string): string | null {
        return this.map.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.map.set(key, value);
    }
    removeItem(key: string): void {
        this.map.delete(key);
    }
    clear(): void {
        this.map.clear();
    }
}

const ok = <T>(value: T): ApiResult<T> => ({ok: true, value});
const fail = (): ApiResult<never> => ({ok: false, failure: {kind: "network"}});

function harness(serverSync: ReadingSyncResponse, extra: Partial<ReadingSyncOptions> = {}) {
    const storage = new MemoryStorage();
    const pushes: PushReadingPositionsRequest[] = [];
    /** 与 `pushes` 一一对应：每次推带没带 `keepalive`。 */
    const pushKeepalives: (boolean | undefined)[] = [];
    /** 设上之后推位置的请求停在这里，直到放行：模拟慢网络里还没回来的上一次推。 */
    let gate: Promise<void> | null = null;
    const prefsPushes: unknown[] = [];
    const calls = {sync: 0};
    let failPush = false;
    const timers: (() => void)[] = [];
    let clock = 1_000;
    let changed = 0;
    const sync = createReadingSync({
        api: {
            getReadingSync: async () => {
                calls.sync += 1;
                return ok(serverSync);
            },
            pushReadingPositions: async (body, pushOptions) => {
                pushes.push(body);
                pushKeepalives.push(pushOptions?.keepalive);
                await gate;
                return failPush ? fail() : ok({results: body.items.map((item) => ({workId: item.workId, outcome: "applied" as const}))});
            },
            pushReaderPrefs: async (body) => {
                prefsPushes.push(body);
                return failPush ? fail() : ok({outcome: "applied" as const});
            },
        },
        storage,
        now: () => clock,
        setTimer: (callback) => timers.push(callback),
        clearTimer: () => {},
        onLocalChanged: () => {
            changed += 1;
        },
        ...extra,
    });
    return {
        storage,
        sync,
        pushes,
        pushKeepalives,
        prefsPushes,
        calls,
        timers,
        tick: (ms: number) => (clock += ms),
        failPushes: (value: boolean) => (failPush = value),
        changed: () => changed,
        holdPushes(): () => void {
            let release = (): void => {};
            gate = new Promise<void>((resolve) => (release = resolve));
            return release;
        },
    };
}

const empty: ReadingSyncResponse = {serverTime: 5_000, positions: [], removals: [], prefs: null};

describe("pull", () => {
    let h: ReturnType<typeof harness>;
    beforeEach(() => {
        h = harness({
            ...empty,
            positions: [{workId: "w_srv", chapterId: "c_srv", paragraphKey: "p9", blockIndex: 2, updatedAt: 900}],
            removals: [{workId: "w_gone", removedAt: 800}],
            prefs: {prefs: {fontSize: 21}, updatedAt: 700},
        });
        writeReadingPosition(h.storage, "w_gone", {chapterId: "c1", updatedAt: 100});
        writeReadingPosition(h.storage, "w_local", {chapterId: "c2", updatedAt: 400, scrollTop: 50});
    });

    it("写入服务端更新、删掉别处删除的、把本机独有的推上去，并通知本机已变", async () => {
        expect(await h.sync.pull()).toBe(true);
        expect(readReadingPosition(h.storage, "w_srv")).toMatchObject({chapterId: "c_srv", paragraphKey: "p9", blockIndex: 2, updatedAt: 900});
        expect(readReadingPosition(h.storage, "w_gone")).toBeNull();
        expect(h.pushes).toHaveLength(1);
        expect(h.pushes[0]!.items.map((item) => item.workId)).toEqual(["w_local"]);
        expect(JSON.parse(h.storage.getItem(READER_PREFS_KEY)!)).toEqual({fontSize: 21});
        expect(h.storage.getItem(READER_PREFS_STAMP_KEY)).toBe("700");
        expect(h.changed()).toBe(1);
    });

    it("同时调两次只请求一次", async () => {
        await Promise.all([h.sync.pull(), h.sync.pull()]);
        expect(h.calls.sync).toBe(1);
    });

    it("本机比服务端新的超过 20 本时分批推", async () => {
        const many = harness(empty);
        for (let index = 0; index < 45; index += 1) writeReadingPosition(many.storage, `w_${index}`, {chapterId: "c", updatedAt: 10 + index});
        await many.sync.pull();
        expect(many.pushes.map((push) => push.items.length)).toEqual([20, 20, 5]);
    });

    it("推失败时 pull 返回 false，本机不变；下次 pull 按时间戳重新算出要推的", async () => {
        h.failPushes(true);
        expect(await h.sync.pull()).toBe(false);
        expect(readReadingPosition(h.storage, "w_local")).not.toBeNull();
        h.failPushes(false);
        h.pushes.length = 0;
        // 服务端那份没变，本机 w_local 仍是独有的
        await h.sync.pull();
        expect(h.pushes[0]!.items.map((item) => item.workId)).toEqual(["w_local"]);
    });
});

describe("推送", () => {
    it("写位置后去抖合并成一批：同一本书连写多次只推一次最新的", async () => {
        const h = harness(empty);
        writeReadingPosition(h.storage, "w_a", {chapterId: "c1", updatedAt: 10});
        h.sync.notePositionWritten("w_a");
        writeReadingPosition(h.storage, "w_a", {chapterId: "c3", updatedAt: 30});
        h.sync.notePositionWritten("w_a");
        h.sync.notePositionWritten("w_a");
        expect(h.timers).toHaveLength(1);
        h.timers[0]!();
        await h.sync.flush();
        expect(h.pushes).toHaveLength(1);
        expect(h.pushes[0]!.items).toEqual([{workId: "w_a", chapterId: "c3", paragraphKey: null, blockIndex: null, updatedAt: 30}]);
    });

    it("推失败后待推标记保留，下一次冲刷再推", async () => {
        const h = harness(empty);
        writeReadingPosition(h.storage, "w_a", {chapterId: "c1", updatedAt: 10});
        h.sync.notePositionWritten("w_a");
        h.failPushes(true);
        await h.sync.flush();
        h.failPushes(false);
        await h.sync.flush();
        expect(h.pushes).toHaveLength(2);
        await h.sync.flush();
        expect(h.pushes).toHaveLength(2);
    });

    it("偏好改动记下时间戳并推整份；本机从没改过时 pull 不推缺省值", async () => {
        const h = harness(empty);
        h.storage.setItem(READER_PREFS_KEY, JSON.stringify({fontSize: 19, theme: "dark", nested: {bad: true}}));
        await h.sync.pull();
        expect(h.prefsPushes).toEqual([]);
        h.tick(500);
        h.sync.notePrefsChanged();
        await h.sync.flush({keepalive: true});
        expect(h.prefsPushes).toEqual([{prefs: {fontSize: 19, theme: "dark"}, updatedAt: 1_500}]);
    });

    it("页面转入后台的 keepalive 冲刷不排在慢请求后面：上一次推还没回来也立即发出，且带 keepalive", async () => {
        const h = harness(empty);
        const release = h.holdPushes();
        writeReadingPosition(h.storage, "w_a", {chapterId: "c1", updatedAt: 10});
        h.sync.notePositionWritten("w_a");
        const slow = h.sync.flush();
        await vi.waitFor(() => expect(h.pushes).toHaveLength(1));

        writeReadingPosition(h.storage, "w_b", {chapterId: "c2", updatedAt: 20});
        h.sync.notePositionWritten("w_b");
        const hidden = h.sync.flush({keepalive: true});
        await vi.waitFor(() => expect(h.pushes).toHaveLength(2));
        expect(h.pushKeepalives).toEqual([false, true]);
        expect(h.pushes[1]!.items.map((item) => item.workId)).toEqual(["w_b"]);

        release();
        await Promise.all([slow, hidden]);
    });

    it("本机存档已不属于这个账号（另一个标签页换了账号）：不推、丢掉待推的、通知宿主一次，之后不再受理", async () => {
        const lost = vi.fn();
        const h = harness(empty, {ownerLost: () => true, onOwnerLost: lost});
        writeReadingPosition(h.storage, "w_a", {chapterId: "c1", updatedAt: 10});
        h.sync.notePositionWritten("w_a");
        h.sync.notePrefsChanged();
        await h.sync.flush();
        await h.sync.flush({keepalive: true});
        expect(h.pushes).toEqual([]);
        expect(h.prefsPushes).toEqual([]);
        expect(lost).toHaveBeenCalledTimes(1);
        h.sync.notePositionWritten("w_a");
        expect(h.timers.length).toBeLessThanOrEqual(1);
    });

    it("dispose 之后不再调度也不推", async () => {
        const h = harness(empty);
        writeReadingPosition(h.storage, "w_a", {chapterId: "c1", updatedAt: 10});
        h.sync.dispose();
        h.sync.notePositionWritten("w_a");
        await h.sync.flush();
        expect(h.timers).toHaveLength(0);
        expect(h.pushes).toHaveLength(0);
        expect(listReadingPositions(h.storage)).toHaveLength(1);
    });
});
