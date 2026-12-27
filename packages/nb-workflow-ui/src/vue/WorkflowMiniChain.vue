<script setup lang="ts">
/** 迷你进度链（同名 .md）：一行点，一格是一批同时进行的步骤。 */
import {computed} from "vue";

import type {WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {miniChain} from "../layout/chain";
import {useWorkflowText} from "./text";
import {nodeTone, TONE_TEXT} from "./types";

const props = withDefaults(defineProps<{
    graph: WorkflowGraphSnapshot;
    selected?: string | null;
    /** 至多画几格；多出来的省略，留正在进行的一段。 */
    maxSteps?: number;
}>(), {selected: null, maxSteps: 9});
const emit = defineEmits<{(event: "select", nodeId: string): void}>();

const {t} = useWorkflowText();
const chain = computed(() => miniChain(props.graph, props.maxSteps));
const nameOf = (node: WorkflowGraphNode): string => t("node.aria", {label: node.label, status: t(TONE_TEXT[nodeTone(node, node.status)])});
const loopText = (loop: {round: number; maxRounds: number}): string => `${loop.round}/${loop.maxRounds}`;
</script>

<template>
    <span class="mini-chain" role="group" :aria-label="t('chain.label')" data-workflow-chain>
        <span v-if="chain.before > 0" class="mini-chain__more" :title="t('chain.hidden', {count: chain.before})">⋯</span>
        <template v-for="(step, index) in chain.steps" :key="step.key">
            <span v-if="index > 0 || chain.before > 0" class="mini-chain__link" aria-hidden="true"></span>
            <span class="mini-chain__step" :data-parallel="step.nodes.length > 1 ? step.nodes.length : undefined">
                <button
                    v-for="node in step.nodes"
                    :key="node.nodeId"
                    type="button"
                    class="mini-chain__dot"
                    :data-tone="nodeTone(node, node.status)"
                    :data-kind="node.kind"
                    :aria-label="nameOf(node)"
                    :title="nameOf(node)"
                    :aria-pressed="node.nodeId === selected"
                    :data-workflow-chain-node="node.nodeId"
                    @click.stop="emit('select', node.nodeId)"
                ></button>
                <span v-if="step.more > 0" class="sr-only">{{ t("chain.more", {count: step.more}) }}</span>
            </span>
            <span v-if="step.loop !== null && step.loop.repeats" class="mini-chain__loop" :title="step.loop.label" data-workflow-chain-loop><span aria-hidden="true">↺</span>{{ loopText(step.loop) }}</span>
        </template>
        <template v-if="chain.after > 0">
            <span class="mini-chain__link" aria-hidden="true"></span>
            <span class="mini-chain__more" :title="t('chain.hidden', {count: chain.after})">⋯</span>
        </template>
    </span>
</template>

<style scoped>
.mini-chain {
    display: inline-flex;
    align-items: center;
    height: 24px;
    line-height: 1;
}

.mini-chain__link {
    width: 8px;
    height: 1.5px;
    background: var(--border-strong);
}

.mini-chain__step {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
}

/* 点只有 8 像素，按下去的范围用伪元素撑开；左右撑到下一格的中线，互不重叠。 */
.mini-chain__dot {
    --tone: var(--status-success);
    position: relative;
    width: 8px;
    height: 8px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--tone);
    outline: none;
    cursor: pointer;
    transition: background-color var(--motion-base) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.mini-chain__dot::after {
    content: "";
    position: absolute;
    inset: -8px -4px;
}

.mini-chain__step[data-parallel] .mini-chain__dot {
    width: 6px;
    height: 6px;
}

.mini-chain__step[data-parallel] .mini-chain__dot::after {
    inset: -1px -5px;
}

.mini-chain__step:is([data-parallel="3"], [data-parallel="4"]) {
    gap: 1px;
}

.mini-chain__step[data-parallel="4"] .mini-chain__dot {
    width: 5px;
    height: 5px;
}

.mini-chain__dot[data-kind="batch"] {
    border-radius: 2px;
}

.mini-chain__dot[data-kind="human_gate"] {
    border-radius: 1px;
    transform: rotate(45deg);
}

.mini-chain__dot[data-tone="running"] {
    --tone: var(--accent-main);
    animation: mini-chain-breathe calc(var(--motion-layout) * 4) var(--ease-loop) infinite;
}

.mini-chain__dot[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.mini-chain__dot[data-tone="failed"] {
    --tone: var(--status-danger);
}

.mini-chain__dot:is([data-tone="pending"], [data-tone="skipped"], [data-tone="cancelled"], [data-tone="rolled_back"]) {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--text-muted);
}

.mini-chain__dot[aria-pressed="true"],
.mini-chain__dot:focus-visible {
    box-shadow: 0 0 0 2px var(--bg-panel), 0 0 0 3.5px var(--accent-main);
}

.mini-chain__loop {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-inline: 3px 1px;
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.mini-chain__more {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@keyframes mini-chain-breathe {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.45; }
}

@media (prefers-reduced-motion: reduce) {
    .mini-chain__dot[data-tone="running"] {
        animation: none;
    }
}
</style>
