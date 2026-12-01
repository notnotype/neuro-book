/**
 * 统计插件里唯一导入 ECharts 的文件（t09 计划“技术选型”）：只引入净增条形与按模型的走势用到的图、组件与 SVG 渲染器（数据点
 * 几十到几百个，SVG 的字与页面一致）。别处只许 `import type`（`src/architecture.test.ts` 的统计一段）。它跟着统计页的块走：统计页
 * 由编辑页的 `load()` 动态导入，没打开统计时应用不加载它。
 */

import {BarChart, LineChart} from "echarts/charts";
import {GridComponent, MarkLineComponent, TooltipComponent} from "echarts/components";
import * as echarts from "echarts/core";
import {SVGRenderer} from "echarts/renderers";

import type {ChartOption} from "./options";

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, MarkLineComponent, SVGRenderer]);

export interface ChartHandle {
    /** 整份换掉配置重画（不与上一份合并：换明暗时每处颜色都要换）。 */
    draw(option: ChartOption): void;
    resize(): void;
    dispose(): void;
}

/** 在容器里建一张图。容器此时要有非零的宽高：ECharts 按建图那一刻的尺寸开画布。 */
export function createChart(host: HTMLElement): ChartHandle {
    const chart = echarts.init(host, undefined, {renderer: "svg"});
    return {
        draw: (option) => chart.setOption(option, {notMerge: true}),
        resize: () => chart.resize(),
        dispose: () => chart.dispose(),
    };
}
