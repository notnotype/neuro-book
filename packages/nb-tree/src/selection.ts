/**
 * 选择与焦点（docs/specs/ui/virtual-tree.md 的“选择与焦点”）：纯函数，输入当前可见行与旧状态，给出新状态。选择是行 id 的有序
 * 集合；焦点是键盘位置；锚点是 Shift 范围选择的起点。范围、全选只算能选中的行（`isSelectable`）。
 */

import {isFocusable, isSelectable} from "./rows";
import type {TreeRow} from "./rows";

export interface Selection {
    readonly selected: ReadonlyArray<string>;
    readonly focus: string | null;
    readonly anchor: string | null;
}

export const EMPTY_SELECTION: Selection = {selected: [], focus: null, anchor: null};

export interface Modifiers {
    /** Ctrl，macOS 上是 Meta。 */
    readonly toggle: boolean;
    readonly range: boolean;
}

/** 单击：带 Shift 是范围，带 Ctrl（Meta）是加减一项，都不带是只选它。`filter` 可限制能进入选择集的行（如跳过卷头）。 */
export function click<R extends TreeRow>(
    state: Selection,
    rows: ReadonlyArray<R>,
    id: string,
    modifiers: Modifiers,
    filter: (row: R) => boolean = () => true,
): Selection {
    if (modifiers.range) return range(state, rows, id, modifiers.toggle, filter);
    const row = rows.find((candidate) => candidate.id === id);
    if (row !== undefined && (!isSelectable(row) || !filter(row))) {
        return {...state, focus: id};
    }
    if (modifiers.toggle) {
        const selected = state.selected.includes(id) ? state.selected.filter((item) => item !== id) : [...state.selected, id];
        return {selected, focus: id, anchor: id};
    }
    return {selected: [id], focus: id, anchor: id};
}

/** 锚点到 `id` 的可见范围；`extend` 时并入已有选择，`filter` 可在跨分组连选时跳过卷头等非目标行。 */
export function range<R extends TreeRow>(
    state: Selection,
    rows: ReadonlyArray<R>,
    id: string,
    extend: boolean,
    filter: (row: R) => boolean = () => true,
): Selection {
    const eligible = (row: R): boolean => isSelectable(row) && filter(row);
    const toIndex = rows.findIndex((row) => row.id === id);
    if (toIndex < 0) return {selected: [id], focus: id, anchor: id};
    const findAnchor = (candidate: string | null): number =>
        candidate === null ? -1 : rows.findIndex((row) => row.id === candidate && eligible(row));
    const anchorIndex = state.anchor !== null ? findAnchor(state.anchor) : findAnchor(state.focus);
    if (anchorIndex < 0) {
        const target = rows[toIndex]!;
        if (!eligible(target)) return {...state, focus: id};
        const selected = extend ? (state.selected.includes(id) ? state.selected : [...state.selected, id]) : [id];
        return {selected, focus: id, anchor: id};
    }
    const anchor = rows[anchorIndex]!.id;
    const lo = Math.min(anchorIndex, toIndex);
    const hi = Math.max(anchorIndex, toIndex);
    const span = rows.slice(lo, hi + 1).filter(eligible).map((row) => row.id);
    const selected = extend ? [...state.selected, ...span.filter((item) => !state.selected.includes(item))] : span;
    return {selected, focus: id, anchor};
}

/** 右键：已选行保留整个选择，未选行先单选它。 */
export function contextSelect(state: Selection, id: string): Selection {
    return state.selected.includes(id) ? {...state, focus: id} : {selected: [id], focus: id, anchor: id};
}

/** 全选：能选中的行里 `include` 认的那些（缺省全部）。 */
export function selectAll<R extends TreeRow>(state: Selection, rows: ReadonlyArray<R>, include: (row: R) => boolean = () => true): Selection {
    return {...state, selected: rows.filter((row) => isSelectable(row) && include(row)).map((row) => row.id)};
}

