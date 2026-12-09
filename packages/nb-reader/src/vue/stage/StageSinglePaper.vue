<script setup lang="ts">
/** 单页分页的纸：页眉、当前页的一叶（章扉、块列表、末页的收尾区）。翻页时这一叶左右淡入淡出。 */
import type {FolioStyle} from "../../prefs";
import type {ReaderPageSheet} from "../../pagination";
import type {ReaderChapterMeta} from "../types";
import StageAuthorNote from "./StageAuthorNote.vue";
import StageBlockList from "./StageBlockList.vue";
import StageFolio from "./StageFolio.vue";
import StagePaper from "./StagePaper.vue";
import StageTailActions from "./StageTailActions.vue";
import type {StageBlockView} from "./types";

defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly sheet: ReaderPageSheet;
    readonly folioStyle: FolioStyle;
    readonly view: StageBlockView;
    readonly isMobile: boolean;
    readonly isAtLastPage: boolean;
    readonly chapterCommentCount: number;
    /** 翻页方向，决定过渡往哪边滑。 */
    readonly direction: "next" | "prev";
    /** 翻页序号：只在读者翻页或换章时加一，作过渡的 key；重排不加，所以字体加载完成后不会闪空白帧。 */
    readonly flipKey: number;
}>();

const emit = defineEmits<{
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();
</script>

<template>
    <StagePaper variant="single" :is-mobile="isMobile">
        <div v-if="!isMobile" class="nbr-running-head">{{ sheet.hasFolio ? chapter.volumeTitle : chapter.title }}</div>
        <Transition :name="direction === 'next' ? 'nbr-flip-next' : 'nbr-flip-prev'" mode="out-in">
            <div
                :key="`${chapter.id}-s-${flipKey}`"
                class="nbr-leaf-body"
                :class="{'is-scrollable': sheet.overflowScroll}"
                data-reader-leaf="single"
                :data-leaf-overflow="String(sheet.overflowScroll)"
            >
                <div class="nbr-track" data-reader-track data-reader-prose>
                    <StageFolio v-if="sheet.hasFolio" :chapter="chapter" :folio-style="folioStyle" :is-mobile="isMobile" variant="compact" />
                    <StageBlockList :blocks="sheet.items" :view="view" @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)" />
                    <div v-if="isAtLastPage" class="nbr-leaf-tail" data-reader-interactive>
                        <StageAuthorNote v-if="chapter.authorNote" :note="chapter.authorNote" variant="compact" :is-mobile="isMobile" />
                        <StageTailActions :chapter-comment-count="chapterCommentCount" :show-comments="view.commentCounts !== null" :has-next-chapter="chapter.nextChapterId !== null" @open-chapter-comments="emit('open-chapter-comments')" @next-chapter="emit('next-chapter')" />
                    </div>
                </div>
            </div>
        </Transition>
    </StagePaper>
</template>

<style scoped>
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

.nbr-track {
    width: min(var(--nbr-measure), 100%);
    margin: 0 auto;
}

.nbr-running-head {
    flex: none;
    width: min(var(--nbr-measure), 100%);
    height: 28px;
    margin: 0 auto var(--space-6);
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

.nbr-leaf-tail {
    margin-top: var(--space-6);
    padding-top: var(--space-5);
    border-top: var(--border-w) solid var(--page-rule);
}

/* 翻页过渡只动 transform 与 opacity。 */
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
