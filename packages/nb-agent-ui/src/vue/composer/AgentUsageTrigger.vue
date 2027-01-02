<script setup lang="ts">
/** 状态栏里的用量按钮（同名 .md）：写几个核心数字，点开看这场对话的完整构成。 */
import {ref, shallowRef} from "vue";
import {Popover} from "@notnotype/nb-ui/components";

import type {AgentConversationContext} from "../../types";
import {useAgentText} from "../host";
import AgentUsageCard from "../stream/AgentUsageCard.vue";

/** 根是按钮加浮层两个节点：attrs 落在按钮上。 */
defineOptions({name: "AgentUsageTrigger", inheritAttrs: false});

const props = defineProps<{ctx: AgentConversationContext; label: string; title?: string}>();

const {t} = useAgentText();
const open = ref(false);
const anchor = shallowRef<HTMLElement | null>(null);
</script>

<template>
    <button ref="anchor" type="button" class="acv-usage-trigger nb-ui-focus-ring" aria-haspopup="dialog" :aria-expanded="open" :aria-label="props.label" :title="props.title" v-bind="$attrs" @click="open = !open">
        <slot />
    </button>
    <Popover :open="open && anchor !== null" :anchor="anchor" side="top" align="end" :label="t('usage.session')" content-class="acv-usage-trigger__card" @update:open="(next: boolean) => (open = next)">
        <AgentUsageCard
            :title="t('usage.session')"
            :usage="{input: props.ctx.usage.input ?? 0, output: props.ctx.usage.output ?? 0, cacheRead: props.ctx.usage.cacheRead, cacheWrite: props.ctx.usage.cacheWrite}"
            :cost="props.ctx.usage.cost"
            :currency="props.ctx.usage.currency"
            bare
        />
    </Popover>
</template>

<style scoped>
.acv-usage-trigger {
    display: inline-flex;
    height: 20px;
    align-items: center;
    gap: 6px;
    padding: 0 4px;
    border-radius: var(--radius-button-sm);
    color: inherit;
    font: inherit;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-usage-trigger:hover,
.acv-usage-trigger[aria-expanded="true"] {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

:global(.acv-usage-trigger__card) {
    width: min(320px, 92vw);
    padding: 11px 13px 12px;
}
</style>
