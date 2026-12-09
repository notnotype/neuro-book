<script setup lang="ts">
/**
 * 一组块的列表：块 HTML 加右侧固定宽度的段评气泡轨道。滚动、单页、对开三处共用。
 *
 * 气泡轨道始终占宽：关掉段评或没有评论能力时只是隐藏，正文列不因此变宽或变窄，分页量出的块高也就不用重算。
 */
import {Button} from "@notnotype/nb-ui/components";

import {getBlockSpacingPx} from "../../pagination";
import type {ReaderBlock} from "../../source";
import ReaderBlockHtml from "../ReaderBlockHtml.vue";
import {useReaderText} from "../text";
import type {StageBlockView} from "./types";

const props = defineProps<{
    readonly blocks: readonly ReaderBlock[];
    readonly view: StageBlockView;
}>();

const emit = defineEmits<{
    (event: "open-paragraph-comments", paragraphKey: string): void;
}>();

const {t} = useReaderText();

function gapStyle(index: number): Record<string, string> {
    if (index === 0) return {};
    const px = getBlockSpacingPx(props.blocks[index - 1]!.blockType, props.blocks[index]!.blockType, props.view.fontSize, props.view.paraSpacing);
    return {marginTop: `${px}px`};
}

/** 宿主没给评论数（没有评论能力）时不画气泡；可评论的块都有段落键，没有键的块（分隔线等）不可评论。 */
function hasBubble(block: ReaderBlock): boolean {
    return props.view.commentCounts !== null && block.commentable && block.paragraphKey !== null;
}

function countOf(block: ReaderBlock): number {
    if (props.view.commentCounts === null || block.paragraphKey === null) return 0;
    return props.view.commentCounts[block.paragraphKey] ?? 0;
}
</script>

<template>
    <div class="nbr-blocks" data-reader-blocks>
        <div
            v-for="(block, index) in blocks"
            :key="`${block.blockIndex}-${block.paragraphKey ?? block.blockType}`"
            class="nbr-block-row"
            :class="{'is-active': block.paragraphKey !== null && view.activeParagraphKey === block.paragraphKey}"
            :style="gapStyle(index)"
            :data-block-index="block.blockIndex"
            :data-block-type="block.blockType"
            :data-paragraph-key="block.paragraphKey ?? undefined"
            :data-commentable="String(block.commentable)"
        >
            <div class="nbr-block-body" data-reader-block-body>
                <ReaderBlockHtml :html="block.renderedHtml" />
            </div>
            <div
                class="nbr-block-gutter"
                :class="{'has-count': countOf(block) > 0 && view.showBubbles, 'is-suppressed': !view.showBubbles}"
                :aria-hidden="!hasBubble(block) || !view.showBubbles || undefined"
            >
                <Button
                    v-if="hasBubble(block)"
                    variant="ghost"
                    size="sm"
                    focus-ring="inset"
                    class="nbr-bubble"
                    :tabindex="view.showBubbles ? 0 : -1"
                    :aria-label="countOf(block) > 0 ? t('stage.paragraphComments', {count: countOf(block)}) : t('stage.writeParagraphComment')"
                    data-reader-comment-bubble
                    :data-para-bubble="block.paragraphKey ?? undefined"
                    @click.stop="emit('open-paragraph-comments', block.paragraphKey!)"
                >
                    <span v-if="countOf(block) > 0" class="nbr-bubble__num">{{ countOf(block) }}</span>
                    <span v-else class="i-lucide-message-square-plus nbr-bubble__icon" aria-hidden="true" />
                </Button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.nbr-blocks {
    display: flex;
    flex-direction: column;
}

.nbr-block-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--nbr-gutter-w);
    align-items: start;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nbr-block-row.is-active {
    background-color: color-mix(in srgb, var(--bg-subtle) 72%, transparent);
}

.nbr-block-body {
    font-size: var(--nb-reader-font-size);
    max-width: 41em;
    min-width: 0;
}

.nbr-block-gutter {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-1);
    padding-left: var(--space-2);
    opacity: 0;
    user-select: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-block-gutter.has-count,
.nbr-block-row:hover .nbr-block-gutter,
.nbr-block-row:focus-within .nbr-block-gutter {
    opacity: 1;
}

/* 关闭段评显示时保持轨道宽度，不推动左侧正文。 */
.nbr-block-gutter.is-suppressed,
.nbr-block-row:hover .nbr-block-gutter.is-suppressed,
.nbr-block-row:focus-within .nbr-block-gutter.is-suppressed {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
}

.nbr-bubble {
    min-width: 28px;
    padding-inline: var(--space-2);
}

.nbr-bubble__num {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.nbr-bubble__icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}
</style>
