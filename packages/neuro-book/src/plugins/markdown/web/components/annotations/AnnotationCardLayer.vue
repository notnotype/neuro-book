<script setup lang="ts">
/** 把小卡片摆到正文上（同名 .md）：量词、稿纸与正在写的那一行，按设置放在词旁边或稿纸一侧，正文滚动时跟着走。 */
import type {Editor} from "@tiptap/core";
import {nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import type {AnnotationCardItem} from "../../../shared/annotations";
import {onTheWay, placeCard} from "../../parts/annotations/card-place";
import type {Box, CardPlace, PlacedCard} from "../../parts/annotations/card-place";
import type {HoverCard} from "../../parts/annotations/hover-card";
import {noteSize, noteTop} from "../../parts/annotations/note-layout";
import {blockAt, linesOf, union} from "../../parts/annotations/text-lines";
import AnnotationCard from "./AnnotationCard.vue";

const props = defineProps<{
    hover: HoverCard;
    editor: Editor | null;
    /** 正文的滚动容器；卡片摆在和它同级的定位祖先里。 */
    scroller: HTMLElement | null;
    place: CardPlace;
}>();
const emit = defineEmits<{execute: [command: string, args?: Record<string, unknown>]}>();

const layer = ref<HTMLElement | null>(null);
const card = ref<HTMLElement | null>(null);
const at = shallowRef<PlacedCard | null>(null);

/** 从小字上打开的卡片总是挨着小字，不照名字那种放到稿纸一侧；连小字一起让开：摆在下面时从小字的底下起。 */
function withNote(editor: Editor, line: Box, note: boolean): Box {
    if (!note) return line;
    const {fontSize, lineHeight} = getComputedStyle(editor.view.dom);
    const metrics = {fontSize: Number.parseFloat(fontSize), lineHeight: Number.parseFloat(lineHeight)};
    return {...line, bottom: Math.max(line.bottom, (line.top + line.bottom) / 2 + noteTop(metrics.fontSize) + (noteSize(metrics)?.line ?? 0))};
}

/** 这一行上有注音时连读音一起算：卡片在上面时从最高的读音顶上让开，不只看这个词自己的。 */
function withReadings(editor: Editor, pos: number, line: Box): Box {
    const block = blockAt(editor, pos);
    const readings = (block instanceof Element ? [...block.querySelectorAll(".nb-ruby-text")] : []).map((item) => item.getBoundingClientRect()).filter((rect) => rect.height > 0 && rect.bottom > line.top - 4 && rect.top < line.bottom - 4);
    return readings.length === 0 ? line : {...line, top: Math.min(line.top, ...readings.map(({top}) => top))};
}

function measure(): void {
    const shown = props.hover.shown.value;
    const {editor, scroller} = props;
    if (shown === null || editor === null || scroller === null || card.value === null || layer.value === null) return;
    const lines = linesOf(editor, shown.target.from, shown.target.to);
    const outer = scroller.getBoundingClientRect();
    const reserved = Number.parseFloat(getComputedStyle(scroller).paddingInlineEnd) || 0;
    const area: Box = {top: outer.top, bottom: outer.top + scroller.clientHeight, left: outer.left, right: outer.left + scroller.clientWidth - reserved};
    const first = lines[0];
    const last = lines.at(-1);
    // 词滚出去了：卡片没有可挨着的地方。
    if (first === undefined || last === undefined || last.bottom <= area.top || first.top >= area.bottom) return props.hover.close();
    const {head} = editor.state.selection;
    const caretLine = withReadings(editor, head, editor.view.coordsAtPos(head));
    const caret = caretLine.bottom > area.top && caretLine.top < area.bottom ? caretLine : null;
    const placed = placeCard({area, column: editor.view.dom.getBoundingClientRect(), first: withReadings(editor, shown.target.from, first), last: withNote(editor, last, shown.target.note), caret}, {width: card.value.offsetWidth, height: card.value.offsetHeight}, shown.target.note ? "beside" : props.place);
    if (placed === null) return props.hover.close();
    const origin = layer.value.getBoundingClientRect();
    at.value = {...placed, x: placed.x - origin.left, y: placed.y - origin.top};
}

defineExpose({
    /** 指针在词与卡片之间。 */
    onTheWay: (point: {readonly x: number; readonly y: number}): boolean => {
        const shown = props.hover.shown.value;
        if (shown === null || props.editor === null || card.value === null) return false;
        const lines = linesOf(props.editor, shown.target.from, shown.target.to);
        const last = lines.at(-1);
        return last !== undefined && onTheWay(point, union([...lines, withNote(props.editor, last, shown.target.note)]), card.value.getBoundingClientRect());
    },
});

// 内容换了高度也变：读到以后重新量一次。
watch(() => props.hover.shown.value, async (shown, before) => {
    if (shown === null || shown.target !== before?.target) at.value = null;
    if (shown === null) return;
    await nextTick();
    measure();
});
watch(() => props.scroller, (box, _before, onCleanup) => {
    if (box === null) return;
    const listeners = new AbortController();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    box.addEventListener("scroll", measure, {passive: true, signal: listeners.signal});
    onCleanup(() => {
        listeners.abort();
        observer.disconnect();
    });
}, {immediate: true});
onBeforeUnmount(() => props.hover.close());

function open(target: NonNullable<AnnotationCardItem["open"]>): void {
    props.hover.close();
    emit("execute", target.command, target.args as Record<string, unknown> | undefined);
}
function onFocusOut(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || card.value?.contains(event.relatedTarget) !== true) props.hover.leave();
}
</script>

<template>
    <div ref="layer" class="annotation-card-layer">
        <Transition name="annotation-card">
            <div v-if="props.hover.shown.value !== null" ref="card" :key="`${props.hover.shown.value.target.kind.id}:${props.hover.shown.value.target.from}`" class="annotation-card-layer__card" :data-placed="at?.side" :style="at === null ? {visibility: 'hidden'} : {left: `${at.x}px`, top: `${at.y}px`}" @pointerenter="props.hover.stay()" @pointerleave="props.hover.leave()" @focusin="props.hover.stay()" @focusout="onFocusOut">
                <AnnotationCard :title="props.hover.shown.value.target.text" :tone="props.hover.shown.value.target.tone" :state="props.hover.shown.value.state" :card="props.hover.shown.value.card" @open="open" @retry="props.hover.retry()" />
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.annotation-card-layer {
    position: absolute;
    inset: 0;
    z-index: 12;
    overflow: hidden;
    pointer-events: none;
}
.annotation-card-layer__card {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: auto;
}
.annotation-card-enter-active { transition: opacity 120ms var(--ease-layout), transform 120ms var(--ease-layout); }
.annotation-card-leave-active { transition: opacity 80ms var(--ease-layout); pointer-events: none; }
.annotation-card-enter-from { opacity: 0; transform: translateY(2px); }
.annotation-card-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
    .annotation-card-enter-active,
    .annotation-card-leave-active { transition: none; }
}
</style>
