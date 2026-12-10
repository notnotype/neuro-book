<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";

import {useNovelsText} from "../../text";
import type {DiscoverChip, DiscoverChipId} from "./model";

defineProps<{
    /** 结果数或“正在加载…”；播报给读屏。 */
    readonly summary: string;
    /** 已选的条件：标签、状态、标注与非默认排序，各一枚；搜索词不在其中（它在页面标题里）。 */
    readonly chips: readonly DiscoverChip[];
    /** 有任何条件（含只有搜索词）时才给“清除筛选”。 */
    readonly clearable: boolean;
}>();

const emit = defineEmits<{
    (event: "remove", id: DiscoverChipId): void;
    (event: "clear"): void;
}>();

const t = useNovelsText();
</script>

<template>
    <div class="dc-summary" data-discover-summary-row>
        <span class="dc-summary__text" role="status" aria-live="polite" data-library-total>{{ summary }}</span>

        <div v-if="chips.length > 0" class="dc-summary__chips" role="group" :aria-label="t('library.activeFilters')">
            <!-- 可移除的芯片 nb-ui 还没有（w00063 t20），先用 xs 的 Button 加关闭图标。 -->
            <Button
                v-for="chip in chips"
                :key="chip.id"
                variant="subtle"
                size="xs"
                class="dc-summary__chip"
                :aria-label="chip.removeLabel"
                :data-discover-chip="chip.id"
                @click="emit('remove', chip.id)"
            >
                <span>{{ chip.label }}</span>
                <span class="i-lucide-x dc-summary__chip-close" aria-hidden="true" />
            </Button>
        </div>

        <Button v-if="clearable" variant="ghost" size="xs" class="dc-summary__clear" data-discover-clear @click="emit('clear')">
            {{ t("library.clearFilters") }}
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

.dc-summary__chip {
    flex: none;
    gap: var(--space-2);
}

.dc-summary__chip-close {
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.dc-summary__clear {
    flex: none;
    margin-left: auto;
}
</style>
