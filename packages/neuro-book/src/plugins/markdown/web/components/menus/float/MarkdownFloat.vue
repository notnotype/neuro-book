<script setup lang="ts">
/** 选区菜单与改写框共用的那一块浮层（同名 .md）。 */
import type {Editor} from "@tiptap/core";
import {motionMs} from "@notnotype/nb-ui/composables";
import {nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {paragraphRect, textRect} from "../selection-anchor";
import {cardRoom, cardSide, cardSpan, cardTop, clearOf, dockClear, dockRoom, dockSpan, dockTop, inSight, outOfSight, placeMenu, rowsToShow, scrollForCard, scrollForCaret, scrollToShow, EDGE} from "./place";
import type {Anchor, Area, Side} from "./place";

const props = defineProps<{
    editor: Editor | null;
    /** 稿面的滚动容器；浮层与它平级，收在它露出来的那一块里。 */
    scroller: HTMLElement | null;
    /** 此刻画哪一层；都不画为 null。`menu` 与 `card` 互换时是同一块东西变形。 */
    mode: "menu" | "card" | null;
    /** 改写框说的是哪一处：`id` 是编辑器里的草稿，两头相同是写新稿，按光标所在的一段算。 */
    target: {readonly id: number; readonly from: number; readonly to: number} | null;
    /** 改写框停在稿面底部，不贴着那一处；那一处滚出去了也不藏。 */
    docked: boolean;
    /** 稿写完了、等着收或退：看不看得见按画出来的改动算，不按那一处的原文算。 */
    reviewing: boolean;
    /** 改写框换了一张界面、展开了一段：变了就变形过去。逐字长高不算，当即到位。 */
    face: string;
    /** 改写框开过几次：变了就是换了一处，重新定放哪一边。 */
    opened: number;
}>();
const emit = defineEmits<{
    /** 上下都放不下改写框，把稿面滚开了；`from` 是滚之前停在哪。 */
    (event: "reveal", from: number): void;
    /** 改写框贴着的那一段滚出了视野（框随之藏起来），或滚回来了。 */
    (event: "away", away: boolean): void;
    /** 停在底部的框此刻的位置与可用高；没停在底部或收起时为 null，供底边拉手紧贴框顶。 */
    (event: "dock", box: {readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly areaHeight: number} | null): void;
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

/** `text` 是字自己占的几行：看不看得见只按它算，光露着行下小字、段尾那半行时字已经没了。 */
interface Measured extends Anchor {
    readonly text: Pick<Anchor, "top" | "bottom">;
}
/** 上次摆好改写框时量到的：滚动时照它平移那一段的位置，不重新量。 */
let placed: {readonly anchor: Measured; readonly area: Area; readonly height: number; readonly scrollTop: number} | null = null;
/** 贴着的那一段滚出了视野。 */
const away = ref(false);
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
/** 画在正文里的新稿不在文档里，量选中的字时量不到末尾新加的几段：连它们一起让开。 */
function withDraft(editor: Editor, rect: DOMRect): DOMRect {
    // 光标所在的空段让给新稿以后不占地方，量出来是零：只按新稿算。
    const hidden = rect.width === 0 && rect.height === 0;
    let [top, bottom] = hidden ? [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY] : [rect.top, rect.bottom];
    const id = props.target === null ? "" : String(props.target.id);
    for (const element of editor.view.dom.querySelectorAll(`[data-draft-place="${id}"]`)) for (const box of element.getClientRects()) {
        if (box.height === 0) continue;
        top = Math.min(top, box.top);
        bottom = Math.max(bottom, box.bottom);
    }
    return bottom < top ? rect : new DOMRect(rect.left, top, rect.width, bottom - top);
}
/** 画在正文里的改动各自占着哪几行（视口坐标）。不要的几处改动不算；都不要时才看它们。 */
function changesOf(editor: Editor): DOMRect[] {
    const id = props.target === null ? "" : String(props.target.id);
    const elements = [...editor.view.dom.querySelectorAll<HTMLElement>(`[data-draft-place="${id}"]`)];
    const boxes = (kept: boolean): DOMRect[] => elements.filter((element) => !kept || element.dataset.accepted !== "false").flatMap((element) => [...element.getClientRects()]).filter((box) => box.width > 0 && box.height > 0);
    const kept = boxes(true);
    return kept.length > 0 ? kept : boxes(false);
}
/** 这一段在选中的字下面只剩一行时（新字常把句尾挤下来），让到段落底下，不把那一行盖住一半；剩得多就不让，免得框离得太远。 */
function shortTail(editor: Editor, to: number, bottom: number): number {
    const {node, offset} = editor.view.domAtPos(to);
    const block = (node instanceof Element && offset < node.childNodes.length ? node : node.parentElement ?? node as Element).closest?.("p, h1, h2, h3, h4, h5, h6, li");
    if (block == null) return bottom;
    const end = block.getBoundingClientRect().bottom;
    const line = Number.parseFloat(getComputedStyle(block).lineHeight);
    return end - bottom < line * 1.6 ? Math.max(end, bottom) : bottom;
}
function anchorOf(editor: Editor, scroller: HTMLElement): Measured {
    const {selection} = editor.state;
    const {from, to} = props.mode === "card" && props.target !== null ? props.target : selection;
    const rect = withDraft(editor, from === to ? paragraphRect(editor, from, PARAGRAPH_TAIL) : textRect(editor, from, to));
    const notes = clearOfNotes(scroller, rect);
    const {top} = notes;
    const bottom = props.mode === "card" ? Math.max(notes.bottom, shortTail(editor, to, rect.bottom)) : notes.bottom;
    const origin = scroller.getBoundingClientRect();
    return {left: rect.left - origin.left, top: top - origin.top, bottom: bottom - origin.top, text: {top: rect.top - origin.top, bottom: rect.bottom - origin.top}};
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
function place(opened = false, shifted = false): void {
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
        setAway(false);
        emit("dock", null);
        put({...spot, ...size});
        return;
    }
    const layer = cardLayer.value;
    if (layer === null) return;
    const prose = editor.view.dom.getBoundingClientRect();
    const column = {left: prose.left - scroller.getBoundingClientRect().left, width: prose.width};
    if (props.docked) {
        const span = dockSpan(column, area);
        layer.style.width = `${String(span.width)}px`;
        layer.style.maxHeight = `${String(dockRoom(area))}px`;
        const height = layer.offsetHeight;
        const top = dockTop(area, height);
        placed = {anchor, area, height, scrollTop: scroller.scrollTop};
        setAway(outOfSight(anchor.text, dockClear(area, height)));
        // 仅存在显式圈选或处于对照态时在刚打开时滚入目标；空态/续写/对话刚展开绝不擅自拉动正文滚动条。
        const hasExplicitTarget = props.target !== null && (props.target.from !== props.target.to || props.reviewing);
        if (opened && hasExplicitTarget) bringIn();
        // 高度变了时底边不动、往上长；底下多出、少了一条时滑过去。
        frame.value.toggleAttribute("data-gliding", shifted);
        emit("dock", {...span, top, height, areaHeight: area.height});
        put({...span, top, height});
        return;
    }
    emit("dock", null);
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
    const span = cardSpan(anchor, column, area);
    // 先按最后的宽度量高度：框还在变宽，照它此刻的宽度折行会量错。
    layer.style.width = `${String(span.width)}px`;
    layer.style.maxHeight = `${String(cardRoom(anchor, area, side.value))}px`;
    const height = layer.offsetHeight;
    placed = {anchor, area, height, scrollTop: scroller.scrollTop};
    setAway(outOfSight(anchor.text, area));
    // 稿子多出一行时框跟着往下让，走一小段过渡；滚动时不走（`onScroll` 撤掉）。
    frame.value.toggleAttribute("data-gliding", !opened);
    put({...span, top: cardTop(anchor, area, side.value, height), height});
}
/** 那一段此刻在哪：上次量到的，加上之后滚过的。 */
function anchorNow(scroller: HTMLElement, at: NonNullable<typeof placed>): Measured {
    const by = scroller.scrollTop - at.scrollTop;
    const {left, top, bottom, text} = at.anchor;
    return {left, top: top - by, bottom: bottom - by, text: {top: text.top - by, bottom: text.bottom - by}};
}
/** 跟着那一段走，露着一点时停在稿面边缘，不跟出去：收下、退回一直够得着。 */
function onScroll(): void {
    const {scroller} = props;
    if (placed === null || scroller === null || frame.value === null) {
        place();
        return;
    }
    const anchor = anchorNow(scroller, placed);
    if (props.docked) {
        setAway(outOfSight(anchor.text, dockClear(placed.area, placed.height)));
        return;
    }
    setAway(outOfSight(anchor.text, placed.area));
    const top = cardTop(anchor, placed.area, side.value, placed.height);
    if (waiting?.box != null) waiting.box = {...waiting.box, top};
    frame.value.removeAttribute("data-gliding");
    frame.value.toggleAttribute("data-morphing", performance.now() < morphingUntil);
    frame.value.style.top = `${String(top)}px`;
}
function setAway(now: boolean): void {
    if (away.value === now) return;
    away.value = now;
    emit("away", now);
}
function scrollBy(scroller: HTMLElement, by: number): void {
    const smooth = frame.value !== null && motionMs(frame.value, "--motion-move") > 0;
    scroller.scrollTo({top: scroller.scrollTop + by, behavior: smooth ? "smooth" : "auto"});
}
/**
 * 那一段看不见时滚回来，返回滚了没有。等着收或退时看的是画出来的改动：续写的稿全滚走了、长长一处里改到的那几行滚走了，光标那一段、没改的几行还露着
 * 也不算看得见；被改写框盖住的也不算。现量，不用上次摆好时的数：收下、退回之前靠它把关。窗口矮得怎么滚都露不出来时返回 false，不把作者困住。
 */
function reveal(): boolean {
    const {editor, scroller} = props;
    if (placed === null || editor === null || scroller === null || frame.value === null || scroller.clientHeight === 0) return false;
    const origin = scroller.getBoundingClientRect().top;
    const anchor = anchorOf(editor, scroller);
    const changes = props.reviewing ? changesOf(editor).map((box) => ({top: box.top - origin, bottom: box.bottom - origin})) : [];
    const clear = props.docked ? dockClear(placed.area, placed.height) : placed.area;
    const card = frame.value.getBoundingClientRect();
    const gaps = props.docked || !props.reviewing || away.value ? [{top: 0, bottom: clear.height}] : [{top: 0, bottom: card.top - origin}, {top: card.bottom - origin, bottom: clear.height}];
    if (inSight(changes.length > 0 ? changes : [anchor.text], gaps)) return false;
    // 浮在旁边时停在稿面上部三分之一：下面留得出改写框。
    const third = Math.round(clear.height / 3);
    const rows = rowsToShow(anchor, changes, props.docked ? clear.height : third);
    const by = props.docked ? scrollToShow(rows, clear) : Math.round(rows.top - third);
    const to = Math.max(0, Math.min(scroller.scrollTop + by, scroller.scrollHeight - scroller.clientHeight));
    if (Math.abs(to - scroller.scrollTop) < 1) return false;
    if (props.docked) emit("reveal", scroller.scrollTop);
    scrollBy(scroller, by);
    return true;
}
/** 停在底部时换到另一处：没露全就把它滚到框上面。 */
function bringIn(): void {
    const {editor, scroller} = props;
    if (placed === null || editor === null || scroller === null) return;
    const origin = scroller.getBoundingClientRect().top;
    const clear = dockClear(placed.area, placed.height);
    const changes = props.reviewing ? changesOf(editor).map((box) => ({top: box.top - origin, bottom: box.bottom - origin})) : [];
    const by = scrollToShow(rowsToShow(anchorNow(scroller, placed), changes, clear.height), clear);
    if (by === 0) return;
    emit("reveal", scroller.scrollTop);
    scrollBy(scroller, by);
}
/** 稿子正写到 `bottom`（视口坐标）：这一行被框或底缘挡住时要往下滚多少。 */
function hiddenBelow(bottom: number): number {
    const {scroller} = props;
    if (placed === null || scroller === null || (away.value && !props.docked)) return 0;
    return scrollForCaret(bottom - scroller.getBoundingClientRect().top, placed.area, props.docked ? "docked" : side.value, placed.height);
}
/** 示意多久。 */
const NUDGE_MS = 420;
const nudged = ref(false);
let nudging: ReturnType<typeof setTimeout> | null = null;
/** 作者往正在改的原文里打字，打不进去：框朝那一段让一下、描边亮一下，说明这里在等着定。滚开了就先滚回来。接着打字时亮着，不一下一下地重来。 */
function nudge(): void {
    reveal();
    nudged.value = true;
    if (nudging !== null) clearTimeout(nudging);
    nudging = setTimeout(() => {
        nudged.value = false;
    }, NUDGE_MS);
}
/** 换到另一处以后调：重新量那一处在哪，再露出来。`settle` 是刚在它末尾写完：比露出来的还高时留在末尾，不跳回开头。 */
function follow(settle = false): void {
    place();
    if (settle && placed !== null && props.scroller !== null) {
        const {height} = dockClear(placed.area, placed.height);
        if (placed.anchor.bottom - placed.anchor.top > height - EDGE) {
            if (placed.anchor.bottom > height) scrollBy(props.scroller, placed.anchor.bottom - height);
            return;
        }
    }
    bringIn();
}
/** 浮层此刻的那一块，没画时为 null；别的浮层据此避开它。 */
const element = (): HTMLElement | null => frame.value;
defineExpose({reveal, follow, hiddenBelow, nudge, element});

watch(() => [props.mode, `${props.face}:${String(props.docked)}`, props.opened] as const, ([mode, , opened], before) => {
    if (mode === null) {
        cancelMorph();
        placed = null;
        setAway(false);
        emit("dock", null);
        return;
    }
    const was = before?.[0] ?? null;
    // 从没有到有、或从选区菜单点底边拉手直接落到底部时，不从选区那头滑过来。
    if (was !== null && (was === "card" || !props.docked) && frame.value !== null) startMorph(frame.value);
    else cancelMorph();
    place(mode === "card" && (was !== "card" || before?.[2] !== opened));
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
    if (nudging !== null) clearTimeout(nudging);
    cancelMorph();
    observer?.disconnect();
});

const FOCUSABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
/** 按下菜单、按钮不夺正文（或输入框）的焦点。 */
function onMousedown(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest(FOCUSABLE) !== null) return;
    event.preventDefault();
}

/** 仅单处浮条贴着的那一段滚出视野时，继续打字才把正文滚回来；停底轻舱打字绝不滚正文。 */
function onInput(): void {
    if (!props.docked && away.value) reveal();
}
</script>

<template>
    <div ref="clip" class="markdown-float-clip">
        <Transition name="markdown-float">
            <div v-if="props.mode !== null" ref="frame" class="markdown-float" :data-mode="props.mode" :data-side="props.docked && props.mode === 'card' ? 'docked' : side" :data-away="props.mode === 'card' && !props.docked && away ? '' : undefined" :data-nudged="nudged ? '' : undefined" data-markdown-float @mousedown="onMousedown" @input="onInput">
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
    overflow: clip;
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

.markdown-float[data-side="docked"] {
    transform-origin: center bottom;
}

/* 乙·暖陶宣纸轻舱外壳：亮态清朗暖米纸 + 暖棕柔边影；暗态暖陶抬升面 + 柔和赤陶微边 */
.markdown-float[data-mode="card"] {
    border: 1px solid color-mix(in srgb, var(--shadow-color) 16%, transparent);
    border-radius: var(--radius-dialog);
    background-color: color-mix(in srgb, color-mix(in srgb, var(--bg-panel) 84%, var(--bg-subtle)) 94%, transparent);
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--bg-input) 92%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 8%, transparent),
        0 14px 32px -6px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 28px 54px -14px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

