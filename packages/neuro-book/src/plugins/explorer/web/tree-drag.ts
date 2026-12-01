/**
 * 资源管理器拖动的树外落点（docs/specs/workbench/files-explorer.md 的“拖动”）：树里的一行与行以外的空白由共用树判
 * （`@notnotype/nb-tree` 的 `VirtualTree`），这里只认指针不在树里时的两类：树外能收引用的地方（Agent 对话的输入框，经
 * `WORKBENCH_REFERENCE_DROP` 先问）与工作台给的落点（经外壳登记的 `WORKBENCH_FILE_DROP` 问，docs/specs/ui/workbench-layout.md
 * 输出 39）。
 *
 * 树里的按下不进外壳的拖动会话：外壳只认视图标题与标签上的拖动源标记。
 */

import {dropTargetAt} from "@notnotype/nb-layout/vue";

import {WORKBENCH_FILE_DROP, WORKBENCH_REFERENCE_DROP} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchFileDrop, WorkbenchFileDropHost, WorkbenchReferenceDropHost} from "nbook/plugins/workbench/shared/contracts";

/** 树外的落点：工作台给的落点，或收引用的地方。 */
export type OutsideTarget =
    | {readonly kind: "editor"; readonly host: WorkbenchFileDropHost; readonly drop: WorkbenchFileDrop}
    | {readonly kind: "reference"; readonly host: WorkbenchReferenceDropHost; readonly label: string};

/**
 * 指针不在树里时的落点。`top` 是指针处最上层的业务元素（会话给的，被菜单或对话框挡住时不是树也不是外壳；窗口外是 null）；
 * `root` 是树的滚动元素。还在树所在的那块面板里（树上下的横条、面板头、滚动条）时没有落点：往树的下边缘自动滚动时过冲，
 * 指针就在这里，不能因此开窗。
 */
export function resolveOutsideTarget(root: HTMLElement, top: Element | null, point: {readonly x: number; readonly y: number}): OutsideTarget | null {
    if (top !== null) {
        const leaf = root.closest("[data-content-leaf]")?.getAttribute("data-content-leaf");
        if (leaf != null) {
            const id = CSS.escape(leaf);
            if (top.closest(`[data-content-leaf="${id}"], [data-leaf="${id}"]`) !== null) return null;
        }
    }
    // 引用落点在外壳里面，离指针更近：先问它；指针不在它收引用的地方时照旧问外壳。
    const reference = top === null ? null : dropTargetAt(top, WORKBENCH_REFERENCE_DROP);
    const label = top === null || reference === null ? null : reference.data.label(top);
    if (reference !== null && label !== null) return {kind: "reference", host: reference.data, label};
    // 窗口外没有元素：从树自己往上找外壳。
    const host = dropTargetAt(top ?? root, WORKBENCH_FILE_DROP);
    if (host === null) return null;
    const drop = host.data.resolve(point, top);
    return drop === null ? null : {kind: "editor", host: host.data, drop};
}
