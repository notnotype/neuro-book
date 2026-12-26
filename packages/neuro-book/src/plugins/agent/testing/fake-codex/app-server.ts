/**
 * 假的 `codex app-server`（codex-cli 0.166.0 的协议形状），由 `install.ts` 写的包装起。线程存盘，进程换了也能续；不调模型，用户的话里
 * 有哪个词就演哪一段：
 *
 * - `读 <文件>`、`改 <文件>：<原文>→<新文>`：真的经 HTTP 调线程配置里的 MCP，带凭据与 `_meta.callId`
 * - `想一想`：先发思考；`子代理`：另一个线程也说话、也结束一轮；`跑命令`：自带工具，并来要越权批准
 * - `慢慢说`：说一半等着，直到中断；`崩溃`：说一半进程退出
 * - `额度用完`、`模型没了`、`断网`、`登录过期`、`奇怪的错`：这一轮以对应的错误结束
 *
 * 其余照常回一句，写明这是线程里的第几句，好证明续上的是原来的线程。
 */

import {appendFileSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";

import type {FakeCodexBehavior} from "./install";

type Json = Record<string, unknown>;

const [, , directory = "", subcommand] = process.argv;
if (subcommand !== "app-server") {
    process.stderr.write("fake codex only knows app-server\n");
    process.exit(2);
}

const efforts = (...names: string[]): Json => ({supportedReasoningEfforts: names.map((reasoningEffort) => ({reasoningEffort, description: ""})), defaultReasoningEffort: "medium"});
/** 分两页给。`fake-small` 没有思考等级。 */
const MODELS = [
    {id: "fake-large", model: "fake-large", displayName: "Fake Large", isDefault: true, ...efforts("low", "medium", "high", "xhigh")},
    {id: "fake-quick", model: "fake-quick", displayName: "Fake Quick", isDefault: false, ...efforts("low", "medium")},
    {id: "fake-small", model: "fake-small", displayName: "Fake Small", isDefault: false, supportedReasoningEfforts: [], defaultReasoningEffort: "medium"},
];
const LIMITS = {limitId: "codex", primary: {usedPercent: 100, windowDurationMins: 300, resetsAt: 1_900_000_000}, secondary: {usedPercent: 30, windowDurationMins: 10_080, resetsAt: 1_900_500_000}};
const ERRORS: ReadonlyArray<readonly [string, string, unknown]> = [
    ["额度用完", "You've hit your usage limit.", "usageLimitExceeded"],
    ["模型没了", "The model does not exist or you do not have access to it.", "modelNotFound"],
    ["断网", "stream disconnected before completion", {responseStreamDisconnected: {httpStatusCode: null}}],
    ["登录过期", "unexpected status 401 Unauthorized", {httpConnectionFailed: {httpStatusCode: 401}}],
    ["奇怪的错", "something odd happened", "other"],
];

const behavior = (): FakeCodexBehavior => JSON.parse(readFileSync(join(directory, "behavior.json"), "utf8")) as FakeCodexBehavior;
const write = (message: Json): void => void process.stdout.write(`${JSON.stringify(message)}\n`);
const notify = (method: string, params: Json): void => write({method, params});
const pause = (ms = behavior().delayMs ?? 20): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

const threadFile = (id: string): string => join(directory, "threads", `${id}.json`);
const said = (id: string): string[] | null => {
    try {
        return JSON.parse(readFileSync(threadFile(id), "utf8")) as string[];
    } catch {
        return null;
    }
};

class RpcError extends Error {
    constructor(readonly code: number, message: string) {
        super(message);
    }
}

/** 打开着的线程：它自己的 MCP 连接，与在跑的一轮。 */
interface Thread {
    readonly mcp: Client | null;
    turn: {readonly id: string; readonly abort: AbortController} | null;
}
const threads = new Map<string, Thread>();
let requestId = 0;
/** 发给客户端、还没有回音的请求。 */
const asked = new Map<string, (reply: Json) => void>();

async function open(id: string, params: Json): Promise<Json> {
    const servers = ((params["config"] as Json | undefined)?.["mcp_servers"] ?? {}) as Record<string, {url: string; http_headers?: Record<string, string>}>;
    let mcp: Client | null = null;
    for (const [name, server] of Object.entries(servers)) {
        mcp = new Client({name: "codex-mcp-client", version: "0"});
        try {
            await mcp.connect(new StreamableHTTPClientTransport(new URL(server.url), {requestInit: {headers: server.http_headers ?? {}}}));
        } catch {
            throw new RpcError(-32603, `error creating thread: required MCP servers failed to initialize: ${name}`);
        }
    }
    threads.set(id, {mcp, turn: null});
    return {thread: {id}, model: params["model"] ?? null};
}

async function run(threadId: string, thread: Thread, text: string): Promise<void> {
    const turnId = crypto.randomUUID();
    const abort = new AbortController();
    const {signal} = abort;
    thread.turn = {id: turnId, abort};
    const history = [...(said(threadId) ?? []), text];
    writeFileSync(threadFile(threadId), JSON.stringify(history));
    const emit = (method: string, params: Json): void => {
        if (!signal.aborted) notify(method, {threadId, turnId, ...params});
    };
    const finish = (turn: Json): void => {
        thread.turn = null;
        notify("turn/completed", {threadId, turn: {id: turnId, items: [], ...turn}});
    };
    const item = async (started: Json, body?: () => Promise<Json>): Promise<void> => {
        const base = {id: `item_${crypto.randomUUID()}`, ...started};
        emit("item/started", {item: base});
        const done = body === undefined ? {} : await body();
        emit("item/completed", {item: {...base, ...done}});
    };
    const speak = async (reply: string): Promise<void> => {
        const id = `msg_${crypto.randomUUID()}`;
        emit("item/started", {item: {type: "agentMessage", id, text: ""}});
        for (const part of reply.match(/[\s\S]{1,6}/gu) ?? []) {
            emit("item/agentMessage/delta", {itemId: id, delta: part});
            await pause();
        }
        emit("item/completed", {item: {type: "agentMessage", id, text: reply}});
    };
    const call = async (tool: string, args: Json): Promise<string> => {
        const id = `call_${crypto.randomUUID()}`;
        const base = {type: "mcpToolCall", id, server: "neurobook", tool, arguments: args};
        emit("item/started", {item: {...base, status: "inProgress"}});
        try {
            const result = await thread.mcp!.callTool({name: tool, arguments: args, _meta: {callId: id}}, {signal, timeout: 360_000}) as {isError?: boolean; content: Array<{text?: string}>};
            emit("item/completed", {item: {...base, status: result.isError === true ? "failed" : "completed", result}});
            return result.content.map((part) => part.text ?? "").join("\n");
        } catch (error) {
            emit("item/completed", {item: {...base, status: "failed", error: {message: String(error)}}});
            return String(error);
        }
    };

    signal.addEventListener("abort", () => finish({status: "interrupted"}), {once: true});
    notify("turn/started", {threadId, turn: {id: turnId, status: "inProgress"}});
    await pause();

    const failure = ERRORS.find(([word]) => text.includes(word));
    if (failure !== undefined) return finish({status: "failed", error: {message: failure[1], codexErrorInfo: failure[2]}});
    if (text.includes("崩溃")) {
        await speak("我刚说到一半");
        process.exit(1);
    }
    if (text.includes("慢慢说")) {
        emit("item/agentMessage/delta", {itemId: `msg_${turnId}`, delta: "先说半句，"});
        return;
    }
    if (text.includes("想一想")) await item({type: "reasoning", summary: [], content: []}, async () => {
        await pause();
        return {summary: ["先看看这一章在讲什么。"]};
    });
    if (text.includes("子代理")) {
        const child = crypto.randomUUID();
        await item({type: "collabAgentToolCall", tool: "spawnAgent", prompt: "帮我查一下", status: "inProgress"}, async () => {
            notify("item/completed", {threadId: child, turnId: "child", item: {type: "agentMessage", id: "msg_child", text: "我是子代理"}});
            notify("turn/completed", {threadId: child, turn: {id: "child", status: "completed"}});
            await pause();
            return {status: "completed"};
        });
    }
    if (text.includes("跑命令")) await item({type: "commandExecution", command: "ls", status: "inProgress"}, async () => {
        requestId += 1;
        const id = `ask-${String(requestId)}`;
        const reply = new Promise<Json>((resolve) => asked.set(id, resolve));
        write({id, method: "item/commandExecution/requestApproval", params: {threadId, turnId, command: "ls"}});
        return (await reply)["decision"] === "accept" ? {status: "completed", exitCode: 0, aggregatedOutput: "manuscripts\n"} : {status: "declined", aggregatedOutput: ""};
    });
    const read = /读 (\S+)/u.exec(text);
    if (read !== null) await call("read", {path: `project://${read[1]!}`});
    const edit = /改 (\S+)：(.+)→(.+)/u.exec(text);
    let reply = `第 ${String(history.length)} 句：好的。`;
    if (edit !== null) reply = `第 ${String(history.length)} 句：${(await call("edit", {path: `project://${edit[1]!}`, old_string: edit[2]!, new_string: edit[3]!})).split("\n").join(" ")}`;
    await speak(reply);
    if (!signal.aborted) finish({status: "completed", error: null});
}

async function handle(method: string, params: Json): Promise<Json> {
    const known = (): readonly [string, Thread] => {
        const id = String(params["threadId"]);
        const thread = threads.get(id);
        if (thread === undefined) throw new RpcError(-32600, `thread not found: ${id}`);
        return [id, thread];
    };
    switch (method) {
        case "initialize": return {userAgent: "fake-codex/0.166.0"};
        case "account/read": return {account: behavior().loggedOut === true ? null : behavior().apiKey === true ? {type: "apiKey"} : {type: "chatgpt", email: "writer@example.com", planType: "plus"}, requiresOpenaiAuth: true};
        case "account/rateLimits/read": {
            if (behavior().limitsFail === true) throw new RpcError(-32603, "failed to fetch codex rate limits");
            const rateLimits = behavior().limits ?? LIMITS;
            return {rateLimits, rateLimitsByLimitId: {codex: rateLimits}};
        }
        case "config/read": return {config: {model: behavior().configuredModel ?? null, model_reasoning_effort: behavior().configuredEffort ?? null}};
        case "model/list": return params["cursor"] === "2" ? {data: MODELS.slice(2), nextCursor: null} : {data: MODELS.slice(0, 2), nextCursor: "2"};
        case "thread/start": return open(crypto.randomUUID(), params);
        case "thread/resume": {
            const id = String(params["threadId"]);
            if (said(id) === null) throw new RpcError(-32600, `no rollout found for thread id ${id}`);
            return open(id, params);
        }
        case "thread/memoryMode/set": {
            known();
            if (behavior().memoryModeFails === true) throw new RpcError(-32601, "unknown method");
            return {};
        }
        case "turn/start": {
            const [id, thread] = known();
            const input = params["input"] as Array<{text: string}>;
            void run(id, thread, input.map((part) => part.text).join("\n"));
            return {turn: {id: thread.turn!.id, status: "inProgress"}};
        }
        case "turn/interrupt": {
            const [, thread] = known();
            if (behavior().ignoreInterrupt !== true) thread.turn?.abort.abort();
            return {};
        }
        default: throw new RpcError(-32601, `unknown method ${method}`);
    }
}

for await (const line of createInterface({input: process.stdin})) {
    const message = JSON.parse(line) as {id?: number | string; method?: string; params?: Json; result?: Json};
    const params = message.params ?? message.result ?? {};
    appendFileSync(join(directory, "requests.jsonl"), `${JSON.stringify({pid: process.pid, method: message.method ?? `reply:${String(message.id)}`, params})}\n`);
    if (message.method === undefined) {
        asked.get(String(message.id))?.(params);
        asked.delete(String(message.id));
        continue;
    }
    if (message.id === undefined) continue;
    const {id, method} = message;
    void handle(method, params).then((result) => write({id, result}), (error: unknown) => write({id, error: {code: error instanceof RpcError ? error.code : -32603, message: error instanceof Error ? error.message : String(error)}}));
}
