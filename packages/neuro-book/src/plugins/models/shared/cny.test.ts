/**
 * 价钱折成人民币（cny.ts，docs/specs/models/connect.md 输出 15）：美元每百万 × 字数 × 7。
 */

import {describe, expect, it} from "bun:test";

import {cnyOf, modelCost} from "./cny";

describe("人民币估价（输出 15）", () => {
    it("读 10 万字 = 输入单价 × 0.1 × 7，写 1 万字 = 输出单价 × 0.01 × 7；不到 1 元到分，1 元以上到角", () => {
        // DeepSeek V4 Flash：输入 0.3、输出 1.2 美元每百万。
        expect(modelCost([0.3, 1.2, 0.006, 0])).toEqual({read: {kind: "amount", yuan: 0.21}, write: {kind: "amount", yuan: 0.08}});
        expect(modelCost([3, 15, 0.3, 3.75])).toEqual({read: {kind: "amount", yuan: 2.1}, write: {kind: "amount", yuan: 1.1}});
    });

    it("不到 1 分、没有单价、本机、套餐各有说法", () => {
        expect(cnyOf(0.01, 100_000)).toEqual({kind: "below-cent"});
        expect(modelCost(null)).toEqual({read: {kind: "none"}, write: {kind: "none"}});
        expect(modelCost([0.3, 1.2, 0, 0], {local: true}).read).toEqual({kind: "free"});
        expect(modelCost([0.3, 1.2, 0, 0], {plan: true}).write).toEqual({kind: "plan"});
    });
});
