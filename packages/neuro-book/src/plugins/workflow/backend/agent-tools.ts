/**
 * `nbook.workflow` 面向 Agent 的统一工作流目录与一等工具集（docs/specs/workflow/host.md）：
 * - `workflow_list`：列出当前对 Agent 可见（`catalog.agentAccess !== "none"`）的目录工作流；
 * - `workflow_run`：按目录启动工作流（透传 `origin: sessionId`，遵守 `agentAccess` 审批等级、并发互斥、预算预占与人工门）；
 * - `workflow_status`：查询运行状态、活态拓扑图摘要、候选快照引用与等待中的人工门信息；
 * - `workflow_stop`：请求停止一条运行中的工作流。
 *
 * 安全红线：
 * - Agent 工具只能发现、启动、查看、停止工作流；
 * - 严禁替作者落盘正文（无 `commitDraft`）、严禁代答人工门（无 `answer`）、严禁抢选快照（无 `select`）、严禁调高费用或次数上限（无 `raiseLimits`）。
 */

import {randomUUID} from "node:crypto";

import type {JsonValue, ToolEffect, ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {agentTool} from "nbook/plugins/agent/shared/contracts";
import type {AgentToolImplementation} from "nbook/plugins/agent/shared/contracts";
import {bookSubjects} from "nbook/shared/book-ref";

import {WORKFLOW_TOOL_IDS} from "../shared/contracts";
import type {FlowCatalogEntry, FlowRunSummary, WorkflowGraphSnapshot} from "../shared/contracts";
import type {WorkflowHostCore} from "./host";

const OPTIONAL_PROJECT = {
    type: "string",
    minLength: 1,
    description: "目标作品 id 或短名；省略时使用当前会话所属作品（会话未绑定作品时必填）。",
} as const;

const listToolDecl = agentTool(WORKFLOW_TOOL_IDS.list, {
    providerName: "workflow_list",
    group: "工作流",
    summary: {"zh-CN": "列出可调用的工作流目录", "en-US": "Lists workflows exposed in the agent catalog."},
    description: "列出当前已登记且对 Agent 可见的工作流目录（flow id、标题、摘要、适用时机、输入 schema 与审批要求 agentAccess）。只读，不启动任何流程，未绑定作品的会话也可调用。",
    parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
});

const runToolDecl = agentTool(WORKFLOW_TOOL_IDS.run, {
    providerName: "workflow_run",
    group: "工作流",
    summary: {"zh-CN": "启动一条目录中的工作流", "en-US": "Starts a workflow from the unified catalog."},
    description: [
        "按 flow id 与 input 启动一条已登记在目录中的确定性工作流（先用 workflow_list 查看可用流程与输入要求）。",
        "运行遵守作品并发互斥键、预算预占与人工门限制；不接受覆盖预算上限，也不会自动落盘草稿或代答人工门。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            project: OPTIONAL_PROJECT,
            flow: {type: "string", minLength: 1, description: "目标工作流 id（来自 workflow_list）。"},
            input: {description: "传给该工作流的 JSON 输入对象（须符合其 inputSchema）。"},
            requestId: {type: "string", minLength: 1, description: "可选幂等请求键；省略时由宿主生成。"},
        },
        required: ["flow", "input"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
    book: true,
});

const statusToolDecl = agentTool(WORKFLOW_TOOL_IDS.status, {
    providerName: "workflow_status",
    group: "工作流",
    summary: {"zh-CN": "查询工作流运行状态与活态图摘要", "en-US": "Checks workflow run status and live graph summary."},
    description: "查询一条工作流运行的状态、花费与上限、活态拓扑图进度摘要（当前活跃节点、轮次、完成进度）、候选快照引用以及等待中的人工门信息。只读，不泄露私密便签或全文草稿。",
    parameters: {
        type: "object",
        properties: {
            project: OPTIONAL_PROJECT,
            run: {type: "string", minLength: 1, description: "工作流运行 id。"},
        },
        required: ["run"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    book: true,
});

const stopToolDecl = agentTool(WORKFLOW_TOOL_IDS.stop, {
    providerName: "workflow_stop",
    group: "工作流",
    summary: {"zh-CN": "请求停止一条运行中的工作流", "en-US": "Requests stopping a running workflow."},
    description: "中止指定运行中的工作流（不会删除已有快照，也不会代答人工门或落盘正文）。",
    parameters: {
        type: "object",
        properties: {
            project: OPTIONAL_PROJECT,
            run: {type: "string", minLength: 1, description: "工作流运行 id。"},
        },
        required: ["run"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
    book: true,
});

export const WORKFLOW_AGENT_TOOL_CONTRIBUTIONS = [
    listToolDecl.contribution,
    runToolDecl.contribution,
    statusToolDecl.contribution,
    stopToolDecl.contribution,
] as const;

export const WORKFLOW_AGENT_TOOL_EVENTS = [
    listToolDecl.activationEvent,
    runToolDecl.activationEvent,
    statusToolDecl.activationEvent,
    stopToolDecl.activationEvent,
] as const;

const failed = (code: string, text: string, details?: Readonly<Record<string, JsonValue>>): ToolResult => ({
    status: "error",
    code,
    text,
    ...(details === undefined ? {} : {details}),
});

/**
 * 严守 `shared/book-ref.ts` 字面一致铁律：绝不做 `.trim()` 隐式归一化，防止审批钩子 `subjects`/`effect`
 * 与 `execute` 看到不同字面值从而绕过按作品或按工作流配置的拒绝规则。
 */
function parseStrictLiteral(
    raw: unknown,
    field: string,
): {readonly ok: true; readonly value: string} | {readonly ok: false; readonly result: ToolResult} {
    if (typeof raw !== "string" || raw === "" || raw !== raw.trim()) {
        return {
            ok: false,
            result: failed(
                "invalid-arguments",
                `${field} 必须是非空且不含首尾空白的字符串字面值。`,
                {field},
            ),
        };
    }
    return {ok: true, value: raw};
}

function resolveTargetProject(
    session: {readonly project?: string | undefined},
    args: Readonly<Record<string, unknown>>,
): {readonly ok: true; readonly value: string} | {readonly ok: false; readonly result: ToolResult} {
    // 显式传入 project 时严格校验字面值，绝不回落到 session.project（MF-01 / book-ref.ts 铁律）。
    if (args["project"] !== undefined) {
        return parseStrictLiteral(args["project"], "project");
    }
    if (typeof session.project === "string" && session.project !== "" && session.project === session.project.trim()) {
        return {ok: true, value: session.project};
    }
    return {
        ok: false,
        result: failed("invalid-arguments", "当前会话未绑定作品，请显式传入非空且无首尾空白的 project 参数。"),
    };
}

function summarizeGraphForAgent(graph: WorkflowGraphSnapshot): JsonValue {
    const completedNodes = graph.nodes.filter((n) => n.status === "completed").length;
    const failedNodes = graph.nodes.filter((n) => n.status === "failed").length;
    const rolledBackNodes = graph.nodes.filter((n) => n.status === "rolled_back").length;
    const activeNodes = graph.nodes
        .filter((n) => graph.activeNodeIds.includes(n.nodeId))
        .map((n) => ({
            nodeId: n.nodeId,
            label: n.label,
            kind: n.kind,
            round: n.round,
            ...(n.actorTag === undefined ? {} : {actorTag: n.actorTag}),
        }));
    const currentRound = graph.nodes.reduce((max, n) => Math.max(max, n.round), 0);
    return {
        totalNodes: graph.nodes.length,
        completedNodes,
        failedNodes,
        rolledBackNodes,
        currentRound,
        activeNodes,
        edgesCount: graph.edges.length,
        ...(graph.loopStates === undefined ? {} : {loopStates: graph.loopStates}),
    } as unknown as JsonValue;
}

function formatCatalogText(entries: readonly FlowCatalogEntry[]): string {
    if (entries.length === 0) return "当前没有对 Agent 开放的目录工作流。";
    const lines = entries.map((entry) => {
        const accessLabel = entry.agentAccess === "approval" ? "需人工审批" : "允许直接触发";
        return `- ${entry.flow}（${entry.title}｜${accessLabel}）：${entry.summary}${entry.whenToUse ? `｜适用：${entry.whenToUse}` : ""}`;
    });
    return `可用工作流目录（共 ${String(entries.length)} 条）：\n${lines.join("\n")}`;
}

function formatStatusText(summary: FlowRunSummary, graph: WorkflowGraphSnapshot | null): string {
    const parts = [
        `工作流 ${summary.flow}（运行 ${summary.run}）：状态 ${summary.state}`,
        `调用 ${String(summary.spend.calls)}/${String(summary.limits.calls)}`,
    ];
    if (summary.phase !== null) parts.push(`阶段 ${summary.phase}`);
    if (graph !== null) {
        const done = graph.nodes.filter((n) => n.status === "completed").length;
        parts.push(`节点进度 ${String(done)}/${String(graph.nodes.length)}`);
        const loops = graph.loopStates ?? [];
        if (loops.length > 0) {
            const lastLoop = loops[loops.length - 1]!;
            parts.push(`循环 ${lastLoop.label} 第 ${String(lastLoop.currentRound)}/${String(lastLoop.maxRounds)} 轮${lastLoop.exitReason ? `（${lastLoop.exitReason}）` : ""}`);
        }
    }
    if (summary.snapshots.length > 0) {
        const labels = summary.snapshots.map((s) => `${s.label}:${s.status}`).join(", ");
        parts.push(`候选快照 [${labels}]（仅可由作者在界面审阅采纳）`);
    }
    if (summary.ask !== null) {
        parts.push(`等待作者回答人工门「${summary.ask.name}」（工具不可代答）`);
    }
    return parts.join("；");
}

function canAgentAccessRun(
    core: WorkflowHostCore,
    summary: FlowRunSummary,
    sessionId: string,
): boolean {
    if (core.catalogFlow(summary.flow) !== null) return true;
    return summary.origin !== null && summary.origin === sessionId;
}

export function workflowAgentTools(core: WorkflowHostCore): Readonly<Record<string, AgentToolImplementation>> {
    const listImpl: AgentToolImplementation = {
        create: () => ({
            execute: async (): Promise<ToolResult> => {
                const items = core.catalog();
                return {
                    text: formatCatalogText(items),
                    details: {
                        flows: items as unknown as JsonValue,
                    },
                };
            },
        }),
    };

    const runImpl: AgentToolImplementation = {
        subjects: (args) => [
            ...bookSubjects(args),
            ...(args["flow"] !== undefined ? [{kind: "workflow", value: typeof args["flow"] === "string" ? args["flow"] : String(args["flow"])}] : []),
        ],
        effect: (args): ToolEffect => {
            const rawFlow = args["flow"];
            if (typeof rawFlow !== "string" || rawFlow === "" || rawFlow !== rawFlow.trim()) {
                return "write";
            }
            const found = core.catalogFlow(rawFlow);
            // `agentAccess === "allowed"` 允许免写审批；`"approval"` 或未命中目录一律按 `"write"` 走审批门。
            return found?.entry.agentAccess === "allowed" ? "read" : "write";
        },
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const projectRes = resolveTargetProject(session, args);
                if (!projectRes.ok) return projectRes.result;
                const flowRes = parseStrictLiteral(args["flow"], "flow");
                if (!flowRes.ok) return flowRes.result;
                const flowId = flowRes.value;
                const catalogEntry = core.catalogFlow(flowId);
                if (catalogEntry === null) {
                    return failed(
                        "unknown-flow",
                        `工作流「${flowId}」未登记或未向 Agent 目录开放（请先调用 workflow_list 查询可用流程）。`,
                        {flow: flowId},
                    );
                }
                let requestId: string;
                if (args["requestId"] !== undefined) {
                    const reqRes = parseStrictLiteral(args["requestId"], "requestId");
                    if (!reqRes.ok) return reqRes.result;
                    requestId = reqRes.value;
                } else {
                    requestId = `agent:${session.sessionId}:${randomUUID()}`;
                }
                const input = (args["input"] ?? null) as JsonValue;

                const started = await core.startFromCatalog({
                    flow: flowId,
                    project: projectRes.value,
                    requestId,
                    input,
                    origin: session.sessionId,
                });
                if (!started.ok) {
                    return failed(started.code, `启动工作流「${flowId}」失败（${started.code}）：${started.detail}`, {
                        flow: flowId,
                        code: started.code,
                        ...(started.run === undefined ? {} : {run: started.run}),
                    });
                }
                const summary = started.value;
                return {
                    text: `已启动工作流「${catalogEntry.entry.title}」（${summary.flow}），运行 ID：${summary.run}，当前状态：${summary.state}。请用 workflow_status 追踪进度；若有候选产物或人工门，须由作者本人在界面审阅确认。`,
                    details: {
                        run: summary.run,
                        flow: summary.flow,
                        project: summary.project,
                        state: summary.state,
                        durability: summary.durability,
                        agentAccess: catalogEntry.entry.agentAccess,
                        limits: summary.limits as unknown as JsonValue,
                    },
                };
            },
        }),
    };

    const statusImpl: AgentToolImplementation = {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const projectRes = resolveTargetProject(session, args);
                if (!projectRes.ok) return projectRes.result;
                const runRes = parseStrictLiteral(args["run"], "run");
                if (!runRes.ok) return runRes.result;
                const runId = runRes.value;

                const [projectId, found] = await Promise.all([
                    core.normalizeProjectRef(projectRes.value),
                    core.find(runId),
                ]);
                if (!found.ok || found.value.project !== projectId || !canAgentAccessRun(core, found.value, session.sessionId)) {
                    return failed("unknown-run", `在当前作品中未找到可访问的工作流运行 ${runId}。`, {run: runId});
                }
                const summary = found.value;
                const graphRes = await core.graph(runId);
                const graph = graphRes.ok ? graphRes.value : null;

                return {
                    text: formatStatusText(summary, graph),
                    details: {
                        run: summary.run,
                        flow: summary.flow,
                        project: summary.project,
                        state: summary.state,
                        phase: summary.phase,
                        error: summary.error,
                        spend: summary.spend as unknown as JsonValue,
                        limits: summary.limits as unknown as JsonValue,
                        snapshots: summary.snapshots as unknown as JsonValue,
                        selectedSnapshotId: summary.selectedSnapshotId,
                        waitingGate: summary.ask as unknown as JsonValue,
                        graphSummary: graph === null ? null : summarizeGraphForAgent(graph),
                    },
                };
            },
        }),
    };

    const stopImpl: AgentToolImplementation = {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const projectRes = resolveTargetProject(session, args);
                if (!projectRes.ok) return projectRes.result;
                const runRes = parseStrictLiteral(args["run"], "run");
                if (!runRes.ok) return runRes.result;
                const runId = runRes.value;

                const [projectId, found] = await Promise.all([
                    core.normalizeProjectRef(projectRes.value),
                    core.find(runId),
                ]);
                if (!found.ok || found.value.project !== projectId || !canAgentAccessRun(core, found.value, session.sessionId)) {
                    return failed("unknown-run", `在当前作品中未找到可访问的工作流运行 ${runId}。`, {run: runId});
                }
                const stopped = await core.stop(runId);
                if (!stopped.ok) {
                    return failed(stopped.code, `停止工作流运行 ${runId} 失败（${stopped.code}）：${stopped.detail}`, {
                        run: runId,
                        code: stopped.code,
                    });
                }
                return {
                    text: `已请求停止工作流 ${stopped.value.flow}（运行 ${stopped.value.run}），当前状态：${stopped.value.state}。`,
                    details: {
                        run: stopped.value.run,
                        flow: stopped.value.flow,
                        state: stopped.value.state,
                    },
                };
            },
        }),
    };

    return {
        [WORKFLOW_TOOL_IDS.list]: listImpl,
        [WORKFLOW_TOOL_IDS.run]: runImpl,
        [WORKFLOW_TOOL_IDS.status]: statusImpl,
        [WORKFLOW_TOOL_IDS.stop]: stopImpl,
    };
}
