/**
 * 发往 OpenRouter 的应用归属请求头的取值（docs/specs/models/service.md 输出 27）：按地址的主机判断，开关关时不发；
 * 开关缺省开。头进请求、用户同名头的优先由 nb-models 的核心测试核对。
 */

import {describe, expect, it} from "bun:test";

import {modelsSettings} from "../shared/settings";
import {openRouterAttribution} from "./attribution";

const THREE = {"HTTP-Referer": "https://neurobook.net", "X-OpenRouter-Title": "NeuroBook", "X-OpenRouter-Categories": "creative-writing"};

describe("OpenRouter 归属请求头的取值（输出 27）", () => {
    it("开关开、地址是 openrouter.ai 或它的子域名：交回三条头，不含可见性头", () => {
        for (const address of ["https://openrouter.ai/api/v1", "https://OpenRouter.ai/api/v1", "https://eu.openrouter.ai/api/v1", "https://openrouter.ai:443/api/v1"]) {
            expect(openRouterAttribution(true, address)).toEqual(THREE);
        }
        expect("X-OpenRouter-App-Visibility" in openRouterAttribution(true, "https://openrouter.ai/api/v1")).toBe(false);
    });

    it("别的主机交回空：中转站、名字里带 openrouter.ai 的别家、本机、写不成地址的", () => {
        for (const address of ["https://api.openai.com/v1", "https://relay.example.com/openrouter.ai/api/v1", "https://notopenrouter.ai/v1", "https://openrouter.ai.evil.example/v1", "http://127.0.0.1:8080/v1", "not a url"]) {
            expect(openRouterAttribution(true, address)).toEqual({});
        }
    });

    it("开关关：OpenRouter 的地址也交回空；开关缺省开", () => {
        expect(openRouterAttribution(false, "https://openrouter.ai/api/v1")).toEqual({});
        expect(modelsSettings.settings.openRouterAttribution.declaration.default).toBe(true);
    });
});
