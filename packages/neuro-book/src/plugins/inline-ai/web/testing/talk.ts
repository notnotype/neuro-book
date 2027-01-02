/**
 * 稿纸上那场对话的内存替身：先后、排队、停下与留着照真的那一份（`backend/talk-log.ts` 与内核的缓冲区，docs/specs/harness/runtime.md 输出 28、29、104），
 * 写什么、什么时候写完由用例推进。界面测试用它；真的那一份的合同在 `inline-ai/inline-ai.test.ts`。
 */

import {computed, shallowRef} from "vue";

import {INLINE_PLACES_MAX} from "../../shared/contracts";
import type {
    InlineDelivery,
    InlineFailure,
    InlineModelOverride,
    InlineRequest,
    InlineResolvedModel,
    InlineSaid,
    InlineSessionSummary,
    InlineTalk,
} from "../../shared/contracts";

export type ScriptedResult =
    /** 与请求里的几处一一对应；漏掉的一处为 null。 */
    | {readonly outcome: "text"; readonly texts: ReadonlyArray<{readonly text: string; readonly cut: boolean} | null>; readonly reply?: string | null; readonly thinking?: string | null; readonly thinkingMs?: number | null}
    | {readonly outcome: "failed"; readonly reason: InlineFailure};

/** 模型的一次请求：空闲时说的一句，或一次答几条补充说明。 */
export interface Generation {
    /** 这次答的最后一句。 */
    readonly request: InlineRequest;
    readonly requests: readonly InlineRequest[];
    /** 停下时中止。 */
    readonly signal: AbortSignal;
    /** 第 `place` 处（从 0 起，几句话的连着数）来到此刻的全文。 */
    text(value: string, place?: number): void;
    /** 思考流来到此刻的全文。 */
    thinking(value: string): void;
    /** 对话回复流来到此刻的全文。 */
    reply(value: string): void;
    finish(result: ScriptedResult): void;
}
interface Message {
    readonly id: string;
    readonly address: string | null;
    readonly request: InlineRequest;
}

