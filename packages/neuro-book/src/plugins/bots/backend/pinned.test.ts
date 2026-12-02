/**
 * 置顶记录 `bots-pinned`（docs/specs/bots/bots.md 输出 24、23 第 7 步）：置顶值的先后、读不懂与读不了的区别、写入时滤掉已删除的 bot。
 * 记录接照存储合同写的内存记录（`testing/memory-record.ts`），造真实存储造不出的读失败、`unknown-outcome` 与重置冲突；
 * 损坏与版本不认识的真实路径由 bots.test.ts 在真实内核上测。
 */

import {describe, expect, test} from "bun:test";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {PinnedBots} from "./pinned";
import {memoryRecord} from "./testing/memory-record";
import type {MemoryRecord} from "./testing/memory-record";

type Value = {pinned: Record<string, number>};

/** 可以往回拨的时钟：置顶值不能只靠它递增。 */
function clockAt(start: number): RuntimeClock & {set(now: number): void} {
    let now = start;
    return {now: () => now, schedule: () => () => undefined, set: (next) => {
        now = next;
    }};
}

async function pinsOn(record: MemoryRecord<Value>, clock: RuntimeClock = clockAt(100)) {
    const reported: string[] = [];
    const pins = new PinnedBots({storage: record.storage, clock, report: (code) => reported.push(code)});
    await pins.load();
    return {pins, reported};
}

const stored = (record: MemoryRecord<Value>): Readonly<Record<string, number>> | string => {
    const now = record.stored();
    return now.status === "ok" ? now.value.pinned : now.status;
};

const LIVE = new Set(["lyra", "nova", "vega"]);

describe("置顶值（输出 24）", () => {
    test("置顶交回新值、再置顶不动；同一毫秒连着置顶与时钟回拨时仍是后置顶的大；取消交回 null，没置顶时取消不写", async () => {
        const record = memoryRecord<Value>({status: "missing"});
        const clock = clockAt(100);
        const {pins} = await pinsOn(record, clock);
        expect(pins.get("lyra")).toBeNull();

        expect(await pins.set("lyra", true, LIVE)).toEqual({ok: true, pinnedAt: 100, changed: true});
        // 同一毫秒再置顶一个：比现有的大。
        const nova = await pins.set("nova", true, LIVE);
        expect(nova).toMatchObject({ok: true, changed: true});
        expect((nova as {pinnedAt: number}).pinnedAt).toBeGreaterThan(100);
        // 时钟回拨到 50：仍比现有的都大。
        clock.set(50);
        const vega = await pins.set("vega", true, LIVE);
        expect((vega as {pinnedAt: number}).pinnedAt).toBeGreaterThan((nova as {pinnedAt: number}).pinnedAt);

        // 已置顶的再置顶：不动、不写，交回原值。
        const writes = record.writes();
        expect(await pins.set("lyra", true, LIVE)).toEqual({ok: true, pinnedAt: 100, changed: false});
        expect(record.writes()).toBe(writes);

        expect(await pins.set("lyra", false, LIVE)).toEqual({ok: true, pinnedAt: null, changed: true});
        expect(pins.get("lyra")).toBeNull();
        expect(Object.keys(stored(record) as object).sort()).toEqual(["nova", "vega"]);
        expect(await pins.set("lyra", false, LIVE)).toEqual({ok: true, pinnedAt: null, changed: false});
        expect(record.writes()).toBe(writes + 1);

        // 取消之后再置顶：拿到比现有的都大的新值，排到最上面。
        const again = await pins.set("lyra", true, LIVE);
        expect((again as {pinnedAt: number}).pinnedAt).toBeGreaterThan((vega as {pinnedAt: number}).pinnedAt);
    });

    test("新开一份（重启）读到存着的置顶", async () => {
        const record = memoryRecord<Value>({status: "ok", value: {pinned: {lyra: 3, nova: 9}}});
        const {pins, reported} = await pinsOn(record);
        expect([pins.get("lyra"), pins.get("nova"), pins.get("vega")]).toEqual([3, 9, null]);
        expect(reported).toEqual([]);
    });
});

