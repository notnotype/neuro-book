/**
 * nb-workflow-ui 的场景数据：两条互不相干的流程，都不是写作。时刻从 `NOW` 往回推，场景把 `now` 一并给组件，截图每次一样。
 * 节点与边的 id 写法照后端投影：循环每一轮各有一套节点，`loop_back` 从上一轮的末尾跨到下一轮。
 */

import type {WorkflowGraphBatchItem, WorkflowGraphEdge, WorkflowGraphNode, WorkflowGraphNodeDetail, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

export const NOW = 1_766_800_000_000;

type NodePatch = Partial<Omit<WorkflowGraphNode, "nodeId" | "label">>;

/** `at`、`took` 是相对运行开始的毫秒；没给 `took` 的还没结束。 */
function step(nodeId: string, label: string, at: number | null, took: number | null, patch: NodePatch = {}): WorkflowGraphNode {
    const status = at === null ? "pending" : took === null ? "running" : "completed";
    const start = NOW - RUN_MS;
    return {
        nodeId,
        label,
        kind: "action",
        status,
        round: 0,
        ...(at === null ? {} : {startedAt: start + at}),
        ...(at === null || took === null ? {} : {endedAt: start + at + took, durationMs: took}),
        ...patch,
    };
}

function link(from: string, to: string, kind: WorkflowGraphEdge["kind"] = "normal", label?: string): WorkflowGraphEdge {
    return {id: `${from}->${to}:${kind}`, from, to, kind, ...(label === undefined ? {} : {label})};
}

const active = (nodes: readonly WorkflowGraphNode[]): string[] => nodes.filter((node) => node.status === "running").map((node) => node.nodeId);

const RUN_MS = 96_000;

/* ---------- 一次故障复盘：四路并行、汇总、等人裁定 ---------- */

const triageNodes: readonly WorkflowGraphNode[] = [
    step("t/plan", "拆出要查的问题", 0, 4_200, {kind: "model", stageId: "plan", actorTag: "主控", resolvedModel: "deepseek-v4", ioPreview: "支付回调在 02:14 到 02:31 之间超时，拆成四个方向分头查。"}),
    step("t/logs", "网关日志", 4_300, 21_400, {kind: "subagent", stageId: "search", actorTag: "日志员", resolvedModel: "deepseek-flash"}),
    step("t/deploys", "上线记录", 4_300, 9_800, {kind: "tool", stageId: "search", actorTag: "git log", cacheHit: true}),
    step("t/metrics", "连接池监控", 4_300, 33_100, {kind: "subagent", stageId: "search", actorTag: "指标员", resolvedModel: "deepseek-flash"}),
    step("t/tickets", "用户反馈", 4_300, 17_600, {kind: "subagent", stageId: "search", actorTag: "客服员", resolvedModel: "deepseek-flash", status: "failed"}),
    step("t/merge", "对齐时间线", 37_600, 12_900, {kind: "model", stageId: "decide", actorTag: "主控", resolvedModel: "deepseek-v4"}),
    step("t/gate", "先回滚还是先扩容", 50_600, null, {kind: "human_gate", stageId: "decide"}),
    step("t/report", "写出处理单", null, null, {kind: "model", stageId: "report", actorTag: "主控"}),
];

export const triageGraph: WorkflowGraphSnapshot = {
    runId: "run-triage",
    flow: "ops.triage",
    status: "waiting",
    activeNodeIds: active(triageNodes),
    nodes: triageNodes,
    edges: [
        ...["logs", "deploys", "metrics", "tickets"].flatMap((name) => [link("t/plan", `t/${name}`, "fork"), link(`t/${name}`, "t/merge", "join")]),
        link("t/merge", "t/gate"),
        link("t/gate", "t/report", "normal", "裁定后"),
    ],
    updatedAt: NOW,
};

export const triageStages: Readonly<Record<string, string>> = {plan: "拆题", search: "分头查", decide: "裁定", report: "交付"};

export const triageDetail: WorkflowGraphNodeDetail = {
    runId: "run-triage",
    node: triageNodes[6]!,
    inputPreview: "回滚 4 分钟见效，会丢掉 02:00 之后的两项配置；扩容不丢配置，要等 11 分钟，费用约每小时 3.2 美元。",
    findings: [
        {findingId: "f1", round: 0, severity: "blocker", category: "时间线", verified: true, summary: "超时从 02:14 的连接池收缩开始，比上线晚 40 秒。"},
        {findingId: "f2", round: 0, severity: "minor", category: "反馈", verified: false, summary: "反馈系统没有连上，受影响的人数按日志估算。"},
    ],
};

/* ---------- 一次世界推演：逐刻推进、一批角色、两条假设 ---------- */

const PEOPLE = ["沈砚", "阿蘅", "老周", "渡口船家", "巡夜人甲", "巡夜人乙", "药铺掌柜", "更夫", "驿丞", "茶博士", "卖炭翁", "城门守军", "账房", "绣娘", "书办", "马夫", "庙祝", "说书人", "脚夫头", "盐贩", "河工", "铁匠", "厨娘", "学徒", "捕快", "郎中", "米行伙计", "乞儿"] as const;
const CONFLICTS: Readonly<Record<string, string>> = {老周: "同一刻既在北门值夜，又在渡口卸货", 说书人: "上一刻已经离城，这一刻又在茶馆"};

export const worldBatchItems: readonly WorkflowGraphBatchItem[] = PEOPLE.map((name, index) => ({
    index,
    key: `person-${String(index + 1)}`,
    label: name,
    status: "completed",
    actorTag: "推演员",
    durationMs: 900 + ((index * 370) % 2_100),
    ...(CONFLICTS[name] === undefined ? {ioPreview: "位置、心绪与随身物各更新一处"} : {flagged: true, ioPreview: CONFLICTS[name]}),
}));

const tick = (round: number, name: string): string => `w/loop[ticks]:r${String(round)}/${name}`;
const tickNodes = (round: number, at: number, conflicts: number): readonly WorkflowGraphNode[] => [
    step(tick(round, "0:advance"), "推进一刻", at, 1_800, {round, stageId: "advance"}),
    step(tick(round, "1:people"), "角色各自行动", at + 1_900, 14_200, {round, stageId: "people", kind: "batch", actorTag: "推演员", batchSummary: {total: 28, completed: 28, running: 0, failed: 0, flagged: conflicts}}),
    step(tick(round, "2:settle"), "核对冲突", at + 16_200, 4_600, {round, stageId: "settle", kind: "model", actorTag: "裁判", ...(round === 1 ? {cacheHit: true} : {})}),
];

const worldNodes: readonly WorkflowGraphNode[] = [
    step("w/load", "读入世界状态", 0, 900, {stageId: "load"}),
    ...tickNodes(1, 1_000, 0),
    ...tickNodes(2, 22_000, 1),
    ...tickNodes(3, 43_000, 2),
    step("w/if-a", "假设甲：渡口封船", 64_000, 18_300, {kind: "model", stageId: "if", actorTag: "把握 82%"}),
    step("w/if-b", "假设乙：渡口照开", 64_000, 21_700, {kind: "model", stageId: "if", actorTag: "把握 47%"}),
    step("w/compare", "沿用甲，舍弃乙", 85_800, 8_700, {kind: "model", stageId: "compare", actorTag: "裁判"}),
];

export const worldGraph: WorkflowGraphSnapshot = {
    runId: "run-world",
    flow: "world.simulate",
    status: "completed",
    activeNodeIds: [],
    nodes: worldNodes,
    edges: [
        link("w/load", tick(1, "0:advance")),
        ...[1, 2, 3].flatMap((round) => [link(tick(round, "0:advance"), tick(round, "1:people")), link(tick(round, "1:people"), tick(round, "2:settle"))]),
        link(tick(1, "2:settle"), tick(2, "0:advance"), "loop_back", "下一刻"),
        link(tick(2, "2:settle"), tick(3, "0:advance"), "loop_back", "下一刻"),
        link(tick(3, "2:settle"), "w/if-a", "fork"),
        link(tick(3, "2:settle"), "w/if-b", "fork"),
        link("w/if-a", "w/compare", "join"),
        link("w/if-b", "w/compare", "join"),
    ],
    loopStates: [{stageId: "ticks", label: "逐刻推进", loopKind: "tick", currentRound: 3, maxRounds: 3, exitReason: "到了约定的时刻"}],
    updatedAt: NOW,
};

export const worldStages: Readonly<Record<string, string>> = {load: "读入", advance: "推进", people: "角色行动", settle: "核对", if: "两条假设", compare: "比较"};

export const WORLD_BATCH_NODE = tick(3, "1:people");
export const worldBatchDetail: WorkflowGraphNodeDetail = {
    runId: "run-world",
    node: worldNodes.find((node) => node.nodeId === WORLD_BATCH_NODE)!,
    inputPreview: "第 3 刻，子时三刻，雨。28 个角色各按自己知道的事行动。",
    usage: {inputTokens: 48_200, cachedTokens: 31_000, outputTokens: 9_600, costUsd: 0.021, costComplete: true},
    batchItems: worldBatchItems,
};

/* ---------- 一步就完的流程 ---------- */

const singleNodes: readonly WorkflowGraphNode[] = [
    step("s/read", "读入表格", 0, 300),
    step("s/convert", "转换格式", 400, 1_440, {kind: "tool", actorTag: "csv"}),
    step("s/write", "交回结果", 1_900, 60),
];
export const singleGraph: WorkflowGraphSnapshot = {runId: "run-single", flow: "data.convert", status: "completed", activeNodeIds: [], nodes: singleNodes, edges: [link("s/read", "s/convert"), link("s/convert", "s/write")], updatedAt: NOW};

export const emptyGraph: WorkflowGraphSnapshot = {runId: "run-empty", flow: "data.convert", status: "running", activeNodeIds: [], nodes: [], edges: [], updatedAt: NOW};
