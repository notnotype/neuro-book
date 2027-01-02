<script setup lang="ts">
/** 一次运行的完整视图（同名 .md）：把运行的活数据接到 `WorkflowRunShell`，三个插槽放流程主人给的组件。 */
import {computed, ref, shallowRef, watch} from "vue";

import {Button, EmptyState, IconButton, Spinner} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {WorkflowRunShell} from "@notnotype/nb-workflow-ui/vue";
import type {WorkflowDetailState, WorkflowRunView} from "@notnotype/nb-workflow-ui/vue";

import {useSecondClock} from "nbook/ui/second-clock";

import type {WorkflowGraphNodeDetail, WorkflowRunHandle, WorkflowRunParts} from "../../shared/contracts";
import {canResume, failureText, isLive, runDuration, stateText, toneOf} from "../run-state";
import {useWorkflowRunText} from "../text";

const props = defineProps<{
    handle: WorkflowRunHandle;
    parts: WorkflowRunParts | null;
    selected: string | null;
    /** 打开时先看哪种视图；之后跟着用户点的走。 */
    initialView?: WorkflowRunView;
    /** 去看这次运行发出的模型请求；不给就不画入口。 */
    onRequests?: () => void;
}>();
const emit = defineEmits<{(event: "update:selected", nodeId: string | null): void}>();
const view = ref<WorkflowRunView>(props.initialView ?? "graph");

const text = useWorkflowRunText();
const port = useText();

const summary = computed(() => props.handle.summary.value);
const graph = computed(() => props.handle.graph.value);
const live = computed(() => summary.value !== null && isLive(summary.value));
const now = useSecondClock(() => live.value);

/* ---------- 节点详情 ---------- */

const detail = shallowRef<WorkflowGraphNodeDetail | null>(null);
const detailState = ref<WorkflowDetailState>("loading");
const node = computed(() => graph.value?.nodes.find((item) => item.nodeId === props.selected) ?? null);
let request = 0;

async function readDetail(nodeId: string): Promise<void> {
    const mine = ++request;
    if (detail.value?.node.nodeId !== nodeId) detailState.value = "loading";
    const found = await props.handle.detail(nodeId);
    if (mine !== request) return;
    if (found.ok) detail.value = found.value;
    detailState.value = found.ok ? "ready" : "failed";
}

// 选中的节点变了一次状态（开始、结束、批处理又做完几项）就重读：输入输出与用量只在详情里。
watch(() => {
    const current = node.value;
    return current === null ? null : [current.nodeId, current.status, current.endedAt ?? 0, current.batchSummary?.completed ?? 0, current.batchSummary?.failed ?? 0].join("|");
}, () => {
    if (node.value !== null) void readDetail(node.value.nodeId);
    else request += 1;
}, {immediate: true});

/** 检视器里“正在输出”只看末尾一段；流比详情新，有就用它。 */
const LIVE_TAIL = 4000;
const shownDetail = computed(() => {
    const current = detail.value;
    const key = current?.node.stepKey;
    const streaming = key === undefined ? undefined : props.handle.live.value.get(key);
    return current === null || streaming === undefined || streaming.text === "" ? current : {...current, streamPreview: streaming.text.slice(-LIVE_TAIL)};
});

const title = computed(() => {
    const current = summary.value;
    if (current === null) return "";
    return current.title === null ? current.flow : port.t(current.title);
});
/** 等人处理、而流程主人没给动作时写一句去哪里处理，不留一个没有出口的“等你处理”。 */
const orphanGate = computed(() => summary.value?.state === "waiting" && props.parts?.actions === undefined && props.parts?.inspectorActions === undefined);
/** 一次模型都没问过的运行，那一页是空的：不画入口。 */
const requestsShown = computed(() => props.onRequests !== undefined && (summary.value?.spend.calls ?? 0) > 0);
const failure = computed(() => (summary.value === null ? null : failureText(summary.value)));
const resumable = computed(() => summary.value !== null && canResume(summary.value));
const resolvedStageLabels = computed<Readonly<Record<string, string>> | undefined>(() => {
    const map = props.parts?.stageLabels;
    if (map === undefined) return undefined;
    return Object.fromEntries(Object.entries(map).map(([id, label]) => [id, port.t(label)]));
});
</script>

<template>
    <div class="run-panel" data-workflow-run :data-run="handle.run">
        <WorkflowRunShell
            v-if="summary !== null && graph !== null"
            :graph="graph"
            :title="title"
            :tone="toneOf(summary.state)"
            :status-text="port.t(stateText(summary.state))"
            :duration-ms="runDuration(summary, now)"
            :now="now"
            :tokens="summary.spend.input + summary.spend.output"
            :cost-usd="summary.spend.cost > 0 ? summary.spend.cost : null"
            :selected="selected"
            :view="view"
            :detail="shownDetail"
            :detail-state="detailState"
            :stoppable="summary.state === 'running'"
            :stopping="handle.stopping.value"
            :stage-labels="resolvedStageLabels"
            @update:selected="(id: string | null) => emit('update:selected', id)"
            @update:view="(next: WorkflowRunView) => (view = next)"
            @stop="handle.stop()"
            @retry-detail="selected !== null && readDetail(selected)"
        >
            <template #lead><slot name="lead" /></template>
            <template v-if="parts?.dock !== undefined || requestsShown" #inline-dock>
                <component :is="parts.dock" v-if="parts?.dock !== undefined" :handle="handle" />
                <IconButton v-if="requestsShown" size="xs" icon-class="i-lucide-activity" :aria-label="text('run.requests')" :title="text('run.requests')" data-workflow-requests @click="onRequests?.()" />
            </template>
            <template v-if="parts?.artifact !== undefined" #artifact><component :is="parts.artifact" :handle="handle" /></template>
            <template v-if="parts?.inspectorActions !== undefined" #inspector-actions="{node: currentNode, detail: currentDetail}">
                <component :is="parts.inspectorActions" :handle="handle" :node="currentNode" :detail="currentDetail" />
            </template>
            <template v-if="parts?.actions !== undefined || resumable || orphanGate || failure !== null" #actions>
                <p v-if="orphanGate" class="run-panel__gate">{{ text("run.gateElsewhere") }}</p>
                <p v-if="failure !== null" class="run-panel__gate" data-workflow-failure>{{ port.t(failure) }}</p>
                <Button v-if="resumable" size="sm" data-workflow-resume @click="handle.resume()">{{ text("run.resume") }}</Button>
                <component :is="parts.actions" v-if="parts?.actions !== undefined" :handle="handle" />
            </template>
        </WorkflowRunShell>
        <EmptyState v-else-if="handle.state.value === 'missing'" icon-class="i-lucide-search-x" :title="text('run.missing')" />
        <EmptyState v-else-if="handle.state.value === 'failed'" icon-class="i-lucide-unplug" :title="text('run.failed')">
            <template #action><Button size="sm" @click="handle.retry()">{{ text("run.retry") }}</Button></template>
        </EmptyState>
        <div v-else class="run-panel__loading"><Spinner size="sm" :label="text('run.loading')" /></div>
    </div>
</template>

<style scoped>
.run-panel {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.run-panel__loading {
    display: grid;
    flex: 1;
    place-items: center;
}

.run-panel__gate {
    margin: 0;
    margin-inline-end: auto;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
</style>
