/**
 * 树里的拖动来源与落点（docs/specs/ui/virtual-tree.md 的“拖动”）：只把按下处的行、指针下的行与它在行里的位置交出去。手势是
 * nb-layout 的拖动会话（docs/specs/ui/layout-drag.md），动作的判定与提交归宿主。
 *
 * 行认 `[data-tree-row]`（行插槽把树给的 `bind` 绑在自己的根上），装行的容器认 `[data-tree-rows]`：它的底边之下才是“树里行以外
 * 的空白”。指针不在树里时目标是“树外”，树外的落点是什么、怎么显示都归宿主（`resolveDrop`）。
 */

/**
 * 指针下的目标：一行（行 id、指针相对行顶的比例 0 到 1 与相对行左边的像素）、树里行以外的空白，或树外（树的滚动元素、
 * 指针处最上层的业务元素与指针，宿主据此认自己的树外落点，例如工作台的编辑区）。
 */
export type TreeDropTarget =
    | {readonly kind: "row"; readonly id: string; readonly offset: number; readonly x: number}
    | {readonly kind: "blank"}
    | {readonly kind: "outside"; readonly root: HTMLElement; readonly top: Element | null; readonly point: {readonly x: number; readonly y: number}};

const ROW_SELECTOR = "[data-tree-row]";
const ROWS_SELECTOR = "[data-tree-rows]";
/** 行里的输入框与按钮自己处理指针。 */
const BLOCKING_SELECTOR = "input, textarea, button, [contenteditable='true'], [contenteditable='']";

/** 按下处的行；按在输入框、按钮上或行外时为 null。`root` 是树的滚动元素。 */
export function treeSourceAt(root: HTMLElement, target: Element): string | null {
    if (target.closest(BLOCKING_SELECTOR) !== null) return null;
    const row = target.closest<HTMLElement>(ROW_SELECTOR);
    return row !== null && root.contains(row) ? (row.dataset.treeRow as string) : null;
}

/**
 * 指针下的目标。`top` 是指针处最上层的业务元素（会话给的，被菜单或对话框挡住时不是树也不是外壳；窗口外是 null）。指针在树里时
 * 由树判；不在树里时是“树外”，交给宿主认。
 */
export function resolveTreeTarget(root: HTMLElement, top: Element | null, point: {readonly x: number; readonly y: number}): TreeDropTarget | null {
    const asRow = (element: HTMLElement): TreeDropTarget => {
        const rect = element.getBoundingClientRect();
        return {kind: "row", id: element.dataset.treeRow as string, offset: rect.height > 0 ? (point.y - rect.top) / rect.height : 0.5, x: point.x - rect.left};
    };
    if (top !== null && root.contains(top)) {
        const row = top.closest<HTMLElement>(ROW_SELECTOR);
        if (row !== null && root.contains(row)) return asRow(row);
        // 只有最后一行之下才是空白；行左右的内边距与滚动条那一条按同一高度的行算（取树中线上的那一行）。
        const tree = root.getBoundingClientRect();
        const rowsBottom = root.querySelector<HTMLElement>(ROWS_SELECTOR)?.getBoundingClientRect().bottom ?? tree.top;
        if (point.y >= rowsBottom) return {kind: "blank"};
        const beside = root.ownerDocument.elementFromPoint(tree.left + tree.width / 2, point.y)?.closest<HTMLElement>(ROW_SELECTOR);
        return beside != null && root.contains(beside) ? asRow(beside) : null;
    }
    return {kind: "outside", root, top, point};
}
