<script setup lang="ts">
/**
 * 通用过渡舞台（零业务耦合，供 NovelsShell 与 SiteAccountShell 共用）。
 * - `crossfade`（r4 稿）：新旧两页叠在同一个 CSS Grid 格子（`grid-area: 1 / 1`），都不带实底背景；
 *   旧页 opacity 1→0 消费 `--motion-base`，新页 0→1 消费 `--motion-enter`，同时开始、零位移零缩放；
 *   过渡期间锁定容器最小高度为两者较高值，避免旧页先退场时高度中途跳变；
 *   `prefers-reduced-motion: reduce` 下仍保留纯 opacity 过渡、时长减半。
 * - `fade-through`（缺省，第 4 轮评审定）：同样同格叠放、无位移，但旧页先在 `--motion-fast` 内淡出，新页等它淡完再用 `--motion-enter` 淡入；
 *   两页文字不会在同一时刻叠在一起，代价是中间有一瞬只剩空纸面；
 * - `fade` / `slide`：保留 r1 的 `out-in` 轻量过渡；
 * - `slide-short` / `slide-full`：保留 r2 的横移与推入模式供 Lab 控制栏对比；
 * - `phase="resolve"`：慢网骨架换真实内容时原地交叠淡入淡出，不再横移；
 * - 仅在过渡进行期间对舞台启用 `overflow: hidden`，平时不裁剪外扩焦点环，也不破坏内部 `position: sticky`。
 * - 通过祖先变量 `--ns-motion-scale`（默认 1）放大时长，用于慢放截帧场景。
 */
import {computed, ref, useTemplateRef} from "vue";

import type {ShellTransitionDirection, ShellTransitionMode, ShellTransitionPhase} from "./samples";

const props = withDefaults(
    defineProps<{
        mode?: ShellTransitionMode;
        direction?: ShellTransitionDirection;
        phase?: ShellTransitionPhase;
        /** true 用于整壳撑满视口高度；false 用于跟随内容高度伸展。 */
        fill?: boolean;
    }>(),
    {
        mode: "fade-through",
        direction: "forward",
        phase: "navigate",
        fill: false,
    },
);

const emit = defineEmits<{
    (event: "before-enter"): void;
}>();

const stageRef = useTemplateRef<HTMLElement>("stageRef");
const activeEls = new Set<Element>();
const isTransitioning = ref(false);
const lockedHeightPx = ref<number | null>(null);

const usesGridStack = computed(() => props.mode === "crossfade" || props.mode === "fade-through" || props.phase === "resolve");

function captureMaxHeight(el: Element): void {
    if (props.fill || !usesGridStack.value) return;
    const stageH = stageRef.value?.getBoundingClientRect().height ?? 0;
    const elH = el instanceof HTMLElement ? Math.max(el.getBoundingClientRect().height, el.scrollHeight) : 0;
    const next = Math.ceil(Math.max(lockedHeightPx.value ?? 0, stageH, elH));
    if (next > 0) {
        lockedHeightPx.value = next;
    }
}

function onBeforeEnter(el: Element): void {
    emit("before-enter");
    activeEls.add(el);
    isTransitioning.value = true;
    captureMaxHeight(el);
}

function onEnter(el: Element): void {
    captureMaxHeight(el);
}

function onBeforeLeave(el: Element): void {
    activeEls.add(el);
    isTransitioning.value = true;
    captureMaxHeight(el);
}

function onEnd(el: Element): void {
    activeEls.delete(el);
    isTransitioning.value = activeEls.size > 0;
    if (activeEls.size === 0) {
        lockedHeightPx.value = null;
    }
}

const stageStyle = computed<Record<string, string> | undefined>(() => {
    if (props.fill || lockedHeightPx.value === null) return undefined;
    return {minHeight: `${lockedHeightPx.value}px`};
});

const transitionName = computed(() => {
    if (props.mode === "crossfade") return "ns-tx-crossfade";
    if (props.mode === "fade-through") return "ns-tx-through";
    if (props.phase === "resolve") return "ns-tx-resolve";
    if (props.mode === "fade") return "ns-tx-fade";
    if (props.mode === "slide") {
        return props.direction === "back" ? "ns-tx-slide-back" : "ns-tx-slide-forward";
    }
    if (props.mode === "slide-full") {
        return props.direction === "back" ? "ns-tx-full-back" : "ns-tx-full-forward";
    }
    return props.direction === "back" ? "ns-tx-short-back" : "ns-tx-short-forward";
});

const transitionMode = computed<"out-in" | undefined>(() => {
    if (props.mode === "crossfade" || props.mode === "fade-through" || props.phase === "resolve") return undefined;
    if (props.mode === "fade" || props.mode === "slide") return "out-in";
    return undefined;
});
</script>

