/**
 * 一件派出去的活的经过（docs/specs/agent/conversation.md 输出 84）：子会话的路径换成一条条人话，最早的在上。只取三样：工具调用、你的追问
 * （以用户身份发进子会话的话）与它对追问的回复（第一句）；派它时的那句话（发话的是派它的会话）不写，它就是标题。连着几次同一个工具合成一条。
 */

import {firstSentence, replyText} from "@notnotype/nb-harness/kernel/contracts";
import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";

import type {LogItem} from "../shared/remote";
import {phraseOf} from "./step-phrase";
import type {StepSay} from "./step-phrase";

export interface WorkStep {
    readonly id: string;
    readonly kind: "tool" | "you" | "reply";
    readonly text: string;
    /** 在做：最后一条还没有结果的调用（活在做时）。 */
    readonly now: boolean;
    readonly failed: boolean;
}

/** 追问的前多少字。 */
const YOU_MAX = 40;

interface ToolRun {
    readonly id: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    count: number;
    pending: boolean;
    failed: boolean;
}

type Raw = {readonly kind: "tool"; readonly run: ToolRun} | {readonly kind: "you" | "reply"; readonly id: string; readonly text: string};

const clip = (text: string, max: number): string => {
    const chars = [...text.replace(/\s+/gu, " ").trim()];
    return chars.length > max ? `${chars.slice(0, max).join("")}…` : chars.join("");
};

const fromUser = (data: {readonly by?: {readonly kind: string}}): boolean => data.by === undefined || data.by.kind === "user";

/**
 * `running` 为真时最后一条没有结果的调用标成在做；`actionOf` 给表里没有的工具的动作名（对话视图注册表里的名字）。
 * 第一条来自派它的会话的话不算追问；之后以用户身份发进来的（`input`、`steer`）才算。
 */
export function workSteps(items: readonly LogItem[], running: boolean, say: StepSay, youText: (text: string) => string, actionOf: (tool: string) => string | undefined = () => undefined): WorkStep[] {
    const raw: Raw[] = [];
    const byCall = new Map<string, ToolRun>();
    let afterYou = false;
    for (const item of items) {
        if (item.kind !== "event") continue;
        const event = item.event as LogEvent & {readonly type: string; readonly seq: number; readonly data: unknown};
        const id = String(event.seq);
        switch (event.type) {
            case "input":
            case "steer": {
                const data = event.data as {readonly text: string; readonly by?: {readonly kind: string}};
                if (!fromUser(data)) break;
                raw.push({kind: "you", id, text: clip(data.text, YOU_MAX)});
                afterYou = true;
                break;
            }
            case "assistant": {
                const data = event.data as {readonly content: Parameters<typeof replyText>[0]; readonly toolCalls: readonly unknown[]};
                const text = replyText(data.content).trim();
                // 只写对追问的那句回复：派它之后自己干活时的话不进经过。
                if (afterYou && text !== "" && data.toolCalls.length === 0) {
                    raw.push({kind: "reply", id, text: firstSentence(text)});
                    afterYou = false;
                }
                break;
            }
            case "toolStarted": {
                const data = event.data as {readonly callId: string; readonly tool: string; readonly args: Readonly<Record<string, unknown>>};
                const last = raw.at(-1);
                if (last?.kind === "tool" && last.run.tool === data.tool && !last.run.pending && !last.run.failed) {
                    last.run.count += 1;
                    last.run.pending = true;
                    byCall.set(data.callId, last.run);
                } else {
                    const run: ToolRun = {id, tool: data.tool, args: data.args, count: 1, pending: true, failed: false};
                    raw.push({kind: "tool", run});
                    byCall.set(data.callId, run);
                }
                break;
            }
            case "toolResult": {
                const data = event.data as {readonly callId: string; readonly status: string};
                const run = byCall.get(data.callId);
                if (run === undefined) break;
                run.pending = false;
                if (data.status !== "ok") run.failed = true;
                break;
            }
            default:
                break;
        }
    }
    const lastPending = running ? raw.findLastIndex((entry) => entry.kind === "tool" && entry.run.pending) : -1;
    return raw.map((entry, index): WorkStep => {
        if (entry.kind !== "tool") return {id: entry.id, kind: entry.kind, text: entry.kind === "you" ? youText(entry.text) : entry.text, now: false, failed: false};
        const now = index === lastPending;
        const action = actionOf(entry.run.tool);
        const text = phraseOf({tool: entry.run.tool, args: entry.run.args}, now ? "now" : "done", say, {count: entry.run.count, ...(action === undefined ? {} : {action})});
        return {id: entry.run.id, kind: "tool", text, now, failed: entry.run.failed};
    });
}
