/**
 * 章节目录的拖动排序（`ChaptersView.md` 的“改动”）：手势是 nb-layout 的拖动会话（`drag-session.md`），落点由 `dropOn` 算，这里管
 * 反馈的几何、停留展开与播报。目录的行高不一样，插入线按落点那一项此刻的盒子量，不按行号算。
 */

import {computed, onBeforeUnmount, shallowRef, watch} from "vue";
import type {ShallowRef} from "vue";

import {useDragSession} from "@notnotype/nb-layout/vue";

import {dropKey, dropOn} from "./chapters-edit";
import type {OutlineDrop} from "./chapters-edit";
import type {OutlineNode} from "./chapters-outline";

export interface OutlineDragOptions {
    readonly scroller: ShallowRef<HTMLElement | null>;
    readonly outline: () => readonly OutlineNode[];
    /** 此刻能不能拖。 */
    readonly movable: () => boolean;
    /** 按在一行上时推导本次拖动的有序源行 id 列表（单卷、单章或多选章）。 */
    readonly sourcesOf: (pressedId: string) => readonly string[];
    readonly collapsed: (key: string) => boolean;
    readonly expand: (key: string) => void;
    readonly commit: (drop: OutlineDrop, sources: readonly string[]) => void;
    readonly onCancel?: (info: {readonly sources: readonly string[]; readonly point: {readonly x: number; readonly y: number}}) => void;
}

/** 反馈的几何，相对滚动内容的左上角：滚动时会话先撤下落点，不会用到过期的位置。 */
interface Marked {
    readonly drop: OutlineDrop;
    readonly band: {readonly top: number; readonly height: number} | null;
    readonly line: {readonly top: number; readonly left: number} | null;
}

/** 同资源管理器与设定树：停在收起的卷上这么久就展开它。 */
const EXPAND_HOVER_MS = 600;

/** 线端的圆（8px）在线的左边、上下各多 3px：线离滚动视口的顶边、左边至少这么远。 */
const LINE_INSET = {top: 4, left: 8};

export function useOutlineDrag(options: OutlineDragOptions) {
    const rowUnder = (root: HTMLElement, top: Element | null): HTMLElement | null => {
        const row = top?.closest<HTMLElement>("[data-tree-id]") ?? null;
        return row !== null && root.contains(row) ? row : null;
    };
    const blockOf = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-outline-node="${CSS.escape(id)}"]`);

    function resolve(root: HTMLElement, sources: readonly string[], top: Element | null, y: number): Marked | null {
        if (top === null || !root.contains(top)) return null;
        const row = rowUnder(root, top);
        // 只有最后一项之下才是空白；卷与卷之间的缝、行两侧的留白没有落点，免得闪到末尾去。
        if (row === null && y < root.querySelector("[data-outline-rows]")!.getBoundingClientRect().bottom) return null;
        const drop = dropOn(options.outline(), sources, row?.dataset["treeId"] ?? null, (id) => {
            const box = blockOf(root, id)?.getBoundingClientRect();
            return box !== undefined && y < box.top + box.height / 2;
        });
        const block = drop === null ? null : blockOf(root, drop.target);
        if (drop === null || block === null) return null;
        const outer = root.getBoundingClientRect();
        const box = block.getBoundingClientRect();
        const topIn = box.top - outer.top + root.scrollTop;
        if (drop.how === "into") return {drop, band: {top: topIn, height: box.height}, line: null};
        // 线的左端对着这一项的内容起点，看得出落在哪一层。
        const head = block.querySelector<HTMLElement>("[data-tree-id]")!;
        const left = head.getBoundingClientRect().left - outer.left + Number.parseFloat(getComputedStyle(head).paddingLeft || "0");
        // 目录在自己里面滚，超出的裁掉：顶上与左边给线端的圆留出位置。
        return {drop, band: null, line: {top: Math.max(LINE_INSET.top, topIn + (drop.how === "before" ? 0 : box.height)), left: Math.max(LINE_INSET.left, left)}};
    }

    const {session, state} = useDragSession<readonly string[], Marked>(options.scroller, (root) => ({
        scroll: "withdraw",
        autoScroll: {containers: () => [root]},
        sourceAt: (target) => {
            if (!options.movable() || target.closest("input, button") !== null) return null;
            const id = rowUnder(root, target)?.dataset["treeId"] ?? null;
            if (id === null) return null;
            const sources = options.sourcesOf(id);
            return sources.length === 0 ? null : sources;
        },
        resolve: ({source, top, point}) => resolve(root, source, top, point.y),
        actionKey: (marked) => dropKey(marked.drop),
        commit: (marked, sources) => options.commit(marked.drop, sources),
        onEnd: (end, last) => {
            if (end.kind === "committed") return;
            if (end.kind === "no-action" || end.reason !== "disposed") {
                options.onCancel?.({sources: last.source, point: last.point});
            }
        },
        onActiveChange: (active) => root.toggleAttribute("data-outline-dragging", active),
    }));

    const dragged = computed<readonly string[]>(() => state.value?.source ?? []);
    const draggedSet = computed<ReadonlySet<string>>(() => new Set(dragged.value));
    const mark = computed(() => state.value?.drop ?? null);
    const point = computed(() => state.value?.point ?? null);

    // 目录变了（别处改了活页夹）而指针没动：指针下已经不是显示的那一行。
    watch(options.outline, () => session.value?.invalidate(), {flush: "post"});

    const waiting = computed(() => {
        const drop = mark.value?.drop;
        return drop?.how === "into" && options.collapsed(drop.target) ? drop.target : null;
    });
    const timer = shallowRef<ReturnType<typeof setTimeout> | null>(null);
    const stop = (): void => {
        if (timer.value !== null) clearTimeout(timer.value);
        timer.value = null;
    };
    watch(waiting, (key) => {
        stop();
        if (key !== null) timer.value = setTimeout(() => options.expand(key), EXPAND_HOVER_MS);
    });
    onBeforeUnmount(stop);

    return {dragged, draggedSet, mark, point};
}
