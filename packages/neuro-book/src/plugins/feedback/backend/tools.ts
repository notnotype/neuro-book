/**
 * 工具 `feedback_draft`（docs/specs/feedback/messages.md 输入一节与输出 4、5）：Agent 把整理好的反馈存成草稿，由用户审阅后自己发送。
 * 工具只写草稿，没有发送的路径；`effect` 为 `read`（写的是用户待审的草稿，不是项目或系统）。工具的结果在存储写入完成之后才交回模型。
 *
 * 工具 `report_issue`（docs/specs/feedback/issue-reports.md 输入一节与输出 1）：Agent 遇到 harness 的问题时记一份报告，由本机的记录与发送
 * 设置接着处理；同样是 `read`（只写本插件的本机记录，不出网：出网由用户的发送设置管）。
 */

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {ISSUE_CATEGORIES, ISSUE_PROFILE} from "@notnotype/nb-site-feedback-contract/constants";

import {agentTool} from "nbook/plugins/agent/shared/contracts";
import type {AgentToolImplementation} from "nbook/plugins/agent/shared/contracts";

import {FEEDBACK_REPORT_TOOL} from "../shared/issues";
import {FEEDBACK_DRAFT_TOOL} from "../shared/messages";
import type {IssueFailure, IssueService} from "./issues";
import type {AgentDraftFailure, MessageService} from "./messages";

/** 不是 `defaultForAll`：由主创与 bot 主对话的 Profile 放进 `optional`（`agent.builtin-profiles`）。 */
export const draftTool = agentTool(FEEDBACK_DRAFT_TOOL, {
    providerName: "feedback_draft",
    summary: {"zh-CN": "把反馈存成草稿，由你审阅后发送", "en-US": "Drafts feedback for you to review and send."},
    description: "用户要你帮忙反馈、提建议或报 bug 时调用，把整理好的反馈存成草稿，由用户审阅后发送；你不能替用户发送。改你在这次对话里写的草稿时带上它的编号。",
    parameters: {
        type: "object",
        properties: {
            title: {type: "string", description: "一句话概括，1 到 100 个字"},
            body: {type: "string", description: "具体经过或想法，1 到 5000 个字"},
            draft: {type: "string", description: "要改的草稿编号（上一次调用回的那个）；不给就新建一份"},
        },
        required: ["title", "body"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    group: "反馈",
});

/** 失败时交给模型的话：说清哪里不对、下一步怎么办（messages.md 失败表）。 */
const FAILURE_TEXT: Readonly<Record<AgentDraftFailure, string>> = {
    "invalid-draft": "标题或正文不合格：标题 1 到 100 个字、正文 1 到 5000 个字，都不能为空；标题不含换行，正文只能含换行与制表符。改好再调一次。",
    "drafts-full": "草稿放不下了：这次对话已经写了 3 份，或者待用户处理的 Agent 草稿已有 10 份，或者全部草稿已有 35 份。告诉用户先处理已有的草稿。",
    "draft-not-found": "找不到这份草稿：编号不对、不是这次对话写的，或者已经发出。不带 draft 参数另写一份。",
    "draft-taken": "用户已经打开过这份草稿，你不能再改了。另写一份，或请用户自己改。",
    "storage-failed": "没有存下来：本机存不下草稿。告诉用户没有存下，不要说已经交给用户了。",
};

export function draftImplementation(service: () => MessageService | null): AgentToolImplementation {
    return {
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const input = args as {title: string; body: string; draft?: string};
                const messages = service();
                if (messages === null) return {text: FAILURE_TEXT["storage-failed"], status: "error", code: "storage-failed"};
                const written = await messages.agentDraft(session.sessionId, input);
                if (!written.ok) return {text: FAILURE_TEXT[written.code], status: "error", code: written.code};
                return {text: `草稿 ${written.id} 已交给用户审阅。`, details: {draft: written.id}};
            },
        }),
    };
}

/**
 * 交给模型的说明原文（issue-reports.md 输入一节）。`defaultForAll`：每个会话的工具集里都有，不用 Profile 列出；临时帮手声明了
 * `defaultTools: false`，在它的 `optional` 里显式列出（`agent.builtin-profiles` 输出 21）。
 */
