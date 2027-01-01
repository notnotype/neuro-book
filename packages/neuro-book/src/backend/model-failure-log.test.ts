import {describe, expect, test} from "bun:test";

import {modelFailureLogFields, sanitizeErrorSummary} from "./model-failure-log";

describe("后台模型失败摘要脱敏", () => {
    test("提取 HTTP status、错误码与精简摘要，并剥离 API Key、Token 与认证头", () => {
        const fields = modelFailureLogFields({
            kind: "provider",
            status: 400,
            code: "invalid_argument",
            retryable: false,
            message: [
                "HTTP 400 INVALID_ARGUMENT: thinkingLevel MINIMAL is not supported for gemini-4-neon;",
                "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secretPayload.sig",
                "x-goog-api-key: AIzaSyDummySecretValue1234567890",
                "x-api-key=sk-proj-secretKeyValue987654",
                "url=https://user:pass123@generativelanguage.googleapis.com/v1beta/models/gemini-4-neon?key=AIzaSyQuerySecret999",
            ].join("\n"),
        });

        expect(fields.kind).toBe("provider");
        expect(fields.status).toBe(400);
        expect(fields.code).toBe("invalid_argument");
        expect(fields.retryable).toBe(false);
        expect(fields.summary).toContain("thinkingLevel MINIMAL is not supported for gemini-4-neon");
        expect(fields.summary).not.toContain("eyJhbGciOiJIUzI1NiJ9");
        expect(fields.summary).not.toContain("AIzaSyDummySecretValue1234567890");
        expect(fields.summary).not.toContain("sk-proj-secretKeyValue987654");
        expect(fields.summary).not.toContain("pass123");
        expect(fields.summary).not.toContain("AIzaSyQuerySecret999");
        expect(fields.summary).not.toContain("\n");
    });

    test("超长错误正文按上限截断", () => {
        const long = "invalid request ".repeat(40);
        const summary = sanitizeErrorSummary(long, 60);
        expect(summary.length).toBe(61);
        expect(summary.endsWith("…")).toBe(true);
    });
});
