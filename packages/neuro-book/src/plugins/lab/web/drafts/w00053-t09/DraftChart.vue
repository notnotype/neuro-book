<script setup lang="ts">
/**
 * w00053 t09 静态稿：一张 ECharts 图的容器（同名 .md）。配置由调用方按主题算（`build`），这里管建图、尺寸跟着容器、换明暗时重读颜色、
 * 减弱动效时不放动画。
 */
import {onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from "vue";

import {createChart, readTheme} from "./charts";
import type {ChartHandle, ChartOption, ChartTheme} from "./charts";

const props = defineProps<{
    build: (theme: ChartTheme, animation: boolean) => ChartOption;
    label: string;
    height: number;
}>();

const host = useTemplateRef<HTMLDivElement>("host");
const theme = shallowRef<ChartTheme>();
let chart: ChartHandle | undefined;
let resizeObserver: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined;
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

function draw(): void {
    if (chart === undefined || theme.value === undefined) return;
    chart.draw(props.build(theme.value, !reduced.matches));
}

onMounted(() => {
    const element = host.value!;
    chart = createChart(element);
    theme.value = readTheme(element);
    draw();
    resizeObserver = new ResizeObserver(() => chart?.resize());
    resizeObserver.observe(element);
    // 明暗与配色写在根元素的属性与样式上：变了就重读颜色、整份重画。
    themeObserver = new MutationObserver(() => {
        theme.value = readTheme(element);
        draw();
    });
    themeObserver.observe(document.documentElement, {attributes: true});
});

watch(() => props.build, draw);

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    themeObserver?.disconnect();
    chart?.dispose();
});
</script>

<template>
    <div ref="host" class="draft-chart" role="img" :aria-label="props.label" :style="{height: `${props.height}px`}" />
</template>

<style scoped>
.draft-chart {
    width: 100%;
}
</style>
