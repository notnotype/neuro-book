import {describe, expect, it} from "bun:test";

import {modelErrorText} from "./cause";
import {agentRef} from "./text";

describe("modelErrorText", () => {
    it("模型出错的类别各对应一句话，认不出的类别按 local 写", () => {
        expect(modelErrorText("rate_limit")).toEqual(agentRef("harness.error.rateLimit"));
        expect(modelErrorText("context_overflow")).toEqual(agentRef("harness.error.contextOverflow"));
        expect(modelErrorText("auth")).toEqual(agentRef("harness.error.auth"));
        expect(modelErrorText("没见过的类别")).toEqual(agentRef("harness.error.local"));
        // 原型链上的名字不算类别（不能用 `in` 判断，它会命中 toString）
        expect(modelErrorText("toString")).toEqual(agentRef("harness.error.local"));
    });
});