:root[data-nb-appearance="dark"] .markdown-float[data-mode="card"] {
    border-color: color-mix(in srgb, var(--status-danger) 16%, color-mix(in srgb, var(--text-main) 10%, transparent));
    background-color: color-mix(in srgb, color-mix(in srgb, var(--bg-input) 95%, var(--status-danger) 5%) 93%, transparent);
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 10%, transparent),
        0 4px 12px -2px color-mix(in srgb, var(--shadow-color) 46%, transparent),
        0 18px 40px -8px color-mix(in srgb, var(--shadow-color) 58%, transparent);
}

/* 那一段滚出去了：框藏着，焦点还留在里面，接着打字就滚回来。 */
.markdown-float[data-away] {
    opacity: 0;
    pointer-events: none;
}

.markdown-float[data-mode="card"]:focus-within {
    border-color: color-mix(in srgb, var(--status-danger) 34%, var(--border-color));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--bg-input) 92%, transparent),
        0 0 0 3px color-mix(in srgb, var(--status-danger) 7%, transparent),
        0 14px 32px -6px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

:root[data-nb-appearance="dark"] .markdown-float[data-mode="card"]:focus-within {
    border-color: color-mix(in srgb, var(--status-danger) 40%, var(--border-color));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 10%, transparent),
        0 0 0 3px color-mix(in srgb, var(--status-danger) 11%, transparent),
        0 18px 40px -8px color-mix(in srgb, var(--shadow-color) 58%, transparent);
}

