/**
 * 统计视图的计算（docs/specs/stats/local.md 输出 8、13，Task 决定 3 到 6）：输入是只读接口交回的日记录形状，断言汇总、热力图、
 * 条形与用量表的结果。
 */

import {describe, expect, it} from "bun:test";

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";

import type {LocalDay, StatsDay} from "../shared/contracts";
import {barAxis, barSeries, cacheRate, FULL_WEEKS, heatmapGeometry, levelFor, dayTokens, dayWords, earliestDay, formatAxis, formatCompact, formatCost, formatFailureRate, formatPercent, formatSigned, heatmapWeeks, levelOf, modelLines, modelPalette, monthStarts, projectRows, quartileThresholds, shiftDay, summarize, usageCost, usageRows, usageTotals, weekdayAverages, writingFigures} from "./dashboard";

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
        const table = dayWords([wrote(TODAY, 600), wrote("2026-11-23", -5)]);
        const weeks = heatmapWeeks(TODAY, FULL_WEEKS, (day) => levelOf(table.get(day)));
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

    it("按宽度排版：放得下一年时格子取 10 到 12 里最大的；放不下就固定 10、从左去掉早的周；量不到宽度时画满一年", () => {
        // 53 列 × (12 + 3) − 3 + 28 = 820：恰好放得下最大的格子。
        expect(heatmapGeometry(820)).toEqual({size: 12, weeks: 53});
        expect(heatmapGeometry(2000)).toEqual({size: 12, weeks: 53});
        // 53 × 13 − 3 + 28 = 714：格子缩到 10 仍画满一年。
        expect(heatmapGeometry(714)).toEqual({size: 10, weeks: 53});
        expect(heatmapGeometry(713)).toEqual({size: 10, weeks: 52});
        expect(heatmapGeometry(360)).toEqual({size: 10, weeks: 25});
        expect(heatmapGeometry(10)).toEqual({size: 10, weeks: 4});
        expect(heatmapGeometry(null)).toEqual({size: 12, weeks: 53});
        // 裁过的周列：最后一列仍是本周。
        const cropped = heatmapWeeks(TODAY, 25, () => "none");
        expect(cropped).toHaveLength(25);
        expect(cropped.at(-1)!.monday).toBe("2026-11-23");
        expect(cropped[0]!.monday).toBe(shiftDay("2026-11-23", -24 * 7));
    });

    it("模型热力图按给定的阈值分档：没有数是缺测", () => {
        expect([null, 0, 5, 10, 25, 99].map((value) => levelFor(value, [10, 20, 30]))).toEqual(["none", "zero", 1, 2, 3, 4]);
    });

    it("月份标签在含 1 日的那一列", () => {
        const weeks = heatmapWeeks(TODAY, FULL_WEEKS, () => "none");
        const starts = monthStarts(weeks);
        // 2026-11-01 是周日：在 10-26 起的那一列。
        expect(starts.at(-1)).toEqual({column: weeks.findIndex((week) => week.monday === "2026-10-26"), month: "2026-11-01"});
        expect(starts).toHaveLength(12);
    });
});

