/**
 * 写作场景的样本：一章“雨夜渡口”的初稿与两稿精修，以及对应的运行、运行图与内存里的会话。节点的 id、名字与先后照 `backend/pipeline.ts`
 * 的投影；会话是真的 `createWritingSession`，只有远程调用与编辑器是替身，所以采用、再精修、先问再换都走产品里的那条路。
 */

import {computed, shallowRef} from "vue";

import type {WorkflowGraphEdge, WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import type {FlowRunState, FlowRunSummary, JsonValue, WorkflowRunHandle, WorkflowRunParts, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {CommittedDraft} from "../../shared/contracts";
import {writingText} from "../../shared/text";
import {WRITING_FLOWS} from "../chapters";
import type {WritingTier} from "../chapters";
import {createWritingSession} from "../session";
import type {WritingSession, WritingSessionOptions} from "../session";

export const CHAPTER = {address: "project://manuscripts.binder/01-雨夜/012-渡口.md", chapterId: "12", path: "manuscripts.binder/01-雨夜/012-渡口.md"} as const;
const PROJECT = "p-ferry";
const RUN = "run-write";

const V0 = [
    "雨是在戌时落下来的。沈砚赶到渡口时，船家正把最后一盏灯笼摘下来，灯油顺着竹骨往下滴。",
    "“今夜不渡了。”船家头也不抬，“水涨了三尺，过不去。”",
    "沈砚心中一沉，一种难以言喻的不安涌上心头。他从怀里摸出那半枚铜符，放在船板上。",
    "船家的手停住了。他盯着铜符看了很久，雨水顺着斗笠的边沿连成一条线。",
    "“这东西，你从哪里得来的？”",
    "“我师父临终前给我的。”沈砚说，“他说拿着它到渡口来，自然有人认得。”",
    "船家没有答话。他把灯笼重新挂了回去，火苗晃了两晃，才慢慢站稳。",
    "对岸什么都看不见，只有水声。",
    "沈砚忽然明白了一切，原来船家就是当年那个带走师弟的人。",
    "“上来吧。”船家说，“灯灭之前，咱们得到对岸。”",
];
const V1 = V0.map((line, index) => (index === 2
    ? "沈砚没有走。他从怀里摸出那半枚铜符，放在船板上，用拇指抹掉了上面的雨水。"
    : index === 8 ? "沈砚看见他抬手挂灯时，腕上露出一道旧疤，和师父画过的那一道一样长。" : line));
const V2 = V1.map((line, index) => (index === 1
    ? "“今夜不渡。”船家头也不抬，“水涨了三尺。”"
    : index === 5 ? "“师父临终前给的。”沈砚没有移开眼睛，“他说拿到渡口来，有人认得。”" : line));
const TEXTS: Readonly<Record<string, string>> = {v0: V0.join("\n\n"), v1: V1.join("\n\n"), v2: V2.join("\n\n")};
const KEEPS: Readonly<Record<string, readonly string[]>> = {
    v0: [],
    v1: ["雨水顺着斗笠的边沿连成一条线", "对岸什么都看不见，只有水声。"],
    v2: ["雨水顺着斗笠的边沿连成一条线", "对岸什么都看不见，只有水声。", "火苗晃了两晃，才慢慢站稳"],
};

const idOf = (label: string): string => `${RUN}:${label}`;

type Patch = Partial<WorkflowGraphNode>;
const link = (from: string, to: string, kind: WorkflowGraphEdge["kind"] = "normal", label?: string): WorkflowGraphEdge => ({id: `${from}->${to}:${kind}`, from, to, kind, ...(label === undefined ? {} : {label})});

export interface SampleOptions {
    readonly tier: WritingTier;
    readonly state: FlowRunState;
    /** 有哪几稿。 */
    readonly versions: ReadonlyArray<"v0" | "v1" | "v2">;
    /** 最后一稿被回退。 */
    readonly rolledBack?: boolean;
    /** 最后一稿没审完，要作者过目。 */
    readonly needsReview?: boolean;
    /** 正文在写稿期间改过：采用时先问。 */
    readonly changed?: boolean;
    /** 已经选定了最后一稿、但没写进正文，像重载后的窗口看到的那样。 */
    readonly lockedOnly?: boolean;
    /** 开始写时交回的错误码。 */
    readonly startFails?: string;
    /** 模型正在写的字。 */
    readonly live?: string;
    readonly record: (name: string, payload?: unknown) => void;
}

/** 运行开始于多久以前：在跑的停在精修第二轮，写完的是全程。 */
const TOOK = {fast: 41_000, quality: 186_000, refine: 62_000} as const;

function graphOf(options: SampleOptions, start: number): WorkflowGraphSnapshot {
    const done = options.state !== "running";
    const node = (nodeId: string, label: string, at: number, took: number | null, patch: Patch = {}): WorkflowGraphNode => ({
        nodeId, label, kind: "action", status: took === null ? "running" : "completed", round: 0, startedAt: start + at,
        ...(took === null ? {} : {endedAt: start + at + took, durationMs: took}), ...patch,
    });
    const prepare = node("root/0:prepare", "备料与保密围栏", 0, 640, {stageId: "prepare"});
    const drafted = options.versions.length > 0;
    const draft = node("root/1:writeDraft", "起草初稿", 700, drafted ? 39_200 : null, {kind: "model", stageId: "draft", actorTag: "写手", resolvedModel: "deepseek-v4", stepKey: "writeDraft", ...(drafted ? {snapshotId: idOf("v0")} : {})});
    if (options.tier !== "quality") {
        const nodes = [prepare, draft];
        return {runId: RUN, flow: WRITING_FLOWS[options.tier], status: options.state, activeNodeIds: done ? [] : [draft.nodeId], nodes, edges: [link(prepare.nodeId, draft.nodeId)], updatedAt: start + TOOK.fast};
    }
    const at = (round: number, name: string): string => `root/2:loop[review-loop]:r${String(round)}/${name}`;
    const round = (n: number, from: number, open: boolean): readonly WorkflowGraphNode[] => {
        const model: Patch = {round: n, kind: "model", resolvedModel: "deepseek-v4"};
        const review: readonly WorkflowGraphNode[] = n === 1 ? [
            node(at(n, "0:plotRuler"), "剧情承重墙尺", from, 18_400, {...model, stageId: "dual-rulers", actorTag: "剧情尺", cacheHit: true}),
            node(at(n, "0:styleRuler"), "文风去 AI 味尺", from, 21_900, {...model, stageId: "dual-rulers", actorTag: "文风尺", cacheHit: true}),
        ] : [];
        const tune = from + (n === 1 ? 22_000 : 0);
        return [
            ...review,
            node(at(n, "1:tuneAndPatch"), "局部修补", tune, 16_300, {...model, stageId: "patch", actorTag: "局部修补"}),
            node(at(n, "2:plotRuler"), "剧情尺复核", tune + 16_400, open ? null : 14_800, {...model, stageId: "verify", actorTag: "剧情尺", ...(open ? {} : {cacheHit: true})}),
            node(at(n, "2:styleRuler"), "文风尺复核", tune + 16_400, open ? null : 19_500, {...model, stageId: "verify", actorTag: "文风尺", ...(open ? {} : {cacheHit: true})}),
            ...(open ? [] : [node(at(n, "3:commit"), "轮次快照定格", tune + 36_000, 120, {round: n, stageId: "settle", snapshotId: idOf(`v${String(n)}`)})]),
        ];
    };
    const rounds = [...round(1, 40_000, options.versions.length < 2), ...(options.versions.length < 2 ? [] : round(2, 99_000, options.versions.length < 3))];
    const inner = (n: number): readonly WorkflowGraphEdge[] => [
        ...(n === 1 ? [link(at(1, "0:plotRuler"), at(1, "1:tuneAndPatch"), "join"), link(at(1, "0:styleRuler"), at(1, "1:tuneAndPatch"), "join")] : []),
        link(at(n, "1:tuneAndPatch"), at(n, "2:plotRuler"), "fork"), link(at(n, "1:tuneAndPatch"), at(n, "2:styleRuler"), "fork"),
        link(at(n, "2:plotRuler"), at(n, "3:commit"), "join"), link(at(n, "2:styleRuler"), at(n, "3:commit"), "join"),
    ];
    const nodes = [prepare, draft, ...rounds];
    const known = new Set(nodes.map((item) => item.nodeId));
    const edges = [
        link(prepare.nodeId, draft.nodeId), link(draft.nodeId, at(1, "0:plotRuler"), "fork"), link(draft.nodeId, at(1, "0:styleRuler"), "fork"),
        ...inner(1), link(at(1, "3:commit"), at(2, "1:tuneAndPatch"), "loop_back", "回修第 1/2 轮 · 剩 1 处硬伤"), ...inner(2),
    ].filter((edge) => known.has(edge.from) && known.has(edge.to));
    return {
        runId: RUN, flow: WRITING_FLOWS.quality, status: options.state, nodes, edges, activeNodeIds: nodes.filter((item) => item.status === "running").map((item) => item.nodeId),
        loopStates: [{stageId: "review-loop", label: "双尺审修循环", loopKind: "reflect", currentRound: options.versions.length < 2 ? 1 : 2, maxRounds: 2, ...(done ? {exitReason: "收敛通过"} : {})}],
        updatedAt: start + TOOK.quality,
    };
}

function summaryOf(options: SampleOptions, start: number): FlowRunSummary {
    const live = options.state === "running" || options.state === "waiting";
    const end = start + TOOK[options.tier];
    return {
        run: RUN, flow: WRITING_FLOWS[options.tier], title: writingText("commands.draft.title"), version: 1, project: PROJECT, concurrencyKey: `writing:chapter:${CHAPTER.chapterId}`,
        durability: options.tier === "fast" ? "ephemeral-stream" : "durable", revision: 7, origin: null, state: options.state, ask: null, phase: null, error: options.state === "failed" ? "no-model" : null,
        spend: {calls: options.versions.length * 3 + 1, input: 61_300, cached: 38_000, output: 9_400, cost: 0.034, incomplete: false}, limits: {calls: 32, cost: null},
        snapshots: options.versions.map((label, index) => {
            const last = index === options.versions.length - 1;
            const back = last && options.rolledBack === true;
            return {snapshotId: idOf(label), parentSnapshotId: index === 0 ? null : idOf(options.versions[index - 1]!), round: index, label, contentHash: `hash-${label}`, byteSize: TEXTS[label]!.length * 3, gatePassed: !back, status: back ? "rolled_back" : last && options.needsReview === true ? "needs_review" : "ready", createdAt: new Date(start).toISOString()};
        }),
        selectedSnapshotId: options.lockedOnly === true ? idOf(options.versions.at(-1)!) : null, earlyStopped: false, unsettledWrite: false, createdAt: start, updatedAt: end, endedAt: live ? null : end,
    };
}

export function sampleWriting(options: SampleOptions): {readonly session: WritingSession; readonly handle: WorkflowRunHandle} {
    const {record} = options;
    const start = Date.now() - TOOK[options.tier];
    const summary = shallowRef<FlowRunSummary | null>(summaryOf(options, start));
    const graph = graphOf(options, start);
    const handle: WorkflowRunHandle = {
        project: PROJECT,
        run: RUN,
        state: shallowRef("ready"),
        summary,
        graph: shallowRef(graph),
        live: shallowRef(new Map(options.live === undefined ? [] : [["writeDraft", {text: options.live, headless: false}]])),
        stopping: shallowRef(false),
        detail: async (nodeId) => {
            const node = graph.nodes.find((item) => item.nodeId === nodeId);
            if (node === undefined) return {ok: false, code: "unknown-node", detail: nodeId};
            return {ok: true, value: {
                runId: RUN, node,
                usage: {inputTokens: 12_400, cachedTokens: node.cacheHit === true ? 9_800 : 0, outputTokens: 1_900, costUsd: 0.004, costComplete: true},
                ...(node.stageId === "verify" || node.stageId === "dual-rulers" ? {findings: [
                    {findingId: "f1", round: node.round, severity: "blocker" as const, category: "secret", verified: true, summary: "船家的身份在第十八章才揭开，这里不能直接点破。"},
                    {findingId: "f2", round: node.round, severity: "minor" as const, category: "style", verified: true, summary: "“难以言喻的不安”说了等于没说，换成动作。"},
                ]} : {}),
            }};
        },
        input: async () => ({ok: true, value: {chapterId: CHAPTER.chapterId, chapterPath: CHAPTER.path, outline: "沈砚拿着铜符到渡口，船家认出来，答应渡他。", targetWords: 3000}}),
        text: async (snapshotId) => {
            const label = snapshotId.slice(snapshotId.lastIndexOf(":") + 1);
            const metadata = {verdict: {keepSpans: (KEEPS[label] ?? []).map((quote, index) => ({id: `k${String(index)}`, quote, quoteVerified: true}))}} as unknown as JsonValue;
            return TEXTS[label] === undefined ? {ok: false, code: "unknown-snapshot", detail: snapshotId} : {ok: true, value: {text: TEXTS[label], metadata}};
        },
        select: async (snapshotId) => {
            record("select", {snapshotId});
            summary.value = {...summary.value!, selectedSnapshotId: snapshotId, state: "completed"};
            return {ok: true, value: {runId: RUN, revision: 8, snapshotId, contentHash: "hash", commandId: "c1", earlyStopped: false, selectedAt: new Date().toISOString()}};
        },
        stop: async () => {
            record("stop");
            summary.value = {...summary.value!, state: "paused", updatedAt: Date.now()};
        },
        resume: async () => record("resume"),
        retry: () => record("retry"),
        release: () => undefined,
    };
    const runsUi: WorkflowRunsUi = {
        runs: computed(() => (summary.value === null ? [] : [summary.value])),
        track: () => handle,
        open: async (run, node) => record("open", {run, node: node ?? null}),
        contribute: (_flows: readonly string[], _parts: WorkflowRunParts) => () => undefined,
    };
    const remote = {
        start: async (input: unknown) => {
            record("start", input);
            if (options.startFails !== undefined) return {ok: false, code: options.startFails, detail: ""};
            return {ok: true, value: {run: RUN}};
        },
        refineFromSnapshot: async () => {
            record("refine");
            return {ok: true, value: {run: RUN}};
        },
        commitDraft: async (input: {readonly snapshotId: string}) => {
            record("commit", {snapshotId: input.snapshotId});
            return {ok: true, value: {savedBytesHash: "saved"}};
        },
        listCommitted: async () => ({ok: true, value: []}),
        events: {committed: {subscribe: async (_filter: unknown, sink: (drafts: readonly CommittedDraft[]) => void) => {
            sink([]);
            return {ok: true, value: {release: () => undefined}};
        }}},
    } as unknown as WritingSessionOptions["remote"];
    const session = createWritingSession({
        project: PROJECT, remote, runsUi, documents: null,
        files: {read: async () => (options.changed === true ? {ok: true, value: {text: "后来手写的一段。", baseline: {hash: "changed"}}} : {ok: true, value: {text: "", baseline: {hash: "empty"}}})} as unknown as WritingSessionOptions["files"],
        newId: () => crypto.randomUUID(), now: () => Date.now(), adopted: (label) => record("adopted", {label}), report: (message) => record("report", {message}), signal: new AbortController().signal,
    });
    return {session, handle};
}
