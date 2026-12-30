<script setup lang="ts">
/**
 * 状态栏的一项（内部零件，`AgentStatusBar` 用）：上下文、用量、费用、模型或宿主的项，画在左边右边都一样。画不画由状态栏按
 * `useStatusData` 的 `presentBuiltin` 定，这里只管画。
 */
import {computed} from "vue";
import type {Component} from "vue";

import {formatTokens} from "../../process-summary";
import type {AgentConversationContext} from "../../types";
import {useAgentText} from "../host";
import RenderGuard from "../parts/RenderGuard.vue";
import AgentContextMeter from "./AgentContextMeter.vue";
import AgentUsageTrigger from "./AgentUsageTrigger.vue";
import {useStatusData} from "./status-data";

const props = defineProps<{
    ctx: AgentConversationContext;
    id: string;
    /** 宿主项的组件；内置项不给。 */
    host?: Component | undefined;
}>();

const emit = defineEmits<{(e: "inspect"): void}>();

const {t} = useAgentText();
const {usage, hasContextLimit, costText, costTitle, detail, cachePercent, modelText} = useStatusData(() => props.ctx);
/** 看得见的只有数字：读屏名写全是什么。 */
const usageLabel = computed(() => `${t("usage.session")}：${detail.value}`);
const costLabel = computed(() => `${t("usage.cost")}：${costText.value ?? ""}`);
const inspectable = () => props.ctx.interaction.canInspectContext === true;
</script>

<template>
    <template v-if="props.id === 'context'">
        <AgentContextMeter v-if="hasContextLimit" :used="usage.contextTokens" :limit="usage.contextLimit!" :interactive="inspectable()" @inspect="emit('inspect')" />
        <span v-else class="acv-status-item__context">{{ formatTokens(usage.contextTokens) }}</span>
    </template>
    <!-- 用量与费用点开是同一张明细；箭头画在这一组的最后一项上（有费用就是费用）。 -->
    <AgentUsageTrigger v-else-if="props.id === 'usage'" :ctx="props.ctx" :label="usageLabel" data-status-usage>
        <span>{{ formatTokens(usage.totalTokens) }}<span class="acv-status-item__unit">{{ ` ${t("usage.unit")}` }}</span></span>
        <template v-if="cachePercent !== null">
            <span class="acv-status-item__sep" aria-hidden="true" />
            <span data-status-cache>{{ t("status.cache", {percent: cachePercent}) }}</span>
        </template>
        <span v-if="costText === null" class="i-lucide-chevron-down acv-status-item__chevron" aria-hidden="true" />
    </AgentUsageTrigger>
    <AgentUsageTrigger v-else-if="props.id === 'cost'" :ctx="props.ctx" :label="costLabel" :class="{'is-warn': usage.costState === 'warned'}" :title="costTitle" data-status-cost>
        {{ costText }}<span class="i-lucide-chevron-down acv-status-item__chevron" aria-hidden="true" />
    </AgentUsageTrigger>
    <span v-else-if="props.id === 'model'" class="acv-status-item__metric" data-status-model>{{ modelText }}</span>
    <RenderGuard v-else :source="`statusItem:${props.id}`">
        <component :is="props.host" :ctx="props.ctx" />
        <template #fallback />
    </RenderGuard>
</template>

<style scoped>
.acv-status-item__metric {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    font-variant-numeric: tabular-nums;
}

.is-warn {
    color: var(--status-warning);
}

.acv-status-item__sep {
    flex: none;
    width: 1px;
    height: 9px;
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.acv-status-item__chevron {
    flex: none;
    width: 11px;
    height: 11px;
    margin-left: -2px;
}

/* 容器是状态栏自己。 */
@container (max-width: 340px) {
    .acv-status-item__unit {
        display: none;
    }
}
</style>