/** 一场对话，可以开几个窗口。 */
export function memoryTalk(): {readonly generations: Generation[]; readonly deliveries: InlineDelivery[]; readonly window: (id?: string) => InlineTalk; refuse(reason: InlineFailure | null): void} {
    const said = shallowRef<readonly InlineSaid[]>([]);
    const running = shallowRef(false);
    const sessionId = shallowRef<string | null>("mem-session-1");
    const override = shallowRef<InlineModelOverride>({model: null, effort: null});
    const resolved = shallowRef<InlineResolvedModel | null>(null);
    const archived = new Map<string, readonly InlineSaid[]>();
    const requests = new Map<string, InlineRequest>();
    const generations: Generation[] = [];
    const deliveries: InlineDelivery[] = [];
    let refusal: InlineFailure | null = null;
    let current: {readonly ids: readonly string[]; readonly stop: AbortController} | null = null;
    let seq = 1;
    /** 这次请求里最后写到的是第几处：停下时只有它是半截，别的都写完了（收尾标签到了），哪怕模型不按先后写。 */
    let writing = -1;

    const patch = (ids: readonly string[], change: (item: InlineSaid) => InlineSaid): void => {
        said.value = said.value.map((item) => (ids.includes(item.id) ? change(item) : item));
    };
    /** 第 `place` 处在哪句话的第几处。 */
    const at = (ids: readonly string[], place: number): {readonly id: string; readonly index: number} => {
        let rest = place;
        for (const id of ids) {
            const {length} = said.value.find((item) => item.id === id)!.places;
            if (rest < length) return {id, index: rest};
            rest -= length;
        }
        throw new Error(`没有第 ${String(place)} 处`);
    };
    const put = (ids: readonly string[], place: number, text: string | null, cut = false): void => {
        const {id, index} = at(ids, place);
        patch([id], (item) => ({...item, places: item.places.with(index, {...item.places[index]!, text, cut})}));
    };
    const ready = (): readonly InlineSaid[] => {
        const queued = said.value.filter((item) => item.state === "queued");
        const steers = queued.filter((item) => item.delivery === "steer");
        return steers.length > 0 ? steers : queued.slice(0, 1);
    };
    const begin = (): void => {
        const next = ready();
        if (next.length === 0) {
            current = null;
            running.value = false;
            return;
        }
        const ids = next.map((item) => item.id);
        const stop = new AbortController();
        current = {ids, stop};
        writing = -1;
        running.value = true;
        // 取走的先后才是说过的先后，还排着的总在最后。
        const waiting = said.value.filter((item) => !ids.includes(item.id) && (item.state === "queued" || item.state === "held"));
        said.value = [...said.value.filter((item) => !ids.includes(item.id) && !waiting.includes(item)), ...next.map((item) => ({...item, state: "writing" as const})), ...waiting];
        const asked = ids.map((id) => requests.get(id)!);
        const live = (): boolean => current?.ids === ids;
        generations.push({
            request: asked.at(-1)!,
            requests: asked,
            signal: stop.signal,
            text: (value, place = 0) => {
                if (!live()) return;
                put(ids, place, value);
                writing = place;
            },
            thinking: (value) => {
                if (!live()) return;
                patch(ids, (item) => ({...item, thinking: value}));
            },
            reply: (value) => {
                if (!live()) return;
                patch(ids, (item) => ({...item, reply: value}));
            },
            finish: (result) => {
                if (!live()) return;
                if (result.outcome === "failed") {
                    end("failed", result.reason);
                    return;
                }
                const total = asked.reduce((sum, {places}) => sum + places.length, 0);
                for (let place = 0; place < total; place += 1) put(ids, place, result.texts[place]?.text ?? null, result.texts[place]?.cut ?? false);
                patch(ids, (item) => {
                    const reply = result.reply !== undefined ? result.reply : item.reply;
                    const thinking = result.thinking !== undefined ? result.thinking : item.thinking;
                    const thinkingMs = result.thinkingMs !== undefined ? result.thinkingMs : (thinking === null ? null : 100);
                    const isChat = item.task === "chat" || item.places.length === 0;
                    const hasReply = reply !== null && reply.trim() !== "";
                    const empty = isChat ? !hasReply : !hasReply && item.places.every(({text}) => text === null);
                    return {...item, reply, thinking, thinkingMs, state: empty ? "failed" : "done", failure: empty ? "provider" : null};
                });
                begin();
            },
        });
    };
    /** 停下、没写成：写完的几处留着，正写到一半的那一处丢掉；排着的留着。 */
    const end = (state: "stopped" | "failed", failure: InlineFailure | null): void => {
        if (current === null) return;
        const {ids, stop} = current;
        current = null;
        if (writing >= 0) put(ids, writing, null);
        patch(ids, (item) => ({...item, state, failure}));
        said.value = said.value.map((item) => (item.state === "queued" ? {...item, state: "held"} : item));
        running.value = false;
        stop.abort();
    };
    const placesOf = (request: InlineRequest): InlineSaid["places"] => request.places.map(({key, quote}) => ({key, quote, text: null, cut: false}));
    const waiting = (id: string): boolean => said.value.some((item) => item.id === id && (item.state === "queued" || item.state === "held"));
    const titleOf = (items: readonly InlineSaid[]): string => items.find((item) => item.text.trim() !== "")?.text.trim().slice(0, 24) ?? "";

    const window = (id = "window-a"): InlineTalk => ({
        window: id,
        said: computed(() => said.value),
        running: computed(() => running.value),
        sessionId: computed(() => sessionId.value),
        title: computed(() => titleOf(said.value)),
        override: computed(() => override.value),
        resolved: computed(() => resolved.value),
        say: ({id: message, address, request}: Message, delivery) => {
            if (refusal !== null) return Promise.resolve({ok: false, reason: refusal});
            // 与真的服务端一样：处数超了照实说，不进会话。
            if (request.places.length > INLINE_PLACES_MAX) return Promise.resolve({ok: false, reason: "too-many"});
            deliveries.push(delivery);
            requests.set(message, request);
            said.value = [...said.value, {
                id: message,
                window: id,
                address,
                text: request.instruction,
                task: request.task,
                delivery: delivery === "steer" ? "steer" : "followup",
                state: "queued",
                failure: null,
                places: placesOf(request),
                reply: null,
                thinking: null,
                thinkingMs: null,
                createdAt: Date.now(),
            }];
            if (current === null) begin();
            return Promise.resolve({ok: true});
        },
        take: (message) => {
            if (!waiting(message)) return Promise.resolve(false);
            said.value = said.value.filter((item) => item.id !== message);
            return Promise.resolve(true);
        },
        revise: ({id: message, request}) => {
            if (!waiting(message)) return Promise.resolve(false);
            requests.set(message, request);
            patch([message], (item) => ({...item, text: request.instruction, task: request.task, places: placesOf(request)}));
            return Promise.resolve(true);
        },
        stop: async () => {
            // 真的那一份隔着一次远程调用才停：窗口先按自己手头的稿收尾，之后才收到停下的结果。
            await Promise.resolve();
            const live = current !== null;
            end("stopped", null);
            return live;
        },
        resume: () => {
            said.value = said.value.map((item) => (item.state === "held" ? {...item, state: "queued"} : item));
            if (current === null) begin();
            return Promise.resolve(true);
        },
        renew: () => {
            if (current !== null || said.value.some((item) => waiting(item.id))) return Promise.resolve(false);
            if (sessionId.value !== null && said.value.length > 0) archived.set(sessionId.value, said.value);
            seq += 1;
            sessionId.value = `mem-session-${String(seq)}`;
            said.value = [];
            return Promise.resolve(true);
        },
        configure: (patch) => {
            override.value = {
                model: "model" in patch ? (patch.model === "" ? null : (patch.model ?? null)) : override.value.model,
                effort: "effort" in patch ? (patch.effort === "" ? null : (patch.effort ?? null)) : override.value.effort,
            };
            return Promise.resolve(true);
        },
        sessions: () => {
            const list: InlineSessionSummary[] = [];
            if (sessionId.value !== null) {
                list.push({id: sessionId.value, title: titleOf(said.value), updatedAt: Date.now(), turns: said.value.length, preview: ""});
            }
            for (const [sid, items] of archived) {
                if (sid === sessionId.value) continue;
                list.push({id: sid, title: titleOf(items), updatedAt: items.at(-1)?.createdAt ?? 0, turns: items.length, preview: ""});
            }
            return Promise.resolve(list);
        },
        switch: (targetId) => {
            if (current !== null || said.value.some((item) => waiting(item.id))) return Promise.resolve(false);
            if (targetId === sessionId.value) return Promise.resolve(true);
            const found = archived.get(targetId);
            if (found === undefined) return Promise.resolve(false);
            if (sessionId.value !== null && said.value.length > 0) archived.set(sessionId.value, said.value);
            sessionId.value = targetId;
            said.value = found;
            return Promise.resolve(true);
        },
        promote: () => Promise.resolve({ok: true, sessionId: `promoted-${String(seq += 1)}`}),
    });
    return {generations, deliveries, window, refuse: (reason) => { refusal = reason; }};
}
