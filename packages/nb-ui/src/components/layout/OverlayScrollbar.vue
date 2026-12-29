<script setup lang="ts">
import {computed, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import {dragScrollTop, pageScrollTop, thumbGeometry} from "../../utils/scrollbar-geometry";
import type {ScrollMetrics} from "../../utils/scrollbar-geometry";

const props = defineProps<{
    /** 被滚动的元素；与本组件同一个父元素，父元素要定位（滚动条按它在父元素里的矩形摆放）。 */
    target: HTMLElement | null;
}>();

/** 最后一次滚动之后多久算“不在滚动”；之后的停留与淡出由样式的过渡负责。 */
const SCROLL_SETTLE_MS = 100;
/** 最近一次用户滚动意图（滚轮、触控、滚动键）的有效窗口；挂载初次的程序性滚底不点亮滑块。 */
const USER_SCROLL_INTENT_MS = 800;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
/** 滚动元素上的标记，样式见 `styles.css` 的 `[data-nb-overlay-scroller]`。 */
const SCROLLER_ATTRIBUTE = "data-nb-overlay-scroller";

const metrics = shallowRef<ScrollMetrics>({scrollTop: 0, clientHeight: 0, scrollHeight: 0});
const box = shallowRef({top: 0, left: 0, height: 0});
const hovered = ref(false);
const scrolling = ref(false);
const dragging = ref(false);

const thumb = computed(() => thumbGeometry(metrics.value));
const shown = computed(() => thumb.value !== null && (hovered.value || scrolling.value || dragging.value));

function measure(): void {
    const el = props.target;
    if (el === null) return;
    metrics.value = {scrollTop: el.scrollTop, clientHeight: el.clientHeight, scrollHeight: el.scrollHeight};
    box.value = {top: el.offsetTop, left: el.offsetLeft + el.offsetWidth, height: el.clientHeight};
}

let settle: ReturnType<typeof setTimeout> | null = null;
let lastUserIntentAt = 0;

function markUserIntent(): void {
    lastUserIntentAt = Date.now();
}

function onKeydown(event: KeyboardEvent): void {
    if (SCROLL_KEYS.has(event.key)) markUserIntent();
}

function onScroll(): void {
    measure();
    const hasUserIntent = hovered.value || dragging.value || (lastUserIntentAt > 0 && Date.now() - lastUserIntentAt < USER_SCROLL_INTENT_MS);
    if (!hasUserIntent) return;
    scrolling.value = true;
    if (settle !== null) clearTimeout(settle);
    settle = setTimeout(() => {
        settle = null;
        scrolling.value = false;
    }, SCROLL_SETTLE_MS);
}

function onEnter(): void {
    measure();
    hovered.value = true;
}

function onLeave(): void {
    hovered.value = false;
}

// 内容的高度变了（展开、加载、虚拟列表换行）滚动元素自己的尺寸不一定变：子元素也要观察，子元素换了重新观察。
let resize: ResizeObserver | null = null;
let children: MutationObserver | null = null;
let measureFrame = 0;

function scheduleMeasure(): void {
    if (typeof requestAnimationFrame !== "function") {
        measure();
        return;
    }
    if (!measureFrame) {
        measureFrame = requestAnimationFrame(() => {
            measureFrame = 0;
            measure();
        });
    }
}

function cancelScheduledMeasure(): void {
    if (measureFrame) {
        cancelAnimationFrame(measureFrame);
        measureFrame = 0;
    }
}

function observeChildren(el: HTMLElement): void {
    if (resize === null) return;
    resize.disconnect();
    resize.observe(el);
    for (const child of Array.from(el.children)) resize.observe(child);
}

function attach(el: HTMLElement): () => void {
    const host = el.parentElement;
    // 用属性不用类名：调用方常给滚动元素绑 `:class`，类名一变 Vue 就整串重写 class，加上的类会被冲掉、原生滚动条又出来。
    el.setAttribute(SCROLLER_ATTRIBUTE, "");
    el.addEventListener("scroll", onScroll, {passive: true});
    el.addEventListener("wheel", markUserIntent, {passive: true});
    el.addEventListener("touchstart", markUserIntent, {passive: true});
    el.addEventListener("keydown", onKeydown);
    host?.addEventListener("pointerenter", onEnter);
    host?.addEventListener("pointerleave", onLeave);
    if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(scheduleMeasure);
        observeChildren(el);
    }
    if (typeof MutationObserver !== "undefined") {
        children = new MutationObserver(() => observeChildren(el));
        children.observe(el, {childList: true});
    }
    measure();
    return () => {
        el.removeAttribute(SCROLLER_ATTRIBUTE);
        el.removeEventListener("scroll", onScroll);
        el.removeEventListener("wheel", markUserIntent);
        el.removeEventListener("touchstart", markUserIntent);
        el.removeEventListener("keydown", onKeydown);
        host?.removeEventListener("pointerenter", onEnter);
        host?.removeEventListener("pointerleave", onLeave);
        resize?.disconnect();
        children?.disconnect();
        resize = null;
        children = null;
        cancelScheduledMeasure();
        if (settle !== null) clearTimeout(settle);
        settle = null;
        lastUserIntentAt = 0;
        hovered.value = false;
        scrolling.value = false;
        dragging.value = false;
    };
}

