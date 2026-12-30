/**
 * 把新内核的会话（快照、当前路径、日志帧与状态帧）合成视图要的数据，给 NeuroBook 的宿主用。输入是 JSON，本包不依赖 nb-harness，只认这里读到的字段；另有跑真内核的对契约测试（`kernel-transcript.test.ts`）。旧内核的适配器见 `harness.ts`。
 *
 * 分工：
 * - **路径上的状态**（消息、待处理的事项、中断）由 `applyPath` 整份重建，之后按日志帧增量更新。回退、切分支时宿主重取路径再来一次，
 *   不把各分支的日志接在一起（`applyEvent` 遇到 `leafChanged` 交回 `"leaf-changed"` 通知它）。
 * - **会话级的状态**（标题、设置、缓冲区、待发的提醒与门、累计用量）以 `applySnapshot` 为基线，之后按日志帧增量更新；`path` 不返回这些事件。
 * - **增量只画“正在生成的那条”**，`assistant` 事件到了整条换掉。一次请求重发时丢掉半截（带 `retry` 的 `modelFailed`）。
 *
 * 每种事件只有一个去向，认不出的记 `problems()`，不抛错、不中断回放：输入来自磁盘与网络，日志里可能有更新版本写的事件。
 * 交出去的消息对象不再改动，状态变了换新对象；没变时 `messages()` 给同一个数组，宿主放进响应式状态不会多算。
 *
 * docs/specs/agent/conversation.md 输出 5、15–18；事件表见 Task 计划。
 */

import {isLocaleMap} from "@notnotype/nb-ui/text";
import type {LocaleMap, Text} from "@notnotype/nb-ui/text";

import {causeLine} from "./cause";
import {errorResumeState} from "./continue-codes";
import {agentRef} from "./text";
import type {AgentTextKey} from "./text";
import type {AssistantMessageView, Cause, CompactionView, ContentBlockView, ErrorDetailView, JsonValue, MessageView, ModelSwitchView, ResumeState, RunSpanView, RunStatus, ToolCallStatus, ToolCallView, UsageView, UserMessageView} from "./types";

export type KernelTranscriptProblem = {readonly source: string; readonly reason: string};

/**
 * 等用户的一个事项。`request` 是内核事件里的原文：审批是 `{tool, args, effect, reason?}`，提问是工具给的 `{question, data}`。
 * `async`：异步提问，不让运行停下，进停靠区（docs/specs/ui/agent-conversation-view.md“输入框与待处理区”）。
 * `within`：嵌套调用的事项，`tool` 是外层工具的 id（没换成界面名），`invocation` 是外层那次调用的身份；`callId` 这时是嵌套调用的 id。
 */
export type KernelPending = {
    readonly id: string;
    readonly callId: string;
    readonly kind: "approval" | "question";
    readonly request: JsonValue;
    readonly async?: true;
    readonly within?: {readonly tool: string; readonly invocation: string};
};

/**
 * 缓冲区里的一条（harness/runtime.md 输出 103）：发出者（没有是用户）、就绪或留着、留着的原因与停的人、改过几次、受理它的指令。
 * `attachments` 是原样的附件（合并留着的话时要带上）。
 */
export type KernelQueued = {
    readonly id: string;
    readonly mode: "steer" | "followup";
    readonly text: string;
    readonly attachments?: readonly JsonValue[];
    readonly by?: KernelIssuer;
    readonly state: "ready" | "held";
    readonly cause?: KernelHeldCause;
    readonly heldBy?: KernelIssuer | {readonly kind: "user"};
    readonly edits: number;
    readonly commandId?: string;
};

/**
 * 待发的提醒（docs/specs/harness/runtime.md 输出 112）：会话或宿主交给会话、下一次对话请求带上。排队区只显示开头
 * （agent/conversation.md 输出 51），`summary` 至多 {@link NOTICE_SUMMARY_CHARS} 个字符；全文在取走之后的系统消息里。
 */
export type KernelNotice = {
    readonly id: string;
    readonly by: KernelIssuer;
    readonly summary: string;
    readonly wake: boolean;
    /** 只有发送方能撤回（后台任务的回执，runtime.md 输出 112）：排队区不画取消。 */
    readonly senderOnly: boolean;
};

/**
 * 提醒摘要的长度，与远程快照给的摘要同长（agent/sessions.md 输出 29）：快照只给摘要、日志帧给全文，两条来路都截到这么长，
 * 重取快照重建的与跟着帧增量的才一样。
 */
export const NOTICE_SUMMARY_CHARS = 200;

/** 话为什么留着：运行的收口方式（加码），或空闲时排的（开不起运行时带码）。 */
export type KernelHeldCause = {readonly end: string; readonly code?: string} | {readonly queued: "idle"; readonly code?: string};

export type KernelRun = {
    readonly status: RunStatus;
    /** 运行中的阶段；别的状态为 null。 */
    readonly phase: "requesting" | "streaming" | "tools" | "compacting" | null;
    /** 只压缩的运行（`runStarted.kind`）；别的运行为 null。 */
    readonly kind: "compact" | null;
    /** 这次运行的开始时刻（日志时间）；打开会话时运行已在跑、路径里找不到时为 null。 */
    readonly startedAt: number | null;
    /**
     * 模型请求失败后的重发：从第一次重发起一直留到这一轮有结果（下一条回复、第一个流式增量、收口或停止）。`resumeAt` 为 null 是请求
     * 在途（正在重发）；`cause` 为 null 是原因还不知道（压缩与审批请求的重发，或状态帧先于事件到达）。读的时候现算，
     * 不依赖状态帧与路径事件谁先到。
     */
    readonly retry: {readonly attempt: number; readonly max: number; readonly resumeAt: number | null; readonly cause: Cause | null} | null;
};

/** 累计的费用与 token（跨回退、含失败与后台用途），加上下文占用（最近一次回复的输入、缓存读、缓存写之和，即下一次请求至少要带的量）。 */
export type KernelUsage = {
    readonly cost: number;
    readonly unpriced: number;
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly context: number | null;
    /** 最近一次模型回复的缓存命中率；服务商不报缓存时为 null。 */
    readonly lastCacheHitRate: number | null;
};

/** `modelParent`：产生这条回复的模型请求的父节点，也就是内核 `after-step` 目标的 id。用户的话没有。 */
export type KernelAnchor = {readonly turnId: string | null; readonly modelParent: string | null};

export type KernelMeta = {
    readonly title: string | null;
    readonly description: string | null;
    readonly archived: boolean;
    readonly settings: {readonly [key: string]: JsonValue};
    /** 扩展的设置，按扩展 id：Agent 模式在这里。 */
    readonly extensionSettings: {readonly [extension: string]: {readonly [key: string]: JsonValue}};
    /** 快照的 `model`：`{ok: true, id, contextWindow, efforts}` 或 `{ok: false, code}`。 */
    readonly model: JsonValue;
    readonly profile: string | null;
    /** 会话为什么只读；可写时为 null。 */
    readonly readOnly: string | null;
};

export type KernelTranscript = {
    /** 会话级基线，也是日志帧的起点：seq 不大于快照 `head` 的日志帧之后会被丢掉。 */
    applySnapshot(snapshot: unknown): void;
    /** 只换解析到的模型（快照的 `model`）：模型库或会话的模型设置变了时用，运行状态、队列、路径与正在生成的那条都不动。 */
    setModel(model: unknown): void;
    /** 重建当前路径：先清掉路径上的状态（含正在生成的那条），再依次归约。 */
    applyPath(events: readonly unknown[]): void;
    /** 一条日志事件（log 帧的 `event`）。路径变了要重取时交回 `"leaf-changed"`。 */
    applyEvent(event: unknown): "leaf-changed" | null;
    /** 不进日志的帧：`delta`、`status`、`tool`。别的帧忽略。 */
    applyFrame(frame: unknown): void;
    /** 发送之后、内核确认之前先显示的用户消息。`commandId` 用来和受理事件对上；`queued` 为真时表示它发往队列（`steer`/`followup`），快照里已入队即撤掉。 */
    addOptimistic(message: {readonly id: string; readonly commandId: string; readonly text: string; readonly timestamp: number; readonly queued?: boolean}): void;
    /** 发送被拒，或用户选择移除。 */
    removeOptimistic(id: string): void;
    /** 连接断开、结果未知。 */
    markOptimisticUnknown(id: string): void;
    /** 重发发起时回到发送中状态。 */
    markOptimisticPending(id: string): void;
    /** 乐观消息是否还在（用于忽略重连快照或路径已确认后的迟到超时）。 */
    hasOptimistic(id: string): boolean;
    messages(): readonly MessageView[];
    pending(): readonly KernelPending[];
    run(): KernelRun;
    /** 这条消息在树上的位置，改写历史时用它精确选回退目标（docs/specs/agent/conversation.md 输出 25）。 */
    anchorOf(messageId: string): KernelAnchor | null;
    /** 这句话带的附件（事件里写的样子）：编辑重发时带上，不然图就丢了。 */
    attachmentsOf(messageId: string): readonly JsonValue[];
    /**
     * 计数消息的日志 seq：由不带工具调用的 `assistant` 事件合成的消息有，其余（半截文字、停止时补的空回复、正在生成的、带工具调用的）
     * 为 null；之后被标成停止的那条仍算。与 bots 的未读同一口径，宿主据此找未读线的起点（agent/conversation.md 输出 55）。两处的差别：
     * 这里只有当前路径上的（bots 数整份日志；有归属的会话不改写历史，没有别的分支），缺 `content` 或 `toolCalls` 的坏事件不合成消息。
     */
    countedSeq(messageId: string): number | null;
    /** 当前路径上所有 path 事件的 id，按路径顺序。 */
    pathIds(): readonly string[];
    /**
     * 各次运行在跑的时间区间，按时间先后；还在跑的最后一段 `to` 为 null。轮用时是它们与这一轮的 [起点, 终点] 的交集之和，
     * 出错、被停止、被打断之后到继续之间不在任何区间里（ui/agent-conversation-view.md 验收 56）。区间没变时引用不变。
     */
    runSpans(): readonly RunSpanView[];
    usage(): KernelUsage;
    queue(): readonly KernelQueued[];
    /** 待发的提醒，按发出的先后（runtime.md 输出 112）。 */
    notices(): readonly KernelNotice[];
    /** 唤起的门开着（runtime.md 输出 117）；没有门事件的旧会话按关着。 */
    wakeGateOpen(): boolean;
    meta(): KernelMeta;
    /**
     * 叶子上最后一次对话运行是不是停在当中、能接着跑（给输入框的“继续”）：以 `interrupted` 或 `error` 收口、最后一轮没有正常结束、
     * 之后没有新的运行、没有 `/clear`；出错的还要会话空闲、码不在不继续的码表里（`continue-codes.ts`）。只压缩的运行不算。
     * 判据照内核 `start` 能不能接着跑（`kernel-state.ts` 的 `lastChat`）写，两者的对照由测试守着；用户停止的，内核接、这里不给。
     */
    continuable(): ResumeState | null;
    /** 叶子上最后一次对话运行说完了没有：停下、出错、中断都不算；还没说过话的算。运行收口之后读。 */
    turnCompleted(): boolean;
    /**
     * 叶子上最后一次对话运行在空闲收口时的错误原因（含运行编号与最后一条对话模型请求的状态码），供宿主对密钥被拒、额度用完等模型故障
     * 在输入框顶部展示内嵌修复与一键换模型眉区；最后一轮正常结束、已被清空或仍在运行时为 null。
     */
    turnError(): {readonly runId: unknown; readonly cause: Cause} | null;
    problems(): readonly KernelTranscriptProblem[];
};

