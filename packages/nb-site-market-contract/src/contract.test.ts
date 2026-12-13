import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {ApproveVersionsRequest, CatalogBan, CatalogListQuery, CreateBanRequest, MARKET_LIMITS, MARKET_PATHS, RegisterPluginRequest, ReplaceFeaturedRequest} from "./index";

describe("nb-site-market-contract", () => {
    it("请求不收没声明的字段与超长的值", () => {
        const register = {id: "someone.tool", repository: "someone/tool"};
        expect(Value.Check(RegisterPluginRequest, register)).toBe(true);
        expect(Value.Check(RegisterPluginRequest, {...register, ownerUserId: 1})).toBe(false);
        const ban = {id: "someone.tool", versions: "*", reason: "malware"};
        expect(Value.Check(CreateBanRequest, ban)).toBe(true);
        expect(Value.Check(CreateBanRequest, {...ban, versions: ">=1.0.0 ".repeat(MARKET_LIMITS.banRangeMax)})).toBe(false);
        expect(Value.Check(ApproveVersionsRequest, {versions: []})).toBe(false);
        expect(Value.Check(ApproveVersionsRequest, {versions: ["1.0.0", "1.0.0"]})).toBe(false);
    });

    it("路径函数编码入参，传错的值到不了别的路由", () => {
        expect(MARKET_PATHS.versionWithdraw("someone.tool", "1.0.0+build")).toBe("/plugins/someone.tool/versions/1.0.0%2Bbuild/withdraw");
        expect(MARKET_PATHS.plugin("a/delist")).toBe("/plugins/a%2Fdelist");
    });
});

describe("公开目录与精选的合同", () => {
    it("列表查询拒收超出范围的页大小与没声明的参数，接受合法组合", () => {
        expect(Value.Check(CatalogListQuery, {q: "笔记", category: "writing", tag: "fantasy", sort: "updated", page: "2", pageSize: "48"})).toBe(true);
        for (const query of [{pageSize: "49"}, {pageSize: "0"}, {page: "0"}, {sort: "downloads"}, {_: "1"}]) expect(Value.Check(CatalogListQuery, query)).toBe(false);
    });

    it("精选整表替换拒收 5 项与多余的字段；公开响应拒收没声明的键（账号、内部备注混进来过不了校验）", () => {
        const item = {pluginId: "acme.notes"};
        expect(Value.Check(ReplaceFeaturedRequest, {revision: 0, items: [item, item, item, item]})).toBe(true);
        expect(Value.Check(ReplaceFeaturedRequest, {revision: 0, items: [item, item, item, item, item]})).toBe(false);
        expect(Value.Check(ReplaceFeaturedRequest, {revision: 0, items: [{...item, extra: 1}]})).toBe(false);
        expect(Value.Check(CatalogBan, {versions: "*", reason: "bad", at: "2026-12-01T00:00:00.000Z"})).toBe(true);
        expect(Value.Check(CatalogBan, {versions: "*", reason: "bad", at: "2026-12-01T00:00:00.000Z", note: "内部备注"})).toBe(false);
    });

    it("目录路径函数编码入参", () => {
        expect(MARKET_PATHS.catalogPlugin("a/b")).toBe("/catalog/plugins/a%2Fb");
        expect(MARKET_PATHS.catalogPublisher("x?y")).toBe("/catalog/publishers/x%3Fy");
    });
});
