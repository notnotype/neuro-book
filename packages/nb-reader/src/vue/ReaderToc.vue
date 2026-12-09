<script setup lang="ts">
/**
 * 分卷章节目录：只依赖 props 与 emit，外层由桌面右侧 `Drawer` 或手机底部 `Drawer` 提供滚动容器。
 * 同一列表所有章节行等高；当前章节同时以强调色字面与左侧圆点标识，不只靠颜色区分。
 * 卷可以折叠：哪些卷一开始展开由宿主给（长篇默认只展开最新几卷），之后的开合由部件自己记；
 * 当前章所在的卷一开始总是展开，翻到别的卷的章时那一卷也跟着展开，除非读者手动收起过它。
 */
import {Button, Collapsible} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, reactive, ref} from "vue";

import {useReaderText} from "./text";
import type {ReaderVolumeGroup} from "./types";

const props = withDefaults(
    defineProps<{
        readonly groups: readonly ReaderVolumeGroup[];
        readonly currentChapterId: string | null;
        /** 目录是否倒序；由宿主持有，跨次打开保留。 */
        readonly reversed: boolean;
        /** 一开始展开的卷 id；不给时全部展开。 */
        readonly defaultExpandedVolumeIds?: readonly string[];
    }>(),
    {defaultExpandedVolumeIds: undefined},
);

const emit = defineEmits<{
    (event: "select-chapter", chapterId: string): void;
    (event: "update:reversed", next: boolean): void;
}>();

const {t, locale} = useReaderText();

const rootRef = ref<HTMLElement | null>(null);
/** 读者手动开合过的卷；没记录的卷按 `defaultOpen` 算。 */
const toggled = reactive(new Map<string, boolean>());

/** 倒序时卷序与每卷内的章序一起翻：只翻卷、不翻卷内，最新一章会落在卷的中间。 */
const shownGroups = computed<readonly ReaderVolumeGroup[]>(() =>
    props.reversed ? [...props.groups].reverse().map((group) => ({...group, chapters: [...group.chapters].reverse()})) : props.groups,
);

const totalChapters = computed(() => props.groups.reduce((sum, group) => sum + group.chapters.length, 0));
const numberFormat = computed(() => new Intl.NumberFormat(locale.value));

function defaultOpen(group: ReaderVolumeGroup): boolean {
    if (props.currentChapterId !== null && group.chapters.some((chapter) => chapter.id === props.currentChapterId)) return true;
    return props.defaultExpandedVolumeIds === undefined || props.defaultExpandedVolumeIds.includes(group.id);
}

function isOpen(group: ReaderVolumeGroup): boolean {
    return toggled.get(group.id) ?? defaultOpen(group);
}

onMounted(async () => {
    await nextTick();
    rootRef.value?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({block: "center"});
});
</script>

<template>
    <div ref="rootRef" class="nbr-toc" data-reader-toc>
        <div class="nbr-toc__toolbar">
            <span class="nbr-toc__count">{{ t("toc.count", {count: totalChapters}) }}</span>
            <Button
                variant="ghost"
                size="sm"
                :icon-class="reversed ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-narrow-wide'"
                data-reader-toc-action="toggle-order"
                @click="emit('update:reversed', !reversed)"
            >
                {{ reversed ? t("toc.descending") : t("toc.ascending") }}
            </Button>
        </div>

        <Collapsible
            v-for="group in shownGroups"
            :key="group.id"
            :open="isOpen(group)"
            :data-reader-toc-volume="group.id"
            :data-volume-open="String(isOpen(group))"
            @update:open="toggled.set(group.id, $event)"
        >
            <template #trigger>
                <Button variant="ghost" size="sm" block :aria-expanded="isOpen(group)" :data-reader-toc-volume-toggle="group.id">
                    <span class="nbr-toc__volume-title">
                        <span class="i-lucide-chevron-right nbr-toc__chevron" :class="{'is-open': isOpen(group)}" aria-hidden="true" />
                        <span class="nbr-truncate">{{ group.title }}</span>
                    </span>
                </Button>
            </template>
            <ul class="nbr-toc__list">
                <li v-for="chapter in group.chapters" :key="chapter.id" class="nbr-toc__item">
                    <Button
                        variant="ghost"
                        size="md"
                        block
                        :aria-current="chapter.id === currentChapterId ? 'page' : undefined"
                        :data-reader-toc-chapter="chapter.id"
                        @click="emit('select-chapter', chapter.id)"
                    >
                        <span class="nbr-toc__row" :class="{'is-current': chapter.id === currentChapterId}">
                            <span class="nbr-toc__dot" aria-hidden="true" />
                            <span class="nbr-toc__chapter-title nbr-truncate">{{ chapter.title }}</span>
                            <span class="nbr-toc__words">{{ numberFormat.format(chapter.wordCount) }}</span>
                        </span>
                    </Button>
                </li>
            </ul>
        </Collapsible>
    </div>
</template>

<style scoped>
.nbr-toc {
    user-select: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nbr-toc__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.nbr-toc__count {
    font-variant-numeric: tabular-nums;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nbr-toc__volume-title {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    width: 100%;
    text-align: left;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.nbr-toc__chevron {
    width: 14px;
    height: 14px;
    flex: none;
    transition: transform var(--motion-fast) var(--ease-layout);
}

.nbr-toc__chevron.is-open {
    transform: rotate(90deg);
}

.nbr-toc__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}

.nbr-toc__row {
    display: grid;
    grid-template-columns: 8px minmax(0, 1fr) 52px;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    text-align: left;
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
}

.nbr-toc__row.is-current {
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nbr-toc__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-main);
    opacity: 0;
}

.nbr-toc__row.is-current .nbr-toc__dot {
    opacity: 1;
}

.nbr-toc__chapter-title {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: 20px;
}

.nbr-toc__words {
    font-variant-numeric: tabular-nums;
    text-align: right;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nbr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
    .nbr-toc__chevron {
        transition: none;
    }
}
</style>
