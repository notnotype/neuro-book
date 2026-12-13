/**
 * 测试用的对话视图注册表：内置工具与子代理卡之外，再带上 canon 真入口登记的“设定写入”卡（经真实的 `agent.toolCards` 接收者）。
 * 设定写入的显示名也是 `write`，与内置的 `write` 撞名，用来核对按完整工具 id 区分。
 */

import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import {canonToolCardsEntry, WRITE_CARD, WRITE_CARD_IMPLEMENTATION} from "nbook/plugins/canon/web/tool-cards";

import {TOOL_CARDS_POINT} from "../shared/tool-card-point";
import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "../shared/tool-card-point";
import SubagentCard from "../web/components/SubagentCard.vue";
import {subagentContribution} from "../web/subagent-renderers";
import {createToolCards} from "../web/tool-cards";

export function registryWithCanonWrite() {
    const cards = createToolCards(() => undefined);
    const contribution = canonToolCardsEntry.contributions!.find((candidate) => candidate.id === WRITE_CARD)!;
    cards.receiver().published?.({
        capability: TOOL_CARDS_POINT, id: WRITE_CARD, plugin: "nbook.canon", entry: "tool-cards", generation: 1, kind: "entry", published: true,
        declaration: contribution.declaration as AgentToolCardDeclaration, implementation: (): AgentToolCardImplementation => WRITE_CARD_IMPLEMENTATION,
    } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
    return createAgentViewRegistry([...builtinContributions, subagentContribution({card: SubagentCard}), {source: "agent.toolCards", tools: cards.entries.value}]);
}
