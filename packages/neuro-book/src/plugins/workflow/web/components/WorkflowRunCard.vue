<script setup lang="ts">
/** 对话里一次工作流运行的卡片（同名 .md）：至多两行，图不进气泡；运行还在走时跟着变。 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";
import {WorkflowCompactCard} from "@notnotype/nb-workflow-ui/vue";
import type {WorkflowRunTone} from "@notnotype/nb-workflow-ui/vue";

import {useSecondClock} from "nbook/ui/second-clock";

import type {WorkflowRunHandle} from "../../shared/contracts";
import {runCardEnv} from "../card-env";
import {isLive, runDuration, stateText, toneOf} from "../run-state";
import {useWorkflowRunText} from "../text";

/** `call` 的用到的几项（nb-agent-ui 的 `ToolCallView`）；工具的参数与结果是别处来的数据，读的时候逐项核对。 */
const props = defineProps<{
    call: {readonly status: string; readonly args: unknown; readonly result?: {readonly details?: unknown}; readonly error?: string};
    sessionId: string | null;
}>();

const text = useWorkflowRunText();
const port = useText();
const env = runCardEnv();

const field = (value: unknown, key: string): string | null => {
    const found = typeof value === "object" && value !== null ? (value as Readonly<Record<string, unknown>>)[key] : undefined;
    return typeof found === "string" && found !== "" ? found : null;
};
const run = computed(() => field(props.call.result?.details, "run"));
const flow = computed(() => field(props.call.result?.details, "flow") ?? field(props.call.args, "flow"));
const project = computed(() => field(props.call.result?.details, "project"));
/** 别的作品的运行这个窗口读不到：只写工具交回的那一刻的状态。 */
const here = computed(() => env !== null && run.value !== null && project.value === env.project);

const handle = shallowRef<WorkflowRunHandle | null>(null);
watch(() => (here.value ? run.value : null), (id) => {
    handle.value?.release();
    handle.value = id === null ? null : env!.track(id);
}, {immediate: true});
onBeforeUnmount(() => handle.value?.release());

const summary = computed(() => handle.value?.summary.value ?? null);
const now = useSecondClock(() => summary.value !== null && isLive(summary.value));

const title = computed(() => {
    const current = summary.value;
    if (current !== null && current.title !== null) return port.t(current.title);
    return flow.value ?? text("card.run");
});
const refused = computed(() => props.call.status === "error" || props.call.status === "invalid" || props.call.status === "denied" || props.call.status === "unknown");
const tone = computed<WorkflowRunTone>(() => {
    if (summary.value !== null) return toneOf(summary.value.state);
    if (refused.value) return props.call.status === "denied" ? "stopped" : "failed";
    return run.value === null ? "running" : "stopped";
});
/** 清扫掉的运行没有图可看；没连上的仍能打开，视图里有重试。 */
const openable = computed(() => here.value && (summary.value !== null || handle.value?.state.value !== "missing"));
const active = computed(() => run.value !== null && env?.opened?.value?.run === run.value);
const status = computed(() => {
    if (summary.value !== null) return port.t(stateText(summary.value.state));
    if (refused.value) return text("card.refused");
    if (run.value === null) return text("card.starting");
    if (!here.value) return text("card.elsewhere");
    const state = handle.value?.state.value;
    return text(state === "missing" ? "card.missing" : state === "failed" ? "card.offline" : "run.loading");
});
</script>

<template>
    <WorkflowCompactCard
        :title="title"
        :tone="tone"
        :status-text="status"
        :graph="handle?.graph.value ?? null"
        :duration-ms="summary === null ? null : runDuration(summary, now)"
        :note="refused ? (call.error ?? '') : ''"
        :openable="openable"
        :active="active"
        :data-run="run ?? undefined"
        @open="(node: string | null) => run !== null && env?.open(run, node)"
    />
</template>
