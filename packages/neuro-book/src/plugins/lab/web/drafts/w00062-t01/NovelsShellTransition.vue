<script setup lang="ts">
/**
 * 通用方向性过渡舞台（零业务耦合，供 NovelsShell 与 SiteAccountShell 共用）。
 * - `fade` / `slide`：保留 r1 的 `out-in` 轻量过渡；
 * - `slide-short`：交叠短横移（新层 40px 淡入 `--motion-enter`，旧层 -24px 淡出 `--motion-base`）；
 * - `slide-full`：整页推入（新层 100% 实底推入，旧层 -33.333% 推出并降 opacity 至 0.42，`--motion-layout`）；
 * - `phase="resolve"`：慢网骨架换真实内容时原地交叠淡入淡出，不再横移；
 * - 仅在过渡进行期间对舞台启用 `overflow: hidden`，平时不裁剪外扩焦点环，也不破坏内部 `position: sticky`。
 * - 通过祖先变量 `--ns-motion-scale`（默认 1）放大时长，用于慢放截帧场景。
 */
import {computed, ref} from "vue";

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
        mode: "slide-short",
        direction: "forward",
        phase: "navigate",
        fill: false,
    },
);

const activeEls = new Set<Element>();
const isTransitioning = ref(false);

function onStart(el: Element): void {
    activeEls.add(el);
    isTransitioning.value = true;
}

function onEnd(el: Element): void {
    activeEls.delete(el);
    isTransitioning.value = activeEls.size > 0;
}

const transitionName = computed(() => {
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
    if (props.phase === "resolve") return undefined;
    if (props.mode === "fade" || props.mode === "slide") return "out-in";
    return undefined;
});
</script>

<template>
    <div
        class="ns-tx-stage"
        :class="[props.fill ? 'ns-tx-stage--fill' : 'ns-tx-stage--flow', {'is-transitioning': isTransitioning}]"
        :data-shell-tx-mode="props.phase === 'resolve' ? 'resolve' : props.mode"
        :data-shell-tx-dir="props.direction"
        :data-shell-transitioning="isTransitioning ? 'true' : 'false'"
    >
        <Transition
            :name="transitionName"
            :mode="transitionMode"
            @before-enter="onStart"
            @after-enter="onEnd"
            @enter-cancelled="onEnd"
            @before-leave="onStart"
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

.ns-tx-stage--fill {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
}

.ns-tx-stage--flow {
    flex: 1 0 auto;
}

.ns-tx-stage.is-transitioning {
    overflow: hidden;
}

/* ---- 慢网骨架就地换成真实内容：只交叠淡入淡出，不再横移 ---- */

.ns-tx-resolve-enter-active {
    position: relative;
    z-index: 2;
    min-height: 100%;
    transition: opacity var(--ns-tx-base) var(--ease-layout);
}

.ns-tx-resolve-leave-active {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 1;
    width: 100%;
    pointer-events: none;
    transition: opacity var(--ns-tx-fast) var(--ease-layout);
}

.ns-tx-stage--fill > .ns-tx-resolve-leave-active {
    bottom: 0;
    height: 100%;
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

/* ---- r2 档 1：slide-short（交叠短横移） ---- */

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

/* ---- r2 档 2：slide-full（整页推入） ---- */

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

/* ---- 减弱动效：两档均退化为只有 opacity 的交叠淡入淡出（保留 --motion-base / --motion-fast） ---- */

@media (prefers-reduced-motion: reduce) {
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
        transition: opacity var(--ns-tx-base) var(--ease-layout);
    }

    .ns-tx-short-forward-leave-active,
    .ns-tx-short-back-leave-active,
    .ns-tx-full-forward-leave-active,
    .ns-tx-full-back-leave-active {
        will-change: opacity;
        transition: opacity var(--ns-tx-fast) var(--ease-layout);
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
