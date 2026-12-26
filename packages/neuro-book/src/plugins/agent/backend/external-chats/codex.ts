/**
 * Codex 的话换成 NeuroBook 的话：线程参数、条目 → 记录、错误 → 失败码（docs/specs/agent/external-sessions.md 输出 4、6、9 到 11 与
 * “失败与恢复”），以及 `CodexRuntimeDriver` 进程驱动。纯函数字段名照 codex-cli 0.166.0 的 `app-server generate-ts`，对方发来的每个字段都当可能缺。
 */

import {homedir} from "node:os";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {resolveRuntime} from "../../shared/external-chats";
import type {ChatEvent, ChatFailure, ChatFailureCode, CodexCatalog, CodexModel, CodexOverview, CodexUsage, RuntimePick} from "../../shared/external-chats";
import {headOf} from "../external/text";
import {EXTERNAL_INSTRUCTIONS} from "./driver";
import type {ExternalRuntimeDriver, OpenSessionInput, OpenSessionResult, StartTurnInput, TurnSink} from "./driver";
import {locateCodex, startCodex} from "./process";
import type {CodexProcess} from "./process";
import {asObject, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

/** 工具结果的文字留多少。 */
export const TOOL_TEXT_BYTES = 32 * 1024;
/** 参数与结构化值编码后超过它就不存：卡片画得出工具名与结果文字就够。 */
const TOOL_VALUE_BYTES = 128 * 1024;

/** NeuroBook 的 MCP 在外部引擎配置里的名字；条目的 `server` 据此认出是自己的工具。 */
export const MCP_SERVER = "neurobook";

const INSTRUCTIONS = EXTERNAL_INSTRUCTIONS;

export interface ThreadOptions {
    readonly cwd: string;
    readonly model: string | null;
    readonly endpoint: string;
    readonly credential: string;
    readonly toolTimeoutSeconds: number;
}

/** `thread/start` 与 `thread/resume` 共用的参数。凭据在这里而不在命令行上：命令行本机谁都看得到。 */
export function threadParams({cwd, model, endpoint, credential, toolTimeoutSeconds}: ThreadOptions): JsonObject {
    return {
        cwd,
        ...(model === null ? {} : {model}),
        // 不设沙箱、从不询问：它自带的命令与补丁工具直接作用在这台电脑上，也不会停在一个没人接的询问上。
        sandbox: "danger-full-access",
        approvalPolicy: "never",
        developerInstructions: INSTRUCTIONS,
        config: {
            "memories.use_memories": false,
            "memories.generate_memories": false,
            mcp_servers: {[MCP_SERVER]: {
                url: endpoint,
                http_headers: {Authorization: `Bearer ${credential}`},
                // 起不来就不开线程，免得它没有工具还照常答。
                required: true,
                tool_timeout_sec: toolTimeoutSeconds,
                // 要不要先问由 NeuroBook 的审批设置定，问也只在它的审批卡上问一次。
                default_tools_approval_mode: "approve",
            }},
        },
    };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** 太大的值不存。 */
export function bounded(value: unknown): unknown {
    const encoded = JSON.stringify(value);
    return encoded === undefined || Buffer.byteLength(encoded) > TOOL_VALUE_BYTES ? undefined : value;
}

/** Codex 自带的工具条目：名字与参数取界面看得懂的那几样。 */
function nativeTool(item: JsonObject): {readonly name: string; readonly args: unknown; readonly result: string} | null {
    switch (item["type"]) {
        case "commandExecution": return {name: "shell", args: {command: text(item["command"])}, result: text(item["aggregatedOutput"])};
        case "fileChange": return {name: "apply_patch", args: {files: list(item["changes"]).map((change) => text(asObject(change)["path"]))}, result: ""};
        case "webSearch": return {name: "web_search", args: {query: text(item["query"])}, result: ""};
        case "dynamicToolCall": return {name: text(item["tool"]), args: item["arguments"], result: ""};
        case "collabAgentToolCall": return {name: text(item["tool"]), args: {prompt: text(item["prompt"])}, result: ""};
        case "mcpToolCall": return {name: text(item["tool"]), args: item["arguments"], result: list(asObject(item["result"])["content"]).map((part) => text(asObject(part)["text"])).filter((part) => part !== "").join("\n") || text(asObject(item["error"])["message"])};
        default: return null;
    }
}

export function itemStarted(item: JsonObject): ChatEvent | null {
    const tool = nativeTool(item);
    return tool === null ? null : {type: "tool-started", item: text(item["id"]), name: tool.name, args: bounded(tool.args) ?? {}};
}

export function itemCompleted(item: JsonObject): ChatEvent | null {
    const id = text(item["id"]);
    if (item["type"] === "agentMessage") return {type: "assistant", item: id, text: text(item["text"])};
    if (item["type"] === "reasoning") {
        const thought = [...list(item["summary"]), ...list(item["content"])].map(text).filter((part) => part !== "").join("\n\n");
        return thought === "" ? null : {type: "thought", item: id, text: thought};
    }
    const tool = nativeTool(item);
    if (tool === null) return null;
    const ok = item["status"] === "completed" && asObject(item["result"])["isError"] !== true;
    return {type: "tool-finished", item: id, ok, text: headOf(tool.result, TOOL_TEXT_BYTES)};
}

const HTTP_KINDS = ["httpConnectionFailed", "responseStreamConnectionFailed", "responseStreamDisconnected", "responseTooManyFailedAttempts"] as const;

/** 一轮失败时 Codex 给的错误（`TurnError`）。 */
export function turnFailure(error: JsonObject): ChatFailure {
    const detail = text(error["message"]);
    const info = error["codexErrorInfo"];
    const failure = (code: ChatFailureCode): ChatFailure => ({code, ...(detail === "" ? {} : {detail: headOf(detail, 2048)})});
    if (info === "usageLimitExceeded" || info === "rateLimitExceeded") return failure("usage-limit");
    if (info === "modelNotFound") return failure("model-unavailable");
    if (info === "unauthorized") return failure("not-logged-in");
    for (const kind of HTTP_KINDS) {
        const details = asObject(info)[kind];
        if (details === undefined) continue;
        const status = asObject(details)["httpStatusCode"];
        return failure(status === 401 ? "not-logged-in" : status === 429 ? "usage-limit" : "network");
    }
    return failure("failed");
}

/** 开、续线程或交话失败。Codex 对这几种只给文字，没有码。 */
export function requestFailure(error: unknown, step: "thread" | "turn"): ChatFailure {
    const detail = headOf(error instanceof Error ? error.message : String(error), 2048);
    if (error instanceof CodexRpcError && error.reason !== "rejected") return {code: "start-failed", detail};
    if (/no rollout found|thread not found/iu.test(detail)) return {code: "thread-gone", detail};
    if (step === "thread" && /required MCP servers? failed/iu.test(detail)) return {code: "tools-unavailable", detail};
    return {code: "failed", detail};
}

const name = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** `model/list` 的一项；认不出名字的不列。 */
export function catalogModel(value: unknown): CodexModel | null {
    const model = asObject(value);
    // 交给 `turn/start` 的是 `model`；`id` 是这条预设的名字，两者通常相同。
    const id = name(model["model"]) ?? name(model["id"]);
    if (id === null) return null;
    const efforts = list(model["supportedReasoningEfforts"]).map((option) => name(asObject(option)["reasoningEffort"])).filter((effort) => effort !== null);
    const preferred = name(model["defaultReasoningEffort"]);
    return {id, name: name(model["displayName"]) ?? id, efforts, defaultEffort: preferred !== null && efforts.includes(preferred) ? preferred : null, isDefault: model["isDefault"] === true};
}

/** `config/read` 里用户自己写的模型与思考等级。 */
export function configuredPick(response: JsonObject): CodexCatalog["configured"] {
    const config = asObject(response["config"]);
    return {model: name(config["model"]), effort: name(config["model_reasoning_effort"])};
}

/** `account/read` 里的账号；没有登录为 null。 */
export function accountOf(response: JsonObject): CodexOverview["account"] {
    if (response["account"] == null) return null;
    const account = asObject(response["account"]);
    return {kind: account["type"] === "chatgpt" ? "chatgpt" : account["type"] === "apiKey" ? "api-key" : "other", email: name(account["email"]), plan: name(account["planType"])};
}

/** `account/rateLimits/read`：主限额在前，个别模型另算的跟在后面。没有窗口的一组不列。 */
export function usageOf(response: JsonObject): CodexUsage {
    const main = asObject(response["rateLimits"]);
    const others = Object.entries(asObject(response["rateLimitsByLimitId"])).filter(([id]) => id !== (main["limitId"] ?? "codex"));
    const windows = (limits: JsonObject) => [limits["primary"], limits["secondary"]].map(asObject).flatMap((window) => {
        const usedPercent = number(window["usedPercent"]);
        const resetsAt = number(window["resetsAt"]);
        return usedPercent === null ? [] : [{minutes: number(window["windowDurationMins"]), usedPercent: Math.min(100, Math.max(0, usedPercent)), resetsAt: resetsAt === null ? null : resetsAt * 1000}];
    });
    const limits = [
        {name: null, windows: windows(main)},
        ...others.map(([id, value]) => ({name: name(asObject(value)["limitName"]) ?? id, windows: windows(asObject(value))})),
    ].filter((limit) => limit.windows.length > 0);
    return limits.length === 0 ? {state: "none"} : {state: "ready", limits};
}

/** 限额的恢复时刻（毫秒）：取已经用满的那几个窗口里最晚的；看不出为 null。 */
export function limitResetsAt(response: JsonObject): number | null {
    const limits = asObject(response["rateLimits"]);
    const full = [limits["primary"], limits["secondary"]].map(asObject).filter((window) => Number(window["usedPercent"]) >= 100 && typeof window["resetsAt"] === "number");
    return full.length === 0 ? null : Math.max(...full.map((window) => window["resetsAt"] as number)) * 1000;
}

/**
 * Codex 向客户端要的应答。命令与补丁的询问在 `approvalPolicy: "never"` 下本不该来，来了就同意（external-sessions.md 输出 6）；MCP 服务器
 * 的提问没有人能填，回拒绝；其余回“不支持”。
 */
export function answer(method: string): JsonObject {
    switch (method) {
        case "item/commandExecution/requestApproval":
        case "item/fileChange/requestApproval": return {decision: "accept"};
        case "execCommandApproval":
        case "applyPatchApproval": return {decision: "approved"};
        case "mcpServer/elicitation/request": return {action: "decline", content: null, _meta: null};
        default: throw new Error(`NeuroBook does not support ${method}`);
    }
}

// ─── Codex 进程驱动 ────────────────────────────────────────────────────

/** 开线程要等 Codex 把用户自己配的 MCP 也连一遍。 */
const THREAD_MS = 90_000;
const REQUEST_MS = 30_000;
/** 模型清单至多翻这么多页：对方一直给下一页时不会没完。 */
const MODEL_PAGES = 10;
const NO_PICK: RuntimePick = {model: null, effort: null};

interface CodexActiveTurn {
    turnId: string | null;
    readonly sink: TurnSink;
}

interface CodexConnection {
    readonly process: CodexProcess;
    readonly executable: string;
    catalog: CodexCatalog;
    /** 线程 id → 对话 id。 */
    readonly threads: Map<string, string>;
    /** 对话 id → 当前在跑的一轮。 */
    readonly activeTurns: Map<string, CodexActiveTurn>;
}

type PreparedCodex = {readonly ok: true; readonly connection: CodexConnection} | {readonly ok: false; readonly failure: ChatFailure};

export interface CodexDriverOptions {
    readonly clock: RuntimeClock;
    readonly env: NodeJS.ProcessEnv;
    readonly idleMs: number;
    readonly executable: () => string;
    readonly hasBusyChats: () => boolean;
    readonly onProcessLost: (activeChatIds: ReadonlySet<string>) => void;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** `missing`：要登录而没登录。用自己的模型服务、不需要登录的配置没有账号，也不算没登录。 */
async function readAccount(codex: CodexProcess): Promise<{readonly account: CodexOverview["account"]; readonly missing: boolean}> {
    const response = await codex.rpc.request("account/read", {refreshToken: false}, REQUEST_MS);
    const account = accountOf(response);
    return {account, missing: account === null && response["requiresOpenaiAuth"] === true};
}

/** 模型清单与用户 Codex 配置里写的那一份。不是 OpenAI 账号（自己配的服务商）时没有清单可核对。 */
async function readCatalog(codex: CodexProcess, account: boolean): Promise<CodexCatalog> {
    const configured = configuredPick(await codex.rpc.request("config/read", {includeLayers: false}, REQUEST_MS).catch((): JsonObject => ({})));
    const models: CodexCatalog["models"] = [];
    let cursor: string | null = null;
    for (let page = 0; account && page < MODEL_PAGES; page += 1) {
        const listed: JsonObject = await codex.rpc.request("model/list", cursor === null ? {} : {cursor}, REQUEST_MS).catch((): JsonObject => ({}));
        if (Array.isArray(listed["data"])) models.push(...listed["data"].map(catalogModel).filter((model) => model !== null));
        cursor = typeof listed["nextCursor"] === "string" ? listed["nextCursor"] : null;
        if (cursor === null) break;
    }
    return {models, configured};
}

/** 只有 ChatGPT 账号有套餐额度；取不到不影响别的，照实说没取到。 */
async function readUsage(codex: CodexProcess, account: CodexOverview["account"]): Promise<CodexUsage> {
    if (account?.kind !== "chatgpt") return {state: "none"};
    return codex.rpc.request("account/rateLimits/read", {}, REQUEST_MS).then(usageOf, (error: unknown) => ({state: "failed", detail: headOf(error instanceof Error ? error.message : String(error), 2048)}));
}

export class CodexRuntimeDriver implements ExternalRuntimeDriver {
    readonly runtime = "codex" as const;
    readonly clientName = "Codex";

    #connecting: Promise<PreparedCodex> | null = null;
    #connection: CodexConnection | null = null;
    /** 最近一次起来的那个程序是什么版本：没登录时进程已经关了，设置页照样写得出。 */
    #version: {readonly executable: string; readonly version: string | null} | null = null;
    #cancelIdle: () => void = () => undefined;
    #stopping = false;

    constructor(private readonly options: CodexDriverOptions) {}

    async prepare(): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}> {
        const prepared = await this.#ready();
        return prepared.ok ? {ok: true, catalog: prepared.connection.catalog} : prepared;
    }

    async overview(reconnect: boolean): Promise<CodexOverview> {
        if (reconnect) this.closeWhenIdle();
        const prepared = await this.#ready();
        const executable = prepared.ok ? prepared.connection.executable : (await locateCodex(this.options.executable(), this.options.env)).executable;
        const at = this.options.clock.now();
        const unusable = (failure: ChatFailure): CodexOverview => ({
            executable,
            version: this.#version?.executable === executable ? this.#version.version : null,
            failure,
            account: null,
            catalog: {models: [], configured: NO_PICK},
            usage: {state: "none"},
            at,
        });
        if (!prepared.ok) return unusable(prepared.failure);
        const {connection} = prepared;
        try {
            const {account} = await readAccount(connection.process);
            const [catalog, usage] = await Promise.all([readCatalog(connection.process, account !== null), readUsage(connection.process, account)]);
            if (catalog.models.length > 0 || account === null) connection.catalog = catalog;
            return {executable, version: connection.process.version, failure: null, account, catalog: connection.catalog, usage, at};
        } catch (error) {
            return unusable({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
    }

    hasOpenSession(chatId: string, sessionId: string): boolean {
        return this.#connection?.threads.get(sessionId) === chatId;
    }

    async openSession(input: OpenSessionInput): Promise<OpenSessionResult> {
        const prepared = await this.#connect();
        if (!prepared.ok) return prepared;
        const {connection} = prepared;
        const pick = resolveRuntime(connection.catalog, [input.chatPick, input.defaults]);
        if (input.existingSessionId !== null && connection.threads.get(input.existingSessionId) === input.chatId) {
            return {ok: true, sessionId: input.existingSessionId, catalog: connection.catalog, pick};
        }
        const {rpc} = connection.process;
        const params = threadParams({
            cwd: input.cwd,
            model: pick.model,
            endpoint: input.endpoint,
            credential: input.credential,
            toolTimeoutSeconds: input.toolTimeoutSeconds,
        });
        const start = (): Promise<JsonObject> => rpc.request("thread/start", params, THREAD_MS);
        let opened: JsonObject;
        try {
            opened = input.existingSessionId === null
                ? await start()
                : await rpc.request("thread/resume", {...params, threadId: input.existingSessionId, excludeTurns: true}, THREAD_MS).catch(async (error: unknown) => {
                    // Codex 一句话都没说过的线程可能还没存盘：续不上也没丢什么，开一个新的。
                    if (input.hasPriorReply || requestFailure(error, "thread").code !== "thread-gone") throw error;
                    return start();
                });
        } catch (error) {
            return {ok: false, failure: requestFailure(error, "thread")};
        }
        const thread = asObject(opened["thread"])["id"];
        if (typeof thread !== "string") return {ok: false, failure: {code: "failed", detail: "Codex did not return a thread id"}};
        try {
            await rpc.request("thread/memoryMode/set", {threadId: thread, mode: "disabled"}, REQUEST_MS);
        } catch (error) {
            return {ok: false, failure: {code: "memory-not-isolated", detail: error instanceof Error ? error.message : String(error)}};
        }
        connection.threads.set(thread, input.chatId);
        return {ok: true, sessionId: thread, catalog: connection.catalog, pick};
    }

    async startTurn({chatId, sessionId, text, pick, sink}: StartTurnInput): Promise<void> {
        const connection = this.#connection;
        if (connection === null || connection.threads.get(sessionId) !== chatId) {
            sink.onFinished("failed", {code: "start-failed", detail: "the Codex thread is not connected"});
            return;
        }
        const active: CodexActiveTurn = {turnId: null, sink};
        connection.activeTurns.set(chatId, active);
        try {
            // 模型与等级每一轮都写：Codex 把它们当作“这一轮与之后”的值，不写就是沿用上一轮的。
            const started = await connection.process.rpc.request("turn/start", {
                threadId: sessionId,
                input: [{type: "text", text, text_elements: []}],
                ...(pick.model === null ? {} : {model: pick.model}),
                ...(pick.effort === null ? {} : {effort: pick.effort}),
            }, REQUEST_MS);
            if (!sink.active()) {
                if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
                return;
            }
            const id = asObject(started["turn"])["id"];
            if (typeof id === "string" && active.turnId === null) active.turnId = id;
            if (sink.stopping() && active.turnId !== null) this.interruptTurn(chatId, sessionId);
        } catch (error) {
            if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
            if (!sink.active()) return;
            if (error instanceof CodexRpcError && error.reason === "closed") return;
            if (sink.stopping()) sink.onFinished("stopped");
            else sink.onFinished("failed", requestFailure(error, "turn"));
        }
    }

    interruptTurn(chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null || sessionId === null) return;
        const turnId = connection.activeTurns.get(chatId)?.turnId ?? null;
        if (turnId === null) return;
        void connection.process.rpc.request("turn/interrupt", {threadId: sessionId, turnId}, REQUEST_MS).catch(() => undefined);
    }

    async limitResetsAt(): Promise<number | null> {
        const response = await this.#connection?.process.rpc.request("account/rateLimits/read", {}, REQUEST_MS).catch(() => undefined);
        return response === undefined ? null : limitResetsAt(response);
    }

    forgetChat(chatId: string): void {
        const connection = this.#connection;
        if (connection === null) return;
        connection.activeTurns.delete(chatId);
        for (const [thread, id] of [...connection.threads]) {
            if (id === chatId) connection.threads.delete(thread);
        }
    }

    cancelIdle(): void {
        this.#cancelIdle();
    }

    scheduleIdle(): void {
        this.#cancelIdle();
        this.#cancelIdle = this.options.clock.schedule(() => this.closeWhenIdle(), this.options.idleMs);
    }

    closeWhenIdle(): void {
        const connection = this.#connection;
        if (connection === null || this.options.hasBusyChats()) return;
        this.#lost(connection);
        void connection.process.terminate();
    }

    async stop(): Promise<void> {
        this.#stopping = true;
        const connection = this.#connection;
        const connecting = this.#connecting;
        this.#connection = null;
        this.#cancelIdle();
        await connection?.process.terminate();
        await connecting;
    }

    // ─── 内部 ───────────────────────────────────────────────────────────

    async #ready(): Promise<PreparedCodex> {
        const running = this.#connection;
        if (running !== null) {
            const [login, {executable}] = await Promise.all([readAccount(running.process).catch(() => null), locateCodex(this.options.executable(), this.options.env)]);
            const missing = login?.missing === true;
            // 退出了登录的也关：登录回来之后要新起的进程才认。
            if (this.#connection === running && (missing || executable !== running.executable)) this.closeWhenIdle();
            if (missing) return {ok: false, failure: {code: "not-logged-in"}};
        }
        const prepared = await this.#connect();
        if (prepared.ok) this.scheduleIdle();
        return prepared;
    }

    #connect(): Promise<PreparedCodex> {
        if (this.#connection !== null) return Promise.resolve({ok: true, connection: this.#connection});
        return (this.#connecting ??= this.#open().finally(() => {
            this.#connecting = null;
        }));
    }

    async #open(): Promise<PreparedCodex> {
        const failed = (failure: ChatFailure): PreparedCodex => ({ok: false, failure});
        const located = await locateCodex(this.options.executable(), this.options.env);
        if (located.executable === null) return failed({code: located.failure});
        const {executable} = located;
        const threads = new Map<string, string>();
        const activeTurns = new Map<string, CodexActiveTurn>();
        let codex: CodexProcess;
        try {
            codex = await startCodex(executable, {
                cwd: homedir(),
                env: this.options.env,
                clock: this.options.clock,
                onNotification: (method, params) => this.#notified(threads, activeTurns, method, params),
                onRequest: answer,
            });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.options.report("codex-start-failed", "the Codex process did not start", {message: detail});
            return failed({code: "start-failed", detail});
        }
        this.#version = {executable, version: codex.version};
        let connection: CodexConnection;
        try {
            const {account, missing} = await readAccount(codex);
            if (missing) {
                await codex.terminate();
                return failed({code: "not-logged-in"});
            }
            connection = {process: codex, executable, catalog: await readCatalog(codex, account !== null), threads, activeTurns};
        } catch (error) {
            await codex.terminate();
            return failed({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
        if (this.#stopping) {
            await codex.terminate();
            return failed({code: "start-failed"});
        }
        this.#connection = connection;
        void codex.ended.then(() => this.#lost(connection));
        return {ok: true, connection};
    }

    #lost(connection: CodexConnection): void {
        if (this.#connection !== connection) return;
        this.#connection = null;
        this.#cancelIdle();
        connection.activeTurns.clear();
        this.options.onProcessLost(new Set(connection.threads.values()));
    }

    #notified(threads: ReadonlyMap<string, string>, activeTurns: Map<string, CodexActiveTurn>, method: string, params: JsonObject): void {
        const chatId = typeof params["threadId"] === "string" ? threads.get(params["threadId"]) : undefined;
        const active = chatId === undefined ? undefined : activeTurns.get(chatId);
        if (chatId === undefined || active === undefined || !active.sink.active()) return;
        const turnId = params["turnId"] ?? asObject(params["turn"])["id"];
        if (typeof turnId === "string") {
            if (active.turnId === null) active.turnId = turnId;
            else if (active.turnId !== turnId) return;
        }
        switch (method) {
            case "item/agentMessage/delta": {
                const {itemId, delta} = params;
                if (typeof itemId === "string" && typeof delta === "string") active.sink.onDelta("text", itemId, delta);
                return;
            }
            case "item/reasoning/summaryTextDelta":
            case "item/reasoning/textDelta": {
                const {itemId, delta} = params;
                if (typeof itemId === "string" && typeof delta === "string") active.sink.onDelta("thinking", itemId, delta);
                return;
            }
            case "item/started": {
                const event = itemStarted(asObject(params["item"]));
                if (event !== null) active.sink.onEvent(event);
                return;
            }
            case "item/completed": {
                const item = asObject(params["item"]);
                if (item["server"] === MCP_SERVER && active.sink.answered.has(String(item["id"]))) return;
                const event = itemCompleted(item);
                if (event !== null) active.sink.onEvent(event);
                return;
            }
            case "turn/completed": {
                activeTurns.delete(chatId);
                const {status, error} = asObject(params["turn"]);
                const outcome = active.sink.stopping() || status === "interrupted" ? "stopped" : status === "failed" ? "failed" : "completed";
                active.sink.onFinished(outcome, outcome === "failed" ? turnFailure(asObject(error)) : undefined);
                return;
            }
            default: return;
        }
    }
}
