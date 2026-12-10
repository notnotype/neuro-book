/**
 * 对话里的 `feedback_draft` 卡片（docs/specs/feedback/messages.md 输出 7；`agent.toolCards`，docs/specs/agent/contributions.md 输出 28）：
 * 入口把卡片登记给 `nbook.agent`，并把远程接口交给共享的摘要订阅（`draft-index.ts`）；订阅要等第一张卡挂载才开始。
 *
 * 组件只在 `load()` 里动态导入：插件的合同测试在 bun test 里导入这个文件，bun 不能加载 `.vue`。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";

import {FEEDBACK_PLUGIN} from "../shared/contracts";
import {FEEDBACK_DRAFT_TOOL, messagesContract} from "../shared/messages";
import {provideDraftIndexApi} from "./draft-index";
import {remoteMessagesApi} from "./session";

/**
 * `agent.toolCards` 的点 id。写字面量而不导入 `agent/shared/tool-card-point` 的常量：跨插件的运行时导入只能指向对方的 `shared/contracts.ts`
 * （`architecture.test.ts`），而浏览器专用的点定义不在那里；`agent/web/tool-cards.feedback.dom.test.ts` 核对它与常量一致。
 */
const TOOL_CARDS_POINT = "agent.toolCards";

/** 贡献 id 以插件 id 开头（`agent.toolCards` 的 `idPrefix: "plugin"`）。 */
export const DRAFT_CARD = "nbook.feedback.feedback-draft-card";

const DRAFT_CARD_DECLARATION: AgentToolCardDeclaration = {tool: FEEDBACK_DRAFT_TOOL, presentation: "node"};
/** 卡片组件的加载；导出给测试，用真实的加载走一遍接收者。 */
export const DRAFT_CARD_IMPLEMENTATION: AgentToolCardImplementation = {load: () => import("./components/FeedbackDraftCard.vue")};

export const draftCardsEntry = defineEntry({
    id: "draft-cards",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}],
    contributions: [{capability: TOOL_CARDS_POINT, id: DRAFT_CARD, declaration: DRAFT_CARD_DECLARATION}],
    activate: (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        // 同问卷的诊断：一律 `warn`、不带错误码，失败原因放在 `failure` 里。
        const release = provideDraftIndexApi(remoteMessagesApi(context.remote.use(messagesContract)), (event, message, data) => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: FEEDBACK_PLUGIN}});
        });
        context.onStop(release);
        return {contributions: {[TOOL_CARDS_POINT]: {[DRAFT_CARD]: DRAFT_CARD_IMPLEMENTATION}}};
    },
});
