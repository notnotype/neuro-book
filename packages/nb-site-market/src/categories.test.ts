/** 分类表有两份：SDK 随 `nb-plugin-format` 发布的 id，与合同包给前端的带名字的表；这里核对两份的 id 与顺序一致。 */

import {describe, expect, it} from "bun:test";

import {PLUGIN_CATEGORY_IDS} from "@notnotype/nb-plugin-format/package";
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";

describe("分类表", () => {
    it("合同包的表与 SDK 的 id 逐个相同、顺序相同，每个分类都有中英文名与说明", () => {
        expect(MARKET_CATEGORIES.map((category) => category.id)).toEqual([...PLUGIN_CATEGORY_IDS]);
        for (const category of MARKET_CATEGORIES) {
            expect(category.nameZh).not.toBe("");
            expect(category.nameEn).not.toBe("");
            expect(category.summary).not.toBe("");
        }
    });
});
