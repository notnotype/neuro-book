/**
 * 一场对话的连续时间线（docs/specs/agent/external-sessions.md“换模型接着聊”）：内置会话的消息、它后面接着的几段外部对话，以及两者之间换
 * 模型的轻痕。各段的记录仍各存各的，这里只在画的时候排到一起。
 */

import type {ComposerIcon, MessageView, RunSpanView, SystemMessageView} from "@notnotype/nb-agent-ui";
import {agentRef, startsTurnGroup} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {ChatFailure, ChatItem, externalChatsContract} from "../shared/external-chats";
import type {SwitchModel} from "../shared/model-switch";
import {agentText} from "../shared/text";
import {createChatTranscript} from "./external-chat-messages";

/** 一段外部对话读到的样子；前面几段不会再变，读一次就够。 */
export interface LegRecord {
    readonly state: "loading" | "ready" | "failed";
    readonly messages: readonly MessageView[];
    readonly spans: readonly RunSpanView[];
}
const LOADING: LegRecord = {state: "loading", messages: [], spans: []};

export interface LegReader {
    /** 第一次问到时开始读；响应式。读失败的下次打开会话再读（`forget`）。 */
    of(chat: ChatItem): LegRecord;
    forget(): void;
}

export function createLegReader(deps: {
    readonly remote: Pick<RemoteClient<typeof externalChatsContract>, "read">;
    readonly failureText: (failure: ChatFailure, chat: ChatItem) => string;
    readonly report: (code: string, message: string) => void;
}): LegReader {
    const legs = new Map<string, ShallowRef<LegRecord>>();
    const read = async (chat: ChatItem, into: ShallowRef<LegRecord>): Promise<void> => {
        const transcript = createChatTranscript((failure) => deps.failureText(failure, chat));
        for (let done = false; !done;) {
            const page = await deps.remote.read({chat: chat.id, after: transcript.lastSeq()});
            if (!page.ok) {
                deps.report("external-chat-read-failed", `${chat.id}: ${page.code}`);
                into.value = {...LOADING, state: "failed"};
                return;
            }
            for (const record of page.value.items) transcript.apply(record);
            done = page.value.done;
        }
        // 每段的消息 id 都从头编号：几段画在一起时要分得开。
        into.value = {state: "ready", messages: transcript.messages().map((message) => ({...message, id: legMessageId(chat.id, message.id)})), spans: transcript.runSpans()};
    };
    return {
        of(chat) {
            let leg = legs.get(chat.id);
            if (leg === undefined) {
                leg = shallowRef(LOADING);
                legs.set(chat.id, leg);
                void read(chat, leg);
            }
            return leg.value;
        },
        forget() {
            for (const [id, leg] of legs) if (leg.value.state === "failed") legs.delete(id);
        },
    };
}

const legMessageId = (chat: string, id: string): string => `${chat}:${id}`;

/** 换到一段外部对话那里的轻痕。内置会话日志里的由 `kernel-transcript` 画，两处样子相同。 */
export function switchTrace(chat: ChatItem, icon: ComposerIcon | undefined): SystemMessageView | null {
    const {switched} = chat;
    return switched === undefined ? null : {
        kind: "system", id: `switch:${chat.id}`, timestamp: switched.at, source: "model_switch", text: "",
        label: agentRef("stream.switchedTo", {model: switched.to.name}),
        modelSwitch: switchView(switched.from, switched.to, chat.botId === undefined ? "chat" : "bot", icon),
    };
}

/** 轻痕要画的内容；`digest`：带过去的是前情摘要时给，写明留在原地的是什么，带的是原话时为 null。 */
export function switchView(from: SwitchModel, to: SwitchModel, digest: "chat" | "bot" | null, icon: ComposerIcon | undefined): NonNullable<SystemMessageView["modelSwitch"]> {
    return {
        model: to.name,
        ...(icon === undefined ? {} : {icon}),
        ...(digest === null ? {} : {note: agentText(digest === "bot" ? "externalChats.handoff.traceNoteBot" : "externalChats.handoff.traceNote")}),
        back: {modelKey: from.key, label: from.name},
    };
}

export interface TimelinePart {
    readonly trace: SystemMessageView | null;
    readonly messages: readonly MessageView[];
}

/**
 * 按时间接起来。外部几段聊着的时候，内置会话里仍可能多出别的内容（日程、后台任务的回执），所以不是简单地接在后面：各边按轮切开，
 * 一轮始终完整，轮与轮按开始的时刻排；同一边里的次序不变。
 */
export function joinTimeline(native: readonly MessageView[], parts: readonly TimelinePart[]): readonly MessageView[] {
    const outer = parts.flatMap(({trace, messages}) => [...(trace === null ? [] : [[trace]]), ...groups(messages)]);
    if (outer.length === 0) return native;
    const inner = groups(native);
    const joined: MessageView[] = [];
    let next = 0;
    for (const group of inner) {
        const start = group[0]!.timestamp;
        while (next < outer.length && outer[next]![0]!.timestamp < start) joined.push(...outer[next++]!);
        joined.push(...group);
    }
    for (; next < outer.length; next += 1) joined.push(...outer[next]!);
    return joined;
}
function groups(messages: readonly MessageView[]): MessageView[][] {
    const found: MessageView[][] = [];
    for (const message of messages) {
        if (found.length === 0 || startsTurnGroup(message)) found.push([message]);
        else found.at(-1)!.push(message);
    }
    return found;
}

/**
 * 相邻两道轻痕之间没人说过话：只留后一道，来处算前一道的；换了一圈回到原来的模型就都不留。只有最后一道能“换回”，更早的点了会让人
 * 以为能回到那一刻。
 */
export function tidyTraces(messages: readonly MessageView[], currentKey: string | null): readonly MessageView[] {
    const last = messages.findLastIndex(isTrace);
    if (last < 0) return messages;
    const kept: MessageView[] = [];
    /** 眼前这一串挨着的轻痕里，第一道从哪个模型换来；隔着话就清掉。 */
    let origin: {readonly back: Trace["modelSwitch"]["back"]} | null = null;
    for (const [index, message] of messages.entries()) {
        if (!isTrace(message)) {
            origin = null;
            kept.push(message);
            continue;
        }
        const repeated = origin !== null;
        if (repeated) kept.pop();
        origin ??= {back: message.modelSwitch.back};
        const {back} = origin;
        const returned = index === last && back !== undefined && back.modelKey === currentKey;
        if (repeated && returned) continue;
        kept.push(index !== last || returned ? withBack(message, undefined) : repeated ? withBack(message, back) : message);
    }
    return kept;
}
type Trace = SystemMessageView & {readonly modelSwitch: NonNullable<SystemMessageView["modelSwitch"]>};
const isTrace = (message: MessageView): message is Trace => message.kind === "system" && message.source === "model_switch" && message.modelSwitch !== undefined;
/** 去掉“换回”的那一份按原消息记着：流式时每一帧都重算，没变的消息要是同一个对象，视图才不重画。 */
const plain = new WeakMap<Trace, Trace>();
function withBack(message: Trace, back: Trace["modelSwitch"]["back"]): Trace {
    const {back: old, ...modelSwitch} = message.modelSwitch;
    if (back !== undefined) return {...message, modelSwitch: {...modelSwitch, back}};
    if (old === undefined) return message;
    const stripped = plain.get(message) ?? {...message, modelSwitch};
    plain.set(message, stripped);
    return stripped;
}
