/**
 * 测试用假 LLM：回环地址上的真实 HTTP 服务，说 OpenAI 兼容的 chat completions SSE 协议。
 *
 * 不替换被测代码：Cosmos 侧走的是真实的 `ompCall`、真实的 nb-harness 内核与真实的会话存储，
 * 这里只决定“模型这一轮说什么”。回复按入队顺序消费；队列空时用 `fallback`。
 * 每个请求体都会记录，测试据此断言“发给模型的上下文里没有明文密钥或真实群号”。
 */

export interface FakeLlmReply {
    readonly text?: string;
    /** 让模型调用一个工具；`args` 会被序列化成 arguments 字符串。 */
    readonly tool?: {readonly name: string; readonly args: Readonly<Record<string, unknown>>};
    readonly status?: number;
    /** 收下请求后永不回复，直到 `stop()`。 */
    readonly hang?: boolean;
}

export interface FakeLlmRequestBody {
    readonly model?: string;
    readonly messages: readonly {readonly role: string; readonly content?: unknown; readonly tool_call_id?: string}[];
    readonly tools?: readonly {readonly function: {readonly name: string}}[];
}

export interface FakeLlmServer {
    readonly baseUrl: string;
    readonly requests: FakeLlmRequestBody[];
    /** 收到的请求头（小写名），与 `requests` 下标对应。 */
    readonly headers: Record<string, string>[];
    enqueue(...replies: FakeLlmReply[]): void;
    /** 队列空时的回复；缺省回一句固定文字。 */
    setFallback(reply: (body: FakeLlmRequestBody) => FakeLlmReply): void;
    /** 把所有请求体拼成一个字符串，供“不含某串”的断言用。 */
    transcript(): string;
    stop(): Promise<void>;
}

export function startFakeLlm(): FakeLlmServer {
    const queue: FakeLlmReply[] = [];
    const requests: FakeLlmRequestBody[] = [];
    const headers: Record<string, string>[] = [];
    let fallback: (body: FakeLlmRequestBody) => FakeLlmReply = () => ({text: "好的。"});
    let callSeq = 0;

    const server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        async fetch(request) {
            const body = JSON.parse(await request.text()) as FakeLlmRequestBody;
            requests.push(body);
            headers.push(Object.fromEntries(request.headers.entries()));
            const reply = queue.shift() ?? fallback(body);
            if (reply.hang === true) return new Promise<Response>(() => undefined);
            if ((reply.status ?? 200) !== 200) {
                return new Response(JSON.stringify({error: {message: "fake llm failure"}}), {
                    status: reply.status,
                    headers: {"content-type": "application/json", "retry-after": "0"},
                });
            }
            const chunk = (extra: object): string =>
                `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...extra})}\n\n`;
            callSeq += 1;
            const delta = reply.tool
                ? {role: "assistant", tool_calls: [{index: 0, id: `call_${String(callSeq)}`, type: "function", function: {name: reply.tool.name, arguments: JSON.stringify(reply.tool.args)}}]}
                : {role: "assistant", content: reply.text ?? ""};
            const sse = chunk({choices: [{index: 0, delta, finish_reason: null}]})
                + chunk({choices: [{index: 0, delta: {}, finish_reason: reply.tool ? "tool_calls" : "stop"}]})
                + chunk({choices: [], usage: {prompt_tokens: 12, completion_tokens: 3, total_tokens: 15}})
                + "data: [DONE]\n\n";
            return new Response(sse, {headers: {"content-type": "text/event-stream"}});
        },
    });

    return {
        baseUrl: `http://127.0.0.1:${String(server.port)}/v1`,
        requests,
        headers,
        enqueue: (...replies) => {
            queue.push(...replies);
        },
        setFallback: (next) => {
            fallback = next;
        },
        transcript: () => JSON.stringify(requests),
        stop: async () => {
            await server.stop(true);
        },
    };
}
