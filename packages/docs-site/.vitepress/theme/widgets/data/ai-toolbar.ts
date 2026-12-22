/**
 * A1“页顶四个 AI 按钮”的数据：每个按钮实际做什么、适合什么场景、要不要手动粘贴。动作取自页顶真实的实现
 * （theme/ai-links.ts 与 AiBar.vue），小组件点按钮时也调用同一份函数。等价块逐行核对（widget-equivalence.test.ts）。
 */
import { aiPrompt, GEMINI_HINT } from "../../ai-links";

export interface ToolbarButton {
  id: "copy" | "chatgpt" | "claude" | "gemini";
  label: string;
  action: string;
  scene: string;
  paste: string;
}

export const BUTTONS: readonly ToolbarButton[] = [
  {
    id: "copy",
    label: "复制 Markdown",
    action: "把当前页面的纯净 .md 正文（含交互小组件的等价 Markdown 表格/清单）直接写入剪贴板",
    scene: "任何网页 AI、本机客户端、或直接粘给 NeuroBook 里的星璃；最稳、不受目标 AI 联网限制",
    paste: "需要自己粘到目标对话框",
  },
  {
    id: "chatgpt",
    label: "在 ChatGPT 打开",
    action: "打开 chat.openai.com/?hint=search&q=…，地址里预填一句提示词，提示词带着本页 .md 链接",
    scene: "想让联网版 ChatGPT 直接读这一页并继续追问",
    paste: "不需要，回车即发",
  },
  {
    id: "claude",
    label: "在 Claude 打开",
    action: "打开 claude.ai/new?q=…，地址里预填同一句提示词",
    scene: "想让支持网页读取的 Claude 直接按本页文档解答",
    paste: "不需要，回车即发",
  },
  {
    id: "gemini",
    label: "在 Gemini 打开",
    action: "先把本页整页 Markdown 复制到剪贴板，再打开 gemini.google.com/app",
    scene: "习惯用 Gemini 网页端一起读文档的读者",
    paste: "需要粘贴一次（因 Gemini 网页端暂不支持 URL 预填提示词）",
  },
];

export function aiToolbarFacts(siteUrl = "https://docs.neurobook.net"): string[] {
  return [
    ...BUTTONS.map((b) => `| ${b.label} | ${b.action} | ${b.scene} | ${b.paste} |`),
    `预填的提示词：${aiPrompt(`${siteUrl}/tutorials/safe-workspace.md`)}`,
    GEMINI_HINT,
  ];
}
