/** 加入新起点时沿实际关系找一条最短连接路径。查找不区分方向，绘制仍用原边的方向。 */
export function comparisonPaths(roots: readonly string[], near: ReadonlyMap<string,ReadonlySet<string>>) {
    const paths = new Set<string>();
    for (const root of roots) {
        if (paths.has(root)) continue;
        if (paths.size) {
            const queue = [root], parent = new Map<string,string | null>([[root,null]]);
            for (let i=0; i<queue.length; i++) {
                const current = queue[i];
                if (paths.has(current)) {
                    for (let id:string | null = current; id !== null; id = parent.get(id)!) paths.add(id);
                    break;
                }
                for (const id of near.get(current) ?? []) if (!parent.has(id)) {
                    parent.set(id,current);
                    queue.push(id);
                }
            }
        }
        paths.add(root);
    }
    return paths;
}

export function comparisonLayers(roots: readonly string[], paths: ReadonlySet<string>, near: ReadonlyMap<string,ReadonlySet<string>>, expanded: ReadonlySet<string>, preview: readonly string[] = []) {
    const visible = new Set([...paths,...preview]), explored = new Set<string>(), queue = [...visible];
    const shared = new Map<string,number>();
    for (const root of roots) for (const id of near.get(root) ?? []) shared.set(id,(shared.get(id) ?? 0)+1);
    for (let i=0;i<queue.length;i++) {
        const current = queue[i];
        if (explored.has(current) || !expanded.has(current)) continue;
        explored.add(current);
        for (const id of near.get(current) ?? []) {
            visible.add(id);
            if (expanded.has(id) && !explored.has(id)) queue.push(id);
        }
    }
    const layers:string[][] = [], seen = new Set<string>();
    const score = (id:string) => paths.has(id) ? roots.length+1 : shared.get(id) ?? 0;
    for (const root of roots) {
        if (seen.has(root)) continue;
        let layer = [root], depth = 0;
        seen.add(root);
        while (layer.length) {
            (layers[depth++] ??= []).push(...layer);
            const next:string[] = [];
            for (const current of layer) for (const id of near.get(current) ?? []) {
                if (seen.has(id) || !visible.has(id)) continue;
                seen.add(id);
                next.push(id);
            }
            layer = next.sort((a,b) => score(b)-score(a));
        }
    }
    return layers;
}
