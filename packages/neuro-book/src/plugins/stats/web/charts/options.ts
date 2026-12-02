/**
 * 统计页两张坐标图的配置（docs/specs/stats/local.md 输出 13）：纯函数，输入图的数据、主题（`theme.ts` 读出的颜色与字体）与提示框
 * 的拼法，输出 ECharts 的配置。不碰 DOM，`bun test` 直接测（`options.test.ts`）；提示框拼成元素那一步由调用方传进来。
 */

import type {BarSeriesOption, LineSeriesOption} from "echarts/charts";
import type {GridComponentOption, MarkLineComponentOption, TooltipComponentOption} from "echarts/components";
import type {ComposeOption} from "echarts/core";

/** 两张图的配置：只含 `echarts.ts` 引入的几样，写了别的组件的配置类型检查就不过。 */
export type ChartOption = ComposeOption<BarSeriesOption | LineSeriesOption | GridComponentOption | TooltipComponentOption | MarkLineComponentOption>;

export interface ChartTheme {
    readonly font: string;
    readonly text: string;
    /** 坐标轴上的字、平均线。 */
    readonly muted: string;
    /** 坐标轴线与网格线。 */
    readonly grid: string;
    /** 面板底色：提示框的底、堆叠段之间的缝。 */
    readonly surface: string;
    /** 净增的条。 */
    readonly accent: string;
    /** 净减的条：暖色，不用状态色（净减不是错误）。 */
    readonly negative: string;
    /** 单独画的模型的颜色，按颜色序号取。 */
    readonly series: readonly [string, string, string, string];
    /** “其他”的中性灰。 */
    readonly other: string;
}

/** 提示框里的内容：标题（日期或起止日）与每项一行；`color` 为 null 时不画色块。 */
export interface ChartTooltip {
    readonly title: string;
    readonly rows: ReadonlyArray<{readonly color: string | null; readonly name: string; readonly value: string}>;
}

/** 把提示框的内容变成 ECharts 能放进提示框的东西。 */
export type TooltipRenderer = (tooltip: ChartTooltip) => HTMLElement | string;

const AXIS_FONT_SIZE = 11;
/** 一根条最宽多少；段多时（近一年 53 根）按类目宽度自动变窄。 */
const BAR_MAX_WIDTH = 18;

/** `integer` 为真时纵轴只有整数刻度（字数、token、请求）：全是零或很小时 ECharts 缺省会画出 0.3 这样的刻度。 */
function base(theme: ChartTheme, animation: boolean, labels: ReadonlyArray<string>, axis: (value: number) => string, tooltip: (index: number) => ChartTooltip, render: TooltipRenderer, integer: boolean): ChartOption {
    return {
        animation,
        animationDuration: 280,
        animationDurationUpdate: 240,
        textStyle: {fontFamily: theme.font},
        grid: {left: 4, right: 8, top: 12, bottom: 4, containLabel: true},
        tooltip: {
            trigger: "axis",
            axisPointer: {type: "shadow", shadowStyle: {color: theme.grid, opacity: 0.35}},
            backgroundColor: theme.surface,
            borderColor: theme.grid,
            borderWidth: 1,
            padding: [8, 10],
            textStyle: {color: theme.text, fontSize: 12, fontFamily: theme.font},
            formatter: (params) => {
                const first = Array.isArray(params) ? params[0] : params;
                return render(tooltip(first?.dataIndex ?? 0));
            },
        },
        xAxis: {
            type: "category",
            data: [...labels],
            axisLine: {lineStyle: {color: theme.grid}},
            axisTick: {show: false},
            axisLabel: {color: theme.muted, fontSize: AXIS_FONT_SIZE, hideOverlap: true},
        },
        yAxis: {
            type: "value",
            splitNumber: 3,
            ...(integer ? {minInterval: 1} : {}),
            axisLabel: {color: theme.muted, fontSize: AXIS_FONT_SIZE, formatter: (value: number) => axis(value)},
            splitLine: {lineStyle: {color: theme.grid}},
        },
    };
}

/** 净增条形的数据：每段一根，整段缺测为 null（没有条）。 */
export interface NetChart {
    readonly labels: ReadonlyArray<string>;
    readonly values: ReadonlyArray<number | null>;
    /** 有数的段的平均净增，画成虚线；一段也没有为 null。 */
    readonly average: number | null;
    readonly axis: (value: number) => string;
    readonly tooltip: (index: number) => ChartTooltip;
}

