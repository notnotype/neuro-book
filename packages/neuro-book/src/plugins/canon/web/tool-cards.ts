/**
 * 写设定工具在对话里的画法（`agent.toolCards`，docs/specs/agent/contributions.md 输出 28）：入口把它登记给 `nbook.agent`。
 * 这一片只给审批卡（`approval`）；结果行由同一条贡献的组件画（S6）。
 *
 * 点 id 写字面量而不导入 `agent/shared/tool-card-point` 的常量：跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`architecture.test.ts`）。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";

import {canonText} from "../shared/text";
import {canonWriteApproval} from "./approval";

/** `agent.toolCards` 的点 id；写字面量的理由见文件头。 */
const TOOL_CARDS_POINT = "agent.toolCards";

/** 写设定工具的 id：不导入 `backend/agent-tools`（它带着后端的依赖），`agent-tools.test.ts` 核对两处一致。 */
const WRITE_TOOL = "nbook.canon.write";

/** 贡献 id 以插件 id 开头（`agent.toolCards` 的 `idPrefix: "plugin"`）。 */
export const WRITE_CARD = "nbook.canon.write-card";

/**
 * 写设定：折进“过程”的一行（`line`），标题静态写“修改设定”。`approval` 给审批卡的标题与一句话；展开的内容是同一句。
 */
const WRITE_CARD_DECLARATION: AgentToolCardDeclaration = {tool: WRITE_TOOL, presentation: "line", title: canonText("approval.title")};
export const WRITE_CARD_IMPLEMENTATION: AgentToolCardImplementation = {
    load: () => import("./components/CanonWriteLine.vue"),
    approval: canonWriteApproval,
};

export const canonToolCardsEntry = defineEntry({
    id: "tool-cards",
    location: "browser",
    activationEvents: ["onStartup"],
    contributions: [{capability: TOOL_CARDS_POINT, id: WRITE_CARD, declaration: WRITE_CARD_DECLARATION}],
    activate: () => ({contributions: {[TOOL_CARDS_POINT]: {[WRITE_CARD]: WRITE_CARD_IMPLEMENTATION}}}),
});
