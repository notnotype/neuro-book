<script setup lang="ts">
/**
 * 一张 ECharts 图的容器（同名 .md）。配置由调用方按主题与动效生成（`charts/options.ts`），这里管图的一生，做法同官方站看板的
 * `TrendChart.vue`：
 *
 * - 建图：等容器有了非零的宽高才建（`ResizeObserver` 第一次报尺寸时）。ECharts 按建图那一刻的尺寸开画布；组件测试（happy-dom）里
 *   容器没有尺寸，也就不建图。
 * - 换明暗与配色：根元素的属性变了之后在下一帧重读颜色再画，等配色先换完、计算样式更新。画完写 `data-stats-chart-drawn`，浏览器测试
 *   与截图等它。
 * - 尺寸：观察器报的变化在下一帧里合成一次 `resize`。
 * - 减弱动效：`prefers-reduced-motion: reduce` 为真时配置不带动画，并跟着它的变化重画。
 * - 卸载：`dispose`、断开观察器、取消没跑的那一帧。
 */
import {onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from "vue";

import {createChart} from "../charts/echarts";
import type {ChartHandle} from "../charts/echarts";
import type {ChartOption, ChartTheme, TooltipRenderer} from "../charts/options";
import {readChartTheme, renderTooltip} from "../charts/theme";

const props = defineProps<{
    /** 读屏的概括；图里的数在页面上另有文字或表格。 */
    label: string;
    height: number;
    /** 按主题与动效生成配置。换了函数（数据或文字变了）就重画。 */
    option: (theme: ChartTheme, render: TooltipRenderer, animation: boolean) => ChartOption;
}>();

const host = useTemplateRef<HTMLElement>("host");
const drawn = shallowRef(false);

let chart: ChartHandle | undefined;
let resizeObserver: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined;
let frame = 0;
let redrawInFrame = false;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function draw(): void {
    const element = host.value;
    if (chart === undefined || element === null) return;
    chart.draw(props.option(readChartTheme(element), renderTooltip, !reducedMotion.matches));
    drawn.value = true;
}

function flush(): void {
    frame = 0;
    const element = host.value;
    if (element === null) return;
    if (chart === undefined) {
        if (element.clientWidth === 0 || element.clientHeight === 0) return;
        chart = createChart(element);
        draw();
        redrawInFrame = false;
        return;
    }
    chart.resize();
    if (redrawInFrame) {
        redrawInFrame = false;
        draw();
    }
}

/** 下一帧里做：同一帧里多次尺寸变化、明暗变化只做一次。`redraw` 为真时连同重读颜色重画。 */
function schedule(redraw: boolean): void {
    redrawInFrame ||= redraw;
    if (frame === 0) frame = requestAnimationFrame(flush);
}

const onMotionChange = (): void => draw();

onMounted(() => {
    const element = host.value;
    if (element === null) return;
    resizeObserver = new ResizeObserver(() => schedule(false));
    resizeObserver.observe(element);
    // 明暗与配色写在根元素的属性与样式上（`data-nb-appearance`、配色变量）：变了就重读颜色。只听这几个属性：根元素上别的属性
    // （拖布局时的标记、光标）变化很频繁，同 `WorkbenchSurface.vue`、`code/theme-follow.ts`。
    themeObserver = new MutationObserver(() => schedule(true));
    themeObserver.observe(document.documentElement, {attributes: true, attributeFilter: ["style", "class", "data-nb-appearance", "data-nb-theme"]});
    reducedMotion.addEventListener("change", onMotionChange);
});

watch(() => props.option, draw);

onBeforeUnmount(() => {
    if (frame !== 0) cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    themeObserver?.disconnect();
    reducedMotion.removeEventListener("change", onMotionChange);
    chart?.dispose();
    chart = undefined;
});
</script>

<template>
    <div ref="host" class="stats-chart" role="img" :aria-label="props.label" :style="{height: `${String(props.height)}px`}" :data-stats-chart-drawn="drawn ? '' : undefined"></div>
</template>

<style scoped>
.stats-chart {
    width: 100%;
    min-width: 0;
}
</style>