.markdown-float[data-mode="card"]:has(.is-streaming) {
    border-color: color-mix(in srgb, var(--status-info) 36%, var(--border-color));
}

/* 减弱动效时动画时长是零，只剩描边亮着。 */
.markdown-float[data-mode="card"][data-nudged] {
    animation: markdown-float-nudge var(--motion-enter) var(--ease-layout);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent-main) 62%, transparent), var(--shadow-float);
}

.markdown-float[data-side="above"] {
    --markdown-float-nudge: 4px;
}

@keyframes markdown-float-nudge {
    40% {
        transform: translateY(var(--markdown-float-nudge, -4px));
    }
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
    transition: box-shadow var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.markdown-float[data-gliding]:not([data-morphing]) {
    transition: box-shadow var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout), top var(--motion-base) var(--ease-layout);
}

.markdown-float.markdown-float-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
    will-change: transform, opacity;
}

.markdown-float.markdown-float-leave-active {
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-dialog-leave), transform var(--motion-fast) var(--ease-dialog-leave);
    will-change: transform, opacity;
}

.markdown-float-enter-from,
.markdown-float-leave-to {
    opacity: 0;
    transform: translateY(4px) scale(0.96);
}

.markdown-float[data-side="docked"].markdown-float-enter-active {
    transition:
        opacity var(--motion-base) var(--ease-layout) calc(var(--motion-move) * 0.14),
        transform var(--motion-move) var(--ease-layout) calc(var(--motion-move) * 0.14);
    will-change: transform, opacity;
}

.markdown-float[data-side="docked"].markdown-float-leave-active {
    pointer-events: none;
    transition:
        opacity var(--motion-base) var(--ease-dialog-leave),
        transform var(--motion-base) var(--ease-dialog-leave);
    will-change: transform, opacity;
}

.markdown-float[data-side="docked"].markdown-float-enter-from {
    opacity: 0;
    transform: translateY(10px) scale(0.97);
}

.markdown-float[data-side="docked"].markdown-float-leave-to {
    opacity: 0;
    transform: translateY(8px) scale(0.97);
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
    .markdown-float-leave-to,
    .markdown-float[data-side="docked"].markdown-float-enter-from,
    .markdown-float[data-side="docked"].markdown-float-leave-to {
        transform: none;
    }
}
</style>