<template>
    <div
        ref="stageRef"
        class="ns-tx-stage"
        :class="[
            props.fill ? 'ns-tx-stage--fill' : 'ns-tx-stage--flow',
            {'ns-tx-stage--grid': usesGridStack, 'is-transitioning': isTransitioning},
        ]"
        :style="stageStyle"
        :data-shell-tx-mode="props.phase === 'resolve' && props.mode !== 'crossfade' ? 'resolve' : props.mode"
        :data-shell-tx-phase="props.phase"
        :data-shell-tx-dir="props.direction"
        :data-shell-transitioning="isTransitioning ? 'true' : 'false'"
    >
        <Transition
            :name="transitionName"
            :mode="transitionMode"
            @before-enter="onBeforeEnter"
            @enter="onEnter"
            @after-enter="onEnd"
            @enter-cancelled="onEnd"
            @before-leave="onBeforeLeave"
            @after-leave="onEnd"
            @leave-cancelled="onEnd"
        >
            <slot />
        </Transition>
    </div>
</template>

<!-- 不加 scoped：Vue Transition 将类名直接挂到插槽根元素上，所有类以 ns-tx- 为前缀。 -->
<style>
.ns-tx-stage {
    --ns-tx-fast: calc(var(--motion-fast) * var(--ns-motion-scale, 1));
    --ns-tx-base: calc(var(--motion-base) * var(--ns-motion-scale, 1));
    --ns-tx-enter: calc(var(--motion-enter) * var(--ns-motion-scale, 1));
    --ns-tx-layout: calc(var(--motion-layout) * var(--ns-motion-scale, 1));
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
}

.ns-tx-stage--grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
}

.ns-tx-stage--grid > * {
    grid-area: 1 / 1;
    min-width: 0;
    width: 100%;
}

.ns-tx-stage--fill {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
}

.ns-tx-stage--fill.ns-tx-stage--grid {
    align-items: stretch;
}

.ns-tx-stage--flow {
    flex: 1 0 auto;
}

.ns-tx-stage.is-transitioning {
    overflow: hidden;
}

/* ---- r4 缺省：crossfade（同格叠放、无实底背景、零位移零缩放） ---- */

.ns-tx-crossfade-enter-active {
    position: relative;
    z-index: 2;
    background-color: transparent;
    will-change: opacity;
    transition: opacity var(--ns-tx-enter) var(--ease-layout);
}

.ns-tx-crossfade-leave-active {
    position: relative;
    z-index: 1;
    background-color: transparent;
    pointer-events: none;
    will-change: opacity;
    transition: opacity var(--ns-tx-base) linear;
}

.ns-tx-crossfade-enter-from,
.ns-tx-crossfade-leave-to {
    opacity: 0;
}

.ns-tx-crossfade-enter-to,
.ns-tx-crossfade-leave-from {
    opacity: 1;
}

/* ---- 先淡出再淡入：同格叠放，新页的淡入推迟到旧页淡完（不用 out-in，旧页留在格子里撑住高度） ---- */

.ns-tx-through-enter-active {
    position: relative;
    z-index: 2;
    background-color: transparent;
    will-change: opacity;
    transition: opacity var(--ns-tx-enter) var(--ease-layout) var(--ns-tx-fast);
}

.ns-tx-through-leave-active {
    position: relative;
    z-index: 1;
    background-color: transparent;
    pointer-events: none;
    will-change: opacity;
    transition: opacity var(--ns-tx-fast) linear;
}

.ns-tx-through-enter-from,
.ns-tx-through-leave-to {
    opacity: 0;
}

.ns-tx-through-enter-to,
.ns-tx-through-leave-from {
    opacity: 1;
}

/* ---- 慢网骨架就地换成真实内容（供旧横移模式复用）：同格叠放淡入淡出 ---- */

.ns-tx-resolve-enter-active {
    position: relative;
    z-index: 2;
    background-color: transparent;
    will-change: opacity;
    transition: opacity var(--ns-tx-enter) var(--ease-layout);
}

.ns-tx-resolve-leave-active {
    position: relative;
    z-index: 1;
    background-color: transparent;
    pointer-events: none;
    will-change: opacity;
    transition: opacity var(--ns-tx-base) var(--ease-layout);
}

.ns-tx-resolve-enter-from,
.ns-tx-resolve-leave-to {
    opacity: 0;
}

/* ---- r1 保留：fade / slide（out-in） ---- */

.ns-tx-fade-enter-active,
.ns-tx-fade-leave-active {
    transition: opacity var(--ns-tx-fast) var(--ease-layout);
}

.ns-tx-fade-enter-from,
.ns-tx-fade-leave-to {
    opacity: 0;
}

.ns-tx-slide-forward-enter-active,
.ns-tx-slide-forward-leave-active,
.ns-tx-slide-back-enter-active,
.ns-tx-slide-back-leave-active {
    transition: opacity var(--ns-tx-fast) var(--ease-layout), transform var(--ns-tx-fast) var(--ease-layout);
}

.ns-tx-slide-forward-enter-from {
    opacity: 0;
    transform: translateX(10px);
}

.ns-tx-slide-forward-leave-to {
    opacity: 0;
    transform: translateX(-10px);
}

.ns-tx-slide-back-enter-from {
    opacity: 0;
    transform: translateX(-10px);
}

.ns-tx-slide-back-leave-to {
    opacity: 0;
    transform: translateX(10px);
}

