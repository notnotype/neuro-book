/**
 * 市场搜索的相关度分档（docs/specs/runtime/plugin-marketplace.md 输出 14）：应用里的插件页与命令行搜索、官方市场的公开目录共用
 * 这一个函数，所以“哪些命中、谁靠前”只在这里定。
 *
 * 数字小的在前：
 * 0. id 或显示名与查询完全相同；
 * 1. id 或显示名以查询开头；
 * 2. id 或显示名里含有查询。Spec 的档位表没有单列这一档：id 是 `发布者.名字`，用户常只记得名字，不放在前缀与关键词之间的话，
 *    只能靠说明或关键词碰到它；
 * 3. 某个关键词含有查询；
 * 4. 说明里含有查询。
 * 比较前都转小写，不做别的规范化。
 */

export const SEARCH_TIER = {exact: 0, prefix: 1, name: 2, keyword: 3, description: 4, all: 5} as const;

export interface SearchTierFields {
    readonly id: string;
    readonly displayName?: string | null;
    readonly keywords: ReadonlyArray<string>;
    readonly description?: string | null;
}

/** 查询（已去首尾空白并转小写）对一个插件命中的最靠前的档；空查询是 `SEARCH_TIER.all`，没命中为 null。 */
export function searchTier(fields: SearchTierFields, query: string): number | null {
    if (query === "") return SEARCH_TIER.all;
    const names = [fields.id.toLowerCase(), ...(fields.displayName === undefined || fields.displayName === null ? [] : [fields.displayName.toLowerCase()])];
    if (names.some((name) => name === query)) return SEARCH_TIER.exact;
    if (names.some((name) => name.startsWith(query))) return SEARCH_TIER.prefix;
    if (names.some((name) => name.includes(query))) return SEARCH_TIER.name;
    if (fields.keywords.some((keyword) => keyword.toLowerCase().includes(query))) return SEARCH_TIER.keyword;
    if (fields.description?.toLowerCase().includes(query) === true) return SEARCH_TIER.description;
    return null;
}
