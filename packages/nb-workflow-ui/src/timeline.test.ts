import {describe, expect, it} from "bun:test";

import {formatCost, formatDuration, formatTokens, isReadablePreview} from "./format";
import {fitText, textWidth} from "./layout/text-metrics";
import {node, snapshot, T0, twoRoundLoop} from "./testing/graphs";
import {buildTimeline} from "./timeline";

const timed = (id: string, start: number, end: number | null, patch: Parameters<typeof node>[1] = {}) => node(id, {startedAt: T0 + start, ...(end === null ? {status: "running"} : {endedAt: T0 + end, durationMs: end - start}), ...patch});

describe("耗时时间线", () => {
    it("按发生的先后放在轴上，还在跑的画到此刻", () => {
        const model = buildTimeline(snapshot([timed("a", 0, 4000), timed("b", 4000, null)], []), {now: T0 + 10_000});
        expect(model.groups).toHaveLength(1);
        const [a, b] = model.groups[0]!.rows;
        expect(a!.bar).toEqual({start: 0, length: 0.4});
        expect(b!.bar!.start).toBeCloseTo(0.4);
        expect(b!.bar!.length).toBeCloseTo(0.6);
        expect(model.elapsedMs).toBe(10_000);
        expect(model.ticks).toEqual([{at: 0, ms: 0}, {at: 0.25, ms: 2500}, {at: 0.5, ms: 5000}, {at: 0.75, ms: 7500}, {at: 1, ms: 10_000}]);
    });

    it("循环每一轮各成一组，写循环的名字与轮次；宿主给了名字的工序用它的名字", () => {
        const model = buildTimeline(twoRoundLoop(), {now: T0});
        expect(model.groups.map((group) => [group.label, group.round, group.rows.length])).toEqual([[null, null, 1], ["审修循环", 1, 3], ["审修循环", 2, 3], [null, null, 1]]);
        expect(model.groups.map((group) => group.phase)).toEqual(["prepare", null, null, "finish"]);
        const named = buildTimeline(snapshot([node("a", {stageId: "raw-id"}), node("b", {stageId: "other"})], []), {now: T0, stageLabels: {"raw-id": "准备"}});
        expect(named.groups.map((group) => [group.label, group.phase])).toEqual([["准备", null], [null, null]]);
    });

    it("等人的长空档缩短，并在轴上标出缩掉多久；干活的条仍看得见", () => {
        const hour = 3_600_000;
        const model = buildTimeline(snapshot([timed("a", 0, 5000), timed("gate", 5000, 5000 + hour, {kind: "human_gate"}), timed("b", 5000 + hour, 10_000 + hour)], []), {now: T0});
        expect(model.breaks).toHaveLength(1);
        expect(model.breaks[0]!.ms).toBe(hour);
        const rows = model.groups[0]!.rows;
        expect(rows[0]!.bar!.length).toBeGreaterThan(0.4);
        expect(rows[1]!.bar!.length).toBeLessThan(0.15);
        expect(rows[1]!.durationMs).toBe(hour);
        expect(rows[2]!.bar!.start + rows[2]!.bar!.length).toBeCloseTo(1);
    });

    it("还没开始的节点没有条；一个都没开始时没有刻度；终点不占一行", () => {
        const model = buildTimeline(snapshot([node("a", {status: "pending"}), node("end", {kind: "terminal"})], []), {now: T0});
        expect(model.groups[0]!.rows.map((row) => row.bar)).toEqual([null]);
        expect(model.ticks).toEqual([]);
        expect(model.elapsedMs).toBe(0);
    });
});

describe("数字与文字", () => {
    it("耗时、token、金额按大小换单位", () => {
        expect([-5, 0, 420, 999.6, 1580, 9996, 12_340, 59_960, 125_000, 3_720_000].map(formatDuration)).toEqual(["0ms", "0ms", "420ms", "1.00s", "1.58s", "10.0s", "12.3s", "1m 00s", "2m 05s", "1h 02m"]);
        expect([999, 9140, 99_999, 173_400, 999_960, 2_500_000].map(formatTokens)).toEqual(["999", "9,140", "99,999", "173.4k", "1.00M", "2.50M"]);
        expect([0, 0.0042, 0.043, 1.284].map(formatCost)).toEqual(["$0.00", "$0.0042", "$0.043", "$1.28"]);
    });

    it("截断不劈开代理对，放得下的原样返回", () => {
        expect(fitText("短", 100, 13)).toBe("短");
        const cut = fitText("𠮷𠮷𠮷𠮷𠮷𠮷", 50, 13);
        expect(cut).toBe("𠮷𠮷…");
        expect(textWidth(cut, 13)).toBeLessThanOrEqual(50);
    });

    it("JSON 原文与空白不算能读的摘要", () => {
        expect([" {\"a\":1}", "[1]", "  ", undefined, "写了 3 段"].map((text) => isReadablePreview(text))).toEqual([false, false, false, false, true]);
    });
});
