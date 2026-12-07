<script setup lang="ts">
/**
 * 故事编排左栏：承载树（docs/specs/plot/author-ui.md 输出 8）。
 * 依次列「前史」、按 `.binder` `groups` 呈现的卷→章树（带拍数与跳转正文按钮；不改活页夹结构）、
 * 「未排章灵感池」，以及存在时列出的「原章已移出」分组。
 */
import {computed} from "vue";

import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import type {WorkshopCounts} from "../../../core/author/workshop";
import {usePlotText} from "../../text";
import {flattenBinderNodes} from "./workshop-model";

const props = defineProps<{
    chapters: readonly ChapterItem[];
    groups: readonly BinderNode[];
    counts: WorkshopCounts;
    selected: string | null;
    chapterNotice: string;
}>();

const emit = defineEmits<{
    (event: "select", key: string | null): void;
    (event: "open-chapter", chapterId: string): void;
}>();

const text = usePlotText();
const binderRows = computed(() => flattenBinderNodes(props.groups, props.chapters));
const isActive = (key: string | null): boolean => (props.selected ?? "all") === (key ?? "all");
const chapterCount = (id: string) => props.counts.byChapter[id];
</script>

<template>
    <nav class="flex flex-col gap-0.5 text-[length:var(--text-xs)]" :aria-label="text('workshop.carrierTree')" data-carrier-tree>
        <p v-if="props.chapterNotice !== ''" role="status" class="mb-1.5 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--surface-secondary)] px-2 py-1 text-[var(--status-warning)]" data-chapter-notice>
            {{ props.chapterNotice }}
        </p>

        <button
            type="button"
            class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-left transition-colors hover:bg-[var(--surface-hover)] nb-ui-focus-ring"
            :class="isActive(null) ? 'bg-[var(--surface-selected)] font-medium text-[var(--text-main)]' : 'text-[var(--text-secondary)]'"
            :aria-current="isActive(null) ? 'true' : undefined"
            data-carrier-node="all"
            @click="emit('select', null)"
        >
            <span class="flex min-w-0 items-center gap-1.5 truncate">
                <span class="i-lucide-layers size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span class="truncate">{{ text("workshop.allCarriers") }}</span>
            </span>
            <span class="shrink-0 tabular-nums text-[var(--text-muted)]">{{ props.counts.totalActive }}</span>
        </button>

        <button
            type="button"
            class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-left transition-colors hover:bg-[var(--surface-hover)] nb-ui-focus-ring"
            :class="isActive('prehistory') ? 'bg-[var(--surface-selected)] font-medium text-[var(--text-main)]' : 'text-[var(--text-secondary)]'"
            :aria-current="isActive('prehistory') ? 'true' : undefined"
            data-carrier-node="prehistory"
            @click="emit('select', 'prehistory')"
        >
            <span class="flex min-w-0 items-center gap-1.5 truncate">
                <span class="i-lucide-history size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span class="truncate">{{ text("workshop.prehistory") }}</span>
            </span>
            <span class="shrink-0 tabular-nums text-[var(--text-muted)]">{{ props.counts.prehistory }}</span>
        </button>

        <div class="my-1 border-t border-[var(--divider)]" />

        <template v-for="row in binderRows" :key="row.key">
            <div
                v-if="row.kind === 'group'"
                class="flex h-7 items-center gap-1.5 px-2 pt-1 font-medium text-[var(--text-muted)]"
                :style="{paddingLeft: `${8 + row.depth * 12}px`}"
                :data-carrier-group="row.title"
            >
                <span class="i-lucide-folder size-3 shrink-0" aria-hidden="true" />
                <span class="truncate">{{ row.title }}</span>
            </div>
            <div
                v-else-if="row.chapter !== undefined"
                class="group flex h-8 items-center gap-1 rounded-[var(--radius-control)] pr-1 transition-colors hover:bg-[var(--surface-hover)]"
                :class="isActive(row.key) ? 'bg-[var(--surface-selected)] text-[var(--text-main)]' : 'text-[var(--text-secondary)]'"
                :style="{paddingLeft: `${8 + row.depth * 12}px`}"
            >
                <button
                    type="button"
                    class="flex h-full min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 text-left nb-ui-focus-ring"
                    :class="isActive(row.key) ? 'font-medium text-[var(--text-main)]' : ''"
                    :aria-current="isActive(row.key) ? 'true' : undefined"
                    :data-carrier-node="row.key"
                    @click="emit('select', row.key)"
                >
                    <span class="min-w-0 truncate">
                        <span class="tabular-nums text-[var(--text-muted)]">{{ text("chapter.of", {index: row.chapter.index}) }}</span>
                        <span v-if="row.chapter.title" class="ml-1">{{ row.chapter.title }}</span>
                    </span>
                    <span class="flex shrink-0 items-center gap-1 tabular-nums">
                        <span
                            v-if="(chapterCount(row.chapter.id)?.inverted ?? 0) > 0"
                            class="size-1.5 rounded-full bg-[var(--status-danger)]"
                            :title="text('workshop.inverted')"
                        />
                        <span
                            v-else-if="(chapterCount(row.chapter.id)?.unlinked ?? 0) > 0"
                            class="size-1.5 rounded-full border border-dashed border-[var(--text-muted)]"
                            :title="text('workshop.unlinked')"
                        />
                        <span class="text-[var(--text-muted)]">{{ chapterCount(row.chapter.id)?.total ?? 0 }}</span>
                    </span>
                </button>
                <button
                    type="button"
                    class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] opacity-70 transition-opacity hover:bg-[var(--surface-secondary)] hover:text-[var(--text-main)] hover:opacity-100 nb-ui-focus-ring"
                    :aria-label="text('workshop.openChapter')"
                    :title="text('workshop.openChapter')"
                    :data-open-chapter="row.chapter.id"
                    @click.stop="emit('open-chapter', row.chapter.id)"
                >
                    <span class="i-lucide-file-text size-3" aria-hidden="true" />
                </button>
            </div>
        </template>

        <div class="my-1 border-t border-[var(--divider)]" />

        <button
            type="button"
            class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-left transition-colors hover:bg-[var(--surface-hover)] nb-ui-focus-ring"
            :class="isActive('unscheduled') ? 'bg-[var(--surface-selected)] font-medium text-[var(--text-main)]' : 'text-[var(--text-secondary)]'"
            :aria-current="isActive('unscheduled') ? 'true' : undefined"
            data-carrier-node="unscheduled"
            @click="emit('select', 'unscheduled')"
        >
            <span class="flex min-w-0 items-center gap-1.5 truncate">
                <span class="i-lucide-inbox size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span class="truncate">{{ text("workshop.unscheduled") }}</span>
            </span>
            <span class="shrink-0 tabular-nums text-[var(--text-muted)]">{{ props.counts.unscheduled }}</span>
        </button>

        <button
            v-if="props.counts.orphaned > 0"
            type="button"
            class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 text-left transition-colors hover:bg-[var(--surface-hover)] nb-ui-focus-ring"
            :class="isActive('orphaned') ? 'bg-[var(--surface-selected)] font-medium text-[var(--status-warning)]' : 'text-[var(--status-warning)]'"
            :aria-current="isActive('orphaned') ? 'true' : undefined"
            data-carrier-node="orphaned"
            @click="emit('select', 'orphaned')"
        >
            <span class="flex min-w-0 items-center gap-1.5 truncate">
                <span class="i-lucide-archive-x size-3.5 shrink-0" aria-hidden="true" />
                <span class="truncate">{{ text("workshop.orphaned") }}</span>
            </span>
            <span class="shrink-0 tabular-nums">{{ props.counts.orphaned }}</span>
        </button>
    </nav>
</template>
