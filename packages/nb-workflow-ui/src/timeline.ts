/**
 * 耗时时间线：把节点按工序分组，算出每条在时间轴上的位置。等人处理的时间可能比干活长几个数量级，照实画会把其它条压成看不见的线，
 * 所以没有工序在跑的长空档缩短成一截，轴上标出缩掉的时长；轴的刻度因此是累计的运行时间。
 */

import type {WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {roundsOfNode} from "./layout/fold";

export interface TimelineRow {
    readonly node: WorkflowGraphNode;
    /** 在轴上的起点与长度，0 到 1；还没开始为 null。 */
    readonly bar: {readonly start: number; readonly length: number} | null;
    readonly durationMs: number | null;
}

export interface TimelineGroup {
    readonly key: string;
    /** 循环的名字或宿主给的工序名；没有名字的步骤归在一起，为 null。 */
    readonly label: string | null;
    /** 没有名字的一组在流程的哪一段：循环之前是准备，循环之后是收尾；没有循环的流程不分段。 */
    readonly phase: "prepare" | "finish" | null;
    /** 循环的第几轮；不在循环里为 null。 */
    readonly round: number | null;
    readonly rows: readonly TimelineRow[];
}

export interface TimelineModel {
    readonly groups: readonly TimelineGroup[];
    readonly ticks: ReadonlyArray<{readonly at: number; readonly ms: number}>;
    readonly breaks: ReadonlyArray<{readonly at: number; readonly ms: number}>;
    /** 从第一个节点开始到最后一个节点结束，含等待。 */
    readonly elapsedMs: number;
}

export interface TimelineOptions {
    /** 还在跑的节点画到什么时候。 */
    readonly now: number;
    /** 工序 id 到名字；协议里的 `stageId` 是机器用的，不直接显示。 */
    readonly stageLabels?: Readonly<Record<string, string>>;
}

interface Span {
    readonly start: number;
    readonly end: number;
}

function spanOf(node: WorkflowGraphNode, now: number): Span | null {
    if (node.startedAt === undefined) return null;
    const end = node.endedAt ?? (node.durationMs !== undefined ? node.startedAt + node.durationMs : node.status === "running" ? now : node.startedAt);
    return {start: node.startedAt, end: Math.max(node.startedAt, end)};
}

/** 刻度把轴四等分：头尾都有读数，最右一格就是总共跑了多久。 */
const TICKS = 4;

export function buildTimeline(snapshot: WorkflowGraphSnapshot, options: TimelineOptions): TimelineModel {
    const spans = new Map(snapshot.nodes.flatMap((node) => {
        const span = spanOf(node, options.now);
        return span === null ? [] : [[node.nodeId, span] as const];
    }));
    const origin = Math.min(...[...spans.values()].map((span) => span.start));
    const finish = Math.max(...[...spans.values()].map((span) => span.end));

    // 有工序在跑的时间段合并起来，段与段之间就是空档（等人，或停机后重开）。
    const working = snapshot.nodes
        .flatMap((node) => (node.kind === "human_gate" || !spans.has(node.nodeId) ? [] : [spans.get(node.nodeId)!]))
        .sort((a, b) => a.start - b.start)
        .reduce<Array<{start: number; end: number}>>((merged, span) => {
            const last = merged.at(-1);
            if (last !== undefined && span.start <= last.end) last.end = Math.max(last.end, span.end);
            else merged.push({...span});
            return merged;
        }, []);
    const busy = working.reduce((sum, span) => sum + span.end - span.start, 0);
    const allowance = Math.max(busy * 0.12, 1);
    const gaps: Span[] = [];
    if (working.length > 0) {
        let edge = origin;
        for (const span of [...working, {start: finish, end: finish}]) {
            if (span.start - edge > allowance * 2) gaps.push({start: edge, end: span.start});
            edge = Math.max(edge, span.end);
        }
    }
    const compress = (time: number): number => gaps.reduce((value, gap) => {
        if (time <= gap.start) return value;
        const inside = Math.min(time, gap.end) - gap.start;
        return value - inside + (inside / (gap.end - gap.start)) * allowance;
    }, time - origin);
    const total = spans.size === 0 ? 0 : Math.max(compress(finish), 1);

    const groups: Array<{key: string; label: string | null; round: number | null; rows: TimelineRow[]}> = [];
    for (const node of snapshot.nodes) {
        if (node.kind === "terminal") continue;
        const rounds = roundsOfNode(snapshot, node.nodeId);
        // 循环套循环时取最里面的：后登记的在里面。
        const loop = (snapshot.loopStates ?? []).filter((state) => rounds[state.stageId] !== undefined).at(-1);
        const label = loop?.label ?? (node.stageId === undefined ? null : options.stageLabels?.[node.stageId] ?? null);
        const round = loop === undefined ? null : rounds[loop.stageId]!;
        const key = loop === undefined ? (label === null ? "steps" : `stage:${node.stageId!}`) : `loop:${loop.stageId}:${round!}`;
        const span = spans.get(node.nodeId);
        const row: TimelineRow = {
            node,
            bar: span === undefined ? null : {start: compress(span.start) / total, length: (compress(span.end) - compress(span.start)) / total},
            durationMs: node.durationMs ?? (span === undefined ? null : span.end - span.start),
        };
        const last = groups.at(-1);
        // 只和紧挨着的上一组合并：组的先后就是工序的先后。
        if (last?.key === key) last.rows.push(row);
        else groups.push({key, label, round, rows: [row]});
    }

    const ticks = total === 0 ? [] : Array.from({length: TICKS + 1}, (_, index) => ({at: index / TICKS, ms: (total * index) / TICKS}));
    const loopsAt = groups.flatMap((group, index) => (group.round === null ? [] : [index]));
    const phaseOf = (index: number): TimelineGroup["phase"] => {
        if (groups[index]!.label !== null || loopsAt.length === 0) return null;
        return index < loopsAt[0]! ? "prepare" : index > loopsAt.at(-1)! ? "finish" : null;
    };
    return {
        groups: groups.map((group, index) => ({...group, key: `${index}:${group.key}`, phase: phaseOf(index)})),
        ticks,
        breaks: gaps.map((gap) => ({at: (compress(gap.start) + compress(gap.end)) / 2 / total, ms: gap.end - gap.start})),
        elapsedMs: spans.size === 0 ? 0 : finish - origin,
    };
}
