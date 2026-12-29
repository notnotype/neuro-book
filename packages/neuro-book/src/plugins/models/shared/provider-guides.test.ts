/**
 * 拿密钥的资料（provider-guides.json，docs/specs/models/connect.md 输出 14）：改一家只改那份文件；不认识的键、不是 https 的网址、
 * 有网址却没写核实依据、写了不存在的模板或模型，在这里失败。
 */

import {describe, expect, it} from "bun:test";

import {chatModels} from "@notnotype/nb-harness/models";
import {listTemplates} from "@notnotype/nb-models/core";
import {Value} from "typebox/value";

import data from "./provider-guides.json";
import {PROVIDER_GUIDES, ProviderGuideSchema} from "./provider-guides";
import {isSiliconFlowEndpoint, isSiliconFlowProModel, orderSiliconFlowModels} from "./siliconflow";

describe("拿密钥的资料（输出 14）", () => {
    it("每一条都合格：键都认识、网址都是 https、有网址就写了核实的日期与依据", () => {
        for (const [id, raw] of Object.entries(data as Record<string, unknown>)) expect(Value.Check(ProviderGuideSchema, raw), id).toBe(true);
        for (const [id, guide] of Object.entries(PROVIDER_GUIDES)) {
            const urls = [guide.keyUrl, guide.keyUrlGlobal, guide.topUpUrl].filter((url) => url !== undefined);
            if (urls.length > 0) expect(guide.checked, id).toBeDefined();
        }
        expect(Value.Check(ProviderGuideSchema, {name: "x", aliases: [], keyUrl: "http://example.com"})).toBe(false);
        expect(Value.Check(ProviderGuideSchema, {name: "x", aliases: [], unknown: 1})).toBe(false);
    });

    it("每一条对得上一个模板，偏好的模型都在这家的打包目录里（动态模板无打包行时跳过目录校对；硅基流动偏好不含 Pro/）（输出 8）", () => {
        const templates = new Map(listTemplates().map((template) => [template.id, template]));
        for (const [id, guide] of Object.entries(PROVIDER_GUIDES)) {
            const template = templates.get(id);
            expect(template, id).toBeDefined();
            const known = new Set(chatModels(id).map((model) => model.id));
            if (known.size > 0) {
                for (const model of guide.prefer ?? []) expect(known.has(model), `${id}/${model}`).toBe(true);
            }
            if (id === "siliconflow") {
                expect((guide.prefer ?? []).length).toBeGreaterThan(0);
                for (const model of guide.prefer ?? []) expect(model.toLowerCase().startsWith("pro/"), `${id}/${model}`).toBe(false);
            }
        }
    });

    it("硅基流动识别与 Pro/ 排序辅助：非空地址优先按 hostname 判定，空地址回退模板，Pro/ 仅扣充值余额排在后面", () => {
        expect(isSiliconFlowEndpoint("siliconflow", null)).toBe(true);
        expect(isSiliconFlowEndpoint("siliconflow", "")).toBe(true);
        expect(isSiliconFlowEndpoint("siliconflow", "https://api.siliconflow.cn/v1")).toBe(true);
        expect(isSiliconFlowEndpoint("siliconflow", "https://api.siliconflow.cn./v1")).toBe(true);
        // 基于硅基流动模板覆写成国际站或第三方中转地址时，不误判为中国站。
        expect(isSiliconFlowEndpoint("siliconflow", "https://api.siliconflow.com/v1")).toBe(false);
        expect(isSiliconFlowEndpoint("siliconflow", "https://relay.example.com/v1")).toBe(false);
        expect(isSiliconFlowEndpoint("blank-openai", "https://api.siliconflow.cn/v1")).toBe(true);
        expect(isSiliconFlowEndpoint("blank-openai", "https://api.openai.com/v1")).toBe(false);
        expect(isSiliconFlowProModel("Pro/deepseek-ai/DeepSeek-V3")).toBe(true);
        expect(isSiliconFlowProModel("pro/Qwen/Qwen3-32B")).toBe(true);
        expect(isSiliconFlowProModel("deepseek-ai/DeepSeek-V3")).toBe(false);

        const sample = [
            {id: "Pro/deepseek-ai/DeepSeek-V3"},
            {id: "deepseek-ai/DeepSeek-V3"},
            {id: "Pro/Qwen/Qwen3-32B"},
            {id: "Qwen/Qwen3-32B"},
        ];
        expect(orderSiliconFlowModels(sample, true).map((item) => item.id)).toEqual([
            "deepseek-ai/DeepSeek-V3",
            "Qwen/Qwen3-32B",
            "Pro/deepseek-ai/DeepSeek-V3",
            "Pro/Qwen/Qwen3-32B",
        ]);
        expect(orderSiliconFlowModels(sample, false)).toEqual(sample);
    });
});
