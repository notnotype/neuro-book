/**
 * 输出 30：各家“没有这个模型”与“地址不对”的原文（本机假端点照各家的形状回，经 pi-ai 归一后的文字，w00066 t16 实测）。
 */

import {describe, expect, test} from "bun:test";

import {missingOf} from "./model-missing";

describe("没有这个模型与地址不对（service.md 输出 30）", () => {
    test.each([
        ["OpenAI", 404, "404 The model `gpt-9` does not exist or you do not have access to it. (type=invalid_request_error param=model_not_found)"],
        ["DeepSeek", 400, "400 Model Not Exist"],
        ["Ollama", 404, "404 model \"x\" not found, try pulling it first"],
        ["Anthropic", 404, "404 {\"type\":\"error\",\"error\":{\"type\":\"not_found_error\",\"message\":\"model: claude-9\"}}"],
        ["Gemini", 404, "Google API error (404): models/gemini-9 is not found for API version v1beta, or is not supported for generateContent."],
    ])("%s 说没有这个模型", (_name, status, message) => {
        expect(missingOf({status, message})).toBe("model-not-found");
        // pi-ai 有时不给结构化的状态码，原文开头的也认。
        expect(missingOf({message})).toBe("model-not-found");
    });

    test.each([
        ["路径不对", 404, "404 Not Found: /v1/chat/completions"],
        ["随便一句", 404, "404 nope"],
        ["没有正文", 404, "404 status code (no body)"],
        ["HTML 页面带请求路径", 404, "404 <html><body>Cannot POST /v1beta/models/x:streamGenerateContent — not found</body></html>"],
        ["方法不对", 405, "405 Method Not Allowed"],
    ])("%s 是地址不对", (_name, status, message) => {
        expect(missingOf({status, message})).toBe("not-found");
    });

    test("别的状态码与认不出的 400 不下结论", () => {
        expect(missingOf({status: 400, message: "400 invalid request body"})).toBeNull();
        expect(missingOf({status: 500, message: "500 model x not found"})).toBeNull();
        expect(missingOf({message: "socket closed"})).toBeNull();
    });
});
