import {describe, expect, it} from "bun:test";
import {NOVELS_ERROR_CODES} from "@notnotype/nb-site-novels-contract/constants";

import zhCN from "../src/locales/zh-CN.json";

describe("nb-site-novels-web 文案目录守卫", () => {
    it("errors 字段精确覆盖全部 NOVELS_ERROR_CODES", () => {
        const catalogCodes = Object.keys(zhCN.errors).sort();
        const contractCodes = [...NOVELS_ERROR_CODES].sort();
        expect(catalogCodes).toEqual(contractCodes);
    });
});