let detach: (() => void) | null = null;

watch(() => props.target, (el) => {
    detach?.();
    detach = el === null ? null : attach(el);
}, {immediate: true, flush: "post"});

onBeforeUnmount(() => detach?.());

// ── 指针 ─────────────────────────────────────────────────────────────────────

let dragStart: {y: number; metrics: ScrollMetrics} | null = null;

function onThumbDown(event: PointerEvent): void {
    if (event.button !== 0 || props.target === null) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    measure();
    dragStart = {y: event.clientY, metrics: metrics.value};
    dragging.value = true;
}

function onThumbMove(event: PointerEvent): void {
    if (dragStart === null || props.target === null) return;
    props.target.scrollTop = dragScrollTop(dragStart.metrics, event.clientY - dragStart.y);
}

function onThumbUp(): void {
    dragStart = null;
    dragging.value = false;
}

function onTrackDown(event: PointerEvent): void {
    if (event.button !== 0 || props.target === null) return;
    // 不让按下把焦点从滚动元素（例如树）拿走，也不开始选中文字。
    event.preventDefault();
    const top = (event.currentTarget as HTMLElement).getBoundingClientRect().top;
    measure();
    props.target.scrollTop = pageScrollTop(metrics.value, event.clientY - top);
}
</script>

<template>
    <div
        v-if="thumb !== null"
        class="nb-ui-overlay-scrollbar"
        :style="{top: `${box.top}px`, left: `${box.left}px`, height: `${box.height}px`}"
        :data-shown="shown ? '' : undefined"
        :data-dragging="dragging ? '' : undefined"
        aria-hidden="true"
        data-overlay-scrollbar
        @pointerdown="onTrackDown"
    >
        <div
            class="nb-ui-overlay-scrollbar__thumb"
            :style="{height: `${thumb.size}px`, transform: `translateY(${thumb.offset}px)`}"
            data-overlay-scrollbar-thumb
            @pointerdown.stop="onThumbDown"
            @pointermove="onThumbMove"
            @pointerup="onThumbUp"
            @pointercancel="onThumbUp"
            @lostpointercapture="onThumbUp"
        ></div>
    </div>
</template>

<style scoped>
/*
 * 轨道宽是滑块宽（`--scrollbar-w`）加 4px，滑块靠右留 2px；`left` 给的是滚动元素的右缘，轨道用 `translate` 退回自己的
 * 一个宽度，这样滑块粗细换了，轨道仍贴在右缘，不必在脚本里知道它有多宽。
 *
 * 显隐的时机照 VS Code（`--motion-reveal-*`）：出现时淡入；消失先停一会儿再淡出（过渡延迟写在隐藏态上，显示态没有
 * 延迟）。看不见时不接指针，免得挡住下面的内容。只变透明度，系统减少动画时照常淡入淡出。
 */
.nb-ui-overlay-scrollbar {
    position: absolute;
    width: calc(var(--scrollbar-w) + 4px);
    translate: -100% 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-reveal-out) linear var(--motion-reveal-hold);
}

.nb-ui-overlay-scrollbar[data-shown] {
    opacity: 1;
    pointer-events: auto;
    transition: opacity var(--motion-reveal-in) linear;
}

.nb-ui-overlay-scrollbar__thumb {
    position: absolute;
    top: 0;
    right: 2px;
    width: var(--scrollbar-w);
    border-radius: calc(var(--scrollbar-w) / 2);
    background: color-mix(in srgb, var(--text-main) var(--scrollbar-thumb-mix), transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nb-ui-overlay-scrollbar__thumb:hover {
    background: color-mix(in srgb, var(--text-main) var(--scrollbar-thumb-hover-mix), transparent);
}

.nb-ui-overlay-scrollbar[data-dragging] .nb-ui-overlay-scrollbar__thumb {
    background: color-mix(in srgb, var(--text-main) var(--scrollbar-thumb-active-mix), transparent);
}
</style>
