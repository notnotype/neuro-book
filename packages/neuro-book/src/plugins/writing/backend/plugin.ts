/**
 * `nbook.writing` 服务端入口（docs/specs/writing/pipeline.md）：
 * 在 `nbook.workflow` 之上登记 Level 0 与 Level 1 章节写作管线，向同进程插件提供 `writingPipelineKey`，
 * 向浏览器窗口提供 `writingPipelineContract`，并通过公开远程合同 `plotWorldContract.pipelineBrief` 取无自陈遮挡简报。
 */

import {join} from "node:path";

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
import type {WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {writingPipelineContract, writingPipelineKey} from "../shared/contracts";
import type {WritingOutcome, WrittenBeat} from "../shared/contracts";
import {chapterMatchContract} from "../shared/match";
import {WritingPipelineCore} from "./pipeline";
import type {PlotPipelineBriefPort} from "./pipeline";
import {remoteRecordWorld} from "./record-world";
import {ChapterRecorder} from "./recorder";

function toRemoteResult<T>(result: WritingOutcome<T>) {
    if (result.ok) return ok(result.value);
    return fail(result.code as never, {
        detail: result.detail,
        ...(result.run === undefined ? {} : {run: result.run}),
        ...(result.span === undefined ? {} : {span: result.span}),
    });
}

function createRemote(core: WritingPipelineCore): RemoteImplementation<typeof writingPipelineContract> {
    return {
        methods: {
            start: async (input) => toRemoteResult(await core.start(input)),
            refineFromSnapshot: async (input) => toRemoteResult(await core.refineFromSnapshot(input)),
            commitDraft: async (input) => toRemoteResult(await core.commitDraft(input)),
            listVersions: async ({project, chapterId, chapterPath, unsaved}) => {
                const listed = await core.listVersions(project, chapterId, chapterPath, unsaved);
                return listed.ok ? ok([...listed.value]) : toRemoteResult(listed);
            },
            dismissDraft: async (input) => toRemoteResult(await core.dismissDraft(input)),
            listSettled: async ({project}) => {
                const resolved = await core.projectIdOf(project);
                if (!resolved.ok) return toRemoteResult(resolved);
                await core.recover(resolved.value);
                return ok([...core.settledDrafts(resolved.value)]);
            },
            verifyCommitStatus: async ({project, commitId}) => toRemoteResult(await core.verifyCommitStatus(project, commitId)),
            triggerPostVerify: async (input) => toRemoteResult(await core.triggerPostVerify(input)),
        },
        events: {
            settled: {
                async subscribe({project}, sink, context) {
                    const resolved = await core.projectIdOf(project);
                    if (resolved.ok) await core.recover(resolved.value);
                    if (context.signal.aborted || !resolved.ok) return;
                    const push = (): void => void sink.next([...core.settledDrafts(resolved.value)]);
                    // 先挂监听再交第一份：两者之间收下、退回的不会漏。
                    const stop = core.onSettled((changed) => {
                        if (changed === resolved.value) push();
                    });
                    context.signal.addEventListener("abort", stop, {once: true});
                    push();
                },
            },
        },
    };
}

function createMatchRemote(core: WritingPipelineCore, recorder: ChapterRecorder, workflow: WorkflowHost): RemoteImplementation<typeof chapterMatchContract> {
    /** 这次运行是这部作品的。 */
    const mine = async (project: string, run: string) => {
        const [resolved, found] = await Promise.all([core.projectIdOf(project), workflow.get(run)]);
        if (!resolved.ok) return fail("project-unavailable" as const, {detail: resolved.detail});
        return found.ok && found.value.summary.project === resolved.value ? null : fail("unknown-run" as const, {detail: run});
    };
    return {
        methods: {
            start: async (input) => {
                const resolved = await core.projectIdOf(input.project);
                if (!resolved.ok) return fail("project-unavailable", {detail: resolved.detail});
                const started = await recorder.match({...input, project: resolved.value});
                return started.ok ? ok({run: started.run}) : fail(started.code, {detail: started.detail});
            },
            latest: async ({project, chapterId}) => {
                const resolved = await core.projectIdOf(project);
                return resolved.ok ? ok(recorder.latest(resolved.value, chapterId)) : fail("project-unavailable", {detail: resolved.detail});
            },
            result: async ({project, run}) => await mine(project, run) ?? ok(recorder.result(run)),
            undo: async ({project, run}) => {
                const refused = await mine(project, run);
                if (refused !== null) return refused;
                const undone = await recorder.undo(run);
                if (undone.ok) return ok(null);
                return undone.code === "has-dependents" ? fail(undone.code, {revision: undone.revision}) : fail(undone.code, {detail: undone.detail});
            },
        },
        events: {
            matched: {
                async subscribe({project}, sink, {signal}) {
                    const resolved = await core.projectIdOf(project);
                    if (signal.aborted || !resolved.ok) return;
                    const stops = [recorder.onMatched((changed, match) => {
                        if (changed === resolved.value) sink.next(match);
                    }), recorder.open(resolved.value)];
                    signal.addEventListener("abort", () => stops.forEach((stop) => stop()), {once: true});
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
            remoteProvides: [writingPipelineContract, chapterMatchContract],
            activate: async (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const clock = context.services.require(clockKey);
                const projects = context.services.require(projectsKey);
                const workflow = context.services.require(workflowHostKey);
                const [stateRoot, models, files] = await Promise.all([
                    context.services.resolve(stateRootKey),
                    context.services.resolve(modelsKey),
                    context.services.resolve(workspaceFilesKey),
                ]);

                const plotBrief: PlotPipelineBriefPort = {
                    fetchPipelineBrief: async ({project, chapter, title, outline, rest, writingInstruction, targetWords}) => {
                        const res = await context.remote
                            .use(plotWorldContract)
                            .at({project})
                            .pipelineBrief({chapter, ...(title === undefined ? {} : {title}), ...(outline === undefined ? {} : {outline}), ...(rest === undefined ? {} : {rest}), ...(writingInstruction === undefined ? {} : {writingInstruction}), targetWords});
                        if (!res.ok || res.value === null || typeof res.value !== "object") return null;
                        const payload = res.value as {text?: unknown; invariants?: unknown; beats?: unknown; writingInstructionWithheld?: unknown};
                        if (typeof payload.text !== "string") return null;
                        return {
                            text: payload.text,
                            invariants: Array.isArray(payload.invariants)
                                ? (payload.invariants as PipelineInvariant[])
                                : [],
                            beats: Array.isArray(payload.beats) ? (payload.beats as WrittenBeat[]) : [],
                            ...(payload.writingInstructionWithheld === true ? {writingInstructionWithheld: true} : {}),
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

                const recorder = new ChapterRecorder({
                    workflow,
                    models: models.status === "resolved" ? models.instance.port() : null,
                    files: files.status === "resolved" ? files.instance : null,
                    world: remoteRecordWorld(context.remote, clock),
                    clock,
                    storePath: stateRoot.status === "resolved" ? join(stateRoot.instance.path, "writing", "matches.sqlite") : null,
                    draftText: async (project, run, snapshotId) => {
                        const found = await core.inspectSnapshot(project, run, snapshotId);
                        return found.ok ? found.value.snapshot.text : "";
                    },
                    accepted: async (project) => {
                        const found = await core.acceptedDrafts(project);
                        return found.ok ? found.value : [];
                    },
                    report: (message) => void diagnostics.record({level: "warn", event: "writing.match", message, source: {plugin: descriptor.id}}),
                });
                context.scope.register({
                    kind: "writing-recorder",
                    label: `${descriptor.id} recorder`,
                    value: recorder,
                    release: (value) => value.dispose(),
                });
                core.onAccepted((receipt) => void recorder.acceptedDraft(receipt));

                const remote = createRemote(core);
                const matching = createMatchRemote(core, recorder, workflow);
                return {
                    services: [provideService(writingPipelineKey, core)],
                    remote: [provideRemote(writingPipelineContract, () => remote), provideRemote(chapterMatchContract, () => matching)],
                };
            },
        }),
    ],
};
