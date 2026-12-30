/**
 * 总装进度的唯一口径，蜂群摘要接口与总控台顶栏共用：只数产品交付节点，
 * 合入队列里的工单不改变分母。
 */
export function trainProgress(productNodeIds: readonly string[], mergedNodeIds: Iterable<string>): {merged: number; total: number} {
    const merged = new Set(mergedNodeIds);
    return {merged: productNodeIds.filter((id) => merged.has(id)).length, total: productNodeIds.length};
}
