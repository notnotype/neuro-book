/**
 * 把循环的多轮折成一轮。后端每一轮都建新节点，`loop_back` 从上一轮的末尾指向下一轮的开头，直接画出来是一条越来越长的直线，
 * 看不出循环。这里每个循环只留一轮的节点，进出循环的边改接到这一轮，并合成一条真正的回边。
 */

import type {WorkflowGraphEdge, WorkflowGraphLoopState, WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

export interface FoldedLoop {
    readonly state: WorkflowGraphLoopState;
    /** 图上留下的这一轮的节点。 */
    readonly members: readonly string[];
    /** 快照里有节点的轮次，升序；只有一轮、或各轮没有拆成不同节点时是一个元素。 */
    readonly rounds: readonly number[];
    readonly shownRound: number;
    /** 从这一轮的末尾回到开头的边；上限只有一轮、又没有回过时为 null。 */
    readonly back: {readonly from: string; readonly to: string; readonly label?: string; /** 回边真的走过。 */ readonly taken: boolean} | null;
}

export interface FoldedGraph {
    readonly nodes: readonly WorkflowGraphNode[];
    /** 不含循环回边；折叠后两端相同的边只留一条。 */
    readonly edges: readonly WorkflowGraphEdge[];
    readonly loops: readonly FoldedLoop[];
}

/** 每个循环想看哪一轮，键是循环的 `stageId`；没写的看最新一轮。 */
export type ShownRounds = Readonly<Record<string, number>>;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/** 节点在某个循环里的轮次；不在这个循环里为 null。循环里的步骤会改写 `stageId`，所以先认节点 id 里的循环路径。 */
function roundIn(loopId: string, node: WorkflowGraphNode): number | null {
    const path = new RegExp(String.raw`(?:^|[/:])loop\[${escaped(loopId)}\]:r(\d+)(?:/|$)`, "u").exec(node.nodeId);
    if (path !== null) return Number(path[1]);
    return node.stageId === loopId ? node.round : null;
}

/** 选中的节点在哪些循环的哪一轮：从时间线选到折起来的一轮时，图据此换到那一轮。 */
export function roundsOfNode(snapshot: WorkflowGraphSnapshot, nodeId: string): ShownRounds {
    const node = snapshot.nodes.find((candidate) => candidate.nodeId === nodeId);
    const rounds: Record<string, number> = {};
    if (node === undefined) return rounds;
    for (const loop of snapshot.loopStates ?? []) {
        const round = roundIn(loop.stageId, node);
        if (round !== null) rounds[loop.stageId] = round;
    }
    return rounds;
}

/** 某一轮里没有来自同一轮的入边（开头）或没有去往同一轮的出边（末尾）的节点，保持快照里的先后。 */
function endsOf(ids: readonly string[], edges: readonly WorkflowGraphEdge[], side: "head" | "tail"): string[] {
    const inside = new Set(ids);
    const linked = new Set(edges.filter((edge) => edge.kind !== "loop_back" && inside.has(edge.from) && inside.has(edge.to)).map((edge) => (side === "head" ? edge.to : edge.from)));
    const ends = ids.filter((id) => !linked.has(id));
    return ends.length === 0 ? ids.slice(side === "head" ? 0 : -1, side === "head" ? 1 : undefined) : ends;
}

export function foldLoopRounds(snapshot: WorkflowGraphSnapshot, shown: ShownRounds = {}): FoldedGraph {
    let nodes: readonly WorkflowGraphNode[] = snapshot.nodes;
    const known = new Set(nodes.map((node) => node.nodeId));
    let edges: readonly WorkflowGraphEdge[] = snapshot.edges.filter((edge) => known.has(edge.from) && known.has(edge.to));
    const loops: FoldedLoop[] = [];

    for (const state of snapshot.loopStates ?? []) {
        const byRound = new Map<number, string[]>();
        for (const node of nodes) {
            const round = roundIn(state.stageId, node);
            if (round !== null) byRound.set(round, [...(byRound.get(round) ?? []), node.nodeId]);
        }
        if (byRound.size === 0) continue;
        const roundOf = new Map([...byRound].flatMap(([round, ids]) => ids.map((id) => [id, round] as const)));
        const backs = edges.filter((edge) => edge.kind === "loop_back" && roundOf.has(edge.from) && roundOf.has(edge.to));
        // 回边跨到后一轮，才说明每一轮各有一套节点；同一轮里往回指的（各轮共用节点）不折。
        const unrolled = backs.some((edge) => roundOf.get(edge.to)! > roundOf.get(edge.from)!);
        const rounds = unrolled ? [...byRound.keys()].sort((a, b) => a - b) : [Math.max(...byRound.keys())];
        const wanted = shown[state.stageId];
        const shownRound = wanted !== undefined && rounds.includes(wanted) ? wanted : rounds.at(-1)!;
        const members = unrolled ? byRound.get(shownRound)! : [...roundOf.keys()];

        const heads = endsOf(members, edges, "head");
        const tails = endsOf(members, edges, "tail");
        const kept = new Set(members);
        const outerEdges = new Map<string, WorkflowGraphEdge>();
        /** 折掉的那一轮的端点换成这一轮里位置相同的一个，位置多出来时用最后一个。 */
        const counterpart = (id: string, side: "head" | "tail"): string => {
            if (!roundOf.has(id) || kept.has(id)) return id;
            const ends = side === "head" ? heads : tails;
            const index = endsOf(byRound.get(roundOf.get(id)!)!, edges, side).indexOf(id);
            return ends[Math.min(Math.max(index, 0), ends.length - 1)]!;
        };
        for (const edge of edges) {
            if (backs.includes(edge)) continue;
            const fromInside = roundOf.has(edge.from);
            const toInside = roundOf.has(edge.to);
            if (fromInside && toInside) {
                if (kept.has(edge.from) && kept.has(edge.to)) outerEdges.set(edge.id, edge);
                continue;
            }
            const from = fromInside ? counterpart(edge.from, "tail") : edge.from;
            const to = toInside ? counterpart(edge.to, "head") : edge.to;
            const same = [...outerEdges.values()].some((other) => other.from === from && other.to === to && other.kind === edge.kind);
            if (!same) outerEdges.set(edge.id, from === edge.from && to === edge.to ? edge : {...edge, from, to});
        }

        const taken = backs.length > 0;
        const direct = unrolled ? undefined : backs[0];
        const label = backs.find((edge) => edge.label !== undefined)?.label;
        loops.push({
            state,
            members,
            rounds,
            shownRound,
            back: taken || state.maxRounds > 1
                ? {from: direct?.from ?? tails.at(-1)!, to: direct?.to ?? heads.at(-1)!, ...(label === undefined ? {} : {label}), taken}
                : null,
        });
        nodes = nodes.filter((node) => !roundOf.has(node.nodeId) || kept.has(node.nodeId));
        edges = [...outerEdges.values()];
    }

    // 内层循环的成员在外层折叠时可能已经去掉，留下仍在图上的。
    const left = new Set(nodes.map((node) => node.nodeId));
    return {
        nodes,
        edges: edges.filter((edge) => edge.kind !== "loop_back" && left.has(edge.from) && left.has(edge.to)),
        loops: loops
            .map((loop) => ({...loop, members: loop.members.filter((id) => left.has(id))}))
            .filter((loop) => loop.members.length > 0)
            .map((loop) => (loop.back !== null && left.has(loop.back.from) && left.has(loop.back.to) ? loop : {...loop, back: null})),
    };
}
