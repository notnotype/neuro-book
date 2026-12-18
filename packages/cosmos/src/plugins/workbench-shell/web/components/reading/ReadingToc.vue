<script setup lang="ts">
import {computed} from "vue";

import {useCosmosText} from "../../text";

const props = withDefaults(defineProps<{
    entries: ReadonlyArray<{readonly id: string; readonly label: string}>;
    active: string;
    progress: number;
    sourceLabel?: string;
    categoryLabel?: string;
}>(), {sourceLabel: "", categoryLabel: ""});

const emit = defineEmits<{
    jump: [id: string];
}>();

const text = useCosmosText();
const activeIndex = computed(() => Math.max(0, props.entries.findIndex((entry) => entry.id === props.active)));
const progressWidth = computed(() => `${String(Math.min(100, Math.max(0, props.progress)))}%`);
</script>

<template>
    <!-- 左侧独立纸墨目录栏：阅读进度优雅收进目录顶部小卡片，绝不在精读浮岛顶边圆角处画进度线 -->
    <nav class="flex h-full flex-col gap-4" :aria-label="text.t('sheet.toc')" data-cosmos-toc>
        <div
            class="flex flex-col gap-2 rounded-[15px] border border-[var(--cosmos-line)] px-3.5 py-3"
            style="background: var(--bg-panel);"
            data-cosmos-progress
        >
            <div class="flex items-center justify-between text-[11.5px]" style="color: var(--text-secondary);">
                <span>{{ text.t("sheet.label") }}</span>
                <span class="font-[family-name:var(--font-mono)] font-semibold tabular-nums" style="color: var(--accent-text);">{{ text.t("sheet.progress", {n: props.progress}) }}</span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full" style="background: var(--bg-subtle);" aria-hidden="true">
                <div
                    class="h-full rounded-full transition-[width] duration-[var(--motion-fast)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                    :style="{width: progressWidth, background: 'var(--accent-main)'}"
                />
            </div>
        </div>

        <div class="px-2 text-[11.5px] font-medium" style="color: var(--text-muted);">{{ text.t("sheet.toc") }}</div>

        <ul class="relative flex flex-col gap-1">
            <li
                v-if="props.entries.length > 0"
                aria-hidden="true"
                class="pointer-events-none absolute left-0 top-0 h-8 w-full rounded-[10px] transition-transform duration-[var(--motion-move)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                :style="{transform: `translateY(${activeIndex * 36}px)`, background: 'var(--accent-bg)'}"
            />
            <li v-for="entry in props.entries" :key="entry.id" class="relative">
                <button
                    type="button"
                    class="flex h-8 w-full items-center gap-2 rounded-[10px] px-2.5 text-left text-[12.5px] transition-colors duration-[var(--motion-fast)]"
                    :style="{color: entry.id === props.active ? 'var(--accent-text)' : 'var(--text-secondary)', fontWeight: entry.id === props.active ? 500 : 400}"
                    :aria-current="entry.id === props.active ? 'location' : undefined"
                    :title="entry.label"
                    :data-cosmos-toc-entry="entry.id"
                    @click="emit('jump', entry.id)"
                >
                    <span class="size-1.5 shrink-0 rounded-full" :style="{background: entry.id === props.active ? 'var(--accent-main)' : 'var(--border-strong)'}" />
                    <span class="min-w-0 truncate">{{ entry.label }}</span>
                </button>
            </li>
        </ul>

        <div
            v-if="props.sourceLabel !== '' || props.categoryLabel !== ''"
            class="mt-auto flex flex-col gap-1 rounded-[14px] px-3.5 py-3 text-xs"
            style="background: var(--bg-subtle); color: var(--text-secondary);"
        >
            <span v-if="props.categoryLabel !== ''" class="font-medium" style="color: var(--accent-text);">{{ props.categoryLabel }}</span>
            <span v-if="props.sourceLabel !== ''" class="truncate" style="color: var(--text-muted);">{{ props.sourceLabel }}</span>
        </div>
    </nav>
</template>
