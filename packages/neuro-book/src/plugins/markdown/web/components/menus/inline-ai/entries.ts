/** 正文里 AI 的几个入口共用的名字：菜单层、选区菜单与行内 AI 那一层都用。 */
import type {InlinePresetId} from "./presets";

/** 改写与续写的键位；`Mod+K` 是链接的。 */
export const INLINE_AI_KEY = "Mod+J";
/** 把文件作为引用放进写作搭子（对话）的输入框并聚焦，不发送。没有对话插件时没有这条命令，“转交”就不出现。 */
export const HANDOFF_COMMAND = "nbook.agent.reference-files";

export type InlineAiAction = "rewrite" | "handoff" | InlinePresetId;
