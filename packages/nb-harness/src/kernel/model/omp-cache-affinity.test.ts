/**
 * 提示词缓存键与会话亲和零网络线协议测试（docs/specs/harness/models.md 输出 23）。
 * 全部走真实 `ompCall` / `buildResolution` 与真实 `@oh-my-pi/pi-ai` 线协议构建，只通过 `send` 钩子在纯内存拦截请求与回放 SSE，
 * 不访问任何网络、服务或凭据库。
 */

import {describe, expect, test} from "bun:test";
import type {ProviderSessionState} from "@oh-my-pi/pi-ai";
import {getBundledModel, getBundledModels, type Model} from "@oh-my-pi/pi-catalog";
import type {ModelRequest, ToolDeclaration} from "../api/index.js";
import {buildResolution, CHATGPT_API_BASE, NEUTRAL_PROVIDER, type ProviderTarget} from "../../models/index.js";
import {createProviderSessionStateStore, ompCall} from "./omp.js";
import {normalizeModelCompat} from "./compat.js";

interface CapturedWire {
    readonly url: string;
    readonly headers: Headers;
    readonly body: Record<string, unknown>;
}

const FIXED_ORIGIN = {kind: "fixed", by: "kernel"} as const;
const text = (value: string) => ({kind: "text" as const, text: value, origin: FIXED_ORIGIN});
const searchTool: ToolDeclaration = {
    id: "story.search",
    description: "检索章节",
    parameters: {type: "object", properties: {q: {type: "string"}}, required: ["q"]},
    provider: "story",
    version: "1",
    finish: false,
    concurrency: "shared",
    strict: false,
    effect: "read",
};

function makeRequest(patch: Partial<ModelRequest> = {}): ModelRequest {
    return {
        purpose: "turn",
        model: "test/m",
        params: {},
        headers: {},
        system: [text("你是写作助手。")],
        messages: [{role: "user", content: [text("你好")]}],
        tools: [],
        ...patch,
    };
}

function responsesSse(options: {
    readonly id: string;
    readonly model: string;
    readonly text?: string;
    readonly toolCall?: {readonly id: string; readonly callId: string; readonly name: string; readonly args: string};
}): string {
    const event = (name: string, payload: object) => `event: ${name}\ndata: ${JSON.stringify({type: name, ...payload})}\n\n`;
    const started = {id: options.id, object: "response", created_at: 0, status: "in_progress", model: options.model, output: []};
    if (options.toolCall !== undefined) {
        const item = {
            id: options.toolCall.id,
            type: "function_call",
            status: "completed",
            call_id: options.toolCall.callId,
            name: options.toolCall.name,
            arguments: options.toolCall.args,
        };
        return [
            event("response.created", {sequence_number: 0, response: started}),
            event("response.output_item.added", {sequence_number: 1, output_index: 0, item: {...item, status: "in_progress", arguments: ""}}),
            event("response.function_call_arguments.delta", {sequence_number: 2, item_id: item.id, output_index: 0, delta: item.arguments}),
            event("response.output_item.done", {sequence_number: 3, output_index: 0, item}),
            event("response.completed", {sequence_number: 4, response: {...started, status: "completed", output: [item], usage: {input_tokens: 10, output_tokens: 4, total_tokens: 14}}}),
        ].join("");
    }
    const replyText = options.text ?? "好";
    const item = {id: `msg_${options.id}`, type: "message", status: "completed", role: "assistant", content: [{type: "output_text", text: replyText, annotations: []}]};
    return [
        event("response.created", {sequence_number: 0, response: started}),
        event("response.output_item.added", {sequence_number: 1, output_index: 0, item: {...item, status: "in_progress", content: []}}),
        event("response.content_part.added", {sequence_number: 2, item_id: item.id, output_index: 0, content_index: 0, part: {type: "output_text", text: "", annotations: []}}),
        event("response.output_text.delta", {sequence_number: 3, item_id: item.id, output_index: 0, content_index: 0, delta: replyText}),
        event("response.output_item.done", {sequence_number: 4, output_index: 0, item}),
        event("response.completed", {sequence_number: 5, response: {...started, status: "completed", output: [item], usage: {input_tokens: 10, output_tokens: 2, total_tokens: 12}}}),
    ].join("");
}

function completionsSse(replyText = "好"): string {
    const chunk = (body: object) => `data: ${JSON.stringify({id: "chatcmpl_1", object: "chat.completion.chunk", created: 0, model: "m", ...body})}\n\n`;
    return chunk({choices: [{index: 0, delta: {role: "assistant", content: replyText}, finish_reason: null}]})
        + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]})
        + chunk({choices: [], usage: {prompt_tokens: 10, completion_tokens: 2, total_tokens: 12}})
        + "data: [DONE]\n\n";
}

function antigravitySse(responseId: string, replyText = "好"): string {
    return `data: ${JSON.stringify({
        response: {
            responseId,
            candidates: [{content: {role: "model", parts: [{text: replyText}]}, finishReason: "STOP"}],
            usageMetadata: {promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12},
        },
    })}\n\n`;
}

