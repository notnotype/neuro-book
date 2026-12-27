/**
 * 响应式树选择与多选键盘接线（docs/specs/ui/virtual-tree.md）：封装 `Selection`、`selectedSet`（`O(1)` 查表供大树 `v-memo`
 * 只订阅布尔值）、行 `@click`、右键保留多选、`Escape` 收敛多选、`rows` 刷新修剪以及多源起拖集合推导。
 *
 * 与 `@notnotype/nb-layout/vue` `useDragSession` 的时序约定：
 * - 单选收敛必须绑定在行的 `@click`（`press`）而非 `pointerdown`；
 * - 用户在已多选的某一行上按下并拖过起拖门槛时，`useDragSession` 在起拖期间保持既有 `selectedSet`，并在松手时自动吞掉末尾
 *   `click`（layout-drag.md 输出 9），不会触发 `press` 清空多选；未过门槛的原地单击照常触发 `press` 收敛或激活。
 */

import {computed, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import {navigate} from "../navigate";
import type {NavEffect, TreeKey} from "../navigate";
import {isFocusable, isSelectable} from "../rows";
import type {TreeRow} from "../rows";
import {click, contextSelect, EMPTY_SELECTION, prune, resolveDragSources} from "../selection";
import type {Modifiers, ResolveDragSourcesOptions, Selection} from "../selection";

export interface UseTreeSelectionOptions<R extends TreeRow = TreeRow> {
    readonly rows: () => ReadonlyArray<R>;
    /** 是否允许多选；默认 true。 */
    readonly multiple?: () => boolean;
    /**
     * 无修饰键单击时是否把该行直接写入 `selected`：
     * - `true`（默认）：普通单击单选该行；
     * - `false`（“当前打开项”与“目录多选集”正交的树，如章节目录）：普通单击清空多选集并交宿主激活，仅修饰键操作写入 `selected`。
     */
    readonly selectOnPlainClick?: boolean;
    /** 方向键移动焦点时是否同步改选择；缺省同 `selectOnPlainClick ?? true`。 */
    readonly selectOnMove?: boolean;
    /** 无修饰键 Space 是否切换选中；缺省同 `selectOnPlainClick ?? true`。为 false 时无修饰 Space 交回宿主，`Ctrl/Meta+Space` 切选。 */
    readonly plainSpaceToggles?: boolean;
    /** 允许进入 `selected` 的行过滤谓词（例如跨卷连选只选章、跳过卷头）。 */
    readonly selectableRow?: (row: R) => boolean;
    /** `Ctrl/Meta+A` 全选时的行过滤谓词；缺省同 `selectableRow`。 */
    readonly selectAllRow?: (row: R) => boolean;
    /** 已离开可见行的 `id` 的上级（供 `prune` 回退焦点）；缺省从变化前的行里查 `parent`。 */
    readonly parentOf?: (id: string, previous: ReadonlyArray<R>) => string | null;
    /** 尚未读出但应继续保留的 `id`。 */
    readonly pending?: (id: string) => boolean;
}

export type TreeSelectionKeyEffect = NavEffect | {readonly kind: "escape-cleared"};

export interface TreeSelectionHandle<R extends TreeRow = TreeRow> {
    readonly selection: ShallowRef<Selection>;
    readonly selectedSet: ComputedRef<ReadonlySet<string>>;
    readonly focus: ComputedRef<string | null>;
    setFocus(id: string | null, options?: {readonly syncAnchorWhenEmpty?: boolean}): void;
    setSelected(ids: ReadonlyArray<string>, focusId?: string | null): void;
    clearSelection(): boolean;
    press(id: string, modifiers: Modifiers): "select" | "activate" | "none";
    context(id: string): void;
    handleKey(key: TreeKey, page: number): TreeSelectionKeyEffect | null;
    dragSources(pressedId: string, options?: ResolveDragSourcesOptions<R>): string[];
}

export function modifiersOf(event: {readonly ctrlKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean}): Modifiers {
    return {toggle: event.ctrlKey || event.metaKey, range: event.shiftKey};
}

function sameSelection(a: Selection, b: Selection): boolean {
    return a.focus === b.focus
        && a.anchor === b.anchor
        && a.selected.length === b.selected.length
        && a.selected.every((item, index) => item === b.selected[index]);
}

export function useTreeSelection<R extends TreeRow = TreeRow>(options: UseTreeSelectionOptions<R>): TreeSelectionHandle<R> {
    const selectOnPlainClick = options.selectOnPlainClick ?? true;
    const selectOnMove = options.selectOnMove ?? selectOnPlainClick;
    const plainSpaceToggles = options.plainSpaceToggles ?? selectOnPlainClick;

    const selection = shallowRef<Selection>(EMPTY_SELECTION);
    const selectedSet = computed<ReadonlySet<string>>(() => new Set(selection.value.selected));
    const focus = computed<string | null>(() => selection.value.focus);

    const eligibleRow = (row: R | undefined): boolean =>
        row !== undefined && isSelectable(row) && (options.selectableRow?.(row) ?? true);

    const setState = (next: Selection): void => {
        if (!sameSelection(selection.value, next)) selection.value = next;
    };

    watch(options.rows, (next, previous) => {
        const current = selection.value;
        if (current.focus === null && current.selected.length === 0 && current.anchor === null) return;
        const parentById = new Map(previous.map((row) => [row.id, row.parent]));
        const parentLookup = (id: string): string | null =>
            options.parentOf !== undefined ? options.parentOf(id, previous) : parentById.get(id) ?? null;
        let pruned = prune(current, next, previous, parentLookup, options.pending);
        if (options.selectableRow !== undefined) {
            const allowed = new Set(next.filter((row) => eligibleRow(row)).map((row) => row.id));
            const keep = (id: string): boolean => allowed.has(id) || (options.pending?.(id) ?? false);
            const selected = pruned.selected.filter(keep);
            const anchor = pruned.anchor !== null && keep(pruned.anchor) ? pruned.anchor : null;
            pruned = {selected, focus: pruned.focus, anchor};
        }
        if (!selectOnPlainClick && pruned.selected.length === 0 && pruned.anchor === null && pruned.focus !== null) {
            const focusedRow = next.find((row) => row.id === pruned.focus);
            if (eligibleRow(focusedRow)) pruned = {...pruned, anchor: pruned.focus};
        }
        setState(pruned);
    });

    function setFocus(id: string | null, opts?: {readonly syncAnchorWhenEmpty?: boolean}): void {
        const current = selection.value;
        if (opts?.syncAnchorWhenEmpty === true && current.selected.length === 0) {
            const row = id === null ? undefined : options.rows().find((candidate) => candidate.id === id);
            setState({selected: [], focus: id, anchor: eligibleRow(row) ? id : current.anchor});
            return;
        }
        setState({...current, focus: id});
    }

    function setSelected(ids: ReadonlyArray<string>, focusId?: string | null): void {
        const rows = options.rows();
        const allowed = new Set(rows.filter((row) => eligibleRow(row)).map((row) => row.id));
        const selected = ids.filter((id) => allowed.has(id));
        const nextFocus = focusId === undefined ? selection.value.focus : focusId;
        const anchor = selected[0] ?? (nextFocus !== null && allowed.has(nextFocus) ? nextFocus : null);
        setState({selected, focus: nextFocus, anchor});
    }

    function clearSelection(): boolean {
        const current = selection.value;
        if (!selectOnPlainClick) {
            if (current.selected.length === 0) return false;
            const row = current.focus === null ? undefined : options.rows().find((candidate) => candidate.id === current.focus);
            setState({selected: [], focus: current.focus, anchor: eligibleRow(row) ? current.focus : null});
            return true;
        }
        const keep = current.focus !== null && eligibleRow(options.rows().find((row) => row.id === current.focus)) ? [current.focus] : [];
        if (current.selected.length <= 1 && (current.selected.length === 0 || (keep.length === 1 && current.selected[0] === keep[0]))) {
            return false;
        }
        setState({selected: keep, focus: current.focus, anchor: keep[0] ?? null});
        return true;
    }

    function press(id: string, modifiers: Modifiers): "select" | "activate" | "none" {
        const rows = options.rows();
        const row = rows.find((candidate) => candidate.id === id);
        if (row === undefined || !isFocusable(row)) return "none";
        const multi = options.multiple?.() ?? true;
        const effective: Modifiers = multi ? modifiers : {toggle: false, range: false};
        const eligible = eligibleRow(row);
        if (!selectOnPlainClick) {
            if (!eligible) {
                setState({...selection.value, focus: id});
                return "activate";
            }
            if (!effective.toggle && !effective.range) {
                setState({selected: [], focus: id, anchor: id});
                return "activate";
            }
            setState(click(selection.value, rows, id, effective, options.selectableRow));
            return "select";
        }
        if (!eligible) {
            setState({...selection.value, focus: id});
            return "activate";
        }
        setState(click(selection.value, rows, id, effective, options.selectableRow));
        return effective.toggle || effective.range ? "select" : "activate";
    }

    function context(id: string): void {
        const rows = options.rows();
        const row = rows.find((candidate) => candidate.id === id);
        if (row === undefined || !isFocusable(row)) return;
        if (selectedSet.value.has(id)) {
            setState({...selection.value, focus: id});
            return;
        }
        if (!selectOnPlainClick) {
            setState({selected: [], focus: id, anchor: eligibleRow(row) ? id : null});
            return;
        }
        if (eligibleRow(row)) setState(contextSelect(selection.value, id));
        else setState({...selection.value, focus: id});
    }

    function handleKey(key: TreeKey, page: number): TreeSelectionKeyEffect | null {
        if (key.key === "Escape" && !key.shift && !key.toggle && !key.alt) {
            return clearSelection() ? {kind: "escape-cleared"} : null;
        }
        const rows = options.rows();
        const effect = navigate(rows, selection.value, key, page, {
            selectOnMove,
            multiple: options.multiple?.() ?? true,
            rangeRows: options.selectableRow,
            selectAllRows: options.selectAllRow ?? options.selectableRow,
            plainSpaceToggles,
        });
        if (effect?.kind === "select") {
            let next = effect.selection;
            if (!selectOnPlainClick && next.selected.length === 0 && !key.toggle && !key.shift && next.focus !== null) {
                const focusedRow = rows.find((row) => row.id === next.focus);
                if (eligibleRow(focusedRow)) next = {...next, anchor: next.focus};
            }
            setState(next);
            return {kind: "select", selection: next};
        }
        return effect;
    }

    function dragSources(pressedId: string, dragOptions?: ResolveDragSourcesOptions<R>): string[] {
        return resolveDragSources(selection.value, options.rows(), pressedId, dragOptions);
    }

    return {
        selection,
        selectedSet,
        focus,
        setFocus,
        setSelected,
        clearSelection,
        press,
        context,
        handleKey,
        dragSources,
    };
}
