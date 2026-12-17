<script setup lang="ts" generic="Id extends string">
import {Button} from "@notnotype/nb-ui/components";

import type {DiscoverChip} from "./model";

defineProps<{
    /** 结果数或“正在加载…”；播报给读屏。 */
    readonly summary: string;
    /** 已选的条件：标签、状态、标注与非默认排序，各一枚；搜索词不在其中（它在页面标题里）。 */
    readonly chips: readonly DiscoverChip<Id>[];
    /** 有任何条件（含只有搜索词）时才给“清除筛选”。 */
    readonly clearable: boolean;
    /** 芯片组的读屏名称，例如“已选条件”。 */
    readonly chipsLabel: string;
    /** “清除筛选”按钮的文字。 */
    readonly clearLabel: string;
}>();

const emit = defineEmits<{
    (event: "remove", id: Id): void;
    (event: "clear"): void;
}>();
</script>

<template>
    <div class="dc-summary" data-discover-summary-row>
        <span class="dc-summary__text" role="status" aria-live="polite" data-discover-total>{{ summary }}</span>

        <div v-if="chips.length > 0" class="dc-summary__chips" role="group" :aria-label="chipsLabel">
            <button
                v-for="chip in chips"
                :key="chip.id"
                type="button"
                class="dc-summary__chip nb-ui-focus-ring box-border inline-flex h-6 max-w-full shrink-0 cursor-pointer items-center gap-[var(--space-2)] whitespace-nowrap rounded-[var(--radius-tag)] border-[length:var(--border-w)] border-[var(--border-color)] bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] px-2 text-[length:var(--text-xs)] [font-weight:var(--weight-medium)] text-[var(--text-main)] select-none transition-[background-color,color,border-color,transform] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] hover:bg-[color-mix(in_srgb,var(--text-main)_14%,transparent)] motion-safe:active:scale-[0.97]"
                :aria-label="chip.removeLabel"
                :data-discover-chip="chip.id"
                @click="emit('remove', chip.id)"
            >
                <span class="min-w-0 truncate">{{ chip.label }}</span>
                <span class="dc-summary__chip-close i-lucide-x h-3 w-3 shrink-0 opacity-60 transition-opacity [transition-duration:var(--motion-fast)]" aria-hidden="true" />
            </button>
        </div>

        <Button v-if="clearable" variant="ghost" size="xs" class="dc-summary__clear" data-discover-clear @click="emit('clear')">
            {{ clearLabel }}
        </Button>
    </div>
</template>

<style scoped>
/* 定高：条件增减、换行都不推动下面的列表；36 里含芯片焦点光环上下的余量。 */
.dc-summary {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    height: 36px;
    margin-top: var(--space-2);
    margin-bottom: var(--space-3);
    min-width: 0;
    user-select: none;
}

.dc-summary__text {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 芯片多了横向滚，不换行：换行会撑高这一行。 */
.dc-summary__chips {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding-block: var(--space-2);
    overflow-x: auto;
    scrollbar-width: none;
}

.dc-summary__chips::-webkit-scrollbar {
    display: none;
}

.dc-summary__clear {
    flex: none;
    margin-left: auto;
}

.dc-summary__chip:hover .dc-summary__chip-close,
.dc-summary__chip:focus-visible .dc-summary__chip-close {
    opacity: 1;
}
</style>
