import {describe, expect, test} from "bun:test";

import type {ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";

import {callModel, failureOf, type Resolved} from "./model-call";

const USAGE = {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: null, complete: true};
const OK_RESPONSE: ModelResponse = {content: [{kind: "text", text: "你好"}], toolCalls: [], stopReason: "stop", usage: USAGE, model: "google-ai/gemini-4-neon"};

describe("roleplay callModel 与失败摘要", () => {
    test("透传角色的 defaultEffort 与 off 关闭思考", async () => {
        const requests: ModelRequest[] = [];
        const model: Resolved = {
            ok: true,
            role: "main",
            defaultEffort: "high",
            info: {
                id: "google-ai/gemini-4-neon",
                contextWindow: 1_000_000,
                maxOutput: 65_536,
                capabilities: {vision: true, thinking: true},
                efforts: ["low", "medium", "high"],
                reasoning: {kind: "levels", levels: ["low", "medium", "high"], off: "none", unset: "low", verified: true},
            },
            call: async (request) => {
                requests.push(request);
                return OK_RESPONSE;
            },
        };
        await callModel(model, {system: "系统", messages: [{role: "user", text: "开场"}], cacheKey: "nb:rp:host:g1:0", signal: new AbortController().signal});
        expect(requests[0]!.effort).toBe("high");
        expect(requests[0]!.params.disableReasoning).toBeUndefined();

        const offModel: Resolved = {
            ...model,
            defaultEffort: "off",
            info: {
                ...model.info,
                id: "google-ai/gemini-2.5-flash",
                reasoning: {kind: "levels", levels: ["minimal", "low", "medium", "high"], off: "disable", unset: "off", verified: true},
            },
        };
        await callModel(offModel, {system: "系统", messages: [{role: "user", text: "开场"}], cacheKey: "nb:rp:host:g1:0", signal: new AbortController().signal});
        expect(requests[1]!.effort).toBeUndefined();
        expect(requests[1]!.params.disableReasoning).toBe(true);
    });

    test("failureOf 脱敏凭据后交出短说明", () => {
        const failed = failureOf({
            ...OK_RESPONSE,
            stopReason: "error",
            error: {kind: "provider", status: 400, message: "bad thinkingConfig; Authorization: Bearer top-secret-token x-goog-api-key: AIzaSyRoleplaySecret12345"},
        });
        expect(failed.code).toBe("provider");
        expect(failed.detail).toContain("bad thinkingConfig");
        expect(failed.detail).not.toContain("top-secret-token");
        expect(failed.detail).not.toContain("AIzaSyRoleplaySecret12345");
    });
});
