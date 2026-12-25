/**
 * 会话设置在几处界面上共用的部分（docs/specs/agent/conversation.md 输出 8、67）：对话输入框的审批模式菜单与别处嵌的审批模式控件
 * 用同一份两档列表，名字、说明与图标都从这里取，两处不各写一份。
 *
 * 对话宿主（`session-host.ts`）用 `bun test` 跑真实的服务端，所以这里同样不导入 `.vue`。
 */

import type {ComposerApprovalOption} from "@notnotype/nb-agent-ui";

import {agentText} from "../shared/text";

/** 界面上给的两档，按菜单里的顺序；“都放手”是缺省，不画成警告色。 */
export const APPROVAL_OPTIONS: readonly ComposerApprovalOption[] = [
    {key: "yolo", label: agentText("conversation.approval.yolo.label"), description: agentText("conversation.approval.yolo.description"), icon: "i-lucide-check-check"},
    {key: "ask", label: agentText("conversation.approval.ask.label"), description: agentText("conversation.approval.ask.description"), icon: "i-lucide-shield-question"},
];

/**
 * 会话里的审批模式显示成哪一档（permissions.md 输出 22）。旧会话可能停在 `allow-writes`、`auto`：内核照原来的含义判，它们跑命令时仍会问，
 * 所以显示成“执行前先问”。没读到时是缺省的“都放手”。
 */
export function shownApproval(mode: string | null | undefined): string {
    return mode === undefined || mode === null || mode === "yolo" ? "yolo" : "ask";
}

/** 结果未知的失败码：指令可能已经受理，不能当成被拒。 */
export const UNKNOWN_OUTCOME: ReadonlySet<string> = new Set(["unknown-outcome", "unavailable", "timeout", "disconnected", "server-restarted", "provider-error", "slash-command-timeout"]);