function fakeCodexJwt(accountId: string): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${encode({alg: "none", typ: "JWT"})}.${encode({"https://api.openai.com/auth": {chatgpt_account_id: accountId}})}.sig`;
}

function decodeBody(body: unknown, headers: Headers): string {
    if (body === null || body === undefined) return "";
    if (typeof body === "string") return body;
    if (ArrayBuffer.isView(body)) {
        const bytes = new Uint8Array(body.byteLength);
        bytes.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
        const encoding = headers.get("content-encoding")?.toLowerCase();
        const decoded = encoding === "zstd" ? Bun.zstdDecompressSync(bytes) : encoding === "gzip" ? Bun.gunzipSync(bytes) : bytes;
        return new TextDecoder().decode(decoded);
    }
    return "";
}

function createWireCapture(responder: (captured: CapturedWire, index: number) => Response): {readonly sent: CapturedWire[]; readonly send: typeof fetch} {
    const sent: CapturedWire[] = [];
    const send = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const headers = new Headers(input instanceof Request ? input.headers : undefined);
        if (init?.headers !== undefined) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        const rawBody = init?.body !== undefined ? decodeBody(init.body, headers) : input instanceof Request ? await input.text() : "";
        const body = rawBody === "" ? {} : (JSON.parse(rawBody) as Record<string, unknown>);
        const captured: CapturedWire = {url, headers, body};
        const index = sent.length;
        sent.push(captured);
        return responder(captured, index);
    }) as typeof fetch;
    return {sent, send};
}

describe("P0-A / P0-B 缓存键与会话亲和线协议稳定性", () => {
    test("1. openai-codex-responses：同会话连续两步会话头与窗口头完全一致，且准确回传 x-codex-turn-state", async () => {
        const rawModel = getBundledModels("openai-codex" as never)[0] as Model | undefined;
        if (rawModel === undefined) throw new Error("bundled catalog has no openai-codex model");
        // 测试纯内存 HTTP/SSE 捕获，关闭 WebSocket 优先。
        const model = {...rawModel, preferWebsockets: false} as Model;
        const sessionStates = createProviderSessionStateStore(8);
        const {sent, send} = createWireCapture((_captured, index) => {
            if (index === 0) {
                return new Response(
                    responsesSse({id: "resp_codex_1", model: model.id, toolCall: {id: "fc_1", callId: "call_1", name: "story__search", args: '{"q":"星璃"}'}}),
                    {headers: {"content-type": "text/event-stream", "x-codex-turn-state": "turn-state-sticky-001"}},
                );
            }
            return new Response(responsesSse({id: `resp_codex_${String(index + 1)}`, model: model.id, text: "已找到"}), {
                headers: {"content-type": "text/event-stream"},
            });
        });

        const call = ompCall({
            model,
            apiKey: () => fakeCodexJwt("acct-codex-test"),
            priceKnown: false,
            transport: {maxHttpAttempts: 1},
            send,
            sessionStates,
        });

        const first = await call(makeRequest({tools: [searchTool]}), new AbortController().signal, () => undefined, {session: "sess-codex-1"});
        expect(first.stopReason).toBe("tool");
        expect(first.toolCalls).toHaveLength(1);

        // 同轮续传（assistant 工具调用 + tool 结果）：Codex 的 x-codex-turn-state 应在同轮内准确回传。
        const second = await call(
            makeRequest({
                tools: [searchTool],
                messages: [
                    {role: "user", content: [text("找星璃")]},
                    {role: "assistant", content: first.content.map((block) => ({...block, origin: FIXED_ORIGIN})), toolCalls: first.toolCalls, model: `${model.provider}/${model.id}`},
                    {role: "tool", callId: first.toolCalls[0]!.id, content: [text("第 1 章")]},
                ],
            }),
            new AbortController().signal,
            () => undefined,
            {session: "sess-codex-1"},
        );
        expect(second.stopReason).toBe("stop");
        expect(sent).toHaveLength(2);

        const [wire1, wire2] = sent as [CapturedWire, CapturedWire];
        for (const header of ["session_id", "conversation_id", "session-id", "thread-id", "x-codex-window-id"]) {
            const firstValue = wire1.headers.get(header);
            expect(firstValue).toBeTruthy();
            expect(wire2.headers.get(header)).toBe(firstValue);
        }
        expect(wire1.headers.get("session_id")).toBe("sess-codex-1");
        expect(wire1.headers.get("conversation_id")).toBe("sess-codex-1");
        expect(wire1.headers.get("x-codex-turn-state")).toBeNull();
        expect(wire2.headers.get("x-codex-turn-state")).toBe("turn-state-sticky-001");
        expect(wire1.body.prompt_cache_key).toBe("sess-codex-1");
        expect(wire2.body.prompt_cache_key).toBe("sess-codex-1");

        // 换会话后状态完全隔离：拿到新会话 id 且不泄露上一会话的 x-codex-turn-state。
        const other = await call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-codex-2"});
        expect(other.stopReason).toBe("stop");
        const wire3 = sent[2]!;
        expect(wire3.headers.get("session_id")).toBe("sess-codex-2");
        expect(wire3.headers.get("thread-id")).not.toBe(wire1.headers.get("thread-id"));
        expect(wire3.headers.get("x-codex-turn-state")).toBeNull();
    });

    test("2. openai / openai-responses（含官方地址 login: chatgpt）：同会话 session_id / x-client-request-id 一致，且 login: chatgpt 绝不发 previous_response_id", async () => {
        const openaiModel = getBundledModel("openai", "gpt-5.4") as Model | undefined;
        if (openaiModel === undefined) throw new Error("bundled catalog has no openai/gpt-5.4");
        const sessionStates = createProviderSessionStateStore(8);
        const apiCapture = createWireCapture((_captured, index) => new Response(responsesSse({id: `resp_api_${String(index + 1)}`, model: "gpt-5.4", text: `答${String(index + 1)}`}), {
            headers: {"content-type": "text/event-stream"},
        }));

        const apiCall = ompCall({
            model: openaiModel,
            apiKey: () => "sk-fake-openai-key-123456",
            priceKnown: true,
            transport: {maxHttpAttempts: 1},
            send: apiCapture.send,
            sessionStates,
        });
        expect((await apiCall(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-openai-1"})).stopReason).toBe("stop");
        expect((await apiCall(makeRequest({messages: [{role: "user", content: [text("你好")]}, {role: "assistant", content: [text("答1")], model: "openai/gpt-5.4"}, {role: "user", content: [text("继续")]}]}), new AbortController().signal, () => undefined, {session: "sess-openai-1"})).stopReason).toBe("stop");
        expect(apiCapture.sent).toHaveLength(2);
        expect(apiCapture.sent[0]!.headers.get("session_id")).toBe("sess-openai-1");
        expect(apiCapture.sent[1]!.headers.get("session_id")).toBe("sess-openai-1");
        expect(apiCapture.sent[0]!.headers.get("x-client-request-id")).toBe("sess-openai-1");
        expect(apiCapture.sent[1]!.headers.get("x-client-request-id")).toBe("sess-openai-1");
        expect(apiCapture.sent[0]!.body.prompt_cache_key).toBe("sess-openai-1");
        expect(apiCapture.sent[1]!.body.prompt_cache_key).toBe("sess-openai-1");
        // M-1：默认 statefulResponses: false，普通 OpenAI 官方端点不静默开启 store: true / previous_response_id。
        expect(apiCapture.sent[0]!.body.previous_response_id).toBeUndefined();
        expect(apiCapture.sent[1]!.body.previous_response_id).toBeUndefined();
        expect(apiCapture.sent[1]!.body.store).toBe(false);

        // M-1：Anthropic 官方端点同样默认不启用服务端 message-threads，同时保持稳定会话头。
        const anthropicModel = getBundledModel("anthropic", "claude-sonnet-4-6") as Model | undefined;
        if (anthropicModel === undefined) throw new Error("bundled catalog has no anthropic/claude-sonnet-4-6");
        const anthropicCapture = createWireCapture((_captured, index) => {
            const ev = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify({type: name, ...data})}\n\n`;
            const sse = ev("message_start", {message: {id: `msg_ant_${String(index + 1)}`, type: "message", role: "assistant", content: [], model: anthropicModel.id, stop_reason: null, stop_sequence: null, usage: {input_tokens: 10, output_tokens: 0}}})
                + ev("content_block_start", {index: 0, content_block: {type: "text", text: ""}})
                + ev("content_block_delta", {index: 0, delta: {type: "text_delta", text: "好"}})
                + ev("content_block_stop", {index: 0})
                + ev("message_delta", {delta: {stop_reason: "end_turn", stop_sequence: null}, usage: {output_tokens: 2}})
                + ev("message_stop", {});
            return new Response(sse, {headers: {"content-type": "text/event-stream"}});
        });
        const anthropicCall = ompCall({
            model: anthropicModel,
            apiKey: () => "sk-ant-fake-key-123456",
            priceKnown: true,
            transport: {maxHttpAttempts: 1},
            send: anthropicCapture.send,
            sessionStates,
        });
        expect((await anthropicCall(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-ant-1"})).stopReason).toBe("stop");
        expect((await anthropicCall(makeRequest({messages: [{role: "user", content: [text("你好")]}, {role: "assistant", content: [text("好")], model: "anthropic/claude-sonnet-4-6"}, {role: "user", content: [text("继续")]}]}), new AbortController().signal, () => undefined, {session: "sess-ant-1"})).stopReason).toBe("stop");
        expect(anthropicCapture.sent).toHaveLength(2);
        expect(anthropicCapture.sent[0]!.headers.get("x-claude-code-session-id")).toBe("sess-ant-1");
        expect(anthropicCapture.sent[1]!.headers.get("x-claude-code-session-id")).toBe("sess-ant-1");
        expect(anthropicCapture.sent[0]!.body.thread).toBeUndefined();
        expect(anthropicCapture.sent[1]!.body.thread).toBeUndefined();

        // ChatGPT 订阅通道：走真实 officialEndpoint (https://api.openai.com/v1) 的 buildResolution，连续两步绝不能触发 previous_response_id。
        const chatgptCapture = createWireCapture((_captured, index) => new Response(responsesSse({id: `resp_chatgpt_${String(index + 1)}`, model: "gpt-5.2", text: `订阅答${String(index + 1)}`}), {
            headers: {"content-type": "text/event-stream"},
        }));
        const chatgptProvider: ProviderTarget = {
            id: "chatgpt",
            template: "openai",
            follows: true,
            api: "openai-responses",
            baseUrl: CHATGPT_API_BASE,
            auth: "default",
            login: "chatgpt",
        };
        const built = buildResolution(
            chatgptProvider,
            {id: "gpt-5.2"},
            {stored: () => "sub-identity", env: {}, bearer: async () => "at_fake_chatgpt_token_123456"},
            {send: chatgptCapture.send, transport: () => ({maxHttpAttempts: 1})},
        );
        if (!built.ok) throw new Error(built.code);
        expect((built.model.compat as {officialEndpoint?: boolean} | undefined)?.officialEndpoint).toBe(true);

        const chatSession = "sess-chatgpt-official-1";
        const first = await built.resolution.call(makeRequest({params: {temperature: 0.4, maxTokens: 64}}), new AbortController().signal, () => undefined, {session: chatSession});
        expect(first.stopReason).toBe("stop");
        const second = await built.resolution.call(
            makeRequest({
                params: {temperature: 0.4, maxTokens: 64},
                messages: [
                    {role: "user", content: [text("你好")]},
                    {role: "assistant", content: [text("订阅答1")], model: "chatgpt/gpt-5.2"},
                    {role: "user", content: [text("继续写")]},
                ],
            }),
            new AbortController().signal,
            () => undefined,
            {session: chatSession},
        );
        expect(second.stopReason).toBe("stop");
        expect(chatgptCapture.sent).toHaveLength(2);
        for (const wire of chatgptCapture.sent) {
            expect(wire.headers.get("session_id")).toBe(chatSession);
            expect(wire.headers.get("x-client-request-id")).toBe(chatSession);
            expect(wire.body.prompt_cache_key).toBe(chatSession);
            expect(wire.body.previous_response_id).toBeUndefined();
            expect(wire.body.store).toBe(false);
        }
    });

    test("3. generic-endpoint / openai-responses：补发稳定的 session_id 与 conversation_id 头及 prompt_cache_key，且用户自定义大小写无关同名头优先", async () => {
        const capture = createWireCapture((_captured, index) => new Response(responsesSse({id: `resp_gen_${String(index + 1)}`, model: "gpt-6.3-astra", text: "好"}), {
            headers: {"content-type": "text/event-stream"},
        }));
        const blankProvider: ProviderTarget = {
            id: "relay-codex",
            template: null,
            follows: false,
            api: "openai-responses",
            baseUrl: "https://relay.example.com/v1",
            auth: "default",
        };
        const built = buildResolution(
            blankProvider,
            {id: "gpt-6.3-astra", contextWindow: 256_000, maxOutput: 32_000, reasoning: true},
            {stored: () => "sk-relay-fake-key-123456", env: {}},
            {send: capture.send, transport: () => ({maxHttpAttempts: 1})},
        );
        if (!built.ok) throw new Error(built.code);
        expect(built.model.provider).toBe(NEUTRAL_PROVIDER);

        expect((await built.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-relay-1"})).stopReason).toBe("stop");
        expect((await built.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-relay-1"})).stopReason).toBe("stop");
        expect(capture.sent).toHaveLength(2);
        for (const wire of capture.sent) {
            expect(wire.headers.get("session_id")).toBe("sess-relay-1");
            expect(wire.headers.get("conversation_id")).toBe("sess-relay-1");
            expect(wire.body.prompt_cache_key).toBe("sess-relay-1");
        }

        // 用户在服务商或模型上显式配置大小写无关的同名头时，优先保留用户值、不被覆盖。
        const customBuilt = buildResolution(
            {...blankProvider, headers: {"Session_Id": "custom-session-header"}},
            {id: "gpt-6.3-astra", contextWindow: 256_000, headers: {"CONVERSATION_ID": "custom-conv-header"}},
            {stored: () => "sk-relay-fake-key-123456", env: {}},
            {send: capture.send, transport: () => ({maxHttpAttempts: 1})},
        );
        if (!customBuilt.ok) throw new Error(customBuilt.code);
        expect((await customBuilt.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-relay-1"})).stopReason).toBe("stop");
        const customWire = capture.sent.at(-1)!;
        expect(customWire.headers.get("session_id")).toBe("custom-session-header");
        expect(customWire.headers.get("conversation_id")).toBe("custom-conv-header");
        expect(customWire.body.prompt_cache_key).toBe("sess-relay-1");

        // 仅覆盖其中一个头时，另一个头照常补发。
        const partialBuilt = buildResolution(
            {...blankProvider, headers: {"SESSION_ID": "only-session-custom"}},
            {id: "gpt-6.3-astra", contextWindow: 256_000},
            {stored: () => "sk-relay-fake-key-123456", env: {}},
            {send: capture.send, transport: () => ({maxHttpAttempts: 1})},
        );
        if (!partialBuilt.ok) throw new Error(partialBuilt.code);
        expect((await partialBuilt.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-relay-partial"})).stopReason).toBe("stop");
        const partialWire = capture.sent.at(-1)!;
        expect(partialWire.headers.get("session_id")).toBe("only-session-custom");
        expect(partialWire.headers.get("conversation_id")).toBe("sess-relay-partial");
    });

    test("4. generic-endpoint / openai-completions：GPT-5+ / GPT-6+ / Codex 系列发出稳定 prompt_cache_key，旧模型与非 OpenAI 模型不强发", async () => {
        const capture = createWireCapture(() => new Response(completionsSse(), {headers: {"content-type": "text/event-stream"}}));
        const blankCompletions: ProviderTarget = {
            id: "blank-openai",
            template: null,
            follows: false,
            api: "openai-completions",
            baseUrl: "https://relay.example.com/v1",
            auth: "default",
        };

        for (const modelId of ["gpt-6.3-astra", "gpt-5.4", "gpt-5.3-codex", "gpt-5:free", "openai/gpt-5.4", "codex-mini-latest"]) {
            const built = buildResolution(
                blankCompletions,
                {id: modelId, contextWindow: 256_000},
                {stored: () => "sk-relay-fake-key-123456", env: {}},
                {send: capture.send, transport: () => ({maxHttpAttempts: 1})},
            );
            if (!built.ok) throw new Error(`${modelId}: ${built.code}`);
            expect((built.model.compat as {supportsPromptCacheKey?: boolean} | undefined)?.supportsPromptCacheKey).toBe(true);
            const start = capture.sent.length;
            const session = `sess-comp-${modelId}`;
            expect((await built.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session})).stopReason).toBe("stop");
            expect((await built.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session})).stopReason).toBe("stop");
            expect(capture.sent[start]!.body.prompt_cache_key).toBe(session);
            expect(capture.sent[start + 1]!.body.prompt_cache_key).toBe(session);
            // M-4：非 openai-responses 协议绝不误补 session_id / conversation_id 请求头。
            expect(capture.sent[start]!.headers.get("session_id")).toBeNull();
            expect(capture.sent[start]!.headers.get("conversation_id")).toBeNull();
            expect(capture.sent[start + 1]!.headers.get("session_id")).toBeNull();
            expect(capture.sent[start + 1]!.headers.get("conversation_id")).toBeNull();
        }

        // 安全边界：非 OpenAI 模型、开源权重 gpt-oss 与旧代 GPT-4 兼容端点保持 supportsPromptCacheKey: false。
        for (const safeExcluded of ["qwen3:8b", "gpt-oss-120b", "gpt-4o", "gpt-4.1", "deepseek-chat"]) {
            const built = buildResolution(
                blankCompletions,
                {id: safeExcluded, contextWindow: 32_000},
                {stored: () => "sk-relay-fake-key-123456", env: {}},
                {send: capture.send, transport: () => ({maxHttpAttempts: 1})},
            );
            if (!built.ok) throw new Error(`${safeExcluded}: ${built.code}`);
            expect((built.model.compat as {supportsPromptCacheKey?: boolean} | undefined)?.supportsPromptCacheKey).toBe(false);
            const start = capture.sent.length;
            expect((await built.resolution.call(makeRequest(), new AbortController().signal, () => undefined, {session: `sess-excl-${safeExcluded}`})).stopReason).toBe("stop");
            expect(capture.sent[start]!.body.prompt_cache_key).toBeUndefined();
            expect(capture.sent[start]!.headers.get("session_id")).toBeNull();
            expect(capture.sent[start]!.headers.get("conversation_id")).toBeNull();
            // 无需修正时 normalizeModelCompat 原样返回原对象引用。
            expect(normalizeModelCompat(built.model)).toBe(built.model);
        }
    });

    test("5. google-antigravity（google-gemini-cli）：同会话跨步保持同一 agentId、trajectoryId、cascade_id、lastExecutionId 与 lastGoodEndpoint", async () => {
        const antigravityModel = getBundledModels("google-antigravity" as never)[0] as Model | undefined;
        if (antigravityModel === undefined) throw new Error("bundled catalog has no google-antigravity model");
        const sessionStates = createProviderSessionStateStore(8);
        const generateCalls: CapturedWire[] = [];
        const {send} = createWireCapture((captured) => {
            // pi-ai 首次调 Antigravity 时会先查一次客户端版本（ensureAntigravityVersion），纯内存直接放过。
            if (!captured.url.includes(":streamGenerateContent")) {
                return new Response("", {status: 404});
            }
            generateCalls.push(captured);
            // 第 1 次调 daily 主端点模拟 503 故障，触发 pi-ai 切到 sandbox 端点并记住 lastGoodEndpoint。
            if (captured.url.startsWith("https://daily-cloudcode-pa.googleapis.com/")) {
                return new Response(JSON.stringify({error: {message: "temporary unavailable"}}), {
                    status: 503,
                    headers: {"content-type": "application/json"},
                });
            }
            return new Response(antigravitySse(`exec-ag-${String(generateCalls.length)}`, "收到"), {
                headers: {"content-type": "text/event-stream"},
            });
        });

        const call = ompCall({
            model: antigravityModel,
            apiKey: () => JSON.stringify({token: "ya29.fake-antigravity-token", projectId: "proj-antigravity-test"}),
            priceKnown: false,
            send,
            sessionStates,
        });

        const first = await call(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-ag-1"});
        expect(first.stopReason).toBe("stop");
        // #1：先试 daily (503)，再切 sandbox (200)。
        expect(generateCalls).toHaveLength(2);
        expect(generateCalls[0]!.url).toContain("daily-cloudcode-pa.googleapis.com");
        expect(generateCalls[1]!.url).toContain("daily-cloudcode-pa.sandbox.googleapis.com");

        const second = await call(
            makeRequest({
                messages: [
                    {role: "user", content: [text("你好")]},
                    {role: "assistant", content: [text("收到")], model: `${antigravityModel.provider}/${antigravityModel.id}`},
                    {role: "user", content: [text("继续")]},
                ],
            }),
            new AbortController().signal,
            () => undefined,
            {session: "sess-ag-1"},
        );
        expect(second.stopReason).toBe("stop");
        // #2：直接命中记住的 lastGoodEndpoint（sandbox），不再漂移回 daily，仅发 1 次请求。
        expect(generateCalls).toHaveLength(3);
        expect(generateCalls[2]!.url).toContain("daily-cloudcode-pa.sandbox.googleapis.com");

        const parseEnvelope = (wire: CapturedWire) => {
            const requestId = String(wire.body.requestId);
            const parts = requestId.split("/");
            const req = wire.body.request as {sessionId?: string; labels?: Record<string, string>};
            return {
                agentId: parts[1],
                trajectoryId: parts[3],
                step: Number(parts[4]),
                sessionId: req.sessionId,
                labels: req.labels ?? {},
            };
        };

        const env1 = parseEnvelope(generateCalls[1]!);
        const env2 = parseEnvelope(generateCalls[2]!);
        expect(env1.agentId).toBeTruthy();
        expect(env1.trajectoryId).toBeTruthy();
        expect(env2.agentId).toBe(env1.agentId);
        expect(env2.trajectoryId).toBe(env1.trajectoryId);
        expect(env2.sessionId).toBe(env1.sessionId);
        expect(env2.step).toBeGreaterThan(env1.step);
        expect(env1.labels.cascade_id).toBe(env1.agentId);
        expect(env2.labels.cascade_id).toBe(env1.labels.cascade_id);
        expect(env2.labels.root_cascade_id).toBe(env1.labels.root_cascade_id);
        expect(env2.labels.trajectory_id).toBe(env1.labels.trajectory_id);
        expect(env2.labels.last_execution_id).toBe("exec-ag-2");
        expect(env1.labels.request_id).toBe(`${env1.trajectoryId}-0`);
        expect(env2.labels.request_id).toBe(`${env1.trajectoryId}-1`);
    });

    test("6. LRU 淘汰与在途引用保护（B-1）：淘汰跳过在途会话，release/clear 对在途会话延迟到最后一次 done 后才关闭，且单 entry 抛错不阻断其余清理", async () => {
        const store = createProviderSessionStateStore(2);
        const closed: string[] = [];

        const l1 = store.acquire("s-1");
        l1.states.set("p1", {close: () => void closed.push("s1:p1")});
        l1.done();

        const l2 = store.acquire("s-2");
        l2.states.set("throwing", {close: () => {
            closed.push("s2:throwing");
            throw new Error("socket close boom");
        }});
        l2.states.set("optional", {} as ProviderSessionState);
        l2.states.set("after-throw", {close: () => void closed.push("s2:after-throw")});
        l2.done();

        // 再次租借并归还 s-1，使 s-2 成为最久未用的空闲项。
        const l1Again = store.acquire("s-1");
        expect(l1Again.states).toBe(l1.states);
        l1Again.done();
        expect(store.size).toBe(2);

        // 插入 s-3 触发淘汰 s-2：不抛错，且 throwing 之后的 after-throw 仍被正常关闭。
        const l3 = store.acquire("s-3");
        l3.states.set("p3", {close: () => void closed.push("s3:p3")});
        l3.done();
        expect(store.size).toBe(2);
        expect(closed).toEqual(["s2:throwing", "s2:after-throw"]);
        expect(l2.states.size).toBe(0);

        // 并发在途保护 1：s-1 正在途中（最旧）而 s-3 空闲，插入 s-4 时跳过在途的 s-1、淘汰空闲的 s-3。
        const s1ActiveA = store.acquire("s-1");
        const s1ActiveB = store.acquire("s-1");
        const l4 = store.acquire("s-4");
        l4.states.set("p4", {close: () => void closed.push("s4:p4")});
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3"]);
        expect(store.size).toBe(2);

        // 并发在途保护 2：全部条目都在途中时，新会话插入绝不提前关闭任何在途会话；首个归还后按上限回落。
        const l5 = store.acquire("s-5");
        l5.states.set("p5", {close: () => void closed.push("s5:p5")});
        expect(store.size).toBe(3);
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3"]);
        l4.done();
        expect(store.size).toBe(2);
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4"]);

        // 并发在途保护 3：对仍有 2 个在途租借的 s-1 调用 release()，立即摘除索引但不提前关闭，待最后一个 done() 后才关闭（重复 done 幂等）。
        store.release("s-1");
        expect(store.size).toBe(1);
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4"]);
        s1ActiveA.done();
        s1ActiveA.done();
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4"]);
        s1ActiveB.done();
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4", "s1:p1"]);

        // clear() 同样对在途 s-5 延迟关闭。
        store.clear();
        expect(store.size).toBe(0);
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4", "s1:p1"]);
        l5.done();
        expect(closed).toEqual(["s2:throwing", "s2:after-throw", "s3:p3", "s4:p4", "s1:p1", "s5:p5"]);

        // 真实 ompCall 挂起流式传输期间触发 release()：不在流结束前 close，流结束后立刻 close。
        const model = getBundledModel("openai", "gpt-5.4") as Model | undefined;
        if (model === undefined) throw new Error("bundled catalog has no openai/gpt-5.4");
        let unblockStream!: () => void;
        let streamEntered!: () => void;
        const entered = new Promise<void>((resolve) => {
            streamEntered = resolve;
        });
        const gate = new Promise<void>((resolve) => {
            unblockStream = resolve;
        });
        const delayedClose: string[] = [];
        const hangingCall = ompCall({
            model,
            apiKey: () => "sk-fake-inflight-123456",
            priceKnown: false,
            transport: {maxHttpAttempts: 1},
            sessionStates: store,
            send: (async () => {
                streamEntered();
                await gate;
                return new Response(responsesSse({id: "resp_inflight_1", model: "gpt-5.4", text: "完成"}), {
                    headers: {"content-type": "text/event-stream"},
                });
            }) as unknown as typeof fetch,
        });
        const pending = hangingCall(makeRequest(), new AbortController().signal, () => undefined, {session: "sess-inflight"});
        await entered;
        // 挂在途状态的观察 entry，验证 release 不会在流完成前调用它的 close。
        const observedLease = store.acquire("sess-inflight");
        observedLease.states.set("watch", {close: () => void delayedClose.push("closed")});
        observedLease.done();
        store.release("sess-inflight");
        expect(delayedClose).toEqual([]);
        unblockStream();
        expect((await pending).stopReason).toBe("stop");
        expect(delayedClose).toEqual(["closed"]);

        // 无 meta.session 的单次调用（complete 等）绝不写入共享 LRU Map。
        const singleCapture = createWireCapture(() => new Response(completionsSse(), {headers: {"content-type": "text/event-stream"}}));
        const singleCall = ompCall({
            model: {...model, api: "openai-completions", provider: NEUTRAL_PROVIDER, baseUrl: "https://relay.example.com/v1"} as Model,
            apiKey: () => "sk-fake-single-123456",
            priceKnown: false,
            transport: {maxHttpAttempts: 1},
            send: singleCapture.send,
            sessionStates: store,
        });
        expect((await singleCall(makeRequest(), new AbortController().signal, () => undefined)).stopReason).toBe("stop");
        expect(store.size).toBe(0);
    });

    test("7. 非主对话侧请求隔离（B-2）：穿插 approval / compaction 侧请求不污染主对话 Codex x-codex-turn-state 与 Antigravity lastExecutionId", async () => {
        const sessionStates = createProviderSessionStateStore(8);

        // 7a. Codex：主对话 #1 拿到 turn-state -> 穿插 approval 侧请求 -> 主对话 #2 仍准确回传 turn-state 且保持同一 thread-id。
        const rawCodex = getBundledModels("openai-codex" as never)[0] as Model | undefined;
        if (rawCodex === undefined) throw new Error("bundled catalog has no openai-codex model");
        const codexModel = {...rawCodex, preferWebsockets: false} as Model;
        const codexCapture = createWireCapture((_captured, index) => {
            if (index === 0) {
                return new Response(
                    responsesSse({id: "resp_c_main_1", model: codexModel.id, toolCall: {id: "fc_b2", callId: "call_b2", name: "story__search", args: '{"q":"林舟"}'}}),
                    {headers: {"content-type": "text/event-stream", "x-codex-turn-state": "turn-state-b2-keep"}},
                );
            }
            if (index === 1) {
                return new Response(
                    responsesSse({id: "resp_c_side_approval", model: codexModel.id, text: "allow"}),
                    {headers: {"content-type": "text/event-stream", "x-codex-turn-state": "turn-state-side-should-not-leak"}},
                );
            }
            return new Response(responsesSse({id: "resp_c_main_2", model: codexModel.id, text: "继续写"}), {
                headers: {"content-type": "text/event-stream"},
            });
        });
        const codexCall = ompCall({
            model: codexModel,
            apiKey: () => fakeCodexJwt("acct-codex-b2"),
            priceKnown: false,
            transport: {maxHttpAttempts: 1},
            send: codexCapture.send,
            sessionStates,
        });
        const main1 = await codexCall(makeRequest({purpose: "turn", tools: [searchTool]}), new AbortController().signal, () => undefined, {session: "sess-b2-codex"});
        expect(main1.stopReason).toBe("tool");
        const sideApproval = await codexCall(makeRequest({purpose: "approval", messages: [{role: "user", content: [text("是否允许执行检索")]}]}), new AbortController().signal, () => undefined, {session: "sess-b2-codex"});
        expect(sideApproval.stopReason).toBe("stop");
        const main2 = await codexCall(
            makeRequest({
                purpose: "turn",
                tools: [searchTool],
                messages: [
                    {role: "user", content: [text("找林舟")]},
                    {role: "assistant", content: main1.content.map((block) => ({...block, origin: FIXED_ORIGIN})), toolCalls: main1.toolCalls, model: `${codexModel.provider}/${codexModel.id}`},
                    {role: "tool", callId: main1.toolCalls[0]!.id, content: [text("第 2 章")]},
                ],
            }),
            new AbortController().signal,
            () => undefined,
            {session: "sess-b2-codex"},
        );
        expect(main2.stopReason).toBe("stop");
        expect(codexCapture.sent).toHaveLength(3);
        const [codexMain1, codexSide, codexMain2] = codexCapture.sent as [CapturedWire, CapturedWire, CapturedWire];
        expect(codexSide.body.prompt_cache_key).toBe("sess-b2-codex");
        expect(codexSide.headers.get("session_id")).not.toBe("sess-b2-codex");
        expect(codexSide.headers.get("x-codex-turn-state")).toBeNull();
        expect(codexMain2.headers.get("session_id")).toBe("sess-b2-codex");
        expect(codexMain2.headers.get("thread-id")).toBe(codexMain1.headers.get("thread-id"));
        expect(codexMain2.headers.get("x-codex-window-id")).toBe(codexMain1.headers.get("x-codex-window-id"));
        expect(codexMain2.headers.get("x-codex-turn-state")).toBe("turn-state-b2-keep");

        // 7b. Antigravity：主对话 #1 拿到 exec-main-1 -> 穿插 compaction 侧请求拿到 exec-side-999 -> 主对话 #2 仍维持 exec-main-1 与原轨迹序号。
        const agModel = getBundledModels("google-antigravity" as never)[0] as Model | undefined;
        if (agModel === undefined) throw new Error("bundled catalog has no google-antigravity model");
        const agCalls: CapturedWire[] = [];
        const agCapture = createWireCapture((captured) => {
            if (!captured.url.includes(":streamGenerateContent")) return new Response("", {status: 404});
            const idx = agCalls.length;
            agCalls.push(captured);
            const execId = idx === 0 ? "exec-main-1" : idx === 1 ? "exec-side-999" : "exec-main-2";
            return new Response(antigravitySse(execId, "好"), {headers: {"content-type": "text/event-stream"}});
        });
        const agCall = ompCall({
            model: agModel,
            apiKey: () => JSON.stringify({token: "ya29.fake-ag-b2", projectId: "proj-b2"}),
            priceKnown: false,
            send: agCapture.send,
            sessionStates,
        });
        expect((await agCall(makeRequest({purpose: "turn"}), new AbortController().signal, () => undefined, {session: "sess-b2-ag"})).stopReason).toBe("stop");
        expect((await agCall(makeRequest({purpose: "compaction", messages: [{role: "user", content: [text("请总结对话")]}]}), new AbortController().signal, () => undefined, {session: "sess-b2-ag"})).stopReason).toBe("stop");
        expect((await agCall(makeRequest({purpose: "turn", messages: [{role: "user", content: [text("你好")]}, {role: "assistant", content: [text("好")], model: `${agModel.provider}/${agModel.id}`}, {role: "user", content: [text("继续")]}]}), new AbortController().signal, () => undefined, {session: "sess-b2-ag"})).stopReason).toBe("stop");
        expect(agCalls).toHaveLength(3);
        const envOf = (wire: CapturedWire) => {
            const parts = String(wire.body.requestId).split("/");
            const req = wire.body.request as {labels?: Record<string, string>};
            return {agentId: parts[1], trajectoryId: parts[3], labels: req.labels ?? {}};
        };
        const agMain1 = envOf(agCalls[0]!);
        const agSide = envOf(agCalls[1]!);
        const agMain2 = envOf(agCalls[2]!);
        expect(agSide.agentId).not.toBe(agMain1.agentId);
        expect(agSide.labels.last_execution_id).toBeUndefined();
        expect(agMain2.agentId).toBe(agMain1.agentId);
        expect(agMain2.trajectoryId).toBe(agMain1.trajectoryId);
        expect(agMain2.labels.last_execution_id).toBe("exec-main-1");
        expect(agMain2.labels.request_id).toBe(`${agMain1.trajectoryId}-1`);

        // 7c. generic-endpoint / openai-responses：非 turn 侧请求保留 prompt_cache_key，不向网关注入主对话 session_id / conversation_id。
        const relayCapture = createWireCapture(() => new Response(responsesSse({id: "resp_relay_side", model: "gpt-6.3-astra", text: "ok"}), {
            headers: {"content-type": "text/event-stream"},
        }));
        const relayBuilt = buildResolution(
            {id: "relay-b2", template: null, follows: false, api: "openai-responses", baseUrl: "https://relay.example.com/v1", auth: "default"},
            {id: "gpt-6.3-astra", contextWindow: 256_000},
            {stored: () => "sk-relay-b2-123456", env: {}},
            {send: relayCapture.send, transport: () => ({maxHttpAttempts: 1})},
        );
        if (!relayBuilt.ok) throw new Error(relayBuilt.code);
        expect((await relayBuilt.resolution.call(makeRequest({purpose: "compaction"}), new AbortController().signal, () => undefined, {session: "sess-b2-relay"})).stopReason).toBe("stop");
        expect(relayCapture.sent[0]!.body.prompt_cache_key).toBe("sess-b2-relay");
        expect(relayCapture.sent[0]!.headers.get("session_id")).toBeNull();
        expect(relayCapture.sent[0]!.headers.get("conversation_id")).toBeNull();
    });
});
