<script setup lang="ts">
/** 正文两边的拖宽把手（同名 .md）：放在稿纸里、文字那一列的顶上，左右两条随版心走。 */
import {onBeforeUnmount, ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";
import {LINE_CHARS_MAX, LINE_CHARS_MIN, toLineChars} from "nbook/shared/line-chars";
import type {LineChars} from "nbook/shared/line-chars";

import type zhCN from "../../locales/zh-CN.json";

const props = defineProps<{
    /** 拖动中旁边写的值（稿纸此刻用的字数）。 */
    chars: LineChars;
    scroller: HTMLElement | null;
    /** 量一个字多宽用的正文元素。 */
    prose: () => HTMLElement | null;
}>();
const emit = defineEmits<{
    /** 开始拖：稿纸记下正在看的那一行。 */
    start: [];
    /** 拖到新的字数（已按一帧一次合并、不重复发）；稿纸改版心并把那一行钉回去，做完回调 `done`。 */
    preview: [chars: LineChars, done: (cost: number) => void];
    /** 松手：`chars` 为 null 是没挪动或取消。 */
    end: [chars: LineChars | null];
    /** 双击：回到标准。 */
    reset: [];
}>();

const t = usePluginText<typeof zhCN>("nbook.markdown");

/** 指针挪过这么多像素才算拖，单击和双击不改字数。 */
const SLOP = 3;
/** 一次改版心超过这么久（毫秒），下一帧空过，留给浏览器画。 */
const SLOW_FRAME_MS = 14;
/** 标签连同它离把手的距离要占这么宽；文字边到编辑区边缘不够时标签改放内侧。 */
const LABEL_ROOM = 104;

const anchor = ref<HTMLElement | null>(null);
const view = ref(0);
const hot = ref<"left" | "right" | null>(null);
const dragging = ref<"left" | "right" | null>(null);
const inward = ref(false);

interface Drag {
    readonly pointer: number;
    readonly side: "left" | "right";
    readonly startX: number;
    /** 按下时指针离文字边多远：拖动按文字边算，手抓在哪里不影响字数。 */
    readonly grab: number;
    x: number;
    moved: boolean;
    last: LineChars | null;
}
let drag: Drag | null = null;
let frame = 0;
let skip = false;

/** 一个字（含字距）多宽。 */
function charWidth(): number {
    const element = props.prose();
    if (element === null) return 0;
    const style = getComputedStyle(element);
    const size = Number.parseFloat(style.fontSize);
    const tracking = Number.parseFloat(style.letterSpacing);
    return size + (Number.isNaN(tracking) ? 0 : tracking);
}

/** 编辑区此刻放得下几个字：超过它就是铺满。 */
function fitting(char: number): number {
    const box = props.scroller;
    const paper = anchor.value?.parentElement;
    if (box === null || paper === null || paper === undefined) return LINE_CHARS_MAX;
    const boxStyle = getComputedStyle(box);
    const paperStyle = getComputedStyle(paper);
    const room = box.clientWidth - (Number.parseFloat(boxStyle.paddingInlineStart) || 0) - (Number.parseFloat(boxStyle.paddingInlineEnd) || 0)
        - (Number.parseFloat(paperStyle.paddingInlineStart) || 0) - (Number.parseFloat(paperStyle.paddingInlineEnd) || 0);
    return Math.floor(room / char);
}

/** 指针位置对应的字数：两边对称，以当前中线量到指针。 */
function charsAt(state: Drag): LineChars | null {
    const rect = anchor.value?.getBoundingClientRect();
    const char = charWidth();
    if (rect === undefined || char <= 0) return null;
    const center = rect.left + rect.width / 2;
    const half = (state.side === "right" ? state.x - center : center - state.x) - state.grab;
    const count = Math.round((2 * half) / char);
    const limit = Math.min(LINE_CHARS_MAX, Math.max(LINE_CHARS_MIN, fitting(char)));
    return count > limit ? "full" : toLineChars(count);
}

/** 版心变了之后看标签放哪一侧（快到铺满时文字外侧放不下）。 */
function placeLabel(side: "left" | "right"): void {
    const text = anchor.value?.getBoundingClientRect();
    const box = props.scroller?.getBoundingClientRect();
    if (text === undefined || box === undefined) return;
    inward.value = (side === "right" ? box.right - text.right : text.left - box.left) < LABEL_ROOM;
}

function apply(): void {
    frame = 0;
    if (drag === null) return;
    if (skip) {
        skip = false;
        frame = requestAnimationFrame(apply);
        return;
    }
    const next = charsAt(drag);
    if (next === null || next === drag.last) return;
    drag.last = next;
    const {side} = drag;
    emit("preview", next, (cost) => {
        skip = cost > SLOW_FRAME_MS;
        placeLabel(side);
    });
}

function onDown(event: PointerEvent, side: "left" | "right"): void {
    if (event.button !== 0 || drag !== null) return;
    // 不让稿纸的单击聚焦、标记悬停与选字接手。
    event.preventDefault();
    event.stopPropagation();
    const rect = anchor.value?.getBoundingClientRect();
    if (rect === undefined) return;
    const edge = side === "right" ? rect.right : rect.left;
    const grab = side === "right" ? event.clientX - edge : edge - event.clientX;
    drag = {pointer: event.pointerId, side, startX: event.clientX, grab, x: event.clientX, moved: false, last: null};
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
}

function onMove(event: PointerEvent, side: "left" | "right"): void {
    if (drag === null) {
        if (event.buttons === 0) hot.value = side;
        return;
    }
    // 拖着的时候指针在全屏走，别让块按钮与标记跟着它换。
    event.stopPropagation();
    if (event.pointerId !== drag.pointer) return;
    drag.x = event.clientX;
    if (!drag.moved) {
        if (Math.abs(event.clientX - drag.startX) < SLOP) return;
        drag.moved = true;
        dragging.value = drag.side;
        emit("start");
        placeLabel(drag.side);
    }
    if (frame === 0) frame = requestAnimationFrame(apply);
}

function finish(commit: boolean): void {
    const state = drag;
    if (state === null) return;
    drag = null;
    cancelAnimationFrame(frame);
    frame = 0;
    skip = false;
    dragging.value = null;
    if (!state.moved) return;
    // 最后一下指针移动可能还没轮到它那一帧：按松手时的位置算。
    emit("end", commit ? charsAt(state) ?? state.last : null);
}

const onEnter = (event: PointerEvent, side: "left" | "right"): void => {
    // 按着鼠标划过（选字拖选）不冒出来。
    if (event.buttons === 0) hot.value = side;
};
const onLeave = (): void => {
    if (drag === null) hot.value = null;
};
const quiet = (): void => {
    hot.value = null;
};
const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && drag !== null) {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
        return;
    }
    quiet();
};

