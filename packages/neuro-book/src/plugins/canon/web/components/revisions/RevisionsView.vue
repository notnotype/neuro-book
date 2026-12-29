<script setup lang="ts">
/**
 * 改动记录视图的骨架（同名 .md；docs/specs/canon/author-ui.md 输出 24）。受控：行、筛选的值与当前行都由宿主给，点了什么发出什么。
 */
import {computed, ref, useId} from "vue";

import {Button, OverlayScrollbar, Select} from "@notnotype/nb-ui/components";

import {ALL} from "../../revisions";
import type {FilterOption, RevisionRow, RevisionWriter} from "../../revisions";
import {rovingKeydown, tabbableRow} from "../../roving";
import {useCanonText} from "../../text";
import WorldStatus from "../entry-page/WorldStatus.vue";

export type RevisionsViewStatus = "loading" | "failed" | "normal";

const props = withDefaults(defineProps<{
    status: RevisionsViewStatus;
    rows: readonly RevisionRow[];
    more?: boolean;
    chapters: readonly FilterOption[];
    writers: readonly FilterOption[];
    chapter: string;
    writer: string;
    current?: string | null;
    revertBlocked?: string;
    disconnected?: boolean;
    readOnly?: string;
}>(), {more: false, current: null, revertBlocked: "", disconnected: false, readOnly: ""});

const emit = defineEmits<{
    (event: "receipt", id: string): void;
    (event: "revert", id: string, title: string): void;
    (event: "more"): void;
    (event: "update:chapter", value: string): void;
    (event: "update:writer", value: string): void;
    (event: "update:current", id: string): void;
    (event: "retry"): void;
}>();

/** 行首的标记按写入者分：形状不同，读屏与悬停另有名字，不靠颜色。 */
const WRITER_ICONS: Readonly<Record<RevisionWriter, string>> = {
    author: "i-lucide-pen-line",
    agent: "i-lucide-bot",
    task: "i-lucide-list-checks",
    system: "i-lucide-settings-2",
};

const text = useCanonText();
const scroller = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const idBase = useId();

const tabbable = computed(() => tabbableRow(props.rows.map((row) => row.id), props.current));
const filtered = computed(() => props.chapter !== ALL || props.writer !== ALL);
// 断开与只读已写在状态槽里；别人在独占写时只有这一句说明为什么不能还原。
const blockedNote = computed(() => (props.revertBlocked !== "" && !props.disconnected && props.readOnly === "" ? props.revertBlocked : ""));
const titleId = (row: RevisionRow): string => `${idBase}-${row.id}`;
const tabIndex = (row: RevisionRow): number => (row.id === tabbable.value ? 0 : -1);
</script>

