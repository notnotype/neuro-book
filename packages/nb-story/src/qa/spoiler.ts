/**
 * 问答过程里给人看的搜索词与对象名不剧透（docs/specs/story/qa.md 输出 12、viewer.md 输出 42）。
 *
 * 模型会凭自己读过这本书的记忆，用阅读位置之后才出现的人名、事件去搜索。回答守得住阅读位置，但过程（命令行的进度、网页的
 * 工具步骤与思考）把这些词原样显示给人，人在过程里就已经被剧透了。判据由程序给，不靠提示词要求模型自觉：一个词在阅读位置
 * 之前搜得到（`search`，对象、说法、原文都算），说明用户读到过，原样显示；搜不到就不显示原词。
 *
 * 只改给人看的那一份：会话日志与续问交回模型的内容不变（续问要原样的参数）；这里的所有函数都返回新值，不改入参。
 * 阅读位置已经在能到达的最后一段（没设位置的默认）时没有可剧透的内容，一律原样。
 */

import type {BookSession} from "../core/api";
import {searchTerms} from "../core/queries/search";
import {mapEventContent} from "@notnotype/nb-harness/kernel/helpers";
import type {DeltaFrame, Issuer, JsonValue, LogEvent, OutboundContext, OutboundFilter} from "@notnotype/nb-harness/kernel/contracts";
import type {Reach} from "./reach";

/** 整个值换成它：这个词在阅读位置之前没有结果。 */
export const HIDDEN_VALUE = "（阅读位置之前没有结果）";
/** 结果文字里回显了被隐藏的词时，那个词换成它。 */
const HIDDEN_WORD = "（…）";
/** 工具参数里会显示给人的词。`entity` 等也可能是对象编号，编号不是自然语言，原样显示。 */
const SUBJECT_KEYS = ["entity", "other", "query", "track", "perspective"] as const;
const ID_LIKE = /^(?:[a-z]\d+(?:-\d+)?|\d+(?:\.\d+)?)$/u;

export interface Visibility {
    /** 阅读位置在这本书的最后：整本书都读过了，没有位置之后的词要藏，思考与参数都原样给人看。 */
    readonly bounded: boolean;
    /** 工具参数：显示给人的词里有阅读位置之前搜不到的，整个值换成 `HIDDEN_VALUE`。`callId` 给了就记下被隐藏的词，供 `result` 用。 */
    args(args: Record<string, unknown>, callId?: string): Promise<Record<string, unknown>>;
    /** 工具结果文字里回显了这次调用被隐藏的词时，把词换掉。 */
    result(callId: string, text: string): string;
}

/** 阅读位置之前能不能搜到每个词的判断；`reach` 是这一问能到达的范围。 */
export function createVisibility(book: Pick<BookSession, "call">, reach: Reach): Visibility {
    const last = reach.paragraphs.length;
    const bounded = reach.at.chapter < last || reach.at.paragraph < (reach.paragraphs[last - 1] ?? 0);
    // 查询失败（位置不在图里等）按搜不到算：宁可多隐藏。
    const seen = new Map<string, Promise<boolean>>();
    const visible = (token: string): Promise<boolean> => {
        let known = seen.get(token);
        if (known === undefined) {
            known = book.call("search", {query: token, at: reach.graphAt, limit: 1}).then(outcome => outcome.ok && outcome.value.items.length > 0);
            seen.set(token, known);
        }
        return known;
    };
    /** 一个值里搜不到的词；都搜得到（或没有可搜的词）返回空。 */
    async function hiddenTokens(value: string): Promise<string[]> {
        const tokens = searchTerms(value).filter(token => !ID_LIKE.test(token));
        const checks = await Promise.all(tokens.map(visible));
        return tokens.filter((_, index) => !checks[index]);
    }

    const hiddenByCall = new Map<string, string[]>();

    async function args(input: Record<string, unknown>, callId?: string): Promise<Record<string, unknown>> {
        if (!bounded) return input;
        const output: Record<string, unknown> = {...input};
        const hidden: string[] = [];
        for (const key of SUBJECT_KEYS) {
            const value = input[key];
            if (typeof value !== "string") continue;
            const tokens = await hiddenTokens(value);
            if (tokens.length === 0) continue;
            output[key] = HIDDEN_VALUE;
            hidden.push(...tokens);
        }
        if (callId !== undefined && hidden.length > 0) hiddenByCall.set(callId, [...(hiddenByCall.get(callId) ?? []), ...hidden]);
        return output;
    }

    function result(callId: string, text: string): string {
        const hidden = hiddenByCall.get(callId);
        return hidden === undefined ? text : hidden.reduce((shown, token) => shown.split(token).join(HIDDEN_WORD), text);
    }

    return {bounded, args, result};
}

/** 查一次工具调用实际执行的参数（`OutboundContext.toolCall` 的形状）。 */
type ToolCallOf = OutboundContext["toolCall"];

