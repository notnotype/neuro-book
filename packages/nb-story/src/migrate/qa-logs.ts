/**
 * 把换引擎之前的问答会话日志转成内核格式 1（`nbstory qa migrate`，docs/specs/story/qa.md 的会话日志与迁移；内核日志的
 * 形状见 docs/specs/harness/session.md）。
 *
 * 旧格式是 nb-session 的线性条目：第一行 `session_snapshot`（Profile `story-qa` 版本 1 到 4、`initial`、工具声明），之后是
 * `agent_message`（OMP 的 user、assistant、toolResult 消息）、紧跟助手消息的 `usage`、只在出错与中断时写的 `run_end`，
 * 以及问答自己写的两种 `meta`（`qa.position`、`nb-story.reply-check`）。新格式是 session-log.ts 说明的那种：内核会话头加
 * `store.open` 读回的事件。
 *
 * 只合成显示与校验要的事件，字段照真实内核写下的同一种事件抄（问答引擎在 `createMemoryStore` 上跑出来的日志）：
 * - 会话头与第一批：`sessionCreated{initial}`、`profileChanged`。`manifest` 写旧的版本号：迁移过来的对话只能查看
 *   （engine.ts 的 `continuationProblem` 按它认），续问要合成能逐块还原旧请求的历史，不值得（计划的决定 2）。
 * - 一次运行：`runStarted`、`turnStarted`、`input`、若干步、`turnEnded`、`runEnded`。旧日志里一次运行从一条用户消息起，
 *   出处复查是同一轮的第二次运行（前面那条 `nb-story.reply-check` 的出处写进 `input.payload.check`，网页按它认复查）。
 *   没有用户消息就结束的运行（缺密钥、开口前停止，旧日志只有一条 `run_end`）用记录里这一轮的问题补 `turnStarted` 与
 *   `input`：内核总在运行开头写它们，界面按 `input` 分轮。
 * - 助手消息：正常结束的写 `assistant`（块的 `type` 换成 `kind`，与 OMP 适配器的换法相同）与每个调用的 `toolStarted`；
 *   出错、中断的写 `modelFailed`（内核不为失败的请求写 `assistant`）。`request` 是整个会话的请求序号，续问也接着数。
 * - 工具结果：`toolResult`，工具名按会话快照里的声明换回 id。
 * - 收口：有 `run_end` 的按它（`aborted`、`error`）；没有的是正常结束，这次运行有通过的 `answer` 调用就是交了卷
 *   （`finished`，`result` 是那次调用的参数，同真实内核收尾工具交回的值），否则是 `completed`。
 * - 位置提醒：旧日志是一条 `<system-reminder>` 用户消息加紧跟的 `meta qa.position`，合成一条 `story.qa/position`，
 *   `display` 与 `position` 照 Profile 经 `mount` 写下的同一事件。提醒原文进 `data.text`（模型与界面同一份）。
 * - 不合成 `inputQueued`、`inputConsumed`、`modelStarted`、`toolsAnnounced`、`commandAccepted`、`wakeGate`：只读的对话
 *   不需要续问与重试的锚点，伪造的请求哈希也没有意义。
 *
 * 事件 id 由对话 id 与序号确定性地算出：只报告与 `--apply` 得到同一份结果，重跑也一样。时间取旧条目的时间。
 *
 * 读不懂的（不是问答写的条目、对不上的调用与结果、与记录的轮数不符）整份不转，返回原因，不抛出。
 */

import {createHash, randomBytes} from "node:crypto";
import {copyFile, mkdir, readFile, rename, rm} from "node:fs/promises";
import {join} from "node:path";

import {closeSession, createMemoryStore, openSession, systemClock} from "@notnotype/nb-harness/kernel";
import {LOG_FORMAT, type ContentBlock, type JsonValue, type LogEvent, type ModelPort, type SessionEnv, type SessionHeader, type ToolCall, type Usage} from "@notnotype/nb-harness/kernel/contracts";

import {detailText, failureText} from "../contract/problems";
import {StoryError, systemErrorCode} from "../core/errors";
import type {Library} from "../core/library";
import {LEGACY_LOGS_DIR, QaRecords, type QaConversation, type QaTurn} from "../core/qa-records";
import {recheckMessage} from "../qa/rules";
import {parseSessionLog, sessionLogJsonl} from "../qa/session-log";
import {createPositionChannel, STORY_QA_POSITION_EVENT, STORY_QA_PROFILE_ID, storyQaProfile} from "../qa/story-qa.profile";
import {ANSWER_TOOL_ID} from "../qa/tools";

/** nb-profile 时代的作答 Profile 的 key（版本 1 到 4）。 */
const LEGACY_PROFILE_KEY = "story-qa";
const POSITION_META = "qa.position";
const RECHECK_META = "nb-story.reply-check";

export interface ConvertedLog {
    readonly ok: true;
    readonly header: SessionHeader;
    readonly events: readonly LogEvent[];
    /** 要存的会话日志（session-log.ts 的形状）。 */
    readonly jsonl: string;
    /** 旧日志每一行的 seq → 它合成出的第一条事件的 seq；自己不产出事件的行（`usage`、`meta`）记下一条产出的事件。 */
    readonly seqMap: ReadonlyMap<number, number>;
    /** 改写过各轮 `logFrom` 的记录（不含 `log`，交 `QaRecords.save`）。 */
    readonly conversation: Omit<QaConversation, "log">;
}

export type ConvertResult = ConvertedLog | {readonly ok: false; readonly problem: string};

/** 转换过程里对不上的地方；只在本文件里抛，`convertLegacyLog` 收成返回值。 */
class Unconvertible extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function fail(problem: string): never {
    throw new Unconvertible(problem);
}

interface LegacyLine {
    readonly seq: number;
    readonly kind: string;
    /** 毫秒。 */
    readonly at: number;
    readonly raw: Record<string, unknown>;
}

