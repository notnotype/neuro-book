<script setup lang="ts">
/** 选区菜单与改写框共用的那一块浮层（同名 .md）。 */
import type {Editor} from "@tiptap/core";
import {motionMs} from "@notnotype/nb-ui/composables";
import {nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {paragraphRect, textRect} from "../selection-anchor";
import {cardRoom, cardSide, cardSpan, cardTop, clearOf, EDGE, placeMenu, scrollForCard} from "./place";
import type {Anchor, Area, Side} from "./place";

const props = defineProps<{
    editor: Editor | null;
    /** 稿面的滚动容器；浮层与它平级，收在它露出来的那一块里。 */
    scroller: HTMLElement | null;
    /** 此刻画哪一层；都不画为 null。`menu` 与 `card` 互换时是同一块东西变形。 */
    mode: "menu" | "card" | null;
    /** 改写框贴着的范围；两者相同是写新稿，贴着光标所在的一段。 */
    target: {readonly from: number; readonly to: number} | null;
    /** 改写框换了一张界面、展开了一段：变了就变形过去。逐字长高不算，当即到位。 */
    face: string;
}>();
const emit = defineEmits<{
    /** 上下都放不下改写框，把稿面滚开了；`from` 是滚之前停在哪。 */
    (event: "reveal", from: number): void;
}>();
defineSlots<{
    menu?: (props: {room: number}) => unknown;
    card?: () => unknown;
}>();

/** 写新稿时至多让开这么高的一段。 */
const PARAGRAPH_TAIL = 160;

const clip = useTemplateRef<HTMLElement>("clip");
const frame = useTemplateRef<HTMLElement>("frame");
const menuLayer = useTemplateRef<HTMLElement>("menuLayer");
const cardLayer = useTemplateRef<HTMLElement>("cardLayer");
const side = ref<Side>("above");
/** 菜单一行最宽能有多宽，放不下的由菜单自己收。 */
const room = ref(Number.POSITIVE_INFINITY);

/** 上次摆好时的位置，滚动时照它平移：不重新量，也不重新算能有多高。 */
let placed: {readonly top: number; readonly scrollTop: number} | null = null;
/** 变形到什么时候为止。这期间重新定位也走过渡，否则变到一半被打断、直接跳到终点。 */
let morphingUntil = 0;

function areaOf(scroller: HTMLElement): Area {
    const layer = clip.value;
    const area = {width: scroller.clientWidth, height: scroller.clientHeight};
    if (layer !== null) Object.assign(layer.style, {left: `${String(scroller.offsetLeft)}px`, top: `${String(scroller.offsetTop)}px`, width: `${String(area.width)}px`, height: `${String(area.height)}px`});
    return area;
}
/** 这几行自己下面的小字、上一行的小字也不盖住。 */
function clearOfNotes(scroller: HTMLElement, rect: DOMRect): {readonly top: number; readonly bottom: number} {
    return clearOf(rect, [...scroller.querySelectorAll("[data-prose-note]")].map((note) => note.getBoundingClientRect()));
}
function anchorOf(editor: Editor, scroller: HTMLElement): Anchor {
    const {selection} = editor.state;
    const {from, to} = props.mode === "card" && props.target !== null ? props.target : selection;
    const rect = from === to ? paragraphRect(editor, from, PARAGRAPH_TAIL) : textRect(editor, from, to);
    const {top, bottom} = clearOfNotes(scroller, rect);
    const origin = scroller.getBoundingClientRect();
    return {left: rect.left - origin.left, top: top - origin.top, bottom: bottom - origin.top};
}
interface Box {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}
/**
 * 变形还没起步时等着用的终点，不在等时为 null。过渡从那一帧的开头起算，而换上改写框的这一帧光挂组件就要几十毫秒：同一帧里改样式，
 * 画出来时变形已经走完大半，看着像跳过去。所以终点先量好，隔两帧（点击与它后面第一次 `requestAnimationFrame` 可能同属一帧）再写。
 */
let waiting: {box: Box | null; raf: number} | null = null;
function startMorph(element: HTMLElement): void {
    cancelMorph();
    const duration = motionMs(element, "--motion-move");
    if (duration === 0) return;
    const start = {box: null as Box | null, raf: 0};
    waiting = start;
    start.raf = requestAnimationFrame(() => {
        start.raf = requestAnimationFrame(() => {
            waiting = null;
            morphingUntil = performance.now() + duration;
            if (start.box !== null) put(start.box);
        });
    });
}
function cancelMorph(): void {
    if (waiting !== null) cancelAnimationFrame(waiting.raf);
    waiting = null;
    morphingUntil = 0;
}
function put(box: Box): void {
    const element = frame.value;
    if (element === null) return;
    if (waiting !== null) {
        waiting.box = box;
        return;
    }
    element.toggleAttribute("data-morphing", performance.now() < morphingUntil);
    Object.assign(element.style, {left: `${String(box.left)}px`, top: `${String(box.top)}px`, width: `${String(box.width)}px`, height: `${String(box.height)}px`});
}

/** 重新量、重新摆。`opened`：改写框刚打开，定下放在哪一边；之后不换边。 */
function place(opened = false): void {
    const {editor, scroller, mode} = props;
    if (editor === null || scroller === null || mode === null || frame.value === null) return;
    const area = areaOf(scroller);
    // 稿面藏着、还没有宽度时不收。
    room.value = area.width === 0 ? Number.POSITIVE_INFINITY : area.width - EDGE * 2;
    let anchor = anchorOf(editor, scroller);
    if (mode === "menu") {
        const layer = menuLayer.value;
        if (layer === null) return;
        const size = {width: layer.offsetWidth, height: layer.offsetHeight};
        const spot = placeMenu(anchor, area, size);
        side.value = spot.side;
        placed = null;
        put({...spot, ...size});
        return;
    }
    const layer = cardLayer.value;
    if (layer === null) return;
    if (opened) {
        const by = scrollForCard(anchor, area);
        if (by !== 0) {
            const from = scroller.scrollTop;
            scroller.scrollTop = from + by;
            if (scroller.scrollTop !== from) {
                emit("reveal", from);
                anchor = anchorOf(editor, scroller);
            }
        }
        side.value = cardSide(anchor, area);
    }
    const prose = editor.view.dom.getBoundingClientRect();
    const span = cardSpan(anchor, {left: prose.left - scroller.getBoundingClientRect().left, width: prose.width}, area);
    // 先按最后的宽度量高度：框还在变宽，照它此刻的宽度折行会量错。
    layer.style.width = `${String(span.width)}px`;
    layer.style.maxHeight = `${String(cardRoom(anchor, area, side.value))}px`;
    const height = layer.offsetHeight;
    const top = cardTop(anchor, area, side.value, height);
    placed = {top, scrollTop: scroller.scrollTop};
    put({...span, top, height});
}
function onScroll(): void {
    const {scroller} = props;
    if (placed === null || scroller === null || frame.value === null) {
        place();
        return;
    }
    const top = placed.top - (scroller.scrollTop - placed.scrollTop);
    placed = {top, scrollTop: scroller.scrollTop};
    if (waiting?.box != null) waiting.box = {...waiting.box, top};
    frame.value.toggleAttribute("data-morphing", performance.now() < morphingUntil);
    frame.value.style.top = `${String(top)}px`;
}
/** 作者滚开了稿面又接着在框里打字：滚回来，不让人对着看不见的框打字。 */
function onInput(): void {
    const {scroller} = props;
    if (placed === null || scroller === null || frame.value === null) return;
    const height = frame.value.offsetHeight;
    const over = placed.top + height - scroller.clientHeight;
    if (placed.top < 0) scroller.scrollTop += placed.top - EDGE;
    else if (over > 0) scroller.scrollTop += Math.min(over + EDGE, placed.top);
}

watch(() => [props.mode, props.face] as const, ([mode], before) => {
    if (mode === null) {
        cancelMorph();
        placed = null;
        return;
    }
    const was = before?.[0] ?? null;
    // 从没有到有是出现，不从别处滑过来。
    if (was !== null && frame.value !== null) startMorph(frame.value);
    else cancelMorph();
    place(mode === "card" && was !== "card");
}, {immediate: true, flush: "post"});

// 选区变了、正文改了：菜单跟着选中的字走。
const onTransaction = (): void => void nextTick(() => place());
watch(() => (props.mode === null ? null : props.editor), (editor, _before, onCleanup) => {
    if (editor === null) return;
    editor.on("transaction", onTransaction);
    onCleanup(() => void editor.off("transaction", onTransaction));
}, {immediate: true});

watch(() => (props.mode === null ? null : props.scroller), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    scroller.addEventListener("scroll", onScroll, {passive: true});
    onCleanup(() => scroller.removeEventListener("scroll", onScroll));
}, {immediate: true});
/** 自己的内容、稿面、正文的尺寸变了（逐字长高、折行、开关侧栏、图片读出来）。同一帧里、画出来之前就重新摆好。 */
const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => place()) : null;
watch([menuLayer, cardLayer, () => props.scroller, () => props.editor], ([menu, card, scroller, editor]) => {
    observer?.disconnect();
    if (menu === null && card === null) return;
    for (const element of [menu, card, scroller, editor?.view.dom]) if (element != null) observer?.observe(element);
}, {flush: "post"});
onBeforeUnmount(() => {
    cancelMorph();
    observer?.disconnect();
});

const FOCUSABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
/** 按下菜单、按钮不夺正文（或输入框）的焦点。 */
function onMousedown(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest(FOCUSABLE) !== null) return;
    event.preventDefault();
}
</script>

<template>
    <div ref="clip" class="markdown-float-clip">
        <Transition name="markdown-float">
            <div v-if="props.mode !== null" ref="frame" class="markdown-float" :data-mode="props.mode" :data-side="side" data-markdown-float @mousedown="onMousedown" @input="onInput">
                <Transition name="markdown-float-layer">
                    <div v-if="props.mode === 'menu'" key="menu" ref="menuLayer" class="markdown-float__menu">
                        <slot name="menu" :room="room" />
                    </div>
                    <div v-else key="card" ref="cardLayer" class="markdown-float__card">
                        <slot name="card" />
                    </div>
                </Transition>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
/* 收在稿面露出来的那一块里：滚开时跟着正文出去，不盖到标签条、旁边的一栏上。 */
.markdown-float-clip {
    position: absolute;
    z-index: 3;
    overflow: clip;
    pointer-events: none;
}

.markdown-float {
    position: absolute;
    overflow: hidden;
    border-radius: var(--radius-menu);
    /* 比一般浮层实一点：它直接压在正文的字上，透出来的笔画会和自己的字混在一起。 */
    background-color: color-mix(in srgb, var(--bg-panel) 91%, transparent);
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow: var(--elevation-menu);
    color: var(--text-main);
    font-family: var(--font-ui);
    pointer-events: auto;
    transform-origin: left bottom;
    user-select: none;
}

