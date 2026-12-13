import {describe, expect, it} from "bun:test";
import {MARKET_ERROR_STATUS} from "@notnotype/nb-site-market-contract/constants";

import zhCN from "../src/locales/zh-CN.json";

describe("nb-site-market-web 文案目录守卫", () => {
    it("errors 字段精确覆盖全部 MARKET_ERROR_STATUS 的码", () => {
        expect(Object.keys(zhCN.errors).sort()).toEqual(Object.keys(MARKET_ERROR_STATUS).sort());
    });
});
