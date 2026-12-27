/**
 * nb-workflow-ui 的场景（组件树里 `nb-workflow-ui` 一组，docs/specs/ui/workflow-view.md）。两条流程都与写作无关，证明包里没有领域的东西；
 * 写作管线自己的场景在 `plugins/writing/web/lab/`。宽窄看画布：检视器在 `vp=600x900` 从底边升起，在 `vp=1400x860` 占右边一列。
 */

import type {WorkflowCompactCard, WorkflowLiveGraph, WorkflowMiniChain, WorkflowNodeInspector, WorkflowRunCapsule, WorkflowRunShell, WorkflowTimeline} from "@notnotype/nb-workflow-ui/vue";

import {defineLabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {emptyGraph, NOW, singleGraph, triageDetail, triageGraph, triageStages, WORLD_BATCH_NODE, worldBatchDetail, worldGraph, worldStages} from "./samples";

const triage = {graph: triageGraph, title: "回调超时复盘", tone: "waiting" as const, statusText: "等你裁定", durationMs: 96_000, now: NOW, tokens: 41_800, costUsd: 0.018, stageLabels: triageStages, detailState: "ready" as const};
/** 不写状态说法的场景用通用名。 */
const {statusText: _statusText, ...plainTriage} = triage;
const world = {graph: worldGraph, title: "雨夜渡口推演", tone: "completed" as const, durationMs: 94_500, now: NOW, tokens: 173_400, costUsd: 0.064, stageLabels: worldStages, detailState: "ready" as const};
const LONG = "把跨三个机房的支付回调超时按时间线重排并给出可以立刻执行的处理单";

export const nbWorkflowUiFixtures = [
    defineLabFixture<typeof WorkflowRunShell>({
        component: "WorkflowRunShell",
        slots: ["actions"],
        scenes: [
            {id: "orchestrate", label: "四路并行、等人裁定，检视器开着", input: {props: triage, model: {selected: "t/gate"}, slots: {actions: true}}},
            {id: "world", label: "逐刻推进、一批 28 个角色、两条假设", input: {props: world, model: {}}},
            {id: "world-batch", label: "看第 3 刻的一批：检视器里筛出 2 项冲突", input: {props: world, model: {selected: WORLD_BATCH_NODE}}},
            {id: "timeline", label: "耗时时间线，按阶段分组", input: {props: triage, model: {selected: "t/metrics", view: "timeline"}}},
            {id: "single", label: "一步就完的流程，缺省只留一行", input: {props: {graph: singleGraph, title: "转换表格", tone: "completed", durationMs: 1_960, now: NOW}, model: {}}},
            {id: "running", label: "在跑，可以停；详情还在读", input: {props: {...plainTriage, tone: "running", detailState: "loading", stoppable: true}, model: {selected: "t/merge"}}},
            {id: "long-english", label: "英文界面、长标题", input: {props: {...plainTriage, title: LONG, locale: "en-US"}, model: {}}},
        ],
        load: () => import("./WorkflowRunShellFixture.vue").then((module) => module.default),
    }),
    defineSubjectFixture<typeof WorkflowLiveGraph>({
        component: "WorkflowLiveGraph",
        scenes: [
            {id: "loop", label: "循环框与回边，选中一个节点看它的来路去向", input: {props: {graph: worldGraph, selected: "w/compare", now: NOW}}},
            {id: "empty", label: "还没有步骤", input: {props: {graph: emptyGraph, now: NOW}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowLiveGraph}),
        events: ["select"],
        writeBack: {select: {layer: "props", key: "selected"}},
        class: "w-full",
    }),
    defineSubjectFixture<typeof WorkflowTimeline>({
        component: "WorkflowTimeline",
        scenes: [
            {id: "rounds", label: "按阶段与轮次分组", input: {props: {graph: worldGraph, now: NOW, stageLabels: worldStages}}},
            {id: "empty", label: "还没有步骤", input: {props: {graph: emptyGraph, now: NOW}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowTimeline}),
        events: ["select"],
        writeBack: {select: {layer: "props", key: "selected"}},
        class: "w-full",
    }),
    defineSubjectFixture<typeof WorkflowMiniChain>({
        component: "WorkflowMiniChain",
        scenes: [
            {id: "parallel", label: "并行收成一格，写另有几路", input: {props: {graph: triageGraph, selected: "t/gate"}}},
            {id: "loop", label: "循环写第几轮，太长时省略", input: {props: {graph: worldGraph, maxSteps: 5}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowMiniChain}),
        events: ["select"],
        writeBack: {select: {layer: "props", key: "selected"}},
    }),
    defineSubjectFixture<typeof WorkflowRunCapsule>({
        component: "WorkflowRunCapsule",
        scenes: [
            {id: "running", label: "在跑，可以停", input: {props: {title: "回调超时复盘", tone: "running", graph: triageGraph, durationMs: 50_600, stoppable: true, expanded: false}}},
            {id: "failed", label: "出错了，没有图", input: {props: {title: "回调超时复盘", tone: "failed", durationMs: 12_400}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowRunCapsule}),
        events: ["select", "stop", "toggle"],
    }),
    defineSubjectFixture<typeof WorkflowCompactCard>({
        component: "WorkflowCompactCard",
        scenes: [
            {id: "waiting", label: "320 宽，两行，等人裁定", input: {props: {title: "回调超时复盘", tone: "waiting", graph: triageGraph, durationMs: 50_600}}},
            {id: "starting", label: "图还没到", input: {props: {title: "回调超时复盘", tone: "running", statusText: "正在启动", note: "", openable: false}}},
            {id: "long", label: "长标题", input: {props: {title: LONG, tone: "completed", graph: worldGraph, durationMs: 94_500}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowCompactCard}),
        events: ["open"],
        frame: "w-[320px]",
    }),
    defineSubjectFixture<typeof WorkflowNodeInspector>({
        component: "WorkflowNodeInspector",
        scenes: [
            {id: "batch", label: "一批 28 项，可以只看待核的", input: {props: {node: worldBatchDetail.node, detail: worldBatchDetail, now: NOW}}},
            {id: "gate", label: "人工裁定与发现", input: {props: {node: triageDetail.node, detail: triageDetail, now: NOW}}},
            {id: "failed", label: "详情没读到", input: {props: {node: triageDetail.node, state: "failed", now: NOW}}},
        ],
        subject: async () => ({default: (await import("@notnotype/nb-workflow-ui/vue")).WorkflowNodeInspector}),
        events: ["close", "retry"],
        frame: "h-full w-[328px]",
    }),
];
