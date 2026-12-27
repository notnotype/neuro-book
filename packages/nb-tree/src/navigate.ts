/**
 * 树内的导航键（docs/specs/ui/virtual-tree.md 的“按键”）：纯函数，按键加当前状态给出要做的事。只管各种树都一样的那些键：上下、
 * Home、End、翻页、左右（展开收起、跳到上级与第一个下级）、Space、Ctrl（Meta）加 A、开菜单的两个键；Enter、Delete、F2、复制
 * 粘贴这些归宿主（返回 null，宿主接着判）。带 Alt 的键一律不是导航键、返回 null，宿主可以拿去用（资源管理器的 Alt 加上下是上移下移）。
 *
 * `selectOnMove`：方向键同时移动焦点与选择（资源管理器），还是只移焦点、Enter 才打开（设定树、章节目录）。移到一个能聚焦、不能选中的行
 * （“再显示”）时只移焦点。Ctrl（Meta）加方向键总是只移焦点，再用 Space 切换选择；Shift 是范围。
 */

import {isFocusable, isSelectable} from "./rows";
import type {TreeRow} from "./rows";
import {range, selectAll, toggleFocused} from "./selection";
import type {Selection} from "./selection";

export interface TreeKey {
    readonly key: string;
    readonly shift: boolean;
    /** Ctrl，macOS 上是 Meta。 */
    readonly toggle: boolean;
    readonly alt: boolean;
}

export type NavEffect =
    | {readonly kind: "none"}
    | {readonly kind: "select"; readonly selection: Selection}
    | {readonly kind: "expand"; readonly id: string}
    | {readonly kind: "collapse"; readonly id: string}
    | {readonly kind: "menu"; readonly id: string};

export interface NavOptions<R extends TreeRow = TreeRow> {
    readonly selectOnMove: boolean;
    /** 能多选：Shift 范围、Space 切换、Ctrl（Meta）加 A。缺省 true。 */
    readonly multiple?: boolean;
    /** Shift 连选与 Space 切选允许纳入哪些行（如跨卷连选只选章、跳过卷头）；缺省全部 `isSelectable` 行。 */
    readonly rangeRows?: (row: R) => boolean;
    /** Ctrl（Meta）加 A 选入哪些行；缺省同 `rangeRows`（再缺省为全部能选中的行）。 */
    readonly selectAllRows?: (row: R) => boolean;
    /** 不带 Ctrl/Meta 的 Space 是否直接切换选中；缺省 true。设为 false 时无修饰 Space 交回宿主，Ctrl/Meta+Space 切换选中。 */
    readonly plainSpaceToggles?: boolean;
}

const NONE: NavEffect = {kind: "none"};

/** `page` 是一页的行数（视口能放下的行数）。不是导航键时返回 null。 */
export function navigate<R extends TreeRow>(rows: ReadonlyArray<R>, selection: Selection, key: TreeKey, page: number, options: NavOptions<R>): NavEffect | null {
    if (key.alt) return null;
    const multiple = options.multiple ?? true;
    const order = rows.filter(isFocusable);
    const ids = order.map((row) => row.id);
    const focusIndex = selection.focus === null ? -1 : ids.indexOf(selection.focus);
    const focused = focusIndex < 0 ? null : order[focusIndex] ?? null;
    const moveTo = (index: number): NavEffect => {
        if (ids.length === 0) return NONE;
        const row = order[Math.max(0, Math.min(ids.length - 1, index))]!;
        const id = row.id;
        if (key.shift && multiple && (isSelectable(row) || options.rangeRows !== undefined)) {
            return {kind: "select", selection: range(selection, rows, id, key.toggle, options.rangeRows)};
        }
        if (key.toggle || !options.selectOnMove || !isSelectable(row)) return {kind: "select", selection: {...selection, focus: id}};
        return {kind: "select", selection: {selected: [id], focus: id, anchor: id}};
    };
    switch (key.key) {
        case "ArrowDown":
            return moveTo(focusIndex < 0 ? 0 : focusIndex + 1);
        case "ArrowUp":
            return moveTo(focusIndex < 0 ? 0 : focusIndex - 1);
        case "Home":
            return moveTo(0);
        case "End":
            return moveTo(ids.length - 1);
        case "PageDown":
            return moveTo(focusIndex < 0 ? 0 : focusIndex + Math.max(1, page));
        case "PageUp":
            return moveTo(focusIndex < 0 ? 0 : focusIndex - Math.max(1, page));
        case "ArrowRight": {
            if (focused === null) return moveTo(0);
            if (!focused.expandable) return NONE;
            if (!focused.expanded) return {kind: "expand", id: focused.id};
            const next = order[focusIndex + 1];
            return next !== undefined && next.parent === focused.id ? moveTo(focusIndex + 1) : NONE;
        }
        case "ArrowLeft": {
            if (focused === null) return moveTo(0);
            if (focused.expandable && focused.expanded) return {kind: "collapse", id: focused.id};
            return focused.parent !== null && ids.includes(focused.parent) ? moveTo(ids.indexOf(focused.parent)) : NONE;
        }
        case " ":
            if (key.shift || focused === null || !multiple || !isSelectable(focused)) return key.shift ? NONE : null;
            if (options.plainSpaceToggles === false && !key.toggle) return null;
            if (options.rangeRows !== undefined && !options.rangeRows(focused)) return null;
            return {kind: "select", selection: toggleFocused(selection, rows, options.rangeRows)};
        case "F10":
            return key.shift && focused !== null ? {kind: "menu", id: focused.id} : null;
        case "ContextMenu":
            return focused === null ? NONE : {kind: "menu", id: focused.id};
        case "a":
        case "A":
            return key.toggle && !key.shift && multiple
                ? {kind: "select", selection: selectAll(selection, rows, options.selectAllRows ?? options.rangeRows)}
                : null;
        default:
            return null;
    }
}