/**
 * 一条日志事件给人看的样子。只有读者是用户时才过滤（父会话、宿主读到的是原样）；会话日志本身与交给模型的内容不改。
 *
 * - 带参数与结果的字段由 `mapEventContent` 走遍（回复里的调用、`toolStarted` 实际执行的参数、收尾结果……），这里只写怎么换。
 * - 工具结果要知道这次调用隐藏了哪些词：按 `toolCall` 查这次调用实际执行的参数、现算一遍，所以从中途读起（重连、重启、
 *   离线读整份日志）也查得到，不依赖前面事件经过过滤器时记下的。
 * - 阅读位置在书的中间时，思考整块去掉（回复与失败时留下的半截）：思考里常有位置之后的词，又没有出处核对；位置在书末时没有词要藏，原样给人看（同旧版）。
 */
async function filterEvent(visibility: Visibility, event: LogEvent, reader: Issuer, toolCall: ToolCallOf): Promise<LogEvent> {
    if (reader.kind !== "user") return event;
    const callId = event.type === "toolResult" ? (event.data as {callId: string}).callId : null;
    const call = callId === null ? undefined : toolCall(callId);
    if (callId !== null && call !== undefined) await visibility.args({...call.args}, callId);
    const shown = await mapEventContent(event, {
        text: (text, where) => (callId !== null && where.type === "toolResult" ? visibility.result(callId, text) : text),
        args: async (args, where) => (await visibility.args({...args}, where.callId ?? undefined)) as typeof args,
    });
    const withoutThinking = <T extends {kind: string}>(blocks: readonly T[]): T[] => (visibility.bounded ? blocks.filter(block => block.kind !== "thinking") : [...blocks]);
    if (shown.type === "assistant") {
        const data = shown.data as {content: {kind: string}[]; toolCalls: {args: unknown; provider?: unknown}[]};
        const original = (event.data as {toolCalls: {args: unknown}[]}).toolCalls;
        // 适配器随调用存的 `provider`（例如流式拼参数时的原始 JSON `partialArgs`）带着换掉之前的词：参数被换过的调用整块去掉它，没换过的原样。
        const toolCalls = data.toolCalls.map((call, index) => {
            if (call.provider === undefined || JSON.stringify(call.args) === JSON.stringify(original[index]!.args)) return call;
            const {provider: _provider, ...rest} = call;
            return rest;
        });
        return {...shown, data: {...data, content: withoutThinking(data.content), toolCalls} as JsonValue};
    }
    if (shown.type === "modelFailed") {
        const data = shown.data as {partial?: {kind: string}[]};
        return data.partial === undefined ? shown : {...shown, data: {...data, partial: withoutThinking(data.partial)} as JsonValue};
    }
    return shown;
}

/**
 * 交给内核的出站过滤（`createSession` 的 env）：`event` 见 `filterEvent`；`delta` 里思考与工具参数的增量（阅读位置在书中间时）整类不推，一个词可能
 * 拆在两块里、逐块查不出来，完整的内容随事件过滤后到达；文字增量照推：答案由校验把关，日志里的文字同样不过滤
 * （docs/specs/story/qa.md 输出 43）。
 */
export function spoilerFilter(visibility: Visibility): OutboundFilter {
    return {
        event: (event, reader, context) => filterEvent(visibility, event, reader, context.toolCall),
        delta: (frame: DeltaFrame, reader) => (reader.kind === "user" && visibility.bounded && (frame.part === "thinking" || frame.part === "toolArgs") ? null : frame),
    };
}

/**
 * 离线版本（`qa.get` 读存下的整份会话日志给网页）：输入整份事件，交回给用户看的样子，次序与条数不变。工具参数从数组里查：
 * 先扫一遍，回复里的调用记一份，`toolStarted` 的实际执行参数盖过它，与在线时 `OutboundContext.toolCall` 同一个口径。
 */
export async function spoilerFilterEvents(visibility: Visibility, events: readonly LogEvent[], reader: Issuer = {kind: "user"}): Promise<LogEvent[]> {
    const calls = new Map<string, {tool: string; args: Readonly<Record<string, JsonValue>>}>();
    for (const event of events) {
        if (event.type === "assistant") {
            for (const call of (event.data as {toolCalls: {id: string; tool: string; args: Readonly<Record<string, JsonValue>>}[]}).toolCalls) if (!calls.has(call.id)) calls.set(call.id, {tool: call.tool, args: call.args});
        } else if (event.type === "toolStarted") {
            const {callId, tool, args} = event.data as {callId: string; tool: string; args: Readonly<Record<string, JsonValue>>};
            calls.set(callId, {tool, args});
        }
    }
    const shown: LogEvent[] = [];
    // 逐条依次过：工具结果依赖前面的调用记下的词，不能并行。
    for (const event of events) shown.push(await filterEvent(visibility, event, reader, callId => calls.get(callId)));
    return shown;
}
