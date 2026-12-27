/** 分层与列内排序：一列是可以同时进行的一批节点，跨列的边在中间各列占一个位置（途经点），免得线穿过卡片。 */

import type {WorkflowGraphEdge, WorkflowGraphNode} from "@notnotype/nb-workflow/protocol";

export interface LayerSlot {
    /** 节点 id，途经点是 `<边 id>@<列号>`。 */
    readonly id: string;
    /** 途经点属于哪条边；真实节点为 null。 */
    readonly via: string | null;
}

export interface GraphLayers {
    readonly columns: ReadonlyArray<readonly LayerSlot[]>;
    readonly columnOf: ReadonlyMap<string, number>;
}

/** 每个节点放在它所有上游之后；有环时（不合规的输入）剩下的节点按快照先后接在后面，不会丢节点。 */
function assignColumns(nodes: readonly WorkflowGraphNode[], edges: readonly WorkflowGraphEdge[]): Map<string, number> {
    const column = new Map<string, number>();
    const waiting = new Map(nodes.map((node) => [node.nodeId, 0]));
    for (const edge of edges) waiting.set(edge.to, (waiting.get(edge.to) ?? 0) + 1);
    const outgoing = new Map<string, WorkflowGraphEdge[]>();
    for (const edge of edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    const earliest = new Map<string, number>();
    const queue = nodes.filter((node) => waiting.get(node.nodeId) === 0).map((node) => node.nodeId);
    let last = -1;
    for (let index = 0; index < nodes.length; index += 1) {
        if (index >= queue.length) {
            const stuck = nodes.find((node) => !queue.includes(node.nodeId))!;
            queue.push(stuck.nodeId);
            earliest.set(stuck.nodeId, Math.max(earliest.get(stuck.nodeId) ?? 0, last + 1));
        }
        const id = queue[index]!;
        const at = earliest.get(id) ?? 0;
        column.set(id, at);
        last = Math.max(last, at);
        for (const edge of outgoing.get(id) ?? []) {
            if (queue.includes(edge.to)) continue;
            earliest.set(edge.to, Math.max(earliest.get(edge.to) ?? 0, at + 1));
            const left = waiting.get(edge.to)! - 1;
            waiting.set(edge.to, left);
            if (left === 0) queue.push(edge.to);
        }
    }
    return column;
}

export function layerGraph(nodes: readonly WorkflowGraphNode[], edges: readonly WorkflowGraphEdge[]): GraphLayers {
    const columnOf = assignColumns(nodes, edges);
    const count = nodes.length === 0 ? 0 : Math.max(...columnOf.values()) + 1;
    const columns: LayerSlot[][] = Array.from({length: count}, () => []);
    for (const node of nodes) columns[columnOf.get(node.nodeId)!]!.push({id: node.nodeId, via: null});

    const incoming = new Map<string, string[]>();
    const link = (from: string, to: string): void => void incoming.set(to, [...(incoming.get(to) ?? []), from]);
    for (const edge of edges) {
        const start = columnOf.get(edge.from)!;
        const end = columnOf.get(edge.to)!;
        let previous = edge.from;
        for (let at = start + 1; at < end; at += 1) {
            const id = `${edge.id}@${at}`;
            columns[at]!.push({id, via: edge.id});
            link(previous, id);
            previous = id;
        }
        if (end > start) link(previous, edge.to);
    }

    // 从左到右按上游的平均位置排一遍；并列时保持快照里的先后，所以同一份快照每次结果相同。
    const lane = new Map<string, number>();
    const center = (slots: readonly LayerSlot[], index: number): number => index - (slots.length - 1) / 2;
    const ordered = columns.map((slots) => {
        const weight = new Map(slots.map((slot) => {
            const sources = (incoming.get(slot.id) ?? []).map((id) => lane.get(id) ?? 0);
            return [slot.id, sources.length === 0 ? 0 : sources.reduce((sum, value) => sum + value, 0) / sources.length];
        }));
        const sorted = slots.map((slot, index) => ({slot, index})).sort((a, b) => weight.get(a.slot.id)! - weight.get(b.slot.id)! || a.index - b.index).map(({slot}) => slot);
        sorted.forEach((slot, index) => lane.set(slot.id, center(sorted, index)));
        return sorted;
    });
    return {columns: ordered, columnOf};
}
