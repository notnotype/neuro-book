import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {ApproveVersionsRequest, CreateBanRequest, MARKET_LIMITS, MARKET_PATHS, RegisterPluginRequest} from "./index";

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