export const reportTool = agentTool(FEEDBACK_REPORT_TOOL, {
    providerName: "report_issue",
    summary: {"zh-CN": "记一份工具或能力出错的报告", "en-US": "Files a structured report when a tool or capability misbehaves."},
    description:
        "工具的结果与说明对不上、或某个能力用不了又说不清原因时调用，给开发者记一份结构化问题报告。请写清触发动作、实际现象与错误码、预期行为和排查线索。误报没关系，调完接着做原来的事。不要写进作品正文、设定与对话原文。",
    parameters: {
        type: "object",
        properties: {
            tool: {type: "string", description: "出问题的工具名、eval 对象方法或内置模块名（如 edit、canon.chapters、ui.snapshot、cli），1 到 64 个字"},
            category: {type: "string", enum: [...ISSUE_CATEGORIES], description: "问题所属领域：tool / ui / cli / provider / canon / plot / agent / doc / other"},
            issue: {type: "string", description: "发生了什么、实际现象与排查线索；1 到 2000 个字"},
            errorCode: {type: "string", description: "返回的错误码或异常标识（可选，如 write-failed、EPERM），1 到 64 个字"},
            expected: {type: "string", description: "预期应该怎样表现（可选），1 到 500 个字"},
            steps: {type: "string", description: "触发或复现步骤，按动作概括（可选，不要写正文或本机路径），1 到 800 个字"},
        },
        required: ["tool", "category", "issue"],
        additionalProperties: false,
    },
    version: "2",
    effect: "read",
    concurrency: "shared",
    group: "反馈",
    defaultForAll: true,
});

/** 失败时交给模型的话（issue-reports.md 失败表）：说清哪里不对、下一步怎么办。 */
const REPORT_FAILURE_TEXT: Readonly<Record<IssueFailure, string>> = {
    "invalid-report":
        "参数不合格：tool（1 到 64 字）、category（tool/ui/cli/provider/canon/plot/agent/doc/other 之一）、issue（1 到 2000 字）必填；可选 errorCode 至多 64 字、expected 至多 500 字、steps 至多 800 字。改好再调一次。",
    "session-limit": "这次对话已经报告了 10 份，不能再报告了。不用再调这个工具，接着做原来的事。",
    "storage-failed": "没有记下来：本机存不下。不用再报告，接着做原来的事。",
};

/** 内置 Profile 的 key（以 `nbook.` 开头，且合协议的写法）照写，其余记 `custom`（输出 4）：用户与第三方的 Profile 名不出本机。 */
export function profileKeyOf(key: string): string {
    return key.startsWith("nbook.") && new RegExp(ISSUE_PROFILE.pattern, "u").test(key) ? key : "custom";
}

function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === "string";
}

export function reportImplementation(service: () => IssueService | null): AgentToolImplementation {
    return {
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const input = args as {tool?: unknown; category?: unknown; issue?: unknown; errorCode?: unknown; expected?: unknown; steps?: unknown};
                const issues = service();
                if (issues === null) return {text: REPORT_FAILURE_TEXT["storage-failed"], status: "error", code: "storage-failed"};
                // 参数形状由内核按声明核对过；这里的核对只为不信任调用方（代码调用、别的插件）时不抛。
                if (
                    typeof input.tool !== "string"
                    || typeof input.category !== "string"
                    || typeof input.issue !== "string"
                    || !isOptionalString(input.errorCode)
                    || !isOptionalString(input.expected)
                    || !isOptionalString(input.steps)
                ) {
                    return {text: REPORT_FAILURE_TEXT["invalid-report"], status: "error", code: "invalid-report"};
                }
                const recorded = await issues.record(session.sessionId, profileKeyOf(session.profile), {
                    tool: input.tool,
                    category: input.category,
                    issue: input.issue,
                    ...(input.errorCode === undefined ? {} : {errorCode: input.errorCode}),
                    ...(input.expected === undefined ? {} : {expected: input.expected}),
                    ...(input.steps === undefined ? {} : {steps: input.steps}),
                });
                if (!recorded.ok) return {text: REPORT_FAILURE_TEXT[recorded.code], status: "error", code: recorded.code};
                // 对话里的一行（输出 17）展开时画的就是 `details`：记下的工具、分类与脱敏后的结构化字段，不是模型写的原文。
                return {text: "已记下。", details: {...recorded.recorded}};
            },
        }),
    };
}
