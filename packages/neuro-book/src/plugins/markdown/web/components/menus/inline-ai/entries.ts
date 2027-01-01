/** 正文里 AI 的几个入口共用的名字与 7 种任务类型清单：菜单层、选区菜单与行内轻舱共用。 */
import type {InlineTaskKind} from "nbook/plugins/inline-ai/shared/contracts";

import type {InlinePresetId} from "./presets";

/** 改写与续写的键位；`Mod+K` 是链接的。 */
export const INLINE_AI_KEY = "Mod+J";
/** 把文件作为引用放进写作搭子（对话）的输入框并聚焦，不发送。没有对话插件时没有这条命令，“转交”就不出现。 */
export const HANDOFF_COMMAND = "nbook.agent.reference-files";
/** 在右侧对话面板打开并聚焦指定会话（`talk.promote()` 后调用）。 */
export const FOCUS_SESSION_COMMAND = "nbook.agent.focus-session";

export type InlineAiAction = "rewrite" | "handoff" | InlinePresetId;

/** 行内轻舱底栏任务下拉的 7 种任务类型（按 R7 甲席顺序）。 */
export const INLINE_TASK_MODES = [
    {id: "chat", icon: "i-lucide-message-square"},
    {id: "rewrite", icon: "i-lucide-pencil"},
    {id: "polish", icon: "i-lucide-sparkles"},
    {id: "expand", icon: "i-lucide-maximize-2"},
    {id: "shorten", icon: "i-lucide-minimize-2"},
    {id: "continue", icon: "i-lucide-arrow-right"},
    {id: "bridge", icon: "i-lucide-list"},
] as const;

export type InlineSelectableTask = (typeof INLINE_TASK_MODES)[number]["id"];

export const isEditTask = (task: InlineTaskKind): task is "rewrite" | "polish" | "expand" | "shorten" =>
    task === "rewrite" || task === "polish" || task === "expand" || task === "shorten";

/** 与服务端 `talks.ts` 一致的任务默认角色映射：改写类用快模型，续写/承接/按拍/对话用主力。 */
export const taskRoleFor = (task: InlineTaskKind): "fast" | "main" =>
    isEditTask(task) ? "fast" : "main";
