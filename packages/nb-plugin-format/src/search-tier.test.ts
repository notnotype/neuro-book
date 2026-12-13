/** 搜索分档（plugin-marketplace 输出 14）：与应用的市场搜索、官方市场的公开目录共用，这里直接测档位。 */

import {describe, expect, it} from "bun:test";

import {SEARCH_TIER, searchTier} from "./search-tier";

const plugin = {id: "acme.notes", displayName: "Daily Notes", keywords: ["Journal"], description: "Write every DAY"};

describe("searchTier", () => {
    it("按档给出最靠前的一档，查询已是小写", () => {
        expect(searchTier(plugin, "")).toBe(SEARCH_TIER.all);
        expect(searchTier(plugin, "acme.notes")).toBe(SEARCH_TIER.exact);
        expect(searchTier(plugin, "daily notes")).toBe(SEARCH_TIER.exact);
        expect(searchTier(plugin, "acme")).toBe(SEARCH_TIER.prefix);
        expect(searchTier(plugin, "notes")).toBe(SEARCH_TIER.name);
        expect(searchTier(plugin, "journ")).toBe(SEARCH_TIER.keyword);
        expect(searchTier(plugin, "every")).toBe(SEARCH_TIER.description);
        expect(searchTier(plugin, "zzz")).toBeNull();
    });

    it("没有显示名与说明时只看 id 与关键词；显示名与说明可以是 null", () => {
        expect(searchTier({id: "acme.notes", keywords: []}, "notes")).toBe(SEARCH_TIER.name);
        expect(searchTier({id: "acme.notes", displayName: null, description: null, keywords: []}, "day")).toBeNull();
    });
});
