/**
 * 把一场外部对话的记录（`ChatRecordItem`）折成消息（docs/specs/agent/external-sessions.md 输出 4、11、12）：流式时一条条喂，打开旧对话
 * 时整段喂，结果一样。没变的消息沿用同一个对象，视图据此不重画它们。
 *
 * 一条助手消息里依次是思考、一段文字、工具调用，和内核的消息同一个次序；新来的条目接不上这个次序时另起一条。
 */

import {agentRef} from "@notnotype/nb-agent-ui";
import type {AssistantMessageView, ContentBlockView, JsonValue, MessageView, RunSpanView, ToolCallView, ToolResultImageView} from "@notnotype/nb-agent-ui";
import type {Text} from "@notnotype/nb-ui/text";

import type {ApprovalOutcome, ChatEvent, ChatFailure, ChatRecordItem, ChatToolImage, TurnOutcome} from "../shared/external-chats";
import {agentText} from "../shared/text";
import {displayToolName} from "./approval-view";
import {toolFailureText} from "./tool-failure-text";

export interface ChatTranscript {
    /** 编号不大于已收下的忽略：补读与订阅会各送来一次。 */
    apply(item: ChatRecordItem): void;
    messages(): readonly MessageView[];
    /** 每一轮在跑的时间；没变时是同一个数组。 */
    runSpans(): readonly RunSpanView[];
    /** 收下的最后一条的编号；还没有时为 0。 */
    lastSeq(): number;
    /** 在跑的这一轮从什么时候开始；没有在跑时为 null。 */
    runningSince(): number | null;
    /** 在跑的这一轮正在做什么。 */
    phase(): "requesting" | "streaming" | "tools";
    /** 最近一轮为什么失败；没有失败、或又开了一轮时为 null。同一次失败总是同一个对象。 */
    failure(): ChatFailure | null;
    /** 引擎回过字、想过或动过工具没有：`last` 只看最近一轮。 */
    answered(turn?: "any" | "last"): boolean;
}

const STATUS_OF: Readonly<Record<TurnOutcome, AssistantMessageView["status"]>> = {completed: "done", stopped: "stopped", failed: "error", interrupted: "interrupted"};

const NOT_APPROVED: Readonly<Record<Exclude<ApprovalOutcome, "allowed">, Text>> = {
    denied: agentRef("kernel.tool.deniedByUser"),
    expired: agentText("externalChats.approval.expired"),
    cancelled: agentRef("kernel.tool.notStarted"),
    stopping: agentRef("kernel.tool.notStarted"),
    disabled: agentText("externalChats.approval.disabled"),
};

const toViewImages = (images: readonly ChatToolImage[] | undefined): readonly ToolResultImageView[] | undefined => (
    images === undefined || images.length === 0
        ? undefined
        : images.map((image) => ({
            locator: image.uri,
            mimeType: image.mime,
            ...(image.name === undefined ? {} : {name: image.name}),
        }))
);

