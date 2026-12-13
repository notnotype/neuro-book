import {describe, expect, it} from "bun:test";

import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import {listQueryToRequest, listQueryToRoute, parseListQuery, type ListQuery} from "../src/catalog/list-query";

describe("列表条件与地址", () => {
    it("写地址的顺序固定、缺省值不写：同一组条件永远是同一个地址", () => {
        const query: ListQuery = {q: "大纲", category: "writing", tag: "卡片", sort: "name", page: 3};
        expect(Object.keys(listQueryToRoute(query))).toEqual(["q", "category", "tag", "sort", "page"]);
        // 有搜索词时缺省排序是相关度，没有时是最近更新：与缺省相同的不写。
        expect(listQueryToRoute({...query, sort: "relevance", page: 1})).toEqual({q: "大纲", category: "writing", tag: "卡片"});
        expect(listQueryToRoute({q: "", category: "", tag: "", sort: "updated", page: 1})).toEqual({});
        expect(listQueryToRoute({q: "", category: "", tag: "", sort: "relevance", page: 1})).toEqual({sort: "relevance"});
    });

    it("读地址：认不得的排序与不合规的页码按缺省处理，数组取第一个，搜索词去首尾空白", () => {
        expect(parseListQuery({q: "  大纲 ", sort: "bogus", page: "0"})).toEqual({q: "大纲", category: "", tag: "", sort: "relevance", page: 1});
        expect(parseListQuery({sort: "name", page: ["2", "9"], tag: ["a", "b"]})).toEqual({q: "", category: "", tag: "a", sort: "name", page: 2});
        expect(parseListQuery({page: "1000000000"}).page).toBe(1);
    });

    it("读地址：不在分类表里的分类按没有处理；搜索词与标签按码位截到上限（服务端超过会整次拒绝）", () => {
        expect(parseListQuery({category: "foo"}).category).toBe("");
        expect(parseListQuery({category: "writing"}).category).toBe("writing");
        const long = "字".repeat(MARKET_LIMITS.searchMax + 10);
        expect(Array.from(parseListQuery({q: long, tag: long}).q)).toHaveLength(MARKET_LIMITS.searchMax);
        expect(Array.from(parseListQuery({tag: long}).tag)).toHaveLength(MARKET_LIMITS.searchMax);
    });

    it("读了再写得回同一个地址（往返稳定）", () => {
        const route = {q: "x", sort: "first-included", page: "2"};
        expect(listQueryToRoute(parseListQuery(route))).toEqual(route);
    });

    it("发给接口的参数带每页个数", () => {
        expect(listQueryToRequest({q: "", category: "writing", tag: "", sort: "updated", page: 2}, 24)).toEqual({category: "writing", page: "2", pageSize: 24});
    });
});
