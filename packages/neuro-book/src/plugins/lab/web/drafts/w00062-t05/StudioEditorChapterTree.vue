<script setup lang="ts">
/**
 * 第 2 轮外壳目录笺：桌面常驻侧栏与窄屏左抽屉共用。
 * 视觉上直接落在案头底色，仅以与稿面同源的素白纸笺承托当前章；
 * 已发布且无改动的章节保持留白，只标记草稿（空心圆环）与有未发布改动（琥珀点）。
 */
import {Button, Collapsible, IconButton, Tooltip} from "@notnotype/nb-ui/components";

import {READONLY_REASON} from "./model";
import type {StudioChapter, StudioVolumeGroup} from "./model";

const props = defineProps<{
    volumes: readonly StudioVolumeGroup[];
    activeChapterId: string;
    activeWordCount: number;
    totalChapters: number;
    readonly: boolean;
    readonlyDescId: string;
    mode: "sidebar" | "drawer";
    expandedVolumes: Readonly<Record<string, boolean>>;
}>();

const emit = defineEmits<{
    (event: "select", chapterId: string): void;
    (event: "toggle-volume", volumeTitle: string): void;
    (event: "navigate", target: string): void;
}>();

function isExpanded(title: string): boolean {
    return props.expandedVolumes[title] !== false;
}

function chapterStatusKind(item: StudioChapter): "draft" | "modified" | "published" {
    if (item.status === "draft") return "draft";
    if (item.hasUnpublishedChanges) return "modified";
    return "published";
}

function chapterStatusLabel(item: StudioChapter): string {
    const kind = chapterStatusKind(item);
    if (kind === "draft") return "草稿";
    if (kind === "modified") return "有未发布改动";
    return "已发布";
}

function displayWordCount(item: StudioChapter): string {
    const count = item.id === props.activeChapterId ? props.activeWordCount : item.publishedWordCount;
    return count.toLocaleString("zh-CN");
}
</script>

<template>
    <div class="nse-r2-catalog" :class="mode === 'drawer' ? 'nse-r2-catalog--drawer' : 'nse-r2-catalog--sidebar'">
        <div v-if="mode === 'sidebar'" class="nse-r2-catalog__head">
            <span class="nse-r2-catalog__heading">目录</span>
            <div class="nse-r2-catalog__actions">
                <Tooltip :text="readonly ? READONLY_REASON : '新建章节'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <IconButton
                            icon-class="i-lucide-plus"
                            size="xs"
                            :disabled="readonly"
                            aria-label="新建章节"
                            data-studio-new-chapter
                            @click="emit('navigate', 'new-chapter')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="readonly ? READONLY_REASON : '导入章节'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <IconButton
                            icon-class="i-lucide-upload"
                            size="xs"
                            :disabled="readonly"
                            aria-label="导入章节"
                            data-studio-import-chapter
                            @click="emit('navigate', 'import')"
                        />
                    </span>
                </Tooltip>
            </div>
        </div>

        <div
            class="nse-r2-catalog__list"
            :class="{'nb-ui-scrollbar-thin': mode === 'sidebar'}"
            data-studio-tree-scroll
        >
            <section v-for="volume in volumes" :key="volume.title" class="nse-r2-volume" :aria-label="volume.title">
                <Collapsible :open="isExpanded(volume.title)" @update:open="emit('toggle-volume', volume.title)">
                    <template #trigger>
                        <Button
                            variant="ghost"
                            :size="mode === 'drawer' ? 'touch' : 'sm'"
                            block
                            focus-ring="inset"
                            class="nse-r2-volume__btn"
                            :aria-expanded="isExpanded(volume.title)"
                            :data-volume-toggle="volume.title"
                        >
                            <span class="nse-r2-volume__lead">
                                <span
                                    class="i-lucide-chevron-down nse-r2-volume__chevron"
                                    :class="{'nse-r2-volume__chevron--closed': !isExpanded(volume.title)}"
                                    aria-hidden="true"
                                />
                                <span class="nse-r2-volume__title">{{ volume.title }}</span>
                            </span>
                            <span class="nse-r2-volume__count nse-r2-num">{{ volume.chapters.length }}</span>
                        </Button>
                    </template>

                    <div class="nse-r2-volume__items" role="list">
                        <div
                            v-for="item in volume.chapters"
                            :key="item.id"
                            role="listitem"
                            class="nse-r2-chapter-slot"
                            :class="{'nse-r2-chapter-slot--active': item.id === activeChapterId}"
                        >
                            <Button
                                variant="ghost"
                                :size="mode === 'drawer' ? 'touch' : 'md'"
                                block
                                focus-ring="inset"
                                class="nse-r2-chapter-btn"
                                :aria-current="item.id === activeChapterId ? 'page' : undefined"
                                :data-chapter-item="item.id"
                                :data-chapter-active="item.id === activeChapterId ? 'true' : undefined"
                                :data-chapter-status="chapterStatusKind(item)"
                                @click="emit('select', item.id)"
                            >
                                <span class="nse-r2-chapter-btn__lead">
                                    <span class="nse-r2-mark-slot" aria-hidden="true">
                                        <span
                                            v-if="chapterStatusKind(item) === 'modified'"
                                            class="nse-r2-mark nse-r2-mark--modified"
                                        />
                                        <span
                                            v-else-if="chapterStatusKind(item) === 'draft'"
                                            class="nse-r2-mark nse-r2-mark--draft"
                                        />
                                    </span>
                                    <span
                                        class="nse-r2-chapter-btn__title"
                                        :class="{'nse-r2-chapter-btn__title--active': item.id === activeChapterId}"
                                    >
                                        {{ item.title || "未命名章节" }}
                                    </span>
                                </span>
                                <span class="nse-r2-sr-only">{{ chapterStatusLabel(item) }}</span>
                                <span
                                    class="nse-r2-chapter-btn__words nse-r2-num"
                                    :class="{'nse-r2-chapter-btn__words--active': item.id === activeChapterId}"
                                >
                                    {{ displayWordCount(item) }}
                                </span>
                            </Button>
                        </div>
                    </div>
                </Collapsible>
            </section>
        </div>

        <div v-if="mode === 'sidebar'" class="nse-r2-catalog__foot">
            <div class="nse-r2-catalog__foot-rule" aria-hidden="true" />
            <Button
                variant="ghost"
                size="sm"
                block
                focus-ring="inset"
                class="nse-r2-manage-btn"
                data-studio-manage-toc
                @click="emit('navigate', 'toc')"
            >
                <span class="nse-r2-manage-btn__lead">
                    <span class="i-lucide-list-tree nse-r2-manage-btn__icon" aria-hidden="true" />
                    <span>全部卷章</span>
                </span>
                <span class="nse-r2-volume__count nse-r2-num">{{ totalChapters }}</span>
            </Button>
        </div>
    </div>