/** `failureText`：一轮为什么出错，写给用户的一句。 */
export function createChatTranscript(failureText: (failure: ChatFailure) => string): ChatTranscript {
    let messages: MessageView[] = [];
    let spans: RunSpanView[] = [];
    let last = 0;
    let since: number | null = null;
    let phase: "requesting" | "streaming" | "tools" = "requesting";
    let model = "";
    let failed: ChatFailure | null = null;
    /** 正在往里添东西的助手消息在 `messages` 里的下标；一轮还没有助手消息时为 null。 */
    let current: number | null = null;
    /** 每个工具条目在哪条消息里。一轮结束之后还会用到：审批的结局可能写在结束之后。 */
    const callAt = new Map<string, number>();
    /** 当前消息的文字来自哪个条目；`textAt` 与 `thoughtAt` 记录本轮每个条目归属的消息下标，迟到的全文替换不会另起重复气泡。 */
    let textItem: string | null = null;
    const textAt = new Map<string, number>();
    const thoughtAt = new Map<string, number>();
    const thoughtsByMessage = new Map<number, Map<string, string>>();

    const clearTurnItems = (): void => {
        textItem = null;
        textAt.clear();
        thoughtAt.clear();
        thoughtsByMessage.clear();
    };

    const patch = (index: number, change: (message: AssistantMessageView) => AssistantMessageView): void => {
        const message = messages[index];
        if (message?.kind !== "assistant") return;
        messages = messages.with(index, change(message));
    };
    const settleCurrent = (status: AssistantMessageView["status"]): void => {
        if (current !== null) patch(current, (message) => ({...message, status}));
        current = null;
    };
    const open = (id: string, at: number): number => {
        settleCurrent("done");
        messages = [...messages, {kind: "assistant", id, timestamp: at, status: "streaming", text: "", thinking: "", model, toolCalls: [], contentOmitted: false}];
        current = messages.length - 1;
        textItem = null;
        return current;
    };
    /** 这个条目该写进哪条消息；`fits` 看当前消息接不接得住。 */
    const messageFor = (id: string, at: number, fits: (message: AssistantMessageView) => boolean): number => {
        const message = current === null ? undefined : messages[current];
        return current !== null && message?.kind === "assistant" && fits(message) ? current : open(id, at);
    };
    const updateCall = (id: string, change: (call: ToolCallView) => ToolCallView): void => {
        const index = callAt.get(id);
        if (index !== undefined) patch(index, (message) => ({...message, toolCalls: message.toolCalls.map((call) => (call.id === id ? change(call) : call))}));
    };
    const ensureCall = (id: string, at: number, name: string, args: unknown): void => {
        if (callAt.has(id)) return;
        const index = messageFor(id, at, () => true);
        callAt.set(id, index);
        patch(index, (message) => ({...message, toolCalls: [...message.toolCalls, {id, name, status: "running", args: args as JsonValue, startedAt: at}]}));
    };

    const writeText = (item: string, at: number, change: (before: string) => string): void => {
        let index = textAt.get(item);
        if (index === undefined) {
            index = messageFor(item, at, (message) => textItem === null && message.toolCalls.length === 0);
            textAt.set(item, index);
            if (current === index) textItem = item;
        }
        patch(index, (message) => ({...message, text: change(message.text)}));
        phase = "streaming";
    };
    const writeThought = (item: string, at: number, change: (before: string) => string): void => {
        let index = thoughtAt.get(item);
        if (index === undefined) {
            index = messageFor(item, at, (message) => textItem === null && message.toolCalls.length === 0);
            thoughtAt.set(item, index);
        }
        let bucket = thoughtsByMessage.get(index);
        if (bucket === undefined) {
            bucket = new Map();
            thoughtsByMessage.set(index, bucket);
        }
        bucket.set(item, change(bucket.get(item) ?? ""));
        const thinking = [...bucket.values()].filter((part) => part !== "").join("\n\n");
        patch(index, (message) => ({...message, thinking}));
        phase = "streaming";
    };

    const finish = (at: number, outcome: TurnOutcome, failure: ChatFailure | undefined): void => {
        // 还没结果的调用：停下、断开时不知道它做到哪一步。
        for (const [index, message] of messages.entries()) {
            if (message.kind !== "assistant" || !message.toolCalls.some((call) => call.status === "running")) continue;
            patch(index, (value) => ({...value, toolCalls: value.toolCalls.map((call) => (call.status === "running" ? {...call, status: "unknown", note: agentRef("kernel.tool.unknown")} : call))}));
        }
        // 一个字都没回就停下或出错的一轮也要有一条，否则看不出发生过什么。
        if (current === null && outcome !== "completed") open(`end-${String(last)}`, at);
        if (current !== null && failure !== undefined) patch(current, (message) => ({...message, error: failureText(failure)}));
        settleCurrent(STATUS_OF[outcome]);
        failed = failure ?? null;
        clearTurnItems();
        spans = spans.map((span) => (span.to === null ? {from: span.from, to: at} : span));
        since = null;
    };

    const applyEvent = (event: ChatEvent, at: number): void => {
        switch (event.type) {
            case "user": {
                current = null;
                failed = null;
                clearTurnItems();
                const extraBlocks: ContentBlockView[] = (event.attachments ?? [])
                    .filter((attachment) => !event.text.includes(attachment.uri))
                    .map((attachment) => ({
                        kind: "attachment" as const,
                        locator: attachment.uri,
                        name: attachment.name ?? "image",
                        mimeType: attachment.mime ?? "image/png",
                        bytes: attachment.bytes ?? 0,
                    }));
                const blocks: ContentBlockView[] = [
                    ...(event.text === "" && extraBlocks.length > 0 ? [] : [{kind: "text" as const, text: event.text}]),
                    ...extraBlocks,
                ];
                messages = [...messages, {kind: "user", id: `user-${String(last)}`, timestamp: at, intent: "normal", blocks, contentOmitted: false}];
                spans = [...spans, {from: at, to: null}];
                since = at;
                phase = "requesting";
                return;
            }
            case "turn-started":
                model = event.model ?? "";
                return;
            case "text": writeText(event.item, at, (before) => before + event.delta); return;
            case "assistant": writeText(event.item, at, () => event.text); return;
            case "thinking": writeThought(event.item, at, (before) => before + event.delta); return;
            case "thought": writeThought(event.item, at, () => event.text); return;
            case "tool-started":
                ensureCall(event.item, at, event.name, event.args);
                phase = "tools";
                return;
            case "tool-called":
                ensureCall(event.item, at, displayToolName(event.tool), event.args);
                updateCall(event.item, (call) => ({...call, name: displayToolName(event.tool), toolId: event.tool, args: event.args as JsonValue}));
                phase = "tools";
                return;
            case "tool-result":
                updateCall(event.item, (call) => {
                    const failure = event.ok || event.code === undefined ? undefined : toolFailureText({code: event.code, status: "error"});
                    const images = toViewImages(event.images);
                    return {
                        ...call,
                        status: call.status === "denied" ? "denied" : event.ok ? "success" : "error",
                        ...(event.ok ? {
                            result: {
                                text: event.text,
                                truncated: event.truncated === true,
                                ...(event.details === undefined ? {} : {details: event.details as JsonValue}),
                                ...(images === undefined ? {} : {images}),
                            },
                        } : {error: event.text}),
                        ...(event.code === undefined ? {} : {code: event.code}),
                        ...(failure === undefined || call.status === "denied" ? {} : {failure}),
                    };
                });
                phase = "requesting";
                return;
            case "tool-finished":
                // NeuroBook 的工具以 `tool-result` 为准，它带真实的结果；这里只收引擎自带的工具。
                updateCall(event.item, (call) => {
                    if (call.status !== "running") return call;
                    const images = toViewImages(event.images);
                    return {
                        ...call,
                        status: event.ok ? "success" : "error",
                        ...(event.ok ? {
                            result: {
                                text: event.text,
                                truncated: event.truncated === true,
                                ...(images === undefined ? {} : {images}),
                            },
                        } : {error: event.text}),
                    };
                });
                phase = "requesting";
                return;
            case "approval": {
                const {outcome} = event;
                if (outcome !== "allowed" && event.item !== null) updateCall(event.item, (call) => ({...call, status: "denied", note: NOT_APPROVED[outcome]}));
                return;
            }
            case "turn-finished": finish(at, event.outcome, event.failure); return;
        }
    };

    return {
        apply(item) {
            if (item.seq <= last) return;
            last = item.seq;
            applyEvent(item.event, item.at);
        },
        messages: () => messages,
        runSpans: () => spans,
        lastSeq: () => last,
        runningSince: () => since,
        phase: () => phase,
        failure: () => failed,
        answered: (turn = "any") => {
            const from = turn === "any" ? 0 : messages.findLastIndex((message) => message.kind === "user");
            return messages.slice(Math.max(0, from)).some((message) => message.kind === "assistant" && (message.text !== "" || message.thinking !== "" || message.toolCalls.length > 0));
        },
    };
}
