/**
 * 把会话日志归约成作者看得到的那场对话（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）。只读事件、不碰会话，所以服务端重开后
 * 照日志从头算一遍，结果与一直开着时相同；边写边来的字与思考（`delta`）不进日志，回复写完后以日志里的全文为准。
 *
 * 要看清的一个先后：`steer` 是上一次回复写完之后才取走的，下一次请求才答它。所以每次请求开始时记下“这次该答哪几句话”，回复里的号只在这几句
 * 话管的几处里找：模型把前一次答过的几处又抄一遍时，不会改动已经画给作者的稿。
 */

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {Value} from "typebox/value";

import {InlinePayloadSchema} from "../shared/contracts";
import type {InlineFailure, InlinePayload, InlineSaid} from "../shared/contracts";
import {extractReply, extractSummary, readPlaces, stripHalfTag} from "./prompt";

/** 往回最多看这么多句；更早的还在会话日志里，只是不再交给窗口。 */
const KEPT = 40;
/** 回复里一个标签都没有时，来了这么多字才当它是不写标签的稿：再早分不清是稿还是一句开场白。 */
const UNTAGGED_AFTER = 60;

const REASONS: Readonly<Record<string, InlineFailure>> = {auth: "auth", quota: "quota", rate_limit: "rate-limit", network: "network"};
/** 内核自己的码：解析不到模型。 */
const NO_MODEL = new Set(["no-model", "no-credentials", "unknown-model", "role-unbound"]);

export type TalkDeltaPiece =
    | {readonly kind: "place"; readonly id: string; readonly key: string; readonly at: number; readonly text: string}
    | {readonly kind: "thinking"; readonly id: string; readonly at: number; readonly text: string}
    | {readonly kind: "reply"; readonly id: string; readonly at: number; readonly text: string};

interface Said extends Omit<InlineSaid, "places"> {
    readonly places: ReadonlyMap<string, InlineSaid["places"][number]>;
    /** 内部保留：写这条回复的实际模型全名与结束时刻，供升格到右栏标准会话（`promote`）迁入历史。 */
    readonly model: string | null;
    readonly endedAt: number;
}
interface Event {
    readonly type: string;
    readonly data: unknown;
    readonly at?: number;
}
/** 进缓冲区的一条。 */
interface Queued {
    readonly id: string;
    readonly input: {readonly payload?: unknown};
}
type Block = {readonly kind: string; readonly text?: string};
const textOf = (content: unknown): string => (Array.isArray(content) ? (content as readonly Block[]).map((block) => (block.kind === "text" ? block.text ?? "" : "")).join("") : "");
const thinkingOf = (content: unknown): string => (Array.isArray(content) ? (content as readonly Block[]).map((block) => (block.kind === "thinking" ? block.text ?? "" : "")).join("") : "");
const isChatLike = (item: Pick<Said, "task" | "places">): boolean => item.task === "chat" || item.places.size === 0;

/** 供升格右栏会话（`promote`）迁入历史的一轮记录。 */
export interface PromotableTurn {
    readonly said: InlineSaid;
    readonly model: string;
    readonly endedAt: number;
}

export class TalkLog {
    #said = new Map<string, Said>();
    /** 缓冲区里的 id 对应的是哪句话。 */
    readonly #inputs = new Map<string, string>();
    /** 取走了、还没答完的，按取走的先后。 */
    #open: string[] = [];
    /** 正在跑的这次请求该答的。 */
    #answering: string[] = [];
    #request: number | null = null;
    #raw = "";
    #thinkingRaw = "";
    #liveRequestStartedAt: number | null = null;
    #thinkingStartedAt: number | null = null;
    #thinkingEndedAt: number | null = null;
    /** 这一轮是谁开的头。 */
    #task: InlineSaid["task"] | null = null;
    running = false;

