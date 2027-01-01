/** 稿纸上那场对话在窗口里的样子：订阅服务端的，边写边来的字接在它上面（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）。 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import {computed, shallowRef} from "vue";

import {inlineAiContract} from "../shared/contracts";
import type {InlineTalk, InlineTalkState} from "../shared/contracts";

const useTalk = (context: ActivationContext) => context.remote.use(inlineAiContract);
export type TalkRemote = ReturnType<typeof useTalk>;

const WINDOW_KEY = "nbook.inline-ai/window";
/** 这个标签页的号：刷新后还是它，排着的几处才认得回来。存不了（隐私模式）时每次取新的。 */
function windowId(): string {
    const store = (globalThis as {readonly sessionStorage?: {getItem(key: string): string | null; setItem(key: string, value: string): void}}).sessionStorage;
    try {
        const known = store?.getItem(WINDOW_KEY) ?? null;
        if (known !== null) return known;
        const made = crypto.randomUUID();
        store?.setItem(WINDOW_KEY, made);
        return made;
    } catch {
        return crypto.randomUUID();
    }
}

const NOTHING: InlineTalkState = {revision: -1, running: false, said: []};

export function openTalk(remote: TalkRemote, project: string | null, signal: AbortSignal): InlineTalk {
    const window = windowId();
    const state = shallowRef(NOTHING);
    const take = (next: InlineTalkState): void => {
        // 取来的一份可能比先到的事件旧；服务端重开后从头数，断线重连时会先清掉（见下面的 `reload`）。
        if (next.revision >= state.value.revision) state.value = next;
    };
    const reload = async (): Promise<void> => {
        const talk = await remote.talk({project});
        if (talk.ok && !signal.aborted) state.value = talk.value;
    };
    // 先订上再取：取之后的变化都收得到。
    const ready = (async () => {
        await Promise.all([
            remote.events.changed.subscribe({project}, ({talk}) => take(talk), {onResync: () => void reload()}),
            remote.events.delta.subscribe({project}, ({id, key, at, text}) => {
                const {said} = state.value;
                const index = said.findIndex((item) => item.id === id);
                const place = said[index]?.places.find((item) => item.key === key);
                // 漏过一截：不硬接，写完时 `changed` 带全文来。
                if (place === undefined || (place.text ?? "").length !== at) return;
                state.value = {...state.value, said: said.with(index, {...said[index]!, places: said[index]!.places.map((item) => (item === place ? {...item, text: (item.text ?? "") + text} : item))})};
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
        say: async ({id, address, request}, delivery) => {
            await ready.catch(() => undefined);
            const result = await remote.say({project, delivery, payload: {id, window, address, request}});
            return result.ok ? result.value : {ok: false, reason: "network"};
        },
        take: (id) => done(remote.take({project, id})),
        revise: ({id, address, request}) => done(remote.revise({project, payload: {id, window, address, request}})),
        stop: () => done(remote.stop({project})),
        resume: () => done(remote.resume({project})),
        renew: () => done(remote.renew({project})),
    };
}
