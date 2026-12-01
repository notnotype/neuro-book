/**
 * 树的行（docs/specs/ui/virtual-tree.md 的“行”）：共用树只认结构字段，行上的其余数据归宿主（文件、条目），宿主的行类型扩展它。
 * 行是扁平的、按深度优先排好的可见行；展开了哪些、哪一层读到了哪里都由宿主决定，树只画给它的行。
 */

export interface TreeRow {
    readonly id: string;
    /** 缩进的层数，根这一层是 0。 */
    readonly depth: number;
    /** 上级行的 id；根这一层是 null。方向键左跳到上级、焦点行消失后回到上级都按它找。 */
    readonly parent: string | null;
    readonly expandable: boolean;
    readonly expanded: boolean;
    /** 能进键盘序列、能聚焦；缺省 true。状态行（读取中、空的提示）为 false。 */
    readonly focusable?: boolean;
    /** 能被选中；缺省同 `focusable`。“再显示”这样能点、能聚焦却不是一项内容的行为 false。 */
    readonly selectable?: boolean;
}

export function isFocusable(row: TreeRow): boolean {
    return row.focusable !== false;
}

export function isSelectable(row: TreeRow): boolean {
    return row.selectable ?? isFocusable(row);
}
