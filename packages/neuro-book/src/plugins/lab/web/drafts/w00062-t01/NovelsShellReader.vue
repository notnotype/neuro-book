<script setup lang="ts">
/**
 * 沉浸式章节阅读器占位页（不带站点顶栏）。
 * 桌面端正文列固定在 720px（符合 680–760px 要求），稿纸卡片宽度 840px，消除旧版 450px 窄条问题。
 * 顶部保留轻量返回条，底部保留上一章 / 目录 / 下一章导航占位；阅读器正文工具后续单独重做。
 */
import {Button, Drawer, IconButton, Separator} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {formatWordCount, SAMPLE_READER_PARAGRAPHS, type SampleWork} from "./samples";

const props = defineProps<{
    work: SampleWork;
    chapterId: string;
}>();

const emit = defineEmits<{
    (event: "back"): void;
    (event: "select-chapter", chapterId: string): void;
}>();

const tocOpen = ref(false);

const chapterIndex = computed(() => {
    const idx = props.work.chapters.findIndex((ch) => ch.id === props.chapterId);
    return idx >= 0 ? idx : 0;
});

const currentChapter = computed(() => props.work.chapters[chapterIndex.value] ?? props.work.chapters[0]);
const prevChapter = computed(() => (chapterIndex.value > 0 ? props.work.chapters[chapterIndex.value - 1] : undefined));
const nextChapter = computed(() =>
    chapterIndex.value < props.work.chapters.length - 1 ? props.work.chapters[chapterIndex.value + 1] : undefined,
);

function pickChapter(id: string): void {
    tocOpen.value = false;
    emit("select-chapter", id);
}
</script>

<template>
    <div class="ns-reader" data-shell-page="reader">
        <div class="ns-reader__top select-none">
            <div class="ns-reader__top-inner">
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-arrow-left"
                    data-shell-action="reader-back"
                    @click="emit('back')"
                >
                    返回详情
                </Button>

                <span class="ns-reader__crumb">{{ props.work.title }}</span>

                <IconButton
                    icon-class="i-lucide-list"
                    size="sm"
                    aria-label="章节目录"
                    data-shell-action="reader-toc"
                    @click="tocOpen = true"
                />
            </div>
        </div>

        <main class="ns-reader__scroll">
            <article class="ns-reader__sheet" data-shell-reader-sheet>
                <div class="ns-reader__measure select-text" data-shell-reader-measure>
                    <header class="ns-reader__head">
                        <h1 class="ns-reader__title">{{ currentChapter?.title ?? "第一章" }}</h1>
                        <div class="ns-reader__meta tabular-nums">
                            <span>{{ props.work.authorName }}</span>
                            <span>{{ formatWordCount(currentChapter?.words ?? 3820) }}</span>
                            <span>{{ currentChapter?.updatedAt ?? props.work.updatedAt }}</span>
                        </div>
                    </header>

                    <Separator />

                    <div class="ns-reader__prose">
                        <p v-for="(para, index) in SAMPLE_READER_PARAGRAPHS" :key="index">{{ para }}</p>
                    </div>

                    <Separator />

                    <nav class="ns-reader__pager select-none" aria-label="章节翻页">
                        <Button
                            variant="secondary"
                            size="md"
                            icon-class="i-lucide-chevron-left"
                            :disabled="prevChapter === undefined"
                            :title="prevChapter === undefined ? '已是第一章' : prevChapter.title"
                            data-shell-action="reader-prev"
                            @click="prevChapter && emit('select-chapter', prevChapter.id)"
                        >
                            上一章
                        </Button>
                        <Button
                            variant="ghost"
                            size="md"
                            icon-class="i-lucide-list"
                            @click="tocOpen = true"
                        >
                            目录
                        </Button>
                        <Button
                            variant="secondary"
                            size="md"
                            :disabled="nextChapter === undefined"
                            :title="nextChapter === undefined ? '已是最新章' : nextChapter.title"
                            data-shell-action="reader-next"
                            @click="nextChapter && emit('select-chapter', nextChapter.id)"
                        >
                            <span>下一章</span>
                            <span class="i-lucide-chevron-right ns-reader__next-icon" aria-hidden="true" />
                        </Button>
                    </nav>
                </div>
            </article>
        </main>

        <Drawer
            :open="tocOpen"
            direction="left"
            :title="props.work.title"
            @update:open="tocOpen = $event"
        >
            <div class="ns-reader__toc-list">
                <Button
                    v-for="ch in props.work.chapters"
                    :key="ch.id"
                    :variant="ch.id === currentChapter?.id ? 'secondary' : 'ghost'"
                    size="md"
                    block
                    class="ns-reader__toc-item"
                    :aria-current="ch.id === currentChapter?.id ? 'page' : undefined"
                    @click="pickChapter(ch.id)"
                >
                    <span class="ns-reader__toc-title">{{ ch.title }}</span>
                    <span class="ns-reader__toc-words tabular-nums">{{ formatWordCount(ch.words) }}</span>
                </Button>
            </div>
        </Drawer>
    </div>
</template>

<style scoped>
.ns-reader {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background-color: var(--bg-main);
    color: var(--text-main);
}

.ns-reader__top {
    flex: none;
    background-color: var(--bg-main);
}

.ns-reader__top-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    max-width: 840px;
    height: 46px;
    margin-inline: auto;
    padding-inline: var(--space-6);
}

.ns-reader__crumb {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-reader__scroll {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4) var(--space-6) 64px;
}

.ns-reader__sheet {
    max-width: 840px;
    margin-inline: auto;
    padding: 44px 60px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-reader__measure {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    width: 100%;
    max-width: 720px;
    margin-inline: auto;
}

.ns-reader__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.ns-reader__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-reader__meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-reader__prose {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding-block: var(--space-4);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    line-height: var(--leading-reading);
}

.ns-reader__prose p {
    margin: 0;
    text-indent: 2em;
}

.ns-reader__pager {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding-top: var(--space-2);
}

.ns-reader__next-icon {
    width: 1em;
    height: 1em;
}

.ns-reader__toc-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.ns-reader__toc-item {
    justify-content: space-between;
    gap: var(--space-4);
}

.ns-reader__toc-title {
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
}

.ns-reader__toc-words {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@container (max-width: 720px) {
    .ns-reader__top-inner {
        padding-inline: var(--space-4);
    }

    .ns-reader__scroll {
        padding: var(--space-2) 0 var(--space-8);
    }

    .ns-reader__sheet {
        padding: var(--space-7) var(--space-6);
        border-radius: 0;
    }

    .ns-reader__pager {
        gap: var(--space-3);
    }
}
</style>
