/**
 * MCP 的 HTTP 入口（docs/specs/agent/mcp-server.md）。协议、版本协商与流式应答归官方 SDK：每个请求一个无状态的 `Server`，同一个地址同时
 * 服务 2026-07-28 与 2025 各版；这里只做进来之前的核对、身份与绑定、翻译与取消。
 */

import {createMcpHandler, Server} from "@modelcontextprotocol/server";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {ExternalAgentService} from "nbook/plugins/agent/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {DEFAULT_CLIENT} from "../shared/contracts";
import {LegacyCancels, SESSION_HEADER} from "./cancels";
import {failed, GUIDE_TOOL, guideText, instructionsFor, namedTools, toolList, toolResult} from "./tools";

/** 外部对话的客户端名：审批卡写它。 */
const CHAT_CLIENT = "Codex";
/** 等用户批准时隔多久发一条进度。 */
const PROGRESS_MS = 10_000;
/** 一次写整章或整卷正文放得下；SDK 缺省 4 MiB。 */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

export interface McpEndpointOptions {
    readonly agent: ExternalAgentService;
    readonly clock: RuntimeClock;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

const refused = (status: number, code: string, message: string): Response => Response.json({code, message}, {status, headers: {"cache-control": "no-store"}});

/**
 * 进 SDK 之前的核对。带 `Origin` 的只可能是网页：宿主的分发层放行本应用页面的来源，这里不放，应用里显示的第三方网页内容也发不进来。
 * `Authorization` 只认 NeuroBook 发给外部对话的凭据：认不出就拒绝，不退成普通连接，否则作废的凭据会换一个会话接着写。
 */
function gate(request: Request, agent: ExternalAgentService): Response | null {
    if (request.headers.has("origin")) return refused(403, "origin-not-allowed", "Web pages cannot use this endpoint.");
    if (request.headers.has("authorization") && chatOf(request, agent) === null) return refused(401, "credential-invalid", "This credential is not valid here.");
    return null;
}

/** 请求带的凭据属于哪场外部对话；没带或认不出为 null。 */
function chatOf(request: Request, agent: ExternalAgentService): ReturnType<ExternalAgentService["chat"]> {
    const token = /^Bearer (\S+)$/iu.exec(request.headers.get("authorization") ?? "")?.[1];
    return token === undefined ? null : agent.chat(token);
}

export function createMcpEndpoint({agent, clock, report}: McpEndpointOptions): (request: Request) => Promise<Response> {
    const cancels = new LegacyCancels();
    const reported = new Set<string>();

    const handler = createMcpHandler(async ({requestInfo}) => {
        const url = new URL(requestInfo!.url);
        const session = requestInfo!.headers.get(SESSION_HEADER);
        // 带凭据的连接是哪个客户端、哪本作品只看那场对话，不看地址。
        const chat = chatOf(requestInfo!, agent);
        const client = chat === null ? url.searchParams.get("client") ?? DEFAULT_CLIENT : (chat.client ?? CHAT_CLIENT);
        const reference = chat === null ? url.searchParams.get("project") : chat.project;
        const project = reference === null ? null : await agent.project(reference);
        const missing = reference !== null && project === null && !url.searchParams.has("discovered") ? reference : null;

        const tools = async () => {
            const named = namedTools(await agent.tools(project?.id ?? null));
            for (const id of named.conflicts) {
                if (reported.has(id)) continue;
                reported.add(id);
                report("mcp-tool-name-conflict", `${id} is not listed over MCP: its name is taken by another tool or is not valid there`, {tool: id});
            }
            return named;
        };

        const server = new Server({name: "neuro-book", title: "NeuroBook", version: PRODUCT_VERSION}, {capabilities: {tools: {}}, instructions: instructionsFor(project, missing)});
        server.setRequestHandler("tools/list", async () => ({tools: toolList(await tools())}));
        server.setRequestHandler("tools/call", async ({params}, {mcpReq}) => {
            if (missing !== null) return failed("project-not-found", `NeuroBook 里没有作品“${missing}”。请用户检查 MCP 配置里的 project。`);
            const controller = new AbortController();
            const signal = AbortSignal.any([mcpReq.signal, controller.signal]);
            const done = cancels.track(session, mcpReq.id, controller);
            let stopProgress = (): void => undefined;
            try {
                if (params.name === GUIDE_TOOL) return {content: [{type: "text", text: guideText(await agent.guide(project, signal))}]};
                const tool = (await tools()).tools.get(params.name);
                if (tool === undefined) return failed("not-external-tool", `没有 ${params.name} 这个工具，或它没有开放给外部 Agent。`);
                const token = params._meta?.progressToken;
                // Codex 把自己的条目 id 放在这里，工具卡与审批卡据此对上同一个条目。
                const item = params._meta?.["callId"];
                const result = await agent.call({client, project: project?.id ?? null, tool: tool.id, args: params.arguments ?? {}, ...(chat === null ? {} : {chat: {id: chat.id, item: typeof item === "string" ? item : null}})}, {signal, onWaiting: () => {
                    if (token === undefined) return;
                    let progress = 0;
                    const tick = (): void => {
                        progress += 1;
                        // 发不出去说明连接已经断了，信号会结束这次调用。
                        void mcpReq.notify({method: "notifications/progress", params: {progressToken: token, progress, message: "等用户在 NeuroBook 里批准"}}).catch(() => undefined);
                        stopProgress = clock.schedule(tick, PROGRESS_MS);
                    };
                    tick();
                }});
                return toolResult(result);
            } finally {
                stopProgress();
                done();
            }
        });
        server.setNotificationHandler("notifications/cancelled", ({params}) => cancels.cancel(session, params.requestId));
        return server;
    }, {
        // 缺省在没有中途消息时连响应头都不发，Node 的客户端满 300 秒就断开，正好撞上等批准的 5 分钟。
        responseMode: "sse",
        maxRequestBodySize: MAX_BODY_BYTES,
        onerror: (error) => report("mcp-request-failed", `an MCP request failed: ${error.message}`),
    });

    return async (request) => {
        const stopped = gate(request, agent);
        if (stopped !== null) return stopped;
        const response = await handler.fetch(request);
        if (!needsSession(request, response)) return response;
        const headers = new Headers(response.headers);
        headers.set(SESSION_HEADER, crypto.randomUUID());
        return new Response(response.body, {status: response.status, headers});
    };
}

/**
 * 给不给新的会话头：客户端手里还没有时给。旧协议的客户端只在 `initialize` 的应答上收它，之后一直带着；新协议不用它，多出来的会被忽略，
 * 所以不必为此解析正文认出 `initialize`。
 */
function needsSession(request: Request, response: Response): boolean {
    return response.ok && request.method === "POST" && !request.headers.has(SESSION_HEADER);
}