<template>
    <div class="revisions-view" data-revisions-view>
        <div class="revisions-view__top">
            <div class="revisions-view__filters">
                <div class="revisions-view__filter">
                    <Select
                        size="sm"
                        class="w-full"
                        :model-value="props.chapter"
                        :options="[...props.chapters]"
                        :aria-label="text('revisions.chapterFilter')"
                        data-revisions-chapter
                        @update:model-value="emit('update:chapter', $event)"
                    />
                </div>
                <div class="revisions-view__filter">
                    <Select
                        size="sm"
                        class="w-full"
                        :model-value="props.writer"
                        :options="[...props.writers]"
                        :aria-label="text('revisions.writerFilter')"
                        data-revisions-writer
                        @update:model-value="emit('update:writer', $event)"
                    />
                </div>
            </div>
            <WorldStatus class="revisions-view__world" :disconnected="props.disconnected" :read-only="props.readOnly" @retry="emit('retry')" />
        </div>
        <p v-if="blockedNote !== ''" class="revisions-view__blocked" role="status" data-revisions-blocked>
            <span class="i-lucide-lock revisions-view__blocked-icon" aria-hidden="true" />
            <span>{{ blockedNote }}</span>
        </p>
        <div class="revisions-view__body">
            <div ref="scroller" class="revisions-view__scroll">
                <div v-if="props.status === 'loading'" class="revisions-view__state" role="status" aria-busy="true">
                    <span class="revisions-view__spin i-lucide-loader-circle" aria-hidden="true" />
                    <p class="revisions-view__state-text">{{ text("revisions.loading") }}</p>
                </div>
                <div v-else-if="props.status === 'failed'" class="revisions-view__state" role="alert">
                    <span class="revisions-view__state-icon revisions-view__state-icon--failed i-lucide-circle-alert" aria-hidden="true" />
                    <p class="revisions-view__state-text">{{ text("world.failed") }}</p>
                </div>
                <div v-else-if="props.rows.length === 0" class="revisions-view__state" data-revisions-empty>
                    <span class="revisions-view__state-icon" :class="filtered ? 'i-lucide-list-filter' : 'i-lucide-history'" aria-hidden="true" />
                    <p class="revisions-view__state-text">{{ text(filtered ? "revisions.emptyFiltered" : "revisions.empty") }}</p>
                </div>
                <template v-else>
                    <ul ref="list" class="revisions-view__list" :aria-label="text('revisions.label')" @keydown="rovingKeydown($event, list)">
                        <li
                            v-for="row in props.rows"
                            :key="row.id"
                            class="revisions-view__row nb-ui-focus-ring-inset"
                            :data-row="row.id"
                            :tabindex="tabIndex(row)"
                            data-revision-row
                            @focusin="emit('update:current', row.id)"
                        >
                            <span class="revisions-view__icon">
                                <span :class="WRITER_ICONS[row.writer]" class="revisions-view__writer" role="img" :aria-label="text(`revisions.writers.${row.writer}`)" :title="row.by" :data-revision-writer="row.writer" />
                            </span>
                            <span :id="titleId(row)" class="revisions-view__title" :title="row.title" data-revision-title>{{ row.title }}</span>
                            <span class="revisions-view__meta" :title="`${row.by} · ${row.time}`" data-revision-meta>
                                <span class="revisions-view__by">{{ row.by }}</span>
                                <span class="revisions-view__separator" aria-hidden="true">·</span>
                                <span class="revisions-view__time">{{ row.time }}</span>
                            </span>
                            <span class="revisions-view__change">
                                <span class="revisions-view__summary" :title="row.summary" data-revision-summary>{{ row.summary }}</span>
                                <span v-if="row.note !== ''" class="revisions-view__note" :title="row.note" data-revision-note>
                                    <span :class="row.notRevertable ? 'i-lucide-lock' : 'i-lucide-link-2'" class="revisions-view__note-icon" aria-hidden="true" />
                                    <span class="revisions-view__note-text">{{ row.note }}</span>
                                </span>
                            </span>
                            <span class="revisions-view__actions">
                                <Button size="xs" variant="ghost" focus-ring="inset" :tabindex="tabIndex(row)" :aria-describedby="titleId(row)" data-revision-receipt @click="emit('receipt', row.id)">{{ text("revisions.receipt") }}</Button>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    :tabindex="tabIndex(row)"
                                    :disabled="row.notRevertable || props.revertBlocked !== ''"
                                    :aria-describedby="titleId(row)"
                                    data-revision-revert
                                    @click="emit('revert', row.id, row.title)"
                                >{{ text("revisions.revert") }}</Button>
                            </span>
                        </li>
                    </ul>
                    <div v-if="props.more" class="revisions-view__more">
                        <Button size="xs" variant="ghost" focus-ring="inset" data-revisions-more @click="emit('more')">{{ text("revisions.more") }}</Button>
                    </div>
                </template>
            </div>
            <OverlayScrollbar :target="scroller" />
        </div>
    </div>
</template>

<style scoped>
.revisions-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-surface);
    /* 窄时换排法看的是视图自己的宽度（底部面板可以很窄），不是窗口宽度。 */
    container-type: inline-size;
}

/* 筛选与世界状态槽同一行：槽空着也占位（断开、只读出现时下面不移动），单独一行会在列表上方留一条空白。 */
.revisions-view__top {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 6px var(--view-inset-inline, 10px) 4px;
}

.revisions-view__filters {
    display: flex;
    flex: 0 1 auto;
    gap: 6px;
    min-width: 0;
}

