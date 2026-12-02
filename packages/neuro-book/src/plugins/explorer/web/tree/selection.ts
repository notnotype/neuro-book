/**
 * 资源管理器自己的选择规则（docs/specs/workbench/files-explorer.md 的“基础文件操作”）：选择、焦点与锚点的通用部分（单击、范围、
 * 右键、全选、可见行变了）在共用树核心（`@notnotype/nb-tree`），这里只有按资源地址才有的：改名与删除时跟着地址走。
 */

import type {Selection} from "@notnotype/nb-tree";

import {isWithin, rebase} from "./address";
import type {PathChanges} from "./model";

/**
 * 改名与删除事件：选择、焦点与锚点跟着改写到新地址，被删除的从选择与锚点里移除。被删除的焦点保留原地址：行消失后
 * `prune` 据它找最近的存活祖先，清成 null 就没有地址可找了。
 */
export function followPaths(state: Selection, changes: PathChanges): Selection {
    const removed = (id: string): boolean => changes.removed.some((prefix) => isWithin(id, prefix));
    const map = (id: string | null): string | null => {
        if (id === null || removed(id)) return null;
        return changes.moves.reduce((current, move) => rebase(current, move.from, move.to), id);
    };
    const selected = state.selected.map(map).filter((id): id is string => id !== null);
    const focus = state.focus !== null && removed(state.focus) ? state.focus : map(state.focus);
    return {selected: [...new Set(selected)], focus, anchor: map(state.anchor)};
}
