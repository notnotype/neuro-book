<script setup lang="ts">
/** 稿纸左边的拍标（同名 .md）。 */
import type {Editor} from "@tiptap/core";
import {onBeforeUnmount, onMounted, shallowRef, watch} from "vue";

import type {InlineBeat} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {beatMarks, orderLabel} from "./beat-marks";

const props = defineProps<{
    editor: Editor;
    beats: readonly InlineBeat[];
    /** 标签按它定位：紧跟在正文后面、与文字同宽、不占高度的元素。 */
    origin: HTMLElement;
    /** 稿纸滚动的容器：它的左边到文字之间是能写标签的地方。 */
    scroller: HTMLElement;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

/** 标签离文字多远：块按钮（`MarkdownBlockGutter`）排在这中间。 */
const GAP = 56;
const EDGE = 16;
const WIDTH_MAX = 148;
/** 剩的地方写不下几个字时整列不画。 */
const WIDTH_MIN = 96;

interface Label {
    readonly key: string;
    readonly top: number;
    readonly text: string;
    readonly title: string;
}
const labels = shallowRef<readonly Label[]>([]);
const width = shallowRef(0);

let frame: number | null = null;
function layout(): void {
    frame = null;
    const {editor, origin, scroller} = props;
    if (editor.isDestroyed) return;
    const base = origin.getBoundingClientRect();
    const room = base.left - scroller.getBoundingClientRect().left - GAP - EDGE;
    width.value = Math.min(WIDTH_MAX, room);
    if (room < WIDTH_MIN) {
        labels.value = [];
        return;
    }
    labels.value = beatMarks(editor.state.doc, props.beats).flatMap(({pos, beats}): Label[] => {
        const block = editor.view.nodeDOM(pos);
        if (!(block instanceof HTMLElement)) return [];
        const order = orderLabel(beats.map((beat) => beat.order), text("ai.orderSeparator"));
        return [{
            key: beats[0]!.id,
            top: block.getBoundingClientRect().top - base.top,
            text: text("ai.beatMark", {order, text: beats[0]!.text}),
            title: beats.map((beat) => text("ai.beatMark", {order: beat.order, text: beat.text})).join("\n"),
        }];
    });
}
/** 一帧至多量一次：打字、改稿逐字出来时每次事务都要重排。 */
function schedule(): void {
    frame ??= requestAnimationFrame(layout);
}

let observer: ResizeObserver | null = null;
let release: (() => void) | null = null;
onMounted(() => {
    watch(() => [props.editor, props.scroller, props.origin] as const, ([editor, scroller]) => {
        release?.();
        editor.on("update", schedule);
        observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
        // 正文的高度变了（折行、改稿展开、图片载入）与编辑区变宽变窄都要重量。
        observer?.observe(editor.view.dom);
        observer?.observe(scroller);
        release = () => {
            editor.off("update", schedule);
            observer?.disconnect();
        };
        schedule();
    }, {immediate: true});
    watch(() => props.beats, schedule);
});
onBeforeUnmount(() => {
    release?.();
    if (frame !== null) cancelAnimationFrame(frame);
});
</script>

<template>
    <div class="markdown-ai-beats" :style="{'--beat-gap': `${GAP}px`, '--beat-width': `${width}px`}" data-inline-ai-beats>
        <span v-for="label in labels" :key="label.key" class="markdown-ai-beats__mark" :style="{top: `${label.top}px`}" :title="label.title" data-inline-ai-beat-mark>{{ label.text }}</span>
    </div>
</template>

<style scoped>
.markdown-ai-beats {
    position: absolute;
    top: 0;
    left: 0;
}

.markdown-ai-beats__mark {
    position: absolute;
    right: var(--beat-gap);
    overflow: hidden;
    width: max-content;
    max-width: var(--beat-width);
    padding-top: 0.6em;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    line-height: 1.45;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: default;
    user-select: none;
}
</style>