.markdown-float[data-side="below"] {
    transform-origin: left top;
}

.markdown-float[data-mode="card"] {
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--bg-panel) 96%, transparent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 9%, transparent), var(--shadow-float);
}

.markdown-float[data-mode="card"]:has(textarea:focus) {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 46%, var(--border-strong)), var(--shadow-float);
}

/* 菜单与改写框互换、换一张界面：同一块东西从此刻的样子变过去，中途再换从半路接着走。 */
.markdown-float[data-morphing] {
    transition:
        left var(--motion-move) var(--ease-layout),
        top var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout),
        height var(--motion-move) var(--ease-layout),
        border-radius var(--motion-move) var(--ease-layout),
        background-color var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-move) var(--ease-layout);
}

.markdown-float:not([data-morphing]) {
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-float.markdown-float-enter-active {
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.markdown-float.markdown-float-leave-active {
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-dialog-leave), transform var(--motion-fast) var(--ease-dialog-leave);
}

.markdown-float-enter-from,
.markdown-float-leave-to {
    opacity: 0;
    transform: scale(0.96);
}

.markdown-float__menu,
.markdown-float__card {
    position: absolute;
    top: 0;
    left: 0;
}

.markdown-float__menu {
    width: max-content;
}

.markdown-float__card {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
}

.markdown-float-layer-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.markdown-float-layer-leave-active {
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.markdown-float-layer-enter-from,
.markdown-float-layer-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .markdown-float-enter-from,
    .markdown-float-leave-to {
        transform: none;
    }
}
</style>
