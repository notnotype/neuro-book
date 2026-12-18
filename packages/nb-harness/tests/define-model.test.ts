/**
 * defineModel 的配置（docs/specs/harness/models.md “宿主侧的模型与目录（根入口）”的模型）：宿主给自定义端点的值原样生效。
 */

import {describe, expect, test} from "bun:test";
import {defineModel} from "../src";

describe("defineModel", () => {
    test("宿主显式给的单价与上限不被目录修正覆盖（即使 provider 与 id 和目录里的模型同名）", () => {
        process.env.NB_HARNESS_TEST_KEY = "k";
        const {model, priceKnown} = defineModel({
            provider: "deepseek",
            api: "openai-completions",
            baseUrl: "http://127.0.0.1:9/v1",
            id: "deepseek-flash",
            apiKeyEnv: "NB_HARNESS_TEST_KEY",
            contextWindow: 10000,
            maxTokens: 100,
            price: {input: 7, output: 11, currency: "USD"},
        });
        expect(priceKnown).toBe(true);
        expect(model).toMatchObject({contextWindow: 10000, maxTokens: 100, cost: {input: 7, output: 11, cacheRead: 0, cacheWrite: 0}});
        expect(model.cost).not.toHaveProperty("timeBased");
    });
});
