<script setup lang="ts">
/** 耗时时间线（同名 .md）：分组与横坐标来自核心的 `buildTimeline`，这里只画成表格一样对齐的行。 */
import {computed} from "vue";

import type {WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatDuration} from "../format";
import {buildTimeline} from "../timeline";
import {useWorkflowText} from "./text";
import {BOLT_PATH, KIND_TEXT, nodeTone, TONE_TEXT} from "./types";

const props = defineProps<{
    graph: WorkflowGraphSnapshot;
    selected?: string | null;
    now?: number;
    stageLabels?: Readonly<Record<string, string>>;
}>();
const emit = defineEmits<{(event: "select", nodeId: string | null): void}>();

const {t} = useWorkflowText();
const model = computed(() => buildTimeline(props.graph, {now: props.now ?? props.graph.updatedAt, ...(props.stageLabels === undefined ? {} : {stageLabels: props.stageLabels})}));

const percent = (value: number): string => `${Math.round(value * 10_000) / 100}%`;
const toneOf = (node: WorkflowGraphNode) => nodeTone(node, node.status);
const groupLabel = (label: string | null, round: number | null): string => (label === null ? t("timeline.steps") : round === null ? label : t("timeline.round", {label, round}));
const metaOf = (node: WorkflowGraphNode): string => [node.actorTag ?? t(KIND_TEXT[node.kind]), ...(node.status === "completed" ? [] : [t(TONE_TEXT[toneOf(node)])])].join(" · ");
</script>

<template>
    <div class="timeline" role="group" :aria-label="t('timeline.label')" data-workflow-timeline>
        <p v-if="model.groups.length === 0" class="timeline__empty">{{ t("timeline.empty") }}</p>
        <template v-else>
            <div class="timeline__row timeline__axis" aria-hidden="true">
                <span>{{ t("timeline.node") }}</span>
                <span class="timeline__ticks">
                    <span v-for="tick in model.ticks" :key="tick.ms" class="timeline__tick" :style="{left: percent(tick.at)}">{{ formatDuration(tick.ms) }}</span>
                </span>
                <span class="timeline__time">{{ t("timeline.duration") }}</span>
            </div>
            <section v-for="group in model.groups" :key="group.key" class="timeline__group" :data-workflow-timeline-group="group.key">
                <h4 class="timeline__stage">{{ groupLabel(group.label, group.round) }}</h4>
                <button
                    v-for="row in group.rows"
                    :key="row.node.nodeId"
                    type="button"
                    class="timeline__row timeline__item nb-ui-focus-ring-inset"
                    :data-tone="toneOf(row.node)"
                    :data-kind="row.node.kind"
                    :aria-pressed="row.node.nodeId === selected"
                    :data-workflow-timeline-row="row.node.nodeId"
                    @click="emit('select', row.node.nodeId === selected ? null : row.node.nodeId)"
                >
                    <span class="timeline__name">
                        <span class="timeline__label">
                            <span class="timeline__dot" aria-hidden="true"></span>
                            <span class="timeline__text" :title="row.node.label">{{ row.node.label }}</span>
                            <svg v-if="row.node.cacheHit" class="timeline__bolt" viewBox="0 0 16 16" role="img" :aria-label="t('node.cacheHit')"><path :d="BOLT_PATH" /></svg>
                        </span>
                        <span class="timeline__meta">{{ metaOf(row.node) }}</span>
                    </span>
                    <span class="timeline__track">
                        <span v-for="gap in model.breaks" :key="gap.at" class="timeline__break" :style="{left: percent(gap.at)}" aria-hidden="true"></span>
                        <span v-if="row.bar !== null" class="timeline__bar" :style="{left: percent(row.bar.start), width: percent(row.bar.length)}"></span>
                    </span>
                    <span class="timeline__time">{{ row.durationMs === null ? "–" : formatDuration(row.durationMs) }}</span>
                </button>
            </section>
            <p v-for="gap in model.breaks" :key="gap.at" class="timeline__waited" data-workflow-timeline-break>{{ t("timeline.waited", {duration: formatDuration(gap.ms)}) }}</p>
        </template>
    </div>
</template>

<style scoped>
.timeline {
    container-type: inline-size;
    flex: 1 1 auto;
    padding: 10px 18px 14px;
    background: var(--paper-surface);
}

.timeline__empty {
    margin: 0;
    padding: var(--space-7);
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

.timeline__row {
    display: grid;
    grid-template-columns: minmax(120px, 188px) minmax(0, 1fr) 64px;
    align-items: center;
    column-gap: var(--space-6);
    width: 100%;
    padding: var(--space-3) var(--space-4);
}

.timeline__axis {
    padding-block: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--border-color);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.timeline__ticks {
    position: relative;
    height: 1.4em;
    font-variant-numeric: tabular-nums;
}

.timeline__tick {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
}

.timeline__tick:first-child {
    transform: none;
}

.timeline__time {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
}

.timeline__stage {
    margin: 0;
    padding: var(--space-5) var(--space-4) var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.timeline__item {
    --tone: var(--status-success);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.timeline__item:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.timeline__item[aria-pressed="true"] {
    background: var(--surface-subtle-on-paper);
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--accent-main) 24%, transparent);
}

.timeline__item[data-tone="running"] {
    --tone: var(--status-info);
}

.timeline__item[data-tone="waiting"],
.timeline__item[data-kind="human_gate"] {
    --tone: var(--status-warning);
}

.timeline__item[data-tone="failed"] {
    --tone: var(--status-danger);
}

.timeline__item:is([data-tone="pending"], [data-tone="skipped"], [data-tone="cancelled"], [data-tone="rolled_back"]) {
    --tone: var(--text-muted);
}

.timeline__name,
.timeline__label {
    min-width: 0;
}

.timeline__label {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
}

.timeline__text,
.timeline__meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.timeline__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--tone);
}

.timeline__item:is([data-tone="pending"], [data-tone="skipped"], [data-tone="rolled_back"]) .timeline__dot {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--tone);
}

.timeline__item[data-kind="human_gate"] .timeline__dot {
    border-radius: 0;
    transform: rotate(45deg);
}

.timeline__bolt {
    flex: none;
    width: 13px;
    height: 13px;
    fill: var(--status-success);
}

.timeline__meta {
    display: block;
    padding-left: calc(7px + var(--space-3));
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.timeline__track {
    position: relative;
    height: 16px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.timeline__bar {
    position: absolute;
    inset-block: 2px;
    min-width: 3px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--tone) 78%, var(--bg-panel));
    transition: width var(--motion-move) var(--ease-layout), left var(--motion-move) var(--ease-layout);
}

/* 缩掉的等待：一道缺口，下面写等了多久。 */
.timeline__break {
    position: absolute;
    z-index: 1;
    inset-block: 0;
    width: 4px;
    transform: translateX(-50%);
    background: var(--bg-panel);
}

.timeline__waited {
    margin: 0;
    padding: var(--space-4) var(--space-4) 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/* 窄容器：名字与耗时一行，条在下一行占满宽度。 */
@container (max-width: 520px) {
    .timeline__row {
        grid-template-columns: minmax(0, 1fr) auto;
        row-gap: var(--space-2);
    }

    .timeline__track,
    .timeline__ticks {
        grid-column: 1 / -1;
        grid-row: 2;
    }

    .timeline__track {
        height: 10px;
    }
}
</style>
