/**
 * 检测失败时分清“没有这个模型”与“这个地址上没有接口”（docs/specs/models/service.md 输出 30）。服务商对两者常常都回 404，
 * 状态码分不开，只能看原文：错误的类型、码或文字指向模型时是前者。各家的说法取自实测（w00066 t16 README“实测到的事实”）：
 *
 * - OpenAI：`The model … does not exist …`，`model_not_found`
 * - DeepSeek：`Model Not Exist`（400）
 * - Ollama：`model "x" not found, try pulling it first`
 * - Anthropic：`not_found_error` 加 `model: claude-9`
 * - Gemini：`models/gemini-9 is not found for API version v1beta`
 *
 * 地址不对时的 404 页面可能带请求路径（`/v1beta/models/x:generateContent`），路径里的 `models/` 不算说模型。
 * 认不出时交回 `not-found` 或 null，原文照样交给调用方，不会误报成“密钥不对”。
 */

/** 前面不能是斜杠或标识符字符：路径里的 `/models/x` 与 `gpt-model` 这类名字不算。 */
const MODEL_WORD = String.raw`(?<![/\w-])models?\b`;
const MODEL_MISSING = [
    /model_not_found/iu,
    /model[ _-]?not[ _-]?exists?/iu,
    new RegExp(String.raw`${MODEL_WORD}[^\n]{0,120}?\b(?:does not exist|do(?:es)? not exist|not (?:be )?found|is not found|not exists?|unknown|not supported|unsupported)`, "iu"),
    new RegExp(String.raw`not_found_error[^\n]{0,80}?${MODEL_WORD}\s*:`, "iu"),
    new RegExp(String.raw`(?:unknown|invalid|unsupported)\s+${MODEL_WORD}`, "iu"),
];

/** 原文开头的状态码：pi-ai 的报错写成 `404 …` 或 `Google API error (404): …`，结构化的状态码缺席时用它。 */
function statusInText(message: string): number | null {
    const match = /^\s*(\d{3})\b/u.exec(message) ?? /\berror \((\d{3})\)/iu.exec(message);
    return match === null ? null : Number(match[1]);
}

/**
 * `kind` 为 `provider` 的检测失败该带的 `code`：`model-not-found`、`not-found`，或认不出时 null。`code` 已经有值的（例如
 * `thinking-loop`）调用方不要再调。
 */
export function missingOf(failure: {readonly status?: number | null; readonly message: string}): "model-not-found" | "not-found" | null {
    const status = failure.status ?? statusInText(failure.message);
    if (status !== 404 && status !== 400 && status !== 405) return null;
    if (status !== 405 && MODEL_MISSING.some((pattern) => pattern.test(failure.message))) return "model-not-found";
    return status === 400 ? null : "not-found";
}
