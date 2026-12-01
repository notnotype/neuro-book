/**
 * 统计页两张坐标图的配置（docs/specs/stats/local.md 输出 13）：净增条形的正负颜色与平均线，按模型的走势在折线与堆叠条形两种画法下的
 * 取值、颜色与提示框。只测配置本身，不建图。
 */

import {describe, expect, it} from "bun:test";

import type {BarSeriesOption, LineSeriesOption} from "echarts/charts";

import {modelOption, netOption} from "./options";
import type {ChartTheme, ChartTooltip} from "./options";

const THEME: ChartTheme = {
    font: "sans-serif",
    text: "#111",
    muted: "#777",
    grid: "#ddd",
    surface: "#fff",
    accent: "#0a6",
    negative: "#c62",
    series: ["#a1", "#a2", "#a3", "#a4"],
    other: "#999",
};

/** 把提示框原样交回，便于断言。 */
const render = (tooltip: ChartTooltip): string => JSON.stringify(tooltip);

function tooltipAt(option: ReturnType<typeof netOption>, index: number): ChartTooltip {
    const formatter = (option.tooltip as {formatter: (params: unknown) => string}).formatter;
    return JSON.parse(formatter([{dataIndex: index}])) as ChartTooltip;
}

describe("净增条形", () => {
    it("正的用强调色、负的用暖色并向下圆角；缺测没有条；平均值画成一条虚线", () => {
        const option = netOption({labels: ["a", "b", "c"], values: [300, null, -120], average: 90, axis: String, tooltip: (index) => ({title: `第 ${String(index)} 段`, rows: []})}, THEME, render, false);
        const series = (option.series as BarSeriesOption[])[0]!;
        const data = series.data as Array<{value: number; itemStyle: {color: string; borderRadius: number[]}} | null>;
        expect(data[0]).toMatchObject({value: 300, itemStyle: {color: "#0a6", borderRadius: [2, 2, 0, 0]}});
        expect(data[1]).toBeNull();
        expect(data[2]).toMatchObject({value: -120, itemStyle: {color: "#c62", borderRadius: [0, 0, 2, 2]}});
        expect(series.markLine).toMatchObject({data: [{yAxis: 90}], lineStyle: {type: "dashed"}});
        expect(option.animation).toBe(false);
        expect((option.yAxis as {minInterval?: number}).minInterval).toBe(1);
        // 只有一根小负数：负半轴只到它。
        expect((option.yAxis as {min?: number}).min).toBe(-120);
        expect(tooltipAt(option, 2).title).toBe("第 2 段");
    });

    it("一段也没有数时不画平均线", () => {
        const option = netOption({labels: ["a"], values: [null], average: null, axis: String, tooltip: () => ({title: "", rows: []})}, THEME, render, true);
        expect((option.series as BarSeriesOption[])[0]!.markLine).toBeUndefined();
    });
});

describe("按模型的走势", () => {
    const chart = {
        labels: ["1", "2", "3"],
        lines: [{name: "m/a", slot: 1, values: [5, null, 7]}, {name: "其他", slot: -1, values: [null, 2, null]}],
        integer: true,
        axis: String,
        tooltip: () => ({title: "那天", rows: [{slot: 1, name: "m/a", value: "5"}, {slot: -1, name: "其他", value: "2"}, {slot: null, name: "没用模型", value: ""}]}),
    };

    it("折线：没用过的段画 0，颜色按序号取，“其他”是中性灰；指示是一条竖线", () => {
        const option = modelOption({...chart, kind: "line"}, THEME, render, true);
        const series = option.series as LineSeriesOption[];
        expect(series.map((line) => line.type)).toEqual(["line", "line"]);
        expect(series[0]!.data).toEqual([5, 0, 7]);
        expect(series[0]!.lineStyle?.color).toBe("#a2");
        expect(series[1]!.lineStyle?.color).toBe("#999");
        expect((option.tooltip as {axisPointer: {type: string}}).axisPointer.type).toBe("line");
    });

    it("堆叠条形：没用过的段不画，同一个堆叠、段与段之间留面板色的缝", () => {
        const option = modelOption({...chart, kind: "bar"}, THEME, render, true);
        const series = option.series as BarSeriesOption[];
        expect(series.every((bar) => bar.type === "bar" && bar.stack === "usage")).toBe(true);
        expect(series[1]!.data).toEqual([null, 2, null]);
        expect(series[0]!.itemStyle).toMatchObject({color: "#a2", borderColor: "#fff", borderWidth: 1});
    });

    it("提示框的色块按序号换成主题里的颜色，没有序号的不画色块", () => {
        const tooltip = tooltipAt(modelOption({...chart, kind: "line"}, THEME, render, true), 0);
        expect(tooltip.rows.map((row) => row.color)).toEqual(["#a2", "#999", null]);
    });
});
