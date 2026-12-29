/** 看板图表几何（docs/specs/radar/dashboard-ui.md 输出 2、4、5）：缺采断线、线尾名字不叠、名次朝上为好、突刺段的挑选。 */

import {describe, expect, it} from "bun:test";

import type {GenreDailyTrendSeries, ParagraphPulsePoint} from "@notnotype/nb-radar/contracts";

import {medianCommentCount, pickPulsePeaks} from "./RadarBookDossier";
import {buildTrendChart, daysBetween, fitSeriesLabel, TREND_PAD, trendStopRect} from "./RadarGenreTrendChart";
import {buildSparklinePath} from "./RadarWorksTable";

function series(genre: string, values: ReadonlyArray<readonly [string, number | null]>): GenreDailyTrendSeries {
    return {genre, points: values.map(([snapshotDate, boardMedian]) => ({snapshotDate, boardMedian, matchedSampleMedian: null, workCount: 10}))};
}

function pulse(paraIndex: number, ratio: number | null, extra: Partial<ParagraphPulsePoint> = {}): ParagraphPulsePoint {
    return {
        paraIndex,
        paraId: `p${paraIndex}`,
        paraCharLen: 80,
        observed: ratio !== null,
        commentCount: ratio === null ? null : ratio * 10,
        chapterMedianRatio: ratio,
        chapterMeanRatio: ratio,
        isDialogue: false,
        isStatPanel: false,
        isShortOrTailMeme: false,
        ...extra,
    };
}

const moves = (path: string): number => path.split("M").length - 1;

describe("多赛道走势几何", () => {
    it("只有一天或没有任何数值时不成图", () => {
        expect(buildTrendChart([series("甲", [["2026-12-26", 10]])], 400, 160)).toBeNull();
        expect(buildTrendChart([series("甲", [["2026-12-25", null], ["2026-12-26", null]])], 400, 160)).toBeNull();
    });

    it("缺采日与空值都让折线断开，连续日期连成一笔", () => {
        const chart = buildTrendChart([
            series("连续", [["2026-12-20", 10], ["2026-12-21", 12], ["2026-12-22", 14]]),
            series("空值", [["2026-12-20", 20], ["2026-12-21", null], ["2026-12-22", 22]]),
            series("缺日", [["2026-12-20", 30], ["2026-12-22", 32]]),
        ], 400, 160)!;
        expect(chart.series.map((s) => moves(s.path))).toEqual([1, 2, 2]);
    });

    it("数值几乎相同的赛道，线尾名字仍上下错开且不出画布", () => {
        const height = 160;
        const chart = buildTrendChart(["甲", "乙", "丙", "丁"].map((g, i) => series(g, [["2026-12-25", 100 + i], ["2026-12-26", 100]])), 400, height)!;
        const ys = chart.series.map((s) => s.labelY!).sort((a, b) => a - b);
        for (let i = 1; i < ys.length; i += 1) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(14);
        expect(ys[0]!).toBeGreaterThanOrEqual(TREND_PAD.top);
        expect(ys[3]!).toBeLessThanOrEqual(height - TREND_PAD.bottom);
    });
});

describe("多赛道走势的边界", () => {
    it("前后都缺采的孤立一天仍画得出一个点", () => {
        const chart = buildTrendChart([series("甲", [["2026-12-20", 10], ["2026-12-23", 12], ["2026-12-26", 14]])], 400, 160)!;
        const strokes = chart.series[0]!.path.split("M").slice(1);
        expect(strokes).toHaveLength(3);
        for (const stroke of strokes) expect(stroke).toContain("L");
    });

    it("认不出的日期不产生 NaN，也不把点画到画布外", () => {
        expect(daysBetween("2026-12-20", "坏日期")).toBe(1);
        const chart = buildTrendChart([series("甲", [["2026-12-20", 10], ["2026-12-26", 12], ["坏日期", 14]])], 400, 160)!;
        expect(chart.series[0]!.path).not.toContain("NaN");
        for (const dot of chart.series[0]!.dots) {
            expect(dot.x).toBeGreaterThanOrEqual(TREND_PAD.left);
            expect(dot.x).toBeLessThanOrEqual(400 - TREND_PAD.right);
        }
    });

    it("只有两三天时，每天的聚焦区都在画布内且不盖住线尾名字", () => {
        for (const dates of [["2026-12-25", "2026-12-26"], ["2026-12-24", "2026-12-25", "2026-12-26"]]) {
            const chart = buildTrendChart([series("甲", dates.map((d) => [d, 10] as const))], 400, 160)!;
            dates.forEach((_, idx) => {
                const rect = trendStopRect(chart, idx);
                expect(rect.x).toBeGreaterThanOrEqual(0);
                expect(rect.x + rect.width).toBeLessThanOrEqual(400 - TREND_PAD.right + 8);
                expect(rect.width).toBeGreaterThanOrEqual(20);
            });
        }
    });

    it("放得下的赛道名原样写，过长的截断加省略号", () => {
        expect(fitSeriesLabel("奇幻轻小说")).toBe("奇幻轻小说");
        expect(fitSeriesLabel("现代言情豪门总裁")).toBe("现代言情豪…");
        expect(fitSeriesLabel("Contemporary Romance").length).toBeLessThan(11);
    });
});

describe("行内走势线", () => {
    const point = (date: string, rankPos: number | null, metricValue: number | null) => ({date, rankPos, metricValue});

    it("名次上升与热度上升都画成向上", () => {
        const pts = [point("2026-12-25", 9, 100), point("2026-12-26", 1, 500)];
        for (const axis of ["rank", "metric"] as const) {
            const nums = buildSparklinePath(pts, axis)!.match(/[\d.]+/gu)!.map(Number);
            expect(nums[3]!).toBeLessThan(nums[1]!);
        }
    });

    it("中间缺一天就断开；有效点不足两个时不画", () => {
        expect(moves(buildSparklinePath([point("2026-12-20", 3, 1), point("2026-12-21", 2, 1), point("2026-12-24", 1, 1)], "rank")!)).toBe(2);
        expect(buildSparklinePath([point("2026-12-25", null, 1), point("2026-12-26", 1, 1)], "rank")).toBeNull();
    });
});

describe("突刺段", () => {
    it("只取达到中位三倍的最高四段，按段落先后排，不算短句与没读到的段", () => {
        const pulses = [
            pulse(0, 3), pulse(1, 2.9), pulse(2, 9), pulse(3, 20, {isShortOrTailMeme: true}),
            pulse(4, null), pulse(5, 5), pulse(6, 12), pulse(7, 4),
        ];
        expect(pickPulsePeaks(pulses).map((p) => p.paraIndex)).toEqual([2, 5, 6, 7]);
    });

    it("章内中位不把没读到的段当成零", () => {
        expect(medianCommentCount([pulse(0, 1), pulse(1, null), pulse(2, 3)])).toBe(20);
        expect(medianCommentCount([pulse(0, null)])).toBeNull();
    });
});
