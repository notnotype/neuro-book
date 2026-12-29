/**
 * 等用户拍板的事项（docs/specs/agent/conversation.md 输出 11、12、14、23、34）：换成向导要的样子，把答复交给内核。对话里的（`session-host.ts`）
 * 与委托单确认卡里的（`delegates.ts`）共用，同一件事项在两处的卡与答法一致。
 */

import type {PendingInputView, PendingQuestionView, ApprovalPreviewView} from "@notnotype/nb-agent-ui";
import type {Text, TextRef} from "@notnotype/nb-ui/text";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {AGENT_MODE_NAMES, MODE_SWITCH_KIND} from "../shared/permissions";
import type {AgentMode, ModeSwitchRequest, Rule} from "../shared/permissions";
import type {agentSessionsContract} from "../shared/remote";
import {agentText} from "../shared/text";
import type {ApprovalRequest, ApprovalViewDeps} from "./approval-view";
import {approvalPreviewView, approvalView, displayToolName} from "./approval-view";
import {rulesToRemember} from "./permission-rules";
import {APPROVAL_OPTIONS, shownApproval} from "./session-settings";
import type {SettingWriteResult} from "nbook/shared/settings";

/** 事项的原文：本会话的来自日志，后代的来自会话树。 */
export interface PendingItem {
    readonly id: string;
    readonly callId: string;
    readonly kind: "approval" | "question";
    readonly request: unknown;
    readonly within?: {readonly tool: string};
}

/**
 * 事项是不是代码里调的工具的（eval 里的 `tool.write`），交回外层工具的 id：本会话的从适配器取（事件上的 `within`）；后代会话的
 * 事项来自会话树，项里不带事件上的字段，只有审批的原文里带着。后代会话里提问的原文没有，取不到，向导不写来源（已知限制）。
 */
export function pendingWithin(item: Pick<PendingItem, "within" | "request">): string | undefined {
    if (item.within !== undefined) return item.within.tool;
    const request = item.request as {within?: {tool?: unknown}} | null | undefined;
    return typeof request?.within?.tool === "string" ? request.within.tool : undefined;
}

export interface PendingViewDeps {
    readonly translate: (value: Text) => string;
    readonly card?: ApprovalViewDeps["card"];
    readonly preview: (id: string) => ApprovalPreviewView | undefined;
}

/** `source` 是后代会话的（卡上标来源），`async` 是异步提问，`approvalMode` 是会话此刻的审批模式（问要不要换模式时一起问）。 */
export interface PendingExtra {
    readonly source?: {readonly sessionId: string; readonly name: string; readonly icon: string};
    readonly async?: true;
    readonly approvalMode?: string;
}

export function pendingView(item: PendingItem, extra: PendingExtra, deps: PendingViewDeps): PendingInputView {
    const modeLabel = (mode: string): string => deps.translate(AGENT_MODE_NAMES[mode as AgentMode]);
    // 门的询问写的是问的那一刻、那个会话的模式（`cause.mode`），日志里的可能是这里不认识的：照写 id，不取不存在的文案。
    const gateModeName = (mode: string): string => (Object.hasOwn(AGENT_MODE_NAMES, mode) ? modeLabel(mode) : mode);
    const request = (item.request ?? {}) as ApprovalRequest & {data?: {questions?: PendingQuestionView[]} | ModeSwitchRequest};
    const withinTool = pendingWithin(item);
    const common = {...(extra.source === undefined ? {} : {source: extra.source}), ...(extra.async === true ? {async: true as const} : {}), ...(withinTool === undefined ? {} : {within: {tool: displayToolName(withinTool), toolId: withinTool}})};
    if (item.kind === "approval") {
        return approvalView({id: item.id, callId: item.callId, request, preview: deps.preview(item.id)}, common, {card: deps.card, translate: deps.translate, modeName: gateModeName});
    }
    const data = request.data;
    if (data !== undefined && "kind" in data && data.kind === MODE_SWITCH_KIND) {
        return {
            ...common,
            kind: "mode-switch",
            id: item.id,
            toolCallId: item.callId,
            fromLabel: modeLabel(data.from),
            toLabel: modeLabel(data.to),
            ...(data.plan === undefined ? {} : {plan: data.plan}),
            // 后代会话的模式宿主不知道（`tree` 项里没有）：不给，向导就不问。
            ...(extra.source === undefined ? {approval: {options: [...APPROVAL_OPTIONS], value: shownApproval(extra.approvalMode)}} : {}),
        };
    }
    return {...common, kind: "question", id: item.id, toolCallId: item.callId, questions: (data as {questions?: PendingQuestionView[]} | undefined)?.questions ?? []};
}

