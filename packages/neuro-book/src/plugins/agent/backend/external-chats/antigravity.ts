/**
 * 官方 Antigravity ACP（`agy acp`）与只读子命令（`agy login --status`、`agy usage --json`）到 NeuroBook 外部对话合同的纯函数转换
 * （docs/specs/agent/external-sessions.md 输出 1、4、6、8、10、11、23、25、26 与“失败与恢复”）。字段按 ACP v1 与 agy 1.6.4 实测结构解析，
 * 所有外部字段都按可能缺失处理。
 */

import type {ToolImage} from "@notnotype/nb-harness/kernel/contracts";

import {PRODUCT_VERSION} from "nbook/shared/product";

import type {ChatEvent, ChatFailure, ChatFailureCode, CodexCatalog, CodexModel, CodexOverview, CodexUsage, ExternalAccountKind} from "../../shared/external-chats";
import {headOf} from "../external/text";
import {bounded, MCP_SERVER, TOOL_TEXT_BYTES} from "./codex";
import {externalInstructions, isNeurobookMcpServer, LEGACY_MCP_SERVER} from "./driver";
import {asObject, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

const KNOWN_EFFORTS = ["none", "off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const name = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export interface AcpCapabilities {
    /** 协商出的 ACP 协议版本号；ACP v1 必须为 1。 */
    readonly protocolVersion: number | null;
    readonly protocolOk: boolean;
    /** `mcpCapabilities.http === true`：外部对话注入会话级 NeuroBook MCP 的必需通道。 */
    readonly mcpHttp: boolean;
    /** `promptCapabilities.image === true`（ACP 规范规定缺省即为 `false`）。 */
    readonly promptImage: boolean;
    /** `sessionCapabilities.resume` 是否声明支持。 */
    readonly sessionResume: boolean;
    /** `loadSession === true` 或 `sessionCapabilities.load` 是否声明支持。 */
    readonly sessionLoad: boolean;
    /** `sessionCapabilities.close` 是否声明支持。 */
    readonly sessionClose: boolean;
    /** `agy` 扩展：`_meta.antigravity.systemPrompt.append === true`。 */
    readonly metaSystemPromptAppend: boolean;
    /** 标准 ACP `sessionCapabilities.systemPrompt`。 */
    readonly standardSystemPrompt: boolean;
}

/**
 * `initialize` 请求：故意不声明 `fs`、`terminal` 与 `subagents`，让 `agy` 直接在自身子进程里读写文件、运行命令，并把子代理收敛在主会话
 * 工具调用内，不把子会话的消息流混进来。
 */
export function acpInitializeParams(): JsonObject {
    return {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: {name: "neurobook", title: "NeuroBook", version: PRODUCT_VERSION},
    };
}

export function acpInitInfo(response: JsonObject): {readonly version: string | null; readonly capabilities: AcpCapabilities} {
    const protocolVersion = finite(response["protocolVersion"]);
    const agentInfo = asObject(response["agentInfo"]);
    const caps = asObject(response["agentCapabilities"]);
    const sessionCaps = asObject(caps["sessionCapabilities"]);
    const mcpCaps = asObject(caps["mcpCapabilities"]);
    const promptCaps = asObject(caps["promptCapabilities"]);
    const agyMeta = asObject(asObject(caps["_meta"])["antigravity"]);
    return {
        version: name(agentInfo["version"]),
        capabilities: {
            protocolVersion,
            protocolOk: protocolVersion === 1,
            mcpHttp: mcpCaps["http"] === true,
            promptImage: promptCaps["image"] === true,
            sessionResume: sessionCaps["resume"] !== undefined,
            sessionLoad: caps["loadSession"] === true || sessionCaps["load"] !== undefined,
            sessionClose: sessionCaps["close"] !== undefined,
            metaSystemPromptAppend: asObject(agyMeta["systemPrompt"])["append"] === true,
            standardSystemPrompt: sessionCaps["systemPrompt"] !== undefined,
        },
    };
}

export interface AcpSessionParamsOptions {
    readonly cwd: string;
    readonly cwdKind?: "project" | "home";
    readonly endpoint: string;
    readonly credential: string;
    readonly capabilities: AcpCapabilities;
    readonly persona?: string;
    readonly history?: string;
}

/** `session/new`、`session/resume` 与 `session/load` 共用的参数。凭据经 stdio JSON-RPC 交给当前会话，不写全局 `mcp_config.json`。 */
export function acpSessionParams({cwd, cwdKind = "project", endpoint, credential, capabilities, persona, history}: AcpSessionParamsOptions): JsonObject {
    const instructions = externalInstructions(cwdKind, persona, history);
    return {
        cwd,
        mcpServers: [{
            type: "http",
            name: MCP_SERVER,
            url: endpoint,
            headers: [{name: "Authorization", value: `Bearer ${credential}`}],
        }],
        ...(capabilities.standardSystemPrompt ? {systemPrompt: {mode: "append", content: [{type: "text", text: instructions}]}} : {}),
        ...(capabilities.metaSystemPromptAppend ? {_meta: {antigravity: {systemPrompt: {append: instructions}}}} : {}),
    };
}

interface SelectOption {
    readonly value: string;
    readonly name: string;
}

/** 展平 ACP `configOptions` 的选项（兼容直接选项数组与带 `group` 的分组选项数组）。 */
function flattenSelectOptions(raw: unknown): SelectOption[] {
    const result: SelectOption[] = [];
    for (const entry of list(raw)) {
        const obj = asObject(entry);
        if (Array.isArray(obj["options"])) {
            result.push(...flattenSelectOptions(obj["options"]));
            continue;
        }
        const value = name(obj["value"]);
        if (value !== null) result.push({value, name: name(obj["name"]) ?? value});
    }
    return result;
}

function findConfigOption(configOptions: unknown, idOrCategory: string): JsonObject | null {
    for (const entry of list(configOptions)) {
        const obj = asObject(entry);
        if (obj["id"] === idOrCategory || obj["category"] === idOrCategory) return obj;
    }
    return null;
}

export interface AcpSessionConfigState {
    readonly model: string | null;
    readonly effort: string | null;
    readonly hasThoughtLevel: boolean;
}

export function acpSessionConfigState(response: JsonObject): AcpSessionConfigState {
    const configOptions = response["configOptions"];
    const modelOpt = findConfigOption(configOptions, "model");
    const thoughtOpt = findConfigOption(configOptions, "thought_level");
    return {
        model: modelOpt === null ? name(asObject(response["models"])["currentModelId"]) : name(modelOpt["currentValue"]),
        effort: thoughtOpt === null ? null : name(thoughtOpt["currentValue"]),
        hasThoughtLevel: thoughtOpt !== null,
    };
}

/** 从 `session/new` 的 `_meta.antigravity.tier` 读取套餐名（如 `"Google AI Ultra"`）。 */
export function acpTierOf(response: JsonObject): string | null {
    const tier = asObject(asObject(response["_meta"])["antigravity"])["tier"];
    if (typeof tier === "string") return name(tier);
    return name(asObject(tier)["name"]);
}

/**
 * 从 `session/new` 返回的 `configOptions`（基础模型族 + 思考档位）与 `models.availableModels`（合法的 `<modelId>-<effort>` 变体）合成
 * `CodexCatalog`。同时防止把另一个带更长同前缀的基础模型（如 `gemini-pro-orchestrator` 与 `gemini-pro-orchestrator-neon`）误拆成思考等级。
 */
export function acpCatalog(response: JsonObject, supportsImages?: boolean): CodexCatalog {
    const configOptions = response["configOptions"];
    const modelOpt = findConfigOption(configOptions, "model");
    const thoughtOpt = findConfigOption(configOptions, "thought_level");
    const modelsBlock = asObject(response["models"]);
    const currentModelId = name(modelsBlock["currentModelId"]);
    const available = list(modelsBlock["availableModels"]).map((item) => {
        const obj = asObject(item);
        const id = name(obj["modelId"]) ?? name(obj["id"]);
        return id === null ? null : {id, name: name(obj["name"]) ?? id};
    }).filter((item) => item !== null);
    const imageField = supportsImages === undefined ? {} : {supportsImages};

    if (modelOpt === null) {
        const fallbackModels: CodexModel[] = available.map((item, index) => ({
            id: item.id,
            name: item.name,
            efforts: [],
            defaultEffort: null,
            isDefault: currentModelId !== null ? item.id === currentModelId : index === 0,
            ...imageField,
        }));
        return {models: fallbackModels, configured: {model: null, effort: null}};
    }

    const baseOptions = flattenSelectOptions(modelOpt["options"]);
    const baseIds = new Set(baseOptions.map((option) => option.value));
    const currentBaseModel = name(modelOpt["currentValue"]);
    const currentThought = thoughtOpt === null ? null : name(thoughtOpt["currentValue"]);
    const thoughtChoices = thoughtOpt === null ? [] : flattenSelectOptions(thoughtOpt["options"]).map((option) => option.value);
    const effortOrder = [...new Set([...thoughtChoices, ...KNOWN_EFFORTS])];
    const validEffortSet = new Set(effortOrder);

    const models: CodexModel[] = baseOptions.map((base, index) => {
        const prefix = `${base.value}-`;
        let efforts: string[];
        if (available.length > 0) {
            const matched = new Set<string>();
            for (const variant of available) {
                if (!variant.id.startsWith(prefix) || baseIds.has(variant.id)) continue;
                const shadowed = [...baseIds].some((other) => other.length > base.value.length && (variant.id === other || variant.id.startsWith(`${other}-`)));
                if (shadowed) continue;
                const suffix = variant.id.slice(prefix.length);
                if (validEffortSet.has(suffix)) matched.add(suffix);
            }
            efforts = effortOrder.filter((effort) => matched.has(effort));
        } else {
            efforts = [...thoughtChoices];
        }
        const variantSuffix = currentModelId !== null && currentModelId.startsWith(prefix) ? currentModelId.slice(prefix.length) : null;
        const defaultEffort = efforts.length === 0
            ? null
            : variantSuffix !== null && efforts.includes(variantSuffix)
                ? variantSuffix
                : currentThought !== null && efforts.includes(currentThought)
                    ? currentThought
                    : efforts.includes("medium")
                        ? "medium"
                        : efforts[0]!;
        return {
            id: base.value,
            name: base.name,
            efforts,
            defaultEffort,
            isDefault: currentBaseModel !== null ? base.value === currentBaseModel : index === 0,
            ...imageField,
        };
    });

    return {models, configured: {model: null, effort: null}};
}

/** 解析 `agy login --status` 与环境变量得到展示用的账号摘要；邮箱与套餐只进返回对象，不落盘、不写诊断。 */
export function acpAccountOf(input: {readonly loginStdout: string; readonly loginExitCode: number | null; readonly tier: string | null; readonly env: NodeJS.ProcessEnv}): CodexOverview["account"] {
    const line = input.loginStdout.trim();
    const rawEmail = /\bSigned in as\s+([^\s()]+@[^\s()]+)/iu.exec(line)?.[1]?.replace(/[.,;]+$/u, "") ?? null;
    const plan = input.tier;
    if (input.loginExitCode === 0) {
        const kind: ExternalAccountKind = /api[\s_-]*key|GEMINI_API_KEY/iu.test(line)
            ? "api-key"
            : /\bgcp\b|google cloud|vertex/iu.test(line)
                ? "gcp"
                : /google|oauth/iu.test(line) || rawEmail !== null || plan !== null
                    ? "google"
                    : "other";
        return {kind, email: rawEmail, plan};
    }
    if ((input.env["GEMINI_API_KEY"] ?? "").trim() !== "") return {kind: "api-key", email: null, plan};
    if ((input.env["GOOGLE_CLOUD_PROJECT"] ?? "").trim() !== "") return {kind: "gcp", email: null, plan};
    return plan === null ? null : {kind: "google", email: null, plan};
}

function windowMinutes(window: string | null): number | null {
    if (window === null) return null;
    const lower = window.trim().toLowerCase();
    if (lower === "weekly" || lower === "1w" || lower === "7d") return 10_080;
    if (lower === "daily" || lower === "24h" || lower === "1d") return 1_440;
    const hours = /^(\d+)h$/u.exec(lower);
    if (hours !== null) return Number(hours[1]) * 60;
    const days = /^(\d+)d$/u.exec(lower);
    if (days !== null) return Number(days[1]) * 1_440;
    const mins = /^(\d+)m$/u.exec(lower);
    if (mins !== null) return Number(mins[1]);
    return null;
}

/** 解析 `agy usage --json` 输出为通用 `CodexUsage` 结构（支持按模型组分列的 5 小时与每周额度桶）。 */
export function acpUsageOf(stdout: string, accountKind: ExternalAccountKind | null): CodexUsage {
    if (accountKind === "api-key" || accountKind === "gcp") return {state: "none"};
    const trimmed = stdout.trim();
    if (trimmed === "") return {state: "failed", detail: "agy usage returned empty output"};
    let parsed: JsonObject;
    try {
        parsed = asObject(JSON.parse(trimmed));
    } catch (error) {
        return {state: "failed", detail: headOf(error instanceof Error ? error.message : String(error), 2048)};
    }
    if (parsed["status"] === "ERROR") {
        const message = name(asObject(parsed["error"])["message"]) ?? name(parsed["message"]) ?? "agy usage reported an error";
        return {state: "failed", detail: headOf(message, 2048)};
    }
    const data = asObject(asObject(parsed["command"])["data"]);
    const rawGroups = Array.isArray(data["groups"]) ? data["groups"] : Array.isArray(parsed["groups"]) ? parsed["groups"] : null;
    if (rawGroups === null) return {state: "none"};
    const limits = rawGroups.map((entry) => {
        const group = asObject(entry);
        const windows = list(group["buckets"]).flatMap((rawBucket) => {
            const bucket = asObject(rawBucket);
            const remaining = finite(bucket["remaining_fraction"]);
            const directUsed = finite(bucket["used_percent"]) ?? finite(bucket["usedPercent"]);
            const usedPercent = remaining !== null
                ? Math.min(100, Math.max(0, (1 - remaining) * 100))
                : directUsed !== null
                    ? Math.min(100, Math.max(0, directUsed))
                    : null;
            if (usedPercent === null) return [];
            const resetIso = name(bucket["reset_time"]) ?? name(bucket["resetTime"]);
            const parsedReset = resetIso === null ? Number.NaN : Date.parse(resetIso);
            return [{
                minutes: windowMinutes(name(bucket["window"])),
                usedPercent,
                resetsAt: Number.isFinite(parsedReset) ? parsedReset : null,
            }];
        }).sort((left, right) => (left.minutes ?? Number.MAX_SAFE_INTEGER) - (right.minutes ?? Number.MAX_SAFE_INTEGER));
        return {name: name(group["name"]), windows};
    }).filter((limit) => limit.windows.length > 0);
    return limits.length === 0 ? {state: "none"} : {state: "ready", limits};
}

/** 额度用尽时的恢复时刻（毫秒）：取所有已满（`usedPercent >= 99.5`）窗口里最晚的重置时间；看不出为 null。 */
export function acpLimitResetsAt(stdout: string): number | null {
    const usage = acpUsageOf(stdout, "google");
    if (usage.state !== "ready") return null;
    const full = usage.limits.flatMap((group) => group.windows).filter((window) => window.usedPercent >= 99.5 && window.resetsAt !== null).map((window) => window.resetsAt!);
    return full.length === 0 ? null : Math.max(...full);
}

export interface UnwrappedAcpTool {
    readonly id: string;
    readonly name: string;
    readonly args: unknown;
    readonly isNeurobookMcp: boolean;
}

function defaultToolName(kind: string, title: string): string {
    switch (kind) {
        case "execute": return "shell";
        case "edit":
        case "delete":
        case "move": return "edit";
        case "read": return "read";
        case "search": return "search";
        case "fetch": return "web_fetch";
        default: return title !== "" ? title : "tool";
    }
}

function extractAcpDiffArgs(update: JsonObject): Readonly<Record<string, unknown>> | null {
    const diffs = list(update["content"]).map(asObject).filter((block) => block["type"] === "diff" && typeof block["path"] === "string");
    if (diffs.length === 0) return null;
    if (diffs.length === 1) {
        const single = diffs[0]!;
        return {
            path: text(single["path"]),
            old_string: text(single["oldText"]),
            new_string: text(single["newText"]),
        };
    }
    const sections = diffs.map((diff) => {
        const path = text(diff["path"]);
        const removed = text(diff["oldText"]).split("\n").map((line) => `-${line}`).join("\n");
        const added = text(diff["newText"]).split("\n").map((line) => `+${line}`).join("\n");
        return `*** Update File: ${path}\n${removed}\n${added}`;
    });
    return {
        files: diffs.map((diff) => text(diff["path"])),
        patch: headOf(sections.join("\n"), TOOL_TEXT_BYTES),
    };
}

/**
 * 解析 ACP `tool_call` / `tool_call_update` 的工具身份与参数。`agy` 默认经内置 `call_mcp_tool`（`{ServerName: "neurobook_chat", ToolName, Arguments}`）
 * 或 `mcp_neurobook_chat_<tool>` 调 MCP：这里直接解包为真实的工具名与参数，供编排层与 MCP 请求配对成单张富工具卡。
 */
export function acpUnwrapToolCall(update: JsonObject): UnwrappedAcpTool | null {
    const id = name(update["toolCallId"]) ?? name(update["id"]);
    if (id === null) return null;
    const rawName = text(update["name"]).trim();
    const title = text(update["title"]).trim();
    const kind = text(update["kind"]).trim();
    const rawInput = update["rawInput"];
    const inputObj = asObject(rawInput);

    if ((rawName === "call_mcp_tool" || title === "call_mcp_tool" || inputObj["ServerName"] !== undefined) && typeof inputObj["ServerName"] === "string") {
        const server = inputObj["ServerName"].trim();
        const toolName = name(inputObj["ToolName"]);
        if (isNeurobookMcpServer(server) && toolName !== null) {
            return {id, name: toolName, args: bounded(inputObj["Arguments"]) ?? {}, isNeurobookMcp: true};
        }
    }
    for (const serverName of [MCP_SERVER, LEGACY_MCP_SERVER]) {
        for (const prefix of [`mcp_${serverName}_`, `${serverName}__`, `${serverName}/`, `${serverName}:`]) {
            if (rawName.startsWith(prefix) && rawName.length > prefix.length) {
                return {id, name: rawName.slice(prefix.length), args: bounded(rawInput) ?? {}, isNeurobookMcp: true};
            }
        }
    }

    const diffArgs = extractAcpDiffArgs(update);
    const locations = list(update["locations"]).map((entry) => name(asObject(entry)["path"])).filter((path) => path !== null);
    const fallbackArgs = diffArgs !== null ? diffArgs : rawInput !== undefined ? rawInput : locations.length > 0 ? {files: locations} : {};
    const resolvedName = diffArgs !== null && "patch" in diffArgs
        ? "apply_patch"
        : rawName !== "" ? rawName : defaultToolName(kind, title);
    return {
        id,
        name: resolvedName,
        args: bounded(fallbackArgs) ?? {},
        isNeurobookMcp: false,
    };
}

/** 提取 `tool_call` / `tool_call_update` 携带的图片内容块。 */
export function acpToolImages(update: JsonObject): readonly ToolImage[] {
    return list(update["content"]).flatMap((entry): ToolImage[] => {
        const block = asObject(entry);
        const inner = block["type"] === "content" ? asObject(block["content"]) : block;
        const data = name(inner["data"]);
        const mime = name(inner["mimeType"]) ?? name(inner["mime"]);
        return inner["type"] === "image" && data !== null && mime !== null ? [{data, mime}] : [];
    });
}

/** 提取 `tool_call_update` 携带的完整输出文本（截断与 `truncated` 标记由 `acpToolFinishedEvent` 统一计算）。 */
export function acpToolResultRawText(update: JsonObject): string {
    const parts: string[] = [];
    for (const item of list(update["content"])) {
        const block = asObject(item);
        if (block["type"] === "content") {
            const inner = text(asObject(block["content"])["text"]);
            if (inner !== "") parts.push(inner);
        } else if (block["type"] === "text") {
            const inner = text(block["text"]);
            if (inner !== "") parts.push(inner);
        } else if (block["type"] === "diff") {
            const path = text(block["path"]);
            if (path !== "") parts.push(path);
        }
    }
    if (parts.length > 0) return parts.join("\n");
    const rawOutput = update["rawOutput"];
    if (typeof rawOutput === "string") return rawOutput;
    if (rawOutput !== undefined && rawOutput !== null) return JSON.stringify(rawOutput) ?? "";
    return "";
}

export function acpToolResultText(update: JsonObject): string {
    return headOf(acpToolResultRawText(update), TOOL_TEXT_BYTES);
}

export function acpToolStartedEvent(tool: UnwrappedAcpTool): ChatEvent {
    return {type: "tool-started", item: tool.id, name: tool.name, args: tool.args};
}

export function acpToolFinishedEvent(id: string, status: string, rawOutputText: string): Extract<ChatEvent, {type: "tool-finished"}> {
    const clipped = headOf(rawOutputText, TOOL_TEXT_BYTES);
    return {
        type: "tool-finished",
        item: id,
        ok: status === "completed",
        text: clipped,
        ...(clipped !== rawOutputText ? {truncated: true} : {}),
    };
}

/**
 * 回答 `agy acp` 发来的 `session/request_permission`：
 * - 已取消、迟到、无归属或缺少 `allow_once` 单次放行选项时一律回 `cancelled`；
 * - 绝不自动选 `allow_always` 或未知第一项，避免偷偷改写用户全局权限状态。
 */
export function acpPermissionReply(params: JsonObject, cancelled: boolean): JsonObject {
    if (cancelled) return {outcome: {outcome: "cancelled"}};
    const options = list(params["options"]).map(asObject);
    const allowOnce = options.find((opt) => opt["kind"] === "allow_once");
    const optionId = allowOnce === undefined ? null : name(allowOnce["optionId"]) ?? name(allowOnce["id"]);
    return optionId === null ? {outcome: {outcome: "cancelled"}} : {outcome: {outcome: "selected", optionId}};
}

/** 将 ACP `session/prompt` 返回的 `stopReason` 归一为回合结局与失败原因（输出 26）。 */
export function acpPromptOutcome(stopReason: unknown, stopping: boolean): {readonly outcome: "completed" | "stopped" | "failed"; readonly failure?: ChatFailure} {
    if (stopping || stopReason === "cancelled") return {outcome: "stopped"};
    switch (stopReason) {
        case "max_tokens":
            return {outcome: "failed", failure: {code: "failed", detail: "Antigravity stopped early because the single-turn output token limit was reached (max_tokens)."}};
        case "max_turn_requests":
            return {outcome: "failed", failure: {code: "failed", detail: "Antigravity stopped early because the single-turn request limit was reached (max_turn_requests)."}};
        case "refusal":
            return {outcome: "failed", failure: {code: "failed", detail: "Antigravity refused to complete this turn (refusal)."}};
        default:
            return {outcome: "completed"};
    }
}

/** 把 ACP 的 JSON-RPC 错误或传输错误归一为 `ChatFailure`。 */
export function acpFailure(error: unknown, step: "probe" | "session" | "turn"): ChatFailure {
    const raw = error instanceof Error ? error.message : String(error);
    const detail = raw === "" ? undefined : headOf(raw, 2048);
    const withDetail = (code: ChatFailureCode): ChatFailure => ({code, ...(detail === undefined ? {} : {detail})});
    if (error instanceof CodexRpcError && error.reason !== "rejected") return withDetail("start-failed");
    const rpcCode = error instanceof CodexRpcError ? error.code : undefined;
    if (rpcCode === -32002 || /session not found|conversation not found|no such session/iu.test(raw)) {
        return withDetail("thread-gone");
    }
    if (/authentication required|not logged in|please sign in|401\b|unauthorized|unauthenticated/iu.test(raw)) {
        return withDetail("not-logged-in");
    }
    if (step === "session" && /\bmcp\b|neurobook.*connect|failed to initialize mcp|econnrefused/iu.test(raw)) {
        return withDetail("tools-unavailable");
    }
    if (/does not support image|image.*not supported|promptCapabilities\.image|unsupported.*image/iu.test(raw)) {
        return withDetail("image-unsupported");
    }
    if (/quota|rate[\s_-]*limit|429\b|resource[\s_-]*exhausted|usage[\s_-]*limit|too many requests/iu.test(raw)) {
        return withDetail("usage-limit");
    }
    if (/model.*not found|unknown model|invalid model|model.*unavailable|unsupported model/iu.test(raw)) {
        return withDetail("model-unavailable");
    }
    if (/network|econnreset|etimedout|enotfound|eai_again|socket hang up|stream disconnected|connection failed|fetch failed/iu.test(raw)) {
        return withDetail("network");
    }
    return withDetail(step === "probe" ? "start-failed" : "failed");
}
