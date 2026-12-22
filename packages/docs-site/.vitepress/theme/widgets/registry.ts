/**
 * 正文小组件的交互实现登记表：`:::widget{name="…"}` 的 name 对到这里的条目，键就是 names.ts 的名单。
 * 交互实现一律异步加载：NeuroBook 的真组件与世界引擎体积不小，只在用到它的页面下载。
 * 外壳标题不填时取等价块第一行的粗体标题。
 */
import { defineAsyncComponent, type Component } from "vue";
import type { WidgetName } from "./names";

export interface WidgetEntry {
  title?: string;
  component: Component;
}

const lazy = (load: () => Promise<{ default: Component }>, title?: string): WidgetEntry => ({
  title,
  component: defineAsyncComponent(load),
});

export const WIDGETS: Record<WidgetName, WidgetEntry> = {
  CanonReadingReplay: lazy(() => import("./CanonReadingReplay.vue"), "边读边变 · 《星瑕》人物卡重放"),
  CanonLedgerPlayground: lazy(() => import("./CanonLedgerPlayground.vue"), "蛋糕账本 · 实时重算与核对提醒"),
  ApprovalModeMatrix: lazy(() => import("./ApprovalModeMatrix.vue"), "六件事 × 四档审批模式"),
  ModelConnectSandbox: lazy(() => import("./ModelConnectSandbox.vue"), "练习版连接卡 · 不联网"),
  ThreeToolsWorkflowCompare: lazy(() => import("./ThreeToolsWorkflowCompare.vue"), "同一场改稿 · 三种工具"),
  AssistLevelSelector: lazy(() => import("./AssistLevelSelector.vue"), "三档 AI 辅助程度"),
  SecretThreeMindsDemo: lazy(() => import("./SecretThreeMindsDemo.vue"), "一句话 · 三个人听"),
  SecretsMatrixExplorer: lazy(() => import("./SecretsMatrixExplorer.vue"), "谁知道什么 · 随章节变化"),
  LyraApprovalWalkthrough: lazy(() => import("./LyraApprovalWalkthrough.vue"), "让星璃审校发色矛盾"),
  PluginTopologyExplorer: lazy(() => import("./PluginTopologyExplorer.vue"), "插件目录与运行位置"),
  SubagentParallelTimeline: lazy(() => import("./SubagentParallelTimeline.vue"), "两个子代理并行 · 五步"),
  TimeConstraintPlayground: lazy(() => import("./TimeConstraintPlayground.vue"), "时间约束 · nb-time 现场求解"),
  CanonEntryAnatomy: lazy(() => import("./CanonEntryAnatomy.vue"), "同一个条目 · 三种视图"),
  DocsSkillInstallGenerator: lazy(() => import("./DocsSkillInstallGenerator.vue"), "安装文档 Skill"),
  AiDocToolbarPreview: lazy(() => import("./AiDocToolbarPreview.vue"), "页顶四个 AI 按钮"),
  MachineIndexInspector: lazy(() => import("./MachineIndexInspector.vue"), "机器可读入口 · 本站实时文件"),
  WorldlineForkSimulator: lazy(() => import("./WorldlineForkSimulator.vue"), "第 8 章回溯分叉"),
  UriRewriteSimulator: lazy(() => import("./UriRewriteSimulator.vue"), "单数地址改写与权限"),
};
