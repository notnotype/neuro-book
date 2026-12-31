<script setup lang="ts">
/** 接着写时浮在正文上的新稿（同名 .md）。 */
import {DRAFT_ATOM} from "@notnotype/nb-markdown/editor";
import type {InlineDraftPart} from "@notnotype/nb-markdown/editor";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {h, nextTick, useTemplateRef, watch} from "vue";
import type {FunctionalComponent, VNode} from "vue";

const props = defineProps<{
    streaming: boolean;
    /** 要画的稿，一段一项（`InlineDraftView.lines`）。 */
    lines: ReadonlyArray<readonly InlineDraftPart[]>;
    /** 稿里的段落收下以后算正文：段首空两格开着时，这里也照样空（`InlineDraftView.prose`）。 */
    prose: boolean;
    /** 此刻是第几版，从 1 起。 */
    version: number;
}>();

const ink = (part: InlineDraftPart, piece: string): VNode | string => {
    const body = part.strong ? h("strong", piece) : piece;
    return part.emphasis ? h("em", [body]) : body;
};
/** 一截字：心声用楷体；图片、表情这类放不进来的画一个小图标占位。 */
const Pieces: FunctionalComponent<{parts: readonly InlineDraftPart[]}> = ({parts}) => parts.flatMap((part) => part.text.split(DRAFT_ATOM).flatMap((piece, index) => [
    ...(index === 0 ? [] : [h("span", {class: "markdown-ai-review__atom i-lucide-image", "aria-hidden": "true"})]),
    ...(piece === "" ? [] : [ink(part, piece)]),
]));
Pieces.props = ["parts"];

const paper = useTemplateRef<HTMLElement>("paper");
/** 边写边往下跟；作者往回滚去看前面写的就不跟，滚回底再接着跟。 */
let following = true;
function onPaperScroll(): void {
    const element = paper.value;
    if (element !== null && props.streaming) following = element.scrollTop + element.clientHeight >= element.scrollHeight - 8;
}
watch(() => props.lines, async () => {
    if (!props.streaming || !following) return;
    await nextTick();
    if (paper.value !== null) paper.value.scrollTop = paper.value.scrollHeight;
});
watch(() => [props.streaming, props.version] as const, async ([streaming], [before]) => {
    following = true;
    await nextTick();
    if (paper.value === null) return;
    if (!streaming) paper.value.scrollTop = 0;
    // 写完时字已经都在了，不再淡入一遍。
    if (streaming === before) playContentEnter(paper.value);
});
</script>

<template>
    <div ref="paper" class="markdown-ai-review" :data-prose="props.prose ? '' : undefined" data-inline-ai-draft @scroll.passive="onPaperScroll">
        <p v-for="(line, at) in props.lines" :key="at">
            <Pieces :parts="line" />
            <span v-if="props.streaming && at === props.lines.length - 1" class="markdown-ai-review__caret" aria-hidden="true" />
        </p>
        <p v-if="props.streaming && props.lines.length === 0"><span class="markdown-ai-review__caret" aria-hidden="true" /></p>
    </div>
</template>

<style scoped>
/* 稿子用正文的字体：读起来和写进去以后一样。压不下时只有它在里面滚，下面的按钮一直在。 */
.markdown-ai-review {
    flex: 0 1 auto;
    min-height: 48px;
    max-height: 230px;
    overflow-y: auto;
    padding: 14px 16px 8px;
    color: var(--text-main);
    font-family: var(--markdown-paper-font, var(--font-display));
    font-size: 16.5px;
    line-height: 1.92;
    overflow-wrap: anywhere;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-review p {
    margin: 0;
    white-space: pre-wrap;
}

/* 开关在控件根上（`MarkdownControl.vue`）：稿和收下以后一个样。 */
:global(.markdown-control-root[data-first-line-indent] .markdown-ai-review[data-prose] p) {
    text-indent: 2em;
}

.markdown-ai-review p + p {
    margin-top: 0.4em;
}

.markdown-ai-review :deep(em) {
    font-family: var(--font-emphasis, KaiTi, STKaiti, "楷体", "Kaiti SC", "Noto Serif SC", serif);
    font-style: normal;
}

.markdown-ai-review :deep(.markdown-ai-review__atom) {
    display: inline-block;
    width: 1em;
    height: 1em;
    margin-inline: 2px;
    color: var(--text-muted);
    vertical-align: -0.12em;
}

.markdown-ai-review__caret {
    display: inline-block;
    width: 2px;
    height: 1.05em;
    margin-inline-start: 2px;
    background: var(--accent-main);
    vertical-align: -0.15em;
}
</style>
