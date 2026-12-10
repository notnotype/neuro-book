<script setup lang="ts">
import {Button, Collapsible, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import type {TocChapterItem} from "@notnotype/nb-site-novels-contract/constants";

import {useNovelsText} from "../../text";
import {chapterMark} from "./studio-model";
import type {ChapterMark, StudioTreeVolume} from "./studio-model";

const props = defineProps<{
    volumes: readonly StudioTreeVolume[];
    activeChapterId: string | null;
    /** 当前章的实时字数（编辑器报告）；没有时用目录里的字数。 */
    activeWordCount: number | null;
    /** 当前章有尚未保存或尚未发布的改动：目录里按“有未发布改动”标记。 */
    activeModified: boolean;
    totalChapters: number;
    readonly: boolean;
    /** 桌面常驻侧栏，或窄屏左抽屉（触控行高、字数常显、新建与导入在抽屉脚部）。 */
    mode: "sidebar" | "drawer";
    expandedVolumes: Readonly<Record<string, boolean>>;
}>();

const emit = defineEmits<{
    (event: "select", chapter: TocChapterItem): void;
    (event: "toggle-volume", key: string, open: boolean): void;
    (event: "new-chapter"): void;
    (event: "import"): void;
    (event: "manage"): void;
}>();

const t = useNovelsText();

function isExpanded(key: string): boolean {
    return props.expandedVolumes[key] !== false;
}

function markOf(chapter: TocChapterItem): ChapterMark {
    if (chapter.id === props.activeChapterId && props.activeModified && chapter.status === "published") return "modified";
    return chapterMark(chapter);
}

function markLabel(mark: ChapterMark): string {
    if (mark === "draft") return t("studio.tree.statusDraft");
    if (mark === "modified") return t("studio.tree.statusModified");
    return t("studio.tree.statusPublished");
}

function wordsOf(chapter: TocChapterItem): string {
    const count = chapter.id === props.activeChapterId && props.activeWordCount !== null ? props.activeWordCount : chapter.wordCount;
    return count.toLocaleString("zh-CN");
}
</script>

<template>
    <div class="sct" data-studio-tree :class="mode === 'drawer' ? 'sct--drawer' : 'sct--sidebar'">
        <div v-if="mode === 'sidebar'" class="sct__head">
            <span class="sct__heading">{{ t("studio.tree.heading") }}</span>
            <div class="sct__actions">
                <Tooltip :text="t('studio.tree.newChapter')">
                    <IconButton
                        icon-class="i-lucide-plus"
                        size="xs"
                        :disabled="readonly"
                        :aria-label="t('studio.tree.newChapter')"
                        data-studio-new-chapter
                        @click="emit('new-chapter')"
                    />
                </Tooltip>
                <Tooltip :text="t('studio.tree.importChapter')">
                    <IconButton
                        icon-class="i-lucide-upload"
                        size="xs"
                        :disabled="readonly"
                        :aria-label="t('studio.tree.importChapter')"
                        data-studio-import-chapter
                        @click="emit('import')"
                    />
                </Tooltip>
            </div>
        </div>

        <div class="sct__list" :class="{'nb-ui-scrollbar-thin': mode === 'sidebar'}" data-studio-tree-scroll>
            <section v-for="volume in volumes" :key="volume.key" class="sct__volume" :aria-label="volume.title">
                <Collapsible :open="isExpanded(volume.key)" @update:open="emit('toggle-volume', volume.key, $event)">
                    <template #trigger>
                        <Button
                            variant="ghost"
                            :size="mode === 'drawer' ? 'touch' : 'sm'"
                            block
                            focus-ring="inset"
                            class="sct__volume-btn"
                            :aria-expanded="isExpanded(volume.key)"
                            :data-studio-volume="volume.key"
                        >
                            <span class="sct__volume-lead">
                                <span
                                    class="i-lucide-chevron-down sct__chevron"
                                    :class="{'sct__chevron--closed': !isExpanded(volume.key)}"
                                    aria-hidden="true"
                                />
                                <span class="sct__volume-title">{{ volume.title }}</span>
                            </span>
                            <span class="sct__count">{{ volume.chapters.length }}</span>
                        </Button>
                    </template>

                    <div class="sct__items" role="list">
                        <div
                            v-for="chapter in volume.chapters"
                            :key="chapter.id"
                            role="listitem"
                            class="sct__slot"
                            :class="{'sct__slot--active': chapter.id === activeChapterId}"
                        >
                            <Button
                                variant="ghost"
                                :size="mode === 'drawer' ? 'touch' : 'md'"
                                block
                                focus-ring="inset"
                                class="sct__chapter-btn"
                                :class="{'tree-chapter--active': chapter.id === activeChapterId}"
                                :aria-current="chapter.id === activeChapterId ? 'true' : undefined"
                                :data-studio-chapter="chapter.id"
                                :data-chapter-mark="markOf(chapter)"
                                @click="emit('select', chapter)"
                            >
                                <span class="sct__chapter-lead">
                                    <span class="sct__mark-slot" aria-hidden="true">
                                        <span v-if="markOf(chapter) === 'modified'" class="sct__mark sct__mark--modified" />
                                        <span v-else-if="markOf(chapter) === 'draft'" class="sct__mark sct__mark--draft" />
                                    </span>
                                    <span class="sct__chapter-title" :class="{'sct__chapter-title--active': chapter.id === activeChapterId}">
                                        {{ chapter.title || t("studio.tree.untitled") }}
                                    </span>
                                </span>
                                <span class="sct__sr-only">{{ markLabel(markOf(chapter)) }}</span>
                                <span class="sct__words" :class="{'sct__words--active': chapter.id === activeChapterId}">
                                    {{ wordsOf(chapter) }}
                                </span>
                            </Button>
                        </div>
                    </div>
                </Collapsible>
            </section>
        </div>

        <div v-if="mode === 'sidebar'" class="sct__foot">
            <div class="sct__foot-rule" aria-hidden="true" />
            <Button
                variant="ghost"
                size="sm"
                block
                focus-ring="inset"
                class="sct__manage"
                data-studio-manage-toc
                @click="emit('manage')"
            >
                <span class="sct__manage-lead">
                    <span class="i-lucide-list-tree sct__manage-icon" aria-hidden="true" />
                    <span>{{ t("studio.tree.manage") }}</span>
                </span>
                <span class="sct__count">{{ totalChapters }}</span>
            </Button>
        </div>
    </div>
</template>

<style scoped>
/* 目录直接落在页面底色上，只用与稿面同源的素白纸笺托住当前章，不画分隔线与左侧色条。 */
.sct {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    user-select: none;
}

.sct--drawer {
    height: auto;
}

.sct__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.sct__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: 44px;
    padding: 0 var(--space-4) 0 var(--space-6);
    flex-shrink: 0;
}

