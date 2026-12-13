/**
 * 列表页的筛选条件与地址的互转。条件只在查询串里（刷新、分享链接结果不变）：写出时顺序固定（`q`、`category`、`tag`、`sort`、`page`），
 * 缺省值不写，所以同一组条件永远是同一个地址：公开目录的响应可被浏览器按完整地址缓存 60 秒，地址不稳定就命不中。
 */
import {CATALOG_SORTS, MARKET_CATEGORIES, MARKET_LIMITS, type CatalogSort} from "@notnotype/nb-site-market-contract/constants";

export interface ListQuery {
    readonly q: string;
    readonly category: string;
    readonly tag: string;
    readonly sort: CatalogSort;
    readonly page: number;
}

/** 服务端的缺省排序：有搜索词按相关度，没有按最近更新（`nb-site-market` 的 `parseListQuery`）。 */
export function defaultSort(q: string): CatalogSort {
    return q === "" ? "updated" : "relevance";
}

function first(value: unknown): string {
    const single = Array.isArray(value) ? value[0] : value;
    return typeof single === "string" ? single : "";
}

/** 搜索词与标签按码位截到服务端的上限（超过会整次回 `bad_request`）。 */
const clip = (text: string): string => Array.from(text).slice(0, MARKET_LIMITS.searchMax).join("");

/** 读地址：认不得的排序、分类与不合规的页码按缺省处理，不报错（手写的地址也该打得开）；过长的搜索词与标签截断。 */
export function parseListQuery(query: Readonly<Record<string, unknown>>): ListQuery {
    const q = clip(first(query.q).trim());
    const rawSort = first(query.sort);
    const sort = (CATALOG_SORTS as readonly string[]).includes(rawSort) ? (rawSort as CatalogSort) : defaultSort(q);
    const page = /^[1-9][0-9]{0,8}$/u.test(first(query.page)) ? Number(first(query.page)) : 1;
    const rawCategory = first(query.category).trim();
    const category = MARKET_CATEGORIES.some((entry) => entry.id === rawCategory) ? rawCategory : "";
    return {q, category, tag: clip(first(query.tag).trim()), sort, page};
}

/** 写地址的查询串：顺序固定，缺省值（空条件、与搜索词对应的缺省排序、第 1 页）不写。 */
export function listQueryToRoute(query: ListQuery): Record<string, string> {
    const out: Record<string, string> = {};
    if (query.q !== "") out.q = query.q;
    if (query.category !== "") out.category = query.category;
    if (query.tag !== "") out.tag = query.tag;
    if (query.sort !== defaultSort(query.q)) out.sort = query.sort;
    if (query.page > 1) out.page = String(query.page);
    return out;
}

/** 发给接口的参数：与写地址同一套省略规则，另带每页个数。 */
export function listQueryToRequest(query: ListQuery, pageSize: number): Record<string, string | number> {
    return {...listQueryToRoute(query), pageSize};
}