/** 旧日志的一行：要有 `kind`、连续的 `seq` 与能解析的时间。 */
function parseLines(jsonl: string): LegacyLine[] {
    const texts = jsonl.split("\n").filter(line => line !== "");
    return texts.map((text, index) => {
        let raw: unknown;
        try {
            raw = JSON.parse(text);
        } catch {
            fail(`第 ${index + 1} 行不是 JSON`);
        }
        if (!isRecord(raw) || typeof raw.kind !== "string") fail(`第 ${index + 1} 行不是会话日志的条目`);
        if (raw.seq !== index + 1) fail(`第 ${index + 1} 行的 seq 不是 ${index + 1}`);
        const at = typeof raw.at === "string" ? Date.parse(raw.at) : Number.NaN;
        if (!Number.isFinite(at)) fail(`第 ${index + 1} 行的时间读不懂`);
        return {seq: index + 1, kind: raw.kind, at, raw};
    });
}

/** OMP 消息内容里的文字（字符串，或文字块按顺序直接拼接，同旧网页的读法）。图片块问答从没写过，有就不转。 */
function textOf(content: unknown, where: string): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) fail(`${where}缺 content`);
    return content
        .map(block => {
            if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") fail(`${where}有不是文字的内容块`);
            return block.text;
        })
        .join("");
}

/** 块里除已知字段以外的服务商元数据（签名的来源、id 等），与 OMP 适配器一样原样放进 `provider`。 */
function extras(block: Record<string, unknown>, known: readonly string[]): JsonValue | undefined {
    const rest: Record<string, JsonValue> = {};
    for (const [key, value] of Object.entries(block)) if (!known.includes(key) && value !== undefined) rest[key] = value as JsonValue;
    return Object.keys(rest).length === 0 ? undefined : rest;
}

/** 旧助手消息的内容 → 内核的内容块与工具调用：换法同 nb-harness 的 OMP 适配器（`fromOmpContent`）。 */
function assistantContent(content: unknown, toolId: (name: string) => string, where: string): {content: ContentBlock[]; toolCalls: ToolCall[]} {
    if (!Array.isArray(content)) fail(`${where}缺 content`);
    const blocks: ContentBlock[] = [];
    const toolCalls: ToolCall[] = [];
    for (const block of content) {
        if (!isRecord(block)) fail(`${where}有读不懂的内容块`);
        if (block.type === "text" && typeof block.text === "string") {
            const provider = extras(block, ["type", "text"]);
            blocks.push({kind: "text", text: block.text, ...(provider === undefined ? {} : {provider})});
        } else if (block.type === "thinking" && typeof block.thinking === "string") {
            const provider = extras(block, ["type", "thinking", "thinkingSignature"]);
            blocks.push({kind: "thinking", text: block.thinking, ...(typeof block.thinkingSignature === "string" ? {signature: block.thinkingSignature} : {}), ...(provider === undefined ? {} : {provider})});
        } else if (block.type === "redactedThinking") {
            blocks.push({kind: "thinking", text: "", redacted: true, ...(typeof block.data === "string" ? {signature: block.data} : {})});
        } else if (block.type === "toolCall" && typeof block.id === "string" && typeof block.name === "string") {
            if (!isRecord(block.arguments)) fail(`${where}的调用 ${block.id} 没有参数对象`);
            const provider = extras(block, ["type", "id", "name", "arguments"]);
            toolCalls.push({id: block.id, tool: toolId(block.name), args: block.arguments, ...(provider === undefined ? {} : {provider})});
        } else fail(`${where}有读不懂的内容块（${String(block.type)}）`);
    }
    return {content: blocks, toolCalls};
}

/** 旧的用量条目（单价未知时 `cost` 为 null，与新格式同口径）。中断的请求只是下界，`complete` 为 false。 */
function usageOf(line: LegacyLine | null, complete: boolean): Usage {
    if (line === null) return {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: false};
    const count = (key: string): number => {
        const value = line.raw[key];
        if (typeof value !== "number" || !Number.isFinite(value)) fail(`第 ${line.seq} 行的用量缺 ${key}`);
        return value;
    };
    const cost = line.raw.cost;
    if (cost !== null && typeof cost !== "number") fail(`第 ${line.seq} 行的用量 cost 读不懂`);
    return {input: count("input"), output: count("output"), cacheRead: count("cacheRead"), cacheWrite: count("cacheWrite"), cost, complete};
}

/** 一条要写的事件，seq 与 id 由 `LogBuilder` 给。 */
type Draft = Pick<LogEvent, "type" | "kind" | "scope"> & {readonly data: unknown; readonly at: number; readonly source?: string; readonly position?: LogEvent["position"]; readonly display?: LogEvent["display"]};

/**
 * 按内核的规矩排事件：seq 从 1 连续；path 事件的 parent 是上一条 path 事件（迁移的对话没有分支），session 事件没有 parent。
 * 旧行到新 seq 的对照在这里记：`mark` 过的行，等到下一条“认领”的事件写下时记成它的 seq。
 */
class LogBuilder {
    readonly events: LogEvent[] = [];
    readonly seqMap = new Map<number, number>();
    #lastPath: string | null = null;
    #marked: number[] = [];
    #n = 0;

    constructor(private readonly sessionId: string) {}

    /** 与内核一样是 12 位十六进制；由对话 id 与序号算出，同一份旧日志每次转出同样的 id。 */
    newId(): string {
        this.#n += 1;
        return createHash("sha256").update(`${this.sessionId}\u0000${this.#n}`).digest("hex").slice(0, 12);
    }

    mark(seq: number): void {
        this.#marked.push(seq);
    }