type JsonRecord = {readonly [key: string]: unknown};

const isRecord = (value: unknown): value is JsonRecord => value !== null && typeof value === "object" && !Array.isArray(value);
const stringField = (record: JsonRecord, key: string): string | null => (typeof record[key] === "string" ? record[key] : null);
/** `display.label`：字符串或按语言给的几份；内核不收消息目录的引用（harness/extensions.md 输出 40），读的一方同样不认，原样交给界面解析。 */
const isDisplayLabel = (value: unknown): value is string | LocaleMap => typeof value === "string" || isLocaleMap(value);
const numberField = (record: JsonRecord, key: string): number | null => (typeof record[key] === "number" && Number.isFinite(record[key]) ? record[key] : null);

function toJsonValue(value: unknown): JsonValue {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (Array.isArray(value)) return value.map(toJsonValue);
    if (isRecord(value)) {
        const result: {[key: string]: JsonValue} = {};
        for (const [key, item] of Object.entries(value)) if (item !== undefined && typeof item !== "function") result[key] = toJsonValue(item);
        return result;
    }
    return null;
}

/** 运行结束的码（内核与守卫写的），比类别说得更清楚。 */
const CODE_KEYS: {readonly [code: string]: AgentTextKey} = {
    "cost-limit": "kernel.error.costLimit",
    "tool-call-loop": "kernel.error.toolCallLoop",
    "empty-reply": "kernel.error.emptyReply",
    "thinking-loop": "kernel.error.thinkingLoop",
    "first-event-timeout": "kernel.error.firstEventTimeout",
    "compaction-failed": "kernel.error.compactionFailed",
};
/**
 * 固定会话（bot 的主对话）里换掉的说法：这些码的通用说法提到开新会话，固定会话开不了（ui/agent-conversation-view.md 的“用法档”）。
 * 只换说法，不复制语言包。
 */
const PINNED_CODE_KEYS: {readonly [code: string]: AgentTextKey} = {
    "compaction-failed": "kernel.error.compactionFailedPinned",
};
const RETRYABLE_KINDS = new Set(["network", "rate_limit", "provider"]);

/** 不变成消息、也不影响别的状态的内核事件。列出来是为了和“认不出”分开：认不出的记问题。 */
const IGNORED = new Set(["sessionCreated", "turnStarted", "toolsAnnounced", "modelEnded", "profileChanged", "approvalRemembered", "extensionFailed", "reactionLimit"]);
const USAGE_EVENTS = new Set(["assistant", "modelEnded", "modelFailed"]);

/** `modelFailed` 里给排查的人看的几样，原样交出；都没有时没有详情。 */
function failureDetail(data: JsonRecord): ErrorDetailView | null {
    const status = numberField(data, "status");
    const code = stringField(data, "code");
    const message = stringField(data, "message");
    if (status === null && code === null && message === null) return null;
    const request = numberField(data, "request");
    return {...(status === null ? {} : {status}), ...(code === null ? {} : {code}), ...(message === null ? {} : {message}), ...(request === null ? {} : {request})};
}

/**
 * 运行收口的错误块文字：内核与守卫写的码用自己的说法；其余按原因写（`cause.ts`），状态码是这次运行最后一条对话请求失败时带的
 * （`status`，调用方按请求号对上），码比类别说得更清楚。
 */
function errorText(error: JsonRecord, pinned: boolean, status?: number): Text {
    const code = stringField(error, "code");
    const kind = stringField(error, "kind") ?? "local";
    const byCode = code === null ? undefined : (pinned ? PINNED_CODE_KEYS[code] : undefined) ?? CODE_KEYS[code];
    if (byCode !== undefined) return agentRef(byCode);
    return causeLine({kind, ...(status === undefined ? {} : {status}), ...(code === null ? {} : {code})});
}

/** 内核 `lastChat` 的界面镜像（`kernel-state.ts`）：叶子上最后一次对话运行的收口方式与最后一轮有没有正常结束。 */
type LastChat = {readonly runId: unknown; readonly end: string | null; readonly lastTurnCompleted: boolean; readonly error: {readonly kind: string | null; readonly code: string | null; readonly status?: number} | null};

/** 状态帧里的重发：`attempt`、`max` 必须是数字（日志与帧是不可信输入），`resumeAt` 是等待到的时刻。 */
type StatusRetry = {readonly attempt: number; readonly max: number; readonly resumeAt: number | null};
/** 一段“重发中”：第一条带 `retry` 的对话请求失败起，到这一轮有结果止。 */
type RetrySegment = {readonly attempt: number; readonly max: number; readonly cause: Cause};

function statusRetryOf(value: unknown): StatusRetry | null {
    if (!isRecord(value)) return null;
    const attempt = numberField(value, "attempt");
    const max = numberField(value, "max");
    return attempt === null || max === null ? null : {attempt, max, resumeAt: numberField(value, "resumeAt")};
}

/** `modelFailed` 的原因：类别缺省按 `local`；状态码与码不是预期类型时当没有。 */
function causeOf(data: JsonRecord): Cause {
    const status = numberField(data, "status");
    const code = stringField(data, "code");
    return {kind: stringField(data, "kind") ?? "local", ...(status === null ? {} : {status}), ...(code === null ? {} : {code})};
}

/** 压缩事件里能给界面的部分（数字与字符串）；缺字段、认不出的不显示，不报错。 */
function compactionView(data: JsonRecord, turnStarts: readonly string[]): CompactionView | null {
    const method = stringField(data, "method");
    const before = numberField(data, "tokensBefore");
    const after = numberField(data, "tokensAfter");
    if (method === null || before === null || after === null) return null;
    const details = isRecord(data.details) ? data.details : {};
    const usage = isRecord(details.usage) ? details.usage : null;
    const modelName = stringField(details, "model");
    const restored = Array.isArray(data.restored) ? data.restored.flatMap((item): CompactionView["restored"] => {
        if (!isRecord(item)) return [];
        const kind = item.kind === "file" || item.kind === "plan" || item.kind === "log" || item.kind === "skill" ? item.kind : null;
        const target = stringField(item, "target");
        return kind === null || target === null ? [] : [{kind, target, tokens: numberField(item, "tokens") ?? 0, truncated: item.truncated === true}];
    }) : [];
    const kept = stringField(data, "firstKeptEntryId");
    const keptAt = kept === null ? -1 : turnStarts.indexOf(kept);
    return {
        method,
        tokensBefore: before,
        tokensAfter: after,
        model: modelName === null || usage === null ? null : {name: modelName, input: numberField(usage, "input") ?? 0, output: numberField(usage, "output") ?? 0, cacheRead: numberField(usage, "cacheRead") ?? 0, cacheWrite: numberField(usage, "cacheWrite") ?? 0, cost: usage.cost === null ? null : numberField(usage, "cost")},
        require: Array.isArray(details.require) ? details.require.filter((item): item is string => typeof item === "string") : [],
        restored,
        omitted: Array.isArray(data.omitted) ? data.omitted.length : 0,
        // 没有摘要（shake）时每一轮都还在、只换了占位，“保留最近几轮”没有意思。
        keptTurns: keptAt === -1 || data.replacement === null ? null : turnStarts.length - keptAt,
    };
}

function usageView(usage: unknown): UsageView | null {
    if (!isRecord(usage)) return null;
    const [input, output, cacheRead, cacheWrite] = ["input", "output", "cacheRead", "cacheWrite"].map((key) => numberField(usage, key));
    if (input === null || output === null || cacheRead === null || cacheWrite === null) return null;
    // 不完整又全是 0 是没有用量记录（内核的 `hasUsage`）：迁入的历史都是这样，当成 0 会把上下文清零、把每条都数成单价未知。
    if (usage.complete === false && [input, output, cacheRead, cacheWrite, numberField(usage, "totalTokens")].every((count) => count === null || count === 0)) return null;
    return {input: input!, output: output!, cacheRead: cacheRead!, cacheWrite: cacheWrite!, cost: usage.cost === null ? null : numberField(usage, "cost")};
}

