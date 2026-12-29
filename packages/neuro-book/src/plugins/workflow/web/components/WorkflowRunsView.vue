<script setup lang="ts">
/** 底部面板“工作流”运行列表视图（同名 .md）：列出这部作品的运行，点任意一行在中间主画布打开它的完整活态拓扑图标签页。 */
import {computed} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";
import {formatDuration} from "@notnotype/nb-workflow-ui";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {shortTime} from "nbook/shared/short-time";
import {useSecondClock} from "nbook/ui/second-clock";

import type {FlowRunSummary} from "../../shared/contracts";
import {isLive, runDuration, stateText, toneOf} from "../run-state";
import {useWorkflowRunText} from "../text";
import type {RunsUiSession} from "../runs-ui";

const props = defineProps<{
    context: ViewContext;
    session: RunsUiSession;
    onOpenRun?: (run: string) => void;
}>();

const text = useWorkflowRunText();
const port = useText();

const runs = computed(() => props.session.runs.value);
const activeRun = computed(() => props.session.opened.value?.run ?? null);
const now = useSecondClock(() => props.context.visible.value && runs.value.some(isLive));
const titleOf = (run: FlowRunSummary): string => (run.title === null ? run.flow : port.t(run.title));

function pick(run: string): void {
    props.session.show(run);
    props.onOpenRun?.(run);
}
</script>

<template>
    <div class="runs-view select-none" data-workflow-runs>
        <ul v-if="runs.length > 0" class="runs-view__list" role="list" :aria-label="text('list.label')">
            <li v-for="run in runs" :key="run.run">
                <button
                    type="button"
                    class="runs-view__row nb-ui-focus-ring-inset"
                    :class="{'runs-view__row--active': activeRun === run.run}"
                    :aria-current="activeRun === run.run ? 'true' : undefined"
                    :data-tone="toneOf(run.state)"
                    :data-run="run.run"
                    data-workflow-row
                    @click="pick(run.run)"
                >
                    <span class="runs-view__dot" aria-hidden="true"></span>
                    <span class="runs-view__title" :title="titleOf(run)">{{ titleOf(run) }}</span>
                    <span class="runs-view__state">{{ port.t(stateText(run.state)) }}</span>
                    <span class="runs-view__time">{{ isLive(run) ? formatDuration(runDuration(run, now)) : shortTime(run.endedAt ?? run.updatedAt, now, port.locale.value, text('list.yesterday')) }}</span>
                </button>
            </li>
        </ul>
        <div v-else class="runs-view__empty" role="status" data-workflow-empty>
            <span class="runs-view__empty-icon i-lucide-workflow" aria-hidden="true"></span>
            <p class="runs-view__empty-text">{{ text(session.bound ? "list.empty" : "list.noProject") }}</p>
        </div>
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

.runs-view__list {
    overflow: auto;
    flex: 1;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    list-style: none;
}

.runs-view__row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    height: 36px;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.runs-view__row:hover {
    background: var(--bg-hover);
}

.runs-view__row--active,
.runs-view__row--active:hover {
    background: var(--accent-bg);
}

.runs-view__dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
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

.runs-view__empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    color: var(--text-secondary);
    text-align: center;
}

.runs-view__empty-icon {
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.runs-view__empty-text {
    margin: 0;
    font-size: var(--text-xs);
}
</style>
