/**
 * 面向浏览器窗口的远程服务 `nbook.workflow/runs`（docs/specs/workflow/host.md 输出 3、6、11 与“边界与兼容”）：
 * - 每次方法调用与流订阅均核对 `run` 属于调用方声明的 `project`，不匹配一律返回 `unknown-run`；
 * - `changed` 摘要推送按 `PUSH_INTERVAL_MS` 节流合并；`stream` 事件推送单运行的有界 UTF-8 帧与 `reset` 同步信号。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {fail, ok} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {PushThrottle} from "nbook/shared/push-throttle";

import type {
    FlowOutcome,
    FlowRunSummary,
    WorkflowGraphNodeDetail,
    WorkflowGraphSnapshot,
    workflowRunsContract,
} from "../shared/contracts";
import type {HostDiagnostic, WorkflowHostCore} from "./host";

export const PUSH_INTERVAL_MS = 250;

const mutableGraph = (graph: WorkflowGraphSnapshot) => {
    const {loopStates, activeNodeIds, nodes, edges, ...rest} = graph;
    return {
        ...rest,
        activeNodeIds: [...activeNodeIds],
        nodes: nodes.map((node) => ({
            ...node,
            ...(node.batchSummary === undefined ? {} : {batchSummary: {...node.batchSummary}}),
        })),
        edges: edges.map((edge) => ({...edge})),
        ...(loopStates === undefined ? {} : {loopStates: loopStates.map((loop) => ({...loop}))}),
    };
};

const mutableNodeDetail = (detail: WorkflowGraphNodeDetail) => {
    const {node, usage, snapshotRef, findings, batchItems, ...rest} = detail;
    return {
        ...rest,
        node: {
            ...node,
            ...(node.batchSummary === undefined ? {} : {batchSummary: {...node.batchSummary}}),
        },
        ...(usage === undefined ? {} : {usage: {...usage}}),
        ...(snapshotRef === undefined ? {} : {snapshotRef: {...snapshotRef}}),
        ...(findings === undefined ? {} : {findings: findings.map((finding) => ({...finding}))}),
        ...(batchItems === undefined ? {} : {batchItems: batchItems.map((item) => ({...item}))}),
    };
};

const answer = <T>(result: FlowOutcome<T>) =>
    result.ok
        ? ok(result.value)
        : fail(result.code as "unknown-run", {
            detail: result.detail,
            ...(result.run === undefined ? {} : {run: result.run}),
        });

export function workflowRemote(
    core: WorkflowHostCore,
    options: {readonly clock: RuntimeClock; readonly report: HostDiagnostic},
): RemoteImplementation<typeof workflowRunsContract> {
    const own = async <T>(
        {project, run}: {readonly project: string; readonly run: string},
        use: () => Promise<FlowOutcome<T>>,
    ) => {
        const [projectId, found] = await Promise.all([core.normalizeProjectRef(project), core.find(run)]);
        if (!found.ok) return answer<T>(found);
        if (found.value.project !== projectId) {
            return fail("unknown-run", {detail: `no run ${run} in this project`});
        }
        return answer(await use());
    };

    return {
        methods: {
            list: async ({project}) => {
                const listed = await core.list(project);
                return listed.ok ? ok([...listed.value]) : fail("store-unavailable", {detail: listed.detail});
            },
            get: (input) => own(input, () => core.get(input.run)),
            graph: (input) =>
                own(input, async () => {
                    const res = await core.graph(input.run);
                    return res.ok ? {ok: true, value: mutableGraph(res.value)} : res;
                }),
            nodeDetail: (input) =>
                own(input, async () => {
                    const res = await core.nodeDetail(input);
                    return res.ok ? {ok: true, value: mutableNodeDetail(res.value)} : res;
                }),
            readSnapshot: (input) => own(input, () => core.readSnapshot(input)),
            answer: (input) => own(input, () => core.answer(input, "window")),
            select: (input) => own(input, () => core.select(input)),
            stop: (input) => own(input, () => core.stop(input.run)),
            resume: (input) => own(input, () => core.resume(input.run)),
            abandon: (input) => own(input, () => core.abandon(input.run)),
            raiseLimits: (input) => own(input, () => core.raiseLimits(input)),
        },
        events: {
            changed: {
                async subscribe({project}, sink, context) {
                    if (context.signal.aborted) return;
                    const projectId = await core.normalizeProjectRef(project);
                    if (context.signal.aborted) return;
                    const throttle = new PushThrottle<FlowRunSummary[]>({
                        clock: options.clock,
                        intervalMs: PUSH_INTERVAL_MS,
                        compute: () => core.summaries().filter((summary) => summary.project === projectId),
                        push: (summaries) => void sink.next(summaries),
                        failed: (error) =>
                            options.report(
                                "listener-failed",
                                `computing a run push failed: ${error instanceof Error ? error.message : String(error)}`,
                            ),
                    });
                    const stop = core.onChanged((summary) => {
                        if (summary.project === projectId) throttle.trigger();
                    });
                    context.signal.addEventListener(
                        "abort",
                        () => {
                            throttle.close();
                            stop();
                        },
                        {once: true},
                    );
                    throttle.trigger();
                },
            },
            stream: {
                async subscribe({project, run, afterSeq}, sink, context) {
                    if (context.signal.aborted) return;
                    const [projectId, found] = await Promise.all([core.normalizeProjectRef(project), core.find(run)]);
                    if (context.signal.aborted || !found.ok || found.value.project !== projectId) return;
                    const stop = core.onStream(run, (envelope) => void sink.next(envelope), afterSeq ?? 0);
                    context.signal.addEventListener("abort", () => stop(), {once: true});
                },
            },
        },
    };
}
