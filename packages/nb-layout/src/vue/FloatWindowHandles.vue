<script setup lang="ts">
/** 浮动窗的手柄（同名 .md）：缩放和键盘移动。只算矩形。 */
import {computed, shallowRef} from "vue";

import type {GridExtent} from "../grid-types";
import {resizeFloatRect} from "../grid-rects";
import type {GridRect, LayoutFloatResize} from "../grid-rects";
import {useLayoutText} from "./layout-text";

defineOptions({name: "FloatWindowHandles"});

const props = withDefaults(defineProps<{
    /** 窗此刻的矩形。给函数时在手势开始与按键那一刻取，宿主量 DOM 就不必事先把结果推进来。 */
    rect: GridRect | (() => GridRect);
    min: GridExtent;
    /** 尺寸上限；不给时不限。 */
    max?: GridExtent;
    /** 缩放的边界（相对网格根）：跟着指针的边不越过它，起点就在外面的边不再往外（`resizeFloatRect` 的 `bounds.area`）。指针与键盘缩放都按它。 */
    area?: GridRect | (() => GridRect);
    moveIconClass?: string;
    /** 键盘缩放的那一角（能聚焦的那个手柄）。缺省右下；贴着窗口右下角的浮窗给左上，方向键才有地方放大。 */
    keyboardCorner?: "bottom-right" | "top-left";
}>(), {max: undefined, area: undefined, moveIconClass: "", keyboardCorner: "bottom-right"});

const emit = defineEmits<{
    (event: "preview", rect: GridRect | null): void;
    /**
     * 松手（或键盘缩放一步）的结果。指针松手时先发 `preview(null)` 再发这个，在同一个同步段里。`direction` 是这次动的边（键盘缩放是 `keyboardCorner` 那一角）；
     * `rect` 从已夹取的呈现矩形算起，没动的那一轴也是夹过的值，要保住记录的宿主只取 `direction` 不为 0 的轴。
     */
    (event: "commit", rect: GridRect, direction: LayoutFloatResize): void;
    /** 键盘移动：只有位置。大小要留给宿主：窗被夹着时 `rect` 是夹过的，不能写回。 */
    (event: "move", position: {readonly x: number; readonly y: number}): void;
}>();

const text = useLayoutText();

interface Handle {
    readonly id: string;
    readonly direction: LayoutFloatResize;
    readonly cursor: string;
}

const ALL_HANDLES: ReadonlyArray<Handle> = [
    {id: "bottom-right", direction: {width: 1, height: 1}, cursor: "nwse-resize"},
    {id: "top", direction: {width: 0, height: -1}, cursor: "ns-resize"},
    {id: "right", direction: {width: 1, height: 0}, cursor: "ew-resize"},
    {id: "bottom", direction: {width: 0, height: 1}, cursor: "ns-resize"},
    {id: "left", direction: {width: -1, height: 0}, cursor: "ew-resize"},
    {id: "top-left", direction: {width: -1, height: -1}, cursor: "nwse-resize"},
    {id: "top-right", direction: {width: 1, height: -1}, cursor: "nesw-resize"},
    {id: "bottom-left", direction: {width: -1, height: 1}, cursor: "nesw-resize"},
];
/** 能聚焦、键盘缩放的那一角；别的只给指针。 */
const corner = computed(() => ALL_HANDLES.find((handle) => handle.id === props.keyboardCorner)!);
const pointerHandles = computed(() => ALL_HANDLES.filter((handle) => handle.id !== props.keyboardCorner));

/** 按键的步长：和 nb-ui 的 `useFloatingWindow` 一样。 */
const KEY_STEP = 10;
const KEY_STEP_FINE = 1;
const ARROWS: Readonly<Record<string, {readonly x: number; readonly y: number}>> = {ArrowLeft: {x: -1, y: 0}, ArrowRight: {x: 1, y: 0}, ArrowUp: {x: 0, y: -1}, ArrowDown: {x: 0, y: 1}};

const read = (value: GridRect | (() => GridRect)): GridRect => (typeof value === "function" ? value() : value);
const bounds = (): {min: GridExtent; max?: GridExtent; area?: GridRect} => ({min: props.min, ...(props.max === undefined ? {} : {max: props.max}), ...(props.area === undefined ? {} : {area: read(props.area)})});
const resizing = shallowRef<{readonly pointer: number; readonly direction: LayoutFloatResize; readonly start: GridRect; readonly from: {readonly x: number; readonly y: number}; current: GridRect} | null>(null);

function onPointerDown(event: PointerEvent, handle: Handle): void {
    if (event.button !== 0) return;
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    // 焦点给手柄：Esc 才有地方收。这是指针拖动，不画焦点环（程序聚焦时浏览器会按上一个焦点的样子画）。
    element.focus({preventScroll: true, focusVisible: false} as FocusOptions);
    const start = read(props.rect);
    resizing.value = {pointer: event.pointerId, direction: handle.direction, start, from: {x: event.clientX, y: event.clientY}, current: start};
    event.preventDefault();
    event.stopPropagation();
}

