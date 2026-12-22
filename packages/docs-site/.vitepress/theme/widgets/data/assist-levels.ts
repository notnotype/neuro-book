/** T1“三档 AI 辅助程度”的数据：档位、设置值、工作台表现与适合谁。等价块逐行核对（widget-equivalence.test.ts）。 */

export interface AssistLevel {
  value: "manual" | "light" | "deep";
  name: string;
  /** 表格里的档位名（默认档带标注） */
  label: string;
  behavior: string;
  audience: string;
}

export const LEVELS: readonly AssistLevel[] = [
  {
    value: "manual",
    name: "纯手搓",
    label: "纯手搓",
    behavior: "不显示 AI 助手浮窗与标题栏开合入口",
    audience: "只想要清爽本地 Markdown 编辑器与世界设定库的作者",
  },
  {
    value: "light",
    name: "轻量协作",
    label: "轻量协作（默认）",
    behavior: "稿面纯净，AI 助手默认收起，需要时按需唤出",
    audience: "以自己写为主、偶尔让 AI 查设定矛盾或给润色建议的作者",
  },
  {
    value: "deep",
    name: "深度共创",
    label: "深度共创",
    behavior: "打开作品时 AI 助手默认展开在侧",
    audience: "习惯边聊边推演剧情、频繁用 AI 审校记账与派子代理的作者",
  },
];

export function assistFacts(): string[] {
  return LEVELS.map((l) => `| ${l.label} | ${l.value} | ${l.behavior} | ${l.audience} |`);
}
