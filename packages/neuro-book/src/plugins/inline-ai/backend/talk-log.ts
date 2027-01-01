/**
 * 把会话日志归约成作者看得到的那场对话（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）。只读事件、不碰会话，所以服务端重开后
 * 照日志从头算一遍，结果与一直开着时相同；边写边来的字（`delta`）不进日志，回复写完后以日志里的全文为准。
 *
 * 要看清的一个先后：`steer` 是上一次回复写完之后才取走的，下一次请求才答它。所以每次请求开始时记下“这次该答哪几句话”，回复里的号只在这几句
 * 话管的几处里找：模型把前一次答过的几处又抄一遍时，不会改动已经画给作者的稿。
 */

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {Value} from "typebox/value";

import {InlinePayloadSchema} from "../shared/contracts";
import type {InlineFailure, InlinePayload, InlineSaid} from "../shared/contracts";
import {readPlaces} from "./prompt";

/** 往回最多看这么多句；更早的还在会话日志里，只是不再交给窗口。 */
const KEPT = 40;
/** 回复里一个标签都没有时，来了这么多字才当它是不写标签的稿：再早分不清是稿还是一句开场白。 */
const UNTAGGED_AFTER = 60;

const REASONS: Readonly<Record<string, InlineFailure>> = {auth: "auth", quota: "quota", rate_limit: "rate-limit", network: "network"};
/** 内核自己的码：解析不到模型。 */
const NO_MODEL = new Set(["no-model", "no-credentials", "unknown-model", "role-unbound"]);

interface Said extends Omit<InlineSaid, "places"> {
    readonly places: ReadonlyMap<string, InlineSaid["places"][number]>;
}
interface Event {
    readonly type: string;
    readonly data: unknown;
}
/** 进缓冲区的一条。 */
interface Queued {
    readonly id: string;
    readonly input: {readonly payload?: unknown};
}
const textOf = (content: unknown): string => (content as readonly {readonly kind: string; readonly text?: string}[]).map((block) => (block.kind === "text" ? block.text ?? "" : "")).join("");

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
    /** 这一轮是谁开的头。 */
    #task: InlineSaid["task"] | null = null;
    running = false;

    /** 排着、留着的在最后。 */
    said(): InlineSaid[] {
        const all = [...this.#said.values()];
        const waiting = (item: Said): boolean => item.state === "queued" || item.state === "held";
        return [...all.filter((item) => !waiting(item)).slice(-KEPT), ...all.filter(waiting)].map((item) => ({...item, places: [...item.places.values()]}));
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
    apply(event: Pick<LogEvent, "type" | "data">): boolean {
        const {type, data} = event as Event;
        switch (type) {
            case "inputQueued": {
                const {id, input: {payload}, mode, state} = data as Queued & {readonly mode: "steer" | "followup"; readonly state?: "held"};
                const read = payloadOf(payload);
                if (read === null) return false;
                this.#inputs.set(id, read.id);
                this.#said.set(read.id, {id: read.id, window: read.window, address: read.address, text: read.request.instruction, task: read.request.task, delivery: mode, state: state === "held" ? "held" : "queued", failure: null, places: placesOf(read)});
                return true;
            }
            case "inputEdited": {
                const {id, input: {payload}} = data as Queued;
                const read = payloadOf(payload);
                return read !== null && this.#patch(this.#inputs.get(id), {text: read.request.instruction, places: placesOf(read)});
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
                this.#answering = [...this.#open];
                return false;
            }
            case "modelFailed": {
                const {request, partial} = data as {readonly request: number; readonly partial?: unknown};
                if (request !== this.#request) return false;
                this.#request = null;
                // 停下、断线时写完了的几处留着；半截的一处丢掉。会接着重发的也一样：重发的回复会再写一遍。
                const found = partial === undefined ? new Map() : readPlaces(textOf(partial), this.#keys());
                this.#each((place) => ({...place, text: found.get(place.key)?.closed === true ? found.get(place.key)!.text : null}));
                return true;
            }
            case "assistant": {
                const {request, content, stopReason} = data as {readonly request: number; readonly content: unknown; readonly stopReason: string};
                if (request !== this.#request) return false;
                this.#request = null;
                const found = readPlaces(textOf(content), this.#keys());
                // 空着的一处当没写：删掉整段由作者自己来，多半是模型漏了。
                this.#each((place) => {
                    const text = found.get(place.key)?.text ?? "";
                    return {...place, text: text.trim() === "" ? null : text, cut: text.trim() !== "" && stopReason === "length" && !found.get(place.key)!.closed};
                });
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

    /** 边写边来的字；交回各处新长出来的一截。 */
    delta(request: number, text: string): {readonly id: string; readonly key: string; readonly at: number; readonly text: string}[] {
        if (request !== this.#request) return [];
        this.#raw += text;
        if (!this.#raw.includes("<edit") && this.#raw.length < UNTAGGED_AFTER) return [];
        const found = readPlaces(this.#raw, this.#keys());
        const grown: {id: string; key: string; at: number; text: string}[] = [];
        this.#each((place, id) => {
            const now = found.get(place.key)?.text ?? "";
            const before = place.text ?? "";
            // 不是接着长的（先当成没写标签的稿，后来标签又来了）：不往回改，等写完给全文。
            if (now.length <= before.length || !now.startsWith(before)) return place;
            grown.push({id, key: place.key, at: before.length, text: now.slice(before.length)});
            return {...place, text: now};
        });
        return grown;
    }

    #keys(): string[] {
        return [...new Set(this.#answering.flatMap((id) => [...(this.#said.get(id)?.places.keys() ?? [])]))];
    }
    #each(change: (place: InlineSaid["places"][number], id: string) => InlineSaid["places"][number]): void {
        for (const id of this.#answering) {
            const item = this.#said.get(id);
            if (item !== undefined) this.#said.set(id, {...item, places: new Map([...item.places].map(([key, place]) => [key, change(place, id)]))});
        }
    }
    #settle(id: string, state: "done" | "stopped" | "failed", failure: InlineFailure | null): void {
        this.#open = this.#open.filter((item) => item !== id);
        const item = this.#said.get(id);
        if (item === undefined) return;
        // 写完了却一处都认不出来：算没写成，作者才知道要再试。
        const empty = state === "done" && [...item.places.values()].every((place) => place.text === null);
        this.#said.set(id, {...item, state: empty ? "failed" : state, failure: empty ? "provider" : failure});
    }
    #patch(id: string | undefined, change: Partial<Said>): boolean {
        const item = id === undefined ? undefined : this.#said.get(id);
        if (item === undefined) return false;
        this.#said.set(item.id, {...item, ...change});
        return true;
    }
}

function payloadOf(value: unknown): InlinePayload | null {
    return Value.Check(InlinePayloadSchema, value) ? value : null;
}
const placesOf = ({request}: InlinePayload): Said["places"] => new Map(request.places.map(({key, quote}) => [key, {key, quote, text: null, cut: false}]));
