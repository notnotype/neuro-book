/**
 * 一组分页加载的评论线程（段评、章评、改稿前段评各一份）的状态与加载。
 * 三份列表的差别只在“怎么取一页”，其余（取消过期响应、追加分页、出错重试）相同，所以收成一个组合函数。
 */

import type {CommentListResponse, CommentThreadItem} from "@notnotype/nb-site-novels-contract/constants";
import {ref, type Ref} from "vue";

import type {ApiResult, NovelsApiFailure} from "../http/api";

export interface ThreadList {
    readonly threads: Ref<CommentThreadItem[]>;
    readonly total: Ref<number>;
    readonly nextCursor: Ref<string | null>;
    readonly loading: Ref<boolean>;
    readonly loadingMore: Ref<boolean>;
    readonly error: Ref<string>;
    /** 取第一页（替换列表）或下一页（追加）；后发起的请求让先发起的结果作废。 */
    load(append: boolean): Promise<void>;
    /** 清空列表并让在途请求作废（换章、换段时用）。 */
    clear(): void;
}

export function useThreadList(
    fetchPage: (cursor: string | undefined) => Promise<ApiResult<CommentListResponse>>,
    formatFailure: (failure: NovelsApiFailure) => string,
): ThreadList {
    const threads = ref<CommentThreadItem[]>([]);
    const total = ref(0);
    const nextCursor = ref<string | null>(null);
    const loading = ref(false);
    const loadingMore = ref(false);
    const error = ref("");
    let seq = 0;

    async function load(append: boolean): Promise<void> {
        const mine = ++seq;
        if (append) {
            loadingMore.value = true;
        } else {
            loading.value = true;
            error.value = "";
        }
        const res = await fetchPage(append ? (nextCursor.value ?? undefined) : undefined);
        if (mine !== seq) return;
        loading.value = false;
        loadingMore.value = false;
        if (!res.ok) {
            error.value = formatFailure(res.failure);
            return;
        }
        error.value = "";
        total.value = res.value.total;
        nextCursor.value = res.value.nextCursor;
        threads.value = append ? [...threads.value, ...res.value.items] : [...res.value.items];
    }

    function clear(): void {
        seq += 1;
        threads.value = [];
        total.value = 0;
        nextCursor.value = null;
        loading.value = false;
        loadingMore.value = false;
        error.value = "";
    }

    return {threads, total, nextCursor, loading, loadingMore, error, load, clear};
}
