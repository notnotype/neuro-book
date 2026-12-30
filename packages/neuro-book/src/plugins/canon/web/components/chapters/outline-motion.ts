/**
 * 目录次序变了以后，还在的行从原来的位置滑到新位置：先记下变化之前各行的位置，画好以后倒着放。行在不同的卷之间挪时元素会重建，
 * 按行 id 认，不靠 `TransitionGroup`（它只管同一层）。只在行的次序或归属变了时量：量位置要先强制算一遍样式与排版，切场景、切模式时外层会换一个
 * 内容相同的新目录，每次都量会在别的东西改到一半时多算一轮整页样式。所以换读数、重读一遍都不量、也不动画。
 */

import {computed, watch} from "vue";
import type {ShallowRef} from "vue";

import {nodeId} from "./chapters-outline";
import type {OutlineNode} from "./chapters-outline";

/** 主题的一档时长（毫秒）；系统减少动态效果时 `--motion-move` 是 0。没有布局的环境读不到，当 0。 */
function moveMs(element: HTMLElement): number {
    const token = getComputedStyle(element).getPropertyValue("--motion-move").trim();
    const value = Number.parseFloat(token);
    return value > 0 ? value * (/[^m]s$/u.test(token) ? 1000 : 1) : 0;
}

/** 目录里位移动画的时长与曲线；减少动态效果时时长是 0。 */
export function motionOf(element: HTMLElement): {readonly duration: number; readonly easing: string} {
    return {duration: moveMs(element), easing: getComputedStyle(element).getPropertyValue("--ease-layout").trim() || "ease"};
}

/** 行的次序与归属：卷写成 `键(里面的)`，章写它的行 id。 */
const shapeOf = (nodes: readonly OutlineNode[]): string =>
    nodes.map((node) => (node.kind === "chapter" ? nodeId(node) : `${nodeId(node)}(${shapeOf(node.children)})`)).join(",");

export function slideRows(scroller: ShallowRef<HTMLElement | null>, outline: () => readonly OutlineNode[]): void {
    const shape = computed(() => shapeOf(outline()));
    let before = new Map<string, number>();
    const tops = (root: HTMLElement): Array<readonly [HTMLElement, string, number]> =>
        [...root.querySelectorAll<HTMLElement>("[data-tree-id]")].map((row) => [row, row.dataset["treeId"]!, row.getBoundingClientRect().top + root.scrollTop]);
    watch(shape, () => {
        const root = scroller.value;
        before = new Map(root === null || moveMs(root) === 0 ? [] : tops(root).map(([, id, top]) => [id, top]));
    }, {flush: "pre"});
    watch(shape, () => {
        const root = scroller.value;
        if (root === null || before.size === 0) return;
        const motion = motionOf(root);
        for (const [row, id, top] of tops(root)) {
            const from = before.get(id);
            if (from === undefined || Math.abs(from - top) < 1) continue;
            row.animate([{transform: `translateY(${String(from - top)}px)`}, {transform: "none"}], motion);
        }
        before = new Map();
    }, {flush: "post"});
}
