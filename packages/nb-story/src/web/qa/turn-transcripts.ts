/**
 * 问答对话的转录：整份会话日志交给一份 nb-agent-ui 的内核适配器（`createKernelTranscript`），历史事件与运行中推送的
 * 事件都逐条 `applyEvent`，不进日志的帧（增量、状态、工具执行完）`applyFrame`。适配器按日志顺序合成消息，没有“轮”的
 * 概念；分轮由 `turns.ts` 按记录各轮的 `logFrom` 做，这里只多给它两样东西：
 *
 * - 消息所在事件的 seq。消息的 id 就是它来自的事件的 id（适配器的约定），所以这里记一张“事件 id → seq”表，消息 id 查表得
 *   seq；正在生成的那条（`live-` 开头）没有事件，查不到。
 * - 出处复查：第二次输入是带 `payload.check` 的 `input` 事件（引擎的 `runTurns`），登记“事件 id → 没读过的出处”。
 *
 * 对位置改动提醒不做特殊处理：它是 Profile 自己的事件 `story.qa/position`，写入时带着 `display`，适配器据此显示成一条
 * 系统消息（docs/specs/story/qa.md 输出 41）。
 *
 * 重连时同一个运行的快照会再带一遍已经收到的事件：适配器丢掉 seq 不大于已收到的事件，所以这里不另做去重，已画的消息
 * 对象也不变。
 */

import {createKernelTranscript, type KernelTranscriptProblem, type MessageView} from "@notnotype/nb-agent-ui";

export interface QaTranscript {
    /** 一条日志事件（历史与运行中的都走这里）。 */
    applyEvent(event: unknown): void;
    /** 不进日志的帧：`delta`、`status`、`tool`。 */
    applyFrame(frame: unknown): void;
    messages(): readonly MessageView[];
    /** 消息所在日志事件的 seq；正在生成的、查不到的为 null。 */
    seqOf(messageId: string): number | null;
    /** 出处复查的输入事件 id → 没读过的出处。 */
    replyChecks(): ReadonlyMap<string, readonly string[]>;
    /** 适配器认不出的事件；正常的日志里应当为空。 */
    problems(): readonly KernelTranscriptProblem[];
}

/** 内核里的工具 id 是 `story.read`，对话视图登记的名字是 `read`（`tools.ts`）。 */
const toolName = (id: string): string => (id.startsWith("story.") ? id.slice("story.".length) : id);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** `input` 事件的 `payload.check`：复查输入没读过的出处；不是复查输入为 null。 */
function checkOf(event: Record<string, unknown>): string[] | null {
    if (event.type !== "input" || !isRecord(event.data) || !isRecord(event.data.payload)) return null;
    const check = event.data.payload.check;
    return Array.isArray(check) ? check.filter((ref): ref is string => typeof ref === "string") : null;
}

export function createQaTranscript(): QaTranscript {
    const kernel = createKernelTranscript({toolName});
    const seqs = new Map<string, number>();
    const checks = new Map<string, readonly string[]>();
    return {
        applyEvent(event) {
            if (isRecord(event) && typeof event.id === "string" && typeof event.seq === "number") {
                seqs.set(event.id, event.seq);
                const check = checkOf(event);
                if (check !== null) checks.set(event.id, check);
            }
            kernel.applyEvent(event);
        },
        applyFrame: frame => kernel.applyFrame(frame),
        messages: () => kernel.messages(),
        seqOf: messageId => seqs.get(messageId) ?? null,
        replyChecks: () => checks,
        problems: () => kernel.problems(),
    };
}
