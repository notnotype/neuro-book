/**
 * 工具失败码到给用户的一句（docs/specs/agent/conversation.md 输出 77）：画在工具详情的第一行，下面是工具的原文。只收文件、网页
 * 与内核这些各工具共有、用户看得懂的码；领域自己的码有一百多个，多半只有模型用得上，不在表里的交回 `undefined`，详情只有原文。
 */

import type {KernelToolFailure} from "@notnotype/nb-agent-ui";
import type {TextRef} from "@notnotype/nb-ui/text";

import {agentText} from "../shared/text";

export const TOOL_FAILURE_KEYS = {
    "invalid-arguments": "toolFailures.invalid-arguments",
    "invalid-request": "toolFailures.invalid-arguments",
    "unknown-tool": "toolFailures.tool-unavailable",
    "tool-unavailable": "toolFailures.tool-unavailable",
    "tool-threw": "toolFailures.tool-threw",
    "approval-unavailable": "toolFailures.approval-unavailable",
    "invalid-address": "toolFailures.invalid-address",
    "unknown-scheme": "toolFailures.invalid-address",
    "outside-root": "toolFailures.outside-root",
    "protected-path": "toolFailures.protected-path",
    "not-a-file": "toolFailures.not-a-file",
    "not-a-directory": "toolFailures.not-a-directory",
    "unsupported-capability": "toolFailures.unsupported",
    "not-found": "toolFailures.not-found",
    "project-not-found": "toolFailures.project-not-found",
    "exists": "toolFailures.exists",
    "conflict": "toolFailures.conflict",
    "permission-denied": "toolFailures.permission-denied",
    "not-text": "toolFailures.not-text",
    "too-large": "toolFailures.too-large",
    "io-failed": "toolFailures.io-failed",
    "timeout": "toolFailures.timeout",
    "unreachable": "toolFailures.unreachable",
    "bad-response": "toolFailures.bad-response",
    "no-key": "toolFailures.no-key",
    "cancelled": "toolFailures.cancelled",
    "aborted": "toolFailures.cancelled",
    "unknown-outcome": "toolFailures.unknown-outcome",
} as const satisfies Readonly<Record<string, `toolFailures.${string}`>>;

/** 结果未知的调用不看码：内核给没收尾的调用写的是 `aborted`，说“已取消”会让用户以为没有执行，其实要先核对。 */
export function toolFailureText({code, status}: Pick<KernelToolFailure, "code" | "status">): TextRef | undefined {
    if (status === "unknown") return agentText(TOOL_FAILURE_KEYS["unknown-outcome"]);
    return Object.hasOwn(TOOL_FAILURE_KEYS, code) ? agentText(TOOL_FAILURE_KEYS[code as keyof typeof TOOL_FAILURE_KEYS]) : undefined;
}
