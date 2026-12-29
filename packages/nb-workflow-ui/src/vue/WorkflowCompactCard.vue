<script setup lang="ts">
/** 紧凑运行卡（同名 .md）：放在对话气泡这类窄处，固定两行，不画大图。 */
import {Button} from "@notnotype/nb-ui/components";
import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatDuration} from "../format";
import {useWorkflowText} from "./text";
import type {WorkflowRunTone} from "./types";
import WorkflowMiniChain from "./WorkflowMiniChain.vue";

withDefaults(defineProps<{
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    /** 图还没读到时第二行左边写什么；不给就空着。 */
    note?: string;
    /** 能不能打开运行图；宿主没有地方放图时关掉。 */
    openable?: boolean;
}>(), {statusText: undefined, graph: null, durationMs: null, note: "", openable: true});
const emit = defineEmits<{
    /** 打开完整的运行图；点进度链上的点时带上那个节点。 */
    (event: "open", nodeId: string | null): void;
}>();

const {t} = useWorkflowText();
</script>

<template>
    <div class="compact-card" :data-tone="tone" data-workflow-card>
        <div class="compact-card__line">
            <span class="compact-card__title" :title="title">{{ title }}</span>
            <span class="compact-card__status" role="status"><span class="compact-card__dot" aria-hidden="true"></span>{{ statusText ?? t(`run.${tone}`) }}</span>
            <span v-if="durationMs !== null" class="compact-card__time">{{ formatDuration(durationMs) }}</span>
        </div>
        <div class="compact-card__line">
            <WorkflowMiniChain v-if="graph !== null && graph.nodes.length > 0" :graph="graph" :max-steps="7" @select="(id) => emit('open', id)" />
            <span v-else class="compact-card__note">{{ note }}</span>
            <Button v-if="openable" class="compact-card__open" size="xs" variant="ghost" data-workflow-open @click="emit('open', null)">{{ t("run.open") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.compact-card {
    --tone: var(--accent-main);
    display: grid;
    gap: var(--space-1);
    box-sizing: border-box;
    width: 100%;
    max-width: 320px;
    padding: var(--space-4) var(--space-5);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow: var(--paper-shadow);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.compact-card[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.compact-card[data-tone="completed"] {
    --tone: var(--status-success);
}

.compact-card[data-tone="failed"] {
    --tone: var(--status-danger);
}

.compact-card[data-tone="stopped"] {
    --tone: var(--text-muted);
}

.compact-card__line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: 24px;
}

.compact-card__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--tone);
    transition: background-color var(--motion-base) var(--ease-layout);
}

.compact-card__title {
    overflow: hidden;
    min-width: 0;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.compact-card__status,
.compact-card__time {
    flex: none;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.compact-card__status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin-inline-start: auto;
}

.compact-card__time {
    font-variant-numeric: tabular-nums;
}

.compact-card__note {
    overflow: hidden;
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.compact-card__open {
    flex: none;
    margin-inline: auto calc(var(--space-4) * -1);
}
</style>
