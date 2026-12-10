/**
 * 对话里反馈卡片的 Lab 样本：一份 `feedback_draft` 调用的视图、一份 `report_issue` 调用的视图，与按场景定的内存摘要。
 * 数据形状取真实的：`feedback_draft` 成功时结果的 `details` 带 `{draft}`（`backend/tools.ts`），卡片按它查摘要。
 */

import type {ToolCallView} from "@notnotype/nb-agent-ui";

import type {DraftSummary, OutboxView} from "../../shared/messages";
import {FEEDBACK_DRAFT_TOOL} from "../../shared/messages";
import {draftSummary} from "./memory-messages";

export const SAMPLE_DRAFT_ID = "d-1";

interface DraftText {
    readonly title: string;
    readonly body: string;
}

export const SAMPLE_DRAFT_TEXT: Readonly<Record<"zh-CN" | "en-US", DraftText>> = {
    "zh-CN": {
        title: "设定条目移入子目录后引用失联",
        body: "把设定条目移入子目录后，正文里指向它的内联引用不再跳转，也没有任何提示。重现步骤：先在“设定”里新建条目，再在正文里引用它，然后把条目拖进子目录。",
    },
    "en-US": {
        title: "Inline citations stop resolving after an entry is moved into a nested subfolder of the settings",
        body: "After moving a setting entry into a subfolder, inline citations in the chapters that point to it no longer jump anywhere and show no warning. Steps: create an entry under Settings, cite it in a chapter, then drag it into a subfolder.",
    },
};

/** 一次 `feedback_draft` 调用的视图；`patch` 改状态、结果与参数。 */
export function draftCallOf(locale: "zh-CN" | "en-US", patch: Partial<ToolCallView> = {}): ToolCallView {
    const text = SAMPLE_DRAFT_TEXT[locale];
    return {
        id: "call-draft",
        name: "feedback_draft",
        toolId: FEEDBACK_DRAFT_TOOL,
        status: "success",
        args: {title: text.title, body: text.body},
        result: {text: `草稿 ${SAMPLE_DRAFT_ID} 已交给用户审阅。`, truncated: false, details: {draft: SAMPLE_DRAFT_ID}},
        ...patch,
    };
}

/** 调用失败：没有结果，`error` 写原因（`backend/tools.ts` 的失败表）。 */
export function failedDraftCallOf(locale: "zh-CN" | "en-US"): ToolCallView {
    const {result: _result, ...rest} = draftCallOf(locale);
    return {...rest, status: "error", error: locale === "en-US" ? "The draft was not saved: this conversation already wrote 3 drafts. Tell the user to deal with the existing ones first." : "草稿放不下了：这次对话已经写了 3 份，或者待用户处理的 Agent 草稿已有 10 份。告诉用户先处理已有的草稿。"};
}

/** 调用还在生成：参数写了一半、没有结果。 */
export function runningDraftCallOf(locale: "zh-CN" | "en-US"): ToolCallView {
    const {result: _result, ...rest} = draftCallOf(locale);
    return {...rest, status: "streaming", args: {title: SAMPLE_DRAFT_TEXT[locale].title}};
}

export function draftOf(locale: "zh-CN" | "en-US", patch: Partial<DraftSummary> = {}): DraftSummary {
    const text = SAMPLE_DRAFT_TEXT[locale];
    return draftSummary(SAMPLE_DRAFT_ID, {title: text.title, excerpt: text.body, ...patch});
}

export function outboxOf(locale: "zh-CN" | "en-US", location: "pending" | "sent" | "none"): OutboxView {
    const text = SAMPLE_DRAFT_TEXT[locale];
    if (location === "pending") return {pending: [{draftId: SAMPLE_DRAFT_ID, title: text.title, category: "problem", storedAt: 1, sentEver: false, cancellable: true}], sent: []};
    if (location === "sent") return {pending: [], sent: [{draftId: SAMPLE_DRAFT_ID, messageId: "m-1", title: text.title, category: "problem", excerpt: text.body, sentAt: 2}]};
    return {pending: [], sent: []};
}

/** 一次 `report_issue` 调用的视图。 */
export function issueCallOf(locale: "zh-CN" | "en-US", patch: Partial<ToolCallView> = {}): ToolCallView {
    const issue = locale === "en-US"
        ? "Returned line range mismatch after replacing a multi-line quote inside <project>/<path>, even though the quoted text matched once."
        : "在 <project>/<path> 替换跨行引文后返回行号不匹配，但目标片段在文件中只出现了一次。";
    return {
        id: "call-issue",
        name: "report_issue",
        toolId: "nbook.feedback.report_issue",
        status: "success",
        args: {tool: "edit", issue},
        result: {text: "已记下。", truncated: false, details: {tool: "edit", issue}},
        ...patch,
    };
}

export function failedIssueCallOf(locale: "zh-CN" | "en-US"): ToolCallView {
    const {result: _result, ...rest} = issueCallOf(locale);
    return {...rest, status: "error", error: locale === "en-US" ? "This session already recorded 10 reports." : "这个会话已经记了 10 份报告。"};
}

export function runningIssueCallOf(locale: "zh-CN" | "en-US"): ToolCallView {
    const {result: _result, ...rest} = issueCallOf(locale);
    return {...rest, status: "running"};
}
