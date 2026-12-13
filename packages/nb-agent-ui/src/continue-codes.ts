/**
 * 出错之后给不给“继续”，以及占位文字按什么档写（docs/specs/agent/conversation.md 输出 9）。
 *
 * 判据与内核 `start` 能不能接着跑出错的运行是同一件事：内核看叶子上最后一次对话运行的收口方式与最后一轮有没有正常结束
 * （`kernel-state.ts` 的 `lastChat`），转录器照它记；这里只多一层产品判断：内核 `start` 能接着跑、但接着跑必然再失败或按 Spec 该换说法
 * 的码，界面不给“继续”。对照测试（`kernel-transcript.test.ts`）按它逐个核对内核的真实表现，以后加了新的守卫码，对照测试先红。
 */

import type {ResumeState} from "./types";

/**
 * 内核能接着跑、界面不给“继续”的码：接着跑必然再失败，或按 Spec 的处理方式是换说法、换模型：
 * - `tool-call-loop`：`start` 的 `turnStarted.inputId` 为 null，不解除守卫，下一次请求在拦截层被拒（run-guards 输出 10）。
 * - `thinking-loop`：models.md 失败表要求不重发，换说法或换模型再试。
 * - `tools-missing`：会话进只读，`start` 得 `read-only`。
 * - `request-invalid`：同一叶子算出同一个请求。
 *
 * 真相源是内核的 `noContinueCodes`（nb-harness 的 `kernel/codes`）：内核的用户 `resume`、`release` 在这样的叶子上也不先接着跑
 * （runtime.md 输出 106）。核心不依赖 nb-harness（`boundary.test.ts`），所以这里按结构再写一份，`kernel-transcript.test.ts` 的契约用例
 * 核对两份集合相等。
 */
export const NO_CONTINUE_CODES: ReadonlySet<string> = new Set(["tool-call-loop", "thinking-loop", "tools-missing", "request-invalid"]);

/** 用户在外面处理好就能继续的码（额度、密钥、费用上限、Profile、模型与凭据）：占位文字写“处理后按回车继续”。 */
export const FIX_CODES: ReadonlySet<string> = new Set([
    "cost-limit", "profile-failed", "no-model", "no-credentials", "unknown-model", "role-unbound", "unsupported-content", "endpoint-mismatch",
]);

/** 同上，但按错误类别（`runEnded.error.kind`）判：额度用完、密钥无效。 */
const FIX_KINDS: ReadonlySet<string> = new Set(["quota", "auth"]);

/**
 * 以 `error` 收口的运行给哪一档“继续”；不给时为 null。`code` 优先于 `kind`：同一个类别下，内核与守卫写的码比类别说得更准。
 * 不看会话是不是空闲、最后一轮有没有结束，那是调用方（转录器）的事。
 */
export function errorResumeState(error: {readonly kind?: string | null; readonly code?: string | null}): Exclude<ResumeState, "interrupted"> | null {
    const code = error.code ?? null;
    const kind = error.kind ?? null;
    if (code !== null && NO_CONTINUE_CODES.has(code)) return null;
    if ((code !== null && FIX_CODES.has(code)) || (kind !== null && FIX_KINDS.has(kind))) return "error-fix";
    if (kind === "rate_limit") return "error-wait";
    return "error";
}