/** 净增条形：正的向上、负的向下换暖色，平均值一条虚线（输出 13）。纵轴按数据的最大最小值，不补对称的负半轴。 */
export function netOption(chart: NetChart, theme: ChartTheme, render: TooltipRenderer, animation: boolean): ChartOption {
    const option = base(theme, animation, chart.labels, chart.axis, chart.tooltip, render, true);
    // 负半轴只到最低的那根：ECharts 缺省按整段刻度往下补，只有一根小负数时也会空出一大截（t09 评审板“直接修”）。
    const lowest = Math.min(0, ...chart.values.flatMap((value) => (value === null ? [] : [value])));
    if (lowest < 0) option.yAxis = {...(option.yAxis as object), min: lowest};
    return {
        ...option,
        series: [{
            type: "bar",
            barMaxWidth: BAR_MAX_WIDTH,
            barCategoryGap: "30%",
            data: chart.values.map((value) => (value === null ? null : {value, itemStyle: {color: value < 0 ? theme.negative : theme.accent, borderRadius: value < 0 ? [0, 0, 2, 2] : [2, 2, 0, 0]}})),
            ...(chart.average === null ? {} : {markLine: {symbol: "none", silent: true, label: {show: false}, lineStyle: {color: theme.muted, type: "dashed", width: 1}, data: [{yAxis: chart.average}]}}),
        }],
    };
}

/** 走势的提示框：色块按颜色序号给（`slot` 为 null 不画色块），画图时才换成主题里的颜色。 */
export interface ModelTooltip {
    readonly title: string;
    readonly rows: ReadonlyArray<{readonly slot: number | null; readonly name: string; readonly value: string}>;
}

/** 按模型的走势：每个模型一条（`slot` 是颜色序号，-1 是“其他”），每段一个值，整段没用过为 null。 */
export interface ModelChart {
    readonly labels: ReadonlyArray<string>;
    readonly lines: ReadonlyArray<{readonly name: string; readonly slot: number; readonly values: ReadonlyArray<number | null>}>;
    readonly kind: "line" | "bar";
    /** 画的是整数（token、请求）而不是费用。 */
    readonly integer: boolean;
    readonly axis: (value: number) => string;
    readonly tooltip: (index: number) => ModelTooltip;
}

export function seriesColor(theme: ChartTheme, slot: number): string {
    return slot < 0 ? theme.other : theme.series[slot] ?? theme.other;
}

/**
 * 按模型的走势（输出 13）：折线时整段没用过的画 0（没用就是零，不是缺测），每条线 2px、只在孤立的点上画圆点；堆叠条形时没用过的
 * 不画，段与段之间留 1px 面板色的缝，相邻两段颜色接近时也分得开。
 */
export function modelOption(chart: ModelChart, theme: ChartTheme, render: TooltipRenderer, animation: boolean): ChartOption {
    const series = chart.lines.map((line): BarSeriesOption | LineSeriesOption => {
        const color = seriesColor(theme, line.slot);
        if (chart.kind === "bar") {
            return {type: "bar", name: line.name, stack: "usage", barMaxWidth: BAR_MAX_WIDTH, barCategoryGap: "30%", data: [...line.values], itemStyle: {color, borderColor: theme.surface, borderWidth: 1}};
        }
        return {type: "line", name: line.name, data: line.values.map((value) => value ?? 0), showSymbol: chart.labels.length === 1, symbolSize: 6, lineStyle: {width: 2, color}, itemStyle: {color}, emphasis: {focus: "series"}};
    });
    const tooltip = (index: number): ChartTooltip => {
        const content = chart.tooltip(index);
        return {title: content.title, rows: content.rows.map((row) => ({color: row.slot === null ? null : seriesColor(theme, row.slot), name: row.name, value: row.value}))};
    };
    const option = base(theme, animation, chart.labels, chart.axis, tooltip, render, chart.integer);
    // 折线的指示是一条竖线；条形沿用整段的阴影。
    if (chart.kind === "line") option.tooltip = {...(option.tooltip as TooltipComponentOption), axisPointer: {type: "line", lineStyle: {color: theme.muted, width: 1}}};
    return {...option, series};
}
