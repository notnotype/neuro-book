/** 稿纸上那场对话在窗口里的样子：订阅服务端的，边写边来的改稿、思考流与对话回复接在它上面（docs/specs/workbench/inline-ai.md）。 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import {computed, shallowRef} from "vue";

import {inlineAiContract} from "../shared/contracts";
import type {InlineTalk, InlineTalkState} from "../shared/contracts";

const useTalk = (context: ActivationContext) => context.remote.use(inlineAiContract);
export type TalkRemote = ReturnType<typeof useTalk>;

const NOTHING: InlineTalkState = {
    revision: -1,
    running: false,
    said: [],
    sessionId: null,
    title: "",
    override: {model: null, effort: null},
    resolved: null,
};

/** `window` 是这个标签页的号（`window.ts`）。 */
export function openTalk(remote: TalkRemote, project: string | null, signal: AbortSignal, window: string): InlineTalk {
    const state = shallowRef(NOTHING);
    const take = (next: InlineTalkState): void => {
        // 取来的一份可能比先到的事件旧；服务端重开后从头数，断线重连时会先清掉（见下面的 `reload`）。
        if (next.revision >= state.value.revision) state.value = next;
    };
    const reload = async (): Promise<void> => {
        const talk = await remote.talk({project});
        if (talk.ok && !signal.aborted) state.value = talk.value;
    };
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;
    let resyncing = false;
    /** 思考/回复流遇到乱序早到（index < 0）或漏片错位（before.length < at）时，节流 250ms 从服务端重拉一次自愈，杜绝整轮静默断流。 */
    const scheduleResync = (): void => {
        if (signal.aborted || resyncTimer !== null || resyncing) return;
        resyncTimer = setTimeout(() => {
            resyncTimer = null;
            if (signal.aborted) return;
            resyncing = true;
            void reload().finally(() => {
                resyncing = false;
            });
        }, 250);
    };
    signal.addEventListener("abort", () => {
        if (resyncTimer !== null) {
            clearTimeout(resyncTimer);
            resyncTimer = null;
        }
    }, {once: true});
    // 先订上再取：取之后的变化都收得到。
    const ready = (async () => {
        await Promise.all([
            remote.events.changed.subscribe({project}, ({talk}) => take(talk), {onResync: () => void reload()}),
            remote.events.delta.subscribe({project}, ({kind, id, key, at, text}) => {
                const {said} = state.value;
                const index = said.findIndex((item) => item.id === id);
                if (index < 0) {
                    if (kind === "thinking" || kind === "reply") scheduleResync();
                    return;
                }
                const current = said[index]!;
                if (kind === "thinking") {
                    const before = current.thinking ?? "";
                    if (before.length !== at) {
                        if (before.length < at) scheduleResync();
                        return;
                    }
                    state.value = {...state.value, said: said.with(index, {...current, thinking: before + text})};
                    return;
                }
                if (kind === "reply") {
                    const before = current.reply ?? "";
                    if (before.length !== at) {
                        if (before.length < at) scheduleResync();
                        return;
                    }
                    state.value = {...state.value, said: said.with(index, {...current, reply: before + text})};
                    return;
                }
                if (key === undefined) return;
                const place = current.places.find((item) => item.key === key);
                // 漏过一截：不硬接，写完时 `changed` 带全文来。
                if (place === undefined || (place.text ?? "").length !== at) return;
                state.value = {
                    ...state.value,
                    said: said.with(index, {
                        ...current,
                        places: current.places.map((item) => (item === place ? {...item, text: (item.text ?? "") + text} : item)),
                    }),
                };
            }),
        ]);
        await reload();
    })();
    void ready.catch(() => undefined);
    const done = async (result: Promise<{readonly ok: true; readonly value: {readonly ok: boolean}} | {readonly ok: false}>): Promise<boolean> => {
        const settled = await result;
        return settled.ok && settled.value.ok;
    };
    return {
        window,
        said: computed(() => state.value.said),
        running: computed(() => state.value.running),
        sessionId: computed(() => state.value.sessionId),
        title: computed(() => state.value.title),
        override: computed(() => state.value.override),
        resolved: computed(() => state.value.resolved),
        say: async ({id, address, request}, delivery) => {
            await ready.catch(() => undefined);
            const result = await remote.say({project, delivery, payload: {id, window, address, request}});
            // 链路上的失败只有送不到才算连不上；参数不合（窗口写错了请求）重试也没用，归 `provider`。
            return result.ok ? result.value : {ok: false, reason: result.code === "invalid-input" ? "provider" : "network"};
        },
        take: (id) => done(remote.take({project, id})),
        revise: ({id, address, request}) => done(remote.revise({project, payload: {id, window, address, request}})),
        stop: () => done(remote.stop({project})),
        resume: () => done(remote.resume({project})),
        renew: () => done(remote.renew({project})),
        configure: async (patch) => {
            await ready.catch(() => undefined);
            const result = await remote.configure({project, patch});
            if (!result.ok) return false;
            // 同 revision 的 changed 若已到达并叠加了流式 delta，不以滞后的 RPC 返回覆写。
            if (result.value.revision > state.value.revision) state.value = result.value;
            return true;
        },
        sessions: async () => {
            await ready.catch(() => undefined);
            const result = await remote.sessions({project});
            return result.ok ? result.value : [];
        },
        switch: async (sessionId) => {
            await ready.catch(() => undefined);
            return done(remote.switch({project, sessionId}));
        },
        promote: async (sessionId) => {
            await ready.catch(() => undefined);
            const result = await remote.promote({project, ...(sessionId === undefined ? {} : {sessionId})});
            return result.ok ? result.value : {ok: false, reason: result.code === "invalid-input" ? "provider" : "network"};
        },
    };
}
