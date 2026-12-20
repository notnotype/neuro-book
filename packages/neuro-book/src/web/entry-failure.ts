/**
 * 插件入口没有运行时的原因（docs/specs/workbench/views.md 输出 2、docs/specs/settings/settings-window.md 输出 4）：视图外框、
 * 设置页外框、选项源与插件页共用。受阻原因是内核的闭合码表，文字在宿主目录；激活失败的异常原文是诊断，只进“详情”。
 */

import {MAX_STRING_LENGTH, redactText} from "@notnotype/nb-runtime/diagnostics";
import type {EntryBlocked, EntryState} from "@notnotype/nb-runtime/plugins";
import type {Text} from "@notnotype/nb-ui/text";

import {codeText} from "./failure-text";
import {hostText} from "./host-text";

const BLOCKED_KEYS = {
    "missing-service": "entryBlocked.missing-service",
    "location-mismatch": "entryBlocked.location-mismatch",
    "provider-blocked": "entryBlocked.provider-blocked",
    "provider-failed": "entryBlocked.provider-failed",
    "dependency-cycle": "entryBlocked.dependency-cycle",
    "version-mismatch": "entryBlocked.version-mismatch",
} as const satisfies Readonly<Record<EntryBlocked["reason"], `entryBlocked.${EntryBlocked["reason"]}`>>;

/** 受阻原因；`key` 是缺的服务或插件。 */
export function entryBlockedText(blocked: Pick<EntryBlocked, "reason" | "key">): Text {
    return codeText(hostText, BLOCKED_KEYS, blocked.reason, {key: blocked.key});
}

/** 激活失败的诊断原文，只放进“详情”；没有异常时是阶段与原因码。 */
export function entryFailureDetail(state: EntryState): string {
    const failure = state.failure;
    if (failure === null) return state.status;
    return failure.error === null ? `${failure.stage}/${failure.reason}` : redactText(failure.error.message, MAX_STRING_LENGTH);
}
