/**
 * 书架、阅读历史、我的评论三节共用的分页列表状态：首次载入、“加载更多”追加、失败重试，加上乐观移除与恢复。
 *
 * 后端的分页游标是偏移量（`me/routes.ts` 的 `cursorOffset`）。已载入的条目被本页移除后，下一次“加载更多”会从旧偏移量取，
 * 漏掉被移除的条数；追加时按 `key` 去重只挡得住重复，挡不住这种漏。书架至多 500 本、历史至多 300 条，记为已知限制。
 */
import {computed, onBeforeUnmount, shallowRef, type ComputedRef, type Ref} from "vue";

import type {ApiResult, NovelsApiFailure} from "../../http/api";

export interface PagedResponse<T> {
    readonly items: readonly T[];
    readonly total: number;
    readonly nextCursor: string | null;
}

export type PagedPhase = "loading" | "ready" | "failed";

export interface PagedList<T> {
    readonly items: Readonly<Ref<readonly T[]>>;
    readonly total: Readonly<Ref<number>>;
    readonly phase: Readonly<Ref<PagedPhase>>;
    /** 首次载入失败的原因（`phase` 是 `failed` 时有）。 */
    readonly failure: Readonly<Ref<NovelsApiFailure | null>>;
    readonly hasMore: ComputedRef<boolean>;
    readonly loadingMore: Readonly<Ref<boolean>>;
    /** “加载更多”失败的原因；已载入的条目照常留着，下一次成功后清掉。 */
    readonly moreFailure: Readonly<Ref<NovelsApiFailure | null>>;
    /** 从头载入；重试也走它。 */
    load(): Promise<void>;
    loadMore(): Promise<void>;
    /** 乐观移除一条；返回恢复函数，条目已不在列表里时返回 `null`。恢复把它放回原来的位置。 */
    remove(key: string): (() => void) | null;
    /** 本机认定整份已空（清空历史成功之后）。 */
    clear(): void;
}

export function usePagedList<T>(options: {
    readonly fetch: (cursor: string | null, signal: AbortSignal) => Promise<ApiResult<PagedResponse<T>>>;
    readonly key: (item: T) => string;
}): PagedList<T> {
    const items = shallowRef<readonly T[]>([]);
    const total = shallowRef(0);
    const phase = shallowRef<PagedPhase>("loading");
    const failure = shallowRef<NovelsApiFailure | null>(null);
    const nextCursor = shallowRef<string | null>(null);
    const loadingMore = shallowRef(false);
    const moreFailure = shallowRef<NovelsApiFailure | null>(null);
    let controller: AbortController | null = null;
    let seq = 0;

    onBeforeUnmount(() => controller?.abort());

    async function load(): Promise<void> {
        controller?.abort();
        const mine = new AbortController();
        controller = mine;
        const id = ++seq;
        phase.value = "loading";
        failure.value = null;
        loadingMore.value = false;
        moreFailure.value = null;
        const res = await options.fetch(null, mine.signal);
        if (id !== seq) return;
        if (!res.ok) {
            if (res.failure.kind === "aborted") return;
            phase.value = "failed";
            failure.value = res.failure;
            return;
        }
        items.value = res.value.items;
        total.value = res.value.total;
        nextCursor.value = res.value.nextCursor;
        phase.value = "ready";
    }

    async function loadMore(): Promise<void> {
        if (loadingMore.value || nextCursor.value === null || phase.value !== "ready") return;
        const mine = new AbortController();
        controller = mine;
        const id = ++seq;
        loadingMore.value = true;
        moreFailure.value = null;
        const res = await options.fetch(nextCursor.value, mine.signal);
        if (id !== seq) return;
        loadingMore.value = false;
        if (!res.ok) {
            if (res.failure.kind !== "aborted") moreFailure.value = res.failure;
            return;
        }
        const seen = new Set(items.value.map(options.key));
        items.value = [...items.value, ...res.value.items.filter((item) => !seen.has(options.key(item)))];
        total.value = res.value.total;
        nextCursor.value = res.value.nextCursor;
    }

    function remove(key: string): (() => void) | null {
        const index = items.value.findIndex((item) => options.key(item) === key);
        if (index < 0) return null;
        const removed = items.value[index]!;
        items.value = items.value.filter((_, at) => at !== index);
        total.value = Math.max(0, total.value - 1);
        return () => {
            if (items.value.some((item) => options.key(item) === key)) return;
            const next = [...items.value];
            next.splice(Math.min(index, next.length), 0, removed);
            items.value = next;
            total.value += 1;
        };
    }

    function clear(): void {
        seq += 1;
        controller?.abort();
        items.value = [];
        total.value = 0;
        nextCursor.value = null;
        loadingMore.value = false;
        moreFailure.value = null;
        phase.value = "ready";
    }

    return {
        items,
        total,
        phase,
        failure,
        hasMore: computed(() => nextCursor.value !== null),
        loadingMore,
        moreFailure,
        load,
        loadMore,
        remove,
        clear,
    };
}
