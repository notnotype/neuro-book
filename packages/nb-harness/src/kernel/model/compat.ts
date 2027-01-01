/**
 * 对 OMP 目录里尚有缺口的 Gemini 4 原生 `google-level` 模型做能力修正：
 *
 * 1. `gemini-4-neon`、`gemini-4-carbon`、`gemini-4-argon`、`gemini-4-hydrogen`（含派生变体与自定义/中性端点）
 *    在 Google 原生 `thinkingLevel` 接口上不接受 `MINIMAL`（HTTP 400 INVALID_ARGUMENT）；`@oh-my-pi/pi-catalog@18.17.0`
 *    的 `classes/gemini.kdl` 只对特定服务商的 `gemini-4-argon` 去掉了 `minimal`，漏掉其余 Gemini 4 模型与 `generic-endpoint`。
 * 2. `gemini-helium` 属于 Gemini 4 系列，但 ID 不含数字 `4`，`@oh-my-pi/pi-catalog@18.17.0` 的 `revision prefix="gemini-"`
 *    匹配不到 `>=3`，会误判为旧代 `mode: "budget"` 且无 `requiresEffort`，无 `effort` 时发出 `thinkingBudget: 0` 触发 400，
 *    同时漏掉 Gemini 3+ 原生协议的 `requiresSkipThoughtSignature` 等兼容标记。
 *
 * 上游 `@oh-my-pi/pi-catalog` 补齐这些规则后，条件分支自然命中“无需修改”并原样返回传入对象，零分配。
 */

import type {Effort, Model} from "@oh-my-pi/pi-catalog";

const GOOGLE_LEVEL_APIS = new Set(["google-generative-ai", "google-vertex", "google-gemini-cli"]);
const GEMINI_NO_MINIMAL_PATTERN = /^gemini-4-(?:argon|carbon|neon|hydrogen)(?:$|-)/u;
const GEMINI_HELIUM_PATTERN = /^gemini-(?:4-)?helium(?:$|-)/u;

const DEFAULT_NO_MINIMAL_EFFORTS: readonly Effort[] = ["low", "medium", "high"] as Effort[];
const DEFAULT_HELIUM_EFFORTS: readonly Effort[] = ["minimal", "low", "medium", "high"] as Effort[];

type MutableCompat = Record<string, unknown> & {
    multimodalFunctionResponse?: boolean;
    requiresSkipThoughtSignature?: boolean;
    supportsFunctionPartId?: boolean;
};

/** 归一化模型的推理档位与 Gemini 4 协议标记；无需修正时原样返回原对象。 */
export function normalizeModelCompat<T extends Model>(model: T): T {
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
