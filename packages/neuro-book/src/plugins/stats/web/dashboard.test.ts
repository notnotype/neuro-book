/**
 * 统计视图的计算（docs/specs/stats/local.md 输出 8、13，Task 决定 3 到 6）：输入是只读接口交回的日记录形状，断言汇总、热力图、
 * 条形与用量表的结果。
 */

import {describe, expect, it} from "bun:test";

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";

import type {LocalDay, StatsDay} from "../shared/contracts";
import {barAxis, barSeries, dayWords, earliestDay, formatCost, formatSigned, heatmapWeeks, levelOf, monthStarts, shiftDay, summarize, usageCost, usageRows} from "./dashboard";

/** 2026-11-27 是周五。 */
const TODAY = "2026-11-27";

/** 一天的字数：`projects` 是项目 → [净增, 总字数]。 */
function words(day: LocalDay, projects: Readonly<Record<string, readonly [number, number]>>): StatsDay {
    const entries = Object.entries(projects);
    return {day, metrics: {
        [WORD_METRICS.added]: Object.fromEntries(entries.map(([project, [added]]) => [project, added])),
        [WORD_METRICS.total]: Object.fromEntries(entries.map(([project, [, total]]) => [project, total])),
    }};
}

const wrote = (day: LocalDay, added: number, total = 10_000): StatsDay => words(day, {p: [added, total]});

describe("一天的字数", () => {
    it("只把当天交过数的项目相加；没交过字数的日子缺测", () => {
        const table = dayWords([
            words("2026-11-25", {a: [300, 1000], b: [-50, 2000]}),
            words("2026-11-26", {a: [100, 1100]}),
            {day: "2026-11-27", metrics: {[USAGE_METRICS.requests]: {"local/m": 3}}},
        ]);
        expect(table.get("2026-11-25")).toEqual({day: "2026-11-25", added: 250, total: 3000});
        // b 那天没打开：总字数只有 a 的，不把 b 前一天的 2000 带过来。
        expect(table.get("2026-11-26")).toEqual({day: "2026-11-26", added: 100, total: 1100});
        expect(table.has("2026-11-27")).toBe(false);
    });
});

describe("汇总", () => {
    it("今天、本周从周一起、近一年含今天 365 天；没有数写“—”", () => {
        const table = dayWords([
            wrote("2025-11-27", 7), // 366 天前：不在近一年里
            wrote("2025-11-28", 11),
            wrote("2026-11-22", 13), // 上周日
            wrote("2026-11-23", 17), // 本周一
            wrote("2026-11-27", 19),
        ]);
        expect(summarize(table, TODAY)).toEqual({today: 19, week: 36, year: 60});
        expect(summarize(dayWords([]), TODAY)).toEqual({today: null, week: null, year: null});
        expect(formatSigned(null, "zh-CN")).toBe("—");
        expect(formatSigned(1234, "zh-CN")).toBe("+1,234");
        expect(formatSigned(-200, "zh-CN")).toBe("-200");
        expect(formatSigned(0, "zh-CN")).toBe("0");
    });
});

