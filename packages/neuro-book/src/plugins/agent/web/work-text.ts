/**
 * 派出去的活写成字（docs/specs/agent/conversation.md 输出 83、84，docs/specs/bots/view.md 输出 2）：活的第二行、经过的每一条、名单第二行。
 * 状态怎么定在 `dispatch.ts`，一次调用说成哪一句在 `step-phrase.ts`；这里只按目录拼字。
 */

import type zhCN from "../locales/zh-CN.json";
import type {BoundText} from "nbook/shared/use-plugin-text";

import type {ContactStatus, Work, WorkDetail} from "./dispatch";
import {phraseOf} from "./step-phrase";
import type {StepCall, StepSay} from "./step-phrase";
import {waitingOf} from "./subagent-card";

export type AgentT = BoundText<typeof zhCN>;

/** 按目录说一次调用；`count` 大于 1 且做完时用合起来的说法（“读了《第一章》等 5 篇”）。对象取不到时写一个泛称。 */
export function stepSay(t: AgentT): StepSay {
    return (key, mode, vars) => {
        const count = Number(vars["count"] ?? 1);
        const more = Number(vars["more"] ?? 0);
        const rawFile = String(vars["file"] ?? "");
        // other 分支（例如查设定、运行脚本）本身常无文件参数，不强拼“文件”二字。
        const file = rawFile !== "" ? rawFile : key === "other" ? "" : t("conversation.dispatch.steps.unknownFile");
        const host = String(vars["host"] ?? "") || t("conversation.dispatch.steps.unknownHost");
        const rawWord = String(vars["word"] ?? "") || t("conversation.dispatch.steps.unknownWord");
        const word = more > 0 ? t("conversation.dispatch.steps.quotedMore", {word: rawWord, more}) : t("conversation.dispatch.steps.quoted", {word: rawWord});
        const form = count > 1 && mode === "done" ? "many" : mode;
        const params = {file, host, word, action: String(vars["action"] ?? ""), count};
        return t(`conversation.dispatch.steps.${key}.${form}` as Parameters<AgentT>[0], params).trim();
    };
}

/** 等你点头的那件事项说它要做什么；拿不到工具时写“等你点头”。 */
function pendingText(detail: Extract<WorkDetail, {kind: "pending"}>, t: AgentT, say: StepSay): string {
    const waiting = waitingOf(detail.pending);
    if (waiting?.kind === "question") return waiting.text === "" ? t("conversation.dispatch.line.waiting") : t("conversation.dispatch.line.pendingQuestion", {what: waiting.text});
    if (waiting?.kind !== "approval" || waiting.toolId === undefined) return t("conversation.dispatch.line.pendingPlain");
    const request = detail.pending.request as {readonly args?: unknown; readonly input?: unknown} | null;
    const args = request !== null && typeof request === "object" ? (request.args ?? request.input) : undefined;
    const call: StepCall = {tool: waiting.toolId, args: args !== null && typeof args === "object" ? args as Record<string, unknown> : null};
    return t("conversation.dispatch.line.pending", {what: phraseOf(call, "want", say, {action: waiting.tool})});
}

/**
 * 活的第二行。`errorOf` 交回没成的原因（`runResult` 已取到时），取到之前与取不到时写“没成”。做完的不写第二行，交回空串。
 */
export function workLine(work: Work, t: AgentT, errorOf: (sessionId: string, runId: string) => string | null): string {
    const say = stepSay(t);
    const detail = work.detail;
    switch (detail.kind) {
        case "pending": return pendingText(detail, t, say);
        case "waiting": return t("conversation.dispatch.line.waiting");
        case "question": return t("conversation.dispatch.line.question");
        case "step": return detail.step === null ? t("conversation.dispatch.line.busy") : phraseOf({tool: detail.step.tool, ...(detail.step.target === undefined ? {} : {target: detail.step.target})}, "now", say);
        case "done": return "";
        case "error": return errorOf(work.id, detail.runId) || t("conversation.dispatch.line.failed");
        case "interrupted": return t("conversation.dispatch.line.interrupted");
        case "aborted": return t("conversation.dispatch.line.aborted");
        case "unknown": return t("conversation.dispatch.line.unknown");
    }
}

/** 活的标题；没有名字时写“没起名的活”。 */
export const workTitle = (work: Pick<Work, "title">, t: AgentT): string => work.title?.trim() || t("conversation.dispatch.untitled");

/** 名单第二行（bots/view.md 输出 2）。 */
export function contactStatusText(status: ContactStatus | null, t: AgentT): {readonly kind: "waiting" | "running"; readonly text: string} | null {
    if (status === null) return null;
    if (status.kind === "waiting") {
        if (status.count === 1) return {kind: "waiting", text: t("conversation.messages.status.waitingOne", {title: status.title?.trim() || t("conversation.dispatch.untitled")})};
        if (status.count > 1) return {kind: "waiting", text: t("conversation.messages.status.waitingMany", {count: status.count})};
        return {kind: "waiting", text: t("conversation.messages.status.waitingSelf")};
    }
    if (status.count === 1 && status.step !== null && status.step.kind === "step" && status.step.step !== null) {
        const step = status.step.step;
        return {kind: "running", text: phraseOf({tool: step.tool, ...(step.target === undefined ? {} : {target: step.target})}, "now", stepSay(t))};
    }
    if (status.count >= 1) return {kind: "running", text: t("conversation.messages.status.runningMany", {count: status.count})};
    return {kind: "running", text: t("conversation.messages.status.replying")};
}
