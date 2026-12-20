/**
 * 一次保存没成的码、它算哪一类，与给用户的一句（docs/specs/workbench/editor.md 输出 14）。命令结果、状态栏、组顶部与关窗询问共用这一份。
 */

import type {Text} from "@notnotype/nb-ui/text";
import type {RemoteFailureCode} from "@notnotype/nb-runtime/remote";

import type {FilesFailureCode} from "nbook/plugins/files/shared/contracts";
import type {TextResolver} from "nbook/shared/localized-text";
import {filesFailureText} from "nbook/web/files-failure-text";

import {editorText} from "../../shared/text";
import type {ActionFailure} from "../area";
import type {DocumentProblem} from "./store";

/** 保存之前就拦下，没有发出写入，或磁盘上的不是我们看到的那一份、没有覆盖它。 */
const REFUSED = {
    "closed": "saveFailures.closed",
    "unresolved": "saveFailures.unresolved",
    "unrepresentable": "saveFailures.unrepresentable",
    "conflict": "saveFailures.conflict",
    "ended": "saveFailures.ended",
    "not-ready": "saveFailures.not-ready",
    "exists": "saveFailures.exists",
} as const;

/** `not-written`：结果未知之后核对过磁盘，确定没有写进去。 */
export type SaveCode = keyof typeof REFUSED | "not-written" | FilesFailureCode | RemoteFailureCode;

/** 没保存成的一次：`detail` 是已脱敏的原文，没有时为空串，只进“详情”与诊断。 */
export interface SaveFailure extends DocumentProblem {
    readonly outcome: SaveOutcome;
}

/** `unknown`：写可能已经落盘，要用户先核对，不说没保存成。 */
export type SaveOutcome = "refused" | "failed" | "unknown";

export function saveOutcomeOf(code: string): SaveOutcome {
    if (code === "unknown-outcome") return "unknown";
    return Object.hasOwn(REFUSED, code) ? "refused" : "failed";
}

export function saveFailureText(code: string): Text {
    if (Object.hasOwn(REFUSED, code)) return editorText(REFUSED[code as keyof typeof REFUSED]);
    return code === "not-written" ? editorText("saveFailures.not-written") : filesFailureText(code);
}

/** 一份没存好的文档在列表里的一行（状态栏的提示、关窗询问）：没有确认的不说保存失败。 */
export function saveProblemLine(text: TextResolver, path: string, code: string): string {
    return text.t(saveOutcomeOf(code) === "unknown" ? editorText("status.unconfirmed", {path}) : editorText("status.failed", {path, reason: text.t(saveFailureText(code))}));
}

/** 打开没成的原因。订阅已结束时打开也是 `ended`，说法与保存不同。 */
export function openFailureText(code: string): Text {
    return code === "ended" ? editorText("document.serviceStopped") : filesFailureText(code);
}

/** 没保存成、标签因此还开着：确定没保存与不确定各有一句，码与原文进“详情”。 */
export function notSaved(address: string, failure: SaveFailure): ActionFailure {
    return {ok: false, reason: editorText(failure.outcome === "unknown" ? "refusal.saveUnknown" : "refusal.notSaved"), detail: failureLine(address, failure)};
}

/** 保存或覆盖没成：直接给原因。 */
export function saveRefused(address: string, result: {readonly code: string; readonly detail?: string}): ActionFailure {
    return {ok: false, reason: saveFailureText(result.code), detail: failureLine(address, {code: result.code, detail: result.detail ?? ""})};
}

/** 进“详情”的一行：地址、码与原文，供排查时对照。 */
export function failureLine(address: string, problem: DocumentProblem): string {
    return `${address}: ${problem.code}${problem.detail === "" ? "" : `: ${problem.detail}`}`;
}