    /** 写一条事件。`claim` 为 false 的（收口一次运行的事件）不认领之前 mark 的行：那些行属于下一次运行或位置提醒。 */
    write(draft: Draft, claim = true): LogEvent {
        const id = this.newId();
        const seq = this.events.length + 1;
        const event: LogEvent = {
            id,
            seq,
            at: draft.at,
            parent: draft.scope === "path" ? this.#lastPath : null,
            scope: draft.scope,
            kind: draft.kind,
            type: draft.type,
            version: 1,
            source: draft.source ?? "kernel",
            ...(draft.position === undefined ? {} : {position: draft.position}),
            ...(draft.display === undefined ? {} : {display: draft.display}),
            data: draft.data,
        };
        this.events.push(event);
        if (draft.scope === "path") this.#lastPath = id;
        if (claim) {
            for (const line of this.#marked) this.seqMap.set(line, seq);
            this.#marked = [];
        }
        return event;
    }

    /** 最后还没被认领的行（日志末尾不产出事件的行）记成“下一条”。 */
    finish(): void {
        for (const line of this.#marked) this.seqMap.set(line, this.events.length + 1);
        this.#marked = [];
    }
}

/** 正在合成的一次运行。 */
interface Run {
    readonly runId: string;
    readonly turnId: string;
    /** 还没有结果的调用：callId → 工具 id。 */
    readonly open: Map<string, string>;
    /** 这次运行里通过的 `answer` 调用的参数（交卷）；没有为 null。 */
    answered: JsonValue | null;
    /** 最后一条助手消息停在 stop 或 length：模型说完了，运行已经正常结束（旧格式不为正常结束写 `run_end`）。 */
    spoke: boolean;
}

/** 等 `usage`（与出错时的 `run_end`）到了才写的助手消息。 */
interface HeldAssistant {
    readonly line: LegacyLine;
    readonly message: Record<string, unknown>;
    usage: LegacyLine | null;
}

/** 旧记录里的一轮，在日志里从哪一行起：`first` 是这一轮的位置提醒（有的话），`run` 是开始运行的那一行。 */
interface TurnSpan {
    readonly first: number;
    readonly run: number;
}

/**
 * 旧日志 → 新日志。`context.conversation` 是这个对话现在的记录：没有用户消息就结束的运行从这里取问题，各轮的
 * `logFrom` 按 `seqMap` 改写。
 */
export function convertLegacyLog(jsonl: string, context: {readonly conversation: QaConversation}): ConvertResult {
    try {
        return convert(jsonl, context.conversation);
    } catch (error) {
        if (error instanceof Unconvertible) return {ok: false, problem: error.message};
        throw error;
    }
}

function convert(jsonl: string, conversation: QaConversation): ConvertedLog {
    const lines = parseLines(jsonl);
    const snapshot = lines[0];
    if (snapshot === undefined || snapshot.kind !== "session_snapshot") fail("第一行不是会话快照");
    const profile = snapshot.raw.profile;
    if (!isRecord(profile) || profile.key !== LEGACY_PROFILE_KEY || typeof profile.version !== "string") fail("会话快照不是问答 Profile 写的");
    // 交给服务商的工具名 → 工具 id，按快照里的声明查；查不到的（模型编造的名字）原样作 id。
    const toolIds = new Map<string, string>();
    if (Array.isArray(snapshot.raw.tools)) for (const tool of snapshot.raw.tools) if (isRecord(tool) && typeof tool.name === "string" && typeof tool.id === "string") toolIds.set(tool.name, tool.id);
    const toolId = (name: string): string => toolIds.get(name) ?? name;
    // 记录里写了 `logFrom` 的轮从哪一行开始：只有它能区分“上一次运行收口的 run_end”与“下一轮开口前就结束的 run_end”。
    const turnStarts = new Set(conversation.turns.flatMap(turn => (turn.logFrom === undefined ? [] : [turn.logFrom])));
    const allHaveLogFrom = conversation.turns.every(turn => turn.logFrom !== undefined);

    const log = new LogBuilder(conversation.id);
    const header: SessionHeader = {format: LOG_FORMAT, id: conversation.id, createdAt: snapshot.at, profile: STORY_QA_PROFILE_ID, questions: "user"};
    log.mark(snapshot.seq);
    log.write({type: "sessionCreated", kind: "ctrl", scope: "path", at: snapshot.at, data: {initial: snapshot.raw.initial ?? null}});
    log.write({
        type: "profileChanged",
        kind: "ctrl",
        scope: "session",
        at: snapshot.at,
        // 哈希只用来比较“装配变没变”：旧 Profile 没有内核的哈希，写一个由旧 key 与版本算出的值，打开时与任何现在的装配都不同。
        data: {profile: STORY_QA_PROFILE_ID, hash: createHash("sha256").update(`${LEGACY_PROFILE_KEY}@${profile.version}`).digest("hex"), from: null, reason: "created", manifest: [{id: STORY_QA_PROFILE_ID, version: profile.version, plugin: null}]},
    });

    let run: Run | null = null;
    let held: HeldAssistant | null = null;
    let request = 0;
    /** 下一条用户消息是出处复查：前面那条 `nb-story.reply-check` 记的出处。 */
    let recheck: string[] | null = null;
    /** 还没写成位置事件的提醒（等紧跟的 `meta qa.position`）。 */
    let reminder: {line: LegacyLine; text: string} | null = null;
    /** 上一次运行收口之后第一条位置提醒的行：这一轮可能从它算起（续问带 `--at`）。 */
    let reminderSince: number | null = null;
    const spans: TurnSpan[] = [];

    const startRun = (line: LegacyLine, input: {text: string; payload?: JsonValue}, newTurn: boolean): Run => {
        if (newTurn) spans.push({first: spans.length === 0 ? 1 : (reminderSince ?? line.seq), run: line.seq});
        reminderSince = null;
        const started: Run = {runId: log.newId(), turnId: log.newId(), open: new Map(), answered: null, spoke: false};
        const queued = log.newId();
        log.mark(line.seq);
        log.write({type: "runStarted", kind: "ctrl", scope: "path", at: line.at, data: {runId: started.runId, kind: "chat"}});
        log.write({type: "turnStarted", kind: "ctrl", scope: "path", at: line.at, data: {turnId: started.turnId, inputId: queued}});
        log.write({type: "input", kind: "conv", scope: "path", at: line.at, position: {kind: "attachment", turn: started.turnId}, data: {text: input.text, ...(input.payload === undefined ? {} : {payload: input.payload}), queued}});
        return started;
    };

    /** 写出等着的助手消息。出错与中断的写成 `modelFailed`，`ended` 是紧跟的 `run_end` 里的错误（kind、status、message）。 */
    const flushHeld = (ended: Record<string, unknown> | null): void => {
        if (held === null) return;
        const {line, message, usage} = held;
        held = null;
        if (run === null) fail(`第 ${line.seq} 行的助手消息不在一次运行里`);
        const where = `第 ${line.seq} 行的助手消息`;
        request += 1;
        const {content, toolCalls} = assistantContent(message.content, toolId, where);
        const stop = message.stopReason;
        if (stop === "error" || stop === "aborted") {
            // 出错时旧格式先写一条空文字的助手消息：空的不算半截内容，否则界面会多画一条空的出错回复。
            const partial = content.filter(block => !(block.kind === "text" && block.text === ""));
            const status = typeof message.errorStatus === "number" ? message.errorStatus : typeof ended?.status === "number" ? ended.status : undefined;
            const text = typeof message.errorMessage === "string" ? message.errorMessage : typeof ended?.message === "string" ? ended.message : undefined;
            const kind = stop === "aborted" ? "aborted" : typeof ended?.kind === "string" ? ended.kind : "provider";
            log.write({
                type: "modelFailed",
                kind: "ctrl",
                scope: "path",
                at: line.at,
                data: {request, kind, ...(stop === "error" && status !== undefined ? {status} : {}), ...(stop === "error" && text !== undefined ? {message: text} : {}), ...(partial.length === 0 ? {} : {partial}), usage: usageOf(usage, stop !== "aborted")},
            });
            run.spoke = false;
            return;
        }
        const stopReason = stop === "toolUse" ? "tool" : stop === "stop" || stop === "length" ? stop : fail(`${where}的 stopReason 读不懂（${String(stop)}）`);
        const model = typeof message.provider === "string" && typeof message.model === "string" ? `${message.provider}/${message.model}` : typeof message.model === "string" ? message.model : "";
        const assistant = log.write({type: "assistant", kind: "conv", scope: "path", at: line.at, data: {request, content, toolCalls, stopReason, usage: usageOf(usage, true), model}});
        run.spoke = stopReason !== "tool";
        for (const call of toolCalls) {
            if (run.open.has(call.id)) fail(`${where}的调用 id ${call.id} 重复`);
            run.open.set(call.id, call.tool);
            // 问答的工具都只读，旧引擎一律放行；照真实内核的审批钩子（engine.ts 的 `approve`）写放行者。
            log.write({type: "toolStarted", kind: "ctrl", scope: "path", at: assistant.at, data: {callId: call.id, tool: call.tool, args: call.args as JsonValue, invocation: log.newId(), approval: {by: "nb-story"}}}, false);
        }
    };

    /**
     * 收口当前运行。`end` 是收口它的 `run_end`（出错、中断）；没有就是正常结束。中断与出错时没等到结果的调用补一条
     * “结果未知”的结果（内核同样不让调用悬着）；正常结束却有调用没结果，是日志对不上。
     */
    const closeRun = (end: LegacyLine | null): void => {
        const ended = end !== null && isRecord(end.raw.error) ? end.raw.error : null;
        flushHeld(ended);
        if (run === null) return;
        const current: Run = run;
        run = null;
        const at = end?.at ?? log.events.at(-1)!.at;
        const stop = end === null ? null : end.raw.stopReason;
        if (end !== null && stop !== "aborted" && stop !== "error") fail(`第 ${end.seq} 行的 run_end 停止原因读不懂（${String(stop)}）`);
        for (const [callId, tool] of current.open) {
            if (end === null) fail(`调用 ${callId} 没有结果`);
            log.write({type: "toolResult", kind: "conv", scope: "path", at, data: {callId, tool, text: "", status: "unknown"}}, end !== null);
        }
        const claim = end !== null;
        if (stop === "aborted") {
            log.write({type: "turnEnded", kind: "ctrl", scope: "path", at, data: {turnId: current.turnId, reason: "aborted"}}, claim);
            // 旧引擎只在用户取消（AbortSignal）时中断运行。
            log.write({type: "runEnded", kind: "ctrl", scope: "path", at, data: {runId: current.runId, reason: "aborted", stoppedBy: {kind: "user"}}}, claim);
        } else if (stop === "error") {
            const kind = typeof ended?.kind === "string" ? ended.kind : "local";
            log.write({type: "turnEnded", kind: "ctrl", scope: "path", at, data: {turnId: current.turnId, reason: "error"}}, claim);
            log.write({type: "runEnded", kind: "ctrl", scope: "path", at, data: {runId: current.runId, reason: "error", error: {kind}}}, claim);
        } else {
            log.write({type: "turnEnded", kind: "ctrl", scope: "path", at, data: {turnId: current.turnId, reason: "completed"}}, false);
            const finished = current.answered !== null;
            log.write({type: "runEnded", kind: "ctrl", scope: "path", at, data: {runId: current.runId, reason: finished ? "finished" : "completed", ...(finished ? {result: {via: "tool", tool: ANSWER_TOOL_ID, value: current.answered, valid: true}} : {})}}, false);
        }
    };

    /**
     * 开口前就结束的运行没有用户消息，旧日志只有一条 `run_end`；它要与“收口当前运行的 run_end”分开。记录写了 `logFrom` 的，
     * 看有没有一轮从这一行（或它前面的位置提醒）开始；没写的，当前运行已经正常结束（交了卷或模型说完了）才算新的一轮。
     */
    const startsTurn = (line: LegacyLine): boolean => {
        if (run === null) return true;
        if (allHaveLogFrom) return turnStarts.has(line.seq) || (reminderSince !== null && turnStarts.has(reminderSince));
        return held === null && run.open.size === 0 && (run.answered !== null || run.spoke);
    };

    for (const line of lines.slice(1)) {
        const where = `第 ${line.seq} 行`;
        switch (line.kind) {
            case "agent_message": {
                const message = line.raw.message;
                if (!isRecord(message)) fail(`${where}的 message 不是对象`);
                if (message.role === "user") {
                    const text = textOf(message.content, `${where}的用户消息`);
                    if (lines[line.seq]?.kind === "meta" && lines[line.seq]!.raw.key === POSITION_META) {
                        // 位置提醒：网页旧版也是靠紧跟的 meta 认它，不看文字（用户可以把同样的标签当问题提交）。
                        closeRun(null);
                        reminderSince ??= line.seq;
                        log.mark(line.seq);
                        reminder = {line, text};
                        break;
                    }
                    closeRun(null);
                    const check = recheck;
                    recheck = null;
                    run = startRun(line, {text, ...(check === null ? {} : {payload: {check}})}, check === null);
                } else if (message.role === "assistant") {
                    flushHeld(null);
                    if (run === null) fail(`${where}的助手消息前面没有用户消息`);
                    log.mark(line.seq);
                    held = {line, message, usage: null};
                } else if (message.role === "toolResult") {
                    flushHeld(null);
                    const callId = message.toolCallId;
                    if (run === null || typeof callId !== "string" || !run.open.has(callId)) fail(`${where}的工具结果找不到对应的调用`);
                    const tool = run.open.get(callId)!;
                    run.open.delete(callId);
                    const isError = message.isError === true;
                    const text = textOf(message.content, `${where}的工具结果`);
                    log.mark(line.seq);
                    log.write({type: "toolResult", kind: "conv", scope: "path", at: line.at, data: {callId, tool, text, status: isError ? "error" : "ok"}});
                    if (tool === ANSWER_TOOL_ID && !isError) {
                        // 收尾工具通过就收口（内核的 `finish: true`），交回的值是这次调用实际执行的参数。
                        const started = log.events.findLast(event => event.type === "toolStarted" && (event.data as {callId?: unknown}).callId === callId);
                        run.answered = ((started?.data as {args?: JsonValue} | undefined)?.args ?? null) as JsonValue;
                    }
                } else fail(`${where}的消息角色读不懂（${String(message.role)}）`);
                break;
            }
            case "usage":
                if (held === null || held.usage !== null) fail(`${where}的用量前面不是助手消息`);
                log.mark(line.seq);
                held.usage = line;
                // 出错与中断的助手消息还要等 run_end 带来的错误归类；正常的到这里就齐了。
                if (held.message.stopReason !== "error" && held.message.stopReason !== "aborted") flushHeld(null);
                break;
            case "run_end": {
                const ended = isRecord(line.raw.error) ? line.raw.error : null;
                // 缺密钥这类在请求前失败的：内核同样记一条失败的请求，错误的原文只留在这里（`runEnded` 只记归类）。
                const failedBeforeOpen = (): void => {
                    if (line.raw.stopReason === "error" && ended !== null) {
                        request += 1;
                        log.write({type: "modelFailed", kind: "ctrl", scope: "path", at: line.at, data: {request, kind: typeof ended.kind === "string" ? ended.kind : "local", ...(typeof ended.status === "number" ? {status: ended.status} : {}), ...(typeof ended.message === "string" ? {message: ended.message} : {}), usage: usageOf(null, true)}});
                    }
                };
                if (recheck !== null) {
                    // 第一次回复之后、复查开口之前就取消（旧引擎这时只写一条 `run_end`，没有复查的用户消息）：第一次运行照常收口，
                    // 复查是同一轮的第二次运行，输入照新引擎的写法带 `payload.check`，随即按这条 `run_end` 收口。
                    closeRun(null);
                    run = startRun(line, {text: recheckMessage(recheck), payload: {check: recheck}}, false);
                    recheck = null;
                    failedBeforeOpen();
                } else if (startsTurn(line)) {
                    closeRun(null);
                    const turn = conversation.turns[spans.length];
                    if (turn === undefined) fail(`${where}开口前结束的运行多于记录的轮数`);
                    run = startRun(line, {text: turn.question}, true);
                    failedBeforeOpen();
                } else log.mark(line.seq);
                closeRun(line);
                break;
            }
            case "meta": {
                const key = line.raw.key;
                const value = line.raw.value;
                if (key === POSITION_META) {
                    const pending = reminder;
                    reminder = null;
                    if (pending === null || pending.line.seq !== line.seq - 1 || !isRecord(value)) fail(`${where}的位置改动前面没有提醒`);
                    log.mark(line.seq);
                    const {chapter, paragraph, from, graphThrough} = value;
                    if (typeof chapter !== "number" || typeof paragraph !== "number" || !isRecord(from)) fail(`${where}的位置读不懂`);
                    log.write({
                        type: STORY_QA_POSITION_EVENT,
                        kind: "conv",
                        scope: "path",
                        source: STORY_QA_PROFILE_ID,
                        at: line.at,
                        position: {kind: "next-turn"},
                        // 显示信息照 Profile 的声明：`display.text` 与 `data.text` 相同时内核不写。
                        display: {label: "系统提醒", modelVisible: true},
                        data: {chapter, paragraph, from: {chapter: from.chapter, paragraph: from.paragraph}, ...(typeof graphThrough === "number" ? {graphThrough} : {}), text: pending.text},
                    });
                } else if (key === RECHECK_META) {
                    const refs = isRecord(value) && Array.isArray(value.unverified) && value.unverified.every(ref => typeof ref === "string") ? (value.unverified as string[]) : fail(`${where}的出处复查读不懂`);
                    flushHeld(null);
                    log.mark(line.seq);
                    recheck = refs;
                } else fail(`${where}是问答没写过的 meta（${String(key)}）`);
                break;
            }
            default:
                // compaction、只存文字的 message、tool_call、tool_result：问答从没写过，读不准就不转。
                fail(`${where}是问答没写过的条目（${line.kind}）`);
        }
    }
    if (reminder !== null) fail("最后一条位置提醒后面没有位置改动");
    if (recheck !== null) fail("出处复查的标记后面没有复查的运行");
    closeRun(null);
    log.finish();

    if (spans.length !== conversation.turns.length) fail(`日志里有 ${spans.length} 轮问答，记录里是 ${conversation.turns.length} 轮`);
    const turns: QaTurn[] = conversation.turns.map((turn, index) => {
        const span = spans[index]!;
        if (turn.logFrom === undefined) return {...turn, logFrom: index === 0 ? 1 : log.seqMap.get(span.run)!};
        // 旧的 logFrom 是这一轮开始前日志的长度加一：单独改过位置的轮指向提醒之后的提问，续问带 `--at` 的指向提醒。
        if (turn.logFrom < span.first || turn.logFrom > span.run) fail(`第 ${index + 1} 轮的 logFrom（${turn.logFrom}）不在这一轮的日志里`);
        return {...turn, logFrom: log.seqMap.get(turn.logFrom)!};
    });
    const {log: _log, ...rest} = conversation;
    const events = log.events;
    const problem = semanticsProblem(events);
    if (problem !== null) fail(problem);
    return {ok: true, header, events, jsonl: sessionLogJsonl(header, events), seqMap: log.seqMap, conversation: {...rest, turns}};
}

/**
 * 语义层的自查：网页的 transcript 依赖的不变量。每个调用恰有一条结果；每次运行有轮与输入、有一对成对的 `turnEnded` 与
 * `runEnded`；收口的原因与运行里发生的事一致（照真实内核的收口：交过卷的运行是 `finished` 且带 `result`，没交卷的
 * 正常结束是 `completed`，用户中止是 `aborted` 加 `stoppedBy`，出错是 `error` 加归类；轮的收口原因与运行同类）；
 * 位置事件带显示信息。合成的规则本来就保证它们；这里兜底，规则改错时报原因而不是存下一份画不出来的日志。导出给测试喂坏序列用。
 * 返回第一处不对的原因，都对返回 null。
 */
export function semanticsProblem(events: readonly LogEvent[]): string | null {
    try {
        checkSemantics(events);
        return null;
    } catch (error) {
        if (error instanceof Unconvertible) return error.message;
        throw error;
    }
}

function checkSemantics(events: readonly LogEvent[]): void {
    /**
     * 调用按一次运行核对：有的服务商的调用 id 按序号生成（`call_0`），每轮都会重复；网页按 callId 往回找最近的调用，
     * 跨运行重复不碍事，同一次运行里重复就对不上了。
     */
    interface Open {
        readonly runId: string;
        /** `turnStarted` 的 turnId；还没有为 null。 */
        turnId: string | null;
        /** `turnEnded` 的收口原因；还没有为 null。 */
        turnReason: string | null;
        input: boolean;
        /** 这次运行的输入带 `payload.check`（出处复查）。 */
        check: boolean;
        /** 通过的收尾调用的结果有几条。 */
        answered: number;
        /** 最后一条回复说完了（stop、length）而且后面没有别的模型动静。 */
        spoke: boolean;
        readonly calls: Map<string, number>;
    }
    let open: Open | null = null;
    /** 之前有运行收了口：复查要接在同一轮的第一次运行之后。 */
    let runsEnded = 0;
    for (const event of events) {
        const data = event.data as Record<string, unknown>;
        switch (event.type) {
            case "runStarted":
                if (open !== null) fail(`运行 ${open.runId} 没有收口就开始了下一次`);
                open = {runId: data.runId as string, turnId: null, turnReason: null, input: false, check: false, answered: 0, spoke: false, calls: new Map()};
                break;
            case "turnStarted":
                if (open === null) fail("一轮开始在运行之外");
                if (open.turnId !== null) fail(`运行 ${open.runId} 里开了不止一轮`);
                open.turnId = data.turnId as string;
                break;
            case "input": {
                if (open === null || open.turnId === null) fail("用户输入不在一轮里");
                const payload = data.payload as {check?: unknown} | undefined;
                open.input = true;
                open.check = payload?.check !== undefined;
                if (open.check && runsEnded === 0) fail("出处复查的输入前面没有第一次运行");
                break;
            }
            case "assistant":
                if (open === null) fail("回复不在一次运行里");
                for (const call of data.toolCalls as ToolCall[]) {
                    if (open.calls.has(call.id)) fail(`调用 id ${call.id} 在一次运行里重复`);
                    open.calls.set(call.id, 0);
                }
                open.spoke = data.stopReason !== "tool";
                break;
            case "modelFailed":
                if (open === null) fail("失败的请求不在一次运行里");
                open.spoke = false;
                break;
            case "toolResult": {
                const count = open?.calls.get(data.callId as string);
                if (open === null || count === undefined) fail(`工具结果 ${String(data.callId)} 没有对应的调用`);
                open.calls.set(data.callId as string, count + 1);
                if (data.tool === ANSWER_TOOL_ID && data.status === "ok") open.answered += 1;
                break;
            }
            case "turnEnded":
                if (open === null || open.turnId !== data.turnId) fail(`第 ${event.seq} 条的轮收口对不上正在进行的轮`);
                if (open.turnReason !== null) fail(`运行 ${open.runId} 的轮收口了不止一次`);
                open.turnReason = data.reason as string;
                break;
            case "runEnded": {
                if (open === null || open.runId !== data.runId || !open.input) fail(`运行 ${String(data.runId)} 的开头没有轮与输入`);
                for (const [callId, count] of open.calls) if (count !== 1) fail(`调用 ${callId} 有 ${count} 条结果`);
                if (open.turnReason === null) fail(`运行 ${open.runId} 没有轮的收口`);
                const reason = data.reason as string;
                // 轮的收口与运行同类：交过卷的运行，轮收在 completed。
                const expected = reason === "finished" ? "completed" : reason;
                if (open.turnReason !== expected) fail(`运行 ${open.runId} 的轮收口原因（${open.turnReason}）与运行的（${reason}）不一致`);
                if (reason === "finished") {
                    const result = data.result as {tool?: unknown; valid?: unknown} | undefined;
                    if (result === undefined || result.tool !== ANSWER_TOOL_ID || result.valid !== true) fail(`运行 ${open.runId} 收成交卷，却没有收尾工具的结果`);
                    if (open.answered === 0) fail(`运行 ${open.runId} 收成交卷，却没有通过的 ${ANSWER_TOOL_ID} 调用`);
                } else if (reason === "completed") {
                    if (data.result !== undefined) fail(`运行 ${open.runId} 没有交卷，却带着结果`);
                    if (open.answered > 0) fail(`运行 ${open.runId} 交过卷，却收成没交卷的结束`);
                } else if (reason === "aborted" || reason === "error") {
                    // 说完了的运行已经正常结束：后面不会再有中断或出错（那是把别的运行的收口记在它头上了）。
                    if (open.spoke) fail(`运行 ${open.runId} 已经说完，却收成 ${reason}`);
                    if (reason === "aborted" && (data.stoppedBy as {kind?: unknown} | undefined)?.kind !== "user") fail(`运行 ${open.runId} 中断了却没记是谁停的`);
                    if (reason === "error" && typeof (data.error as {kind?: unknown} | undefined)?.kind !== "string") fail(`运行 ${open.runId} 出错了却没记归类`);
                } else fail(`运行 ${open.runId} 的收口原因读不懂（${reason}）`);
                open = null;
                runsEnded += 1;
                break;
            }
            case STORY_QA_POSITION_EVENT:
                if (event.display === undefined) fail("位置事件没有显示信息");
                break;
        }
    }
    if (open !== null) fail(`运行 ${open.runId} 没有收口`);
}

/** 只为打开校验用的模型端口：迁移不发请求。 */
const NO_MODELS: ModelPort = {resolve: () => ({ok: false, code: "no-model"})};

/**
 * 结构层的校验：交内核自己的日志存储与会话读一遍。`store.create` 校验 seq、id、作用域与 parent，`openSession` 归约整份
 * 日志、装配 Profile。打开在一个用完即弃的内存存储里做：内核打开时发现 Profile 变了会追加一条 `code-updated` 的
 * `profileChanged`（版本 5），存下它对话就成了可续问的，所以存的总是合成的那份。打开时内核替上次没收口的运行补的
 * 收口事件，说明合成漏了收口，按失败处理。
 */
export async function checkConvertedLog(converted: Pick<ConvertedLog, "header" | "events">): Promise<string | null> {
    const store = createMemoryStore();
    const env: SessionEnv = {
        store,
        profiles: {resolve: key => (key === STORY_QA_PROFILE_ID ? storyQaProfile(createPositionChannel()) : undefined)},
        models: NO_MODELS,
        tools: {declarations: () => [], create: id => Promise.reject(new Error(`迁移校验不执行工具 ${id}`))},
        resources: () => ({read: async () => undefined, resolve: uri => uri}),
        sessions: {get: id => Promise.reject(new Error(`迁移校验打不开别的会话 ${id}`))},
        clock: systemClock,
        approve: async () => ({verdict: "deny", rejection: {code: "read-only", by: "nb-story"}}),
    };
    let created: Awaited<ReturnType<typeof store.create>>;
    try {
        created = await store.create(converted.header, converted.events);
    } catch (error) {
        return `内核日志存储不收：${error instanceof Error ? error.message : String(error)}`;
    }
    if (!created.ok) return `内核日志存储不收（${created.code}${created.detail === undefined ? "" : `：${JSON.stringify(created.detail)}`}）`;
    await store.close(created.value);
    const opened = await openSession(env, converted.header.id);
    if (!opened.ok) return `内核打不开（${opened.code}）`;
    await closeSession(opened.value);
    const reread = await store.open(converted.header.id);
    if (!reread.ok) return `内核读不回（${reread.code}）`;
    const added = reread.value.events.slice(converted.events.length);
    await store.close(reread.value);
    const repaired = added.find(event => event.type === "runEnded" || event.type === "turnEnded");
    return repaired === undefined ? null : `内核打开时补了收口（${repaired.type}），合成的运行没有收口`;
}

/** 一个对话的迁移结果。只报告时可迁移的是 `migratable`，`--apply` 换成功的是 `migrated`。 */
export type MigrateStatus = "migratable" | "migrated" | "already-migrated" | "no-log" | "failed";

export interface MigrateConversationReport {
    readonly id: string;
    readonly status: MigrateStatus;
    /** `failed` 的原因。 */
    readonly problem?: string;
}

export interface MigrateBookReport {
    readonly book: string;
    readonly conversations: readonly MigrateConversationReport[];
    /** 这本书整本没能处理的原因（缺省遍历时它在中途被删、格式不认识）；有它时 `conversations` 为空，计作一个失败。 */
    readonly problem?: string;
}

export interface MigrateReport {
    readonly apply: boolean;
    readonly books: readonly MigrateBookReport[];
    readonly counts: Readonly<Record<MigrateStatus, number>>;
}

/**
 * `nbstory qa migrate`：逐本书、逐个对话报告能不能迁移，`apply` 时换掉。一个对话失败不影响别的对话，它的原文件不动。
 *
 * 换的顺序：先把旧日志复制到 `qa/legacy-logs/<原文件名>` 并读回核对，再经 `QaRecords.save` 发布新的一对（新日志、改写过
 * `logFrom` 的记录）。save 发布之后会删掉旧日志，所以备份必须在它之前落盘；save 按轮数与位置改动次数核对，期间别处改了
 * 这个对话就不保存（冲突），旧的一对原样留着。已经是新格式的跳过，重跑不重复迁移。
 */
export async function migrateQaLogs(options: {readonly library: Library; readonly book?: string; readonly apply: boolean}): Promise<MigrateReport> {
    const {library, apply} = options;
    const bookIds = options.book === undefined ? (await library.listBooks()).map(meta => meta.id) : [await library.resolveBookId(options.book)];
    const books: MigrateBookReport[] = [];
    const counts: Record<MigrateStatus, number> = {"migratable": 0, "migrated": 0, "already-migrated": 0, "no-log": 0, "failed": 0};
    for (const bookId of bookIds) {
        let generation: string;
        let listed: Awaited<ReturnType<QaRecords["list"]>>;
        try {
            ({generation} = await library.readMeta(bookId));
            listed = await new QaRecords(library, bookId).list(generation);
        } catch (error) {
            // 书在 `listBooks` 之后、读它之前被别处删了：这本记成失败，别的书照常处理，报告照常交出。
            if (!(error instanceof StoryError)) throw error;
            books.push({book: bookId, conversations: [], problem: failureText(error)});
            counts.failed += 1;
            continue;
        }
        const {records: conversations, broken} = listed;
        const records = new QaRecords(library, bookId);
        const reports: MigrateConversationReport[] = [];
        for (const conversation of [...conversations].reverse()) reports.push(await migrateOne({library, bookId, records, conversation, apply}));
        for (const item of broken) reports.push({id: item.id, status: "failed", problem: `记录损坏（${item.problem}）`});
        for (const report of reports) counts[report.status] += 1;
        books.push({book: bookId, conversations: reports});
    }
    return {apply, books, counts};
}

async function migrateOne(input: {library: Library; bookId: string; records: QaRecords; conversation: QaConversation; apply: boolean}): Promise<MigrateConversationReport> {
    const {library, bookId, records, conversation, apply} = input;
    const {id} = conversation;
    const failed = (problem: string): MigrateConversationReport => ({id, status: "failed", problem});
    // 一问一条的旧记录：引擎从来没为它写过多轮的日志，记录本身就是全部内容（qa.md 输出 16）。
    if (conversation.log === null) return {id, status: "no-log"};
    const read = await records.sessionLog(conversation);
    if (!read.ok) return failed(detailText(read.problem));
    const parsed = parseSessionLog(read.jsonl);
    if (parsed.ok) return {id, status: "already-migrated"};
    if (!parsed.legacy) return failed(parsed.problem);
    const converted = convertLegacyLog(read.jsonl, {conversation});
    if (!converted.ok) return failed(converted.problem);
    const checked = await checkConvertedLog(converted);
    if (checked !== null) return failed(checked);
    if (!apply) return {id, status: "migratable"};
    try {
        // 写之前先过书库的写门禁（书还在、这一代、书库与书的格式认识）：`save` 也会查，但那在备份之后，格式不认识的书库
        // 会先落下一份没人引用的备份。
        await library.writableBook(bookId, conversation.generation);
    } catch (error) {
        return failed(error instanceof StoryError ? failureText(error) : `书库写不了（${systemErrorCode(error) ?? (error instanceof Error ? error.message : String(error))}）`);
    }
    try {
        await backUp(join(library.bookDir(bookId), "qa"), conversation.log.file, read.jsonl);
    } catch (error) {
        return failed(`备份旧日志失败（${systemErrorCode(error) ?? (error instanceof Error ? error.message : String(error))}）`);
    }
    const saved = await records.save(converted.conversation, converted.jsonl, {expectTurns: conversation.turns.length, expectChanges: conversation.positionChanges ?? 0});
    if (!saved.saved) return failed(saved.reason === "conflict" ? "迁移期间这个对话被改了或删了，没有保存" : saved.reason === "book_not_found" ? "迁移期间书被删除或换了一代" : "书的格式版本不认识");
    return {id, status: "migrated"};
}

/**
 * 把旧日志复制到 `qa/legacy-logs/<file>`：先写临时名再改名，读回与刚读到的内容比对。备份已在（上次迁移备份后保存失败）且
 * 内容相同就沿用；不同时不覆盖，按失败报告，留给人看。目录不递归建：书目录被删时不重新造出它。
 *
 * 已知限制：旧格式的对话不能续问也不能改位置，唯一可能同时写它的是 `qa rm`。`rm` 恰好在这里的 rename 之前删掉记录与旧日志时，
 * 备份随后落盘，`save` 报冲突；记录已经不在，没有对话 id 可以再 `rm`，这份备份会留在 `qa/legacy-logs/`，要手动清理。
 */
async function backUp(qaDir: string, file: string, jsonl: string): Promise<void> {
    const dir = join(qaDir, LEGACY_LOGS_DIR);
    await mkdir(dir).catch((error: unknown) => {
        if (systemErrorCode(error) !== "EEXIST") throw error;
    });
    const target = join(dir, file);
    const existing = await readFile(target, "utf8").catch((error: unknown) => {
        if (systemErrorCode(error) === "ENOENT") return null;
        throw error;
    });
    if (existing !== null) {
        if (existing !== jsonl) throw new Error(`备份 ${LEGACY_LOGS_DIR}/${file} 已存在且内容不同`);
        return;
    }
    const temp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    try {
        await copyFile(join(qaDir, file), temp);
        await rename(temp, target);
    } finally {
        await rm(temp, {force: true});
    }
    if ((await readFile(target, "utf8")) !== jsonl) throw new Error("备份读回与原日志不同");
}
