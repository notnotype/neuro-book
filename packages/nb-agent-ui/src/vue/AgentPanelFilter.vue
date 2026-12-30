<script setup lang="ts">
/** 会话面板的过滤按钮（同名 .md）：选了几个条件写在角上，不多占一行。 */
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {useAgentText} from "./text";

const props = defineProps<{items: readonly DropdownMenuItemData[]; active: number}>();
const emit = defineEmits<{select: [id: string]}>();
const {t} = useAgentText();
</script>

<template>
    <DropdownMenu :items="[...props.items]" align="end" @select="emit('select', $event)">
        <span class="acv-panel-filter">
            <IconButton icon-class="i-lucide-list-filter" size="xs" :class="{'acv-panel-filter__on': props.active > 0}" :title="t('panel.filter')" :aria-label="t('panel.filter')" data-panel-filter />
            <span v-if="props.active > 0" class="acv-panel-filter__count" data-panel-filter-count>{{ props.active }}</span>
        </span>
    </DropdownMenu>
</template>

<style scoped>
.acv-panel-filter {
    position: relative;
    display: inline-flex;
}

.acv-panel-filter__on {
    color: var(--accent-text);
}

.acv-panel-filter__count {
    position: absolute;
    top: -3px;
    right: -3px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: var(--text-2xs);
    line-height: 14px;
    text-align: center;
    pointer-events: none;
}
</style>
