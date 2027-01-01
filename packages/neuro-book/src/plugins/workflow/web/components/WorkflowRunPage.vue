<script setup lang="ts">
/** 中间主画布的工作流运行标签页（同名 .md）：按页面参数跟踪一次运行，宽屏展示活态拓扑 DAG 与节点检视器。 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import type {EditorPageContext} from "nbook/plugins/editor/web/pages";

import type {WorkflowRunHandle} from "../../shared/contracts";
import type {RunsUiSession} from "../runs-ui";
import WorkflowRunPanel from "./WorkflowRunPanel.vue";

export interface WorkflowRunPageState {
    selected: string | null;
}

const props = defineProps<{
    context: EditorPageContext<WorkflowRunPageState>;
    session: RunsUiSession;
    /** 去看这次运行发出的模型请求；没有那一页时不给，入口不画。 */
    onRequests?: (run: string) => void;
}>();

const runId = computed(() => (props.context.arg ?? "").trim());
const handle = shallowRef<WorkflowRunHandle | null>(null);
let releasePage: (() => void) | null = null;

watch(runId, (id) => {
    if (handle.value?.run === id) return;
    releasePage?.();
    releasePage = null;
    handle.value?.release();
    handle.value = id === "" ? null : props.session.track(id);
    if (id !== "") releasePage = props.session.trackPage(id);
}, {immediate: true});

onBeforeUnmount(() => {
    releasePage?.();
    releasePage = null;
    handle.value?.release();
});

// 外部（对话卡片或命令）指定跳到这次运行的某个节点时，同步写进本页状态。
watch(() => props.session.opened.value, (opened) => {
    if (opened !== null && opened.run === runId.value && opened.node !== null && opened.node !== props.context.state.selected) {
        props.context.state.selected = opened.node;
    }
}, {immediate: true});

const selected = computed(() => props.context.state.selected);

function selectNode(nodeId: string | null): void {
    props.context.state.selected = nodeId;
    if (props.session.opened.value?.run === runId.value) {
        props.session.selectNode(nodeId);
    }
}

const parts = computed(() => {
    const flow = handle.value?.summary.value?.flow;
    return flow === undefined ? null : props.session.partsOf(flow);
});
</script>

<template>
    <div class="workflow-run-page" data-workflow-run-page :data-run="runId">
        <WorkflowRunPanel
            v-if="handle !== null"
            :key="handle.run"
            :handle="handle"
            :parts="parts"
            :selected="selected"
            :on-requests="onRequests === undefined ? undefined : () => onRequests?.(runId)"
            @update:selected="selectNode"
        />
    </div>
</template>

<style scoped>
.workflow-run-page {
    /* 右下角收着写作搭子时，底边的动作往里让，不被胶囊盖住（WorkbenchShell.md）。 */
    --run-shell-corner-reserve: var(--workbench-corner-reserve, 0px);
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    background: var(--panel-surface);
}
</style>
