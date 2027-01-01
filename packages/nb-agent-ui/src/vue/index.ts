/**
 * nb-agent-ui 的 Vue 渲染层入口：宿主挂 `AgentConversationView` 与（可选的）`AgentSessionList`、`AgentModelCatalog`、`AgentRequestTrace`，注册表用内置登记加自己的。这里导出的组件是受管组件，
 * 同名 `.md` 必有（`docs:check`）。内部零件只经 `./lab` 给 Component Lab。
 */

export {default as AgentConversationView} from "./AgentConversationView.vue";
export {default as AgentSessionList} from "./AgentSessionList.vue";
// 设置页预览状态栏用同一个组件（显隐、次序与窄时收起都是它自己的算法）。
export {default as AgentStatusBar} from "./composer/AgentStatusBar.vue";
// 稿纸上的行内编辑器也能补充、排队与选模型：排队区与模型选择器用同一份，不另画。
export {default as AgentQueuedMessages} from "./composer/AgentQueuedMessages.vue";
export {default as AgentRoleModelPicker} from "./composer/AgentRoleModelPicker.vue";
export {provideAgentView} from "./host";
export {useAgentText} from "./text";
// 外部 Agent 的审批不在对话里：应用把停靠区单独浮在页面上。
export {default as AgentDock} from "./wizard/AgentDock.vue";
export type {ViewAction} from "./view-action";
export {default as AgentSessionPanel} from "./AgentSessionPanel.vue";
export {default as AgentMessages} from "./messages/AgentMessages.vue";
export {default as AgentWorkTray} from "./work/AgentWorkTray.vue";
export {default as AgentWorkGroups} from "./work/AgentWorkGroups.vue";
export {default as AgentDelegates} from "./work/AgentDelegates.vue";
export {default as AgentChatTree} from "./messages/AgentChatTree.vue";
export {default as AgentMessagesList} from "./messages/AgentMessagesList.vue";
export {default as AgentMessagesSegment} from "./messages/AgentMessagesSegment.vue";
export type {MessagesSegmentPlacement} from "./messages/placement";
export {default as AgentModelCatalog} from "./catalog/AgentModelCatalog.vue";
export {default as AgentRequestTrace} from "./requests/AgentRequestTrace.vue";

export type {AgentViewRenderers} from "./host";
export {builtinContributions} from "./builtins";
export {builtinComposerContribution} from "./builtin-composer";
export {builtinMessageActionsContribution} from "./builtin-message-actions";
export {builtinRolesContribution} from "./builtin-roles";
export {builtinToolsContribution} from "./builtin-tools";
