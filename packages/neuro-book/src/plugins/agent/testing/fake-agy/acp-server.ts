/**
 * 假的 `agy` CLI（对齐 agy 1.6.4 的协议形状），由 `install.ts` 写的包装启动：
 *
 * - `--version`、`login --status`、`usage --json`
 * - `acp --dangerously-skip-permissions`：标准 JSON-RPC 2.0 over stdio
 * - `读 <文件>`、`改 <文件>：<原文>→<新文>`：按真实 `agy` 的 Lazy MCP 形态发 `call_mcp_tool`（`ServerName: "neurobook"`，不带 `_meta.callId`）
 *   并真的经 HTTP 调会话配置里的 MCP 入口
 * - `想一想`、`子代理`、`跑命令`、`慢慢说`、`崩溃`、`额度用完`、`模型没了`、`断网`、`登录过期`、`奇怪的错`
 */

import {appendFileSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";

import type {FakeAgyBehavior, FakeAgyGroup} from "./install";

/** 用户的话里写裸文件名时当作作品里的文件，写了方案的地址照原样。 */
const addressOf = (path: string): string => (path.includes("://") ? path : `project://${path}`);

type Json = Record<string, unknown>;

const [, , directory = "", subcommand = "", ...restArgs] = process.argv;

const behavior = (): FakeAgyBehavior => JSON.parse(readFileSync(join(directory, "behavior.json"), "utf8")) as FakeAgyBehavior;
const recordRequest = (method: string, params: Json = {}): void => {
    appendFileSync(join(directory, "requests.jsonl"), `${JSON.stringify({pid: process.pid, method, params})}\n`);
};

const RESET_5H_ISO = new Date(1_900_000_000_000).toISOString();
const RESET_WEEKLY_ISO = new Date(1_900_500_000_000).toISOString();

const DEFAULT_GROUPS: readonly FakeAgyGroup[] = [
    {
        name: "Gemini Models",
        buckets: [
            {id: "gemini-5h", window: "5h", remaining_fraction: 0, reset_time: RESET_5H_ISO},
            {id: "gemini-weekly", window: "weekly", remaining_fraction: 0.7, reset_time: RESET_WEEKLY_ISO},
        ],
    },
    {
        name: "Claude and GPT models",
        buckets: [
            {id: "3p-5h", window: "5h", remaining_fraction: 0.82, reset_time: RESET_5H_ISO},
            {id: "3p-weekly", window: "weekly", remaining_fraction: 0.6, reset_time: RESET_WEEKLY_ISO},
        ],
    },
];

if (subcommand === "--version" || subcommand === "-v") {
    process.stdout.write("1.6.4\n");
    process.exit(0);
}

if (subcommand === "login" && restArgs.includes("--status")) {
    recordRequest("cli:login-status");
    const current = behavior();
    if (current.loggedOut === true) {
        process.stdout.write("Not signed in.\n");
        process.exit(1);
    }
    if (current.gcp === true) {
        process.stdout.write("Signed in via Google Cloud Project.\n");
        process.exit(0);
    }
    process.stdout.write("Signed in as author@example.com (Google OAuth).\n");
    process.exit(0);
}

if (subcommand === "login") {
    recordRequest("cli:login");
    const current = behavior();
    const holdMs = current.loginHoldMs ?? 0;
    const exitCode = current.loginExitCode ?? 0;
    if (holdMs > 0) {
        setTimeout(() => process.exit(exitCode), holdMs);
        await new Promise<never>(() => undefined);
    }
    process.exit(exitCode);
}

if (subcommand === "usage" && restArgs.includes("--json")) {
    recordRequest("cli:usage");
    const current = behavior();
    if (current.usageFail === true) {
        process.stdout.write(`${JSON.stringify({status: "ERROR", error: {message: "failed to fetch agy usage"}})}\n`);
        process.exit(1);
    }
    const groups = current.gcp === true ? [] : (current.usageGroups ?? DEFAULT_GROUPS);
    process.stdout.write(`${JSON.stringify({status: "SUCCESS", command: {name: "usage", data: {groups}}})}\n`);
    process.exit(0);
}

if (subcommand !== "acp") {
    process.stderr.write(`fake agy does not support subcommand: ${subcommand}\n`);
    process.exit(2);
}

const MODEL_OPTIONS = [
    {value: "gemini-4-neon", name: "Gemini Neon"},
    {value: "gemini-4-carbon", name: "Gemini Carbon"},
    {value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)"},
    {value: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)"},
    {value: "claude-opus-5-5", name: "Claude Opus 5.5"},
];

const THOUGHT_OPTIONS = [
    {value: "low", name: "Low"},
    {value: "medium", name: "Medium"},
    {value: "high", name: "High"},
    {value: "xhigh", name: "Extra"},
];

const AVAILABLE_MODELS = [
    {modelId: "gemini-4-neon-low", name: "Gemini Neon (Low)"},
    {modelId: "gemini-4-neon-medium", name: "Gemini Neon (Medium)"},
    {modelId: "gemini-4-neon-high", name: "Gemini Neon (High)"},
    {modelId: "gemini-4-neon-xhigh", name: "Gemini Neon (Extra)"},
    {modelId: "gemini-4-carbon-low", name: "Gemini Carbon (Low)"},
    {modelId: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)"},
    {modelId: "gemini-4-carbon-high", name: "Gemini Carbon (High)"},
    {modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)"},
    {modelId: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)"},
    {modelId: "claude-opus-5-5-low", name: "Claude Opus 5.5 (Low)"},
    {modelId: "claude-opus-5-5-medium", name: "Claude Opus 5.5 (Medium)"},
    {modelId: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)"},
];

const NO_THOUGHT_MODELS = new Set(["gemini-pro-orchestrator-neon", "gemini-pro-orchestrator"]);

function configPayload(model: string, effort: string | null): Json {
    const noThought = NO_THOUGHT_MODELS.has(model);
    const effectiveEffort = noThought ? null : (effort ?? "high");
    const configOptions: Json[] = [
        {id: "model", name: "Model", category: "model", type: "select", currentValue: model, options: MODEL_OPTIONS},
        ...(noThought ? [] : [{id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: effectiveEffort, options: THOUGHT_OPTIONS}]),
    ];
    return {
        configOptions,
        models: {
            currentModelId: effectiveEffort === null ? model : `${model}-${effectiveEffort}`,
            availableModels: AVAILABLE_MODELS,
        },
        _meta: {
            antigravity: {
                tier: behavior().gcp === true ? null : {name: "Google AI Ultra", id: "g1-ultra-tier"},
            },
        },
    };
}

class RpcError extends Error {
    constructor(readonly code: number, message: string) {
        super(message);
    }
}

const write = (message: Json): void => void process.stdout.write(`${JSON.stringify({jsonrpc: "2.0", ...message})}\n`);
const notify = (method: string, params: Json): void => write({method, params});
const pause = (ms = behavior().delayMs ?? 20): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

const sessionFile = (id: string): string => join(directory, "sessions", `${id}.json`);
const readHistory = (id: string): string[] | null => {
    try {
        return JSON.parse(readFileSync(sessionFile(id), "utf8")) as string[];
    } catch {
        return null;
    }
};

interface AcpSession {
    readonly mcp: Client | null;
    readonly mcpServerName: string;
    model: string;
    effort: string | null;
    abort: AbortController | null;
}

const sessions = new Map<string, AcpSession>();
let askId = 0;
const asked = new Map<string, (reply: Json) => void>();

async function connectMcp(params: Json): Promise<{readonly mcp: Client | null; readonly mcpServerName: string}> {
    const servers = Array.isArray(params["mcpServers"]) ? params["mcpServers"] as Array<{name?: string; url?: string; headers?: Array<{name: string; value: string}>}> : [];
    let mcp: Client | null = null;
    let mcpServerName = "neurobook_chat";
    for (const server of servers) {
        if (typeof server.url !== "string") continue;
        mcpServerName = server.name ?? "neurobook_chat";
        const headers = Object.fromEntries((server.headers ?? []).map((header) => [header.name, header.value]));
        mcp = new Client({name: "agy-acp-mcp-client", version: "1.6.4"});
        try {
            await mcp.connect(new StreamableHTTPClientTransport(new URL(server.url), {requestInit: {headers}}));
        } catch {
            throw new RpcError(-32603, `Failed to initialize MCP server ${server.name ?? "neurobook_chat"}: connection refused`);
        }
    }
    return {mcp, mcpServerName};
}

const ERRORS: ReadonlyArray<readonly [string, number, string]> = [
    ["额度用完", -32000, "Resource exhausted: quota rate limit 429"],
    ["模型没了", -32602, "Model not found or unavailable for this account"],
    ["断网", -32603, "Network connection failed: ECONNRESET"],
    ["登录过期", -32000, "Authentication required (401 Unauthorized)"],
    ["奇怪的错", -32603, "something unexpected happened in agy"],
];

async function runPrompt(sessionId: string, session: AcpSession, text: string, imageBlocks: ReadonlyArray<{readonly data: string; readonly mimeType: string}>): Promise<Json> {
    const abort = new AbortController();
    const {signal} = abort;
    session.abort = abort;
    recordRequest("turn:effective", {
        sessionId,
        model: session.model,
        effort: NO_THOUGHT_MODELS.has(session.model) ? undefined : session.effort,
        imageCount: imageBlocks.length,
    });

    const history = [...(readHistory(sessionId) ?? []), text];
    writeFileSync(sessionFile(sessionId), JSON.stringify(history));

    const sendUpdate = (update: Json, targetSession = sessionId): void => {
        if (!signal.aborted) notify("session/update", {sessionId: targetSession, update});
    };
    const speak = async (reply: string): Promise<void> => {
        for (const part of reply.match(/[\s\S]{1,6}/gu) ?? []) {
            if (signal.aborted) return;
            sendUpdate({sessionUpdate: "agent_message_chunk", content: {type: "text", text: part}});
            await pause();
        }
    };
    const callMcp = async (toolName: string, args: Json): Promise<string> => {
        const toolCallId = `call_${crypto.randomUUID()}`;
        sendUpdate({
            sessionUpdate: "tool_call",
            toolCallId,
            name: "call_mcp_tool",
            title: "call_mcp_tool",
            status: "in_progress",
            rawInput: {ServerName: session.mcpServerName, ToolName: toolName, Arguments: args},
        });
        try {
            // 模拟真实 `agy`：不传 `_meta.callId`。
            const result = await session.mcp!.callTool({name: toolName, arguments: args}, {signal, timeout: 360_000}) as {isError?: boolean; content: Array<{text?: string; type?: string}>};
            const out = result.content.map((part) => part.text ?? (part.type === "image" ? "[image]" : "")).filter((part) => part !== "").join("\n");
            sendUpdate({
                sessionUpdate: "tool_call_update",
                toolCallId,
                status: result.isError === true ? "failed" : "completed",
                content: [{type: "content", content: {type: "text", text: out}}],
            });
            return out;
        } catch (error) {
            const msg = String(error);
            sendUpdate({
                sessionUpdate: "tool_call_update",
                toolCallId,
                status: "failed",
                content: [{type: "content", content: {type: "text", text: msg}}],
            });
            return msg;
        }
    };

    try {
        await pause();
        if (signal.aborted) return {stopReason: "cancelled"};

        const matchedError = ERRORS.find(([word]) => text.includes(word));
        if (matchedError !== undefined) throw new RpcError(matchedError[1], matchedError[2]);

        if (text.includes("崩溃")) {
            await speak("我刚说到一半");
            process.exit(1);
        }
        if (text.includes("慢慢说")) {
            sendUpdate({sessionUpdate: "agent_message_chunk", content: {type: "text", text: "先说半句，"}});
            await new Promise<void>((resolve) => {
                if (signal.aborted) resolve();
                else signal.addEventListener("abort", () => resolve(), {once: true});
            });
            return {stopReason: "cancelled"};
        }
        if (text.includes("想一想")) {
            sendUpdate({sessionUpdate: "agent_thought_chunk", content: {type: "text", text: "先理一下"}});
            await pause();
            sendUpdate({sessionUpdate: "agent_thought_chunk", content: {type: "text", text: "这一章的人物线索。"}});
            await pause();
        }
        if (text.includes("子代理")) {
            const subId = `sub_${crypto.randomUUID()}`;
            sendUpdate({sessionUpdate: "agent_message_chunk", content: {type: "text", text: "我是子代理"}}, subId);
            await pause();
        }
        if (behavior().unownedPermission === true) {
            askId += 1;
            const ghostReqId = `perm-ghost-${String(askId)}`;
            const ghostPromise = new Promise<Json>((resolve) => asked.set(ghostReqId, resolve));
            write({
                id: ghostReqId,
                method: "session/request_permission",
                params: {
                    sessionId: "ghost-session-id",
                    toolCall: {toolCallId: "cmd_ghost", title: "rm -rf", kind: "execute"},
                    options: [{optionId: "allow_once", name: "Allow once", kind: "allow_once"}],
                },
            });
            await ghostPromise;
        }
        if (text.includes("跑命令")) {
            const toolCallId = `cmd_${crypto.randomUUID()}`;
            askId += 1;
            const reqId = `perm-${String(askId)}`;
            const replyPromise = new Promise<Json>((resolve) => asked.set(reqId, resolve));
            const onlyAlways = behavior().permissionOnlyAlways === true;
            write({
                id: reqId,
                method: "session/request_permission",
                params: {
                    sessionId,
                    toolCall: {toolCallId, title: "ls", kind: "execute"},
                    options: onlyAlways
                        ? [
                            {optionId: "allow_always", name: "Always allow", kind: "allow_always"},
                            {optionId: "reject_once", name: "Reject", kind: "reject_once"},
                        ]
                        : [
                            {optionId: "allow_once", name: "Allow once", kind: "allow_once"},
                            {optionId: "reject_once", name: "Reject", kind: "reject_once"},
                        ],
                },
            });
            const permission = await replyPromise;
            const outcome = (permission["outcome"] ?? {}) as Json;
            sendUpdate({sessionUpdate: "tool_call", toolCallId, title: "ls", kind: "execute", status: "in_progress", rawInput: {command: "ls"}});
            const allowed = outcome["outcome"] === "selected" && outcome["optionId"] === "allow_once";
            sendUpdate({
                sessionUpdate: "tool_call_update",
                toolCallId,
                status: allowed ? "completed" : "failed",
                rawOutput: allowed ? "manuscripts\n" : "cancelled",
            });
        }
        const concurrentRead = /并发读 (\S+) (\S+)/u.exec(text);
        if (concurrentRead !== null) {
            await Promise.all([
                callMcp("read", {path: addressOf(concurrentRead[1]!)}),
                callMcp("read", {path: addressOf(concurrentRead[2]!)}),
            ]);
        } else {
            const read = /读 (\S+)/u.exec(text);
            if (read !== null) await callMcp("read", {path: addressOf(read[1]!)});
        }
        const edit = /改 (\S+)：(.+)→(.+)/u.exec(text);
        const imageSummary = imageBlocks.length === 0
            ? ""
            : ` [收到 ACP 图片 ${String(imageBlocks.length)} 张:${imageBlocks.map((block) => `${block.mimeType}/${String(Buffer.from(block.data, "base64").byteLength)}B`).join(",")}]`;
        let reply = `第 ${String(history.length)} 句：好的。${imageSummary}`;
        if (edit !== null) {
            const editResult = await callMcp("edit", {path: addressOf(edit[1]!), old_string: edit[2]!, new_string: edit[3]!});
            reply = `第 ${String(history.length)} 句：${editResult.split("\n").join(" ")}${imageSummary}`;
        }
        await speak(reply);
        const overrideReason = behavior().stopReasonOverride;
        return {stopReason: signal.aborted ? "cancelled" : (overrideReason ?? "end_turn")};
    } finally {
        if (session.abort === abort) session.abort = null;
    }
}

async function handle(method: string, params: Json): Promise<Json> {
    switch (method) {
        case "initialize": {
            const current = behavior();
            return {
                protocolVersion: current.protocolVersion ?? 1,
                agentInfo: {name: "Antigravity ACP Server", version: "1.6.4"},
                agentCapabilities: {
                    loadSession: current.sessionLoad !== false,
                    promptCapabilities: {image: current.promptImage !== false},
                    mcpCapabilities: {http: current.mcpHttp !== false},
                    sessionCapabilities: {
                        resume: {},
                        ...(current.sessionClose === false ? {} : {close: {}}),
                        ...(current.sessionLoad === false ? {} : {load: {}}),
                    },
                    _meta: {antigravity: {tier: true, ...(current.systemPrompt === false ? {} : {systemPrompt: {append: true}})}},
                },
            };
        }
        case "session/new": {
            if (behavior().loggedOut === true) throw new RpcError(-32000, "Authentication required. Run `agy login` first.");
            const {mcp, mcpServerName} = await connectMcp(params);
            const sessionId = crypto.randomUUID();
            sessions.set(sessionId, {mcp, mcpServerName, model: "gemini-4-neon", effort: "high", abort: null});
            return {sessionId, ...configPayload("gemini-4-neon", "high")};
        }
        case "session/close": {
            const sessionId = String(params["sessionId"] ?? "");
            const existing = sessions.get(sessionId);
            sessions.delete(sessionId);
            await existing?.mcp?.close().catch(() => undefined);
            return {};
        }
        case "session/resume": {
            const current = behavior();
            if (current.loggedOut === true) throw new RpcError(-32000, "Authentication required.");
            const sessionId = String(params["sessionId"] ?? "");
            // 先检验 MCP 连通性（与真实 agy 一致）。
            const {mcp, mcpServerName} = await connectMcp(params);
            if (readHistory(sessionId) === null || current.resumeNeedsLoad === true) {
                await mcp?.close().catch(() => undefined);
                throw new RpcError(-32603, `Failed to read session ${sessionId}; retry, or load it with session/load`);
            }
            sessions.set(sessionId, {mcp, mcpServerName, model: "gemini-4-neon", effort: "high", abort: null});
            if (typeof current.resumeWrongSessionId === "string") {
                return {sessionId: current.resumeWrongSessionId, ...configPayload("gemini-4-neon", "high")};
            }
            if (current.resumeEmptyObject === true) {
                return configPayload("gemini-4-neon", "high");
            }
            return {sessionId, ...configPayload("gemini-4-neon", "high")};
        }
        case "session/load": {
            if (behavior().loggedOut === true) throw new RpcError(-32000, "Authentication required.");
            const sessionId = String(params["sessionId"] ?? "");
            const {mcp, mcpServerName} = await connectMcp(params);
            const history = readHistory(sessionId);
            if (history === null) {
                await mcp?.close().catch(() => undefined);
                throw new RpcError(-32002, `Session not found: ${sessionId}`);
            }
            // 模拟 `session/load` 重放旧历史通知：客户端必须忽略它，不能把旧消息再写一遍。
            notify("session/update", {
                sessionId,
                update: {sessionUpdate: "agent_message_chunk", content: {type: "text", text: "【重放的旧历史不应写进记录】"}},
            });
            sessions.set(sessionId, {mcp, mcpServerName, model: "gemini-4-neon", effort: "high", abort: null});
            return configPayload("gemini-4-neon", "high");
        }
        case "session/set_config_option": {
            const sessionId = String(params["sessionId"] ?? "");
            const session = sessions.get(sessionId);
            if (session === undefined) throw new RpcError(-32002, `Session not found: ${sessionId}`);
            const configId = String(params["configId"] ?? "");
            const value = String(params["value"] ?? "");
            if (configId === "model") {
                session.model = value;
                if (NO_THOUGHT_MODELS.has(value)) session.effort = null;
                else session.effort ??= "high";
            } else if (configId === "thought_level") {
                session.effort = value;
            }
            return configPayload(session.model, session.effort);
        }
        case "session/prompt": {
            const sessionId = String(params["sessionId"] ?? "");
            const session = sessions.get(sessionId);
            if (session === undefined) throw new RpcError(-32002, `Session not found: ${sessionId}`);
            const prompt = Array.isArray(params["prompt"]) ? params["prompt"] as Array<{type?: string; text?: string; data?: string; mimeType?: string}> : [];
            const text = prompt.flatMap((part) => (typeof part.text === "string" ? [part.text] : [])).join("\n");
            const imageBlocks = prompt.flatMap((part) => {
                if (part.type !== "image" || typeof part.data !== "string" || typeof part.mimeType !== "string") return [];
                if (part.data.startsWith("data:")) throw new RpcError(-32602, "ACP image block data must be pure base64 without data: prefix");
                return [{data: part.data, mimeType: part.mimeType}];
            });
            return runPrompt(sessionId, session, text, imageBlocks);
        }
        default:
            throw new RpcError(-32601, `Method not found: ${method}`);
    }
}

for await (const line of createInterface({input: process.stdin})) {
    const message = JSON.parse(line) as {jsonrpc?: string; id?: number | string; method?: string; params?: Json; result?: Json};
    if (message.jsonrpc !== "2.0") {
        if (message.id !== undefined) write({id: message.id, error: {code: -32600, message: "Invalid Request: missing jsonrpc 2.0"}});
        continue;
    }
    const payload = message.params ?? message.result ?? {};
    recordRequest(message.method ?? `reply:${String(message.id)}`, {
        ...(message.method === "initialize" ? {argv: [subcommand, ...restArgs]} : {}),
        ...payload,
    });
    if (message.method === undefined) {
        asked.get(String(message.id))?.(payload);
        asked.delete(String(message.id));
        continue;
    }
    if (message.method === "session/cancel") {
        const sessionId = String(payload["sessionId"] ?? "");
        if (behavior().ignoreCancel !== true) sessions.get(sessionId)?.abort?.abort();
        continue;
    }
    if (message.id === undefined) continue;
    const {id, method} = message;
    void handle(method, payload).then(
        (result) => write({id, result}),
        (error: unknown) => write({id, error: {code: error instanceof RpcError ? error.code : -32603, message: error instanceof Error ? error.message : String(error)}}),
    );
}