describe("条形", () => {
    const year = dayWords([wrote(TODAY, 40), wrote("2026-11-23", 30), wrote("2026-11-22", -20), wrote("2025-11-28", 9)]);

    it("近 7 天一天一根，含今天", () => {
        const series = barSeries("7d", year, TODAY, null);
        expect(series.unit).toBe("day");
        expect(series.bars.map((bar) => bar.key)).toEqual(["2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", TODAY]);
    });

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

    it("按模型汇总范围里的九个指标，费用多的在前，同费用请求多的在前", () => {
        const rows = usageRows([
            usage("2026-11-26", "a/x", {requests: 2, failures: 1, input: 100, output: 10, cacheRead: 40, cacheWrite: 5, cost: 1_500_000, unpriced: 0, incomplete: 1}),
            usage("2026-11-27", "a/x", {requests: 3, input: 200, output: 20, cost: 2_000_000}),
            usage("2026-11-27", "b/y", {requests: 9}),
            usage("2026-10-01", "c/z", {requests: 50}),
        ], "2026-10-29", TODAY);
        expect(rows.map((row) => row.model)).toEqual(["a/x", "b/y"]);
        expect(rows[0]).toEqual({model: "a/x", requests: 5, failures: 1, input: 300, output: 30, cacheRead: 40, cacheWrite: 5, costMicroUsd: 3_500_000, unpriced: 0, incomplete: 1});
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

    const day = (date: LocalDay, models: Readonly<Record<string, Partial<Record<keyof typeof USAGE_METRICS, number>>>>): StatsDay => {
        const metrics: Record<string, Record<string, number>> = {};
        for (const [model, values] of Object.entries(models)) for (const [field, value] of Object.entries(values)) (metrics[USAGE_METRICS[field as keyof typeof USAGE_METRICS]] ??= {})[model] = value;
        return {day: date, metrics};
    };

    it("合计行各列相加；缓存命中是缓存读占全部输入（输入、缓存读、缓存写之和）；失败率与占比的写法", () => {
        // 记下的输入不含缓存，命中多时缓存读比输入大得多。
        const rows = usageRows([day("2026-11-26", {"a/x": {requests: 3, failures: 1, input: 100, cacheRead: 600, cacheWrite: 100, cost: 2_000_000}, "b/y": {requests: 997, input: 200}})], "2026-11-26", TODAY);
        const total = usageTotals(rows);
        expect(total).toMatchObject({model: "", requests: 1000, failures: 1, input: 300, cacheRead: 600, cacheWrite: 100, costMicroUsd: 2_000_000});
        expect(rows.map((row) => [row.model, cacheRate(row)])).toEqual([["a/x", 0.75], ["b/y", 0]]);
        expect(cacheRate(total)).toBe(0.6);
        // 全部输入都命中缓存时是 100%；三部分都没有时没有比例。
        expect(cacheRate({...total, input: 0, cacheWrite: 0})).toBe(1);
        expect(cacheRate({...total, input: 0, cacheRead: 0, cacheWrite: 0})).toBeNull();
        expect(formatFailureRate(1 / 1000, "zh-CN")).toBe("0.1%");
        expect(formatFailureRate(1 / 3000, "zh-CN")).toBe("<0.1%");
        expect(formatFailureRate(0, "zh-CN")).toBe("0%");
        expect(formatFailureRate(null, "zh-CN")).toBe("—");
        expect(formatPercent(0.69, "zh-CN")).toBe("69%");
    });

    it("模型的颜色按全部日子的费用排定至多四个，“取值太多”的标签不单独画", () => {
        const all = [
            day("2025-06-01", {"old/a": {requests: 1, cost: 9_000_000}}),
            day("2026-11-27", {"m/1": {requests: 1, cost: 5}, "m/2": {requests: 1, cost: 4}, "m/3": {requests: 1, cost: 3}, "m/4": {requests: 1, cost: 2}, $overflow: {requests: 1, cost: 8_000_000}}),
        ];
        expect(modelPalette(all)).toEqual(["old/a", "m/1", "m/2", "m/3"]);
        expect(modelPalette([])).toEqual([]);
    });

    it("按模型的走势：段同条形，单独画的各一条，范围里用过的别的并成“其他”；整段没用过为 null", () => {
        const days = [
            day("2026-11-25", {"a/x": {requests: 1, input: 100, output: 10, cost: 1_000_000}, "c/z": {requests: 2, input: 5}}),
            day("2026-11-27", {"a/x": {requests: 2, input: 50, output: 5}}),
        ];
        const segments = barSeries("7d", new Map(), TODAY, null).bars;
        const lines = modelLines(days, segments, ["a/x", "b/y"], "tokens");
        // b/y 范围里没用过：不画；c/z 不在单独画的里：并进“其他”。
        expect(lines.map((line) => line.model)).toEqual(["a/x", null]);
        expect(lines[0]!.values).toEqual([null, null, null, null, 110, null, 55]);
        expect(lines[1]!.values).toEqual([null, null, null, null, 5, null, null]);
        expect(modelLines(days, segments, ["a/x"], "cost")[0]!.values[4]).toBe(1);
        expect(modelLines(days, segments, ["a/x"], "requests")[0]!.values[6]).toBe(2);
    });

    it("模型热力图：一天的 token 与有用量日子的四分位", () => {
        expect(dayTokens(day(TODAY, {"a/x": {requests: 1, input: 100, output: 20}, "b/y": {input: 5}}))).toBe(125);
        expect(dayTokens({day: TODAY, metrics: {}})).toBeNull();
        expect(dayTokens(undefined)).toBeNull();
        expect(quartileThresholds([0, 10, 20, 30, 40, 50, 60, 70, 80])).toEqual([30, 50, 70]);
        expect(quartileThresholds([])).toEqual([1, 1, 1]);
    });
});

describe("写作页", () => {
    it("关键数：今天、连续写作截至今天或昨天、最长连续、范围净增与写了几天、单日最高", () => {
        const table = dayWords([
            wrote("2026-11-10", 100), wrote("2026-11-11", 100), wrote("2026-11-12", 100), wrote("2026-11-13", 100),
            wrote("2026-11-14", 0), // 打开了没写：断开连续
            wrote("2026-11-24", 50), wrote("2026-11-25", 900), wrote("2026-11-26", -20), wrote("2026-11-27", 30),
        ]);
        expect(writingFigures(table, TODAY, shiftDay(TODAY, -6))).toEqual({today: 30, streak: 1, longestStreak: 4, rangeAdded: 960, activeDays: 3, best: {day: "2026-11-25", added: 900}});
        // 今天还没写：连续截至昨天。
        const yesterday = dayWords([wrote("2026-11-25", 10), wrote("2026-11-26", 10)]);
        expect(writingFigures(yesterday, TODAY, TODAY)).toMatchObject({today: null, streak: 2, rangeAdded: null, activeDays: 0, best: null});
        expect(writingFigures(dayWords([]), TODAY, TODAY)).toEqual({today: null, streak: 0, longestStreak: 0, rangeAdded: null, activeDays: 0, best: null});
    });

    it("按作品：范围里的净增与最后一次交的总字数，净增多的在前", () => {
        const rows = projectRows([
            words("2026-11-20", {a: [100, 1100], b: [500, 2500]}),
            words("2026-11-26", {a: [300, 1400]}),
            words("2026-10-01", {c: [9000, 9000]}),
        ], "2026-11-21", TODAY);
        expect(rows).toEqual([{project: "a", added: 300, total: 1400}]);
        expect(projectRows([words("2026-11-20", {a: [100, 1100], b: [500, 2500]})], "2026-11-01", TODAY).map((row) => row.project)).toEqual(["b", "a"]);
    });

    it("周几写得多：每个星期几打开作品的日子的平均净增，没打开过为 null", () => {
        // 2026-11-23 周一、11-24 周二、11-30 下周一不在范围里。
        const table = dayWords([wrote("2026-11-16", 100), wrote("2026-11-23", 301), wrote("2026-11-24", -40)]);
        expect(weekdayAverages(table, "2026-11-16", TODAY)).toEqual([201, -40, null, null, null, null, null]);
    });
});

describe("数字的写法", () => {
    it("一万以下千分位，一万以上一位小数的紧凑记法；坐标轴不补“.0”", () => {
        expect(["zh-CN", "en-US"].map((locale) => [9999, 12_345, 38_420_000, 240_000_000].map((value) => formatCompact(value, locale)))).toEqual([
            ["9,999", "1.2万", "3842.0万", "2.4亿"],
            ["9,999", "12.3K", "38.4M", "240.0M"],
        ]);
        expect(formatAxis(4_000_000, "zh-CN")).toBe("400万");
        expect(formatAxis(2000, "zh-CN")).toBe("2,000");
    });
});
