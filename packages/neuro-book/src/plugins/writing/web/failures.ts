/** 没写成、没收下的几种原因怎么说、下一步去哪（docs/specs/writing/pipeline.md 输出 19）。 */

import type {TextRef} from "@notnotype/nb-ui/text";

import type {ChapterDraftFailure} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";

import {RECORD_FAILURES} from "../shared/match";
import {writingText} from "../shared/text";

type Known = "unbound" | "auth" | "quota" | "rate-limit" | "network" | "length" | "gate" | "context" | "style" | "limit" | "interrupted" | "lost" | "outline" | "active" | "changed" | "there" | "moved" | "partly" | "blocked" | "unreadable" | "world" | "cut-off" | "unmatched" | "rewritten" | "not-undone" | "other";

/** 服务端与运行上的错误码归到几句话里；运行上的模型错误码是 `model-` 加模型服务交回的类别。 */
const REASONS: Readonly<Record<string, Known>> = {
    "role-unbound": "unbound",
    "no-model": "unbound",
    "no-credentials": "auth",
    "model-auth": "auth",
    "model-quota": "quota",
    "model-rate-limit": "rate-limit",
    "model-network": "network",
    "model-length": "length",
    "hard-gate-failed": "gate",
    "context-insufficient": "context",
    "invalid-style-slots": "style",
    "limit-reached": "limit",
    "outline-missing": "outline",
    "already-active": "active",
    "baseline-changed": "changed",
    "already-there": "there",
    "chapter-missing": "moved",
    [RECORD_FAILURES.unreadable]: "unreadable",
    [RECORD_FAILURES.world]: "world",
    [RECORD_FAILURES.refused]: "world",
    "partly-there": "partly",
};
const SETTINGS: Partial<Record<Known, NonNullable<ChapterDraftFailure["settings"]>>> = {unbound: "roles", auth: "providers", quota: "providers"};

export const say = (reason: Known): ChapterDraftFailure => ({text: writingText(`errors.${reason}`), settings: SETTINGS[reason] ?? null, copy: reason === "moved" || reason === "partly"});
export const failureOf = (code: string): ChapterDraftFailure => say(REASONS[code] ?? "other");
export const reasonText = (reason: Known): TextRef => say(reason).text;

/** 停下的运行为什么没做完；做完了，或作者自己停的，为 null。`written`：有没有留下能收的稿。 */
export function runFailure(run: FlowRunSummary, written: boolean): ChapterDraftFailure | null {
    if (run.state === "failed") return failureOf(run.error ?? "");
    if (run.state === "interrupted") return say(written ? "interrupted" : "lost");
    if (run.state === "completed") return written ? null : say("gate");
    return run.state === "paused" ? (written ? null : say("other")) : run.state === "incompatible" ? say("other") : null;
}

/** 没对上正文的原因；作者自己停的、对完了的为 null。 */
export function matchFailure(run: FlowRunSummary): ChapterDraftFailure | null {
    if (run.state === "interrupted") return say("cut-off");
    return run.state === "failed" || run.state === "incompatible" ? say(REASONS[run.error ?? ""] ?? "unmatched") : null;
}
