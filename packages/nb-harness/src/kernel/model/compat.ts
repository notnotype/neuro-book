/**
 * 对 OMP 目录里尚有缺口的模型兼容标记做归一化修正：
 *
 * 1. Gemini 4 原生 `google-level` 模型：
 *    - `gemini-4-neon`、`gemini-4-carbon`、`gemini-4-argon`、`gemini-4-hydrogen`（含派生变体与自定义/中性端点）
 *      在 Google 原生 `thinkingLevel` 接口上不接受 `MINIMAL`（HTTP 400 INVALID_ARGUMENT）；`@oh-my-pi/pi-catalog@18.17.0`
 *      的 `classes/gemini.kdl` 只对特定服务商的 `gemini-4-argon` 去掉了 `minimal`，漏掉其余 Gemini 4 模型与 `generic-endpoint`。
 *    - `gemini-helium` 属于 Gemini 4 系列，但 ID 不含数字 `4`，`@oh-my-pi/pi-catalog@18.17.0` 的 `revision prefix="gemini-"`
 *      匹配不到 `>=3`，会误判为旧代 `mode: "budget"` 且无 `requiresEffort`，无 `effort` 时发出 `thinkingBudget: 0` 触发 400，
 *      同时漏掉 Gemini 3+ 原生协议的 `requiresSkipThoughtSignature` 等兼容标记。
 * 2. 中性身份（`NEUTRAL_PROVIDER = "generic-endpoint"`）+ `openai-completions`：
 *    - 空白模板、自定义服务商或改了 `baseUrl` 的中转网关物化为 `generic-endpoint` 时，`pi-catalog` 默认给出
 *      `compat.supportsPromptCacheKey: false`，导致 `pi-ai` 静默丢弃 `prompt_cache_key`。
 *    - 仅对 OpenAI GPT-5+ / GPT-6+ / Codex 系列模型开启 `supportsPromptCacheKey: true`；不触碰非 OpenAI 模型、
 *      开源权重 `gpt-oss` 以及旧代 GPT-3.5 / GPT-4 兼容端点，避免向严格校验未知字段的旧网关发不认的字段。
 *
 * 上游 `@oh-my-pi/pi-catalog` 补齐这些规则后，条件分支自然命中“无需修改”并原样返回传入对象，零分配。
 */

import type {Effort, Model} from "@oh-my-pi/pi-catalog";

/** 中性身份：实例改了协议或地址、或来自空白模板时，发给 OMP 的服务商 id（不触发任何一家的专用处理）。 */
export const NEUTRAL_PROVIDER = "generic-endpoint";

const GOOGLE_LEVEL_APIS = new Set(["google-generative-ai", "google-vertex", "google-gemini-cli"]);
const GEMINI_NO_MINIMAL_PATTERN = /^gemini-4-(?:argon|carbon|neon|hydrogen)(?:$|-)/u;
const GEMINI_HELIUM_PATTERN = /^gemini-(?:4-)?helium(?:$|-)/u;
const OPENAI_PROMPT_CACHE_KEY_MODEL_PATTERN = /^(?:gpt-(?:[5-9]|[1-9]\d+)(?:$|[.:-])|codex(?:$|[.:-]))/u;

const DEFAULT_NO_MINIMAL_EFFORTS: readonly Effort[] = ["low", "medium", "high"] as Effort[];
const DEFAULT_HELIUM_EFFORTS: readonly Effort[] = ["minimal", "low", "medium", "high"] as Effort[];

type MutableCompat = Record<string, unknown> & {
    multimodalFunctionResponse?: boolean;
    requiresSkipThoughtSignature?: boolean;
    supportsFunctionPartId?: boolean;
    supportsPromptCacheKey?: boolean;
};

function majorRevisionOf(revision: string | undefined): number | null {
    if (revision === undefined) return null;
    const match = /^(\d+)/u.exec(revision);
    return match === null ? null : Number(match[1]);
}

