/** 每个小组件交出的事实：名字对到它的数据模块（见 widget-equivalence.test.ts 头注释） */
import type { WidgetName } from "../.vitepress/theme/widgets/names";
import { aiToolbarFacts } from "../.vitepress/theme/widgets/data/ai-toolbar";
import { approvalFacts } from "../.vitepress/theme/widgets/data/approval-modes";
import { assistFacts } from "../.vitepress/theme/widgets/data/assist-levels";
import { docsSkillFacts } from "../.vitepress/theme/widgets/data/docs-skill";
import { anatomyFacts } from "../.vitepress/theme/widgets/data/entry-anatomy";
import { lyraFacts } from "../.vitepress/theme/widgets/data/lyra-walkthrough";
import { machineIndexFacts } from "../.vitepress/theme/widgets/data/machine-index";
import { modelConnectFacts } from "../.vitepress/theme/widgets/data/model-connect";
import { pluginFacts } from "../.vitepress/theme/widgets/data/plugin-topology";
import { secretsFacts } from "../.vitepress/theme/widgets/data/secrets-matrix";
import { subagentFacts } from "../.vitepress/theme/widgets/data/subagents";
import { threeMindsFacts } from "../.vitepress/theme/widgets/data/three-minds";
import { threeToolsFacts } from "../.vitepress/theme/widgets/data/three-tools";
import { timeFacts } from "../.vitepress/theme/widgets/data/time-playground";
import { uriFacts } from "../.vitepress/theme/widgets/data/uri-rewrite";
import { worldlineFacts } from "../.vitepress/theme/widgets/data/worldline";
import { ledgerFacts, replayFacts } from "../.vitepress/theme/widgets/data/world-engine-t6";

export const WIDGET_FACTS: Record<WidgetName, () => string[] | Promise<string[]>> = {
  CanonReadingReplay: replayFacts,
  CanonLedgerPlayground: ledgerFacts,
  ApprovalModeMatrix: approvalFacts,
  ModelConnectSandbox: modelConnectFacts,
  ThreeToolsWorkflowCompare: threeToolsFacts,
  AssistLevelSelector: assistFacts,
  SecretThreeMindsDemo: threeMindsFacts,
  SecretsMatrixExplorer: secretsFacts,
  LyraApprovalWalkthrough: lyraFacts,
  PluginTopologyExplorer: pluginFacts,
  SubagentParallelTimeline: subagentFacts,
  TimeConstraintPlayground: timeFacts,
  CanonEntryAnatomy: anatomyFacts,
  DocsSkillInstallGenerator: () => docsSkillFacts(),
  AiDocToolbarPreview: () => aiToolbarFacts(),
  MachineIndexInspector: () => machineIndexFacts(),
  WorldlineForkSimulator: worldlineFacts,
  UriRewriteSimulator: uriFacts,
};