/** 工具结果的状态与副文字。 */
function callOutcome(data: JsonRecord): {status: KernelToolFailure["status"] | "success"; note?: Text} {
    const code = stringField(data, "code");
    const by = stringField(data, "by");
    switch (data.status) {
        case "ok": return {status: "success"};
        case "error": return {status: code === "invalid-arguments" ? "invalid" : "error"};
        case "unknown": return {status: "unknown", note: agentRef("kernel.tool.unknown")};
        case "denied":
        case "blocked":
            if (code === "user-denied" || by === "user") return {status: "denied", note: agentRef("kernel.tool.deniedByUser")};
            if (code === "read-only") return {status: "denied", note: agentRef("kernel.tool.readOnly")};
            if (code === "mode-blocked") return {status: "denied", note: agentRef("kernel.tool.modeBlocked")};
            if (code === "aborted" || code === "interrupted-before-approval") return {status: "denied", note: agentRef("kernel.tool.notStarted")};
            return {status: "denied", note: agentRef("kernel.tool.deniedByRule")};
        default: return {status: "error"};
    }
}

/**
 * 正在写的工具参数还不是合法的 JSON：抽路径、标题与字数，让界面先画出“在写哪个文件、写了多少”，卡片的标题（例如 eval 的
 * `title`）也不空着。只认已经写完的字段值。
 */
function streamingArgs(text: string): JsonValue {
    const field = (name: string): string | undefined => {
        const raw = new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, "u").exec(text)?.[1];
        if (raw === undefined) return undefined;
        try {
            return JSON.parse(`"${raw}"`) as string;
        } catch {
            // 转义写了一半之类的：先按原样显示，参数写完后整条换掉。
            return raw;
        }
    };
    const path = field("path");
    const title = field("title");
    return {...(path === undefined ? {} : {path}), ...(title === undefined ? {} : {title}), partialChars: text.length};
}

/** 嵌套调用结果的预览是前若干字节，`size` 是全文的字节数：比预览长就是只给了预览。 */
const utf8 = new TextEncoder();
const isPreviewOnly = (preview: string, size: number | null): boolean => size !== null && size > utf8.encode(preview).length;

/** 还没有结果的调用（审批中、执行中）：外层调用有了结果、它们还没有时，按“不知道有没有执行完”收口。 */
const unsettled = (status: ToolCallStatus): boolean => status === "running" || status === "streaming";

const NO_USAGE: KernelUsage = {cost: 0, unpriced: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, context: null, lastCacheHitRate: null};
const NO_META: KernelMeta = {title: null, description: null, archived: false, settings: {}, extensionSettings: {}, model: null, profile: null, readOnly: null};
const IDLE_RUN: KernelRun = {status: "idle", phase: null, kind: null, startedAt: null, retry: null};

type LiveCall = {readonly id: string; readonly name: string; readonly toolId?: string; args: string};
type Live = {request: number; next: number; text: string; thinking: string; calls: LiveCall[]; broken: boolean};
type Optimistic = {readonly commandId: string; readonly queued: boolean; view: UserMessageView};

/** 别的会话或宿主以自己的身份发来的话的发出者（`input`、`steer` 事件的 `by`，harness/runtime.md 输出 85）；用户发的没有。 */
export type KernelIssuer = {readonly kind: "session"; readonly id: string} | {readonly kind: "host"; readonly source: {readonly plugin: string; readonly label: string; readonly ref?: string; readonly at?: number}};

/** 事件里的发出者；认不出的按没有（用户）。 */
function issuerOf(value: unknown): KernelIssuer | {readonly kind: "user"} | null {
    if (!isRecord(value)) return null;
    if (value.kind === "user") return {kind: "user"};
    if (value.kind === "session" && typeof value.id === "string") return {kind: "session", id: value.id};
    if (value.kind === "host" && isRecord(value.source) && typeof value.source.plugin === "string" && typeof value.source.label === "string") {
        const {plugin, label, ref, at} = value.source;
        return {kind: "host", source: {plugin, label, ...(typeof ref === "string" ? {ref} : {}), ...(typeof at === "number" ? {at} : {})}};
    }
    return null;
}

/** 会话或宿主的发出者；用户的与读不懂的是 null。 */
function otherIssuerOf(value: unknown): KernelIssuer | null {
    const issuer = issuerOf(value);
    return issuer === null || issuer.kind === "user" ? null : issuer;
}

/** 前 `count` 个字符（码点），不切开代理对；只走到第 `count` 个，不展开全文。 */
function firstChars(text: string, count: number): string {
    let out = "";
    let taken = 0;
    for (const char of text) {
        if (taken === count) break;
        out += char;
        taken += 1;
    }
    return out;
}

/** 日志帧的 `noticeQueued` 或快照的 `notices` 里的一项（快照给 `summary`，帧给 `text`）。 */
function noticeOf(value: unknown): KernelNotice | null {
    if (!isRecord(value) || typeof value.id !== "string") return null;
    const by = otherIssuerOf(value.by);
    const text = typeof value.text === "string" ? value.text : typeof value.summary === "string" ? value.summary : null;
    if (by === null || text === null) return null;
    return {id: value.id, by, summary: firstChars(text, NOTICE_SUMMARY_CHARS), wake: value.wake === true, senderOnly: value.senderOnly === true};
}

function heldCauseOf(value: unknown): KernelHeldCause | undefined {
    if (!isRecord(value)) return undefined;
    const code = typeof value.code === "string" ? {code: value.code} : {};
    if (typeof value.end === "string") return {end: value.end, ...code};
    if (value.queued === "idle") return {queued: "idle", ...code};
    return undefined;
}

/** 缓冲区里的一条：事件与快照共用一个读法。 */
function queuedOf(data: JsonRecord, defaults: {readonly state?: unknown; readonly edits?: unknown}): KernelQueued | null {
    const id = stringField(data, "id");
    if (id === null) return null;
    const input = isRecord(data.input) ? data.input : {};
    const by = issuerOf(data.by);
    const heldBy = issuerOf(data.heldBy);
    const cause = heldCauseOf(data.cause);
    const held = defaults.state === "held";
    return {
        id,
        mode: data.mode === "steer" ? "steer" : "followup",
        text: stringField(input, "text") ?? "",
        ...(Array.isArray(input.attachments) ? {attachments: input.attachments as readonly JsonValue[]} : {}),
        ...(by === null || by.kind === "user" ? {} : {by}),
        state: held ? "held" : "ready",
        ...(held && cause !== undefined ? {cause} : {}),
        ...(held && heldBy !== null ? {heldBy} : {}),
        edits: typeof defaults.edits === "number" ? defaults.edits : 0,
        ...(typeof data.commandId === "string" ? {commandId: data.commandId} : {}),
    };
}

/** 宿主给适配器的选项。 */
export type KernelTranscriptOptions = {
    /** 工具 id 换成界面认的名字。 */
    readonly toolName?: (id: string) => string;
    /** 路径上 `by` 是别的会话的那些话（父 Agent 发给子代理的）用谁的头像与名称；不给时都画成用户。 */
    readonly authorOf?: (by: KernelIssuer) => UserMessageView["author"];
    /**
     * 这是固定会话（bot 的主对话）：出错的说法不提开新会话。在合成那条消息时读，之后的变化不改已经合成的，所以宿主要在应用路径
     * 之前知道（NeuroBook 的宿主等会话头的归属读到再取路径）。
     */
    readonly pinned?: () => boolean;
    /**
     * 这次调用是怎么放行的（开始事件里的 `approval`）写成一句，画在工具详情的最后一行；交回 `undefined` 时不画。`cause` 是内核写的
     * JSON，形状由宿主认（日志里可能有更新版本写的），本包不解释。不给时详情都没有这一行（docs/specs/agent/conversation.md 输出 64）。
     */
    readonly approvalTextOf?: (approval: KernelApproval) => Text | undefined;
    /**
     * 一次失败的调用按码写成给用户看的一句，画在工具详情的第一行，下面照旧是工具的原文；交回 `undefined` 时只有原文。码是领域自己的，
     * 本包不认识也不拼键（docs/specs/agent/conversation.md 输出 77）。
     */
    readonly toolFailureTextOf?: (failure: KernelToolFailure) => Text | undefined;
    /**
     * 宿主迁入历史时留在路径上的记号（`hostMarked`，harness/runtime.md 输出 147）认成一次换模型；`data` 的形状由宿主认。交回 `null`
     * 或不给时这个记号不画。
     */
    readonly switchOf?: (data: JsonValue) => ModelSwitchView | null;
};

/**
 * 一次失败的调用：`tool` 是工具 id，`code` 取内核记在结果上的码，没有时取工具写在 `details.code` 里的。同一个码在不同状态下意思不同
 * （`aborted` 在 `denied` 时是没有执行，在 `unknown` 时是不知道有没有执行完），所以 `status` 一起给。
 */
export type KernelToolFailure = {readonly tool: string; readonly code: string; readonly status: "error" | "invalid" | "denied" | "unknown"; readonly details?: JsonValue};

/** 开始事件里的放行记录：`by` 是放行者，`cause` 是原因，旧日志没有。 */
export type KernelApproval = {readonly by: string; readonly cause?: JsonValue};

/** 建一个空的适配器：宿主按 docs/specs/agent/conversation.md 输出 5 的先后交给它快照、路径与帧。 */

