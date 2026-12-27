<script setup lang="ts">
/** “工作流”视图（同名 .md）：没有打开的运行时列出这部作品的运行，打开一次就换成它的运行图。 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {EmptyState, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {formatDuration} from "@notnotype/nb-workflow-ui";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {shortTime} from "nbook/shared/short-time";
import {useSecondClock} from "nbook/ui/second-clock";

import type {FlowRunSummary, WorkflowRunHandle} from "../../shared/contracts";
import {isLive, runDuration, stateText, toneOf} from "../run-state";
import {useWorkflowRunText} from "../text";
import type {RunsUiSession} from "../runs-ui";
import WorkflowRunPanel from "./WorkflowRunPanel.vue";

const props = defineProps<{context: ViewContext; session: RunsUiSession}>();

const text = useWorkflowRunText();
const port = useText();

const runs = computed(() => props.session.runs.value);
const now = useSecondClock(() => props.context.visible.value && runs.value.some(isLive));
const titleOf = (run: FlowRunSummary): string => (run.title === null ? run.flow : port.t(run.title));

/** 视图看不见时放掉订阅：图与文字一直在推，没人看就不收。 */
const handle = shallowRef<WorkflowRunHandle | null>(null);
watch([() => props.session.opened.value?.run ?? null, () => props.context.visible.value], ([run, visible]) => {
    if (handle.value?.run === run && visible) return;
    handle.value?.release();
    handle.value = run === null || !visible ? null : props.session.track(run);
}, {immediate: true});
onBeforeUnmount(() => handle.value?.release());

const parts = computed(() => {
    const flow = handle.value?.summary.value?.flow;
    return flow === undefined ? null : props.session.partsOf(flow);
});
</script>

<template>
    <div class="runs-view" data-workflow-runs>
        <template v-if="session.opened.value !== null">
            <div v-if="handle !== null" class="runs-view__open">
                <WorkflowRunPanel :key="handle.run" :handle="handle" :parts="parts" :selected="session.opened.value.node" @update:selected="session.selectNode">
                    <template #lead><IconButton size="sm" icon-class="i-lucide-arrow-left" :title="text('run.back')" data-workflow-back @click="session.show(null)" /></template>
                </WorkflowRunPanel>
            </div>
        </template>
        <ul v-else-if="runs.length > 0" class="runs-view__list" role="list" :aria-label="text('list.label')">
            <li v-for="run in runs" :key="run.run">
                <button type="button" class="runs-view__row nb-ui-focus-ring-inset" :data-tone="toneOf(run.state)" data-workflow-row @click="session.show(run.run)">
                    <span class="runs-view__dot" aria-hidden="true"></span>
                    <span class="runs-view__title" :title="titleOf(run)">{{ titleOf(run) }}</span>
                    <span class="runs-view__state">{{ port.t(stateText(run.state)) }}</span>
                    <span class="runs-view__time">{{ isLive(run) ? formatDuration(runDuration(run, now)) : shortTime(run.endedAt ?? run.updatedAt, now, port.locale.value, text('list.yesterday')) }}</span>
                </button>
            </li>
        </ul>
        <EmptyState v-else icon-class="i-lucide-workflow" :title="text(session.bound ? 'list.empty' : 'list.noProject')" />
    </div>
</template>

<style scoped>
.runs-view {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.runs-view__open {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

.runs-view__list {
    overflow: auto;
    flex: 1;
    margin: 0;
    padding: var(--space-3);
    list-style: none;
}

.runs-view__row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    min-height: 34px;
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.runs-view__row:hover {
    background: var(--bg-hover);
}

.runs-view__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--text-muted);
}

.runs-view__row[data-tone="running"] .runs-view__dot {
    background: var(--accent-main);
}

.runs-view__row[data-tone="waiting"] .runs-view__dot {
    background: var(--status-warning);
}

.runs-view__row[data-tone="completed"] .runs-view__dot {
    background: var(--status-success);
}

.runs-view__row[data-tone="failed"] .runs-view__dot {
    background: var(--status-danger);
}

.runs-view__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.runs-view__state,
.runs-view__time {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
</style>
