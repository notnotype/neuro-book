/**
 * 整张运行视图的样本：写作管线、Agent 编排、世界推演各一次运行，内容照评审定案（w00066 t21 的 wf 图集）。节点与边的 id 写法照后端投影：
 * 循环里的节点带 `loop[…]:r<轮>`。运行都停在等人处理，时刻从打开场景的那一刻往回推。
 */

import {shallowRef} from "vue";

import type {WorkflowGraphBatchItem, WorkflowGraphEdge, WorkflowGraphNode, WorkflowGraphNodeDetail, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import type {FlowRunSummary, WorkflowRunHandle} from "../../shared/contracts";

const PROJECT = "p-xingxia";
const SONNET = "claude-sonnet-4";

type NodePatch = Partial<Omit<WorkflowGraphNode, "nodeId" | "label">>;
/** 一个节点用了多少、进去什么、出来什么；没写的只显示图上的信息。 */
type Detail = Pick<WorkflowGraphNodeDetail, "inputPreview" | "outputPreview" | "batchItems"> & {readonly tokens?: readonly [input: number, output: number]; readonly cost?: number};

export interface PanelSample {
    readonly run: string;
    readonly title: string;
    readonly took: number;
    readonly input: number;
    readonly output: number;
    readonly cost: number;
    readonly nodes: (start: number) => readonly WorkflowGraphNode[];
    readonly edges: readonly WorkflowGraphEdge[];
    readonly loops: WorkflowGraphSnapshot["loopStates"];
    readonly details: Readonly<Record<string, Detail>>;
    readonly selected: string;
}

/** `at`、`took` 是相对运行开始的毫秒；`took` 为 null 的停在那里等人。 */
const step = (start: number, nodeId: string, label: string, at: number, took: number | null, patch: NodePatch = {}): WorkflowGraphNode => ({
    nodeId, label, kind: "action", status: took === null ? "running" : "completed", round: 0, startedAt: start + at,
    ...(took === null ? {} : {endedAt: start + at + took, durationMs: took}), ...patch,
});
const idle = (nodeId: string, label: string, patch: NodePatch = {}): WorkflowGraphNode => ({nodeId, label, kind: "action", status: "pending", round: 0, ...patch});
const link = (from: string, to: string, kind: WorkflowGraphEdge["kind"] = "normal", label?: string): WorkflowGraphEdge => ({id: `${from}->${to}:${kind}`, from, to, kind, ...(label === undefined ? {} : {label})});

/* ---------- 写作管线 ---------- */

const W = (name: string): string => `w/loop[review]:r1/${name}`;
const PATCH_NODE = W("patch");
const writing: PanelSample = {
    run: "run-writing",
    title: "《星瑕》第 14 章 · 敏捷写作管线",
    took: 4680,
    input: 7930,
    output: 1210,
    cost: 0.043,
    nodes: (start) => {
        const model: NodePatch = {kind: "model", resolvedModel: SONNET};
        return [
            step(start, "w/prepare", "备料取境", 0, 220, {actorTag: "备料", ioPreview: "人物与前情快照", cacheHit: true}),
            step(start, "w/draft", "起草初稿", 220, 1580, {...model, actorTag: "执笔", ioPreview: "产出基线 v0"}),
            step(start, "w/gate", "0-Token 硬门", 1800, 18, {actorTag: "门禁", ioPreview: "零耗规则校验"}),
            step(start, W("plot"), "剧情承重墙尺", 1820, 960, {...model, resolvedModel: "gemini-2.5-pro", round: 1, actorTag: "剧情审尺", ioPreview: "动机与伏笔核验"}),
            step(start, W("style"), "文风去AI味尺", 1820, 840, {...model, round: 1, actorTag: "文风审尺", ioPreview: "句式与腔调审查", cacheHit: true}),
            step(start, PATCH_NODE, "局部修补", 2780, 1240, {...model, round: 1, actorTag: "修补", ioPreview: "Span 精准替换"}),
            step(start, W("verify"), "复核校验", 4020, 420, {round: 1, actorTag: "复核", ioPreview: "8.4 → 9.2 收敛"}),
            step(start, "w/adopt", "待作者采纳 v1", 4440, null, {kind: "human_gate", actorTag: "作者拍板", ioPreview: "审阅局部 Diff"}),
            idle("w/fallback", "退化回退 v0", {actorTag: "兜底", ioPreview: "安全兜底出口"}),
        ];
    },
    edges: [
        link("w/prepare", "w/draft"), link("w/draft", "w/gate"),
        link("w/gate", W("plot"), "fork"), link("w/gate", W("style"), "fork"),
        link(W("plot"), PATCH_NODE, "join"), link(W("style"), PATCH_NODE, "join"), link(PATCH_NODE, W("verify")),
        link(W("verify"), W("style"), "loop_back", "回修弧线 · 轮次 1/2"),
        link(W("verify"), "w/adopt", "fork", "收敛"), link(W("verify"), "w/fallback", "fork", "退化回退"),
    ],
    loops: [{stageId: "review", label: "反思回环", loopKind: "reflect", currentRound: 1, maxRounds: 2}],
    details: {
        [PATCH_NODE]: {
            tokens: [1890, 310], cost: 0.011,
            inputPreview: "仅修改 2 处命中区间（span #2、span #5），强制锁定 keep_spans[0..1] 不可改动。",
            outputPreview: "生成局部修补补丁 v1：删除抽象情绪词，补足风口辨烟细节，护体句零位移。",
        },
    },
    selected: PATCH_NODE,
};

/* ---------- Agent 编排 ---------- */

const agents: PanelSample = {
    run: "run-agents",
    title: "多视角方案推演与冲突裁决",
    took: 3420,
    input: 8610,
    output: 1760,
    cost: 0.047,
    nodes: (start) => {
        const side: NodePatch = {kind: "subagent", resolvedModel: "claude-haiku-4"};
        return [
            step(start, "a/read", "读取上下文", 0, 210, {kind: "tool", actorTag: "工具读取", ioPreview: "检索 14 份约束索引", cacheHit: true}),
            step(start, "a/facts", "事实核验代理", 210, 1260, {...side, actorTag: "事实核验", ioPreview: "前提与历史一致检查"}),
            step(start, "a/doubt", "反方质疑代理", 210, 1520, {...side, actorTag: "反方质疑", ioPreview: "边界故障与竞态反例"}),
            step(start, "a/impact", "依赖影响代理", 210, 1080, {...side, actorTag: "影响面", ioPreview: "下游消费者兼容评估", cacheHit: true}),
            step(start, "a/merge", "汇合冲突矩阵", 1730, 920, {kind: "model", resolvedModel: SONNET, actorTag: "综合裁决", ioPreview: "收敛 2 项核心分歧"}),
            step(start, "a/gate", "人工检查点", 2650, null, {kind: "human_gate", actorTag: "人工拍板", ioPreview: "停下请决策者拍板"}),
        ];
    },
    edges: [
        ...["facts", "doubt", "impact"].flatMap((name) => [link("a/read", `a/${name}`, "fork"), link(`a/${name}`, "a/merge", "join")]),
        link("a/merge", "a/gate", "normal", "送审挂起"),
    ],
    loops: [],
    details: {
        "a/merge": {
            tokens: [2480, 490], cost: 0.015,
            inputPreview: "聚合三路代理的结构化输出，去重同类风险，生成可拍板的二选一裁决矩阵。",
            outputPreview: "输出 2 条不可自动消解的取舍：\n1) 离线补写策略：版本乐观锁 vs 尾写覆盖；\n2) CLI 兼容期：保留双版本解析 1 个周期 vs 同步破坏性切换。",
        },
    },
    selected: "a/merge",
};

/* ---------- 世界推演 ---------- */

const T = (name: string, round = 2): string => `t/loop[ticks]:r${String(round)}/${name}`;
const CROWD = T("crowd");
const CONFLICTS: Readonly<Record<string, string>> = {
    糖画摊老周: "收摊推车恰好横堵北桥石阶口，与林澈「三分内包抄到位」路径产生时空冲突。",
    染坊学徒阿七: "奉命提前落锁后窗，与星瑕备选撤离路径「染坊后窗」发生道具状态冲突。",
};
const PEOPLE = ["糖画摊老周", "染坊学徒阿七", "灯会巡丁甲", "灯会巡丁乙", "茶肆掌柜", "更夫", "卖炭翁", "说书先生", "绣坊娘子", "药铺伙计", "船娘", "挑水脚夫", "河埠账房", "纸扎匠", "烟火师傅", "香客甲", "香客乙", "驿卒", "馄饨摊主", "布庄少东", "乞儿", "戏班武生", "戏班琴师", "庙祝", "郎中", "铁匠", "书办", "城门守军"];
const crowd: readonly WorkflowGraphBatchItem[] = PEOPLE.map((label, index) => ({
    index, key: `npc-${String(index + 1)}`, label, status: "completed", durationMs: 420 + ((index * 170) % 900),
    ...(CONFLICTS[label] === undefined ? {ioPreview: "位置与视线各更新一处"} : {flagged: true, ioPreview: CONFLICTS[label]}),
}));
const tick = (start: number, round: number, at: number, flagged: number): readonly WorkflowGraphNode[] => {
    const role: NodePatch = {round, kind: "model", resolvedModel: SONNET};
    return [
        step(start, T("star", round), "星瑕视角决策", at, 980, {...role, actorTag: "星瑕", ioPreview: "暗换灯笼符纸"}),
        step(start, T("lin", round), "林澈视角决策", at, 1090, {...role, actorTag: "林澈", ioPreview: "闻步改道北桥"}),
        step(start, T("passer", round), "路人甲视角决策", at, 620, {...role, actorTag: "路人甲", ioPreview: "巡夜更夫提前敲梆", cacheHit: true}),
        step(start, T("crowd", round), "NPC 群像微推演", at, 1420, {round, kind: "batch", resolvedModel: "gemini-2.5-flash", actorTag: "群像批次", batchSummary: {total: 28, completed: 28, running: 0, failed: 0, flagged}}),
        step(start, T("settle", round), "冲突裁决推进世态", at + 1420, 1280, {...role, actorTag: "世态裁决", ioPreview: `解算 ${String(flagged)} 处时空碰撞`}),
    ];
};
const inTick = (round: number): readonly WorkflowGraphEdge[] => ["star", "lin", "passer", "crowd"].map((name) => link(T(name, round), T("settle", round), "join"));
const world: PanelSample = {
    run: "run-world",
    title: "世界引擎 · 朔夜灯会多角色推演",
    took: 6010,
    input: 13_920,
    output: 3730,
    cost: 0.052,
    nodes: (start) => [
        step(start, "t/lock", "锁定现状", 0, 190, {actorTag: "世界内核", ioPreview: "nb-canon 世界切片", cacheHit: true}),
        ...tick(start, 1, 190, 0),
        ...tick(start, 2, 2890, 2),
        step(start, "t/if-a", "IF 线 A · 北桥照面", 5590, 420, {kind: "model", resolvedModel: SONNET, actorTag: "世界线 A", ioPreview: "置信 64% · 正面试探"}),
        step(start, "t/if-b", "IF 线 B · 符纸暗渡", 5590, 420, {kind: "model", resolvedModel: SONNET, actorTag: "世界线 B", ioPreview: "置信 36% · 潜行脱身"}),
    ],
    edges: [
        ...["star", "lin", "passer", "crowd"].map((name) => link("t/lock", T(name, 1), "fork")),
        ...inTick(1), ...inTick(2),
        link(T("settle", 1), T("crowd", 2), "loop_back", "Tick 回环 · 2/3 → 3/3"),
        link(T("settle"), "t/if-a", "fork", "64%"), link(T("settle"), "t/if-b", "fork", "36%"),
    ],
    loops: [{stageId: "ticks", label: "循环推演 · 戌时二刻", loopKind: "tick", currentRound: 2, maxRounds: 3}],
    details: {
        [CROWD]: {
            tokens: [6840, 1920], cost: 0.011, batchItems: crowd,
            inputPreview: "批量并发推演 28 名在场配角/路人的微动作与视线盲区，自动筛出与主角意图碰撞的条目。",
            outputPreview: "26 名群像平稳收敛，检出 2 处时空/道具冲突（糖画摊老周、染坊学徒阿七），已标红送入裁决节点。",
        },
    },
    selected: CROWD,
};

export const PANEL_SAMPLES = {writing, agents, world} as const;

export function panelHandle(sample: PanelSample, record: (name: string, payload?: unknown) => void): WorkflowRunHandle {
    const start = Date.now() - sample.took;
    const nodes = sample.nodes(start);
    const graph: WorkflowGraphSnapshot = {
        runId: sample.run, flow: "demo.panel", status: "waiting", nodes, edges: sample.edges, updatedAt: start + sample.took,
        activeNodeIds: nodes.filter((node) => node.status === "running").map((node) => node.nodeId),
        ...(sample.loops === undefined ? {} : {loopStates: sample.loops}),
    };
    const summary: FlowRunSummary = {
        run: sample.run, flow: "demo.panel", title: sample.title, version: 1, project: PROJECT, concurrencyKey: "demo.panel", durability: "durable", revision: 4, origin: "agent", state: "waiting",
        ask: null, phase: null, error: null, spend: {calls: 6, input: sample.input, cached: 0, output: sample.output, cost: sample.cost, incomplete: false}, limits: {calls: 32, cost: null},
        snapshots: [], selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt: start, updatedAt: start + sample.took, endedAt: null,
    };
    const unknown = async (id: string) => ({ok: false, code: "unknown-snapshot", detail: id}) as const;
    return {
        project: PROJECT,
        run: sample.run,
        state: shallowRef("ready"),
        summary: shallowRef(summary),
        graph: shallowRef(graph),
        live: shallowRef(new Map()),
        stopping: shallowRef(false),
        detail: async (nodeId) => {
            const node = nodes.find((item) => item.nodeId === nodeId);
            if (node === undefined) return {ok: false, code: "unknown-node", detail: nodeId};
            const {tokens, cost, ...rest} = sample.details[nodeId] ?? {outputPreview: node.ioPreview};
            return {ok: true, value: {
                runId: sample.run, node, ...rest,
                ...(tokens === undefined ? {} : {usage: {inputTokens: tokens[0], cachedTokens: 0, outputTokens: tokens[1], costUsd: cost ?? 0, costComplete: true}}),
            }};
        },
        input: async () => ({ok: true, value: {}}),
        text: unknown,
        select: unknown,
        stop: async () => record("stop"),
        resume: async () => record("resume"),
        retry: () => record("retry"),
        release: () => undefined,
    };
}
