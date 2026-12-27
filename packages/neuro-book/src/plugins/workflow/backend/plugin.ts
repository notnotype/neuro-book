/**
 * `nbook.workflow` 的服务端入口（docs/specs/workflow/host.md）：
 * - 启动即激活以载入上次未结束的运行记录（若从未启动过任何运行则不建库文件）；
 * - 按调用方插件隔离交出 `workflowHostKey`，向浏览器窗口提供 `workflowRunsContract`；
 * - 向后台任务清单同步交出有界内存行，并向 `runningWorkKey` 只报告 `running` 运行。
 */

import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {tasksKey} from "nbook/plugins/tasks/shared/contracts";
import {clockKey, runningWorkKey, stateRootKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {workflowHostKey, workflowRunsContract} from "../shared/contracts";
import {createFacades} from "./facade";
import {WorkflowHostCore} from "./host";
import type {HostDiagnostic} from "./host";
import {workflowRemote} from "./remote";
import {taskProvider} from "./rows";

export const workflowBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [
            {key: diagnosticsKey},
            {key: clockKey},
            {key: stateRootKey},
            {key: projectsKey},
            {key: modelsKey, required: false},
            {key: tasksKey, required: false},
            {key: runningWorkKey, required: false},
        ],
        provides: [workflowHostKey],
        remoteProvides: [workflowRunsContract],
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
            const [models, tasks, work] = await Promise.all([
                context.services.resolve(modelsKey),
                context.services.resolve(tasksKey),
                context.services.resolve(runningWorkKey),
            ]);
            const core = new WorkflowHostCore({
                path: join(context.services.require(stateRootKey).path, "workflow", "runs.sqlite"),
                clock,
                projects: context.services.require(projectsKey),
                models: models.status === "resolved" ? models.instance.port() : null,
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
            return {
                services: [
                    provideServicePerConsumer(
                        workflowHostKey,
                        (consumer) => facades.facade(consumer),
                        {release: (_facade, consumer) => facades.release(consumer)},
                    ),
                ],
                remote: [provideRemote(workflowRunsContract, () => remote)],
            };
        },
    })],
};
