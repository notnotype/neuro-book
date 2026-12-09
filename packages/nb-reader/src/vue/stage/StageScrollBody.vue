<script setup lang="ts">
/**
 * 连续滚动模式的正文体：一张长纸，里面是章扉、整章块列表、作者的话、上下章按钮与宿主的章末插槽。
 * 加载中时同一个容器里画骨架。滚动容器的元素经 `el` 暴露，滚动位置与跳转由舞台的 `useStageScroll` 管。
 */
import {Button} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import type {FolioStyle} from "../../prefs";
import type {ReaderBlock} from "../../source";
import {useReaderText} from "../text";
import type {ReaderChapterMeta} from "../types";
import StageAuthorNote from "./StageAuthorNote.vue";
import StageBlockList from "./StageBlockList.vue";
import StageFolio from "./StageFolio.vue";
import StagePaper from "./StagePaper.vue";
import StageSkeleton from "./StageSkeleton.vue";
import type {StageBlockView} from "./types";

defineProps<{
    readonly chapter: ReaderChapterMeta | null;
    readonly blocks: readonly ReaderBlock[];
    readonly folioStyle: FolioStyle;
    readonly view: StageBlockView;
    readonly isMobile: boolean;
    readonly loading: boolean;
    /** 切章时递增，纸面按它重新挂载并淡入。 */
    readonly transitionKey: number;
}>();

const emit = defineEmits<{
    (event: "scroll"): void;
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "prev-chapter"): void;
    (event: "next-chapter"): void;
}>();

defineSlots<{
    /** 章末导航下方的区域，宿主放章评列表。 */
    "chapter-end"?: () => unknown;
}>();

const {t} = useReaderText();
const el = ref<HTMLElement | null>(null);

defineExpose({el});
</script>

<template>
    <div
        ref="el"
        class="nbr-scroll-body"
        :role="loading ? 'status' : undefined"
        :aria-busy="loading || undefined"
        aria-live="polite"
        :data-reader-state="loading ? 'loading' : undefined"
        :data-reader-scroll-body="loading ? undefined : ''"
        data-reader-prose-surface
        @scroll.passive="emit('scroll')"
    >
        <div class="nbr-paper-shell" :class="{'nbr-paper-shell--mobile': isMobile}" data-reader-prose-surface>
            <StagePaper v-if="loading || chapter === null" variant="scroll" :is-mobile="isMobile">
                <div class="nbr-track"><StageSkeleton /></div>
            </StagePaper>
            <Transition v-else name="nbr-chapter-fade" mode="out-in">
                <StagePaper :key="`${chapter.id}-${transitionKey}`" variant="scroll" :is-mobile="isMobile">
                    <div class="nbr-track" data-reader-track data-reader-prose data-reader-prose-surface>
                        <StageFolio :chapter="chapter" :folio-style="folioStyle" :is-mobile="isMobile" variant="full" />
                        <StageBlockList :blocks="blocks" :view="view" @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)" />
                        <StageAuthorNote v-if="chapter.authorNote" :note="chapter.authorNote" variant="scroll" :is-mobile="isMobile" />
                        <nav class="nbr-chapter-nav" :class="{'nbr-chapter-nav--mobile': isMobile}" :aria-label="t('stage.chapterNav')" data-reader-interactive>
                            <Button variant="secondary" size="md" icon-class="i-lucide-arrow-left" :disabled="!chapter.prevChapterId" data-reader-nav="prev-chapter" @click="emit('prev-chapter')">
                                {{ t("common.prevChapter") }}
                            </Button>
                            <Button variant="secondary" size="md" :disabled="!chapter.nextChapterId" data-reader-nav="next-chapter" @click="emit('next-chapter')">
                                {{ t("common.nextChapter") }}
                                <span class="i-lucide-arrow-right nbr-trailing-icon" aria-hidden="true" />
                            </Button>
                        </nav>
                        <div v-if="$slots['chapter-end']" class="nbr-chapter-end" :class="{'nbr-chapter-end--mobile': isMobile}" data-reader-interactive>
                            <slot name="chapter-end" />
                        </div>
                    </div>
                </StagePaper>
            </Transition>
        </div>
    </div>
</template>

<style scoped>
.nbr-scroll-body {
    flex: 1 1 0;
    width: 100%;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    scroll-padding-top: calc(var(--nbr-bar-h, 52px) + env(safe-area-inset-top) + 12px);
    scroll-padding-bottom: calc(64px + env(safe-area-inset-bottom) + 12px);
}

.nbr-paper-shell {
    box-sizing: border-box;
    display: flex;
    justify-content: center;
    width: 100%;
    padding: 28px var(--space-6) 64px;
}

.nbr-paper-shell--mobile {
    padding: 0;
}

.nbr-track {
    width: min(var(--nbr-measure), 100%);
    margin: 0 auto;
}

.nbr-chapter-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    margin: var(--space-8) var(--nbr-gutter-w) 0 0;
    padding-top: var(--space-7);
    border-top: var(--border-w) solid var(--page-rule);
    user-select: none;
}

.nbr-chapter-end {
    margin: var(--space-8) var(--nbr-gutter-w) 0 0;
    padding-top: var(--space-7);
    border-top: var(--border-w) solid var(--page-rule);
}

.nbr-chapter-nav--mobile,
.nbr-chapter-end--mobile {
    margin-right: 0;
}

.nbr-trailing-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

/* 切章只动透明度：整张纸换内容，位移会让归顶与淡入互相打架。 */
.nbr-chapter-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.nbr-chapter-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-chapter-fade-enter-from,
.nbr-chapter-fade-leave-to {
    opacity: 0;
}
</style>
