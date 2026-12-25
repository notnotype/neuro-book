/**
 * 目录次序变了以后，还在的行从原来的位置滑到新位置：先记下变化之前各行的位置，画好以后倒着放。行在不同的卷之间挪时元素会重建，
 * 按行 id 认，不靠 `TransitionGroup`（它只管同一层）。位置没变的行不动，所以换读数、重读一遍都不会引起动画。
 */

import {watch} from "vue";
import type {ShallowRef} from "vue";

/** 主题的一档时长（毫秒）；系统减少动态效果时 `--motion-move` 是 0。没有布局的环境读不到，当 0。 */
function moveMs(element: HTMLElement): number {
    const token = getComputedStyle(element).getPropertyValue("--motion-move").trim();
    const value = Number.parseFloat(token);
    return value > 0 ? value * (/[^m]s$/u.test(token) ? 1000 : 1) : 0;
}

export function slideRows(scroller: ShallowRef<HTMLElement | null>, outline: () => unknown): void {
    let before = new Map<string, number>();
    const tops = (root: HTMLElement): Array<readonly [HTMLElement, string, number]> =>
        [...root.querySelectorAll<HTMLElement>("[data-tree-id]")].map((row) => [row, row.dataset["treeId"]!, row.getBoundingClientRect().top + root.scrollTop]);
    watch(outline, () => {
        const root = scroller.value;
        before = new Map(root === null || moveMs(root) === 0 ? [] : tops(root).map(([, id, top]) => [id, top]));
    }, {flush: "pre"});
    watch(outline, () => {
        const root = scroller.value;
        if (root === null || before.size === 0) return;
        const duration = moveMs(root);
        const easing = getComputedStyle(root).getPropertyValue("--ease-layout").trim() || "ease";
        for (const [row, id, top] of tops(root)) {
            const from = before.get(id);
            if (from === undefined || Math.abs(from - top) < 1) continue;
            row.animate([{transform: `translateY(${String(from - top)}px)`}, {transform: "none"}], {duration, easing});
        }
        before = new Map();
    }, {flush: "post"});
}
