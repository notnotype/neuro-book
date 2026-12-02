/**
 * `@notnotype/nb-harness/kit/approval`：审批判定（docs/specs/agent/permissions.md）。三层规则、自有目录、来源与判定顺序在这里；审批者与
 * 转问由宿主给（`createApprovalHook` 的 `review`、`escalate`），审批模型是审批者的一种实现（`modelReviewer`）。
 */

export {createApprovalHook} from "./hook.js";
export type {ApprovalHookOptions} from "./hook.js";
export {decide} from "./judge.js";
export type {Decision, GateTexts, ModeWriteAction, RuleCause, RuleOutcome} from "./judge.js";
export {AUTO_REVIEW_TIMEOUT_MS, modelReviewer} from "./review.js";
export type {ModelReviewerOptions} from "./review.js";
export {evaluate, layerResult, matchesCommand, matchesTool, mergeLayers, needsSubjects, ROOT_ABSENT} from "./rules.js";
export type {CallView, GlobExpander, LayerHit, PathSubject, RuleHit, RuleLayer} from "./rules.js";
export type {Escalate, Escalation, ReviewRequest, Reviewer} from "./types.js";
export type {ApprovalCause} from "../shapes.js";
