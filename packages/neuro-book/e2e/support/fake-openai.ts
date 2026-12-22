/**
 * 假的 OpenAI 兼容端点：只说 `/v1/models`（带上下文窗口）与 `/v1/chat/completions`（流式回一个字）。引导第四步的“测试连接”真的发请求到它。
 * 密钥是假的、只发往本机。`rejectKeys` 为真时一律回 401，用来走“密钥不对”的失败；`failNext` 里排着的按次序回给接下来的对话请求
 * （状态码与正文照各家的形状写），用来走别的失败。
 */

import {createServer} from "node:http";
import type {Server} from "node:http";
import type {AddressInfo} from "node:net";

export interface FakeOpenAi {
    readonly baseUrl: string;
    /** 收到的请求：路径与 Authorization。 */
    readonly seen: Array<{readonly path: string; readonly authorization: string | null}>;
    rejectKeys: boolean;
    /** 接下来的对话请求依次回这些；用完回正常的流式回复。 */
    readonly failNext: Array<{readonly status: number; readonly body: unknown}>;
    stop(): Promise<void>;
}

export async function startFakeOpenAi(): Promise<FakeOpenAi> {
    const seen: FakeOpenAi["seen"] = [];
    const state = {rejectKeys: false};
    const failNext: FakeOpenAi["failNext"] = [];
    const server: Server = createServer((request, response) => {
        const path = request.url ?? "";
        seen.push({path, authorization: request.headers.authorization ?? null});
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            if (path.endsWith("/models")) {
                response.setHeader("content-type", "application/json");
                response.end(JSON.stringify({object: "list", data: [{id: "qwen3:8b", object: "model", context_length: 32_000}]}));
                return;
            }
            if (!path.endsWith("/chat/completions")) {
                response.statusCode = 404;
                response.setHeader("content-type", "application/json");
                response.end(JSON.stringify({error: {message: `no route ${path}`}}));
                return;
            }
            const failure = failNext.shift();
            if (failure !== undefined) {
                response.statusCode = failure.status;
                response.setHeader("content-type", "application/json");
                response.end(JSON.stringify(failure.body));
                return;
            }
            if (state.rejectKeys) {
                response.statusCode = 401;
                response.setHeader("content-type", "application/json");
                response.end(JSON.stringify({error: {message: "invalid key"}}));
                return;
            }
            const chunk = (body: object): string => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...body})}\n\n`;
            response.setHeader("content-type", "text/event-stream");
            response.end(chunk({choices: [{index: 0, delta: {role: "assistant", content: "好"}, finish_reason: null}]}) + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]}) + "data: [DONE]\n\n");
        });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
    return {
        baseUrl,
        seen,
        failNext,
        get rejectKeys() {
            return state.rejectKeys;
        },
        set rejectKeys(value: boolean) {
            state.rejectKeys = value;
        },
        stop: () => new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}
