/** 运行视图与对话卡片的场景共用：内存里的几次运行，接口与 `createRunsStore` 一致，停止、继续、选定只改内存里的状态。 */

import {shallowRef} from "vue";

import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";
import type {Text} from "@notnotype/nb-ui/text";

import {triageDetail, triageGraph} from "nbook/plugins/lab/web/scene-kit";

import type {FlowRunState, FlowRunSummary, WorkflowRunHandle} from "../../shared/contracts";
import {createRunsUiSession} from "../runs-ui";
import type {RunsUiSession} from "../runs-ui";

const MINUTE = 60_000;
export const SAMPLE_PROJECT = "p-ferry";
export const WAITING_RUN = "run-triage";

function summary(run: string, title: Text, state: FlowRunState, startedAgo: number, took: number): FlowRunSummary {
    const createdAt = Date.now() - startedAgo;
    return {
        run, flow: "ops.triage", title, version: 1, project: SAMPLE_PROJECT, concurrencyKey: "ops.triage", durability: "durable", revision: 4, origin: "agent", state,
        ask: state === "waiting" ? {id: "gate", name: "gate"} : null, phase: null, error: null,
        spend: {calls: 6, input: 36_200, cached: 12_000, output: 5_600, cost: 0.018, incomplete: false}, limits: {calls: 32, cost: null},
        snapshots: [], selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt, updatedAt: createdAt + took,
        endedAt: state === "running" || state === "waiting" ? null : createdAt + took,
    };
}

/** 样本图的时刻都从场景的时刻往回推，这里整体挪到这次运行的开始，已用时才和图对得上。 */
function shifted(graph: WorkflowGraphSnapshot, run: string, startsAt: number): WorkflowGraphSnapshot {
    const first = Math.min(...graph.nodes.flatMap((node) => (node.startedAt === undefined ? [] : [node.startedAt])));
    const move = startsAt - first;
    return {...graph, runId: run, nodes: graph.nodes.map((node) => ({
        ...node,
        ...(node.startedAt === undefined ? {} : {startedAt: node.startedAt + move}),
        ...(node.endedAt === undefined ? {} : {endedAt: node.endedAt + move}),
    }))};
}

export function sampleRuns(options: {readonly empty?: boolean; readonly record: (name: string, payload?: unknown) => void}): RunsUiSession {
    const runs = shallowRef<readonly FlowRunSummary[]>(options.empty === true ? [] : [
        summary(WAITING_RUN, "回调超时复盘", "waiting", 96_000, 96_000),
        summary("run-digest", "整理本周的问题单", "running", 24_000, 24_000),
        summary("run-stopped", "核对三份账单", "paused", 52 * MINUTE, 3 * MINUTE),
        summary("run-done", "比较两家供应商的报价", "completed", 26 * 60 * MINUTE, 2 * MINUTE),
        {...summary("run-failed", "抓取上周的监控", "failed", 27 * 60 * MINUTE, 40_000), error: "model-provider"},
    ]);
    const change = (run: string, state: FlowRunState): void => {
        runs.value = runs.value.map((item) => (item.run === run ? {...item, state, endedAt: state === "running" ? null : Date.now()} : item));
    };
    const track = (run: string): WorkflowRunHandle => {
        const found = runs.value.find((item) => item.run === run) ?? null;
        const own = shallowRef(found);
        return {
            project: SAMPLE_PROJECT,
            run,
            state: shallowRef(found === null ? "missing" : "ready"),
            summary: own,
            graph: shallowRef(found === null ? null : shifted(triageGraph, run, found.createdAt)),
            live: shallowRef(new Map()),
            stopping: shallowRef(false),
            detail: async (nodeId) => {
                const node = triageGraph.nodes.find((item) => item.nodeId === nodeId);
                if (node === undefined) return {ok: false, code: "unknown-node", detail: nodeId};
                return {ok: true, value: nodeId === triageDetail.node.nodeId ? triageDetail : {runId: run, node, ...(node.ioPreview === undefined ? {} : {outputPreview: node.ioPreview})}};
            },
            input: async () => ({ok: true, value: {}}),
            text: async (snapshotId) => ({ok: false, code: "unknown-snapshot", detail: snapshotId}),
            select: async (snapshotId) => ({ok: false, code: "unknown-snapshot", detail: snapshotId}),
            stop: async () => {
                options.record("stop", {run});
                change(run, "paused");
                own.value = runs.value.find((item) => item.run === run) ?? null;
            },
            resume: async () => {
                options.record("resume", {run});
                change(run, "running");
                own.value = runs.value.find((item) => item.run === run) ?? null;
            },
            retry: () => options.record("retry", {run}),
            release: () => undefined,
        };
    };
    return createRunsUiSession({store: {runs, loaded: shallowRef(true), track}, bound: true});
}
