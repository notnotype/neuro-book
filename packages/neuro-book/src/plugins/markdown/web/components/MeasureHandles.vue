<script setup lang="ts">
/** 正文两边的拖宽把手（同名 .md）：放在稿纸里、文字那一列的顶上，左右两条随版心走。 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";
import {LINE_CHARS_MAX, LINE_CHARS_MIN} from "nbook/shared/line-chars";

import type zhCN from "../../locales/zh-CN.json";

const props = defineProps<{
    scroller: HTMLElement | null;
    /** 正文一个字（含字距）多宽；量不出时为 0。 */
    char: number;
    /** 编辑区此刻放得下几个字；量不出时为 null。不到 20 时不画把手，宽度去弹层里调。 */
    fits: number | null;
    /** 纸面平时不露静止指示（禅模式），悬停与拖动照旧。 */
    quiet?: boolean;
}>();
const emit = defineEmits<{
    /** 开始拖：稿纸记下正在看的那一行。 */
    start: [];
    /** 拖到新的文字列宽（像素，跟着指针连续走，一帧最多一次）；稿纸改版心并把那一行钉回去，做完回调 `done`。 */
    preview: [width: number, done: (cost: number) => void];
    /** 开始过的拖动结束：`chars` 为 null 是字数没变或取消。 */
    end: [chars: number | null];
    /** 按下又原地松开。 */
    tap: [side: "left" | "right", y: number, shift: boolean];
    /** 双击：回到缺省。 */
    reset: [];
}>();

const t = usePluginText<typeof zhCN>("nbook.markdown");

/** 指针横向挪过这么多像素才算拖。 */
const SLOP = 6;
/** 一次改版心超过这么久（毫秒），下一帧空过，留给浏览器画。 */
const SLOW_FRAME_MS = 14;
/** 标签放在把手外侧时，文字边到编辑区边缘要有这么宽（到头了的那句更长）；不够就竖着放在把手上方。 */
const LABEL_ROOM = 104;
const LABEL_ROOM_AT_END = 168;
const LABEL_SLACK = 24;
/** 静止指示出现时正文每侧至少要有的空间（48px 稿纸留白加外侧余量，也给左侧 55px 的块按钮留出间隙）。 */
const HINT_ROOM = 58;

const anchor = ref<HTMLElement | null>(null);
const view = ref(0);
const room = ref(false);
const hot = ref<"left" | "right" | null>(null);
const dragging = ref<"left" | "right" | null>(null);
/** 拖动中的字数，以及指针是否已经拖过放得下的地方。 */
const live = ref({count: 0, atEnd: false});
const above = ref(false);
const usable = computed(() => props.fits === null || props.fits >= LINE_CHARS_MIN);
const hintShown = computed(() => !props.quiet && usable.value && (props.fits === null || props.fits > LINE_CHARS_MIN) && room.value);
const label = computed(() => t(live.value.atEnd ? "measure.atEnd" : "measure.perLine", {count: live.value.count}));

interface Drag {
    readonly pointer: number;
    readonly side: "left" | "right";
    readonly startX: number;
    x: number;
    moved: boolean;
    /** 开始拖时看到的文字列宽（设得比放得下的多时，以看到的为准）。 */
    width: number;
    /** 那时的一行几个字：拖回到它就是没改。 */
    from: number;
    /** 上一次交出的列宽。 */
    last: number;
}
let drag: Drag | null = null;
let frame = 0;
let skip = false;

/** 拖得到的最大字数：放得下多少是多少，不超过上限；拖不出“铺满”。 */
const limit = (): number => Math.max(LINE_CHARS_MIN, Math.min(LINE_CHARS_MAX, props.fits ?? LINE_CHARS_MAX));
const clamp = (count: number): number => Math.min(limit(), Math.max(LINE_CHARS_MIN, count));
/** 一行几个字：整字放得下几个算几个（松手时版心收到这里，不再换行）。 */
const countOf = (width: number): number => clamp(Math.floor(width / props.char + 0.05));
/** 两边对称：指针横向挪多少，版心变两倍。 */
const wanted = (state: Drag): number => state.width + 2 * (state.side === "right" ? state.x - state.startX : state.startX - state.x);
/** 跟指针走的列宽：收在范围里；开始时就比上限宽（看到的不是整字数）时，往外拖不让它先缩回去。 */
const follow = (state: Drag): number => Math.min(Math.max(limit() * props.char, state.width), Math.max(LINE_CHARS_MIN * props.char, wanted(state)));

