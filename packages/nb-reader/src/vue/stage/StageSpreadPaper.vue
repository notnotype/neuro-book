<script setup lang="ts">
/** 对开分页的纸：左右两叶并排，没有页的叶画“本章完”与收尾区（奇数页的末对在右叶，偶数页的章末对在左叶、右叶空白）。翻页时整对左右淡入淡出。 */
import type {FolioStyle} from "../../prefs";
import type {SpreadPair} from "../../pagination";
import type {ReaderChapterMeta} from "../types";
import StageBlockList from "./StageBlockList.vue";
import StageFolio from "./StageFolio.vue";
import StagePaper from "./StagePaper.vue";
import StageSpreadEnd from "./StageSpreadEnd.vue";
import type {StageBlockView} from "./types";

defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly pair: SpreadPair;
    readonly folioStyle: FolioStyle;
    readonly view: StageBlockView;
    readonly chapterCommentCount: number;
    readonly direction: "next" | "prev";
    /** 翻页序号，含义同单页。 */
    readonly flipKey: number;
}>();

const emit = defineEmits<{
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();
</script>

<template>
    <StagePaper variant="spread" :is-mobile="false">
        <Transition :name="direction === 'next' ? 'nbr-flip-next' : 'nbr-flip-prev'" mode="out-in">
            <div :key="`${chapter.id}-sp-${flipKey}`" class="nbr-spread-grid">
                <section class="nbr-leaf" data-reader-leaf="left" :data-leaf-overflow="String(Boolean(pair.left?.overflowScroll))">
                    <div class="nbr-running-head">{{ pair.left?.hasFolio ? chapter.volumeTitle : chapter.title }}</div>
                    <div v-if="pair.left" class="nbr-leaf-body" :class="{'is-scrollable': pair.left.overflowScroll}" data-reader-prose>
                        <StageFolio v-if="pair.left.hasFolio" :chapter="chapter" :folio-style="folioStyle" :is-mobile="false" variant="compact" />
                        <StageBlockList :blocks="pair.left.items" :view="view" @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)" />
                    </div>
                    <StageSpreadEnd v-else :chapter="chapter" :chapter-comment-count="chapterCommentCount" :show-comments="view.commentCounts !== null" @open-chapter-comments="emit('open-chapter-comments')" @next-chapter="emit('next-chapter')" />
                    <footer class="nbr-leaf-foot">{{ pair.left ? pair.left.pageNumber : "" }}</footer>
                </section>

                <section class="nbr-leaf nbr-leaf--right" data-reader-leaf="right" :data-leaf-overflow="String(Boolean(pair.right?.overflowScroll))" :data-leaf-blank="pair.left === null ? '' : undefined">
                    <div v-if="pair.left !== null" class="nbr-running-head">{{ chapter.title }}</div>
                    <div v-if="pair.right" class="nbr-leaf-body" :class="{'is-scrollable': pair.right.overflowScroll}" data-reader-prose>
                        <StageBlockList :blocks="pair.right.items" :view="view" @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)" />
                    </div>
                    <StageSpreadEnd v-else-if="pair.left !== null" :chapter="chapter" :chapter-comment-count="chapterCommentCount" :show-comments="view.commentCounts !== null" @open-chapter-comments="emit('open-chapter-comments')" @next-chapter="emit('next-chapter')" />
                    <div v-else class="nbr-leaf-body" />
                    <footer class="nbr-leaf-foot">{{ pair.right ? pair.right.pageNumber : "" }}</footer>
                </section>
            </div>
        </Transition>
    </StagePaper>
</template>

<style scoped>
.nbr-spread-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    height: 100%;
    min-height: 0;
}

.nbr-leaf {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 36px 40px 22px 48px;
}

.nbr-leaf--right {
    border-left: var(--border-w) solid var(--page-rule);
    padding: 36px 48px 22px 40px;
}

.nbr-leaf-body {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
}

.nbr-leaf-body.is-scrollable {
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
}

.nbr-running-head {
    flex: none;
    height: 28px;
    margin-bottom: var(--space-6);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    user-select: none;
}

.nbr-leaf-foot {
    flex: none;
    height: 22px;
    padding-top: var(--space-4);
    text-align: center;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    user-select: none;
}

.nbr-flip-next-enter-active,
.nbr-flip-prev-enter-active {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nbr-flip-next-leave-active,
.nbr-flip-prev-leave-active {
    transition:
        transform var(--motion-fast) var(--ease-dialog-leave),
        opacity var(--motion-fast) var(--ease-dialog-leave);
}

.nbr-flip-next-enter-from {
    opacity: 0;
    transform: translateX(16px);
}

.nbr-flip-next-leave-to {
    opacity: 0;
    transform: translateX(-16px);
}

.nbr-flip-prev-enter-from {
    opacity: 0;
    transform: translateX(-16px);
}

.nbr-flip-prev-leave-to {
    opacity: 0;
    transform: translateX(16px);
}

@media (prefers-reduced-motion: reduce) {
    .nbr-flip-next-enter-active,
    .nbr-flip-next-leave-active,
    .nbr-flip-prev-enter-active,
    .nbr-flip-prev-leave-active {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nbr-flip-next-enter-from,
    .nbr-flip-next-leave-to,
    .nbr-flip-prev-enter-from,
    .nbr-flip-prev-leave-to {
        transform: none;
    }
}
</style>
