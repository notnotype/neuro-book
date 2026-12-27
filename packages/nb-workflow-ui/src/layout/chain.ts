/** 迷你进度链：把同一份折叠与分层结果压成一行点。胶囊与对话卡片都用它，点哪个就对应图上的哪个节点。 */

import type {WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {foldLoopRounds} from "./fold";
import {layerGraph} from "./layers";

export interface ChainStep {
    readonly key: string;
    /** 一列里同时进行的节点，至多画 4 个，其余并进 `more`。 */
    readonly nodes: readonly WorkflowGraphNode[];
    readonly more: number;
    /** 这一列是某个循环的最后一列时，写它在第几轮。 */
    readonly loop: {readonly label: string; readonly round: number; readonly maxRounds: number; /** 不止一轮的才画回环。 */ readonly repeats: boolean} | null;
}

export interface ChainModel {
    readonly steps: readonly ChainStep[];
    /** 前后各省略了几列：长流程只留正在进行的一段。 */
    readonly before: number;
    readonly after: number;
}

const PARALLEL_DOTS = 4;

export function miniChain(snapshot: WorkflowGraphSnapshot, maxSteps = 9): ChainModel {
    const folded = foldLoopRounds(snapshot);
    const layers = layerGraph(folded.nodes, folded.edges);
    const byId = new Map(folded.nodes.map((node) => [node.nodeId, node]));
    const steps = layers.columns.map((column, index): ChainStep => {
        const nodes = column.flatMap((slot) => (slot.via === null ? [byId.get(slot.id)!] : []));
        const loop = folded.loops.find((candidate) => Math.max(...candidate.members.map((id) => layers.columnOf.get(id)!)) === index);
        return {
            key: nodes[0]?.nodeId ?? `column-${index}`,
            nodes: nodes.slice(0, PARALLEL_DOTS),
            more: Math.max(0, nodes.length - PARALLEL_DOTS),
            loop: loop === undefined ? null : {label: loop.state.label, round: loop.state.currentRound, maxRounds: loop.state.maxRounds, repeats: loop.back !== null},
        };
    });
    if (steps.length <= maxSteps) return {steps, before: 0, after: 0};
    const running = steps.findIndex((step) => step.nodes.some((node) => node.status === "running"));
    // 没有在跑的：完成了看末尾，还没开始看开头。
    const focus = running >= 0 ? running : steps.some((step) => step.nodes.some((node) => node.status !== "pending")) ? steps.length - 1 : 0;
    const start = Math.min(Math.max(0, focus - Math.floor(maxSteps / 2)), steps.length - maxSteps);
    return {steps: steps.slice(start, start + maxSteps), before: start, after: steps.length - maxSteps - start};
}
