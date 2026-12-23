/**
 * 远程合同 `nbook.agent/external-chats`（docs/specs/agent/external-sessions.md）：外部对话的列表、记录与指令。记录（`ChatEvent`）是界面
 * 唯一的依据：服务端把 Codex 的条目归一成它、按先后编号存盘，窗口按 `seq` 补读与接着听，再在本地折成消息（`web/external-chat-messages.ts`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

export const CHAT_ID_PATTERN = "^chat-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$";
export const CHAT_TEXT_LIMIT = 200_000;
export const CHAT_TITLE_LIMIT = 200;

/** `prepare` 的失败与一轮出错的原因用同一组码（失败与恢复的表）。 */
export const chatFailures = ["not-installed", "not-logged-in", "usage-limit", "model-unavailable", "tools-unavailable", "memory-not-isolated", "thread-gone", "network", "start-failed", "failed"] as const;
export type ChatFailureCode = (typeof chatFailures)[number];

const FailureSchema = Type.Object({
    code: Type.Unsafe<ChatFailureCode>(Type.Union(chatFailures.map((code) => Type.Literal(code)))),
    /** Codex 的原话，只进“详情”。 */
    detail: Type.Optional(Type.String()),
    /** 额度恢复的时刻（毫秒），知道时才有。 */
    resetsAt: Type.Optional(Type.Number()),
}, {additionalProperties: false});
export type ChatFailure = {readonly code: ChatFailureCode; readonly detail?: string; readonly resetsAt?: number};

export type TurnOutcome = "completed" | "stopped" | "failed" | "interrupted";
export type ApprovalOutcome = "allowed" | "denied" | "expired" | "cancelled" | "stopping" | "disabled";

/**
 * 一条记录。`item` 是 Codex 的条目 id。`text`、`thinking` 是增量，`assistant`、`thought` 是说完时的全文，以全文为准。
 * NeuroBook 自己的工具有两个来源：Codex 报的 `tool-started`、`tool-finished`，与经 MCP 进来的 `tool-called`、`tool-result`（带真实的工具 id、
 * 失败码与结构化值）；两边到达的先后不定，同一个 `item` 合成一张卡。
 */
export type ChatEvent =
    | {readonly type: "user"; readonly text: string}
    | {readonly type: "turn-started"; readonly model: string | null}
    | {readonly type: "text"; readonly item: string; readonly delta: string}
    | {readonly type: "assistant"; readonly item: string; readonly text: string}
    | {readonly type: "thinking"; readonly item: string; readonly delta: string}
    | {readonly type: "thought"; readonly item: string; readonly text: string}
    | {readonly type: "tool-started"; readonly item: string; readonly name: string; readonly args: unknown}
    | {readonly type: "tool-finished"; readonly item: string; readonly ok: boolean; readonly text: string}
    | {readonly type: "tool-called"; readonly item: string; readonly tool: string; readonly args: unknown}
    | {readonly type: "tool-result"; readonly item: string; readonly ok: boolean; readonly text: string; readonly code?: string; readonly details?: unknown; readonly truncated?: true}
    | {readonly type: "approval"; readonly item: string | null; readonly tool: string; readonly outcome: ApprovalOutcome; readonly note?: string}
    | {readonly type: "turn-finished"; readonly outcome: TurnOutcome; readonly failure?: ChatFailure};

export interface ChatRecordItem {
    readonly seq: number;
    readonly at: number;
    readonly event: ChatEvent;
}

const ChatItemSchema = Type.Object({
    id: Type.String(),
    runtime: Type.Literal("codex"),
    title: Type.String(),
    /** 绑定的作品：`name` 是短名，登记表里已没有时为 null。 */
    project: Type.Union([Type.Null(), Type.Object({id: Type.String(), name: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false})]),
    caller: Type.Optional(Type.String()),
    running: Type.Boolean(),
    waiting: Type.Boolean(),
    /** 最近一轮的结局；还没有完过一轮时为 null。 */
    outcome: Type.Union([Type.Null(), Type.Literal("completed"), Type.Literal("stopped"), Type.Literal("failed"), Type.Literal("interrupted")]),
    unread: Type.Boolean(),
    archived: Type.Boolean(),
    updatedAt: Type.Number(),
}, {additionalProperties: false});
export type ChatItem = Static<typeof ChatItemSchema>;

const NoDetail = Type.Undefined();
const None = Type.Object({}, {additionalProperties: false});
const Chat = {chat: Type.String({pattern: CHAT_ID_PATTERN})};
const ById = Type.Object(Chat, {additionalProperties: false});
const NotFound = {"not-found": NoDetail} as const;
const Stopping = {"agent-stopping": NoDetail} as const;
const RecordItem = Type.Unsafe<ChatRecordItem>(Type.Object({}, {additionalProperties: true}));

const methods = {
    /** 找到并启动 Codex、核对登录。失败也是结果，不是合同失败。 */
    prepare: {
        input: None,
        output: Type.Union([Type.Object({ok: Type.Literal(true), model: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false}), Type.Object({ok: Type.Literal(false), failure: FailureSchema}, {additionalProperties: false})]),
        effect: "write",
        errors: Stopping,
    },
    list: {input: None, output: Type.Object({items: Type.Array(ChatItemSchema)}, {additionalProperties: false}), effect: "read"},
    create: {
        input: Type.Object({project: Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 4096})])}, {additionalProperties: false}),
        output: ById,
        effect: "write",
        errors: {...Stopping, "project-not-found": NoDetail},
    },
    send: {
        input: Type.Object({...Chat, text: Type.String({minLength: 1, maxLength: CHAT_TEXT_LIMIT, pattern: "\\S"})}, {additionalProperties: false}),
        output: None,
        effect: "write",
        errors: {...NotFound, ...Stopping, running: NoDetail, archived: NoDetail},
    },
    stop: {input: ById, output: None, effect: "write", errors: NotFound},
    rename: {input: Type.Object({...Chat, title: Type.String({maxLength: 2000})}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, "invalid-title": NoDetail}},
    archive: {input: Type.Object({...Chat, archived: Type.Boolean()}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, running: NoDetail}},
    remove: {input: ById, output: None, effect: "write", errors: {...NotFound, running: NoDetail}},
    /** 看到了 `seq` 为止；比已记的小时什么也不做。 */
    seen: {input: Type.Object({...Chat, seq: Type.Integer({minimum: 0})}, {additionalProperties: false}), output: None, effect: "write", errors: NotFound},
    /** `seq` 大于 `after` 的记录，一页不超过 `CHAT_PAGE_BYTES`；`done` 为假时从最后一条接着读。 */
    read: {
        input: Type.Object({...Chat, after: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        output: Type.Object({items: Type.Array(RecordItem), done: Type.Boolean()}, {additionalProperties: false}),
        effect: "read",
        errors: NotFound,
    },
} as const;

/** 一页记录的上限；单条超过时单独成页。 */
export const CHAT_PAGE_BYTES = 256 * 1024;

const events = {
    /** 列表里的任何一项变了：没有载荷，重取 `list`。流式的回复不触发它。 */
    changed: {filter: None, payload: None},
    /** 这场对话新写下的记录。先订阅再 `read`，`onResync` 时从手里最后的 `seq` 补读。 */
    log: {filter: ById, payload: RecordItem},
} as const;

export const externalChatsContract = defineRemoteService({id: "nbook.agent/external-chats", version: 1, provider: "server", callers: ["browser"], methods, events});
