/**
 * Codex 的话换成 NeuroBook 的话：线程参数、条目 → 记录、错误 → 失败码（docs/specs/agent/external-sessions.md 输出 4、6、9 到 11 与
 * “失败与恢复”）。都是纯函数；字段名照 codex-cli 0.166.0 的 `app-server generate-ts`，对方发来的每个字段都当可能缺。
 */

import type {ChatEvent, ChatFailure, ChatFailureCode, CodexCatalog, CodexModel, CodexOverview, CodexUsage} from "../../shared/external-chats";
import {headOf} from "../external/text";
import {asObject, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

/** 工具结果的文字留多少。 */
export const TOOL_TEXT_BYTES = 32 * 1024;
/** 参数与结构化值编码后超过它就不存：卡片画得出工具名与结果文字就够。 */
const TOOL_VALUE_BYTES = 128 * 1024;

/** NeuroBook 的 MCP 在 Codex 配置里的名字；条目的 `server` 据此认出是自己的工具。 */
export const MCP_SERVER = "neurobook";

const INSTRUCTIONS = [
    "你在 NeuroBook 里和作者对话，用中文回答。帮他写小说，也帮他做别的事：写代码、给出并运行终端命令、操作这台电脑、读写作品里的文件，都直接做。",
    "开工前先调一次 neurobook 的 guide。对话绑定了作品时，工作目录就是作品目录；没有绑定时是用户主目录。",
    "世界设定与剧情账是结构化的数据，优先用 neurobook 这组工具读写，账本才前后一致，改动的来源也记得下来。",
    "不要直接修改作品的 `.nbook/` 目录：里面是 NeuroBook 的控制数据，改坏了作品可能打不开。",
].join("\n");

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
