/**
 * 有交互实现的小组件名单。registry.ts 的登记表以它为键（少登、多登都过不了类型检查）；
 * tests/widget-equivalence.test.ts 用它核对正文里用到的小组件都有交互版。不引 Vue，Node 侧的测试也能读。
 */
export const WIDGET_NAMES = [
  "CanonReadingReplay",
  "CanonLedgerPlayground",
  "ApprovalModeMatrix",
  "ModelConnectSandbox",
  "ThreeToolsWorkflowCompare",
  "AssistLevelSelector",
  "SecretThreeMindsDemo",
  "SecretsMatrixExplorer",
  "LyraApprovalWalkthrough",
  "PluginTopologyExplorer",
  "SubagentParallelTimeline",
  "TimeConstraintPlayground",
  "CanonEntryAnatomy",
  "DocsSkillInstallGenerator",
  "AiDocToolbarPreview",
  "MachineIndexInspector",
  "WorldlineForkSimulator",
  "UriRewriteSimulator",
] as const satisfies readonly string[];

export type WidgetName = (typeof WIDGET_NAMES)[number];
