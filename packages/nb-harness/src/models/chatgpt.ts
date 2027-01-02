/**
 * 用 ChatGPT 订阅额度发请求的线规则（docs/specs/models/service.md 输出 33；依据 OpenAI 给开源应用的“ChatGPT plan usage”文档与它的
 * preview 限制，核实记在 w00075 t01 的 verification.md）。请求走公开的 OpenAI Responses 接口，认证是登录得到的访问令牌；与 API Key
 * 的差别只在请求体能带什么、模型列表长什么样。
 */

/** 订阅通道的对话地址：与 `openai` 模板的 Responses 地址相同。 */
export const CHATGPT_API_BASE = "https://api.openai.com/v1";

/**
 * preview 不收的请求字段：带上就以 `subscription_sharing_unsupported_capability` 失败。OpenAI 放开某个字段之前，这张表只增不减。
 * `previous_response_id` 也不收，但不能静默去掉：带着它的请求只发了上一轮之后的增量，去掉就丢了上下文（见下）。
 */
const UNSUPPORTED_FIELDS = [
    "background", "conversation", "max_output_tokens", "max_tool_calls", "metadata", "moderation", "multi_agent", "prompt",
    "prompt_cache_retention", "safety_identifier", "temperature", "top_logprobs", "top_p", "truncation", "user",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 把 pi-ai 建好的 Responses 请求体改成订阅通道收的样子（就地改）：去掉不收的字段；`store` 必须为假、`stream` 必须为真；
 * `role: "system"` 的消息不收，内容并进 `instructions`（在原有说明之后，按出现的先后）。pi-ai 对推理模型把系统提示发成
 * `role: "developer"`；preview 收不收它没有文档，一并并进 `instructions`，两种模型走同一条已知可行的路。
 */
export function sanitizeChatgptPayload(payload: Record<string, unknown>): void {
    // 适配器已按会话传入 `sessionId` 与 `providerSessionState`，由 `target.ts` 对 `login: "chatgpt"` 显式设 `statefulResponses: false`
    // 禁止 `previous_response_id` 串接；这里保留硬护栏，真出现了就失败，不发残缺的上下文。
    if (payload.previous_response_id !== undefined) throw new Error("the ChatGPT plan does not accept previous_response_id; the request must carry the full context");
    for (const field of UNSUPPORTED_FIELDS) delete payload[field];
    payload.store = false;
    payload.stream = true;
    if (!Array.isArray(payload.input)) return;
    const system: string[] = [];
    payload.input = payload.input.filter((item: unknown) => {
        if (!isRecord(item) || (item.role !== "system" && item.role !== "developer")) return true;
        const text = typeof item.content === "string" ? item.content : Array.isArray(item.content) ? item.content.map((part: unknown) => (isRecord(part) && typeof part.text === "string" ? part.text : "")).join("") : "";
        if (text !== "") system.push(text);
        return false;
    });
    if (system.length === 0) return;
    const instructions = typeof payload.instructions === "string" && payload.instructions !== "" ? [payload.instructions] : [];
    payload.instructions = [...instructions, ...system].join("\n\n");
}

/**
 * 请求失败时服务商给的订阅通道错误码（`error.code`）：额度用完、账号不合格等。只在错误正文里找已知的码，找不到为 null。
 * 额度用完可能在流中途以 `response.failed` 到，错误文字里同样带着这个码。
 */
export const CHATGPT_USAGE_LIMIT = "subscription_sharing_usage_limit_exceeded";
export const CHATGPT_ERROR_CODES = [
    CHATGPT_USAGE_LIMIT,
    "subscription_sharing_usage_unavailable",
    "subscription_sharing_user_not_eligible",
    "subscription_sharing_unsupported_capability",
    "subscription_sharing_route_not_supported",
    "subscription_sharing_invalid_user",
    "subscription_sharing_user_unavailable",
] as const;
export type ChatgptErrorCode = (typeof CHATGPT_ERROR_CODES)[number];

export function chatgptErrorCode(text: string): ChatgptErrorCode | null {
    return CHATGPT_ERROR_CODES.find((code) => text.includes(code)) ?? null;
}

/**
 * 订阅通道的终局应答（`OmpTarget.terminal`）：额度用完的 429 重发也不会好，以 `quota`、码 `chatgpt-usage-limit` 结束；其余交给适配器。
 * 流中途以 `response.failed` 到的额度用完不经这里，由适配器按 OMP 的用量标记归 `quota`。
 */
export async function chatgptTerminal(response: Response): Promise<{kind: "quota"; code: string; message: string} | null> {
    if (response.status !== 429) return null;
    const body = await response.text();
    return chatgptErrorCode(body) === CHATGPT_USAGE_LIMIT ? {kind: "quota", code: "chatgpt-usage-limit", message: body} : null;
}

/** 管理用量的页面：额度用完时引导用户去看（不推断何时恢复）。 */
export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";
