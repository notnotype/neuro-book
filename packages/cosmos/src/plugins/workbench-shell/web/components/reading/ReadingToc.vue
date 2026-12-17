<script setup lang="ts">
import {computed} from "vue";

import {useCosmosText} from "../../text";

const props = defineProps<{
    entries: ReadonlyArray<{readonly id: string; readonly label: string}>;
    active: string;
    progress: number;
}>();

const emit = defineEmits<{
    jump: [id: string];
}>();

const text = useCosmosText();
const activeIndex = computed(() => Math.max(0, props.entries.findIndex((entry) => entry.id === props.active)));
</script>

<template>
    <nav class="sticky top-6 flex flex-col gap-3" :aria-label="text.t('sheet.toc')" data-cosmos-toc>
        <span class="cosmos-pill cosmos-pill-pine self-start tabular-nums" data-cosmos-progress>{{ text.t("sheet.progress", {n: props.progress}) }}</span>
        <div class="text-[length:var(--text-2xs)] font-semibold" style="color: var(--text-muted);">{{ text.t("sheet.toc") }}</div>
        <ul class="relative flex flex-col">
            <li
                aria-hidden="true"
                class="pointer-events-none absolute left-0 top-0 h-8 w-full rounded-[var(--radius-control)] transition-transform duration-[var(--motion-move)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                :style="{transform: `translateY(${activeIndex * 32}px)`, background: 'var(--accent-bg)'}"
            />
            <li v-for="entry in props.entries" :key="entry.id" class="relative">
                <button
                    type="button"
                    class="flex h-8 w-full items-center gap-2 rounded-[var(--radius-control)] px-2 text-left text-xs transition-colors duration-[var(--motion-fast)]"
                    :style="{color: entry.id === props.active ? 'var(--accent-text)' : 'var(--text-secondary)'}"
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
    </nav>
</template>