export function toggleFocused<R extends TreeRow>(
    state: Selection,
    rows?: ReadonlyArray<R>,
    filter: (row: R) => boolean = () => true,
): Selection {
    if (state.focus === null) return state;
    if (rows !== undefined) {
        const focused = rows.find((row) => row.id === state.focus);
        if (focused !== undefined && (!isSelectable(focused) || !filter(focused))) return state;
    }
    const has = state.selected.includes(state.focus);
    return {...state, selected: has ? state.selected.filter((item) => item !== state.focus) : [...state.selected, state.focus], anchor: state.focus};
}

export interface ResolveDragSourcesOptions<R extends TreeRow = TreeRow> {
    /** 单行是否允许起拖；任一候选行不满足时返回空数组。 */
    readonly canDrag?: (row: R) => boolean;
    /** 整组候选是否同构合法（例如禁止混选不同种类）；不满足时返回空数组。 */
    readonly validate?: (chosen: ReadonlyArray<R>) => boolean;
    /** 父与子孙同在选中集时只保留最外层祖先；默认 false。 */
    readonly outermost?: boolean;
}

/**
 * 起拖源集合推导：按在已选行上时按 `rows` 的可见阅读次序返回全部已选行（不因倒序点选乱序），按在未选行上时单拖该行。
 * `pressedId` 不在可见行里或校验不通过时返回空数组。
 */
export function resolveDragSources<R extends TreeRow>(
    selection: Selection,
    rows: ReadonlyArray<R>,
    pressedId: string,
    options: ResolveDragSourcesOptions<R> = {},
): string[] {
    const pressed = rows.find((row) => row.id === pressedId);
    if (pressed === undefined) return [];
    const selectedSet = new Set(selection.selected);
    const chosenBase: R[] = selectedSet.has(pressedId) ? rows.filter((row) => selectedSet.has(row.id)) : [pressed];
    if (chosenBase.length === 0) return [];
    if (options.canDrag !== undefined && chosenBase.some((row) => !options.canDrag!(row))) return [];
    if (options.validate !== undefined && !options.validate(chosenBase)) return [];
    if (options.outermost !== true || chosenBase.length <= 1) {
        return chosenBase.map((row) => row.id);
    }
    const chosenIds = new Set(chosenBase.map((row) => row.id));
    const parentById = new Map(rows.map((row) => [row.id, row.parent]));
    return chosenBase
        .filter((row) => {
            for (let parent = row.parent; parent !== null; parent = parentById.get(parent) ?? null) {
                if (chosenIds.has(parent)) return false;
            }
            return true;
        })
        .map((row) => row.id);
}

/**
 * 可见行变了（刷新、折叠、隐藏）：不在可见行里的从选择中去掉；焦点行不在了时回到最近的仍可见的上级（`parentOf` 给出一个
 * 已经不在行里的 id 的上级），没有上级时回到原位置附近的可见行（`previous` 是变化前的行）。`pending` 判断一个 id 是不是
 * 还没读出来（上级都展开、但还在读）：这样的 id 不算不在了。
 */
export function prune(state: Selection, rows: ReadonlyArray<TreeRow>, previous: ReadonlyArray<TreeRow>, parentOf: (id: string) => string | null, pending: (id: string) => boolean = () => false): Selection {
    // 选择与锚点按“能选中”留，焦点按“能聚焦”留：焦点可以停在“再显示”这类能聚焦、不能选中的行上，刷新不把它挪走。
    const selectable = new Set(rows.filter(isSelectable).map((row) => row.id));
    const focusable = new Set(rows.filter(isFocusable).map((row) => row.id));
    const keptSelected = (id: string): boolean => selectable.has(id) || pending(id);
    const selected = state.selected.filter(keptSelected);
    const anchor = state.anchor !== null && keptSelected(state.anchor) ? state.anchor : null;
    if (state.focus === null || focusable.has(state.focus) || pending(state.focus)) return {selected, focus: state.focus, anchor};
    let ancestor = parentOf(state.focus);
    while (ancestor !== null && !focusable.has(ancestor)) ancestor = parentOf(ancestor);
    if (ancestor !== null) return {selected, focus: ancestor, anchor};
    const before = previous.filter(isFocusable).map((row) => row.id);
    const at = before.indexOf(state.focus);
    const near = [...before.slice(at + 1), ...before.slice(0, Math.max(at, 0)).reverse()].find((id) => focusable.has(id)) ?? null;
    return {selected, focus: near, anchor};
}