/** 审批要看的内容（改前改后）；读不到时写读不到，不挡着用户拍板。 */
export async function fetchApprovalPreview(remote: Pick<RemoteClient<typeof agentSessionsContract>, "approvalPreview" | "previewChunk">, session: string, interactionId: string): Promise<ApprovalPreviewView> {
    const result = await remote.approvalPreview({sessionId: session, interactionId});
    if (!result.ok) return {state: "failed"};
    return approvalPreviewView(result.value, (token, index) => remote.previewChunk({token, index}));
}

/** 向导交来的答复（`input.submit` 的 `resolutions`）。 */
export type PendingResolution =
    | {readonly kind: "approval"; readonly decision: "allow" | "allow-session" | "allow-always" | "deny"; readonly note?: string}
    | {readonly kind: "mode-switch"; readonly answer: {readonly approved: boolean; readonly approvalMode?: string; readonly note?: string}}
    | {readonly kind: "question"; readonly answer: {readonly text: string; readonly data: {readonly answers: unknown}}};

export interface ResolveDeps {
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "resolve">;
    /** “以后都批准”写进设置。 */
    readonly rememberRules: (rules: readonly Rule[]) => Promise<SettingWriteResult>;
    readonly newId: () => string;
    readonly translate: (value: Text) => string;
}

/** 答一件事项；`request` 是它的原文（记规则用）。交回要告诉用户的话，都成了为 null。 */
export async function resolvePending(target: {readonly sessionId: string; readonly id: string; readonly request: unknown}, resolution: PendingResolution, deps: ResolveDeps): Promise<TextRef | null> {
    if (resolution.kind === "approval" && resolution.decision === "allow-always") {
        const rules = rulesToRemember((target.request ?? {}) as {tool?: string; remember?: unknown});
        // 存不下也批准：用户已经点了同意，这次与本会话不受影响，只是下次还会问（输出 23）。
        const saved = rules.length === 0 ? null : await deps.rememberRules(rules);
        const refused = await resolvePending(target, {kind: "approval", decision: "allow-session"}, deps);
        return saved?.ok === false ? agentText("conversation.reject.ruleNotSaved", {code: saved.code}) : refused;
    }
    const answer = resolution.kind === "mode-switch"
        // 内核要求回答有文字，写进日志；工具看的是 `data`。
        ? {text: resolution.answer.note ?? deps.translate(agentText(resolution.answer.approved ? "conversation.modeSwitch.approved" : "conversation.modeSwitch.declined")), data: resolution.answer}
        : resolution.kind === "question" ? resolution.answer : null;
    const result = answer === null && resolution.kind === "approval"
        ? await deps.remote.resolve({sessionId: target.sessionId, commandId: deps.newId(), id: target.id, decision: resolution.decision, ...(resolution.note === undefined ? {} : {note: resolution.note})})
        : await deps.remote.resolve({sessionId: target.sessionId, commandId: deps.newId(), id: target.id, decision: "answer", answer: answer as never});
    // 别的窗口先答了：卡跟着服务端的状态走，不报错（输出 14）。
    return result.ok || result.code === "already-answered" || result.code === "unknown-interaction" ? null : agentText("conversation.reject.other", {code: result.code});
}
