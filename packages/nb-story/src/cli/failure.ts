/**
 * 命令行的失败输出（docs/specs/story/cli-skill.md 输出 2）：给人看的是中文，写标准错误；`--json` 时标准输出只有
 * `{"ok": false, "error": {"code", "message", …}}`，`message` 是英文的开发诊断，脚本按 `code` 分支。
 */

import {failureText, type FailureBody} from "../contract/problems";
import type {EntityCandidate} from "../core/errors";
import type {CliIo} from "./main";

export interface CliFailure {
    readonly code: string;
    /** 给人看的中文。 */
    readonly text: string;
    /** `--json` 的英文诊断。 */
    readonly message: string;
    /** `model_failed` 时是哪一类（nb-harness 的 `errorKind`）。 */
    readonly kind?: string | undefined;
    readonly candidates?: readonly EntityCandidate[] | undefined;
}

export function failureOf(failure: Pick<FailureBody, "code" | "message" | "problem" | "params"> & {candidates?: readonly EntityCandidate[] | undefined}): CliFailure {
    return {code: failure.code, text: failureText(failure), message: failure.message, candidates: failure.candidates};
}

/** `next` 是给人看的下一步，`data` 是失败时仍要交出的结果（只在 `--json`）。 */
export function printFailure(io: CliIo, json: boolean, failure: CliFailure, next?: string, data?: unknown): void {
    const {code, text, message, kind, candidates} = failure;
    if (json) {
        io.stdout(JSON.stringify({ok: false, error: {code, message, ...(kind === undefined ? {} : {kind}), ...(candidates === undefined ? {} : {candidates})}, ...(data === undefined ? {} : {data})}));
        return;
    }
    io.stderr(`错误（${code}${kind ? `，${kind}` : ""}）：${text}${next ? `\n下一步：${next}` : ""}`);
}
