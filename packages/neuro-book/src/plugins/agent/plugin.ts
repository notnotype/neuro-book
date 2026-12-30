import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {WORKBENCH_VIEW_CONTAINERS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContainerDeclaration} from "nbook/plugins/workbench/shared/contracts";

import {AGENT_SECTION_CONTRIBUTIONS, agentSettings} from "./shared/settings";
import {agentText} from "./shared/text";
import {SESSIONS_VIEW_CONTAINER} from "./shared/views";

/** “会话”：Bot 对话与普通会话两个视图上下放在一起（conversation.md 输出 82）。 */
const SESSIONS_CONTAINER_DECLARATION: ViewContainerDeclaration = {title: agentText("viewContainers.sessions-hub.title"), icon: "i-lucide-list-tree", location: "auxiliarybar", order: 1};

/**
 * Agent（docs/specs/agent/sessions.md、contributions.md）：服务端持有 Agent 会话，接收插件贡献的扩展、工具与 Profile。
 * 浏览器入口贡献对话界面（docs/specs/agent/conversation.md）。项目级入口（要项目数据的内置工具）在用到它们的 Task 里加。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.agent",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [{capability: WORKBENCH_VIEW_CONTAINERS_POINT, id: SESSIONS_VIEW_CONTAINER, declaration: SESSIONS_CONTAINER_DECLARATION}, ...agentSettings.contributions, ...AGENT_SECTION_CONTRIBUTIONS],
};