describe("热力图", () => {
    it("四档固定阈值的边界；零与负归淡底，缺测只留细框", () => {
        const level = (added: number) => levelOf({day: TODAY, added, total: 0});
        expect([1, 499, 500, 1999, 2000, 4999, 5000, 80_000].map(level)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
        expect(level(0)).toBe("zero");
        expect(level(-300)).toBe("zero");
        expect(levelOf(undefined)).toBe("none");
    });

    it("一列一周、周一在上，最后一列是本周，今天之后不画", () => {
        const weeks = heatmapWeeks(dayWords([wrote(TODAY, 600), wrote("2026-11-23", -5)]), TODAY);
        expect(weeks).toHaveLength(53);
        const last = weeks.at(-1)!;
        expect(last.monday).toBe("2026-11-23");
        expect(last.cells.map((cell) => cell?.day ?? null)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", null, null]);
        expect(last.cells.map((cell) => cell?.level ?? null)).toEqual(["zero", "none", "none", "none", 2, null, null]);
        // 第一列是 52 周前的周一，七格都画。
        expect(weeks[0]!.monday).toBe(shiftDay("2026-11-23", -52 * 7));
        expect(weeks[0]!.cells.every((cell) => cell !== null)).toBe(true);
        // 每列的第一格都是周一。
        expect(weeks.every((week) => new Date(`${week.cells[0]!.day}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    });

    it("月份标签在含 1 日的那一列", () => {
        const weeks = heatmapWeeks(dayWords([]), TODAY);
        const starts = monthStarts(weeks);
        // 2026-11-01 是周日：在 10-26 起的那一列。
        expect(starts.at(-1)).toEqual({column: weeks.findIndex((week) => week.monday === "2026-10-26"), month: "2026-11-01"});
        expect(starts).toHaveLength(12);
    });
});

describe("条形", () => {
    const year = dayWords([wrote(TODAY, 40), wrote("2026-11-23", 30), wrote("2026-11-22", -20), wrote("2025-11-28", 9)]);

    it("近 30 天一天一根，缺测的日子没有条", () => {
        const series = barSeries("30d", year, TODAY, null);
        expect(series.unit).toBe("day");
        expect(series.bars).toHaveLength(30);
        expect(series.bars[0]!.key).toBe("2026-10-29");
        expect(series.bars.at(-1)).toEqual({key: TODAY, from: TODAY, to: TODAY, added: 40, total: 10_000});
        expect(series.bars.find((bar) => bar.key === "2026-11-24")!.added).toBeNull();
    });

    it("近一年一周一根，周一起切，最后一根是本周", () => {
        const series = barSeries("1y", year, TODAY, null);
        expect(series.unit).toBe("week");
        expect(series.bars.at(-1)).toEqual({key: "2026-11-23", from: "2026-11-23", to: TODAY, added: 70, total: 10_000});
        expect(series.bars.at(-2)!.key).toBe("2026-11-16");
        expect(series.bars.at(-2)!.added).toBe(-20);
        // 第一根从近一年的第一天起（那一周的周一在范围外）。
        expect(series.bars[0]!.from).toBe("2025-11-28");
        expect(series.bars[0]!.added).toBe(9);
        expect(series.bars.slice(1).every((bar) => new Date(`${bar.from}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    });

    it("全部按跨度：90 天内按天、730 天内按周、更长按月", () => {
        const since = (days: number) => barSeries("all", year, TODAY, shiftDay(TODAY, -(days - 1)));
        expect(since(90).unit).toBe("day");
        expect(since(90).bars).toHaveLength(90);
        expect(since(91).unit).toBe("week");
        expect(since(730).unit).toBe("week");
        const months = since(731);
        expect(months.unit).toBe("month");
        expect(months.bars.at(-1)).toMatchObject({key: "2026-11-01", to: TODAY, added: 50});
        expect(months.bars.slice(1).every((bar) => bar.from.endsWith("-01"))).toBe(true);
        // 还没有任何数：只有今天一根，没有条。
        expect(barSeries("all", dayWords([]), TODAY, null).bars.map((bar) => bar.added)).toEqual([null]);
    });

    it("合并的一段写那段最后一个有数的日子的总字数", () => {
        const table = dayWords([wrote("2026-11-23", 30, 5000), wrote("2026-11-25", 10, 5010)]);
        expect(barSeries("1y", table, TODAY, null).bars.at(-1)!.total).toBe(5010);
    });

    it("“全部”的起点是最早有字数或用量的一天", () => {
        expect(earliestDay([
            {day: "2026-01-02", metrics: {"nbook.stats.error-codes": {"x:y": 1}}},
            {day: "2026-03-04", metrics: {[USAGE_METRICS.requests]: {"local/m": 1}}},
            wrote("2026-05-06", 1),
        ])).toBe("2026-03-04");
        expect(earliestDay([])).toBeNull();
    });

    it("纵轴的刻度都是整数并含 0，最大值很小时也不出小数", () => {
        expect(barAxis([1]).ticks).toEqual([1, 0]);
        expect(barAxis([3, 0]).ticks).toEqual([4, 2, 0]);
        expect(barAxis([1200, -300])).toEqual({top: 2000, bottom: -1000, ticks: [2000, 1000, 0, -1000]});
        expect(barAxis([]).ticks).toEqual([1, 0]);
        for (const max of [1, 2, 3, 5, 7, 9, 11, 49, 350]) expect(barAxis([max]).ticks.every(Number.isInteger)).toBe(true);
    });
});

describe("用量表", () => {
    const usage = (day: LocalDay, model: string, values: Partial<Record<keyof typeof USAGE_METRICS, number>>): StatsDay => ({
        day,
        metrics: Object.fromEntries(Object.entries(values).map(([field, value]) => [USAGE_METRICS[field as keyof typeof USAGE_METRICS], {[model]: value}])),
    });

    it("按模型汇总范围里的九个指标，请求多的在前", () => {
        const rows = usageRows([
            usage("2026-11-26", "a/x", {requests: 2, failures: 1, input: 100, output: 10, cacheRead: 40, cacheWrite: 5, cost: 1_500_000, unpriced: 0, incomplete: 1}),
            usage("2026-11-27", "a/x", {requests: 3, input: 200, output: 20, cost: 2_000_000}),
            usage("2026-11-27", "b/y", {requests: 9}),
            usage("2026-10-01", "c/z", {requests: 50}),
        ], "2026-10-29", TODAY);
        expect(rows.map((row) => row.model)).toEqual(["b/y", "a/x"]);
        expect(rows[1]).toEqual({model: "a/x", requests: 5, failures: 1, input: 300, output: 30, cacheRead: 40, cacheWrite: 5, costMicroUsd: 3_500_000, unpriced: 0, incomplete: 1});
    });

    it("一部分请求没有单价时金额后加“+”，全部没有单价写“—”", () => {
        const row = {model: "m", requests: 10, failures: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costMicroUsd: 6_840_000, unpriced: 0, incomplete: 0};
        expect(formatCost(usageCost(row), "zh-CN")).toBe("$6.84");
        expect(formatCost(usageCost({...row, unpriced: 3}), "zh-CN")).toBe("$6.84+");
        expect(formatCost(usageCost({...row, costMicroUsd: 0, unpriced: 10}), "zh-CN")).toBe("—");
        expect(formatCost(usageCost({...row, unpriced: 3}), "en-US")).toBe("$6.84+");
        // 没单价的请求加一次抛错的请求（抛错只记请求与失败）：没有任何费用，仍写“—”。
        expect(formatCost(usageCost({...row, requests: 6, failures: 1, unpriced: 5, costMicroUsd: 0}), "zh-CN")).toBe("—");
        // 全是抛错的请求：没有没单价的请求，费用照写 0。
        expect(formatCost(usageCost({...row, requests: 1, failures: 1, unpriced: 0, costMicroUsd: 0}), "zh-CN")).toBe("$0.00");
    });
});