/** 版心变了之后看标签放哪里。 */
function placeLabel(side: "left" | "right"): void {
    const text = anchor.value?.getBoundingClientRect();
    const box = props.scroller?.getBoundingClientRect();
    if (text === undefined || box === undefined) return;
    const need = live.value.atEnd ? LABEL_ROOM_AT_END : LABEL_ROOM;
    // 已经在上面的要多出一截才挪回外侧，拖在临界处不来回跳。
    above.value = (side === "right" ? box.right - text.right : text.left - box.left) < (above.value ? need + LABEL_SLACK : need);
}

function apply(): void {
    frame = 0;
    if (drag === null) return;
    if (skip) {
        skip = false;
        frame = requestAnimationFrame(apply);
        return;
    }
    const next = follow(drag);
    live.value = {count: countOf(next), atEnd: wanted(drag) > limit() * props.char + props.char / 2};
    const {side} = drag;
    placeLabel(side);
    if (Math.abs(next - drag.last) < 0.5) return;
    drag.last = next;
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
    if (anchor.value === null || props.char <= 0) return;
    drag = {pointer: event.pointerId, side, startX: event.clientX, x: event.clientX, moved: false, width: 0, from: 0, last: 0};
    above.value = false;
    // 焦点可能在别处（资源管理器、标签）：挂在窗口的捕获阶段，这一下 Esc 只取消拖动，不再传给别人。
    window.addEventListener("keydown", onDragKey, true);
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
        // 先让稿纸停住还在走的过渡，再量此刻看到的宽。
        emit("start");
        drag.width = anchor.value?.getBoundingClientRect().width ?? 0;
        drag.from = countOf(drag.width);
        drag.last = drag.width;
        live.value = {count: drag.from, atEnd: false};
        dragging.value = drag.side;
        placeLabel(drag.side);
    }
    if (frame === 0) frame = requestAnimationFrame(apply);
}

function finish(commit: boolean): void {
    const state = drag;
    if (state === null) return;
    drag = null;
    window.removeEventListener("keydown", onDragKey, true);
    cancelAnimationFrame(frame);
    frame = 0;
    skip = false;
    dragging.value = null;
    hot.value = null;
    if (!state.moved) return;
    // 最后一下指针移动可能还没轮到它那一帧：按松手时的位置算。
    const count = countOf(follow(state));
    emit("end", commit && count !== state.from ? count : null);
}

function onUp(event: PointerEvent): void {
    const state = drag;
    if (state === null) return;
    finish(true);
    if (!state.moved && Math.abs(event.clientX - state.startX) < SLOP) emit("tap", state.side, event.clientY, event.shiftKey);
}

function onDragKey(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    finish(false);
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

/** 两侧可用空间（扣掉滚动条与页边/浮窗让位）都够时才露静止指示，窄窗口或满宽铺满时不出现。 */
function measureRoom(): void {
    const box = props.scroller;
    const el = anchor.value;
    if (box === null || el === null) {
        room.value = false;
        return;
    }
    const text = el.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    if (text.width <= 0 || rect.width <= 0) return;
    const style = getComputedStyle(box);
    const padStart = Number.parseFloat(style.paddingInlineStart) || 0;
    const padEnd = Number.parseFloat(style.paddingInlineEnd) || 0;
    const innerRight = rect.left + (box.clientWidth > 0 ? box.clientWidth : rect.width) - padEnd;
    room.value = text.left - (rect.left + padStart) >= HINT_ROOM && innerRight - text.right >= HINT_ROOM;
}

// 稿纸先于滚动容器的模板引用挂好：跟着属性与锚点接监听，不在挂载时读一次。
watch([() => props.scroller, anchor], ([box, el], _before, onCleanup) => {
    if (box === null) {
        room.value = false;
        return;
    }
    view.value = box.clientHeight;
    measureRoom();
    box.addEventListener("keydown", quiet, true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
        view.value = box.clientHeight;
        measureRoom();
    }) : null;
    observer?.observe(box);
    if (el !== null) observer?.observe(el);
    onCleanup(() => {
        observer?.disconnect();
        box.removeEventListener("keydown", quiet, true);
    });
}, {immediate: true});
watch(() => [props.fits, props.char, props.quiet] as const, measureRoom, {flush: "post"});
onBeforeUnmount(() => finish(false));
</script>

