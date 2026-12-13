import type {AdminListQuery} from "@notnotype/nb-site-market-contract/constants";
import {ref} from "vue";

import {useCatalogBlock} from "../catalog/use-catalog-block";
import type {ApiResult} from "../http/api";

interface PagedResponse {
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
    readonly anchor: string;
}

/**
 * 管理区列表的读取与翻页（`site.market` 输出 37）：第一页没有 `anchor`，响应里的 `anchor` 记下来，翻到后面的页时原样带回，
 * 这样翻页过程中新增的记录不会把已翻过的内容挤到下一页。写操作之后 `reload` 回第一页、换新的 `anchor`。
 */
export function useAdminList<T extends PagedResponse>(load: (query: AdminListQuery, signal: AbortSignal) => Promise<ApiResult<T>>) {
    const page = ref(1);
    let anchor = "";
    const block = useCatalogBlock<T>(
        async (signal) => {
            const query: AdminListQuery = page.value > 1 ? {page: String(page.value), anchor} : {};
            const result = await load(query, signal);
            if (result.ok && page.value === 1) anchor = result.value.anchor;
            return result;
        },
        (data) => data.total === 0,
    );

    function go(next: number): void {
        page.value = next;
        void block.run();
    }
    function reload(): void {
        page.value = 1;
        anchor = "";
        void block.run();
    }
    return {block, page, go, reload};
}
