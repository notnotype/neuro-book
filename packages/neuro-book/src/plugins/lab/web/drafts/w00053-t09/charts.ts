/**
 * w00053 t09 静态稿里唯一导入 ECharts 的文件：按需引入条形、折线、坐标系、提示框与标线，SVG 渲染（字体与页面一致，数据点只有几十到
 * 几百个）。做法照官方站看板（`nb-site-web/src/pages/admin/dashboard/charts/`）：颜色从容器的计算样式读出交给配置，换明暗时重读。
 */

import {BarChart, LineChart} from "echarts/charts";
import type {BarSeriesOption, LineSeriesOption} from "echarts/charts";
import {GridComponent, MarkLineComponent, TooltipComponent} from "echarts/components";
import type {GridComponentOption, MarkLineComponentOption, TooltipComponentOption} from "echarts/components";
import * as echarts from "echarts/core";
import type {ComposeOption} from "echarts/core";
import {SVGRenderer} from "echarts/renderers";

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, MarkLineComponent, SVGRenderer]);

export type ChartOption = ComposeOption<BarSeriesOption | LineSeriesOption | GridComponentOption | TooltipComponentOption | MarkLineComponentOption>;

export interface ChartTheme {
    readonly font: string;
    readonly text: string;
    readonly muted: string;
    readonly grid: string;
    readonly surface: string;
    readonly accent: string;
    /** 净减的条：暖色，不用状态色（净减不是错误）。 */
    readonly negative: string;
    /** 按模型分色：四个类别色加“其他”的中性灰（色板过了 dataviz 的校验，亮色两格对底低于 3:1，靠图例与用量表补足）。 */
    readonly series: readonly string[];
    readonly other: string;
    readonly dark: boolean;
}

const LIGHT_SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"];
const DARK_SERIES = ["#3987e5", "#d95926", "#199e70", "#c98500"];

export function readTheme(element: HTMLElement): ChartTheme {
    const style = getComputedStyle(element);
    const read = (name: string): string => style.getPropertyValue(name).trim();
    const dark = document.documentElement.dataset.nbAppearance === "dark";
    return {
        font: style.fontFamily,
        text: read("--text-main"),
        muted: read("--text-muted"),
        grid: read("--divider") || read("--border-color"),
        surface: read("--bg-panel"),
        accent: read("--accent-main"),
        negative: dark ? "#d97a4a" : "#c8622f",
        series: dark ? DARK_SERIES : LIGHT_SERIES,
        other: dark ? "#6f6a63" : "#b5aea3",
        dark,
    };
}

export interface ChartHandle {
    draw(option: ChartOption): void;
    resize(): void;
    dispose(): void;
}

export function createChart(host: HTMLElement): ChartHandle {
    const chart = echarts.init(host, undefined, {renderer: "svg"});
    return {
        draw: (option) => chart.setOption(option, {notMerge: true}),
        resize: () => chart.resize(),
        dispose: () => chart.dispose(),
    };
}

/** 提示框：标题一行，下面每项一行（色点、名字、数），拼成元素，不经 innerHTML。 */
export function tooltipElement(title: string, rows: ReadonlyArray<{color?: string; name: string; value: string}>): HTMLElement {
    const root = document.createElement("div");
    root.style.cssText = "font-variant-numeric:tabular-nums;min-width:140px";
    const head = document.createElement("div");
    head.textContent = title;
    head.style.marginBottom = "4px";
    root.append(head);
    for (const row of rows) {
        const line = document.createElement("div");
        line.style.cssText = "display:flex;align-items:center;gap:6px";
        if (row.color !== undefined) {
            const dot = document.createElement("span");
            dot.style.cssText = `width:8px;height:8px;border-radius:2px;background:${row.color};flex:none`;
            line.append(dot);
        }
        const name = document.createElement("span");
        name.textContent = row.name;
        name.style.flex = "1";
        const value = document.createElement("span");
        value.textContent = row.value;
        value.style.cssText = "margin-left:16px;font-weight:600";
        line.append(name, value);
        root.append(line);
    }
    return root;
}

/** 两张坐标图共用的外观：细网格、小号坐标字、提示框用面板底色。 */
export function baseOption(theme: ChartTheme, animation: boolean): ChartOption {
    return {
        animation,
        animationDuration: 280,
        animationDurationUpdate: 240,
        textStyle: {fontFamily: theme.font},
        grid: {left: 4, right: 4, top: 12, bottom: 4, containLabel: true},
        tooltip: {
            trigger: "axis",
            axisPointer: {type: "shadow", shadowStyle: {color: theme.dark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)"}},
            backgroundColor: theme.surface,
            borderColor: theme.grid,
            borderWidth: 1,
            padding: [8, 10],
            textStyle: {color: theme.text, fontSize: 12, fontFamily: theme.font},
            extraCssText: "box-shadow:0 4px 16px rgba(0,0,0,0.12);border-radius:8px",
        },
    };
}
