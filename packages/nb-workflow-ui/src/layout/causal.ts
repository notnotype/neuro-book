/** 选中一个节点时亮起来的因果路径：默认只取直接相连的上下游，图大时整条祖先链都亮等于没有重点。 */

export interface CausalEdge {
    readonly id: string;
    readonly from: string;
    readonly to: string;
}

export interface CausalPath {
    readonly nodes: ReadonlySet<string>;
    readonly edges: ReadonlySet<string>;
    readonly upstream: ReadonlySet<string>;
    readonly downstream: ReadonlySet<string>;
}

/** `depth` 是往两边各走几步；循环回边也算一条因果边，走过的节点不再走，所以有环也会停。 */
export function causalPath(edges: readonly CausalEdge[], nodeId: string, depth = 1): CausalPath {
    const lit = new Set<string>();
    const walk = (near: (edge: CausalEdge) => string, far: (edge: CausalEdge) => string): Set<string> => {
        const reached = new Set<string>();
        let frontier = new Set([nodeId]);
        for (let step = 0; step < depth && frontier.size > 0; step += 1) {
            const next = new Set<string>();
            for (const edge of edges) {
                if (!frontier.has(near(edge))) continue;
                lit.add(edge.id);
                const id = far(edge);
                if (id !== nodeId && !reached.has(id)) {
                    reached.add(id);
                    next.add(id);
                }
            }
            frontier = next;
        }
        return reached;
    };
    const upstream = walk((edge) => edge.to, (edge) => edge.from);
    const downstream = walk((edge) => edge.from, (edge) => edge.to);
    return {nodes: new Set([nodeId, ...upstream, ...downstream]), edges: lit, upstream, downstream};
}
