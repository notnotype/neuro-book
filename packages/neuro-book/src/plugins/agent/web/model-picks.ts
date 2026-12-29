/**
 * 模型选择器记住的两样：标过星的与最近用过的模型。存在用户级的本机状态里，几个对话位置共用一份；和当前用哪个模型无关，
 * 丢了只是少一段“常用与最近”。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {shallowRef} from "vue";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle} from "nbook/shared/storage";

/** 只记这么多：界面最多排 4 个，多留几个是因为其中有的模型可能已经不在了。 */
const RECENT_LIMIT = 8;
const STARRED_LIMIT = 40;

const ModelPicksSchema = Type.Object({
    starred: Type.Array(Type.String(), {maxItems: STARRED_LIMIT}),
    recent: Type.Array(Type.String(), {maxItems: RECENT_LIMIT}),
}, {additionalProperties: false});
type Picks = Static<typeof ModelPicksSchema>;
export const MODEL_PICKS_RECORD = defineRecord({key: "agent.model-picks", scope: "user", locality: "local", version: 1, schema: ModelPicksSchema});

const EMPTY: Picks = {starred: [], recent: []};

export interface ModelPicks {
    /** 新的在前。 */
    current(): Picks;
    star(key: string, starred: boolean): void;
    /** 用户选了这个模型。 */
    used(key: string): void;
}

/** 记录的读写口（宿主存储打开后的句柄）；打不开时为 null，这时只在这个窗口里记着。 */
export type PicksStore = Pick<RecordHandle<Picks>, "read" | "update">;

const toFront = (list: readonly string[], key: string, limit: number): string[] => [key, ...list.filter((item) => item !== key)].slice(0, limit);

export function createModelPicks(open: () => Promise<PicksStore | null>, report: (message: string) => void): ModelPicks {
    const picks = shallowRef<Picks>(EMPTY);
    /** 读完之前用户就点了：照点的次序补在读到的那份上。 */
    let early: ((current: Picks) => Picks)[] | null = [];
    const store = open();
    void store.then(async (opened) => {
        const snapshot = await opened?.read();
        const saved = snapshot?.status === "ok" ? snapshot.value : EMPTY;
        picks.value = (early ?? []).reduce((current, change) => change(current), saved);
    }).catch((error: unknown) => report(String(error))).finally(() => {
        early = null;
    });
    let writing: Promise<unknown> = store;
    /**
     * 界面立刻变；落盘在存储那边按当时的值重算一遍，别的窗口刚写的不会被盖掉。这个窗口里的几次一个接一个地写：同时写会
     * 互相冲突，`update` 重试满次数就放弃，连点几下会丢掉后面的。
     */
    const change = (apply: (current: Picks) => Picks): void => {
        early?.push(apply);
        picks.value = apply(picks.value);
        writing = writing.then(async () => {
            const result = await (await store)?.update((current) => apply(current ?? EMPTY));
            if (result?.ok === false) report(`${result.code}: ${result.detail ?? ""}`);
        }).catch((error: unknown) => report(String(error)));
    };
    return {
        current: () => picks.value,
        star: (key, starred) => change((current) => ({...current, starred: starred ? toFront(current.starred, key, STARRED_LIMIT) : current.starred.filter((item) => item !== key)})),
        used: (key) => change((current) => ({...current, recent: toFront(current.recent, key, RECENT_LIMIT)})),
    };
}
