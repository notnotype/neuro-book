<script setup lang="ts">
/**
 * 可复用分卷章节目录列表：只依赖 props 与 emit，外层由桌面右侧 `Drawer` 或手机底部 `Drawer` 提供滚动容器。
 * 同一列表所有章节行等高；当前章节同时以强调色字面与左侧圆点标识，不只靠颜色区分。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, ref} from "vue";

import type {ReaderVolumeGroup} from "./reader-core";

const props = defineProps<{
    readonly groups: readonly ReaderVolumeGroup[];
    readonly currentChapterId: string | null;
    readonly reversed: boolean;
}>();

const emit = defineEmits<{
    (event: "select-chapter", chapterId: string): void;
    (event: "update:reversed", next: boolean): void;
}>();

const totalChapters = computed(() => props.groups.reduce((sum, g) => sum + g.chapters.length, 0));
const rootRef = ref<HTMLElement | null>(null);

onMounted(async () => {
    await nextTick();
    const currentEl = rootRef.value?.querySelector<HTMLElement>('[aria-current="page"]');
    currentEl?.scrollIntoView({block: "center"});
});
</script>

<template>
    <div ref="rootRef" class="nr2-toc select-none" data-reader-toc>
        <div class="nr2-toc__toolbar">
            <span class="nr2-toc__count tabular-nums">共 {{ totalChapters }} 章</span>
            <Button
                variant="ghost"
                size="sm"
                :icon-class="reversed ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-narrow-wide'"
                data-reader-toc-action="toggle-order"
                @click="emit('update:reversed', !reversed)"
            >
                {{ reversed ? "倒序" : "正序" }}
            </Button>
        </div>

        <section v-for="group in groups" :key="group.id" class="nr2-toc__volume">
            <h3 class="nr2-toc__volume-title">{{ group.title }}</h3>
            <ul class="nr2-toc__list">
                <li v-for="chapter in group.chapters" :key="chapter.id" class="nr2-toc__item">
                    <Button
                        variant="ghost"
                        size="md"
                        block
                        :aria-current="chapter.id === currentChapterId ? 'page' : undefined"
                        :data-reader-toc-chapter="chapter.id"
                        @click="emit('select-chapter', chapter.id)"
                    >
                        <span class="nr2-toc__row" :class="{'is-current': chapter.id === currentChapterId}">
                            <span class="nr2-toc__dot" aria-hidden="true" />
                            <span class="nr2-toc__chapter-title nr2-truncate">{{ chapter.title }}</span>
                            <span class="nr2-toc__words tabular-nums">{{ chapter.wordCount.toLocaleString("zh-CN") }}</span>
                        </span>
                    </Button>
                </li>
            </ul>
        </section>
    </div>
</template>

<style scoped>
.nr2-toc {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.nr2-toc__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.nr2-toc__count {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr2-toc__volume {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.nr2-toc__volume-title {
    margin: 0;
    padding: var(--space-1) var(--space-3);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-muted);
}

.nr2-toc__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}

.nr2-toc__row {
    display: grid;
    grid-template-columns: 8px minmax(0, 1fr) 52px;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    text-align: left;
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
}

.nr2-toc__row.is-current {
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nr2-toc__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-main);
    opacity: 0;
}

.nr2-toc__row.is-current .nr2-toc__dot {
    opacity: 1;
}

.nr2-toc__chapter-title {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: 20px;
}

.nr2-toc__words {
    text-align: right;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr2-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
