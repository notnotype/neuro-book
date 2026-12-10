<script setup lang="ts">
/**
 * `report_issue` 一行的 Lab 场景。行本身由 `agent.toolCards` 的接收者画（标题来自贡献声明的 `title`），组件只画展开后的内容，所以这里走真实的
 * 接收者：用反馈插件的真入口里的声明与加载发布一条贡献，拿它生成的登记项并进注册表，再用 nb-agent-ui 的单轮组件摆出一轮对话。
 * 运行中的一轮按 `live` 展开过程，调用的那一行才露出来；场景 id 以 `expanded`、`failed` 开头的挂载后自动点开那一行，其余收起。
 * nb-agent-ui 没有导出单独的工具行（`AgentToolStepRow` 只在 `AgentConversationTurn` 里用），所以借整轮来摆；缺口记在交付说明里。
 * 文字端口由外层的 `withFeedbackText` 给（含 `nbook.feedback` 目录）。
 */
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {MessageView} from "@notnotype/nb-agent-ui";
import {AgentConversationTurn, provideAgentView} from "@notnotype/nb-agent-ui/lab";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";
import {createToolCards} from "nbook/plugins/agent/web/tool-cards";
import {conversationContext} from "nbook/plugins/lab/web/fixtures/nb-agent-ui/data";
import {labAgentRenderers, labAgentServices, provideLabMarkdown} from "nbook/plugins/lab/web/fixtures/nb-agent-ui/host";
import {useLabSubject} from "nbook/plugins/lab/web/scene-kit";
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
const messages = computed<MessageView[]>(() => [
    {kind: "user", id: "u1", timestamp: 1_000, intent: "normal", blocks: [{kind: "text", text: "把第三章的转场空行修一下。"}], contentOmitted: false},
    {kind: "assistant", id: "a1", timestamp: 2_000, status: "streaming", text: "", thinking: "", model: "deepseek-chat", toolCalls: [call.value], contentOmitted: false},
]);
const ctx = computed(() => conversationContext({messages: messages.value, run: {status: "running", phase: ""}, now: 4_000}));

const root = ref<HTMLElement | null>(null);
const expandAtMount = /^(expanded|failed)/u.test(props.scene);
let timer: ReturnType<typeof setTimeout> | null = null;

/** 行里的展开按钮在组件异步加载、过程展开之后才出现：隔一会儿再找，找到就点一次。 */
function expandRow(attempt = 0): void {
    const row = root.value?.querySelector<HTMLElement>(".nb-collapsible-row button");
    if (row !== null && row !== undefined) {
        row.click();
        return;
    }
    if (attempt < 20) timer = setTimeout(() => expandRow(attempt + 1), 150);
}

onMounted(() => {
    if (expandAtMount) timer = setTimeout(() => expandRow(), 300);
});
onBeforeUnmount(() => {
    if (timer !== null) clearTimeout(timer);
});
</script>

<template>
    <div ref="root" class="w-full max-w-[560px]" data-lab-subject>
        <AgentConversationTurn :messages="messages" :ctx="ctx" :services="services" :registry="registry" :latest="true" :first="true" process-disclosure="live" />
    </div>
</template>
