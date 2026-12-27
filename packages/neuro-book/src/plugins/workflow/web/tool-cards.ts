/** 对话里两个工作流工具的卡片（docs/specs/agent/contributions.md 输出 28）：入口拿它登记，Lab 场景拿同一份画。 */

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";

import {WORKFLOW_TOOL_IDS} from "../shared/contracts";
import {workflowText} from "../shared/text";

export const RUN_CARD = "nbook.workflow.run-card";
export const STATUS_CARD = "nbook.workflow.status-card";

/** 启动的那次常显，这一轮结束后也不收起：之后还要从它进去看运行图；查进度会来回好几次，收进过程里，展开才看。 */
export const CARD_DECLARATIONS: Readonly<Record<string, AgentToolCardDeclaration>> = {
    [RUN_CARD]: {tool: WORKFLOW_TOOL_IDS.run, presentation: "node", outcome: true, title: workflowText("card.run")},
    [STATUS_CARD]: {tool: WORKFLOW_TOOL_IDS.status, presentation: "card", title: workflowText("card.status")},
};
export const CARD_IMPLEMENTATION: AgentToolCardImplementation = {load: () => import("./components/WorkflowRunCard.vue")};
