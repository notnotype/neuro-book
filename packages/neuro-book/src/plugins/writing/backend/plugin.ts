/**
 * `nbook.writing` 服务端入口（docs/specs/writing/pipeline.md）：
 * 在 `nbook.workflow` 之上登记 Level 0 与 Level 1 章节写作管线，向同进程插件提供 `writingPipelineKey`，
 * 向浏览器窗口提供 `writingPipelineContract`，并通过公开远程合同 `plotWorldContract.pipelineBrief` 取无自陈遮挡简报。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {fail, ok, provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {plotWorldContract} from "nbook/plugins/plot/shared/contracts";
import type {PipelineInvariant} from "nbook/plugins/plot/shared/contracts";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {writingPipelineContract, writingPipelineKey} from "../shared/contracts";
import type {WritingOutcome} from "../shared/contracts";
import {WritingPipelineCore} from "./pipeline";
import type {PlotPipelineBriefPort} from "./pipeline";

function toRemoteResult<T>(result: WritingOutcome<T>) {
    if (result.ok) return ok(result.value);
    return fail(result.code as never, {
        detail: result.detail,
        ...(result.run === undefined ? {} : {run: result.run}),
    });
}

function createRemote(core: WritingPipelineCore): RemoteImplementation<typeof writingPipelineContract> {
    return {
        methods: {
            start: async (input) => toRemoteResult(await core.start(input)),
            refineFromSnapshot: async (input) => toRemoteResult(await core.refineFromSnapshot(input)),
            commitDraft: async (input) => toRemoteResult(await core.commitDraft(input)),
            listCommitted: async ({project}) => {
                const resolved = await core.projectIdOf(project);
                return toRemoteResult(resolved.ok ? {ok: true, value: [...core.committedDrafts(resolved.value)]} : resolved);
            },
            verifyCommitStatus: async ({project, commitId}) => toRemoteResult(await core.verifyCommitStatus(project, commitId)),
            triggerPostVerify: async (input) => toRemoteResult(await core.triggerPostVerify(input)),
        },
        events: {
            committed: {
                async subscribe({project}, sink, context) {
                    const resolved = await core.projectIdOf(project);
                    if (context.signal.aborted || !resolved.ok) return;
                    const push = (): void => void sink.next([...core.committedDrafts(resolved.value)]);
                    // 先挂监听再交第一份：两者之间提交的不会漏。
                    const stop = core.onCommitted((changed) => {
                        if (changed === resolved.value) push();
                    });
                    context.signal.addEventListener("abort", stop, {once: true});
                    push();
                },
            },
        },
    };
}

export const writingBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [
        defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [
                {key: diagnosticsKey},
                {key: clockKey},
                {key: projectsKey},
                {key: workflowHostKey},
                {key: stateRootKey, required: false},
                {key: modelsKey, required: false},
                {key: workspaceFilesKey, required: false},
            ],
            provides: [writingPipelineKey],
            remoteProvides: [writingPipelineContract],
            activate: async (context) => {
                const clock = context.services.require(clockKey);
                const projects = context.services.require(projectsKey);
                const workflow = context.services.require(workflowHostKey);
                const [stateRoot, models, files] = await Promise.all([
                    context.services.resolve(stateRootKey),
                    context.services.resolve(modelsKey),
                    context.services.resolve(workspaceFilesKey),
                ]);

                const plotBrief: PlotPipelineBriefPort = {
                    fetchPipelineBrief: async ({project, chapter, outline, targetWords}) => {
                        const res = await context.remote
                            .use(plotWorldContract)
                            .at({project})
                            .pipelineBrief({chapter, outline, targetWords});
                        if (!res.ok || res.value === null || typeof res.value !== "object") return null;
                        const payload = res.value as {text?: unknown; invariants?: unknown};
                        if (typeof payload.text !== "string") return null;
                        return {
                            text: payload.text,
                            invariants: Array.isArray(payload.invariants)
                                ? (payload.invariants as PipelineInvariant[])
                                : [],
                        };
                    },
                };

                const core = new WritingPipelineCore({
                    workflow,
                    projects,
                    models: models.status === "resolved" ? models.instance.port() : null,
                    files: files.status === "resolved" ? files.instance : null,
                    plotBrief,
                    stateRoot: stateRoot.status === "resolved" ? stateRoot.instance.path : undefined,
                    now: () => clock.now(),
                });
                context.scope.register({
                    kind: "writing-pipeline",
                    label: `${descriptor.id} pipeline`,
                    value: core,
                    release: (value) => value.dispose(),
                });

                const remote = createRemote(core);
                return {
                    services: [provideService(writingPipelineKey, core)],
                    remote: [provideRemote(writingPipelineContract, () => remote)],
                };
            },
        }),
    ],
};
