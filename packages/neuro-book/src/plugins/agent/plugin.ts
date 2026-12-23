import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {AGENT_SECTION_CONTRIBUTIONS, agentSettings} from "./shared/settings";

/**
 * Agent（docs/specs/agent/sessions.md、contributions.md）：服务端持有 Agent 会话，接收插件贡献的扩展、工具与 Profile。
 * 浏览器入口贡献对话界面（docs/specs/agent/conversation.md）。项目级入口（要项目数据的内置工具）在用到它们的 Task 里加。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.agent",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [...agentSettings.contributions, ...AGENT_SECTION_CONTRIBUTIONS],
};
