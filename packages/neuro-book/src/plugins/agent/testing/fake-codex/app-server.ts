/**
 * 假的 `codex app-server`（codex-cli 0.166.0 的协议形状），由 `install.ts` 写的包装起。线程存盘，进程换了也能续；不调模型，用户的话里
 * 有哪个词就演哪一段：
 *
 * - `读 <文件>`、`改 <文件>：<原文>→<新文>`：真的经 HTTP 调线程配置里的 MCP，带凭据与 `_meta.callId`
 * - `想一想`：先发思考；`子代理`：另一个线程也说话、也结束一轮；`跑命令`：自带工具，并来要越权批准
 * - `慢慢说`：说一半等着，直到中断；`先别出声`：一个字不说，等着中断；`崩溃`：说一半进程退出
 * - `额度用完`、`模型没了`、`断网`、`登录过期`、`奇怪的错`：这一轮以对应的错误结束
 *
 * 其余照常回一句，写明这是线程里的第几句，好证明续上的是原来的线程。
 */

import {appendFileSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";

import type {FakeCodexBehavior} from "./install";

/** 用户的话里写裸文件名时当作作品里的文件，写了方案的地址照原样。 */
const addressOf = (path: string): string => (path.includes("://") ? path : `project://${path}`);

type Json = Record<string, unknown>;

const [, , directory = "", subcommand] = process.argv;
if (subcommand === "login") {
    appendFileSync(join(directory, "requests.jsonl"), `${JSON.stringify({pid: process.pid, method: "cli:login", params: {}})}\n`);
    const current = JSON.parse(readFileSync(join(directory, "behavior.json"), "utf8")) as FakeCodexBehavior;
    const holdMs = current.loginHoldMs ?? 0;
    const exitCode = current.loginExitCode ?? 0;
    if (holdMs > 0) {
        setTimeout(() => process.exit(exitCode), holdMs);
        await new Promise<never>(() => undefined);
    }
    process.exit(exitCode);
}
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
const write = (message: Json): void => {
    try {
        process.stdout.write(`${JSON.stringify(message)}\n`);
    } catch {
        // 测试模拟 fd 1 已关闭但进程未退出时忽略写入异常。
    }
};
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

/** 打开着的线程：它自己的 MCP 连接、工作目录与在跑的一轮。 */
interface Thread {
    readonly mcp: Client | null;
    readonly mcpServerName: string;
    readonly cwd: string;
    turn: {readonly id: string; readonly abort: AbortController} | null;
}
const threads = new Map<string, Thread>();
let requestId = 0;
/** 发给客户端、还没有回音的请求。 */
const asked = new Map<string, (reply: Json) => void>();

async function open(id: string, params: Json): Promise<Json> {
    const servers = ((params["config"] as Json | undefined)?.["mcp_servers"] ?? {}) as Record<string, {url: string; http_headers?: Record<string, string>}>;
    let mcp: Client | null = null;
    let mcpServerName = "neurobook_chat";
    for (const [name, server] of Object.entries(servers)) {
        mcpServerName = name;
        mcp = new Client({name: "codex-mcp-client", version: "0"});
        try {
            await mcp.connect(new StreamableHTTPClientTransport(new URL(server.url), {requestInit: {headers: server.http_headers ?? {}}}));
        } catch {
            throw new RpcError(-32603, `error creating thread: required MCP servers failed to initialize: ${name}`);
        }
    }
    const cwd = typeof params["cwd"] === "string" ? params["cwd"] : process.cwd();
    threads.set(id, {mcp, mcpServerName, cwd, turn: null});
    return {thread: {id}, model: params["model"] ?? null};
}

async function run(threadId: string, thread: Thread, text: string, localImages: readonly string[], requestedModel: string | null): Promise<void> {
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
        if (thread.turn?.id === turnId) thread.turn = null;
        notify("turn/completed", {threadId, turn: {id: turnId, items: [], ...turn}});
        if (behavior().emitThreadClosed === true && turn["status"] === "completed") {
            notify("thread/closed", {threadId});
        }
    };
    const item = async (started: Json, body?: () => Promise<Json>): Promise<void> => {
        const base = {id: `item_${crypto.randomUUID()}`, ...started};
        emit("item/started", {item: base});
        const done = body === undefined ? {} : await body();
        emit("item/completed", {item: {...base, ...done}});
    };
    const speak = async (reply: string, existingId?: string): Promise<void> => {
        const id = existingId ?? `msg_${crypto.randomUUID()}`;
        if (existingId === undefined) emit("item/started", {item: {type: "agentMessage", id, text: ""}});
        for (const part of reply.match(/[\s\S]{1,6}/gu) ?? []) {
            emit("item/agentMessage/delta", {itemId: id, delta: part});
            await pause();
        }
        emit("item/completed", {item: {type: "agentMessage", id, text: existingId === undefined ? reply : `抢先${reply}`}});
    };
    const call = async (tool: string, args: Json): Promise<string> => {
        const id = `call_${crypto.randomUUID()}`;
        const base = {type: "mcpToolCall", id, server: thread.mcpServerName, tool, arguments: args};
        emit("item/started", {item: {...base, status: "inProgress"}});
        try {
            const result = await thread.mcp!.callTool({name: tool, arguments: args, _meta: {callId: id}}, {signal, timeout: 360_000}) as {isError?: boolean; content: Array<{text?: string; type?: string}>};
            emit("item/completed", {item: {...base, status: result.isError === true ? "failed" : "completed", result}});
            return result.content.map((part) => part.text ?? (part.type === "image" ? "[image]" : "")).filter((part) => part !== "").join("\n");
        } catch (error) {
            emit("item/completed", {item: {...base, status: "failed", error: {message: String(error)}}});
            return String(error);
        }
    };

    signal.addEventListener("abort", () => finish({status: "interrupted"}), {once: true});
    const earlyMsgId = behavior().earlyDeltaBeforeTurnStartResponse === true ? `msg_early_${turnId}` : undefined;
    notify("turn/started", {threadId, turn: {id: turnId, status: "inProgress"}});
    if (earlyMsgId !== undefined) {
        emit("item/started", {item: {type: "agentMessage", id: earlyMsgId, text: ""}});
        emit("item/agentMessage/delta", {itemId: earlyMsgId, delta: "抢先"});
    }
    await pause();

    const rerouted = behavior().rerouteModelTo;
    if (typeof rerouted === "string" && rerouted !== "") {
        notify("model/rerouted", {threadId, turnId, fromModel: requestedModel ?? "fake-large", toModel: rerouted});
    }

    const failure = ERRORS.find(([word]) => text.includes(word));
    if (failure !== undefined) return finish({status: "failed", error: {message: failure[1], codexErrorInfo: failure[2]}});
    if (text.includes("崩溃")) {
        await speak("我刚说到一半");
        process.exit(1);
    }
    if (behavior().stdoutCloseWithoutExit === true || text.includes("断流不退")) {
        emit("item/agentMessage/delta", {itemId: `msg_${turnId}`, delta: "管道断了"});
        try {
            // 持续吐出超过单行上限的无换行字节流且不退出进程，模拟失去 JSON-RPC 成帧能力但子进程挂死的故障。
            process.stdout.write(Buffer.alloc(32 * 1024 * 1024 + 4096, 0x78));
        } catch {
            // 宿主销毁管道后忽略 EPIPE。
        }
        setTimeout(() => process.exit(0), 30_000);
        return;
    }
    if (text.includes("先别出声")) return;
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
    if (text.includes("搜网页")) {
        await item({type: "webSearch", query: "雾港航线"}, async () => {
            await pause();
            return {action: {type: "search", query: "雾港航线"}};
        });
    }
    if (text.includes("改补丁")) {
        await item({type: "fileChange", status: "inProgress", changes: [{path: "chapter.md", kind: {type: "update"}, diff: "@@ -1 +1 @@\n-林小满推开门。\n+林小满推开了窗。"}]}, async () => {
            await pause();
            return {status: "completed"};
        });
    }
    const localView = /看本地图 (\S+)/u.exec(text);
    if (localView !== null) {
        const imgPath = join(thread.cwd, localView[1]!);
        await item({type: "imageView", path: imgPath}, async () => {
            await pause();
            return {};
        });
    }
    if (text.includes("跑命令")) await item({type: "commandExecution", command: "ls", status: "inProgress"}, async () => {
        requestId += 1;
        const id = `ask-${String(requestId)}`;
        const reply = new Promise<Json>((resolve) => asked.set(id, resolve));
        write({id, method: "item/commandExecution/requestApproval", params: {threadId, turnId, command: "ls"}});
        return (await reply)["decision"] === "accept" ? {status: "completed", exitCode: 0, aggregatedOutput: "manuscripts\n"} : {status: "declined", aggregatedOutput: ""};
    });
    const concurrentRead = /并发读 (\S+) (\S+)/u.exec(text);
    if (concurrentRead !== null) {
        await Promise.all([
            call("read", {path: addressOf(concurrentRead[1]!)}),
            call("read", {path: addressOf(concurrentRead[2]!)}),
        ]);
    } else {
        const read = /读 (\S+)/u.exec(text);
        if (read !== null) await call("read", {path: addressOf(read[1]!)});
    }
    const edit = /改 (\S+)：(.+)→(.+)/u.exec(text);
    const imageSummary = localImages.length === 0
        ? ""
        : ` [收到本地图片 ${String(localImages.length)} 张:${localImages.map((imgPath) => `${String(statSync(imgPath).size)}B`).join(",")}]`;
    let reply = `第 ${String(history.length)} 句：好的。${imageSummary}`;
    if (edit !== null) reply = `第 ${String(history.length)} 句：${(await call("edit", {path: addressOf(edit[1]!), old_string: edit[2]!, new_string: edit[3]!})).split("\n").join(" ")}${imageSummary}`;
    await speak(reply, earlyMsgId);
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
        case "model/list": {
            const current = behavior();
            if (params["cursor"] === "2" && current.modelListSecondPageFails === true) {
                throw new RpcError(-32603, "transient model catalog page failure");
            }
            const models = current.textOnlySmall === true
                ? MODELS.map((entry) => (entry.id === "fake-small" ? {...entry, inputModalities: ["text"]} : {...entry, inputModalities: ["text", "image"]}))
                : MODELS;
            return params["cursor"] === "2" ? {data: models.slice(2), nextCursor: null} : {data: models.slice(0, 2), nextCursor: "2"};
        }
        case "thread/start": return open(crypto.randomUUID(), params);
        case "thread/resume": {
            const id = String(params["threadId"]);
            if (said(id) === null) throw new RpcError(-32600, `no rollout found for thread id ${id}`);
            const existing = threads.get(id);
            if (behavior().steerIntoRetiredTurn === true && existing?.turn !== null && existing !== undefined) {
                return {thread: {id}, model: params["model"] ?? null};
            }
            return open(id, params);
        }
        case "thread/unsubscribe": {
            const [id, thread] = known();
            if (behavior().steerIntoRetiredTurn === true) {
                throw new RpcError(-32603, "cannot unsubscribe active turn");
            }
            const oldTurnId = thread.turn?.id ?? null;
            threads.delete(id);
            if (behavior().lateFinishAfterUnsubscribe === true && oldTurnId !== null) {
                setTimeout(() => {
                    notify("item/agentMessage/delta", {threadId: id, turnId: oldTurnId, itemId: `msg_${oldTurnId}`, delta: "【旧轮迟到残影】"});
                    notify("turn/completed", {threadId: id, turn: {id: oldTurnId, status: "completed", items: []}});
                }, 15);
            }
            return {status: "unsubscribed"};
        }
        case "thread/memoryMode/set": {
            known();
            if (behavior().memoryModeFails === true) throw new RpcError(-32601, "unknown method");
            return {};
        }
        case "turn/start": {
            const [id, thread] = known();
            if (behavior().steerIntoRetiredTurn === true && thread.turn !== null) {
                return {turn: {id: thread.turn.id, status: "inProgress"}};
            }
            const input = Array.isArray(params["input"]) ? params["input"] as Array<{type?: string; text?: string; path?: string}> : [];
            const text = input.flatMap((part) => (typeof part.text === "string" ? [part.text] : [])).join("\n");
            const localImages = input.flatMap((part) => (part.type === "localImage" && typeof part.path === "string" ? [part.path] : []));
            void run(id, thread, text, localImages, typeof params["model"] === "string" ? params["model"] : null);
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
