/**
 * Codex 的话换成 NeuroBook 的话：线程参数、条目 → 记录、错误 → 失败码（docs/specs/agent/external-sessions.md 输出 4、6、9 到 11、25 与
 * “失败与恢复”），以及 `CodexRuntimeDriver` 进程驱动。纯函数字段名照 codex-cli 0.166.0 的 `app-server generate-ts`，对方发来的每个字段都当可能缺。
 */

import {homedir} from "node:os";

import type {ToolImage} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {applyExternalModelSettings, resolveRuntime} from "../../shared/external-chats";
import type {ChatEvent, ChatFailure, ChatFailureCode, CodexCatalog, CodexModel, CodexOverview, CodexUsage, RuntimePick} from "../../shared/external-chats";
import {headOf} from "../external/text";
import {EMBEDDED_MCP_SERVER, externalInstructions, isNeurobookMcpServer} from "./driver";
import type {ExternalRuntimeDriver, OpenSessionInput, OpenSessionResult, StartTurnInput, TurnSink} from "./driver";
import type {TurnInputPart} from "./media";
import {locateCodex, spawnOfficialLogin, startCodex} from "./process";
import type {CodexProcess, OfficialLoginRun} from "./process";
import {asObject, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

/** 工具结果的文字留多少。 */
export const TOOL_TEXT_BYTES = 32 * 1024;
/** 参数与结构化值编码后超过它就不存：卡片画得出工具名与结果文字就够。 */
const TOOL_VALUE_BYTES = 128 * 1024;

/** NeuroBook 的 MCP 在外部引擎内嵌会话配置里的专用名字，不与用户全局 `[mcp_servers.neurobook]` 撞名。 */
export const MCP_SERVER = EMBEDDED_MCP_SERVER;

export interface ThreadOptions {
    readonly cwd: string;
    readonly cwdKind?: "project" | "home";
    readonly model: string | null;
    readonly endpoint: string;
    readonly credential: string;
    readonly toolTimeoutSeconds: number;
    readonly persona?: string;
    readonly history?: string;
}

/** `thread/start` 与 `thread/resume` 共用的参数。凭据在这里而不在命令行上：命令行本机谁都看得到。 */
export function threadParams({cwd, cwdKind = "project", model, endpoint, credential, toolTimeoutSeconds, persona, history}: ThreadOptions): JsonObject {
    return {
        cwd,
        ...(model === null ? {} : {model}),
        // 不设沙箱、从不询问：它自带的命令与补丁工具直接作用在这台电脑上，也不会停在一个没人接的询问上。
        sandbox: "danger-full-access",
        approvalPolicy: "never",
        developerInstructions: externalInstructions(cwdKind, persona, history),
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

/** 把有序图文输入段转换成 Codex `turn/start` 的 `input` 数组（省略不兼容部分模型的 `detail: "low"`）。 */
export function codexTurnInput(parts: readonly TurnInputPart[], fallbackText: string): readonly JsonObject[] {
    if (parts.length === 0) return [{type: "text", text: fallbackText, text_elements: []}];
    const items = parts.flatMap((part): JsonObject[] => {
        if (part.kind === "image") return [{type: "localImage", path: part.path}];
        return part.text === "" ? [] : [{type: "text", text: part.text, text_elements: []}];
    });
    return items.length > 0 ? items : [{type: "text", text: fallbackText, text_elements: []}];
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const name = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** 太大的值不存。 */
export function bounded(value: unknown): unknown {
    const encoded = JSON.stringify(value);
    return encoded === undefined || Buffer.byteLength(encoded) > TOOL_VALUE_BYTES ? undefined : value;
}

/** 将 Codex `fileChange.changes` 合成 `nb-agent-ui` `apply_patch` 渲染器识别的补丁格式，保留增删行数与逐行差异。 */
export function synthesizeFileChangePatch(changes: readonly unknown[]): string {
    const sections: string[] = [];
    for (const raw of changes) {
        const change = asObject(raw);
        const path = text(change["path"]).trim();
        if (path === "") continue;
        const kindObj = asObject(change["kind"]);
        const rawKind = (text(change["kind"]) || text(kindObj["type"])).toLowerCase();
        const op = rawKind === "add" || rawKind === "create" ? "Add" : rawKind === "delete" || rawKind === "remove" ? "Delete" : "Update";
        const rawDiff = text(change["diff"]) || text(change["patch"]);
        const bodyLines = rawDiff === ""
            ? []
            : rawDiff.split("\n").filter((line) => !line.startsWith("diff --git ") && !line.startsWith("index ") && !line.startsWith("--- ") && !line.startsWith("+++ "));
        sections.push(bodyLines.length > 0 ? `*** ${op} File: ${path}\n${bodyLines.join("\n")}` : `*** ${op} File: ${path}`);
    }
    return headOf(sections.join("\n"), TOOL_TEXT_BYTES);
}

/** Codex 自带的工具条目：名字与参数取界面看得懂的那几样。 */
function nativeTool(item: JsonObject, fallbackCommandOutput = ""): {readonly name: string; readonly args: unknown; readonly result: string; readonly hasStatus: boolean} | null {
    switch (item["type"]) {
        case "commandExecution": {
            const cwd = name(item["cwd"]);
            const exitCode = number(item["exitCode"]);
            const output = text(item["aggregatedOutput"]) || fallbackCommandOutput;
            return {
                name: "shell",
                args: {command: text(item["command"]), ...(cwd === null ? {} : {cwd}), ...(exitCode === null ? {} : {exitCode})},
                result: output,
                hasStatus: true,
            };
        }
        case "fileChange": {
            const changes = list(item["changes"]);
            const files = changes.map((change) => text(asObject(change)["path"])).filter((file) => file !== "");
            const patch = synthesizeFileChangePatch(changes);
            return {
                name: "apply_patch",
                args: {files, ...(patch === "" ? {} : {patch})},
                result: "",
                hasStatus: true,
            };
        }
        case "webSearch":
            return {name: "web_search", args: {query: text(item["query"])}, result: "", hasStatus: false};
        case "imageView":
            return {name: "view_image", args: {path: text(item["path"])}, result: "", hasStatus: false};
        case "dynamicToolCall":
            return {name: text(item["tool"]), args: item["arguments"], result: "", hasStatus: true};
        case "collabAgentToolCall":
            return {name: text(item["tool"]), args: {prompt: text(item["prompt"])}, result: "", hasStatus: true};
        case "mcpToolCall":
            return {
                name: text(item["tool"]),
                args: item["arguments"],
                result: list(asObject(item["result"])["content"]).map((part) => text(asObject(part)["text"])).filter((part) => part !== "").join("\n") || text(asObject(item["error"])["message"]),
                hasStatus: true,
            };
        default:
            return null;
    }
}

export function extractCodexToolImages(item: JsonObject): readonly ToolImage[] {
    if (item["type"] !== "mcpToolCall") return [];
    return list(asObject(item["result"])["content"]).flatMap((entry): ToolImage[] => {
        const block = asObject(entry);
        const data = name(block["data"]);
        const mime = name(block["mimeType"]) ?? name(block["mime"]);
        return block["type"] === "image" && data !== null && mime !== null ? [{data, mime}] : [];
    });
}

export function itemStarted(item: JsonObject): ChatEvent | null {
    const tool = nativeTool(item);
    return tool === null ? null : {type: "tool-started", item: text(item["id"]), name: tool.name, args: bounded(tool.args) ?? {}};
}

export function itemCompleted(item: JsonObject, fallbackCommandOutput = ""): Extract<ChatEvent, {type: "assistant" | "thought" | "tool-finished"}> | null {
    const id = text(item["id"]);
    if (item["type"] === "agentMessage") return {type: "assistant", item: id, text: text(item["text"])};
    if (item["type"] === "reasoning") {
        const thought = [...list(item["summary"]), ...list(item["content"])].map(text).filter((part) => part !== "").join("\n\n");
        return thought === "" ? null : {type: "thought", item: id, text: thought};
    }
    const tool = nativeTool(item, fallbackCommandOutput);
    if (tool === null) return null;
    const status = item["status"];
    const hasError = item["error"] != null || asObject(item["result"])["isError"] === true;
    // `webSearch`、`imageView` 在 Codex 0.166.0 完成事件里不带 `status` 字段，无 `error` 即为成功。
    const ok = !hasError && (status === "completed" || (!tool.hasStatus && status === undefined));
    const clipped = headOf(tool.result, TOOL_TEXT_BYTES);
    return {
        type: "tool-finished",
        item: id,
        ok,
        text: clipped,
        ...(clipped !== tool.result ? {truncated: true} : {}),
    };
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
    if (/does not support image|image input.*not supported|unsupported.*modality.*image/iu.test(detail)) return failure("image-unsupported");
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
    if (/no rollout found|thread not found|unknown thread|thread.*not loaded/iu.test(detail)) return {code: "thread-gone", detail};
    if (step === "thread" && (/required MCP servers? failed|mcp_servers.*(?:url|command|transport)/iu.test(detail))) return {code: "tools-unavailable", detail};
    if (/does not support image|image input.*not supported|unsupported.*modality.*image/iu.test(detail)) return {code: "image-unsupported", detail};
    return {code: "failed", detail};
}

/** `model/list` 的一项；认不出名字的不列。 */
export function catalogModel(value: unknown): CodexModel | null {
    const model = asObject(value);
    // 交给 `turn/start` 的是 `model`；`id` 是这条预设的名字，两者通常相同。
    const id = name(model["model"]) ?? name(model["id"]);
    if (id === null) return null;
    const efforts = list(model["supportedReasoningEfforts"]).map((option) => name(asObject(option)["reasoningEffort"])).filter((effort) => effort !== null);
    const preferred = name(model["defaultReasoningEffort"]);
    const modalities = Array.isArray(model["inputModalities"]) ? model["inputModalities"] : null;
    const supportsImages = modalities === null ? undefined : modalities.includes("image");
    return {
        id,
        name: name(model["displayName"]) ?? id,
        efforts,
        defaultEffort: preferred !== null && efforts.includes(preferred) ? preferred : null,
        isDefault: model["isDefault"] === true,
        ...(supportsImages === undefined ? {} : {supportsImages}),
    };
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

/** 限额的恢复时刻（毫秒）：主桶有已满窗口时取最晚恢复时刻；否则在子桶仅有唯一已满桶时取该子桶恢复时刻；有歧义或未知返回 null。 */
export function limitResetsAt(response: JsonObject): number | null {
    const fullWindowsOf = (limits: JsonObject): number[] =>
        [limits["primary"], limits["secondary"]]
            .map(asObject)
            .filter((window) => Number(window["usedPercent"]) >= 100 && typeof window["resetsAt"] === "number")
            .map((window) => window["resetsAt"] as number);
    const main = asObject(response["rateLimits"]);
    const mainFull = fullWindowsOf(main);
    if (mainFull.length > 0) return Math.max(...mainFull) * 1000;
    const subFullBuckets = Object.entries(asObject(response["rateLimitsByLimitId"]))
        .filter(([id]) => id !== (main["limitId"] ?? "codex"))
        .map(([, bucket]) => fullWindowsOf(asObject(bucket)))
        .filter((times) => times.length > 0);
    return subFullBuckets.length === 1 ? Math.max(...subFullBuckets[0]!) * 1000 : null;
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
const LIMIT_RESETS_MS = 3_000;
/** 模型清单至多翻这么多页：对方一直给下一页时不会没完。 */
const MODEL_PAGES = 10;
const RETIRED_TURN_LIMIT = 32;
const NO_PICK: RuntimePick = {model: null, effort: null};

interface CodexThreadEntry {
    readonly chatId: string;
    readonly cwd: string;
}

interface CodexActiveTurn {
    readonly threadId: string;
    turnId: string | null;
    readonly sink: TurnSink;
    /** `turn/start` 返回 `turn.id` 之前先到的同线程通知，等拿到真实 `turn.id` 再过滤回放，绝不盲信迟到的旧轮通知。 */
    readonly earlyNotifications: Array<{readonly method: string; readonly params: JsonObject}>;
    readonly reasoningSegmentKeys: Map<string, string>;
    readonly commandOutputs: Map<string, string>;
}

interface CodexConnection {
    readonly process: CodexProcess;
    readonly executable: string;
    catalog: CodexCatalog;
    catalogComplete: boolean;
    /** 线程 id → 对话与工作目录绑定。 */
    readonly threads: Map<string, CodexThreadEntry>;
    /** 线程 id → 已退役（已完成或停止超时放弃）的 `turnId`，用于丢弃迟到的旧轮输出。 */
    readonly retiredTurnIds: Map<string, Set<string>>;
    /** 停止超时尚未收到远端 `turn/completed` 的线程 id：下一轮发话前必须先退订并重新 `thread/resume`。 */
    readonly unconfirmedThreads: Set<string>;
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

/** 模型清单与用户 Codex 配置里写的那一份。记录拉取是否完整，部分失败时不覆写旧缓存、不静默改写用户已选模型。 */
async function readCatalog(codex: CodexProcess, account: boolean): Promise<{readonly catalog: CodexCatalog; readonly complete: boolean}> {
    let complete = true;
    const configResp = await codex.rpc.request("config/read", {includeLayers: false}, REQUEST_MS).catch((): null => {
        complete = false;
        return null;
    });
    const configured = configResp === null ? NO_PICK : configuredPick(configResp);
    const models: CodexModel[] = [];
    let cursor: string | null = null;
    for (let page = 0; account && page < MODEL_PAGES; page += 1) {
        const listed: JsonObject | null = await codex.rpc.request("model/list", cursor === null ? {} : {cursor}, REQUEST_MS).catch((): null => {
            complete = false;
            return null;
        });
        if (listed === null) break;
        if (Array.isArray(listed["data"])) models.push(...listed["data"].map(catalogModel).filter((model) => model !== null));
        else complete = false;
        cursor = typeof listed["nextCursor"] === "string" ? listed["nextCursor"] : null;
        if (cursor === null) break;
    }
    if (cursor !== null) complete = false;
    return {catalog: {models, configured}, complete};
}

function resolveCodexPick(
    rawCatalog: CodexCatalog,
    effectiveCatalog: CodexCatalog,
    catalogComplete: boolean,
    overrides: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>>,
    picks: readonly RuntimePick[],
): RuntimePick {
    if (!catalogComplete) {
        const explicitModel = picks.map((pick) => pick.model).find((model) => model !== null) ?? effectiveCatalog.configured.model;
        if (
            explicitModel !== null
            && overrides[explicitModel]?.enabled !== false
            && !rawCatalog.models.some((item) => item.id === explicitModel)
        ) {
            const explicitEffort = picks.map((pick) => pick.effort).find((effort) => effort !== null)
                ?? overrides[explicitModel]?.defaultEffort
                ?? effectiveCatalog.configured.effort;
            return {model: explicitModel, effort: explicitEffort || null};
        }
    }
    return resolveRuntime(effectiveCatalog, picks);
}

function retireTurnId(connection: CodexConnection, threadId: string, turnId: string | null): void {
    if (turnId === null || turnId === "") return;
    let set = connection.retiredTurnIds.get(threadId);
    if (set === undefined) {
        set = new Set();
        connection.retiredTurnIds.set(threadId, set);
    }
    set.add(turnId);
    while (set.size > RETIRED_TURN_LIMIT) {
        const oldest = set.values().next().value;
        if (oldest === undefined) break;
        set.delete(oldest);
    }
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
    #loginPromise: Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> | null = null;
    #loginRun: OfficialLoginRun | null = null;
    /** 最近一次起来的那个程序是什么版本：没登录时进程已经关了，设置页照样写得出。 */
    #version: {readonly executable: string; readonly version: string | null} | null = null;
    #cancelIdle: () => void = () => undefined;
    #stopping = false;

    constructor(private readonly options: CodexDriverOptions) {}

    login(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> {
        if (this.#stopping) return Promise.resolve({ok: false, failure: {code: "start-failed"}});
        return (this.#loginPromise ??= this.#runLogin().finally(() => {
            this.#loginPromise = null;
        }));
    }

    async #runLogin(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> {
        const located = await locateCodex(this.options.executable(), this.options.env);
        if (this.#stopping) return {ok: false, failure: {code: "start-failed"}};
        if (located.executable === null) return {ok: false, failure: {code: located.failure}};
        const run = spawnOfficialLogin(located.executable, ["login"], {cwd: homedir(), env: this.options.env, clock: this.options.clock});
        this.#loginRun = run;
        try {
            const outcome = await run.result;
            if (outcome.ok && !this.#stopping) this.closeWhenIdle();
            return outcome;
        } finally {
            if (this.#loginRun === run) this.#loginRun = null;
        }
    }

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
            const [fetched, usage] = await Promise.all([readCatalog(connection.process, account !== null), readUsage(connection.process, account)]);
            if (fetched.complete && (fetched.catalog.models.length > 0 || account === null)) {
                connection.catalog = fetched.catalog;
                connection.catalogComplete = true;
            }
            return {executable, version: connection.process.version, failure: null, account, catalog: connection.catalog, usage, at};
        } catch (error) {
            return unusable({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
    }

    hasOpenSession(chatId: string, sessionId: string, cwd: string): boolean {
        const connection = this.#connection;
        if (connection === null || connection.unconfirmedThreads.has(sessionId)) return false;
        const entry = connection.threads.get(sessionId);
        return entry?.chatId === chatId && entry.cwd === cwd;
    }

    async openSession(input: OpenSessionInput): Promise<OpenSessionResult> {
        const prepared = await this.#connect();
        if (!prepared.ok) return prepared;
        const {connection} = prepared;
        const overrides = input.modelOverrides ?? {};
        const effectiveCatalog = applyExternalModelSettings(connection.catalog, overrides);
        if (connection.catalog.models.length > 0 && effectiveCatalog.models.length === 0) {
            return {ok: false, failure: {code: "model-unavailable"}};
        }
        const pick = resolveCodexPick(connection.catalog, effectiveCatalog, connection.catalogComplete, overrides, [input.chatPick, input.defaults]);
        const existingId = input.existingSessionId;
        const existingEntry = existingId === null ? undefined : connection.threads.get(existingId);
        const needsReopen = input.forceReopen === true
            || (existingId !== null && connection.unconfirmedThreads.has(existingId))
            || (existingEntry !== undefined && existingEntry.cwd !== input.cwd);

        if (existingId !== null && existingEntry?.chatId === input.chatId && !needsReopen) {
            return {ok: true, sessionId: existingId, catalog: effectiveCatalog, pick};
        }

        const {rpc} = connection.process;
        if (existingId !== null && needsReopen) {
            connection.threads.delete(existingId);
            connection.unconfirmedThreads.delete(existingId);
            await rpc.request("thread/unsubscribe", {threadId: existingId}, REQUEST_MS).catch(() => undefined);
        }

        const mcp = input.acquireMcpAccess();
        if (mcp === null) return {ok: false, failure: {code: "tools-unavailable"}};
        const params = threadParams({
            cwd: input.cwd,
            cwdKind: input.cwdKind,
            model: pick.model,
            endpoint: mcp.endpoint,
            credential: mcp.credential,
            toolTimeoutSeconds: input.toolTimeoutSeconds,
            persona: input.persona,
            history: input.history,
        });
        const start = (): Promise<JsonObject> => rpc.request("thread/start", params, THREAD_MS);
        let opened: JsonObject;
        try {
            opened = existingId === null
                ? await start()
                : await rpc.request("thread/resume", {...params, threadId: existingId, excludeTurns: true}, THREAD_MS).catch(async (error: unknown) => {
                    // 从未送达过任何一轮的空线程可能尚未落盘，允许换建新线程；已有过任何轮次或工具活动的会话如实报 `thread-gone`。
                    if (input.hasDeliveredTurn || requestFailure(error, "thread").code !== "thread-gone") throw error;
                    return start();
                });
        } catch (error) {
            return {ok: false, failure: requestFailure(error, "thread")};
        }
        const threadObj = asObject(opened["thread"]);
        const thread = threadObj["id"];
        if (typeof thread !== "string" || thread === "") return {ok: false, failure: {code: "failed", detail: "Codex did not return a thread id"}};
        try {
            await rpc.request("thread/memoryMode/set", {threadId: thread, mode: "disabled"}, REQUEST_MS);
        } catch (error) {
            return {ok: false, failure: {code: "memory-not-isolated", detail: error instanceof Error ? error.message : String(error)}};
        }
        connection.threads.set(thread, {chatId: input.chatId, cwd: input.cwd});
        return {ok: true, sessionId: thread, catalog: effectiveCatalog, pick};
    }

    async startTurn({chatId, sessionId, text: promptText, parts, pick, sink}: StartTurnInput): Promise<void> {
        const connection = this.#connection;
        if (connection === null || connection.threads.get(sessionId)?.chatId !== chatId) {
            sink.onFinished("failed", {code: "start-failed", detail: "the Codex thread is not connected"});
            return;
        }
        const hasImages = parts.some((part) => part.kind === "image");
        if (hasImages && pick.model !== null) {
            const matchedModel = connection.catalog.models.find((item) => item.id === pick.model);
            if (matchedModel?.supportsImages === false) {
                sink.onFinished("failed", {code: "image-unsupported", detail: `Model ${pick.model} does not support image inputs`});
                return;
            }
        }
        const active: CodexActiveTurn = {
            threadId: sessionId,
            turnId: null,
            sink,
            earlyNotifications: [],
            reasoningSegmentKeys: new Map(),
            commandOutputs: new Map(),
        };
        connection.activeTurns.set(chatId, active);
        try {
            // 模型与等级每一轮都写：Codex 把它们当作“这一轮与之后”的值，不写就是沿用上一轮的。
            const started = await connection.process.rpc.request("turn/start", {
                threadId: sessionId,
                input: codexTurnInput(parts, promptText),
                ...(pick.model === null ? {} : {model: pick.model}),
                ...(pick.effort === null ? {} : {effort: pick.effort}),
            }, REQUEST_MS);
            if (!sink.active()) {
                const lateId = name(asObject(started["turn"])["id"]);
                retireTurnId(connection, sessionId, lateId);
                if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
                if (lateId !== null) void connection.process.rpc.request("turn/interrupt", {threadId: sessionId, turnId: lateId}, REQUEST_MS).catch(() => undefined);
                return;
            }
            const id = name(asObject(started["turn"])["id"]);
            if (id === null) {
                if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
                sink.onFinished("failed", {code: "failed", detail: "Codex did not return a turn id"});
                return;
            }
            if (connection.retiredTurnIds.get(sessionId)?.has(id) === true) {
                if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
                connection.threads.delete(sessionId);
                connection.unconfirmedThreads.add(sessionId);
                void connection.process.rpc.request("turn/interrupt", {threadId: sessionId, turnId: id}, REQUEST_MS).catch(() => undefined);
                sink.onFinished("failed", {
                    code: "failed",
                    detail: "The previous cancelled Codex turn is still active on this thread; please retry shortly.",
                });
                return;
            }
            active.turnId = id;
            const buffered = active.earlyNotifications.splice(0);
            for (const entry of buffered) {
                const notifTurnId = name(entry.params["turnId"]) ?? name(asObject(entry.params["turn"])["id"]);
                if (notifTurnId === null || notifTurnId === id) {
                    this.#applyTurnNotification(connection, chatId, active, entry.method, entry.params);
                } else if (entry.method === "turn/completed") {
                    connection.unconfirmedThreads.delete(sessionId);
                    retireTurnId(connection, sessionId, notifTurnId);
                }
            }
            if (sink.stopping() && connection.activeTurns.get(chatId) === active) {
                this.interruptTurn(chatId, sessionId);
            }
        } catch (error) {
            if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
            const classified = requestFailure(error, "turn");
            if (classified.code === "thread-gone") connection.threads.delete(sessionId);
            if (!sink.active()) return;
            if (error instanceof CodexRpcError && error.reason === "closed") return;
            if (sink.stopping()) sink.onFinished("stopped");
            else sink.onFinished("failed", classified);
        }
    }

    interruptTurn(chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null || sessionId === null) return;
        const turnId = connection.activeTurns.get(chatId)?.turnId ?? null;
        if (turnId === null) return;
        void connection.process.rpc.request("turn/interrupt", {threadId: sessionId, turnId}, REQUEST_MS).catch(() => undefined);
    }

    abandonTurn(chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null) return;
        const active = connection.activeTurns.get(chatId);
        if (active !== undefined) {
            retireTurnId(connection, active.threadId, active.turnId);
            connection.activeTurns.delete(chatId);
        }
        if (sessionId !== null) connection.unconfirmedThreads.add(sessionId);
    }

    async limitResetsAt(): Promise<number | null> {
        const response = await this.#connection?.process.rpc.request("account/rateLimits/read", {}, LIMIT_RESETS_MS).catch(() => undefined);
        return response === undefined ? null : limitResetsAt(response);
    }

    forgetChat(chatId: string): void {
        const connection = this.#connection;
        if (connection === null) return;
        const active = connection.activeTurns.get(chatId);
        if (active !== undefined) {
            retireTurnId(connection, active.threadId, active.turnId);
            connection.activeTurns.delete(chatId);
        }
        for (const [thread, entry] of [...connection.threads]) {
            if (entry.chatId === chatId) {
                connection.threads.delete(thread);
                connection.unconfirmedThreads.delete(thread);
            }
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
        const loginRun = this.#loginRun;
        const loginPromise = this.#loginPromise;
        this.#connection = null;
        this.#loginRun = null;
        this.#cancelIdle();
        await Promise.all([
            connection?.process.terminate(),
            loginRun?.terminate(),
        ]);
        await Promise.all([connecting, loginPromise]);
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
        let holder: CodexConnection | null = null;
        let codex: CodexProcess;
        try {
            codex = await startCodex(executable, {
                cwd: homedir(),
                env: this.options.env,
                clock: this.options.clock,
                onNotification: (method, params) => {
                    if (holder !== null) this.#notified(holder, method, params);
                },
                onRequest: answer,
                onClose: () => {
                    if (holder !== null) {
                        this.#lost(holder);
                        void holder.process.terminate();
                    }
                },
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
            const fetched = await readCatalog(codex, account !== null);
            connection = {
                process: codex,
                executable,
                catalog: fetched.catalog,
                catalogComplete: fetched.complete,
                threads: new Map(),
                retiredTurnIds: new Map(),
                unconfirmedThreads: new Set(),
                activeTurns: new Map(),
            };
        } catch (error) {
            await codex.terminate();
            return failed({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
        if (this.#stopping) {
            await codex.terminate();
            return failed({code: "start-failed"});
        }
        holder = connection;
        this.#connection = connection;
        void codex.ended.then(() => this.#lost(connection));
        return {ok: true, connection};
    }

    #lost(connection: CodexConnection): void {
        if (this.#connection !== connection) return;
        this.#connection = null;
        this.#cancelIdle();
        const activeChats = new Set<string>([
            ...connection.activeTurns.keys(),
            ...[...connection.threads.values()].map((entry) => entry.chatId),
        ]);
        connection.activeTurns.clear();
        this.options.onProcessLost(activeChats);
    }

    #notified(connection: CodexConnection, method: string, params: JsonObject): void {
        const threadId = name(params["threadId"]) ?? name(asObject(params["thread"])["id"]);
        if (method === "thread/closed") {
            if (threadId !== null) {
                connection.threads.delete(threadId);
                connection.unconfirmedThreads.delete(threadId);
            }
            return;
        }
        if (threadId === null) return;
        const notifTurnId = name(params["turnId"]) ?? name(asObject(params["turn"])["id"]);
        if (notifTurnId !== null && connection.retiredTurnIds.get(threadId)?.has(notifTurnId) === true) {
            if (method === "turn/completed") connection.unconfirmedThreads.delete(threadId);
            return;
        }
        const entry = connection.threads.get(threadId);
        const chatId = entry?.chatId;
        const active = chatId === undefined ? undefined : connection.activeTurns.get(chatId);
        if (chatId === undefined || active === undefined || !active.sink.active()) {
            if (method === "turn/completed") {
                connection.unconfirmedThreads.delete(threadId);
                retireTurnId(connection, threadId, notifTurnId);
            }
            return;
        }
        if (active.turnId === null) {
            active.earlyNotifications.push({method, params});
            return;
        }
        if (notifTurnId !== null && notifTurnId !== active.turnId) {
            if (method === "turn/completed") {
                connection.unconfirmedThreads.delete(threadId);
                retireTurnId(connection, threadId, notifTurnId);
            }
            return;
        }
        this.#applyTurnNotification(connection, chatId, active, method, params);
    }

    #applyTurnNotification(connection: CodexConnection, chatId: string, active: CodexActiveTurn, method: string, params: JsonObject): void {
        if (!active.sink.active()) return;
        switch (method) {
            case "model/rerouted": {
                const rerouted = name(params["toModel"]) ?? name(params["model"]);
                if (rerouted !== null) active.sink.onModelRerouted?.(rerouted);
                return;
            }
            case "error": {
                // `willRetry: true` 是 Codex 内部流式自动重连通知，等待后续增量或最终 `turn/completed`。
                return;
            }
            case "item/agentMessage/delta": {
                const {itemId, delta} = params;
                if (typeof itemId === "string" && typeof delta === "string") active.sink.onDelta("text", itemId, delta);
                return;
            }
            case "item/reasoning/summaryTextDelta":
            case "item/reasoning/textDelta": {
                const {itemId, delta} = params;
                if (typeof itemId !== "string" || typeof delta !== "string" || delta === "") return;
                const indexKey = method === "item/reasoning/summaryTextDelta"
                    ? `s:${String(params["summaryIndex"] ?? 0)}`
                    : `c:${String(params["contentIndex"] ?? 0)}`;
                const prevKey = active.reasoningSegmentKeys.get(itemId);
                active.reasoningSegmentKeys.set(itemId, indexKey);
                active.sink.onDelta("thinking", itemId, prevKey !== undefined && prevKey !== indexKey ? `\n\n${delta}` : delta);
                return;
            }
            case "item/commandExecution/outputDelta": {
                const {itemId, delta} = params;
                if (typeof itemId !== "string" || typeof delta !== "string" || delta === "") return;
                const prev = active.commandOutputs.get(itemId) ?? "";
                if (Buffer.byteLength(prev, "utf8") < TOOL_TEXT_BYTES * 2) {
                    active.commandOutputs.set(itemId, `${prev}${delta}`);
                }
                return;
            }
            case "item/started": {
                const item = asObject(params["item"]);
                if (isNeurobookMcpServer(item["server"]) && text(item["tool"]) !== "guide") {
                    active.sink.registerMcpToolCall(text(item["id"]), text(item["tool"]), item["arguments"]);
                }
                const event = itemStarted(item);
                if (event !== null) active.sink.onEvent(event);
                return;
            }
            case "item/completed": {
                const item = asObject(params["item"]);
                const itemId = String(item["id"] ?? "");
                const fallbackOutput = active.commandOutputs.get(itemId) ?? "";
                active.commandOutputs.delete(itemId);
                active.reasoningSegmentKeys.delete(itemId);
                if (isNeurobookMcpServer(item["server"]) && active.sink.answered.has(itemId)) return;
                const event = itemCompleted(item, fallbackOutput);
                if (event === null) return;
                if (event.type === "tool-finished") {
                    const images = extractCodexToolImages(item);
                    if (images.length > 0 && active.sink.onToolFinishedWithImages !== undefined) {
                        active.sink.onToolFinishedWithImages(event, images);
                        return;
                    }
                }
                active.sink.onEvent(event);
                return;
            }
            case "turn/completed": {
                if (connection.activeTurns.get(chatId) === active) connection.activeTurns.delete(chatId);
                connection.unconfirmedThreads.delete(active.threadId);
                retireTurnId(connection, active.threadId, active.turnId);
                const {status, error} = asObject(params["turn"]);
                const outcome = active.sink.stopping() || status === "interrupted" ? "stopped" : status === "failed" ? "failed" : "completed";
                active.sink.onFinished(outcome, outcome === "failed" ? turnFailure(asObject(error)) : undefined);
                return;
            }
            default:
                return;
        }
    }
}
