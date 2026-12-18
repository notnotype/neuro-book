/**
 * 兜底模型口：把 `settings.agent.model`（地址与模型名）加 `cosmos.secrets` 里的密钥拼成一个 OpenAI 兼容的 `ModelPort`。
 *
 * 为什么存在：开箱引导（`cosmos.onboarding`）要把模型密钥放进本地加密的 `cosmos.secrets`，而 `cosmos.models`
 * 的凭据库是另一套（`agent/credentials.db`）。`cosmos.models` 解析不出模型时由这里兜底，二者并存、前者优先。
 *
 * 约束：`resolve` 是同步的，所以这里只看设置里有没有配地址与模型名；密钥在每次请求时才异步读取，
 * 读不到时由适配器以 `missing-key` 失败。密钥不进设置、日志与 LLM 上下文。
 */

import {defineModel} from "@notnotype/nb-harness";
import {ompCall, ompModelInfo} from "@notnotype/nb-harness/kernel";
import type {ModelPort, ModelResolution} from "@notnotype/nb-harness/kernel/contracts";

import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";

import {AGENT_MODEL_SECRET_REF, AGENT_MODEL_SETTING_KEY} from "../shared/contracts";
import type {AgentModelConnection, AgentModelConnectionView} from "../shared/contracts";

/** 缺省上下文窗口；自定义端点的真实值未知，取保守值避免一次塞太多。 */
const DEFAULT_CONTEXT_WINDOW = 32_000;
const DEFAULT_MAX_TOKENS = 4_000;

interface StoredConnection {
    readonly baseUrl: string;
    readonly modelId: string;
    readonly keyless?: boolean;
    readonly contextWindow?: number;
    readonly maxTokens?: number;
}

function isStored(value: unknown): value is StoredConnection {
    if (typeof value !== "object" || value === null) return false;
    const v = value as Record<string, unknown>;
    return typeof v.baseUrl === "string" && v.baseUrl.trim() !== "" && typeof v.modelId === "string" && v.modelId.trim() !== "";
}

function originOf(url: string): string | null {
    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}

/** 地址不合规的输入错误；调用方靠 `name` 区分“用户输入问题”与存储失败。 */
function invalidConnection(message: string): Error {
    const error = new Error(message);
    error.name = "InvalidConnectionError";
    return error;
}

export interface SecretModelPort {
    readonly port: ModelPort;
    view(): Promise<AgentModelConnectionView>;
    save(connection: AgentModelConnection): Promise<void>;
    clearKey(): Promise<void>;
}

export function createSecretModelPort(deps: {
    readonly settings: CosmosSettingsService;
    readonly secrets: CosmosSecretsService;
    readonly network: CosmosNetworkService;
}): SecretModelPort {
    const read = (): StoredConnection | null => {
        const raw = deps.settings.raw(AGENT_MODEL_SETTING_KEY);
        return isStored(raw) ? raw : null;
    };

    const port: ModelPort = {
        resolve(): ModelResolution {
            const stored = read();
            if (stored === null) return {ok: false, code: "no-model"};
            let defined: ReturnType<typeof defineModel>;
            try {
                defined = defineModel({
                    provider: "cosmos-custom",
                    api: "openai-completions",
                    baseUrl: stored.baseUrl,
                    id: stored.modelId,
                    apiKey: "none",
                    contextWindow: stored.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
                    maxTokens: stored.maxTokens ?? DEFAULT_MAX_TOKENS,
                });
            } catch {
                return {ok: false, code: "unknown-model"};
            }
            const info = ompModelInfo(defined.model, `cosmos-custom/${stored.modelId}`);
            const call = ompCall({
                model: defined.model,
                name: `cosmos-custom/${stored.modelId}`,
                keyless: stored.keyless === true,
                route: deps.network.routeFor(),
                priceKnown: false,
                // 无需认证的端点：沿用 defineModel 给的占位哨兵，适配器发出前会剥掉对应认证头。
                apiKey: stored.keyless === true ? defined.apiKey : async () => {
                    const key = await deps.secrets.read(AGENT_MODEL_SECRET_REF);
                    if (key === null || key === "") throw new Error("model api key is not configured");
                    return key;
                },
            });
            return {ok: true, info, call};
        },
    };

    return {
        port,
        async view() {
            const stored = read();
            return {
                configured: stored !== null,
                baseUrl: stored?.baseUrl ?? null,
                modelId: stored?.modelId ?? null,
                keyless: stored?.keyless === true,
                hasKey: await deps.secrets.has(AGENT_MODEL_SECRET_REF),
            };
        },
        async save(connection) {
            const next: StoredConnection = {
                baseUrl: connection.baseUrl.trim(),
                modelId: connection.modelId.trim(),
                ...(connection.keyless ? {keyless: true} : {}),
                ...(connection.contextWindow === undefined ? {} : {contextWindow: connection.contextWindow}),
                ...(connection.maxTokens === undefined ? {} : {maxTokens: connection.maxTokens}),
            };
            let parsed: URL;
            try {
                parsed = new URL(next.baseUrl);
            } catch {
                throw invalidConnection("Model address must be an absolute http(s) URL.");
            }
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw invalidConnection("Model address must be an absolute http(s) URL.");
            // 先写密钥再写设置：设置一出现就代表“可调用”，此时密钥必须已经就位。
            if (connection.apiKey !== undefined && connection.apiKey !== "") {
                await deps.secrets.put(AGENT_MODEL_SECRET_REF, connection.apiKey);
            } else if (parsed.origin !== originOf(read()?.baseUrl ?? "")) {
                // 地址换到别的 origin 而没给新密钥：旧密钥属于旧端点，每次请求都会把它作为 Bearer 发往新地址，所以只能清掉。
                await deps.secrets.delete(AGENT_MODEL_SECRET_REF);
            }
            const result = await deps.settings.set(AGENT_MODEL_SETTING_KEY, next);
            if (!result.ok) throw new Error(`save model connection failed: ${result.detail}`);
        },
        async clearKey() {
            await deps.secrets.delete(AGENT_MODEL_SECRET_REF);
        },
    };
}

/** 先 `primary`、解析失败再 `fallback`：`cosmos.models` 配了模型就用它，没配才走密钥兜底。 */
export function chainModelPorts(primary: ModelPort | null, fallback: ModelPort): ModelPort {
    if (primary === null) return fallback;
    return {
        resolve(query) {
            const first = primary.resolve(query);
            if (first.ok) return first;
            const second = fallback.resolve(query);
            return second.ok ? second : first;
        },
    };
}
