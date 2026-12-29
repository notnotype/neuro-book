/**
 * 全局搜索弹窗的选中项按 `key` 记，不按序号记：结果是边到边插进列表的，序号会在用户眼前换成另一条。
 * `null` 表示用户还没选过，跟着第一条走；选中的那条已经不在列表里时也回到第一条。
 */
export function selectedIndexOf(entries: ReadonlyArray<{key: string}>, key: string | null): number {
    return key === null ? 0 : Math.max(0, entries.findIndex((entry) => entry.key === key));
}
