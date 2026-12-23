/**
 * 一个等批准的事项换成审批向导要的样子（docs/specs/agent/conversation.md 输出 11、12、63、73）：工具显示名、卡片的标题与一句话、
 * “为什么问”、记住类按钮与预览。对话里的（`session-host.ts`）与外部 Agent 的（`external-approvals.ts`）共用，两处的卡因此一致。
 */

import type {ApprovalPreviewView, PendingApprovalView, PendingInputCommon} from "@notnotype/nb-agent-ui";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {ApprovalPreview, ApprovalPreviewItem} from "../shared/remote";
import {approvalAsk} from "./approval-cause";

/**
 * 子代理与任务中心的工具显式映射到界面认的键：只认 `nbook.agent` 自己的这几个，别的插件的 `x.wait` 不会被画成任务中心的行
 * （docs/specs/agent/conversation.md 输出 33）。
 */
const AGENT_TOOL_KEYS: Readonly<Record<string, string>> = {
    "nbook.agent.spawn": "agent_spawn",
    "nbook.agent.send": "agent_send",
    "nbook.agent.answer": "agent_answer",
    "nbook.agent.wait": "agent.wait",
    "nbook.agent.kill": "agent.kill",
    "nbook.agent.jobs": "agent.jobs",
};

/** 给视图看的工具名：`nbook.agent.edit-replace` 和 `edit` 给模型的名字相同，画法也相同。 */
export function displayToolName(id: string): string {
    const mapped = AGENT_TOOL_KEYS[id];
    if (mapped !== undefined) return mapped;
    const name = id.slice(id.lastIndexOf(".") + 1);
    if (name === "edit-replace") return "edit";
    if (name === "ask-form") return "ask";
    return name;
}

/** 审批的原文（内核请求，或外部调用的 `ExternalApprovalItem`）里用到的字段；来自服务端，缺了的照没有画。 */
export interface ApprovalRequest {
    readonly tool?: string;
    readonly args?: unknown;
    readonly reason?: string;
    readonly cause?: unknown;
    readonly remember?: unknown;
}

export interface ApprovalViewDeps {
    /** 工具的卡片实现给的标题与一句话；没有时按显示名画。 */
    readonly card?: ((toolId: string, args: unknown) => {readonly title: string; readonly summary: string} | undefined) | undefined;
    readonly translate: (ref: TextRef) => string;
    /** “为什么问”里模式的名字。 */
    readonly modeName: (mode: string) => string;
}

function rememberOf(value: unknown): {remember?: false | {label: string}} {
    if (value === false) return {remember: false};
    if (typeof value !== "object" || value === null || !("label" in value) || typeof value.label !== "string") return {};
    return {remember: {label: value.label}};
}

export function approvalView(
    item: {readonly id: string; readonly callId: string; readonly request: ApprovalRequest; readonly preview: ApprovalPreviewView | undefined},
    common: PendingInputCommon,
    deps: ApprovalViewDeps,
): PendingApprovalView {
    const {request} = item;
    const tool = request.tool ?? "";
    const card = deps.card?.(tool, request.args ?? {});
    return {
        ...common,
        kind: "approval",
        id: item.id,
        toolCallId: item.callId,
        tool: displayToolName(tool),
        ...(tool === "" ? {} : {toolId: tool}),
        ...(card === undefined ? {} : {title: card.title, summary: card.summary}),
        args: (request.args ?? {}) as PendingApprovalView["args"],
        ...approvalAsk(request, deps.translate, deps.modeName),
        ...rememberOf(request.remember),
        preview: item.preview ?? {state: "loading"},
    };
}

/** 一段长内容的一页；`last` 是最后一页。 */
export type ChunkResult = {readonly ok: true; readonly value: {readonly text: string; readonly last: boolean}} | {readonly ok: false; readonly code: string};

/** 逐页读完再拼起来；有一页读不到就是 null。 */
export async function readChunks(fetch: (index: number) => Promise<ChunkResult>): Promise<string | null> {
    let text = "";
    for (let index = 0; ; index += 1) {
        const page = await fetch(index);
        if (!page.ok) return null;
        text += page.value.text;
        if (page.value.last) return text;
    }
}

/** 改前改后的预览：放得下的直接给，放不下的按 token 分段读。 */
export async function approvalPreviewView(item: ApprovalPreviewItem, chunk: (token: string, index: number) => Promise<ChunkResult>): Promise<ApprovalPreviewView> {
    if (item.kind === "inline") return {state: "ready", files: [...item.preview.files]};
    const text = await readChunks((index) => chunk(item.token, index));
    if (text === null) return {state: "failed"};
    return {state: "ready", files: [...(JSON.parse(text) as ApprovalPreview).files]};
}
