/**
 * 订阅通道的请求体规则（docs/specs/models/service.md 输出 33）。走完整请求的用例在 nb-models 的 chatgpt.test.ts；这里补上那边的模型
 * 碰不到的分支：pi-ai 对推理模型把系统提示发成 `developer` 角色。
 */

import {describe, expect, it} from "bun:test";

import {sanitizeChatgptPayload} from "./chatgpt";

describe("sanitizeChatgptPayload", () => {
    it("system 与 developer 角色的消息都并进 instructions，按出现的先后接在原有说明之后", () => {
        const payload: Record<string, unknown> = {
            instructions: "原有说明",
            temperature: 0.3,
            store: true,
            input: [
                {role: "developer", content: "你是写作助手"},
                {role: "user", content: [{type: "input_text", text: "你好"}]},
                {role: "system", content: [{type: "input_text", text: "用中文"}]},
            ],
        };
        sanitizeChatgptPayload(payload);
        expect(payload).toEqual({
            instructions: "原有说明\n\n你是写作助手\n\n用中文",
            store: false,
            stream: true,
            input: [{role: "user", content: [{type: "input_text", text: "你好"}]}],
        });
    });

    it("带 previous_response_id 的请求不发：去掉它会丢上下文", () => {
        expect(() => sanitizeChatgptPayload({previous_response_id: "resp_1", input: []})).toThrow("previous_response_id");
    });
});