<template>
    <div ref="anchor" class="measure-handles" :style="{'--measure-view': `${String(view)}px`}" :data-measure-dragging="dragging ?? undefined">
        <div
            v-show="usable || dragging !== null"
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
            @pointerup="onUp"
            @pointercancel="finish(false)"
            @lostpointercapture="finish(true)"
            @dblclick.prevent.stop="emit('reset')"
            @mousedown.prevent.stop
        >
            <span v-if="hintShown" class="measure-handles__hint" data-measure-hint></span>
            <span class="measure-handles__line"></span>
            <span class="measure-handles__grip"></span>
            <Transition name="measure-label">
            <span v-if="dragging === side" class="measure-handles__label" :data-above="above ? '' : undefined" data-measure-label>
                <!-- 外侧放不下时只有正文外那条窄边：数字横着写，下面一两个竖排的字。 -->
                <template v-if="above">
                    <span>{{ live.count }}</span>
                    <span>{{ t("measure.unit") }}</span>
                    <span v-if="live.atEnd" class="measure-handles__end">{{ t("measure.end") }}</span>
                </template>
                <template v-else>{{ label }}</template>
            </span>
            </Transition>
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

/* 命中带在文字外 9 到 14 像素：贴着正文的地方照常单击、选字，左边的块按钮右缘离文字 14 像素，两个不叠。 */
.measure-handles__side {
    position: absolute;
    top: 0;
    width: 5px;
    height: calc(var(--measure-view) - var(--markdown-padding-top));
    cursor: col-resize;
    touch-action: none;
    user-select: none;
}

.measure-handles__side--left {
    left: -14px;
}

.measure-handles__side--right {
    right: -14px;
}

/* 静止时稿纸两侧的双丝游标：极轻地提示左右可拖，打字时不动，悬停与拖动时交棒给通高竖线与拉耳。 */
.measure-handles__hint {
    position: absolute;
    top: 50%;
    box-sizing: border-box;
    width: 4px;
    height: 18px;
    margin-top: -9px;
    border-inline: 1px solid color-mix(in srgb, var(--text-main) 24%, transparent);
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.measure-handles__side--left .measure-handles__hint {
    left: 1px;
}

.measure-handles__side--right .measure-handles__hint {
    right: 1px;
}

:global([data-nb-appearance="dark"]) .measure-handles__hint {
    border-inline-color: color-mix(in srgb, var(--text-main) 28%, transparent);
}

@media (prefers-contrast: more) {
    .measure-handles__hint,
    :global([data-nb-appearance="dark"]) .measure-handles__hint {
        border-inline-color: color-mix(in srgb, var(--text-main) 48%, transparent);
    }
}

.measure-handles__side[data-shown] .measure-handles__hint {
    opacity: 0;
    transition-delay: 140ms;
}

.measure-handles__side:active .measure-handles__hint,
[data-measure-dragging] .measure-handles__side .measure-handles__hint {
    opacity: 0;
    transition-delay: 0ms;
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
    padding: 2px 8px;
    border: var(--border-w) solid var(--border-color);
    border-radius: 6px;
    background: var(--panel-surface);
    box-shadow: var(--elevation-raised);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
}

.measure-label-enter-active,
.measure-label-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .measure-handles__hint,
    .measure-handles__line,
    .measure-handles__grip,
    .measure-label-enter-active,
    .measure-label-leave-active {
        transition: none;
    }
}

.measure-label-enter-from,
.measure-label-leave-to {
    opacity: 0;
}

/* 缺省在正文外侧，和把手同高。 */
.measure-handles__side--left .measure-handles__label {
    right: 14px;
    transform: translateY(-50%);
}

.measure-handles__side--right .measure-handles__label {
    left: 14px;
    transform: translateY(-50%);
}

/* 外侧放不下：叠成一小条放在把手上方，只占正文外那条窄边，不盖字。 */
.measure-handles__side .measure-handles__label[data-above] {
    top: auto;
    right: auto;
    bottom: calc(50% + 22px);
    left: 50%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 2px;
    line-height: 1.3;
    transform: translateX(-50%);
}

.measure-handles__end {
    margin-top: 2px;
    color: var(--text-muted);
    writing-mode: vertical-rl;
}
</style>
