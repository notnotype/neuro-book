/**
 * 场景主画布动作的落位计算（docs/specs/ui/workbench-shell.md 输出 46）：
 * 多栏编辑分屏时，场景动作只画在最右且最上那一栏（rightmost top editor group）的标签栏右端一次，不每栏重复。
 * 纯函数，只遍历呈现树，不碰 DOM。
 */

import type {GridSnapshotNode} from "@notnotype/nb-layout";

/**
 * 找呈现树里最右且最上的可见编辑组：
 * - 横向分支（`horizontal`）：从右往左优先；
 * - 纵向分支（`vertical`）：从上往下优先。
 * 浮动编辑组不在 `tree.root` 里，不参与。
 */
export function rightmostTopEditorPanel(
    node: GridSnapshotNode,
    isVisibleEditor: (id: string) => boolean,
): string | null {
    if (node.kind === "leaf") return isVisibleEditor(node.id) ? node.id : null;
    const children = node.orientation === "horizontal" ? [...node.children].reverse() : node.children;
    for (const child of children) {
        const found = rightmostTopEditorPanel(child, isVisibleEditor);
        if (found !== null) return found;
    }
    return null;
}
