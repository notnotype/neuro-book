/**
 * 会话设置在几处界面上共用的部分（docs/specs/agent/conversation.md 输出 8、67）：对话输入框的审批模式菜单与别处嵌的审批模式控件
 * 用同一份四档列表，名字、说明与图标都从这里取，两处不各写一份。
 *
 * 对话宿主（`session-host.ts`）用 `bun test` 跑真实的服务端，所以这里同样不导入 `.vue`。
 */

import type {ComposerApprovalOption} from "@notnotype/nb-agent-ui";

import {agentText} from "../shared/text";

/** 审批模式的四档，按菜单里的顺序；`danger` 的那一档（全部放行）选中时画成警告色。 */
export const APPROVAL_OPTIONS: readonly ComposerApprovalOption[] = [
    {key: "ask", label: agentText("conversation.approval.ask.label"), description: agentText("conversation.approval.ask.description"), icon: "i-lucide-shield-question"},
    {key: "allow-writes", label: agentText("conversation.approval.allowWrites.label"), description: agentText("conversation.approval.allowWrites.description"), icon: "i-lucide-pencil-line"},
    {key: "auto", label: agentText("conversation.approval.auto.label"), description: agentText("conversation.approval.auto.description"), icon: "i-lucide-bot"},
    {key: "yolo", label: agentText("conversation.approval.yolo.label"), description: agentText("conversation.approval.yolo.description"), icon: "i-lucide-triangle-alert", danger: true},
];

/** 结果未知的失败码：指令可能已经受理，不能当成被拒。 */
export const UNKNOWN_OUTCOME: ReadonlySet<string> = new Set(["unknown-outcome", "unavailable", "timeout", "disconnected", "server-restarted", "provider-error", "slash-command-timeout"]);