    /** 排着、留着的在最后。 */
    said(): InlineSaid[] {
        const all = [...this.#said.values()];
        const waiting = (item: Said): boolean => item.state === "queued" || item.state === "held";
        return [...all.filter((item) => !waiting(item)).slice(-KEPT), ...all.filter(waiting)].map(({model: _model, endedAt: _endedAt, ...item}) => ({...item, places: [...item.places.values()]}));
    }

    /** 已定稿/已停下且有有效内容的历史轮次，按先后排列，供 `promote` 迁入右栏标准会话。 */
    promotableTurns(): PromotableTurn[] {
        const out: PromotableTurn[] = [];
        for (const item of this.#said.values()) {
            if (item.state !== "done" && item.state !== "stopped") continue;
            const places = [...item.places.values()];
            const hasOutput = (item.reply !== null && item.reply.trim() !== "") || places.some((place) => place.text !== null && place.text.trim() !== "");
            if (!hasOutput) continue;
            const {model, endedAt, ...rest} = item;
            out.push({said: {...rest, places}, model: model ?? "inline-ai", endedAt: endedAt > 0 ? endedAt : item.createdAt});
        }
        return out;
    }

    /** 会话摘要元数据：供多会话列表与顶栏标题使用。 */
    summary(fallbackAt: number): {readonly title: string; readonly updatedAt: number; readonly turns: number; readonly preview: string} {
        const all = [...this.#said.values()];
        const turns = all.length;
        let title = "";
        for (const item of all) {
            const trimmed = item.text.trim();
            if (trimmed !== "") {
                title = clipLine(trimmed, 24);
                break;
            }
            const quote = [...item.places.values()].find((place) => place.quote.trim() !== "")?.quote.trim() ?? "";
            if (quote !== "") {
                title = clipLine(quote, 24);
                break;
            }
        }
        const last = all.at(-1);
        let preview = "";
        if (last !== undefined) {
            const firstPlace = [...last.places.values()].find((place) => place.text !== null && place.text.trim() !== "")?.text ?? "";
            preview = clipLine(last.reply?.trim() || firstPlace.trim() || last.text.trim(), 60);
        }
        const updatedAt = all.reduce((latest, item) => Math.max(latest, item.endedAt, item.createdAt), 0) || fallbackAt;
        return {title, updatedAt, turns, preview};
    }

    /** 排着或留着的一句在缓冲区里的 id；不在了为 null。 */
    inputOf(id: string): string | null {
        const state = this.#said.get(id)?.state;
        if (state !== "queued" && state !== "held") return null;
        return [...this.#inputs].find(([, said]) => said === id)?.[0] ?? null;
    }
    /** 说过的都答完了、后面也没有排着的。运行收口比回复写完晚一步，所以不看 `running`。 */
    get clear(): boolean {
        return this.#open.length === 0 && ![...this.#said.values()].some((item) => item.state === "queued");
    }
    get waiting(): boolean {
        return [...this.#said.values()].some((item) => item.state === "queued" || item.state === "held");
    }
    /** 留着的第一句要做的事：空闲时再说一句，内核先放行留着的，头一次请求答它。没有留着的为 null。 */
    get held(): InlineSaid["task"] | null {
        return [...this.#said.values()].find((item) => item.state === "held")?.task ?? null;
    }

    /**
     * 手头这次请求发出去以后，下一次请求要做的事：有补充说明时还是这一轮的，没有时是排在最前的那句。不在请求中、后面没有话时为 null。
     */
    get next(): InlineSaid["task"] | null {
        if (this.#request === null) return null;
        const queued = [...this.#said.values()].filter((item) => item.state === "queued");
        return queued.some((item) => item.delivery === "steer") ? this.#task : queued[0]?.task ?? null;
    }

    /** 交回这条事件有没有改变作者看得到的样子。 */
    apply(event: Pick<LogEvent, "type" | "data"> & {readonly at?: number}): boolean {
        const {type, data, at} = event as Event;
        switch (type) {
            case "inputQueued": {
                const {id, input: {payload}, mode, state} = data as Queued & {readonly mode: "steer" | "followup"; readonly state?: "held"};
                const read = payloadOf(payload);
                if (read === null) return false;
                this.#inputs.set(id, read.id);
                const createdAt = typeof at === "number" && at >= 0 ? Math.floor(at) : 0;
                this.#said.set(read.id, {
                    id: read.id,
                    window: read.window,
                    address: read.address,
                    text: read.request.instruction,
                    task: read.request.task,
                    delivery: mode,
                    state: state === "held" ? "held" : "queued",
                    failure: null,
                    places: placesOf(read),
                    reply: null,
                    thinking: null,
                    thinkingMs: null,
                    createdAt,
                    model: null,
                    endedAt: createdAt,
                });
                return true;
            }
            case "inputEdited": {
                const {id, input: {payload}} = data as Queued;
                const read = payloadOf(payload);
                return read !== null && this.#patch(this.#inputs.get(id), {text: read.request.instruction, task: read.request.task, places: placesOf(read)});
            }
            case "inputRemoved": {
                const {id} = data as {readonly id: string};
                const said = this.#inputs.get(id);
                this.#inputs.delete(id);
                return said !== undefined && this.#said.delete(said);
            }
            case "inputHeld": return (data as {readonly ids: readonly string[]}).ids.map((id) => this.#patch(this.#inputs.get(id), {state: "held"})).includes(true);
            case "inputReleased": {
                const {ids, mode} = data as {readonly ids: readonly string[]; readonly mode: string};
                return ids.map((id) => this.#patch(this.#inputs.get(id), {state: "queued", ...(mode === "followups" ? {delivery: "followup" as const} : {})})).includes(true);
            }
            case "input":
            case "steer": {
                const id = this.#inputs.get((data as {readonly queued: string}).queued);
                const item = id === undefined ? undefined : this.#said.get(id);
                if (item === undefined) return false;
                // 取走的先后才是说过的先后：排在前面的可能后取走。
                this.#said.delete(item.id);
                this.#said.set(item.id, {...item, state: "writing"});
                this.#open.push(item.id);
                if (type === "input") this.#task = item.task;
                return true;
            }
            case "runStarted":
            case "runResumed":
                this.running = true;
                return true;
            case "modelStarted": {
                const {purpose, request} = data as {readonly purpose: string; readonly request: number};
                if (purpose !== "turn") return false;
                this.#request = request;
                this.#raw = "";
                this.#thinkingRaw = "";
                this.#liveRequestStartedAt = Date.now();
                this.#thinkingStartedAt = null;
                this.#thinkingEndedAt = null;
                this.#answering = [...this.#open];
                // 重试发起新请求时重置未结算条目的流式残态，避免新一轮 delta 拼接到上次失败的残稿后。
                let reset = false;
                for (const id of this.#answering) {
                    const item = this.#said.get(id);
                    if (item === undefined || item.state !== "writing") continue;
                    const clearReply = item.reply !== null;
                    const clearPlaces = !isChatLike(item) && [...item.places.values()].some((place) => place.text !== null);
                    if (item.thinking !== null || item.thinkingMs !== null || clearReply || clearPlaces) {
                        const places = clearPlaces
                            ? new Map([...item.places].map(([key, place]) => [key, {...place, text: null, cut: false}]))
                            : item.places;
                        this.#said.set(id, {
                            ...item,
                            places,
                            thinking: null,
                            thinkingMs: null,
                            ...(clearReply ? {reply: null} : {}),
                        });
                        reset = true;
                    }
                }
                return reset;
            }
            case "modelFailed": {
                const {request, partial} = data as {readonly request: number; readonly partial?: unknown};
                if (request !== this.#request) return false;
                this.#request = null;
                // 停下、断线时严格按日志里的 partial 归约，保证实时态与重启按日志重放完全一致；写完了的几处留着，半截的一处丢掉。
                const rawText = partial === undefined ? "" : textOf(partial);
                const thought = partial === undefined ? "" : thinkingOf(partial);
                const thinking = thought.trim() === "" ? null : thought;
                const thinkingMs = thinking === null ? null : this.#computeThinkingMs();
                const afterReply = extractReply(rawText);
                const found = rawText === "" ? new Map() : readPlaces(rawText, this.#editKeys());
                for (const id of this.#answering) {
                    const item = this.#said.get(id);
                    if (item === undefined) continue;
                    const endedAt = typeof at === "number" ? Math.floor(at) : item.endedAt;
                    if (isChatLike(item)) {
                        const cleaned = afterReply.hasReplyTag ? (afterReply.reply ?? "") : rawText.trim();
                        const reply = cleaned === "" ? null : cleaned;
                        this.#said.set(id, {...item, reply, thinking, thinkingMs, endedAt});
                        continue;
                    }
                    const nextPlaces = new Map([...item.places].map(([key, place]) => [key, {...place, text: found.get(place.key)?.closed === true ? found.get(place.key)!.text : null}]));
                    const reply = afterReply.hasReplyTag ? afterReply.reply : null;
                    this.#said.set(id, {...item, places: nextPlaces, reply, thinking, thinkingMs, endedAt});
                }
                return true;
            }
            case "assistant": {
                const {request, content, stopReason, model} = data as {readonly request: number; readonly content: unknown; readonly stopReason: string; readonly model?: string};
                if (request !== this.#request) return false;
                this.#request = null;
                const rawText = textOf(content);
                const thought = thinkingOf(content);
                const thinking = thought.trim() === "" ? null : thought;
                const thinkingMs = thinking === null ? null : this.#computeThinkingMs();
                const afterReply = extractReply(rawText);
                const {summary} = extractSummary(afterReply.cleaned);
                const editKeys = this.#editKeys();
                const found = editKeys.length === 0 ? new Map() : readPlaces(rawText, editKeys);
                const endedAt = typeof at === "number" && at >= 0 ? Math.floor(at) : 0;
                for (const id of this.#answering) {
                    const item = this.#said.get(id);
                    if (item === undefined) continue;
                    if (isChatLike(item)) {
                        const replyText = afterReply.hasReplyTag ? (afterReply.reply ?? "") : rawText.trim();
                        this.#said.set(id, {
                            ...item,
                            reply: replyText === "" ? null : replyText,
                            thinking,
                            thinkingMs,
                            model: typeof model === "string" ? model : item.model,
                            endedAt: endedAt > 0 ? endedAt : item.endedAt,
                        });
                        continue;
                    }
                    // 空着的一处当没写：删掉整段由作者自己来，多半是模型漏了；若模型通过 `<reply>` 直接回答，则不改任何正文处。
                    const nextPlaces = new Map([...item.places].map(([key, place]) => {
                        const hit = found.get(place.key);
                        const text = hit?.text ?? "";
                        return [key, {...place, text: text.trim() === "" ? null : text, cut: text.trim() !== "" && stopReason === "length" && hit?.closed !== true}];
                    }));
                    const reply = afterReply.reply ?? summary;
                    this.#said.set(id, {
                        ...item,
                        places: nextPlaces,
                        reply,
                        thinking,
                        thinkingMs,
                        model: typeof model === "string" ? model : item.model,
                        endedAt: endedAt > 0 ? endedAt : item.endedAt,
                    });
                }
                for (const id of this.#answering) this.#settle(id, "done", null);
                return true;
            }
            case "runEnded": {
                const {reason, error} = data as {readonly reason: string; readonly error?: {readonly kind: string; readonly code?: string}};
                this.running = false;
                const failure = reason !== "error" ? null : error?.code !== undefined && NO_MODEL.has(error.code) ? "unconfigured" : REASONS[error?.kind ?? ""] ?? "provider";
                for (const id of [...this.#open]) this.#settle(id, failure === null ? "stopped" : "failed", failure);
                this.#answering = [];
                this.#request = null;
                return true;
            }
            default: return false;
        }
    }

    /** 边写边来的思考流；交回新增思考片段。 */
    deltaThinking(request: number, text: string): TalkDeltaPiece[] {
        if (request !== this.#request || text === "") return [];
        if (this.#thinkingStartedAt === null) this.#thinkingStartedAt = Date.now();
        this.#thinkingRaw += text;
        const grown: TalkDeltaPiece[] = [];
        for (const id of this.#answering) {
            const item = this.#said.get(id);
            if (item === undefined) continue;
            const before = item.thinking ?? "";
            this.#said.set(id, {...item, thinking: before + text});
            grown.push({kind: "thinking", id, at: before.length, text});
        }
        return grown;
    }

    /** 边写边来的正文字：`chat` 或任意模式下的 `<reply>` 流式推向 `reply`，改写类按 `<edit id>` 分流并安全剥离 `<summary>`。 */
    delta(request: number, text: string): TalkDeltaPiece[] {
        if (request !== this.#request || text === "") return [];
        if (this.#thinkingRaw !== "" && this.#thinkingEndedAt === null) this.#thinkingEndedAt = Date.now();
        this.#raw += text;
        const grown: TalkDeltaPiece[] = [];
        const afterReply = extractReply(this.#raw);

        const chatIds = this.#answering.filter((id) => {
            const item = this.#said.get(id);
            return item !== undefined && isChatLike(item);
        });
        for (const id of chatIds) {
            const item = this.#said.get(id)!;
            const before = item.reply ?? "";
            // 未看到完整 `<reply>` 前先裁掉末尾半截标签并去前导空白，避免跨 chunk `<rep` + `ly>` 泄露原标签或锁死前缀增量。
            const nextReply = afterReply.hasReplyTag ? (afterReply.reply ?? "") : stripHalfTag(this.#raw).trimStart();
            if (nextReply.length > before.length && nextReply.startsWith(before)) {
                const diff = nextReply.slice(before.length);
                this.#said.set(id, {...item, reply: nextReply});
                grown.push({kind: "reply", id, at: before.length, text: diff});
            }
        }

        const editKeys = this.#editKeys();
        if (editKeys.length === 0) return grown;
        // 非 chat 档位模型走 `<reply>` 通道直接回答作者时：实时流式推入 reply，绝不往正文 places 写入任何字。
        if (afterReply.hasReplyTag) {
            const nextReply = afterReply.reply ?? "";
            for (const id of this.#answering) {
                const item = this.#said.get(id);
                if (item === undefined || isChatLike(item)) continue;
                const before = item.reply ?? "";
                if (nextReply.length > before.length && nextReply.startsWith(before)) {
                    const diff = nextReply.slice(before.length);
                    this.#said.set(id, {...item, reply: nextReply});
                    grown.push({kind: "reply", id, at: before.length, text: diff});
                }
            }
        }
        const {cleaned} = extractSummary(afterReply.cleaned);
        if (!cleaned.includes("<edit") && (afterReply.hasReplyTag || cleaned.length < UNTAGGED_AFTER)) return grown;
        const found = readPlaces(this.#raw, editKeys);
        this.#eachEdit((place, id) => {
            const now = found.get(place.key)?.text ?? "";
            const before = place.text ?? "";
            // 不是接着长的（先当成没写标签的稿，后来标签又来了）：不往回改，等写完给全文。
            if (now.length <= before.length || !now.startsWith(before)) return place;
            grown.push({kind: "place", id, key: place.key, at: before.length, text: now.slice(before.length)});
            return {...place, text: now};
        });
        return grown;
    }

    #computeThinkingMs(): number | null {
        if (this.#thinkingStartedAt !== null) {
            const end = this.#thinkingEndedAt ?? Date.now();
            const streamSpan = Math.max(0, Math.round(end - this.#thinkingStartedAt));
            // Gemini 等模型先在服务端内部推理，紧贴正文首字前突发吐出思考摘要导致 streamSpan 极短；
            // 若本次实时流请求起点已知且 streamSpan < 250ms，按请求起点到思考结束补足真实耗时。
            if (this.#liveRequestStartedAt !== null && streamSpan < 250) {
                return Math.max(streamSpan, Math.max(0, Math.round(end - this.#liveRequestStartedAt)));
            }
            return streamSpan;
        }
        // 日志重放阶段没有实时 delta 时间戳，返回 null（UI 显示克制的「思考过程」），绝不拿整轮输出时间造假。
        return null;
    }

    #editKeys(): string[] {
        return [...new Set(this.#answering.flatMap((id) => {
            const item = this.#said.get(id);
            return item === undefined || isChatLike(item) ? [] : [...item.places.keys()];
        }))];
    }
    #eachEdit(change: (place: InlineSaid["places"][number], id: string) => InlineSaid["places"][number]): void {
        for (const id of this.#answering) {
            const item = this.#said.get(id);
            if (item !== undefined && !isChatLike(item)) {
                this.#said.set(id, {...item, places: new Map([...item.places].map(([key, place]) => [key, change(place, id)]))});
            }
        }
    }
    #settle(id: string, state: "done" | "stopped" | "failed", failure: InlineFailure | null): void {
        this.#open = this.#open.filter((item) => item !== id);
        const item = this.#said.get(id);
        if (item === undefined) return;
        // 写完了却什么都没产出：算没写成，作者才知道要再试。有纯回复（`chat` 或 `<reply>`）或有改稿均算成功。
        const hasReply = item.reply !== null && item.reply.trim() !== "";
        const empty = state === "done" && (isChatLike(item)
            ? !hasReply
            : !hasReply && [...item.places.values()].every((place) => place.text === null));
        this.#said.set(id, {...item, state: empty ? "failed" : state, failure: empty ? "provider" : failure});
    }
    #patch(id: string | undefined, change: Partial<Said>): boolean {
        const item = id === undefined ? undefined : this.#said.get(id);
        if (item === undefined) return false;
        this.#said.set(item.id, {...item, ...change});
        return true;
    }
}

function clipLine(value: string, max: number): string {
    const line = value.replace(/\s+/gu, " ").trim();
    const chars = [...line];
    return chars.length <= max ? line : `${chars.slice(0, max - 1).join("")}…`;
}

function payloadOf(value: unknown): InlinePayload | null {
    return Value.Check(InlinePayloadSchema, value) ? value : null;
}
const placesOf = ({request}: InlinePayload): Said["places"] => new Map(request.places.map(({key, quote}) => [key, {key, quote, text: null, cut: false}]));
