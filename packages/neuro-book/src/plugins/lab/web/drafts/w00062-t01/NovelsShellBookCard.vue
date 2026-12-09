<script setup lang="ts">
/**
 * 轻量书目占位卡：用于首页、分类、搜索与作者主页的等高双列书目网格。
 * 整卡可点击（外层 article 响应点击与键盘 Enter/Space），作者名单独用 ghost `Button` 避免嵌套按钮。
 * 护封使用纸墨层级构成的素纸护封，无字面颜色、无贴色条。
 */
import {Badge, Button} from "@notnotype/nb-ui/components";

import {formatWordCount, serialStatusTone, type SampleWork} from "./samples";

const props = defineProps<{
    work: SampleWork;
}>();

const emit = defineEmits<{
    (event: "open-work", workId: string): void;
    (event: "open-author", authorHandle: string): void;
}>();

function onCardKeydown(event: KeyboardEvent): void {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        emit("open-work", props.work.id);
    }
}
</script>

<template>
    <article
        class="ns-book-card nb-ui-focus-ring"
        tabindex="0"
        role="button"
        :aria-label="props.work.title"
        :data-shell-work-card="props.work.id"
        @click="emit('open-work', props.work.id)"
        @keydown="onCardKeydown"
    >
        <div class="ns-book-cover select-none" aria-hidden="true">
            <span class="ns-book-cover__title">{{ props.work.title }}</span>
            <span class="ns-book-cover__rule" />
            <span class="ns-book-cover__author">{{ props.work.authorName }}</span>
        </div>

        <div class="ns-book-body">
            <div class="ns-book-head">
                <h3 class="ns-book-title">{{ props.work.title }}</h3>
                <Badge
                    v-if="props.work.hasUpdate || props.work.serialStatus !== 'ongoing'"
                    :tone="props.work.hasUpdate ? 'accent' : serialStatusTone(props.work.serialStatus)"
                    variant="soft"
                    size="sm"
                >
                    {{ props.work.hasUpdate ? "有更新" : props.work.serialLabel }}
                </Badge>
            </div>

            <div class="ns-book-meta">
                <Button
                    variant="ghost"
                    size="sm"
                    class="ns-book-author-btn"
                    :data-shell-author-link="props.work.authorHandle"
                    @click.stop="emit('open-author', props.work.authorHandle)"
                >
                    {{ props.work.authorName }}
                </Button>
                <Badge tone="neutral" variant="outline" size="sm">{{ props.work.categoryLabel }}</Badge>
                <Badge tone="neutral" variant="soft" size="sm">{{ props.work.aiLabel }}</Badge>
            </div>

            <p class="ns-book-summary">{{ props.work.summary }}</p>

            <div class="ns-book-foot tabular-nums">
                <span>{{ formatWordCount(props.work.words) }} · {{ props.work.chapterCount }} 章</span>
                <span>{{ props.work.updatedAt }}</span>
            </div>
        </div>
    </article>
</template>

<style scoped>
.ns-book-card {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
    gap: var(--space-6);
    min-height: 162px;
    padding: var(--space-6);
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.ns-book-card:hover {
    background-color: color-mix(in srgb, var(--bg-panel) 94%, var(--text-main));
}

.ns-book-cover {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 84px;
    height: 126px;
    padding: var(--space-4);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-display);
}

.ns-book-cover__title {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
}

.ns-book-cover__rule {
    width: 18px;
    height: var(--border-w);
    background-color: var(--border-strong);
}

.ns-book-cover__author {
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-book-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
}

.ns-book-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-width: 0;
}

.ns-book-title {
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-book-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-h-sm);
}

.ns-book-author-btn {
    padding-inline: var(--space-2);
    margin-left: calc(var(--space-2) * -1);
}

.ns-book-summary {
    display: -webkit-box;
    margin: 0;
    min-height: calc(var(--text-sm) * var(--leading-ui) * 2);
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

.ns-book-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-top: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}
</style>
