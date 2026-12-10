/**
 * 工具 `feedback_draft`（docs/specs/feedback/messages.md 输入一节与输出 4、5）：Agent 把整理好的反馈存成草稿，由用户审阅后自己发送。
 * 工具只写草稿，没有发送的路径；`effect` 为 `read`（写的是用户待审的草稿，不是项目或系统）。工具的结果在存储写入完成之后才交回模型。
 */

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {agentTool} from "nbook/plugins/agent/shared/contracts";
import type {AgentToolImplementation} from "nbook/plugins/agent/shared/contracts";

import {FEEDBACK_DRAFT_TOOL} from "../shared/messages";
import type {AgentDraftFailure, MessageService} from "./messages";

/** 不是 `defaultForAll`：由主创与 bot 主对话的 Profile 放进 `optional`（`agent.builtin-profiles`）。 */
export const draftTool = agentTool(FEEDBACK_DRAFT_TOOL, {
    providerName: "feedback_draft",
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
    "drafts-full": "草稿放不下了：这次对话已经写了 3 份，或者待用户处理的 Agent 草稿已有 10 份。告诉用户先处理已有的草稿。",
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
