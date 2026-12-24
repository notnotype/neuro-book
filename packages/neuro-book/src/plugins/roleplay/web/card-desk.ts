/**
 * 卡片界面在窗口一侧的状态（docs/specs/roleplay/trial.md 输出 38 到 42）：取整页文字、转交调用、收拦截报告，以及什么时候该问用户。
 * 能不能做由服务端判；这里只把判下来的事做到界面上，例如填进输入框。
 */

import {computed, ref, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {CARD_CALLS} from "../shared/card-client";
import type {CardAnswer, CardCall, CardGrant, CardReport} from "../shared/card-client";
import type {CardFrontendView, CardGrants, GameView} from "../shared/contracts";
import type {RoleplayStore} from "./store";

/** `loading`：在取整页；`failed`：没取到；`stopped`：被停用了。 */
export type CardPhase = "loading" | "running" | "failed" | "stopped";

export interface CardDesk {
    /** 这一局的卡带来的网页；没有是 null。 */
    readonly view: ComputedRef<CardFrontendView | null>;
    readonly phase: ComputedRef<CardPhase>;
    readonly html: ShallowRef<string>;
    readonly seed: ShallowRef<unknown>;
    /** 换一次就让沙箱从头开始。 */
    readonly run: Ref<number>;
    readonly revision: ComputedRef<string>;
    /** 该让用户决定的几项；不用问时是空的。 */
    readonly asking: ComputedRef<readonly CardGrant[]>;
    readonly expanded: Ref<boolean>;
    open(): void;
    close(): void;
    setGrants(grants: CardGrants, compat?: boolean): void;
    setCompat(on: boolean): void;
    /** 先不改，把正在问的收起来。 */
    dismiss(): void;
    restart(): void;
    stopped(): void;
    call(method: string, params: unknown, gesture: boolean): Promise<CardAnswer>;
    report(items: CardReport[]): void;
}

export interface CardDeskPorts {
    readonly readPage: (card: string, signal: AbortSignal) => Promise<string | null>;
    /** 把一段话填进输入框。 */
    readonly fill: (game: string, text: string) => void;
}

const LOST: CardAnswer = {ok: false, kind: "Unavailable", message: "连不上本机服务"};

/** 卡片看得到的东西变了没有。拦截记录不算：不然被拒的调用会引来一次通知，通知又引来一次调用。 */
const revisionOf = ({head, state: {scene, cast, vars}, run, nodes}: GameView): string => JSON.stringify([head, run !== null, scene, cast, vars, nodes.at(-1)?.text]);

export function createCardDesk(store: RoleplayStore, ports: CardDeskPorts): CardDesk {
    const view = computed(() => store.game.value?.frontend ?? null);
    const html = shallowRef("");
    const seed = shallowRef<unknown>(undefined);
    const state = ref<CardPhase>("loading");
    const run = ref(0);
    const expanded = ref(true);
    /** 用户点了一下、卡片因此要用一项被拒的能力：问一次。 */
    const wanted = ref<CardGrant | null>(null);
    /** 问过的不再问：卡片不能靠反复要来烦人。 */
    const asked = new Set<string>();
    let reading: AbortController | null = null;

    const call = async (method: string, params: unknown, gesture: boolean): Promise<CardAnswer> => {
        const game = store.game.value;
        if (game === null) return LOST;
        const result = await store.cards.call({game: game.id, method: method.slice(0, 80), params: params ?? {}, gesture});
        if (!result.ok) return LOST;
        const answer = result.value;
        if (answer.ok && method === "fillDraft") ports.fill(game.id, (params as {readonly text: string}).text);
        const grant = Object.hasOwn(CARD_CALLS, method) ? CARD_CALLS[method as CardCall].grant : null;
        const frontend = store.game.value?.id === game.id ? store.game.value.frontend : null;
        if (!answer.ok && gesture && grant !== null && frontend?.wants.includes(grant) === true && frontend.grants[grant] !== true && !asked.has(`${game.id}:${grant}`)) {
            asked.add(`${game.id}:${grant}`);
            wanted.value = grant;
        }
        return answer;
    };

    const load = async (): Promise<void> => {
        reading?.abort();
        const controller = new AbortController();
        reading = controller;
        const game = store.game.value;
        if (game?.frontend?.on !== true) return;
        state.value = "loading";
        const [page, first] = await Promise.all([
            ports.readPage(game.card.id, controller.signal),
            // 酒馆的读接口是同步的：兼容层开局就要有一份。
            game.frontend.compat ? store.cards.call({game: game.id, method: "getSnapshot", params: {}, gesture: false}) : null,
        ]);
        if (controller.signal.aborted) return;
        html.value = page ?? "";
        seed.value = first?.ok === true && first.value.ok ? first.value.value : undefined;
        run.value += 1;
        state.value = page === null ? "failed" : "running";
    };
    const change = (next: {on?: boolean; compat?: boolean; grants?: CardGrants}): void => void store.act((remote, game) => remote.setFrontend({game, ...next}));

    watch(() => [store.game.value?.id, view.value?.on, view.value?.compat].join(), () => {
        wanted.value = null;
        void load();
    }, {immediate: true});

    return {
        view, html, seed, run, expanded, call,
        phase: computed(() => state.value),
        revision: computed(() => (store.game.value === null ? "" : revisionOf(store.game.value))),
        asking: computed(() => {
            const frontend = view.value;
            if (frontend === null || !frontend.on) return [];
            const open = frontend.wants.filter((grant) => frontend.grants[grant] === undefined);
            return open.length > 0 ? open : wanted.value === null ? [] : [wanted.value];
        }),
        open: () => {
            expanded.value = true;
            change({on: true});
        },
        close: () => change({on: false}),
        setGrants: (grants, compat) => {
            wanted.value = null;
            change({grants, ...(compat === undefined ? {} : {compat})});
        },
        setCompat: (compat) => change({compat}),
        dismiss: () => {
            const frontend = view.value;
            wanted.value = null;
            // 第一次就说不用的，当作都不允许：读本局照样能用，以后在右侧随时能开。
            if (frontend !== null) change({grants: Object.fromEntries(frontend.wants.map((grant) => [grant, frontend.grants[grant] ?? false]))});
        },
        restart: () => void load(),
        stopped: () => {
            state.value = "stopped";
        },
        report: (items) => {
            const game = store.game.value?.id;
            if (game !== undefined) void store.cards.report({game, items: items.slice(0, 20)});
        },
    };
}
