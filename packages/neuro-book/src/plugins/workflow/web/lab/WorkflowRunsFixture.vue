<script setup lang="ts">
/**
 * “工作流”底部面板列表（`WorkflowRunsView`）、中间主画布运行拓扑页（`WorkflowRunPage`）与对话紧凑卡片（`WorkflowRunCard`）的场景。
 * 场景 id 按“-”分词：`list` 底部列表、`open` 主画布运行图、`empty` 空列表、`chat` 对话卡片、`beside` 右栏对话 + 主画布拓扑图并排、`narrow` 390 窄宽、`english` 英文界面。
 */
import {AgentToolStepRow, AgentTurnBlock, provideAgentView} from "@notnotype/nb-agent-ui/lab";
import type {ToolStep} from "@notnotype/nb-agent-ui/lab";
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {computed, onUnmounted, reactive, ref} from "vue";

import {agentCatalogs} from "nbook/plugins/agent/web/text";
import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";
import {createToolCards} from "nbook/plugins/agent/web/tool-cards";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {conversationContext, labAgentRenderers, labAgentServices, provideLabMarkdown, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {WORKFLOW_TOOL_IDS} from "../../shared/contracts";
import {provideRunCardEnv} from "../card-env";
import WorkflowRunPage from "../components/WorkflowRunPage.vue";
import type {WorkflowRunPageState} from "../components/WorkflowRunPage.vue";
import WorkflowRunsView from "../components/WorkflowRunsView.vue";
import {CARD_DECLARATIONS, CARD_IMPLEMENTATION} from "../tool-cards";
import {workflowCatalogs} from "../text";
import {SAMPLE_PROJECT, sampleRuns, WAITING_RUN} from "./sample-session";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const has = (part: string): boolean => props.scene.split("-").includes(part);

const engine = createHostTextEngine({locale: has("english") ? "en-US" : "zh-CN"});
engine.register("nbook.workflow", workflowCatalogs.catalogs, workflowCatalogs.source);
engine.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
provideHostText(engine.port);
provideLabMarkdown();
provideAgentView({renderers: () => labAgentRenderers});

const session = sampleRuns({empty: has("empty"), record});
const activeRun = ref(WAITING_RUN);
const pageState = reactive<WorkflowRunPageState>({selected: "t/gate"});
if (has("open") || has("beside")) session.show(WAITING_RUN, "t/gate");

onUnmounted(provideRunCardEnv({project: SAMPLE_PROJECT, opened: session.opened, track: session.track, open: (run, node) => {
    record("open", {run, node});
    activeRun.value = run;
    if (node !== null) pageState.selected = node;
    session.show(run, node);
}}));
const context: ViewContext = {id: "nbook.workflow.runs", generation: 1, visible: ref(true), location: ref("panel")};
const pageContext = computed<EditorPageContext<WorkflowRunPageState>>(() => ({
    recent: [],
    arg: activeRun.value,
    state: pageState,
}));

const cards = createToolCards(() => undefined);
for (const [id, declaration] of Object.entries(CARD_DECLARATIONS)) {
    cards.receiver().published?.({
        capability: "agent.toolCards",
        id,
        plugin: "nbook.workflow",
        entry: "browser",
        generation: 1,
        kind: "entry",
        declaration,
        published: true,
        implementation: (): AgentToolCardImplementation => CARD_IMPLEMENTATION,
    } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
}
const registry = createAgentViewRegistry([...builtinContributions, {source: "agent.toolCards", tools: cards.entries.value}]);
const services = labAgentServices();
const ctx = computed(() => conversationContext({messages: [], run: {status: "idle", phase: ""}, now: 4_000}));

const call = (id: string, patch: Partial<ToolCallView>): ToolCallView => ({id, name: "workflow_run", toolId: WORKFLOW_TOOL_IDS.run, args: {flow: "ops.triage"}, status: "success", ...patch});
const reply = (run: string): NonNullable<ToolCallView["result"]> => ({text: "", truncated: false, details: {run, flow: "ops.triage", project: SAMPLE_PROJECT}});
const steps: ToolStep[] = [
    call("c1", {result: reply(WAITING_RUN)}),
    ...(has("beside") ? [] : [
        call("c2", {name: "workflow_status", toolId: WORKFLOW_TOOL_IDS.status, args: {run: "run-done"}, result: reply("run-done")}),
        call("c3", {status: "running"}),
        call("c4", {status: "error", error: "这部作品里已经有一次在跑"}),
    ]),
].map((item) => ({kind: "tool", id: item.id, messageId: "a1", call: item}));
</script>

<template>
    <div class="runs-fixture" :data-beside="has('beside') || undefined">
        <div v-if="has('chat') || has('beside')" class="runs-fixture__chat" data-lab-subject>
            <template v-for="step in steps" :key="step.id">
                <AgentTurnBlock v-if="step.call.toolId === WORKFLOW_TOOL_IDS.run" :block="{kind: 'node', id: step.id, step}" :ctx="ctx" turn-status="done" :last="false" :services="services" :registry="registry" />
                <AgentToolStepRow v-else :step="step" :ctx="ctx" :services="services" :registry="registry" expanded />
            </template>
        </div>
        <div v-if="has('open') || has('beside')" class="runs-fixture__view" :data-lab-subject="has('beside') ? undefined : ''" :style="{maxWidth: has('narrow') ? '390px' : undefined}">
            <WorkflowRunPage :context="pageContext" :session="session" />
        </div>
        <div v-else-if="!has('chat')" class="runs-fixture__view" data-lab-subject :style="{maxWidth: has('narrow') ? '390px' : undefined}">
            <WorkflowRunsView :context="context" :session="session" @open-run="(run: string) => record('open-run', run)" />
        </div>
    </div>
</template>

<style scoped>
.runs-fixture {
    display: flex;
    gap: var(--space-5);
    width: 100%;
    height: 100%;
    min-height: 0;
}

.runs-fixture__chat {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-4);
    width: 320px;
    max-width: 100%;
}

.runs-fixture[data-beside] .runs-fixture__chat {
    padding: var(--space-5) 0 0 var(--space-5);
}

.runs-fixture__view {
    flex: 1;
    min-width: 0;
    height: 100%;
}
</style>
