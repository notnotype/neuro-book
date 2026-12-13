<script setup lang="ts">
/**
 * 写设定、查设定在对话里的行（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）。行由 `agent.toolCards` 的接收者画，所以这里走
 * 真实的接收者：用 canon 入口里的声明与实现发布四张卡，拿它生成的登记项并进注册表，再用 nb-agent-ui 经 `lab` 入口导出的零件摆出来。
 *
 * 场景的调用、窗口绑定的书的项目 id（`null` 是没绑书）与摆法按场景 id 取自 `agent-cards-samples.ts`（场景输入只能是组件自己的属性），摆法是
 * - `row`：每个调用一行，已展开，看标题与展开后的内容；
 * - `collapsed`：每个调用一行，收起，只看标题；
 * - `chain`：把调用放进一条折叠的思维链，看折叠行写什么。
 * 点条目与回执记进事件，不真的打开页面。文字端口由 `provideCanonText` 给；英文场景的 id 以 `-english` 结尾。
 */
import {AgentToolStepRow, AgentTurnBlock, buildTurns, provideAgentView} from "@notnotype/nb-agent-ui/lab";
import type {ChainBlock, ToolStep} from "@notnotype/nb-agent-ui/lab";
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {AssistantMessageView, MessageView, ToolCallView, UserMessageView} from "@notnotype/nb-agent-ui";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {computed, onUnmounted, reactive} from "vue";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";
import {createToolCards} from "nbook/plugins/agent/web/tool-cards";
import {canonToolCardsEntry, LOOKUP_CARD, READ_CARD, READ_CARD_IMPLEMENTATION, TREE_CARD, WRITE_CARD, WRITE_CARD_IMPLEMENTATION} from "nbook/plugins/canon/web/tool-cards";
import {provideWriteLineEnv} from "nbook/plugins/canon/web/write-line-env";
import {conversationContext, labAgentRenderers, labAgentServices, provideLabMarkdown} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {scenarios} from "./agent-cards-samples";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
provideLabMarkdown();
provideAgentView({renderers: () => labAgentRenderers});

const scenario = computed(() => scenarios[props.scene]);
const calls = computed<ToolCallView[]>(() => [...(scenario.value?.calls ?? [])]);
const mode = computed(() => scenario.value?.mode ?? "row");

/** 点了什么：场景里没有页面可开，记在这里，页面上也写出来。 */
const opened = reactive<string[]>([]);
onUnmounted(provideWriteLineEnv({
    boundProject: () => scenario.value?.bound ?? null,
    openEntry: (id) => opened.push(`条目 ${id}`),
    openReceipt: (revision) => opened.push(`回执 ${revision}`),
}));

const cards = createToolCards(() => undefined);
const implementations: Record<string, AgentToolCardImplementation> = {[WRITE_CARD]: WRITE_CARD_IMPLEMENTATION, [READ_CARD]: READ_CARD_IMPLEMENTATION, [LOOKUP_CARD]: READ_CARD_IMPLEMENTATION, [TREE_CARD]: READ_CARD_IMPLEMENTATION};
for (const contribution of canonToolCardsEntry.contributions ?? []) {
    cards.receiver().published?.({
        capability: "agent.toolCards",
        id: contribution.id,
        plugin: "nbook.canon",
        entry: "tool-cards",
        generation: 1,
        kind: "entry",
        declaration: contribution.declaration as AgentToolCardDeclaration,
        published: true,
        implementation: (): AgentToolCardImplementation => implementations[contribution.id]!,
    } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
}
const registry = createAgentViewRegistry([...builtinContributions, {source: "agent.toolCards", tools: cards.entries.value}]);
const services = labAgentServices();

const steps = computed<ToolStep[]>(() => calls.value.map((call) => ({kind: "tool", id: call.id, messageId: "a1", call})));
const ctx = computed(() => conversationContext({messages: [], run: {status: "idle", phase: ""}, now: 4_000}));

/** 折叠的思维链：用分轮模型从这几个调用算出来，与对话里看到的块一致。 */
const chain = computed<ChainBlock | undefined>(() => {
    const user: UserMessageView = {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "查一查并改一改设定"}], contentOmitted: false};
    const first: AssistantMessageView = {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "", thinking: "", model: "m", toolCalls: calls.value, contentOmitted: false};
    const reply: AssistantMessageView = {...first, id: "a2", timestamp: 3, text: "好了。", toolCalls: []};
    const turns = buildTurns({messages: [user, first, reply] as MessageView[], registry, run: {status: "idle", phase: ""}, history: {hasMore: false, loading: false, error: null}, now: 10_000});
    return turns[0]?.blocks.find((block): block is ChainBlock => block.kind === "chain");
});
</script>

<template>
    <div class="flex w-full flex-col gap-1" data-lab-subject>
        <template v-if="mode === 'chain'">
            <AgentTurnBlock v-if="chain !== undefined" :block="chain" :ctx="ctx" turn-status="done" :last="false" :services="services" :registry="registry" />
        </template>
        <template v-else>
            <AgentToolStepRow v-for="step in steps" :key="step.id" :step="step" :ctx="ctx" :services="services" :registry="registry" :expanded="mode === 'row'" />
        </template>
        <p v-if="opened.length > 0" class="text-xs" data-lab-opened>{{ opened.join("、") }}</p>
    </div>
</template>
