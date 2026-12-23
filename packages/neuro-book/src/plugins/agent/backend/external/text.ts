/** 外部调用与 `context` 共用的文字处理：UTF-8 截断（只切在完整字符的边界，不留半个汉字），与没有得到批准时给外部 Agent 的话。 */

import type {ApprovalEnd} from "./approvals";

/** 前 `limit` 个字节，退到完整字符的边界（UTF-8 的后续字节是 `10xxxxxx`）。 */
export function headBytes(bytes: Uint8Array, limit: number): Uint8Array {
    if (bytes.length <= limit) return bytes;
    let end = limit;
    while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    return bytes.subarray(0, end);
}

/** 文字的前 `limit` 个字节（按 UTF-8 编码算），退到完整字符的边界。 */
export function headOf(text: string, limit: number): string {
    const bytes = new TextEncoder().encode(text);
    return bytes.length <= limit ? text : new TextDecoder().decode(headBytes(bytes, limit));
}

/** 等用户批准而没有得到批准时，失败码与给外部 Agent 的话。每一种都表示这一次没有执行。 */
export function notApprovedText(tool: string, end: Exclude<ApprovalEnd, {kind: "allowed"}>): {readonly code: string; readonly text: string} {
    switch (end.kind) {
        case "denied": return {code: "user-denied", text: `The user denied the call to ${tool}.${end.note === undefined ? "" : ` The user said: ${end.note}`}`};
        case "expired": return {code: "approval-expired", text: `${tool} was not run: nobody approved it in NeuroBook within 5 minutes. Tell the user that NeuroBook is asking for approval (the NeuroBook window must be open), then call ${tool} again.`};
        case "cancelled": return {code: "call-cancelled", text: `${tool} was not run: the call was cancelled while it waited for approval.`};
        case "stopping": return {code: "agent-stopping", text: `${tool} was not run: NeuroBook is stopping.`};
        case "disabled": return {code: "external-disabled", text: `${tool} was not run: the user turned off external Agent access in the NeuroBook settings.`};
    }
}

/** 重发的写入这一次没有执行：上一次可能已经写了，不能让调用方以为什么都没发生。 */
export function resentText(tool: string, why: string): string {
    return `${why} This repeats an earlier call to ${tool} that may already have changed the content: read it back before you decide what to do.`;
}