.revisions-view__filter {
    width: 11rem;
    min-width: 0;
}

.revisions-view__world {
    flex: 1 1 0;
}

.revisions-view__blocked {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 28px;
    margin: 0;
    padding-inline: calc(var(--view-inset-inline, 10px) + 10px);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.revisions-view__blocked-icon {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--status-warning);
}

/* 叠加滚动条贴着滚动元素的右缘：它与滚动元素同一个父元素，父元素要定位。 */
.revisions-view__body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
}

.revisions-view__scroll {
    height: 100%;
    overflow-y: auto;
    padding: 0 var(--view-inset-inline, 10px) var(--space-2);
}

/* 空、读取中与读取失败同一个版式，画法同“后台任务”：图标、一句话，居中。 */
.revisions-view__state {
    display: flex;
    min-height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    color: var(--text-secondary);
    text-align: center;
}

.revisions-view__state-icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.revisions-view__state-icon--failed {
    color: var(--status-danger);
}

.revisions-view__state-text {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.revisions-view__spin {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--status-info);
    animation: revisions-view-spin calc(var(--motion-enter) * 3.6) linear infinite;
}

@keyframes revisions-view-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .revisions-view__spin {
        animation: none;
    }
}

.revisions-view__list {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 每行各是一个网格、同一套列；最后一列的两个按钮每行文字相同，所以按内容定宽也对得齐。窄的排法在文件末尾。 */
.revisions-view__row {
    display: grid;
    grid-template-columns: 18px minmax(8em, 1fr) 17em minmax(0, 1.5fr) max-content;
    column-gap: 10px;
    align-items: center;
    min-height: 36px;
    padding-inline: 10px;
    border-radius: var(--radius-button-md);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.revisions-view__row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.revisions-view__icon {
    display: grid;
    place-items: center;
}

.revisions-view__writer {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.revisions-view__title,
.revisions-view__by,
.revisions-view__summary,
.revisions-view__note-text {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.revisions-view__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.revisions-view__meta {
    display: flex;
    gap: 5px;
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.revisions-view__time {
    flex: none;
    font-variant-numeric: tabular-nums;
}

.revisions-view__change {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    font-size: var(--text-xs);
}

/* 还原旁的那句是停用的原因与后果，放不下时先截摘要。 */
.revisions-view__summary {
    flex: 1 1 auto;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.revisions-view__note {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.revisions-view__note-icon {
    flex: none;
    width: 12px;
    height: 12px;
}

.revisions-view__actions {
    display: flex;
    justify-content: flex-end;
    gap: 2px;
}

.revisions-view__more {
    padding-top: var(--space-1);
    /* 按钮自己有 8px 内边距，减掉它文字才与标题对齐。 */
    padding-inline-start: 30px;
}

/* 默认布局里底部面板约 650px 宽：写入者由行首的标记说，只留时刻。 */
@container (max-width: 860px) {
    .revisions-view__row {
        grid-template-columns: 18px minmax(8em, 1fr) max-content minmax(0, 1.2fr) max-content;
        column-gap: 8px;
    }

    .revisions-view__by,
    .revisions-view__separator {
        display: none;
    }
}

/* 一行放不下：标题与按钮在第一行，时刻、摘要与原因在标题下面。筛选与状态槽也分两行。 */
@container (max-width: 600px) {
    .revisions-view__top {
        flex-direction: column;
        align-items: stretch;
        gap: var(--space-1);
    }

    .revisions-view__filter {
        flex: 1 1 0;
        width: auto;
    }

    .revisions-view__world {
        flex: none;
    }

    .revisions-view__row {
        grid-template-columns: 18px max-content minmax(0, 1fr) max-content;
        padding-block: var(--space-1);
    }

    .revisions-view__icon { grid-area: 1 / 1; }
    .revisions-view__title { grid-area: 1 / 2 / 2 / 4; }
    .revisions-view__actions { grid-area: 1 / 4; }
    .revisions-view__meta { grid-area: 2 / 2; }
    .revisions-view__change { grid-area: 2 / 3 / 3 / 5; }
}
</style>