export function createKernelTranscript(options: KernelTranscriptOptions = {}): KernelTranscript {
    const toolName = options.toolName ?? ((id: string) => id);
    const pinned = (): boolean => options.pinned?.() === true;
    /** 开始事件的 `approval` 换成详情最后一行的那句；没有记录、形状不对或宿主不写时为空对象，展开后不留 `approvedBy`。 */
    const approvedByOf = (data: JsonRecord): {approvedBy?: Text} => {
        const approval = data.approval;
        if (options.approvalTextOf === undefined || !isRecord(approval) || typeof approval.by !== "string") return {};
        const text = options.approvalTextOf({by: approval.by, ...(approval.cause === undefined ? {} : {cause: toJsonValue(approval.cause)})});
        return text === undefined ? {} : {approvedBy: text};
    };
    /** 失败的调用带上码与宿主写的那一句；成功的、没有码的不带。 */
    const failureOf = (status: KernelToolFailure["status"] | "success", tool: string, data: JsonRecord): Pick<ToolCallView, "code" | "failure"> => {
        if (status === "success") return {};
        const code = stringField(data, "code") ?? (isRecord(data.details) ? stringField(data.details, "code") : null);
        if (code === null) return {};
        const text = options.toolFailureTextOf?.({tool, code, status, ...(data.details === undefined ? {} : {details: toJsonValue(data.details)})});
        return {code, ...(text === undefined ? {} : {failure: text})};
    };
    const problems: KernelTranscriptProblem[] = [];
    const problem = (source: string, reason: string): void => void problems.push({source, reason});

    // 路径上的状态
    let logged: MessageView[] = [];
    let pending: KernelPending[] = [];
    /** 叶子上最后一次对话运行（只压缩的运行不算）；`/clear` 清空。 */
    let lastChat: LastChat | null = null;
    /**
     * 这次运行里路径事件的时间：最近一个（`runLastAt`），与比它更早的最近一个不同时间（`runPrevAt`）。只记路径事件：崩溃重开时补写的
     * 收口批（未配对的工具结果、`turnEnded`、`runEnded`）与同一刻写的 session 级 `profileChanged` 共用重开那一刻的时间戳，
     * 路径重建又读不到 session 级事件，两路取点要一致就只看路径。
     */
    let runLastAt: number | null = null;
    let runPrevAt: number | null = null;
    let runStartAt: number | null = null;
    /**
     * 各次运行“在跑”的区间，轮用时按它算（`RunSpanView`）。一次对话运行一段，从 `runStarted` 起：出错、被停止的到 `runEnded` 自己的时间；
     * 被打断的到收口批之前的最后一个路径事件（崩溃与优雅关闭在日志里分不出来，同一条规则：那之后到关闭的一段不计入，偏小不偏大）。
     * 回退后接着跑暂停的运行（`runResumed`）把它从暂停处断成两段。
     * 只压缩的运行不记：压缩分隔线不切轮，“出错、手动压缩、继续”仍是同一轮，压缩那几十秒不是这一轮在跑；记了就会被求交集时算进用时。
     * 已收口的在 `spans`，还没收口的从 `spanFrom` 起、`to` 为 null。
     */
    let spans: RunSpanView[] = [];
    let spanFrom: number | null = null;
    /** `runSpans()` 上一次交回的数组。 */
    let spansView: readonly RunSpanView[] = [];
    /**
     * 会话级事件 `runResumed`（接着跑暂停的运行）的时间，按运行记；路径上看不到它，所以不随重建清掉：重建之后读到这次运行的路径事件时，
     * 还能在同一处断开。已知限制（docs/specs/ui/agent-conversation-view.md 验收 56）：接着跑之后才打开的窗口读不到 `runResumed`，暂停那段算进用时；
     * 暂停期间扩展往路径上写了事件时，它把“最近一个路径事件”推到暂停里面，暂停前的一段也算进用时。
     */
    const resumes: {readonly runId: string; readonly at: number}[] = [];
    /** 正在跑的运行（含只压缩的）：`turnStarted`、`turnEnded` 只改它自己那次对话运行的 `lastTurnCompleted`。 */
    let openRun: {readonly runId: unknown} | null = null;
    /**
     * 这次运行里最近一条对话请求的失败原因，运行收口时读后即清。任何新的对话请求（`modelStarted`）、回复、新的运行都清掉它：
     * 只有紧挨着收口的那一条才算，上下文溢出先写一条不带 `retry` 的失败再压缩续跑，不是收口原因。
     */
    let lastFailure: Cause | null = null;
    /** 与 `lastFailure` 同一条失败的技术细节，错误气泡的“详情”用。只在 `lastFailure` 不为 null 时有意义，所以不另外清。 */
    let lastFailureDetail: ErrorDetailView | null = null;
    /** “重发中”这一段（带 `retry` 的对话请求失败起，到这一轮有结果止）；`run().retry` 读时与状态帧的等待时刻合并。 */
    let retrySegment: RetrySegment | null = null;
    /** 状态帧里的重发等待；与路径事件是两路输入，到达先后不定。 */
    let statusRetry: StatusRetry | null = null;
    let startedAt: number | null = null;
    let context: number | null = null;
    let lastCacheHitRate: number | null = null;
    let anchors = new Map<string, KernelAnchor>();
    let inputAttachments = new Map<string, readonly JsonValue[]>();
    /** 计数消息（不带工具调用的 `assistant` 事件合成的）的 id 到日志 seq：未读的口径（bots/main-conversation.md 输出 7）。 */
    let counted = new Map<string, number>();
    let pathIds: string[] = [];
    let anchorTurn: string | null = null;
    let anchorModelParent: string | null = null;
    let anchorRequest: number | null = null;
    /** 这次运行是不是只压缩的：它没有 `input`，运行收口时不能把上一轮的回复当成这次的。 */
    let runKind: "compact" | null = null;
    /** 路径上每一轮的 `turnStarted` 事件 id，按顺序：压缩的切点按它数“保留了几轮”。 */
    let turnStarts: string[] = [];
    /** `modelStarted` 记下的用途：`modelFailed` 不带用途，半截文字只有对话请求的才算回复。 */
    let purposes = new Map<number, string>();
    let live: Live | null = null;
    let lastSettledRequest = 0;
    /** 执行完、结果还没写下的调用（`tool` 帧）。 */
    let finishedCalls = new Map<string, ToolCallStatus>();

    // 会话级的状态
    let lastSeq = 0;
    let usage = NO_USAGE;
    let meta = NO_META;
    let queue: KernelQueued[] = [];
    let notices: KernelNotice[] = [];
    let wakeGate = false;
    let run = IDLE_RUN;
    let optimistic: Optimistic[] = [];
    const confirmOptimistic = (commandId: string) => {
        optimistic = optimistic.filter((item) => item.commandId !== commandId);
    };
    /** 乐观消息前面还有几条别的发出者放行出来、还没取走的话：取走一条少一条（ui/agent-conversation-view.md 的“前面还有 N 条”）。 */
    /**
     * 乐观消息等的是它被运行取走（`input`、`steer`）。它在那之前转成留着或被取消时（那次运行先收口、停止并清空），不会再被取走：
     * 撤掉乐观消息，留着的由排队区显示（`queue()` 不再藏它），取消的就没了。重连后快照里已是留着的同样撤。
     */
    const dropOptimisticFor = (items: readonly KernelQueued[]): void => {
        const ids = new Set(items.flatMap((item) => (item.commandId === undefined ? [] : [item.commandId])));
        if (ids.size > 0) optimistic = optimistic.filter((item) => !ids.has(item.commandId));
    };

    const withAhead = (item: Optimistic): UserMessageView => {
        const index = queue.findIndex((entry) => entry.commandId === item.commandId);
        if (index <= 0) return item.view;
        const ahead = queue.slice(0, index).filter((entry) => entry.state === "ready" && entry.by !== undefined).length;
        return ahead === 0 ? item.view : {...item.view, ahead};
    };

    let cached: readonly MessageView[] | null = null;
    let runCached: KernelRun | null = null;
    const touched = (): void => {
        cached = null;
        runCached = null;
    };

    /**
     * 重发行的数据，读的时候现算：次数与等待时刻取状态帧（请求在途时帧里没有重发，`resumeAt` 为 null），原因取路径事件里的
     * “重发中”这一段。帧先到、事件后到时原因先是 null，事件到了就有；压缩与审批请求的重发没有这一段，原因一直是 null。
     */
    const retryView = (): KernelRun["retry"] => {
        if (statusRetry === null && retrySegment === null) return null;
        return {
            attempt: statusRetry?.attempt ?? retrySegment!.attempt,
            max: statusRetry?.max ?? retrySegment!.max,
            resumeAt: statusRetry?.resumeAt ?? null,
            cause: retrySegment?.cause ?? null,
        };
    };

    const updateCall = (callId: string, change: (call: ToolCallView) => ToolCallView): boolean => {
        for (let index = logged.length - 1; index >= 0; index -= 1) {
            const message = logged[index]!;
            if (message.kind !== "assistant" || !message.toolCalls.some((call) => call.id === callId)) continue;
            logged[index] = {...message, toolCalls: message.toolCalls.map((call) => (call.id === callId ? change(call) : call))};
            return true;
        }
        return false;
    };

    /**
     * 改外层调用（按 `invocation` 找，嵌套事件只带外层的身份）下的一个子调用，没有就建：没开始就被拒的嵌套调用只有结果，
     * 审批中的先放占位。找不到外层调用交回 false。
     */
    const updateChild = (parent: string, childId: string, change: (child: ToolCallView | undefined) => ToolCallView): boolean => {
        for (let index = logged.length - 1; index >= 0; index -= 1) {
            const message = logged[index]!;
            if (message.kind !== "assistant") continue;
            const at = message.toolCalls.findIndex((call) => call.invocation === parent);
            if (at < 0) continue;
            const call = message.toolCalls[at]!;
            const children = call.children ?? [];
            const position = children.findIndex((child) => child.id === childId);
            const next = position < 0 ? [...children, change(undefined)] : children.map((child, i) => (i === position ? change(child) : child));
            logged[index] = {...message, toolCalls: message.toolCalls.map((item, i) => (i === at ? {...call, children: next} : item))};
            return true;
        }
        return false;
    };

    /** 嵌套事件与嵌套事项的 `within`：外层工具的 id 与那次调用的身份。 */
    const withinOf = (data: JsonRecord): {tool: string; invocation: string} | null => {
        const within = isRecord(data.within) ? data.within : null;
        const tool = within === null ? null : stringField(within, "tool");
        const invocation = within === null ? null : stringField(within, "invocation");
        return tool === null || invocation === null ? null : {tool, invocation};
    };

    const assistantFrom = (data: JsonRecord, id: string, timestamp: number, status: AssistantMessageView["status"], blocks: readonly unknown[], calls: readonly unknown[]): AssistantMessageView => {
        let text = "";
        let thinking = "";
        for (const block of blocks) {
            if (!isRecord(block)) continue;
            if (block.kind === "text" && typeof block.text === "string") text += block.text;
            if (block.kind === "thinking" && typeof block.text === "string") thinking += block.text;
        }
        const toolCalls = calls.flatMap((call): ToolCallView[] => {
            if (!isRecord(call) || typeof call.id !== "string" || typeof call.tool !== "string") return [];
            return [{id: call.id, name: toolName(call.tool), toolId: call.tool, status: "running", args: toJsonValue(call.args ?? {})}];
        });
        const view = usageView(data.usage);
        // 只有记过 `modelStarted` 的序号才是真发出去的请求（拦截层直接交回的回复也带序号，但没有请求）。
        const request = numberField(data, "request");
        const sent = request !== null && purposes.has(request);
        return {kind: "assistant", id, timestamp, status, text, thinking, model: stringField(data, "model") ?? "", toolCalls, contentOmitted: false, ...(view === null ? {} : {usage: view}), ...(sent ? {request} : {}), ...(stringField(data, "effort") === null ? {} : {effort: stringField(data, "effort")!})};
    };

    const contextOf = (data: JsonRecord): void => {
        const view = usageView(data.usage);
        if (view === null) return;
        context = view.input + view.cacheRead + view.cacheWrite;
        lastCacheHitRate = view.cacheRead + view.cacheWrite === 0 ? null : view.cacheRead / context;
    };

    /** 这次请求写下来了：它的增量到此为止。打开、重建时缓存的增量在路径之后才处理，晚到的不能再画出一条“正在生成”。 */
    const settleRequest = (request: number | null): void => {
        if (request === null) return;
        lastSettledRequest = Math.max(lastSettledRequest, request);
        if (live?.request === request) live = null;
    };

    /**
     * 记路径与锚点：扩展写的事件也是树上的节点，所以在分发之前。回复按 `request` 对上产生它的那次模型请求：拦截层可以不调 `next`
     * 直接交回回复，这时没有 `modelStarted`，不能算到上一次请求头上，否则重试会退到前一步、把前一步的工具再执行一遍。
     */
    function notePath(parsed: {record: JsonRecord; type: string; data: JsonRecord; id: string; at: number}): void {
        if (parsed.record.scope !== "path") return;
        pathIds.push(parsed.id);
        if (parsed.type === "runStarted") {
            runStartAt = runLastAt = parsed.at;
            runPrevAt = null;
        } else {
            // 回退后接着跑暂停的运行：这条事件与上一个路径事件之间隔着 `runResumed`，暂停的那段不是在跑，从暂停处断开、从接着跑那一刻重新起。
            // 同一次运行有几条 `runResumed`（回退过几次）时取最晚的：路径上读不到的那些分支的暂停不在这条路径的区间里。
            if (spanFrom !== null && runLastAt !== null && openRun !== null) {
                const resumedAt = resumes.reduce((latest, item) => (item.runId === openRun!.runId && item.at > runLastAt! && item.at <= parsed.at && item.at > latest ? item.at : latest), -1);
                if (resumedAt >= 0) {
                    spans.push({from: spanFrom, to: runLastAt});
                    spanFrom = resumedAt;
                }
            }
            if (runLastAt === null || parsed.at > runLastAt) {
                runPrevAt = runLastAt;
                runLastAt = parsed.at;
            }
        }
        const modelParentOf = (data: JsonRecord): string | null => {
            const request = numberField(data, "request");
            return request !== null && request === anchorRequest ? anchorModelParent : null;
        };
        switch (parsed.type) {
            case "turnStarted":
                anchorTurn = stringField(parsed.data, "turnId");
                anchorModelParent = null;
                anchorRequest = null;
                return;
            case "modelStarted":
                if (parsed.data.purpose === "turn") {
                    anchorModelParent = stringField(parsed.record, "parent");
                    anchorRequest = numberField(parsed.data, "request");
                }
                return;
            case "input":
            case "steer":
                anchors.set(parsed.id, {turnId: anchorTurn, modelParent: null});
                if (Array.isArray(parsed.data.attachments)) inputAttachments.set(parsed.id, parsed.data.attachments.map((item) => toJsonValue(item)));
                return;
            case "assistant":
            case "modelFailed":
                anchors.set(parsed.id, {turnId: anchorTurn, modelParent: modelParentOf(parsed.data)});
                return;
            case "runEnded":
                // 没开口就停了时界面用它画一条空回复：重试要回到最后那次请求之前。
                anchors.set(parsed.id, {turnId: anchorTurn, modelParent: anchorModelParent});
                return;
        }
    }

    /** 路径上的事件。session 事件走 `reduceSession`。 */
    function reducePath(type: string, data: JsonRecord, id: string, at: number, seq: number | null): void {
        const source = `${type} ${id}`;
        switch (type) {
            case "input":
            case "steer": {
                const text = stringField(data, "text") ?? "";
                // 带范围的附件文字里已经有它的标签，气泡按标签显示，不再单列一块。
                const attachments = Array.isArray(data.attachments) ? data.attachments.flatMap((item): ContentBlockView[] => (isRecord(item) && typeof item.uri === "string" && typeof item.from !== "number" ? [{kind: "attachment", locator: item.uri, name: item.uri.slice(item.uri.lastIndexOf("/") + 1), mimeType: item.kind === "image" ? "image/*" : "", bytes: 0}] : [])) : [];
                const by = otherIssuerOf(data.by);
                const author = by === null ? undefined : options.authorOf?.(by);
                logged.push({kind: "user", id, timestamp: at, intent: type === "steer" ? "steer" : "normal", blocks: [...(text === "" ? [] : [{kind: "text" as const, text}]), ...attachments], contentOmitted: false, ...(author === undefined ? {} : {author})});
                return;
            }
            case "assistant": {
                if (!Array.isArray(data.content) || !Array.isArray(data.toolCalls)) {
                    problem(source, "The assistant event has no content or toolCalls");
                    return;
                }
                settleRequest(numberField(data, "request"));
                lastFailure = null;
                retrySegment = null;
                logged.push(assistantFrom(data, id, at, "done", data.content, data.toolCalls));
                if (data.toolCalls.length === 0 && seq !== null) counted.set(id, seq);
                contextOf(data);
                return;
            }
            case "toolStarted": {
                const callId = stringField(data, "callId");
                const invocation = stringField(data, "invocation");
                // 实际执行的参数：拦截可能改过。`invocation` 是这次调用的唯一身份，宿主跨回复认调用用它（harness/runtime.md 输出 87），
                // 嵌套事件也按它找外层调用。
                if (callId !== null) updateCall(callId, (call) => ({...call, ...(data.args === undefined ? {} : {args: toJsonValue(data.args)}), ...(invocation === null ? {} : {invocation}), ...approvedByOf(data), startedAt: at}));
                return;
            }
            case "nestedToolStarted":
            case "nestedToolResult": {
                const within = withinOf(data);
                const nested = stringField(data, "id");
                const tool = stringField(data, "tool");
                if (within === null || nested === null || tool === null) {
                    problem(source, "The nested call has no id, tool or within");
                    return;
                }
                const args = toJsonValue(data.args ?? {});
                const clipped = data.argsClipped === true;
                const found = updateChild(within.invocation, nested, (child) => {
                    // 拦截层改派时开始事件写的是实际执行的工具、结果事件写的是代码原本调的那个：已有的名字以开始事件的为准。
                    const name = type === "nestedToolResult" && child?.invocation !== undefined ? child.name : toolName(tool);
                    const base: ToolCallView = {...(child ?? {status: "running" as const}), id: nested, name, toolId: tool, args, invocation: nested, ...(clipped || child?.argsPreview === true ? {argsPreview: true as const} : {})};
                    if (type === "nestedToolStarted") return {...base, status: "running", ...approvedByOf(data), startedAt: at};
                    const outcome = callOutcome(data);
                    const preview = stringField(data, "preview") ?? "";
                    return {
                        ...base,
                        status: outcome.status,
                        result: {text: preview, truncated: isPreviewOnly(preview, numberField(data, "size"))},
                        ...(outcome.status === "success" ? {} : {error: preview}),
                        ...failureOf(outcome.status, tool, data),
                        ...(outcome.note === undefined ? {} : {note: outcome.note}),
                    };
                });
                if (!found) problem(source, `The outer call of the nested call was not found: ${within.invocation}`);
                return;
            }
            case "toolResult": {
                const callId = stringField(data, "callId");
                const text = stringField(data, "text") ?? "";
                if (callId === null) {
                    problem(source, "The tool result has no callId");
                    return;
                }
                finishedCalls.delete(callId);
                const outcome = callOutcome(data);
                const found = updateCall(callId, (call) => ({
                    ...call,
                    status: outcome.status,
                    result: {text, truncated: false, ...(data.details === undefined ? {} : {details: toJsonValue(data.details)})},
                    ...(outcome.status === "success" ? {} : {error: text}),
                    ...failureOf(outcome.status, call.toolId ?? call.name, data),
                    ...(outcome.note === undefined ? {} : {note: outcome.note}),
                    // 内核在外层调用收口前结算全部嵌套调用（harness/runtime.md 输出 100）；宽限期之后才到的、中途读起的日志里会有
                    // 没结果的，按不知道有没有执行完收口。之后真到了结果照样换上。
                    ...(call.children === undefined ? {} : {children: call.children.map((child) => (unsettled(child.status) ? {...child, status: "unknown" as const, note: agentRef("kernel.tool.unknown")} : child))}),
                }));
                if (!found) problem(source, `The call of the tool result was not found: ${callId}`);
                return;
            }
            case "modelStarted": {
                const request = numberField(data, "request");
                const purpose = stringField(data, "purpose") ?? "turn";
                if (request !== null) purposes.set(request, purpose);
                if (purpose === "turn") lastFailure = null;
                return;
            }
            case "modelFailed": {
                const request = numberField(data, "request");
                if (request === null || (purposes.get(request) ?? "turn") !== "turn") return;
                settleRequest(request);
                // 原因按请求号对上：`modelFailed` 不带用途，上面按 `modelStarted` 回查；压缩与审批请求的失败不进来，原因为 null。
                lastFailure = causeOf(data);
                lastFailureDetail = failureDetail(data);
                const retry = isRecord(data.retry) ? statusRetryOf(data.retry) : null;
                // 不带 retry 的失败（上下文溢出转去压缩续跑，或收口前的最后一次）：这条请求已经落定，不再重发，上一次 503 留下的重发段到此为止，
                // 否则压缩期间气泡与状态栏还写“正在重发”。
                if (retry !== null) retrySegment = {attempt: retry.attempt, max: retry.max, cause: lastFailure};
                else if (data.retry === undefined) retrySegment = null;
                // 带 retry：这次运行还要接着发，半截文字作废。没带的半截落成一条消息，已经花了钱，不能丢。
                if (data.retry !== undefined || !Array.isArray(data.partial) || data.partial.length === 0) return;
                const kind = stringField(data, "kind");
                const status: AssistantMessageView["status"] = kind === "aborted" ? "stopped" : kind === "interrupted" ? "interrupted" : "error";
                logged.push(assistantFrom(data, id, at, status, data.partial, []));
                contextOf(data);
                return;
            }
            case "turnStarted":
                turnStarts.push(id);
                if (lastChat !== null && openRun !== null && lastChat.runId === openRun.runId && lastChat.lastTurnCompleted) lastChat = {...lastChat, lastTurnCompleted: false};
                return;
            case "turnEnded":
                if (lastChat !== null && openRun !== null && lastChat.runId === openRun.runId) lastChat = {...lastChat, lastTurnCompleted: data.reason === "completed"};
                return;
            case "runStarted":
                spanFrom = data.kind === "compact" ? null : at;
                startedAt = at;
                runKind = data.kind === "compact" ? "compact" : null;
                openRun = {runId: data.runId};
                lastFailure = null;
                retrySegment = null;
                if (runKind === null) lastChat = {runId: data.runId, end: null, lastTurnCompleted: false, error: null};
                return;
            case "runEnded": {
                live = null;
                finishedCalls = new Map();
                startedAt = null;
                const reason = stringField(data, "reason");
                const compactRun = runKind === "compact";
                const failure = lastFailure;
                const detail = lastFailureDetail;
                lastFailure = null;
                retrySegment = null;
                openRun = null;
                // 只压缩的运行不碰 `lastChat`（内核同样）：它被打断时没有可继续的东西，“继续”会续跑已经完成的上一轮。
                if (lastChat !== null && lastChat.runId === data.runId) {
                    const ended = isRecord(data.error) ? data.error : null;
                    const endedKind = ended === null ? null : stringField(ended, "kind");
                    const status = endedKind !== null && failure !== null && failure.kind === endedKind ? failure.status : undefined;
                    lastChat = {
                        ...lastChat,
                        end: reason,
                        error: ended === null ? null : {kind: endedKind, code: stringField(ended, "code"), ...(status === undefined ? {} : {status})},
                    };
                }
                if (spanFrom !== null) {
                    // 被打断的收口批整批是重开（或关闭）那一刻的时间，取时间戳严格早于它的最后一个路径事件；没有更早的取这一段的起点。
                    spans.push({from: spanFrom, to: Math.max(spanFrom, reason === "interrupted" ? runPrevAt ?? runStartAt ?? at : at)});
                    spanFrom = null;
                }
                runKind = null;
                if (compactRun) {
                    // 只压缩的运行没有这一轮：上一轮的回复不是它的，不改；停止与失败各给一行自己的说明。失败也写成系统条目，
                    // 不是错误块：错误块会接在上一轮后面，让上一轮的状态变成出错。
                    if (reason === "aborted") logged.push({kind: "system", id, timestamp: at, source: "reminder", label: agentRef("kernel.compactionStopped"), text: ""});
                    else if (reason === "error") logged.push({kind: "system", id, timestamp: at, source: "reminder", label: errorText(isRecord(data.error) ? data.error : {}, pinned()), text: ""});
                } else if (reason === "aborted") {
                    const last = logged.at(-1);
                    if (last?.kind === "assistant") logged[logged.length - 1] = {...last, status: "stopped"};
                    // 模型还没开口就被停了：补一条空的回复，分轮层才会在这一轮末尾写“已停止”。
                    else logged.push({kind: "assistant", id, timestamp: at, status: "stopped", text: "", thinking: "", model: "", toolCalls: [], contentOmitted: false});
                } else if (reason === "error") {
                    const error = isRecord(data.error) ? data.error : {};
                    // 状态码只借这次运行自己最后一条对话请求的失败，类别对不上（运行不是死在模型请求上）时不借。
                    const status = failure !== null && failure.kind === (stringField(error, "kind") ?? "local") ? failure.status : undefined;
                    logged.push({kind: "error", id, timestamp: at, message: errorText(error, pinned(), status), retryable: RETRYABLE_KINDS.has(stringField(error, "kind") ?? ""), ...(detail !== null && failure !== null && failure.kind === (stringField(error, "kind") ?? "local") ? {detail} : {})});
                }
                return;
            }
            case "compaction": {
                const view = compactionView(data, turnStarts);
                logged.push({kind: "system", id, timestamp: at, source: "compaction", label: agentRef("harness.compaction"), text: stringField(data, "replacement") ?? "", ...(view === null ? {} : {compaction: view})});
                // 压缩后到下一次回复之前：压缩后的估算加放回的量（都是估算，不含系统提示与工具，悬停写明）。
                const after = numberField(data, "tokensAfter");
                if (after !== null) context = after + (view?.restored.reduce((sum, item) => sum + item.tokens, 0) ?? 0);
                return;
            }
            case "reloaded":
                // 固定会话（bot 档）的开场还有人设与记忆，线按档写（ui/agent-conversation-view.md 的“消息”）；同压缩失败的说法，在合成那一刻读。
                logged.push({kind: "system", id, timestamp: at, source: "reloaded", label: agentRef(pinned() ? "harness.reloadedPinned" : "harness.reloaded"), text: ""});
                return;
            case "contextCleared":
                logged.push({kind: "system", id, timestamp: at, source: "context_cleared", label: agentRef("harness.contextCleared"), text: ""});
                // 清空之后模型只看到开场与新的话，上一次回复的读数不再是现在的上下文；下一次回复再算（harness/runtime.md 输出 132）。
                context = null;
                lastCacheHitRate = null;
                // 内核清空时丢掉了停在当中的运行（输出 132），再“继续”只会被拒；界面跟着不给“继续”。
                lastChat = null;
                return;
            case "continued":
                // `text` 是写给模型的，界面用自己的文案。
                logged.push({kind: "system", id, timestamp: at, source: "reminder", label: agentRef("kernel.continued"), text: ""});
                return;
            case "hostNotice": {
                // 取走的提醒是插进来的消息（agent/conversation.md 输出 51、70）：标签写来源，模型看得到（正文就是发给它的那段）。
                // 来源名与这个发出者发的话的作者相同。
                const by = otherIssuerOf(data.by);
                const author = by === null ? undefined : options.authorOf?.(by)?.label;
                // 宿主没给 `authorOf`（或给的是文案引用）时按发出者自己的名字。
                const name = typeof author === "string" ? author : by === null ? "" : by.kind === "host" ? by.source.label : by.id;
                logged.push({kind: "system", id, timestamp: at, source: "custom", label: agentRef("kernel.hostNotice", {name}), text: stringField(data, "text") ?? "", modelVisible: true});
                return;
            }
            case "hostMarked": {
                const change = options.switchOf?.(toJsonValue(data.data ?? null)) ?? null;
                if (change !== null) logged.push({kind: "system", id, timestamp: at, source: "model_switch", label: agentRef("stream.switchedTo", {model: change.model}), text: "", modelSwitch: change});
                return;
            }
            case "notice":
                // `tools-changed`、`restored` 只和模型有关。
                if (data.code === "result-requested") logged.push({kind: "system", id, timestamp: at, source: "reminder", label: agentRef("kernel.resultRequested"), text: ""});
                return;
            case "interactionRequested": {
                const interaction = stringField(data, "id");
                const callId = stringField(data, "callId");
                const kind = data.kind === "approval" || data.kind === "question" ? data.kind : null;
                if (interaction === null || callId === null || kind === null) {
                    problem(source, "The pending item has no id, callId or kind");
                    return;
                }
                const within = withinOf(data);
                const request = toJsonValue(data.request);
                // 嵌套调用批准之后才写开始事件：等审批时先在外层调用下放一个占位，开始或结果到了按 id 补上。提问是执行中的工具问的，
                // 那时它已经在了。
                if (within !== null && kind === "approval" && isRecord(request) && typeof request.tool === "string") {
                    const tool = request.tool;
                    updateChild(within.invocation, callId, (child) => child ?? {id: callId, name: toolName(tool), toolId: tool, status: "running", args: toJsonValue(request.args ?? {})});
                }
                pending = [...pending, {id: interaction, callId, kind, request, ...(data.async === true ? {async: true as const} : {}), ...(within === null ? {} : {within})}];
                return;
            }
            case "interactionResolved":
                pending = pending.filter((item) => item.id !== data.id);
                return;
            default:
                if (!IGNORED.has(type)) problem(source, `Unknown event: ${type}`);
        }
    }

    /** 会话级事件；是的话交回 true。 */
    function reduceSession(type: string, data: JsonRecord, at: number): boolean {
        switch (type) {
            case "runResumed": {
                const runId = stringField(data, "runId");
                if (runId !== null) resumes.push({runId, at});
                return true;
            }
            case "titleChanged":
                meta = {...meta, title: stringField(data, "title")};
                return true;
            case "descriptionChanged":
                meta = {...meta, description: stringField(data, "description")};
                return true;
            case "archived":
                meta = {...meta, archived: data.archived === true};
                return true;
            case "settingsChanged":
                if (data.extension === "core" && isRecord(data.patch)) meta = {...meta, settings: {...meta.settings, ...(toJsonValue(data.patch) as {[key: string]: JsonValue})}};
                else if (typeof data.extension === "string" && isRecord(data.patch)) meta = {...meta, extensionSettings: {...meta.extensionSettings, [data.extension]: {...meta.extensionSettings[data.extension], ...(toJsonValue(data.patch) as {[key: string]: JsonValue})}}};
                return true;
            case "inputQueued": {
                const item = queuedOf(data, {state: data.state});
                if (item !== null) {
                    queue = [...queue, item];
                    // 结果未知的排队发话若实已进队（回复丢了、帧先到或重连补上），撤掉未确认的乐观消息，由排队区显示。
                    if (item.commandId !== undefined) optimistic = optimistic.filter((entry) => !(entry.commandId === item.commandId && entry.view.delivery === "unknown"));
                }
                return true;
            }
            case "inputEdited": {
                const input = isRecord(data.input) ? data.input : {};
                queue = queue.map((item) => (item.id === data.id ? {...item, text: stringField(input, "text") ?? item.text, edits: item.edits + 1} : item));
                return true;
            }
            case "inputHeld": {
                // 已经留着的不改原因与停的人（harness/runtime.md 输出 109）。
                const ids = new Set(Array.isArray(data.ids) ? data.ids : []);
                const cause = heldCauseOf(data.cause);
                const heldBy = issuerOf(data.heldBy);
                queue = queue.map((item) => (ids.has(item.id) && item.state === "ready" ? {...item, state: "held", ...(cause === undefined ? {} : {cause}), ...(heldBy === null ? {} : {heldBy})} : item));
                dropOptimisticFor(queue.filter((item) => ids.has(item.id)));
                return true;
            }
            case "inputReleased": {
                const ids = new Set(Array.isArray(data.ids) ? data.ids : []);
                queue = queue.map((item) => {
                    if (!ids.has(item.id)) return item;
                    const {cause: _cause, heldBy: _heldBy, ...rest} = item;
                    return {...rest, state: "ready", ...(data.mode === "followups" ? {mode: "followup" as const} : {})};
                });
                return true;
            }
            case "inputRemoved":
                dropOptimisticFor(queue.filter((item) => item.id === data.id));
                queue = queue.filter((item) => item.id !== data.id);
                return true;
            case "inputConsumed":
                queue = queue.filter((item) => item.id !== data.id);
                return true;
            case "noticeQueued": {
                const notice = noticeOf(data);
                if (notice !== null) notices = [...notices, notice];
                return true;
            }
            case "noticeRemoved":
            case "noticeTaken": {
                const ids = new Set(Array.isArray(data.ids) ? data.ids.filter((item): item is string => typeof item === "string") : []);
                notices = notices.filter((item) => !ids.has(item.id));
                return true;
            }
            case "wakeGate":
                wakeGate = data.open === true;
                return true;
            case "commandAccepted": {
                // `send` 的话没成为新开那次运行的输入时（插进在跑的运行、推迟、留着）排队区会显示它，乐观消息撤掉；
                // 开了新运行的等它的 `input` 确认（harness/runtime.md 输出 110）。
                const value = isRecord(data.value) ? data.value : {};
                const opened = value.placement === undefined ? value.runId !== null : value.placement === "taken" && typeof value.runId === "string";
                if (data.name === "send" && !opened) optimistic = optimistic.filter((item) => item.commandId !== data.commandId);
                return true;
            }
            default:
                return false;
        }
    }

    function addUsage(data: JsonRecord): void {
        const view = usageView(data.usage);
        if (view === null) return;
        usage = {
            ...usage,
            cost: usage.cost + (view.cost ?? 0),
            unpriced: usage.unpriced + (view.cost === null ? 1 : 0),
            input: usage.input + view.input,
            output: usage.output + view.output,
            cacheRead: usage.cacheRead + view.cacheRead,
            cacheWrite: usage.cacheWrite + view.cacheWrite,
        };
    }

    const parseEvent = (event: unknown): {record: JsonRecord; type: string; data: JsonRecord; id: string; at: number; seq: number | null} | null => {
        if (!isRecord(event) || typeof event.type !== "string") {
            problem("log", "The event is not an object with a type");
            return null;
        }
        return {record: event, type: event.type, data: isRecord(event.data) ? event.data : {}, id: stringField(event, "id") ?? `seq-${String(event.seq)}`, at: numberField(event, "at") ?? 0, seq: numberField(event, "seq")};
    };

    /** 扩展自己的事件：内核的 reducer 不管它们（费用告警由快照与设置算）；带 `display` 的另走 `reduceExtension` 成为插进来的消息。 */
    const isExtensionEvent = (parsed: {record: JsonRecord; type: string}): boolean => parsed.type.includes("/") || parsed.record.kind === "ext";

    /**
     * 带 `display` 的扩展事件在对话里是一条插进来的消息（harness/session.md 输出 32、agent/conversation.md 输出 70）。显示信息是写入时
     * 盖进事件的，所以插件卸载、换 Profile 之后照样读得出来；没有 `display` 的（声明了不显示的，或这一字段出现之前写下的）不产生消息。
     * 只看路径上的事件：会话作用域的事件不在对话里，内核也不给它们盖章。
     */
    function reduceExtension(parsed: {record: JsonRecord; type: string; data: JsonRecord; id: string; at: number}): void {
        const display = parsed.record.display;
        if (display === undefined || parsed.record.scope !== "path") return;
        const source = `${parsed.type} ${parsed.id}`;
        if (!isRecord(display) || typeof display.modelVisible !== "boolean" || !isDisplayLabel(display.label)) {
            problem(source, "The display event has no label or modelVisible");
            return;
        }
        // `display.text` 缺省时取 `data.text`（与 data.text 相同的不重复存）；两处都不是字符串时正文为空，界面上这一行不可点开。
        const text = typeof display.text === "string" ? display.text : stringField(parsed.data, "text") ?? "";
        logged.push({kind: "system", id: parsed.id, timestamp: parsed.at, source: "custom", label: display.label, text, modelVisible: display.modelVisible});
    }

    function liveMessage(current: Live): AssistantMessageView {
        return {
            kind: "assistant",
            id: `live-${String(current.request)}`,
            timestamp: 0,
            status: "streaming",
            text: current.text,
            thinking: current.thinking,
            model: "",
            toolCalls: current.calls.map((call) => ({id: call.id, name: call.name, ...(call.toolId === undefined ? {} : {toolId: call.toolId}), status: "streaming" as const, args: streamingArgs(call.args)})),
            contentOmitted: false,
        };
    }

    function applyDelta(frame: JsonRecord): void {
        // 压缩、审批模型这些请求的增量不是助手的回复。
        if (frame.purpose !== "turn") return;
        const request = numberField(frame, "request");
        const n = numberField(frame, "n");
        const text = stringField(frame, "text");
        if (request === null || n === null || text === null) {
            problem("delta", "The delta has no request, n or text");
            return;
        }
        if (request <= lastSettledRequest) return;
        // 新一次请求开口了：重发行的使命到此为止。
        retrySegment = null;
        // n 从 1 重新开始：重连后服务端的合并器重新编号，手里的内容接不上，清空重来；后面的增量会补上重连之后的部分。
        if (live === null || live.request !== request || n === 1) live = {request, next: 1, text: "", thinking: "", calls: [], broken: false};
        // 中间丢了帧：这条回复的临时内容已经不完整，不再画，等 `assistant` 事件。
        if (n !== live.next) live.broken = true;
        live.next = n + 1;
        if (live.broken) return;
        if (frame.part === "text") live.text += text;
        else if (frame.part === "thinking") live.thinking += text;
        else if (frame.part === "toolArgs") {
            const callId = stringField(frame, "callId");
            if (callId === null) return;
            let call = live.calls.find((item) => item.id === callId);
            if (call === undefined) {
                const tool = stringField(frame, "tool");
                call = {id: callId, name: tool === null ? "" : toolName(tool), ...(tool === null ? {} : {toolId: tool}), args: ""};
                live.calls.push(call);
            }
            call.args += text;
        }
    }

    function applyStatus(status: JsonRecord): void {
        const state = status.state;
        run = {
            status: state === "running" ? "running" : state === "waiting" ? "waiting" : state === "aborting" ? "stopping" : "idle",
            phase: state === "running" && (status.phase === "requesting" || status.phase === "streaming" || status.phase === "tools" || status.phase === "compacting") ? status.phase : null,
            startedAt,
            retry: null,
            kind: null,
        };
        statusRetry = state === "running" ? statusRetryOf(status.retry) : null;
    }

    const resetPath = (): void => {
        logged = [];
        pending = [];
        lastChat = null;
        runLastAt = runPrevAt = runStartAt = null;
        spans = [];
        spanFrom = null;
        openRun = null;
        lastFailure = null;
        retrySegment = null;
        startedAt = null;
        context = null;
        lastCacheHitRate = null;
        anchors = new Map();
        inputAttachments = new Map();
        counted = new Map();
        pathIds = [];
        anchorTurn = null;
        anchorModelParent = null;
        anchorRequest = null;
        runKind = null;
        turnStarts = [];
        purposes = new Map();
        live = null;
        lastSettledRequest = 0;
        finishedCalls = new Map();
    };

    return {
        setModel(model) {
            meta = {...meta, model: toJsonValue(model)};
        },
        applySnapshot(snapshot) {
            if (!isRecord(snapshot)) {
                problem("snapshot", "The snapshot is not an object");
                return;
            }
            lastSeq = numberField(snapshot, "head") ?? lastSeq;
            const spend = isRecord(snapshot.usage) ? snapshot.usage : {};
            usage = {
                ...usage,
                cost: numberField(spend, "cost") ?? 0,
                unpriced: numberField(spend, "unpriced") ?? 0,
                input: numberField(spend, "input") ?? 0,
                output: numberField(spend, "output") ?? 0,
                cacheRead: numberField(spend, "cacheRead") ?? 0,
                cacheWrite: numberField(spend, "cacheWrite") ?? 0,
            };
            const profile = isRecord(snapshot.profile) ? stringField(snapshot.profile, "id") : null;
            const readOnly = isRecord(snapshot.readOnly) ? stringField(snapshot.readOnly, "code") : null;
            meta = {
                title: stringField(snapshot, "title"),
                description: stringField(snapshot, "description"),
                archived: snapshot.archived === true,
                settings: isRecord(snapshot.settings) ? (toJsonValue(snapshot.settings) as {[key: string]: JsonValue}) : {},
                extensionSettings: isRecord(snapshot.extensionSettings) ? (toJsonValue(snapshot.extensionSettings) as {[extension: string]: {[key: string]: JsonValue}}) : {},
                model: toJsonValue(snapshot.model),
                profile,
                readOnly,
            };
            queue = Array.isArray(snapshot.buffer) ? snapshot.buffer.flatMap((item): KernelQueued[] => {
                if (!isRecord(item)) return [];
                const queued = queuedOf(item, {state: item.state, edits: item.edits});
                return queued === null ? [] : [queued];
            }) : [];
            dropOptimisticFor(queue.filter((item) => item.state === "held"));
            const queuedIds = new Set(queue.flatMap((item) => (item.commandId === undefined ? [] : [item.commandId])));
            // 队列快照已确认入队：之前标为 unknown 的、以及本来发往队列（steer/followup）的在途乐观消息一并撤掉，交由排队区展示；
            // 仅保留合并发送且等前面宿主消息跑完的 `pending` 乐观消息（需显示“前面还有 N 条”）。
            if (queuedIds.size > 0) {
                optimistic = optimistic.filter((entry) => !((entry.view.delivery === "unknown" || entry.queued) && queuedIds.has(entry.commandId)));
            }
            notices = Array.isArray(snapshot.notices) ? snapshot.notices.flatMap((item) => {
                const notice = noticeOf(item);
                return notice === null ? [] : [notice];
            }) : [];
            wakeGate = isRecord(snapshot.wakeGate) && snapshot.wakeGate.open === true;
            if (isRecord(snapshot.status)) applyStatus(snapshot.status);
            touched();
        },

        applyPath(events) {
            resetPath();
            for (const event of events) {
                const parsed = parseEvent(event);
                if (parsed === null) continue;
                notePath(parsed);
                if (isExtensionEvent(parsed)) {
                    reduceExtension(parsed);
                    continue;
                }
                // 重建时路径上已经有这条话：按受理它的指令清掉对应的乐观消息，不会多出一份（旧日志没有 commandId，不清）。
                if ((parsed.type === "input" || parsed.type === "steer") && typeof parsed.data.commandId === "string") confirmOptimistic(parsed.data.commandId);
                reducePath(parsed.type, parsed.data, parsed.id, parsed.at, parsed.seq);
            }
            // 打开时运行已在跑：开始时刻在路径里读到了，补进状态。
            run = {...run, startedAt};
            touched();
        },

        applyEvent(event) {
            const parsed = parseEvent(event);
            if (parsed === null) return null;
            if (parsed.seq !== null) {
                if (parsed.seq <= lastSeq) return null;
                lastSeq = parsed.seq;
            }
            touched();
            if (USAGE_EVENTS.has(parsed.type)) addUsage(parsed.data);
            // 内核确认了：按受理它的指令换掉对应的乐观消息（留着的先跑时先到的是旧话，不能按先后）。拦截可能改写了文字，不按内容。
            // 旧内核的事件没有 commandId：换掉最早的一条。
            if (parsed.type === "input" || parsed.type === "steer") {
                if (typeof parsed.data.commandId === "string") confirmOptimistic(parsed.data.commandId);
                else optimistic = optimistic.slice(1);
            }
            if (parsed.type === "leafChanged") return "leaf-changed";
            notePath(parsed);
            if (isExtensionEvent(parsed)) {
                reduceExtension(parsed);
                return null;
            }
            if (reduceSession(parsed.type, parsed.data, parsed.at)) return null;
            reducePath(parsed.type, parsed.data, parsed.id, parsed.at, parsed.seq);
            return null;
        },

        applyFrame(frame) {
            if (!isRecord(frame)) return;
            touched();
            switch (frame.type) {
                case "delta":
                    applyDelta(frame);
                    return;
                case "status":
                    if (isRecord(frame.status)) applyStatus(frame.status);
                    return;
                case "tool": {
                    const callId = stringField(frame, "callId");
                    if (callId !== null) finishedCalls.set(callId, callOutcome({status: frame.status}).status);
                    return;
                }
            }
        },

        addOptimistic({id, commandId, text, timestamp, queued}) {
            optimistic = [...optimistic, {commandId, queued: queued === true, view: {kind: "user", id, timestamp, intent: "normal", blocks: text === "" ? [] : [{kind: "text", text}], contentOmitted: false, delivery: "pending"}}];
            touched();
        },
        removeOptimistic(id) {
            optimistic = optimistic.filter((item) => item.view.id !== id);
            touched();
        },
        markOptimisticUnknown(id) {
            optimistic = optimistic.map((item) => (item.view.id === id ? {...item, view: {...item.view, delivery: "unknown"}} : item));
            touched();
        },
        markOptimisticPending(id) {
            optimistic = optimistic.map((item) => (item.view.id === id ? {...item, view: {...item.view, delivery: "pending"}} : item));
            touched();
        },
        hasOptimistic(id) {
            return optimistic.some((item) => item.view.id === id);
        },

        messages() {
            if (cached !== null) return cached;
            const settled = finishedCalls.size === 0 ? logged : logged.map((message) => {
                if (message.kind !== "assistant" || !message.toolCalls.some((call) => finishedCalls.has(call.id))) return message;
                return {...message, toolCalls: message.toolCalls.map((call) => {
                    const status = finishedCalls.get(call.id);
                    return status === undefined ? call : {...call, status};
                })};
            });
            const streaming = live === null || live.broken ? [] : [liveMessage(live)];
            cached = [...settled, ...optimistic.map((item) => withAhead(item)), ...streaming];
            return cached;
        },
        pending: () => pending,
        // `kind` 来自路径上的 `runStarted`，与 status 帧是两路输入、到达先后不定：读的时候现算，不在收到帧时抄一份。
        run: () => {
            if (run.status === "idle") return run;
            if (runCached === null) runCached = {...run, kind: runKind, retry: run.status === "running" ? retryView() : null};
            return runCached;
        },
        anchorOf: (messageId) => anchors.get(messageId) ?? null,
        attachmentsOf: (messageId) => inputAttachments.get(messageId) ?? [],
        countedSeq: (messageId) => counted.get(messageId) ?? null,
        pathIds: () => pathIds,
        runSpans: () => {
            const next = spanFrom === null ? spans : [...spans, {from: spanFrom, to: null}];
            // 宿主每次读都要拿到同一个引用，除非区间真的变了：消息流每个增量帧都重取，引用一变各轮的用时都要重算。
            if (spansView.length !== next.length || spansView.some((item, index) => item.from !== next[index]!.from || item.to !== next[index]!.to)) spansView = [...next];
            return spansView;
        },
        usage: () => ({...usage, context, lastCacheHitRate}),
        // 有乐观消息代表的那条不在排队区重复显示（合并发出的那一条）。
        queue: () => (optimistic.length === 0 ? queue : queue.filter((item) => item.commandId === undefined || !optimistic.some((pending) => pending.commandId === item.commandId))),
        notices: () => notices,
        wakeGateOpen: () => wakeGate,
        meta: () => meta,
        continuable: () => {
            const last = lastChat;
            if (last === null || last.lastTurnCompleted) return null;
            if (last.end === "interrupted") return "interrupted";
            // 出错的还要会话空闲：收口事件与空闲状态帧到达先后不定，没落定时先不给。
            if (last.end !== "error" || run.status !== "idle") return null;
            return errorResumeState(last.error ?? {});
        },
        turnCompleted: () => lastChat === null || lastChat.lastTurnCompleted && lastChat.end !== "aborted" && lastChat.end !== "error" && lastChat.end !== "interrupted",
        turnError: () => {
            const last = lastChat;
            if (last === null || last.lastTurnCompleted || last.end !== "error" || run.status !== "idle" || last.error?.kind === null || last.error?.kind === undefined) return null;
            return {
                runId: last.runId,
                cause: {
                    kind: last.error.kind,
                    ...(last.error.code === null ? {} : {code: last.error.code}),
                    ...(last.error.status === undefined ? {} : {status: last.error.status}),
                },
            };
        },
        problems: () => problems,
    };
}
