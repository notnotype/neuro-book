/** 渲染层入口：运行视图与它的零件、翻译端口。界面文字的目录从 `@notnotype/nb-workflow-ui/locales` 取。 */

export {default as WorkflowCompactCard} from "./WorkflowCompactCard.vue";
export {default as WorkflowLiveGraph} from "./WorkflowLiveGraph.vue";
export {default as WorkflowMiniChain} from "./WorkflowMiniChain.vue";
export {default as WorkflowNodeInspector} from "./WorkflowNodeInspector.vue";
export {default as WorkflowRunCapsule} from "./WorkflowRunCapsule.vue";
export {default as WorkflowRunShell} from "./WorkflowRunShell.vue";
export {default as WorkflowTimeline} from "./WorkflowTimeline.vue";
export {provideWorkflowText, useWorkflowText} from "./text";
export type {WorkflowTextApi, WorkflowTextKey} from "./text";
export type {WorkflowDetailState, WorkflowRunTone, WorkflowRunView} from "./types";
