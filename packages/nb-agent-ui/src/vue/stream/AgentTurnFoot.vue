<script setup lang="ts">
/** 轮末汇总（同名 .md）：气泡外面单独一行，左边是改动的文件，右边是这一轮的用时、用量与费用；两边都能就地展开明细。 */
import {computed, ref, useId} from "vue";

import type {TurnMetrics} from "../../conversation-turns";
import {formatCost, formatDuration, formatTokens} from "../../process-summary";
import type {FileChangeView} from "../../registry";
import {useAgentText} from "../host";
import AgentFileChanges from "./AgentFileChanges.vue";
import AgentUsageCard from "./AgentUsageCard.vue";

defineOptions({name: "AgentTurnFoot"});

const props = defineProps<{
    files: readonly FileChangeView[];
    metrics: TurnMetrics;
    currency: "USD" | "CNY";
}>();

const emit = defineEmits<{(e: "open", path: string): void}>();

const {t} = useAgentText();
const cardId = useId();
const listId = useId();

const filesOpen = ref(false);
const usageOpen = ref(false);

const many = computed(() => props.files.length > 1);
/** 几个文件的合计；有一个文件的行数未知时不写合计，免得像是全部。 */
const sum = computed(() => {
    if (props.files.some((file) => file.added === null || file.removed === null)) return null;
    return {added: props.files.reduce((total, file) => total + (file.added ?? 0), 0), removed: props.files.reduce((total, file) => total + (file.removed ?? 0), 0)};
});

const duration = computed(() => (props.metrics.durationMs === null ? null : formatDuration(props.metrics.durationMs)));
const cost = computed(() => (props.metrics.cost === null ? null : formatCost(props.metrics.cost, props.currency)));
const usage = computed(() => props.metrics.usage);
</script>

<template>
    <footer v-if="props.files.length > 0 || usage !== null || duration !== null" class="acv-foot" data-turn-foot>
        <div class="acv-foot__row">
            <button v-if="many" type="button" class="acv-foot__files nb-ui-focus-ring" :aria-expanded="filesOpen" :aria-controls="listId" data-turn-files @click="filesOpen = !filesOpen">
                <span class="i-lucide-file-diff acv-foot__icon" aria-hidden="true" />
                <span class="acv-foot__files-label">{{ t("fileChanges.title", {count: props.files.length}) }}</span>
                <template v-if="sum !== null">
                    <span class="acv-foot__sep" aria-hidden="true" />
                    <span class="acv-foot__added">+{{ sum.added }}</span>
                    <span class="acv-foot__removed">−{{ sum.removed }}</span>
                </template>
                <span class="i-lucide-chevron-down acv-foot__chevron" aria-hidden="true" />
            </button>
            <AgentFileChanges v-else-if="props.files.length === 1" class="acv-foot__single" :files="[...props.files]" @open="emit('open', $event)" />

            <button v-if="usage !== null" type="button" class="acv-foot__usage nb-ui-focus-ring" :aria-expanded="usageOpen" :aria-controls="cardId" :title="t('usage.open')" data-turn-usage @click="usageOpen = !usageOpen">
                <template v-if="duration !== null"><span>{{ duration }}</span><span class="acv-foot__sep" aria-hidden="true" /></template>
                <span>{{ formatTokens(props.metrics.tokens ?? 0) }}<span class="acv-foot__unit">{{ ` ${t("usage.unit")}` }}</span></span>
                <template v-if="cost !== null"><span class="acv-foot__sep" aria-hidden="true" /><span class="acv-foot__cost">{{ cost }}</span></template>
                <span class="i-lucide-chevron-down acv-foot__chevron" aria-hidden="true" />
            </button>
            <span v-else-if="duration !== null" class="acv-foot__plain" data-turn-usage>{{ t("usage.duration", {value: duration}) }}</span>
        </div>
        <Transition name="nb-ui-expand">
            <div v-if="many && filesOpen" :id="listId" class="nb-ui-expand">
                <div><AgentFileChanges class="acv-foot__list" :files="[...props.files]" @open="emit('open', $event)" /></div>
            </div>
        </Transition>
        <Transition name="nb-ui-expand">
            <div v-if="usageOpen && usage !== null" :id="cardId" class="nb-ui-expand">
                <div><AgentUsageCard class="acv-foot__card" :title="t('usage.turn')" :usage="usage" :cost="props.metrics.cost" :currency="props.currency" /></div>
            </div>
        </Transition>
    </footer>
</template>

<style scoped>
.acv-foot {
    min-width: 0;
    margin: 6px 0 0 var(--nb-agent-block-indent, 24px);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.acv-foot__row {
    display: flex;
    min-width: 0;
    min-height: 22px;
    align-items: center;
    gap: 8px;
}

/* 左边让位、右边不让：窄时先省略文件名，用量的数字始终写全。 */
.acv-foot__single,
.acv-foot__files {
    min-width: 0;
    flex: 0 1 auto;
}

.acv-foot__files,
.acv-foot__usage {
    display: inline-flex;
    height: 22px;
    align-items: center;
    gap: 5px;
    padding: 0 7px 0 6px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--border-color) 88%, transparent);
    border-radius: var(--radius-button-sm);
    background: var(--surface-elevated, var(--bg-input));
    color: var(--text-secondary);
    font: inherit;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-foot__files:hover {
    border-color: var(--border-strong);
    color: var(--text-main);
}

.acv-foot__files-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.acv-foot__usage {
    flex: none;
    gap: 6px;
    margin-left: auto;
    padding: 0 5px 0 7px;
    border-color: transparent;
    background: transparent;
    color: var(--text-muted);
}

.acv-foot__usage:hover,
.acv-foot__usage[aria-expanded="true"] {
    border-color: color-mix(in srgb, var(--border-color) 88%, transparent);
    background: color-mix(in srgb, var(--bg-subtle) 58%, var(--panel-surface));
    color: var(--text-secondary);
}

.acv-foot__plain {
    margin-left: auto;
    padding-right: 6px;
    color: var(--text-muted);
}

.acv-foot__icon,
.acv-foot__chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.acv-foot__chevron {
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .acv-foot__chevron {
    transform: rotate(180deg);
}

.acv-foot__sep {
    flex: none;
    width: 1px;
    height: 9px;
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.acv-foot__cost {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.acv-foot__added {
    color: var(--status-success);
}

.acv-foot__removed {
    color: var(--status-danger);
}

.acv-foot__list,
.acv-foot__card {
    margin-top: 6px;
}

/* 容器是消息这一列（AgentConversationTurn 的 `.acv-message`）。 */
@container (max-width: 380px) {
    .acv-foot__unit {
        display: none;
    }

    .acv-foot__usage {
        gap: 5px;
    }
}
</style>
