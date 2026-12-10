/**
 * 用户中心的四个计数（书架、在读作品、我的评论、公开作品）。`MePage` 进页时取一次并 provide，资料页画它们、设置页用
 * `publicWorkCount` 决定要不要给主页链接；书架、历史、评论在自己的写操作之后调 `reload()` 让计数跟上。
 */
import type {MeSummaryResponse} from "@notnotype/nb-site-novels-contract/constants";
import {inject, provide, shallowRef, type InjectionKey, type Ref} from "vue";

import type {ApiResult, NovelsApiClient, NovelsApiFailure} from "../../http/api";

export type MeSummaryState =
    | {readonly kind: "loading"}
    | {readonly kind: "ready"; readonly value: MeSummaryResponse}
    | {readonly kind: "failed"; readonly failure: NovelsApiFailure};

export interface MeSummaryStore {
    readonly state: Readonly<Ref<MeSummaryState>>;
    /** 重新取。已经有值时保留旧值直到新值回来，数字不闪成占位；失败时旧值也留着。 */
    reload(): Promise<void>;
}

const ME_SUMMARY: InjectionKey<MeSummaryStore> = Symbol("nb-site-novels.me-summary");

export function createMeSummary(api: Pick<NovelsApiClient, "getMeSummary">): MeSummaryStore {
    const state = shallowRef<MeSummaryState>({kind: "loading"});
    let seq = 0;
    async function reload(): Promise<void> {
        const mine = ++seq;
        const res: ApiResult<MeSummaryResponse> = await api.getMeSummary();
        // 乱序回来的旧响应不覆盖新的。
        if (mine !== seq) return;
        if (res.ok) state.value = {kind: "ready", value: res.value};
        else if (state.value.kind !== "ready") state.value = {kind: "failed", failure: res.failure};
    }
    return {state, reload};
}

export function provideMeSummary(store: MeSummaryStore): void {
    provide(ME_SUMMARY, store);
}

export function useMeSummary(): MeSummaryStore {
    const store = inject(ME_SUMMARY);
    if (!store) throw new Error("MeSummaryStore has not been provided");
    return store;
}