// 稿纸先于滚动容器的模板引用挂好：跟着这个属性接监听，不在挂载时读一次。
watch(() => props.scroller, (box, _before, onCleanup) => {
    if (box === null) return;
    view.value = box.clientHeight;
    box.addEventListener("keydown", onKey, true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
        view.value = box.clientHeight;
    }) : null;
    observer?.observe(box);
    onCleanup(() => {
        observer?.disconnect();
        box.removeEventListener("keydown", onKey, true);
    });
}, {immediate: true});
onBeforeUnmount(() => finish(false));
</script>

<template>
    <div ref="anchor" class="measure-handles" :style="{'--measure-view': `${String(view)}px`}" :data-measure-dragging="dragging ?? undefined">
        <div
            v-for="side in (['left', 'right'] as const)"
            :key="side"
            class="measure-handles__side"
            :class="`measure-handles__side--${side}`"
            :data-measure-handle="side"
            :data-shown="(dragging ?? hot) === side || dragging !== null ? '' : undefined"
            aria-hidden="true"
            @pointerenter="onEnter($event, side)"
            @pointerleave="onLeave"
            @pointerdown="onDown($event, side)"
            @pointermove="onMove($event, side)"
            @pointerup="finish(true)"
            @pointercancel="finish(false)"
            @lostpointercapture="finish(true)"
            @dblclick.prevent.stop="emit('reset')"
            @mousedown.prevent.stop
        >
            <span class="measure-handles__line"></span>
            <span class="measure-handles__grip">
                <span v-if="dragging === side" class="measure-handles__label" :data-inward="inward ? '' : undefined" data-measure-label>{{ props.chars === "full" ? t("measure.full") : t("measure.perLine", {count: props.chars}) }}</span>
            </span>
        </div>
    </div>
</template>

<style scoped>
/* 文字那一列的顶上、不占高度，滚动时停在稿面上缘；两条线在它两侧，随版心走，不用量位置。 */
.measure-handles {
    position: sticky;
    top: 0;
    z-index: 3;
    height: 0;
}

/* 在文字外 3 到 13 像素：左边的块按钮右缘离文字 14 像素，两个不叠。 */
.measure-handles__side {
    position: absolute;
    top: 0;
    width: 10px;
    height: calc(var(--measure-view) - var(--markdown-padding-top));
    cursor: col-resize;
    touch-action: none;
    user-select: none;
}

.measure-handles__side--left {
    left: -13px;
}

.measure-handles__side--right {
    right: -13px;
}

.measure-handles__line,
.measure-handles__grip {
    position: absolute;
    left: 50%;
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

/* 手感同侧栏分隔条：停一下才浮现，按下与拖动立即全亮。 */
.measure-handles__line {
    top: 0;
    bottom: 0;
    width: 1px;
    margin-left: -0.5px;
    background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--text-main) 24%, transparent) 24%, color-mix(in srgb, var(--text-main) 24%, transparent) 76%, transparent);
}

.measure-handles__grip {
    top: 50%;
    width: 3px;
    height: 32px;
    margin: -16px 0 0 -1.5px;
    border-radius: 2px;
    background: var(--text-muted);
}

.measure-handles__side[data-shown] :is(.measure-handles__line, .measure-handles__grip) {
    opacity: 0.7;
    transition-delay: 140ms;
}

.measure-handles__side:active :is(.measure-handles__line, .measure-handles__grip),
[data-measure-dragging] .measure-handles__side :is(.measure-handles__line, .measure-handles__grip) {
    opacity: 1;
    transition-delay: 0ms;
}

.measure-handles__label {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    padding: 2px 8px;
    border: var(--border-w) solid var(--border-color);
    border-radius: 6px;
    background: var(--panel-surface);
    box-shadow: var(--elevation-raised);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12px;
    white-space: nowrap;
}

.measure-handles__side--left .measure-handles__label {
    right: 12px;
}

.measure-handles__side--right .measure-handles__label {
    left: 12px;
}

.measure-handles__side--left .measure-handles__label[data-inward] {
    right: auto;
    left: 12px;
}

.measure-handles__side--right .measure-handles__label[data-inward] {
    right: 12px;
    left: auto;
}
</style>