describe("读不懂、读不了、打不开（输出 24、设计审查第 9 条）", () => {
    for (const status of ["corrupt", "unsupported-version"] as const) {
        test(`${status}：当成没有置顶、写 pinned-unreadable；删除不重置；下一次置顶按 revision 重置（原件进原件区），只留此刻的值`, async () => {
            const record = memoryRecord<Value>({status});
            const {pins, reported} = await pinsOn(record);
            expect(reported).toEqual(["pinned-unreadable"]);
            expect(pins.get("lyra")).toBeNull();

            expect(await pins.forget("nova", new Set(["lyra", "vega"]))).toEqual({ok: true, changed: false});
            expect(stored(record)).toBe(status);

            expect(await pins.set("lyra", true, LIVE)).toEqual({ok: true, pinnedAt: 100, changed: true});
            expect(stored(record)).toEqual({lyra: 100});
            expect(record.originals()).toBe(1);
        });
    }

    test("读不懂、重置撞上别人先写（conflict）：交回失败，原件不被盖掉、置顶不变", async () => {
        const record = memoryRecord<Value>({status: "corrupt"});
        const {pins} = await pinsOn(record);
        record.failNextWrite("conflict");
        const failed = await pins.set("lyra", true, LIVE);
        expect(failed).toMatchObject({ok: false, changed: false});
        expect((failed as {detail: string}).detail).toContain("conflict");
        expect(stored(record)).toBe("corrupt");
        expect(record.originals()).toBe(0);
        expect(pins.get("lyra")).toBeNull();
    });

    test("读不了：写 pinned-failed、当成没有置顶，但不当成没有记录：取消一个没置顶的也去重读，下一次置顶在存着的值上改", async () => {
        const record = memoryRecord<Value>({status: "ok", value: {pinned: {nova: 5}}});
        record.failReads(1);
        const {pins, reported} = await pinsOn(record);
        expect(reported).toEqual(["pinned-failed"]);
        expect(pins.get("nova")).toBeNull();

        // 内存不可信时取消也写一次（在读到的值上），读到 nova 的置顶，交回变了。
        expect(await pins.set("lyra", false, LIVE)).toEqual({ok: true, pinnedAt: null, changed: true});
        expect(pins.get("nova")).toBe(5);
        expect(stored(record)).toEqual({nova: 5});

        const lyra = await pins.set("lyra", true, LIVE);
        expect((lyra as {pinnedAt: number}).pinnedAt).toBeGreaterThan(5);
        expect(Object.keys(stored(record) as object).sort()).toEqual(["lyra", "nova"]);
    });

    test("打不开：写 pinned-failed，之后的置顶交回失败", async () => {
        const reported: string[] = [];
        const storage = {open: async () => ({ok: false, code: "io-error", detail: "打不开"})};
        const pins = new PinnedBots({storage: storage as never, clock: clockAt(1), report: (code) => reported.push(code)});
        await pins.load();
        expect(reported).toEqual(["pinned-failed"]);
        const failed = await pins.set("lyra", true, LIVE);
        expect(failed).toMatchObject({ok: false});
        expect((failed as {detail: string}).detail).toContain("io-error");
    });

    test("写入结果不确定（unknown-outcome）：重读到写下了就交回成功；没写下就交回失败，置顶照读到的", async () => {
        const record = memoryRecord<Value>({status: "missing"});
        const {pins} = await pinsOn(record);
        record.failNextWrite("unknown-outcome", {written: true});
        expect(await pins.set("lyra", true, LIVE)).toEqual({ok: true, pinnedAt: 100, changed: true});

        record.failNextWrite("unknown-outcome", {written: false});
        expect(await pins.set("nova", true, LIVE)).toMatchObject({ok: false, changed: false});
        expect(pins.get("nova")).toBeNull();
        expect(stored(record)).toEqual({lyra: 100});
    });
});

describe("已删除的 bot（输出 23 第 7 步、24）", () => {
    test("写入时滤掉不在的 bot：记录里的残项随下一次置顶清掉", async () => {
        const record = memoryRecord<Value>({status: "ok", value: {pinned: {gone: 9, lyra: 3}}});
        const {pins} = await pinsOn(record);
        const nova = await pins.set("nova", true, new Set(["lyra", "nova"]));
        expect((nova as {pinnedAt: number}).pinnedAt).toBeGreaterThan(3);
        expect(Object.keys(stored(record) as object).sort()).toEqual(["lyra", "nova"]);
    });

    test("forget 从记录里删掉它；内存里没有它时不写；写不下交回失败", async () => {
        const record = memoryRecord<Value>({status: "ok", value: {pinned: {lyra: 3, nova: 4}}});
        const {pins} = await pinsOn(record);
        expect(await pins.forget("lyra", new Set(["nova", "vega"]))).toEqual({ok: true, changed: false});
        expect(stored(record)).toEqual({nova: 4});
        expect(pins.get("lyra")).toBeNull();

        const writes = record.writes();
        expect(await pins.forget("vega", new Set(["nova"]))).toEqual({ok: true, changed: false});
        expect(record.writes()).toBe(writes);

        record.failNextWrite("io-error");
        const failed = await pins.forget("nova", new Set());
        expect(failed).toMatchObject({ok: false});
        expect(stored(record)).toEqual({nova: 4});
    });
});
