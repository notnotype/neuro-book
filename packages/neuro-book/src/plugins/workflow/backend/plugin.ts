/**
 * `nbook.workflow` 的服务端入口（docs/specs/workflow/host.md）：
 * - 启动即激活以载入上次未结束的运行记录（若从未启动过任何运行则不建库文件）；
 * - 按调用方插件隔离交出 `workflowHostKey`，向浏览器窗口提供 `workflowRunsContract`（含 `graph` / `nodeDetail`）；
 * - 向 `nbook.agent` 贡献 4 个统一目录工具（`workflow_list` / `workflow_run` / `workflow_status` / `workflow_stop`）；
 * - 可选连接 `agentKey` 作为声明了 `capabilities.subagent: true` 的工作流的受控子代理执行器；
 * - 向后台任务清单同步交出有界内存行，并向 `runningWorkKey` 只报告 `running` 运行。
 */

import {randomUUID} from "node:crypto";
import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {agentKey, requestTraceKey, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {tasksKey} from "nbook/plugins/tasks/shared/contracts";
import {clockKey, runningWorkKey, stateRootKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {FlowError, workflowHostKey, workflowRunsContract} from "../shared/contracts";
import type {FlowSubagentExecutor, FlowSubagentReply} from "../shared/contracts";
import {
    WORKFLOW_AGENT_TOOL_CONTRIBUTIONS,
    WORKFLOW_AGENT_TOOL_EVENTS,
    workflowAgentTools,
} from "./agent-tools";
import {createFacades} from "./facade";
import {WorkflowHostCore} from "./host";
import type {HostDiagnostic} from "./host";
import {workflowRemote} from "./remote";
import {taskProvider} from "./rows";

function createAgentSubagentExecutor(agent: AgentService): FlowSubagentExecutor {
    return {
        invoke: async ({project, request, signal}): Promise<FlowSubagentReply> => {
            signal.throwIfAborted();
            if (request.maxTurns !== undefined) {
                throw new FlowError(
                    "invalid-input",
                    "agent.startTask subagent executor does not support maxTurns; omit maxTurns or configure turn limits on the target profile",
                );
            }
            const taskId = randomUUID();
            const promptText =
                request.input === undefined
                    ? request.prompt
                    : `${request.prompt}\n\n输入数据：\n${JSON.stringify(request.input)}`;
            const started = await agent.startTask({
                taskId,
                profile: request.profile,
                input: {text: promptText},
                project,
                background: true,
            });
            if (!started.ok) {
                throw new FlowError(
                    "subagent-unavailable",
                    `subagent task failed to start (${started.code})`,
                );
            }
            const onAbort = (): void => {
                void agent.session(started.sessionId).abort({commandId: randomUUID()});
            };
            if (signal.aborted) {
                onAbort();
                signal.throwIfAborted();
            }
            signal.addEventListener("abort", onAbort, {once: true});
            try {
                if (started.result === undefined) {
                    return {
                        text: "",
                        output: null,
                        sessionId: started.sessionId,
                    };
                }
                const runResult = await started.result;
                signal.throwIfAborted();
                const {usage} = runResult;
                const mappedUsage = {
                    input: usage.input + usage.cacheRead + usage.cacheWrite,
                    cached: usage.cacheRead,
                    output: usage.output,
                    cost: usage.cost,
                    complete: usage.complete,
                };
                if (runResult.error !== null) {
                    // 先把真实已发生的 token 与费用交回步骤执行器结算入账，再由步骤执行器统一抛出 FlowError。
                    return {
                        text: runResult.text,
                        output: null,
                        sessionId: started.sessionId,
                        usage: mappedUsage,
                        error: {
                            code: "step-failed",
                            message: runResult.error.message ?? runResult.error.code ?? runResult.error.kind,
                        },
                    };
                }
                return {
                    text: runResult.text,
                    output: runResult.result !== null ? runResult.result.value : runResult.text,
                    sessionId: started.sessionId,
                    usage: mappedUsage,
                };
            } finally {
                signal.removeEventListener("abort", onAbort);
            }
        },
    };
}

export const workflowBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup", ...WORKFLOW_AGENT_TOOL_EVENTS],
        dependencies: [
            {key: diagnosticsKey},
            {key: clockKey},
            {key: stateRootKey},
            {key: projectsKey},
            {key: modelsKey, required: false},
            {key: agentKey, required: false},
            {key: requestTraceKey, required: false},
            {key: tasksKey, required: false},
            {key: runningWorkKey, required: false},
        ],
        provides: [workflowHostKey],
        remoteProvides: [workflowRunsContract],
        contributions: [...WORKFLOW_AGENT_TOOL_CONTRIBUTIONS],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const clock = context.services.require(clockKey);
            const report: HostDiagnostic = (event, message, data) => {
                diagnostics.record({
                    level: "warn",
                    event: `workflow.${event}`,
                    message,
                    ...(data === undefined ? {} : {data}),
                    source: {plugin: descriptor.id},
                });
            };
            const [models, agent, trace, tasks, work] = await Promise.all([
                context.services.resolve(modelsKey),
                context.services.resolve(agentKey),
                context.services.resolve(requestTraceKey),
                context.services.resolve(tasksKey),
                context.services.resolve(runningWorkKey),
            ]);
            // 流程步骤的模型请求都经这一个端口，所以在这里包一层就都进“模型请求”页；没装 Agent 时没有那一页，照常发。
            const port = models.status === "resolved" ? models.instance.port() : null;
            const core = new WorkflowHostCore({
                path: join(context.services.require(stateRootKey).path, "workflow", "runs.sqlite"),
                clock,
                projects: context.services.require(projectsKey),
                models: port !== null && trace.status === "resolved" ? trace.instance.trace(port) : port,
                subagentExecutor: agent.status === "resolved" ? createAgentSubagentExecutor(agent.instance) : null,
                report,
            });
            context.scope.register({
                kind: "workflow-host",
                label: `${descriptor.id} runs`,
                value: core,
                release: (value) => value.close(),
            });
            await core.load();
            if (tasks.status === "resolved") {
                tasks.instance.provide(taskProvider(core, clock.now()));
            }
            if (work.status === "resolved") {
                work.instance.register(() =>
                    core
                        .summaries()
                        .filter((summary) => summary.state === "running")
                        .flatMap((summary) => core.flow(summary.flow) ?? [])
                        .map((flow) => ({text: flow.title})),
                );
            }
            const facades = createFacades(core);
            const remote = workflowRemote(core, {clock, report});
            const tools = workflowAgentTools(core);
            return {
                services: [
                    provideServicePerConsumer(
                        workflowHostKey,
                        (consumer) => facades.facade(consumer),
                        {release: (_facade, consumer) => facades.release(consumer)},
                    ),
                ],
                remote: [provideRemote(workflowRunsContract, () => remote)],
                contributions: {
                    [TOOLS_POINT]: tools,
                },
            };
        },
    })],
};