/* ---- r2 保留：slide-short（交叠短横移） ---- */

.ns-tx-short-forward-enter-active,
.ns-tx-short-back-enter-active {
    position: relative;
    z-index: 2;
    min-height: 100%;
    will-change: transform, opacity;
    transition: opacity var(--ns-tx-enter) var(--ease-layout), transform var(--ns-tx-enter) var(--ease-layout);
}

.ns-tx-short-forward-leave-active,
.ns-tx-short-back-leave-active {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 1;
    width: 100%;
    pointer-events: none;
    will-change: transform, opacity;
    transition: opacity var(--ns-tx-base) var(--ease-layout), transform var(--ns-tx-base) var(--ease-layout);
}

.ns-tx-stage--fill > .ns-tx-short-forward-leave-active,
.ns-tx-stage--fill > .ns-tx-short-back-leave-active {
    bottom: 0;
    height: 100%;
}

.ns-tx-short-forward-enter-from {
    opacity: 0;
    transform: translateX(40px);
}

.ns-tx-short-forward-leave-to {
    opacity: 0;
    transform: translateX(-24px);
}

.ns-tx-short-back-enter-from {
    opacity: 0;
    transform: translateX(-40px);
}

.ns-tx-short-back-leave-to {
    opacity: 0;
    transform: translateX(24px);
}

/* ---- r2 保留：slide-full（整页推入） ---- */

.ns-tx-full-forward-enter-active,
.ns-tx-full-back-enter-active {
    position: relative;
    z-index: 2;
    min-height: 100%;
    background-color: var(--bg-main);
    will-change: transform;
    transition: transform var(--ns-tx-layout) var(--ease-layout);
}

.ns-tx-full-forward-leave-active,
.ns-tx-full-back-leave-active {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 1;
    width: 100%;
    pointer-events: none;
    background-color: var(--bg-main);
    will-change: transform, opacity;
    transition: transform var(--ns-tx-layout) var(--ease-layout), opacity var(--ns-tx-layout) var(--ease-layout);
}

.ns-tx-stage--fill > .ns-tx-full-forward-leave-active,
.ns-tx-stage--fill > .ns-tx-full-back-leave-active {
    bottom: 0;
    height: 100%;
}

.ns-tx-full-forward-enter-from {
    transform: translateX(100%);
}

.ns-tx-full-forward-leave-to {
    transform: translateX(-33.333%);
    opacity: 0.42;
}

.ns-tx-full-back-enter-from {
    transform: translateX(-100%);
}

.ns-tx-full-back-leave-to {
    transform: translateX(33.333%);
    opacity: 0.42;
}

/* ---- 减弱动效：只保留 opacity，时长减半。
 * 注：nb-ui `tokens.css` 在此媒体查询下会将 `--motion-enter` 以 `!important` 归零，
 * 而 `--motion-base` 保持 140ms；因此入场取 `max(--motion-enter * 0.5, --motion-base)`（nbook 下为 140ms，
 * 接近 320ms / 2），退场取 `--motion-base * 0.5`（70ms），避免入场退化为 0ms 硬切。
 */

@media (prefers-reduced-motion: reduce) {
    .ns-tx-crossfade-enter-active,
    .ns-tx-through-enter-active,
    .ns-tx-resolve-enter-active {
        transition: opacity max(calc(var(--motion-enter) * 0.5 * var(--ns-motion-scale, 1)), calc(var(--motion-base) * var(--ns-motion-scale, 1))) var(--ease-layout);
    }

    .ns-tx-crossfade-leave-active,
    .ns-tx-through-leave-active,
    .ns-tx-resolve-leave-active {
        transition: opacity calc(var(--motion-base) * 0.5 * var(--ns-motion-scale, 1)) var(--ease-layout);
    }

    .ns-tx-slide-forward-enter-from,
    .ns-tx-slide-forward-leave-to,
    .ns-tx-slide-back-enter-from,
    .ns-tx-slide-back-leave-to {
        transform: none;
    }

    .ns-tx-short-forward-enter-active,
    .ns-tx-short-back-enter-active,
    .ns-tx-full-forward-enter-active,
    .ns-tx-full-back-enter-active {
        will-change: opacity;
        transition: opacity calc(var(--motion-base) * var(--ns-motion-scale, 1)) var(--ease-layout);
    }

    .ns-tx-short-forward-leave-active,
    .ns-tx-short-back-leave-active,
    .ns-tx-full-forward-leave-active,
    .ns-tx-full-back-leave-active {
        will-change: opacity;
        transition: opacity calc(var(--motion-base) * 0.5 * var(--ns-motion-scale, 1)) var(--ease-layout);
    }

    .ns-tx-short-forward-enter-from,
    .ns-tx-short-forward-leave-to,
    .ns-tx-short-back-enter-from,
    .ns-tx-short-back-leave-to,
    .ns-tx-full-forward-enter-from,
    .ns-tx-full-forward-leave-to,
    .ns-tx-full-back-enter-from,
    .ns-tx-full-back-leave-to {
        transform: none;
        opacity: 0;
    }
}
</style>
