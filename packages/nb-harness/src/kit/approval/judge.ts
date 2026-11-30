/**
 * 一次调用的判定顺序（docs/specs/agent/permissions.md 输出 1）。纯函数：规则结果、闸门名与“只写自有目录”由钩子算好。
 * 每个询问与放行都带来源（输出 27）：闸门的询问不被放行规则与 `yolo` 改变，规则的询问在 `yolo` 下放行，所以两者不能混成一个
 * “询问”；来源也交给钩子的转问（`Escalate`），宿主据此决定交给谁回答，界面据此写为什么问。
 */

import type {ApprovalMode, ApprovalVerdict, ToolEffect} from "../../kernel/contracts.js";
import type {ApprovalCause} from "../shapes.js";
import type {RuleAction} from "../shapes.js";

export type ModeWriteAction = "deny" | "ask";

/** 闸门拒绝时给模型的话（进日志，宿主定）。闸门的询问不带原因串：来源 `gate` 已经说清为什么问。 */
export interface GateTexts {
    readonly blockedText: string;
}

/** 规则一步的来源：某层规则，或把规则结果改成询问的那两种（写入总要问的根、作品规则文件读不了）。 */
export type RuleCause = Extract<ApprovalCause, {readonly kind: "rule" | "confirm-writes" | "rules-invalid"}>;

/** 规则一步的结果：动作、规则的 `reason`、来源。 */
export interface RuleOutcome {
    readonly action: RuleAction;
    readonly reason?: string;
    readonly cause: RuleCause;
}

/** 给模型看的拒绝文字走 `params.reason`：内核把它拼进工具结果。 */
const denied = (code: string, reason?: string, by = "permissions"): Extract<ApprovalVerdict, {readonly verdict: "deny"}> => ({verdict: "deny", rejection: {code, by, ...(reason === undefined ? {} : {params: {reason}})}});

/** `review`：`auto` 下交审批者；审批者的结论由钩子换成放行或转问（输出 19）。 */
export type Decision =
    | {readonly verdict: "allow"; readonly by: string; readonly cause: ApprovalCause}
    | Extract<ApprovalVerdict, {readonly verdict: "deny"}>
    | {readonly verdict: "ask"; readonly reason?: string; readonly cause: ApprovalCause}
    | {readonly verdict: "review"};

export function decide(input: {
    readonly rules: RuleOutcome | null;
    /** 这一刻的模式闸门名（例如宿主的 Agent 模式 id）；没有闸门时 null。闸门的询问带上它（输出 27 的 `gate`）。 */
    readonly gate: string | null;
    readonly gateTexts: GateTexts;
    readonly modeWriteAction: ModeWriteAction;
    readonly effect: ToolEffect;
    readonly approvalMode: ApprovalMode;
    /** 只写自有目录（输出 26），含真实位置的核对；在任何闸门与审批模式下放行。 */
    readonly own?: boolean;
    /** `auto` 的免问写（输出 19）：写入工具的每个写路径各自落在自有目录或布局的 `autoWrites` 里；只有 `auto` 看。 */
    readonly autoWrite?: boolean;
}): Decision {
    const {rules, gate, effect, approvalMode} = input;
    const own = input.own === true;
    if (rules?.action === "deny") return denied("rule-denied", rules.reason, "rule");
    // 闸门把不是读、又不是只写自有目录的调用算写（agent/modes.md 输出 1）。
    if (gate !== null && effect !== "read" && !own) {
        return input.modeWriteAction === "deny" ? denied("mode-blocked", input.gateTexts.blockedText, "mode") : {verdict: "ask", cause: {kind: "gate", mode: gate}};
    }
    if (rules?.action === "allow") return {verdict: "allow", by: "rule", cause: rules.cause};
    if (rules?.action === "ask") {
        if (approvalMode === "yolo") return {verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: rules.cause}};
        return {verdict: "ask", ...(rules.reason === undefined ? {} : {reason: rules.reason}), cause: rules.cause};
    }
    if (own) return {verdict: "allow", by: "mode:scratch", cause: {kind: "own"}};
    if (effect === "read") return {verdict: "allow", by: "mode:read", cause: {kind: "read"}};
    if (approvalMode === "yolo") return {verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo"}};
    if (approvalMode === "allow-writes" && effect === "write") return {verdict: "allow", by: "mode:allow-writes", cause: {kind: "approval-mode", mode: "allow-writes"}};
    if (approvalMode === "auto") return input.autoWrite === true ? {verdict: "allow", by: "mode:auto", cause: {kind: "auto-writes"}} : {verdict: "review"};
    return {verdict: "ask", cause: {kind: "approval-mode", mode: approvalMode}};
}