</template>

<style scoped>
.nse-r2-catalog {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    user-select: none;
}

.nse-r2-catalog--drawer {
    height: auto;
}

.nse-r2-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.nse-r2-num {
    font-variant-numeric: tabular-nums;
}

.nse-r2-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.nse-r2-catalog__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: 44px;
    padding: 0 var(--space-4) 0 var(--space-6);
    flex-shrink: 0;
}

.nse-r2-catalog__heading {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.nse-r2-catalog__actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
}

.nse-r2-catalog__list {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.nse-r2-catalog--sidebar .nse-r2-catalog__list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-2) var(--space-4) var(--space-6);
}

.nse-r2-catalog--drawer .nse-r2-catalog__list {
    gap: var(--space-6);
}

.nse-r2-volume {
    display: flex;
    flex-direction: column;
}

.nse-r2-volume__btn {
    justify-content: space-between;
    gap: var(--space-3);
    font-weight: var(--weight-medium);
}

.nse-r2-volume__lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.nse-r2-volume__chevron {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
    transition: transform var(--motion-move) var(--ease-layout);
}

.nse-r2-volume__chevron--closed {
    transform: rotate(-90deg);
}

.nse-r2-volume__title {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-r2-catalog--drawer .nse-r2-volume__title {
    font-size: var(--text-sm);
}

.nse-r2-volume__count {
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    flex-shrink: 0;
}

.nse-r2-volume__items {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-top: var(--space-2);
}

/* 选中章在案头底上浮起为与右侧稿面同源的素白纸笺，不贴左侧彩色竖条。 */
.nse-r2-chapter-slot {
    border-radius: var(--radius-control);
    background-color: transparent;
    box-shadow: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.nse-r2-chapter-slot--active {
    background-color: var(--page-surface, var(--bg-panel));
    box-shadow: var(--shell-card-shadow);
}

.nse-r2-chapter-btn {
    justify-content: space-between;
    gap: var(--space-4);
    font-weight: var(--weight-normal);
}

.nse-r2-chapter-btn__lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.nse-r2-mark-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 8px;
    height: 8px;
    flex-shrink: 0;
}

.nse-r2-mark {
    display: block;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
}

.nse-r2-mark--modified {
    background-color: var(--status-warning);
}

.nse-r2-mark--draft {
    border: var(--border-w) solid var(--text-muted);
}

.nse-r2-chapter-btn__title {
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-r2-chapter-btn__title--active {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.nse-r2-chapter-btn__words {
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    flex-shrink: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 桌面常驻目录隐藏非当前章字数，悬停、聚焦或选中时再浮现，避免右侧形成灰色数字竖墙。 */
.nse-r2-catalog--sidebar .nse-r2-chapter-btn__words {
    opacity: 0;
}

.nse-r2-catalog--sidebar .nse-r2-chapter-slot:hover .nse-r2-chapter-btn__words,
.nse-r2-catalog--sidebar .nse-r2-chapter-slot:focus-within .nse-r2-chapter-btn__words,
.nse-r2-catalog--sidebar .nse-r2-chapter-btn__words--active {
    opacity: 1;
}

.nse-r2-catalog--drawer .nse-r2-chapter-btn__words {
    opacity: 0.7;
}

.nse-r2-chapter-btn__words--active {
    color: var(--text-secondary);
    opacity: 1;
}

.nse-r2-catalog__foot {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-4) var(--space-4);
    flex-shrink: 0;
}

.nse-r2-catalog__foot-rule {
    height: var(--border-w);
    margin-inline: var(--space-4);
    background-color: var(--divider);
}

.nse-r2-manage-btn {
    justify-content: space-between;
    font-weight: var(--weight-normal);
}

.nse-r2-manage-btn__lead {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
}

.nse-r2-manage-btn__icon {
    font-size: var(--text-sm);
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .nse-r2-volume__chevron,
    .nse-r2-chapter-slot,
    .nse-r2-chapter-btn__words {
        transition-duration: 0.01ms;
    }
}
</style>
