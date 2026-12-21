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

    it("每一条对得上一个模板，偏好的模型都在这家的打包目录里（输出 8）", () => {
        const templates = new Set(listTemplates().map((template) => template.id));
        for (const [id, guide] of Object.entries(PROVIDER_GUIDES)) {
            expect(templates.has(id), id).toBe(true);
            const known = new Set(chatModels(id).map((model) => model.id));
            for (const model of guide.prefer ?? []) expect(known.has(model), `${id}/${model}`).toBe(true);
        }
    });
});
