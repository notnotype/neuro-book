/**
 * 审批的来源（docs/specs/agent/permissions.md 输出 27 的 `cause`）换成界面上的话：询问的第一行“为什么问”（docs/specs/agent/conversation.md
 * 输出 63）与工具详情里的放行来源（输出 64）。`cause` 来自日志，可能是更新的版本写的或被改坏：先按 schema 校验，不合的与表里没有的
 * 组合都按没有 `cause` 算，不报错。
 */

import {ApprovalCauseSchema} from "@notnotype/nb-harness/kit/shapes";
import type {ApprovalCause} from "@notnotype/nb-harness/kit/shapes";
import type {TextRef} from "@notnotype/nb-ui/text";
import {Value} from "typebox/value";

import {agentText} from "../shared/text";

/** 把文字引用翻成当前语言；套在外层一句里的那部分要先翻好再作参数。 */
type Translate = (ref: TextRef) => string;

function causeOf(value: unknown): ApprovalCause | null {
    return value !== undefined && Value.Check(ApprovalCauseSchema, value) ? value : null;
}

/** 询问的来源对应的第一行（不含规则说明与模型理由）；表里没有的组合交 null。`modeName` 翻 `gate` 的模式 id。 */
function askedBy(cause: ApprovalCause, reason: string | undefined, t: Translate, modeName: (mode: string) => string): string | null {
    switch (cause.kind) {
        case "rule":
            if (cause.layer === "session") return null;
            if (reason === undefined || reason === "") return t(agentText(cause.layer === "user" ? "conversation.approval.why.ruleUser" : "conversation.approval.why.ruleProject"));
            return t(agentText(cause.layer === "user" ? "conversation.approval.why.ruleUserNote" : "conversation.approval.why.ruleProjectNote", {note: reason}));
        case "gate": return t(agentText("conversation.approval.why.gate", {mode: modeName(cause.mode)}));
        case "confirm-writes": return t(agentText("conversation.approval.why.confirmWrites"));
        case "rules-invalid": return t(agentText("conversation.approval.why.rulesInvalid"));
        case "approval-mode":
            if (cause.mode === "ask") return t(agentText("conversation.approval.why.modeAsk"));
            if (cause.mode === "allow-writes") return t(agentText("conversation.approval.why.modeAllowWrites"));
            return null;
        case "reviewer":
            if (cause.outcome === "failed") return t(agentText("conversation.approval.why.reviewerFailed"));
            if (cause.outcome !== "escalated") return null;
            return reason === undefined || reason === "" ? t(agentText("conversation.approval.why.reviewerEscalatedBare")) : t(agentText("conversation.approval.why.reviewerEscalated", {reason}));
        default: return null;
    }
}

/**
 * 一个审批事项的第一行与“以后都允许”：按 `cause` 写；来源是规则时没有“以后都允许”（permissions.md 输出 23、28：放行规则加在
 * “我的规则”末尾，以后照样问）。没有或读不懂 `cause` 时照原样显示 `reason`。“本会话都批准”与两个按钮都没有的情形由请求里的
 * `remember` 给，这里不管。
 */
export function approvalAsk(request: {readonly cause?: unknown; readonly reason?: string}, t: Translate, modeName: (mode: string) => string): {reason?: string; always?: false} {
    const cause = causeOf(request.cause);
    const line = cause === null ? null : askedBy(cause, request.reason, t, modeName);
    if (line === null) return request.reason === undefined ? {} : {reason: request.reason};
    return {reason: line, ...(cause?.kind === "rule" ? {always: false as const} : {})};
}

/**
 * 工具详情里的放行来源（conversation.md 输出 64）：`by` 是 `"user"` 的总是“你批准的”；别的按 `cause` 写，没有或读不懂的不画。
 * 交出的是文字引用，跟着界面语言；只有“全部放行略过了一次询问”里被略过的那句要先翻好。
 */
export function approvalSource(approval: {readonly by: string; readonly cause?: unknown}, t: Translate): TextRef | undefined {
    if (approval.by === "user") return agentText("conversation.approval.source.user");
    const cause = causeOf(approval.cause);
    if (cause === null) return undefined;
    switch (cause.kind) {
        case "rule":
            if (cause.layer === "user") return agentText("conversation.approval.source.ruleUser");
            if (cause.layer === "project") return agentText("conversation.approval.source.ruleProject");
            return cause.label === undefined ? agentText("conversation.approval.source.ruleSession") : agentText("conversation.approval.source.ruleSessionLabel", {label: cause.label});
        case "own": return agentText("conversation.approval.source.own");
        case "read": return agentText("conversation.approval.source.read");
        case "auto-writes": return agentText("conversation.approval.source.autoWrites");
        case "reviewer": return cause.outcome === "allowed" ? agentText("conversation.approval.source.reviewer") : undefined;
        case "approval-mode": {
            if (cause.mode === "allow-writes") return agentText("conversation.approval.source.allowWrites");
            if (cause.mode !== "yolo") return undefined;
            // 被略过的那次询问没有规则说明可接（`overrode` 只有来源），第一行按不带说明的写。
            const asked = cause.overrode === undefined ? null : askedBy(cause.overrode, undefined, t, (mode) => mode);
            return asked === null ? agentText("conversation.approval.source.yolo") : agentText("conversation.approval.source.yoloOverrode", {asked});
        }
        default: return undefined;
    }
}
