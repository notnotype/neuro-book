/** “写这章”条目的拖动换次序（docs/specs/plot/author-ui.md 输出 35）：手势是 nb-layout 的拖动会话，落点是插在哪一条前面。 */

import {computed, watch} from "vue";
import type {ShallowRef} from "vue";

import {useDragSession} from "@notnotype/nb-layout/vue";

/** `before` 是插在哪一条前面，null 是放到最后；`top` 是插入线相对列表顶边的位置。 */
interface ItemDrop {
    readonly before: string | null;
    readonly top: number;
}

export interface ItemDragOptions {
    readonly list: Readonly<ShallowRef<HTMLElement | null>>;
    readonly order: () => readonly string[];
    readonly movable: () => boolean;
    readonly commit: (beat: string, before: string | null) => void;
}

export function useItemDrag(options: ItemDragOptions) {
    const rowsOf = (root: HTMLElement): readonly HTMLElement[] => [...root.querySelectorAll<HTMLElement>("[data-cheat-beat]")];

    const {session, state} = useDragSession<string, ItemDrop>(options.list, (root) => ({
        scroll: "withdraw",
        autoScroll: {containers: () => [root.closest<HTMLElement>("[data-cheat-scroll]") ?? root]},
        // 行首的节点怎么按都能拖；句子上也能拖起来，但按钮与正在改的那一格是自己的。
        sourceAt: (target) => {
            if (!options.movable() || target.closest("textarea, input, button:not([data-cheat-toggle])") !== null) return null;
            return target.closest(".cir-head")?.closest<HTMLElement>("[data-cheat-beat]")?.dataset["cheatBeat"] ?? null;
        },
        resolve: ({source, top, point}) => {
            if (top === null || !root.contains(top)) return null;
            const rows = rowsOf(root);
            const outer = root.getBoundingClientRect();
            const boxes = rows.map((row) => row.getBoundingClientRect());
            const at = boxes.findIndex((box) => point.y < box.top + box.height / 2);
            const from = rows.findIndex((row) => row.dataset["cheatBeat"] === source);
            const to = at < 0 ? rows.length : at;
            if (from < 0 || to === from || to === from + 1) return null;
            return {before: rows[to]?.dataset["cheatBeat"] ?? null, top: (to === rows.length ? boxes.at(-1)!.bottom : boxes[to]!.top) - outer.top};
        },
        actionKey: (drop) => drop.before ?? "\u0000end",
        commit: (drop, source) => options.commit(source, drop.before),
        onActiveChange: (active) => root.toggleAttribute("data-cheat-dragging", active),
    }));
    // 别处改了次序而指针没动：插入线指着的已经不是那两条之间。
    watch(() => options.order().join("\n"), () => session.value?.invalidate(), {flush: "post"});

    return {dragged: computed(() => state.value?.source ?? null), line: computed(() => state.value?.drop?.top ?? null)};
}
