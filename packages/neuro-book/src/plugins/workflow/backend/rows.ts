/**
 * 后台任务清单同步内存投影（docs/specs/workflow/host.md 输出 12、docs/specs/workbench/background-tasks.md 输出 18–21）：
 * - `rows()` 同步零 I/O，活跃运行（`running`、`waiting`）优先，已结束历史不超过 50 行，总行数严格不超过 100 行；
 * - `running` 行 `stoppable: true`，`waiting` 行 `stoppable: false`；
 * - `hideSucceeded` 流程已完成时不列入。
 */

import {isTextRef} from "@notnotype/nb-ui/text";
import type {Text} from "@notnotype/nb-ui/text";

import type {ProvidedRow, RowState, TaskProvider} from "nbook/plugins/tasks/shared/contracts";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {OPEN_RUN_COMMAND} from "../shared/contracts";
import type {FlowDefinition, FlowRunState, FlowRunSummary} from "../shared/contracts";
import {failureReason} from "../shared/failure";
import type {WorkflowHostCore} from "./host";

const KIND = "flow";
const KIND_LABEL: Text = {"zh-CN": "流程", "en-US": "Flow"};
export const MAX_TOTAL_TASK_ROWS = 100;
export const MAX_ENDED_TASK_ROWS = 50;

const ROW_STATES: Readonly<Record<FlowRunState, RowState>> = {
    running: "running",
    waiting: "waiting",
    paused: "interrupted",
    interrupted: "interrupted",
    failed: "failed",
    incompatible: "interrupted",
    completed: "succeeded",
    abandoned: "cancelled",
};

const STATE_MESSAGES: Partial<Readonly<Record<FlowRunState, Text>>> = {
    paused: {"zh-CN": "停下了，可以接着做", "en-US": "Stopped. It can be resumed."},
    interrupted: {"zh-CN": "中断（上一请求可能已计费），可以接着做", "en-US": "Interrupted (previous request may have been billed). It can be resumed."},
    incompatible: {"zh-CN": "流程版本已变更，不能接着做", "en-US": "Left by an incompatible flow version. It cannot be resumed."},
};

/** 失败的一行写“失败”和一句原因：只有标记时，看着像刚做完的那一件标错了。 */
function failedMessage(error: string | null): Text {
    const reason = failureReason(error);
    return {"zh-CN": `失败：${zhCN.failure[reason]}`, "en-US": `Failed: ${enUS.failure[reason]}`};
}

export function taskProvider(core: WorkflowHostCore, since: number): TaskProvider {
    return {
        rows: () => {
            const active: FlowRunSummary[] = [];
            const inactive: FlowRunSummary[] = [];
            for (const summary of core.summaries()) {
                if (summary.endedAt !== null && summary.endedAt < since) continue;
                const flow = core.flow(summary.flow);
                if (summary.state === "completed" && flow?.hideSucceeded === true) continue;
                if (summary.state === "running" || summary.state === "waiting") {
                    active.push(summary);
                } else {
                    inactive.push(summary);
                }
            }
            const boundedActive = active.slice(0, MAX_TOTAL_TASK_ROWS);
            const remainingBudget = Math.max(0, MAX_TOTAL_TASK_ROWS - boundedActive.length);
            const boundedInactive = inactive.slice(0, Math.min(MAX_ENDED_TASK_ROWS, remainingBudget));
            return [...boundedActive, ...boundedInactive].map((summary) =>
                rowOf(summary, core.flow(summary.flow), core.projectTitle(summary.run) ?? summary.project),
            );
        },
        subscribe: (notify) => core.onChanged(notify),
        stop: async (run) => {
            const found = await core.find(run);
            if (!found.ok) {
                return {kind: "rejected", reason: {"zh-CN": "这个流程已经不在了", "en-US": "This flow no longer exists."}};
            }
            if (found.value.state !== "running") {
                return {kind: "rejected", reason: {"zh-CN": "当前状态无需停下", "en-US": "This flow is not currently running."}};
            }
            const result = await core.stop(run);
            return result.ok
                ? {kind: "accepted"}
                : {kind: "rejected", reason: {"zh-CN": "无法停下该流程", "en-US": "Could not stop this flow."}};
        },
    };
}

/** 流程名后面接上这一次的说明；名字要到窗口里才查得到字的（目录里的键）接不上，照旧只写名字。 */
function titled(title: Text, note: string | undefined): Text {
    if (note === undefined || isTextRef(title)) return title;
    if (typeof title === "string") return `${title} · ${note}`;
    return Object.fromEntries(Object.entries(title).map(([locale, name]) => [locale, `${name} · ${note}`]));
}

function rowOf(summary: FlowRunSummary, flow: FlowDefinition | null, projectTitle: string): ProvidedRow {
    const {state} = summary;
    const live = state === "running" || state === "waiting";
    const phase = summary.phase === null ? undefined : flow?.phases[summary.phase];
    const ask = state === "waiting" && summary.ask !== null ? flow?.asks[summary.ask.name]?.title : undefined;
    return {
        id: summary.run,
        title: titled(flow?.title ?? KIND_LABEL, summary.note),
        message: state === "failed" ? failedMessage(summary.error) : STATE_MESSAGES[state] ?? ask ?? (state === "running" ? phase ?? null : null),
        state: ROW_STATES[state],
        kind: KIND,
        kindLabel: KIND_LABEL,
        form: "once",
        owner: {kind: "project", project: summary.project, title: projectTitle},
        startedAt: summary.createdAt,
        endedAt: live ? null : summary.endedAt ?? summary.updatedAt,
        stoppable: state === "running",
        open: {command: OPEN_RUN_COMMAND, args: {run: summary.run}},
    };
}
