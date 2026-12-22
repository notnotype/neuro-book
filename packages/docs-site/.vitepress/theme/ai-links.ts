/**
 * 页顶“在 AI 中打开”的三个目标（AiBar.vue），A1 页的小组件 AiDocToolbarPreview 也用同一份，演示的就是页顶真实的行为。
 * ChatGPT 与 Claude 能从地址带入提示词，提示词只放 .md 地址让对方自己去读；Gemini 网页端没有预填参数，
 * 先把整页 Markdown 复制进剪贴板再打开。ChatGPT 的地址形状是 t01 实测过的。
 */

export type AiTarget = "chatgpt" | "claude" | "gemini";

export const aiPrompt = (mdUrl: string) => `Read ${mdUrl} so I can ask questions about it.`;

export function aiOpenUrl(target: AiTarget, mdUrl: string): string {
  const q = encodeURIComponent(aiPrompt(mdUrl));
  if (target === "chatgpt") return `https://chat.openai.com/?hint=search&q=${q}`;
  if (target === "claude") return `https://claude.ai/new?q=${q}`;
  return "https://gemini.google.com/app";
}

export const GEMINI_HINT = "Gemini 网页端暂不支持 URL 预填提示词：已把本页 Markdown 复制到剪贴板，切到新标签页按 Ctrl+V / Cmd+V 即可发送";