function isOpenAIPromptCacheKeyModel(model: Model): boolean {
    const bareId = model.id.toLowerCase().replace(/^.*\//u, "");
    if (OPENAI_PROMPT_CACHE_KEY_MODEL_PATTERN.test(bareId)) return true;
    const identity = model.identity;
    if (identity?.class !== "openai") return false;
    if (identity.family === "codex") return true;
    if (identity.family === "gpt") {
        const major = majorRevisionOf(identity.revision);
        return major !== null && major >= 5;
    }
    return false;
}

/** 归一化模型的推理档位、Gemini 4 协议标记与中性 OpenAI Completions 缓存键能力；无需修正时原样返回原对象。 */
export function normalizeModelCompat<T extends Model>(model: T): T {
    if (model.provider === NEUTRAL_PROVIDER && model.api === "openai-completions") {
        if (!isOpenAIPromptCacheKeyModel(model)) return model;
        const compat = (model.compat ?? {}) as MutableCompat;
        if (compat.supportsPromptCacheKey === true) return model;
        return {
            ...model,
            compat: {
                ...compat,
                supportsPromptCacheKey: true,
            } as T["compat"],
        };
    }

    if (!GOOGLE_LEVEL_APIS.has(model.api)) return model;
    const bareId = model.id.toLowerCase().replace(/^(?:google\/|models\/)/u, "");
    const noMinimal = GEMINI_NO_MINIMAL_PATTERN.test(bareId);
    const isHelium = !noMinimal && GEMINI_HELIUM_PATTERN.test(bareId);
    if (!noMinimal && !isHelium) return model;

    let nextThinking = model.thinking;
    let thinkingChanged = false;
    if (model.reasoning) {
        const current = model.thinking;
        const currentEfforts = current?.efforts ?? [];
        const targetEfforts: Effort[] = noMinimal
            ? (currentEfforts.filter((effort) => effort !== "minimal") as Effort[])
            : ([...currentEfforts] as Effort[]);
        const normalizedEfforts = targetEfforts.length > 0
            ? targetEfforts
            : [...(noMinimal ? DEFAULT_NO_MINIMAL_EFFORTS : DEFAULT_HELIUM_EFFORTS)];
        const effortsChanged = current === undefined
            || currentEfforts.length !== normalizedEfforts.length
            || normalizedEfforts.some((effort, index) => currentEfforts[index] !== effort);
        const modeChanged = current?.mode !== "google-level";
        const requiresChanged = current?.requiresEffort !== true;
        const hasBudgets = current?.effortBudgets !== undefined;
        // `suppressWhenOff` 会让 pi-ai 在 off 时发出 `thinkingLevel: "MINIMAL"`，noMinimal 模型必须一并剥离。
        const hasSuppress = noMinimal && current?.suppressWhenOff === true;

        if (effortsChanged || modeChanged || requiresChanged || hasBudgets || hasSuppress) {
            const {effortBudgets: _droppedBudgets, suppressWhenOff, ...restThinking} = current ?? {};
            nextThinking = {
                ...restThinking,
                ...(noMinimal || suppressWhenOff === undefined ? {} : {suppressWhenOff}),
                mode: "google-level",
                efforts: normalizedEfforts,
                requiresEffort: true,
            };
            thinkingChanged = true;
        }
    }

    let nextCompat = model.compat;
    let compatChanged = false;
    const compat = (model.compat ?? {}) as MutableCompat;
    const needMultimodal = compat.multimodalFunctionResponse !== true;
    const needPublicGemini = model.api === "google-generative-ai"
        && (compat.requiresSkipThoughtSignature !== true || compat.supportsFunctionPartId !== true);
    if (needMultimodal || needPublicGemini) {
        nextCompat = {
            ...compat,
            multimodalFunctionResponse: true,
            ...(model.api === "google-generative-ai" ? {requiresSkipThoughtSignature: true, supportsFunctionPartId: true} : {}),
        } as T["compat"];
        compatChanged = true;
    }

    if (!thinkingChanged && !compatChanged) return model;
    return {
        ...model,
        ...(thinkingChanged ? {thinking: nextThinking} : {}),
        ...(compatChanged ? {compat: nextCompat} : {}),
    };
}