function onPointerMove(event: PointerEvent): void {
    const active = resizing.value;
    if (active === null || event.pointerId !== active.pointer) return;
    active.current = resizeFloatRect(active.start, active.direction, {x: event.clientX - active.from.x, y: event.clientY - active.from.y}, bounds());
    emit("preview", active.current);
}

function finish(commit: boolean): void {
    const active = resizing.value;
    if (active === null) return;
    resizing.value = null;
    emit("preview", null);
    // 没动就没有要提交的：窗被夹着时 `rect` 是夹过的，单击手柄不该写回。
    if (commit && active.current !== active.start) emit("commit", active.current, active.direction);
}

function onPointerUp(event: PointerEvent): void {
    if (resizing.value?.pointer === event.pointerId) finish(true);
}

function onKeydown(event: KeyboardEvent, kind: "resize" | "move"): void {
    if (event.key === "Escape" && resizing.value !== null) {
        finish(false);
        event.stopPropagation();
        return;
    }
    const arrow = ARROWS[event.key];
    if (arrow === undefined || resizing.value !== null) return;
    const step = event.shiftKey ? KEY_STEP_FINE : KEY_STEP;
    const delta = {x: arrow.x * step, y: arrow.y * step};
    const rect = read(props.rect);
    if (kind === "move") emit("move", {x: rect.x + delta.x, y: rect.y + delta.y});
    else emit("commit", resizeFloatRect(rect, corner.value.direction, delta, bounds()), corner.value.direction);
    event.preventDefault();
    event.stopPropagation();
}
</script>

<template>
    <div class="nb-float-handles" data-no-drag>
        <div
            v-for="handle in pointerHandles"
            :key="handle.id"
            class="nb-float-handle"
            :class="`nb-float-handle--${handle.id}`"
            :data-float-handle="handle.id"
            tabindex="-1"
            aria-hidden="true"
            :style="{cursor: handle.cursor}"
            @pointerdown="onPointerDown($event, handle)"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @lostpointercapture="finish(false)"
            @keydown="onKeydown($event, 'resize')"
        ></div>
        <button
            type="button"
            class="nb-float-handle nb-layout-focus-ring"
            :class="`nb-float-handle--${corner.id}`"
            :data-float-handle="corner.id"
            :aria-label="text('floatWindow.resize')"
            :style="{cursor: corner.cursor}"
            @pointerdown="onPointerDown($event, corner)"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @lostpointercapture="finish(false)"
            @keydown="onKeydown($event, 'resize')"
        ></button>
        <button type="button" class="nb-float-move nb-layout-focus-ring" data-float-move-handle :aria-label="text('floatWindow.move')" @keydown="onKeydown($event, 'move')">
            <span v-if="moveIconClass !== ''" :class="moveIconClass" aria-hidden="true"></span>
        </button>
    </div>
</template>

<style scoped>
.nb-float-handles {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.nb-float-handle {
    position: absolute;
    padding: 0;
    border: none;
    background: transparent;
    outline-offset: -1px;
    pointer-events: auto;
    touch-action: none;
}

.nb-float-handle--top,
.nb-float-handle--bottom {
    right: 8px;
    left: 8px;
}

/* 上边只留一线：下面就是标签条，要留给拖动。 */
.nb-float-handle--top {
    top: 0;
    height: 3px;
}

.nb-float-handle--bottom {
    bottom: 0;
    height: 6px;
}

.nb-float-handle--left,
.nb-float-handle--right {
    top: 8px;
    bottom: 8px;
    width: 6px;
}

.nb-float-handle--left {
    left: 0;
}

.nb-float-handle--right {
    right: 0;
}

.nb-float-handle--top-left,
.nb-float-handle--top-right,
.nb-float-handle--bottom-left,
.nb-float-handle--bottom-right {
    width: 10px;
    height: 10px;
}

.nb-float-handle--top-left,
.nb-float-handle--top-right {
    top: 0;
    height: 6px;
}

.nb-float-handle--top-left {
    left: 0;
}

.nb-float-handle--top-right {
    right: 0;
}

.nb-float-handle--bottom-left {
    bottom: 0;
    left: 0;
}

.nb-float-handle--bottom-right {
    right: 0;
    bottom: 0;
}

/* 只给键盘：平时看不见也接不到指针，聚焦时露出来。指针移动窗口是拖标签条。 */
.nb-float-move {
    position: absolute;
    top: 2px;
    left: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 16px;
    padding: 0;
    border: none;
    background: var(--nb-layout-panel-surface, Canvas);
    color: var(--nb-layout-text-secondary, GrayText);
    opacity: 0;
    transform: translateX(-50%);
}

.nb-float-move:focus-visible {
    opacity: 1;
}
</style>