.sct__heading {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.sct__actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
}

.sct__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.sct--sidebar .sct__list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-2) var(--space-4) var(--space-6);
}

.sct__volume {
    display: flex;
    flex-direction: column;
}

.sct__volume-btn {
    justify-content: space-between;
    gap: var(--space-3);
    font-weight: var(--weight-medium);
}

.sct__volume-lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.sct__chevron {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
    transition: transform var(--motion-move) var(--ease-layout);
}

.sct__chevron--closed {
    transform: rotate(-90deg);
}

.sct__volume-title {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.sct--drawer .sct__volume-title {
    font-size: var(--text-sm);
}

.sct__count {
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.sct__items {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-top: var(--space-2);
}

.sct__slot {
    border-radius: var(--radius-control);
    background-color: transparent;
    box-shadow: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.sct__slot--active {
    background-color: var(--page-surface, var(--bg-panel));
    box-shadow: var(--shell-card-shadow);
}

.sct__chapter-btn {
    justify-content: space-between;
    gap: var(--space-4);
    font-weight: var(--weight-normal);
}

.sct__chapter-lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.sct__mark-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 8px;
    height: 8px;
    flex-shrink: 0;
}

.sct__mark {
    display: block;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
}

.sct__mark--modified {
    background-color: var(--status-warning);
}

.sct__mark--draft {
    border: var(--border-w) solid var(--text-muted);
}

.sct__chapter-title {
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.sct__chapter-title--active {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.sct__words {
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 桌面常驻目录只在悬停、聚焦或当前章时显示字数，免得右侧排出一列灰色数字。 */
.sct--sidebar .sct__words {
    opacity: 0;
}

.sct--sidebar .sct__slot:hover .sct__words,
.sct--sidebar .sct__slot:focus-within .sct__words,
.sct--sidebar .sct__words--active {
    opacity: 1;
}

.sct--drawer .sct__words {
    opacity: 0.7;
}

.sct__words--active {
    color: var(--text-secondary);
    opacity: 1;
}

.sct__foot {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-4) var(--space-4);
    flex-shrink: 0;
}

.sct__foot-rule {
    height: var(--border-w);
    margin-inline: var(--space-4);
    background-color: var(--divider);
}

.sct__manage {
    justify-content: space-between;
    font-weight: var(--weight-normal);
}

.sct__manage-lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
}

.sct__manage-icon {
    font-size: var(--text-sm);
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .sct__chevron,
    .sct__slot,
    .sct__words {
        transition-duration: 0.01ms;
    }
}
</style>
