/**
 * `nbook.agent` 的会话视图与它们的容器（docs/specs/agent/conversation.md 输出 82）：声明在 `plugin.ts`（容器）与 `web/plugin.ts`（视图），
 * 命令与 Lab 按这里的 id 找。
 */

/** “会话”容器：上面是 Bot 对话，下面是普通会话。 */
export const SESSIONS_VIEW_CONTAINER = "nbook.agent.sessions-hub";
/** “Bot 对话”：全部 Bot 与它们名下的聊天。 */
export const BOT_SESSIONS_VIEW = "nbook.agent.bot-sessions";
/** “普通会话”：不归哪个 Bot 的会话。id 是没拆开之前那个“会话”视图的，已有布局里它在哪就还在哪。 */
export const SESSION_GROUPS_VIEW = "nbook.agent.session-groups";
