/** 运行的状态怎么显示：归到视图的五种色调、写成一句、算已用时。 */

import type {WorkflowRunTone} from "@notnotype/nb-workflow-ui/vue";

import type {FlowRunState, FlowRunSummary} from "../shared/contracts";
import {workflowText} from "../shared/text";

const TONES: Readonly<Record<FlowRunState, WorkflowRunTone>> = {
    running: "running",
    waiting: "waiting",
    paused: "stopped",
    interrupted: "stopped",
    incompatible: "stopped",
    abandoned: "stopped",
    failed: "failed",
    completed: "completed",
};

export const toneOf = (state: FlowRunState): WorkflowRunTone => TONES[state];
export const stateText = (state: FlowRunState) => workflowText(`state.${state}`);
export const isLive = (summary: Pick<FlowRunSummary, "state">): boolean => summary.state === "running" || summary.state === "waiting";
/** 停下、中断的可以接着做；一次写完的流程没有中间步骤，接不上。 */
export const canResume = (summary: FlowRunSummary): boolean => summary.durability === "durable" && (summary.state === "paused" || summary.state === "interrupted" || summary.state === "failed");

/** 出错的运行写一句为什么；认不出的错误码只说有一步没做完，原因在那个节点的检视器里。 */
export function failureText(summary: Pick<FlowRunSummary, "state" | "error">): ReturnType<typeof workflowText> | null {
    if (summary.state !== "failed") return null;
    const code = summary.error ?? "";
    if (code === "no-model" || code === "role-unbound") return workflowText("failure.unbound");
    if (code.startsWith("model-")) return workflowText("failure.model");
    if (code === "limit-reached") return workflowText("failure.limit");
    return workflowText("failure.step");
}

/** 已用时：还在跑的算到 `now`，停下的算到最后一次变化。 */
export function runDuration(summary: FlowRunSummary, now: number): number {
    const end = isLive(summary) ? now : summary.endedAt ?? summary.updatedAt;
    return Math.max(0, end - summary.createdAt);
}
