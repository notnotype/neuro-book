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

/** 合并同 `revision` 的重拉快照：不把飞行期间已经到达的更长流式 delta 回退写短。 */
function mergeSameRevision(current: InlineTalkState, incoming: InlineTalkState): InlineTalkState {
    const byId = new Map(current.said.map((item) => [item.id, item]));
    const pickLonger = (local: string | null, remote: string | null): string | null => {
        if (local === null) return remote;
        if (remote === null) return local;
        return local.length > remote.length ? local : remote;
    };
    const said = incoming.said.map((item) => {
        const local = byId.get(item.id);
        if (local === undefined) return item;
        const places = item.places.map((place) => {
            const localPlace = local.places.find((one) => one.key === place.key);
            if (localPlace === undefined) return place;
            const text = pickLonger(localPlace.text, place.text);
            return text === place.text ? place : {...place, text};
        });
        return {
            ...item,
            thinking: pickLonger(local.thinking, item.thinking),
            reply: pickLonger(local.reply, item.reply),
            places,
        };
    });
    return {...incoming, said};
}

/** `window` 是这个标签页的号（`window.ts`）。 */
export function openTalk(remote: TalkRemote, project: string | null, signal: AbortSignal, window: string): InlineTalk {
    const state = shallowRef(NOTHING);
    // 断线重连或初始重置时递增代次，防止更早发起的快照拉取晚于新连接/新事件落地后倒灌。
    let epoch = 0;
    const take = (next: InlineTalkState): void => {
        // 取来的一份可能比先到的事件旧；服务端重开后从头数，断线重连时会走 `reload(true)`。
        if (next.revision >= state.value.revision) state.value = next;
    };
    const reload = async (force = false): Promise<void> => {
        const generation = force ? ++epoch : epoch;
        const talk = await remote.talk({project});
        if (!talk.ok || signal.aborted || generation !== epoch) return;
        if (force || state.value.revision < 0 || talk.value.revision > state.value.revision) {
            state.value = talk.value;
        } else if (talk.value.revision === state.value.revision) {
            state.value = mergeSameRevision(state.value, talk.value);
        }
    };
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;
    let resyncing = false;
    let resyncPending = false;
    /** 思考/回复流遇到乱序早到（index < 0）或漏片错位（before.length < at）时，节流 250ms 从服务端重拉一次自愈；带代次与 revision 守卫，绝不用旧快照覆盖更新的 `changed`。 */
    const scheduleResync = (): void => {
        if (signal.aborted) return;
        if (resyncing) {
            resyncPending = true;
            return;
        }
        if (resyncTimer !== null) return;
        resyncTimer = setTimeout(() => {
            resyncTimer = null;
            if (signal.aborted) return;
            resyncing = true;
            resyncPending = false;
            void reload(false).finally(() => {
                resyncing = false;
                if (resyncPending && !signal.aborted) {
                    resyncPending = false;
                    scheduleResync();
                }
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
            remote.events.changed.subscribe({project}, ({talk}) => take(talk), {onResync: () => void reload(true)}),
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
