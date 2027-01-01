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

    test("独立混合大小写 sk- 密钥（无 x-api-key 前缀）全部脱敏", () => {
        const samples = [
            "upstream rejected sk-proj-SecretKeyValue987654XYZ immediately",
            "anthropic key sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz invalid",
            "legacy key sk-AbC123DeF456 expired",
        ];
        for (const sample of samples) {
            const summary = sanitizeErrorSummary(sample);
            expect(summary).toContain("[REDACTED]");
            expect(summary).not.toContain("SecretKeyValue987654XYZ");
            expect(summary).not.toContain("AbCdEfGhIjKlMnOpQrStUvWxYz");
            expect(summary).not.toContain("AbC123DeF456");
            expect(summary).not.toMatch(/sk-[0-9A-Za-z_-]{4,}/u);
        }
    });

    test("引号包裹的 Authorization Bearer/Basic 值完整脱敏", () => {
        const doubleQuoted = sanitizeErrorSummary('upstream echoed Authorization: "Bearer myQuotedSecretToken123" in 400');
        expect(doubleQuoted).toContain("Authorization: \"[REDACTED]\"");
        expect(doubleQuoted).not.toContain("myQuotedSecretToken123");

        const singleQuoted = sanitizeErrorSummary("upstream echoed Authorization: 'Basic cHJveHk6c2VjcmV0UGFzcw==' in 401");
        expect(singleQuoted).toContain("Authorization: '[REDACTED]'");
        expect(singleQuoted).not.toContain("cHJveHk6c2VjcmV0UGFzcw==");
    });

    test("JSON 对象形式的 Authorization 与凭据字段完整脱敏", () => {
        const rawJson = sanitizeErrorSummary('headers={"Authorization": "myRawSecretToken123", "authorization": "Token secret456", "x-api-key": "RawKeyABC999"}');
        expect(rawJson).not.toContain("myRawSecretToken123");
        expect(rawJson).not.toContain("secret456");
        expect(rawJson).not.toContain("RawKeyABC999");
        expect(rawJson).toContain('"Authorization": "[REDACTED]"');
        expect(rawJson).toContain('"authorization": "[REDACTED]"');
        expect(rawJson).toContain('"x-api-key": "[REDACTED]"');
    });

    test("Authorization 的 Token / ApiKey / Api-Key / Key 等非 Bearer 方案完整脱敏", () => {
        const summary = sanitizeErrorSummary(
            "failed: Authorization: Token myTokenSchemeSecret123; Authorization: ApiKey myApiKeySchemeSecret123; Authorization: Api-Key myHyphenKeySecret456; Proxy-Authorization: Key myProxyKeySecret789",
        );
        expect(summary).not.toContain("myTokenSchemeSecret123");
        expect(summary).not.toContain("myApiKeySchemeSecret123");
        expect(summary).not.toContain("myHyphenKeySecret456");
        expect(summary).not.toContain("myProxyKeySecret789");
        expect(summary).toContain("Authorization: [REDACTED]");
        expect(summary).toContain("Proxy-Authorization: [REDACTED]");
    });

    test("超长错误正文按上限截断", () => {
        const long = "invalid request ".repeat(40);
        const summary = sanitizeErrorSummary(long, 60);
        expect(summary.length).toBe(61);
        expect(summary.endsWith("…")).toBe(true);
    });
});
