<script setup lang="ts">
/**
 * `report_issue` 一行的 Lab 场景。行本身由 `agent.toolCards` 的接收者画（标题来自贡献声明的 `title`），组件只画展开后的内容，所以这里走真实的
 * 接收者：用反馈插件的真入口里的声明与加载发布一条贡献，拿它生成的登记项并进注册表，再用 nb-agent-ui 经 `lab` 入口导出的工具行（`AgentToolStepRow`）单独摆出这一行。
 * 场景 id 以 `expanded`、`failed` 开头的一挂载就展开，其余收起。
 * 文字端口由外层的 `withFeedbackText` 给（含 `nbook.feedback` 目录）。
 */
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import {AgentToolStepRow, provideAgentView} from "@notnotype/nb-agent-ui/lab";
import type {ToolStep} from "@notnotype/nb-agent-ui/lab";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {computed, ref} from "vue";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";
import {createToolCards} from "nbook/plugins/agent/web/tool-cards";
import {conversationContext, labAgentRenderers, labAgentServices, provideLabMarkdown, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import ReportIssueLine from "../components/ReportIssueLine.vue";
import {draftCardsEntry, ISSUE_LINE, ISSUE_LINE_IMPLEMENTATION} from "../tool-cards";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof ReportIssueLine>(() => props.input);

provideLabMarkdown();
provideAgentView({renderers: () => labAgentRenderers});

const cards = createToolCards(() => undefined);
const contribution = draftCardsEntry.contributions?.find((candidate) => candidate.id === ISSUE_LINE);
cards.receiver().published?.({
    capability: "agent.toolCards",
    id: ISSUE_LINE,
    plugin: "nbook.feedback",
    entry: "draft-cards",
    generation: 1,
    kind: "entry",
    declaration: contribution?.declaration as AgentToolCardDeclaration,
    published: true,
    implementation: (): AgentToolCardImplementation => ISSUE_LINE_IMPLEMENTATION,
} as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);

const registry = createAgentViewRegistry([...builtinContributions, {source: "agent.toolCards", tools: cards.entries.value}]);
const services = labAgentServices();

const call = computed(() => subject.bindings.value.call);
const step = computed<ToolStep>(() => ({kind: "tool", id: "step-1", messageId: "a1", call: call.value}));
const ctx = computed(() => conversationContext({messages: [], run: {status: "running", phase: ""}, now: 4_000}));
/** 场景 id 以 `expanded`、`failed` 开头的一挂载就是展开的，其余收起；展开状态由使用方记（行是受控的）。 */
const expanded = ref(/^(expanded|failed)/u.test(props.scene));
</script>

<template>
    <div ref="root" class="w-full" data-lab-subject>
        <AgentToolStepRow :step="step" :ctx="ctx" :services="services" :registry="registry" :expanded="expanded" @update:expanded="(value: boolean) => { expanded = value; }" />
    </div>
</template>
