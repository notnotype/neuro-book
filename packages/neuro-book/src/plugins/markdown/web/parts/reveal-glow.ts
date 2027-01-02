/**
 * 跳到原文时的一次柔光（docs/specs/workbench/editor.md 输出 81 的 `glow`）：按行算出要亮的几块，画在稿纸上单独的一层。
 *
 * 不用正文里的装饰：装饰会被名字底色、批注这些标记切成几段，各段的高低与底色又不同，看上去是裂开的几个框。
 */

import type {Editor} from "@tiptap/core";

export interface GlowBox {
    readonly top: number;
    readonly left: number;
    readonly width: number;
    readonly height: number;
}

type Edges = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

/** 同一行的几段并成一块；两段竖着重叠过半就算同一行（标记与注音的框比字高一点）。 */
export function lineBoxes(rects: Iterable<Edges>): readonly Edges[] {
    const lines: Array<{top: number; bottom: number; left: number; right: number}> = [];
    for (const {top, bottom, left, right} of rects) {
        if (right - left < 1 || bottom - top < 1) continue;
        const line = lines.find((item) => Math.min(item.bottom, bottom) - Math.max(item.top, top) > Math.min(item.bottom - item.top, bottom - top) / 2);
        if (line === undefined) {
            lines.push({top, bottom, left, right});
            continue;
        }
        line.top = Math.min(line.top, top);
        line.bottom = Math.max(line.bottom, bottom);
        line.left = Math.min(line.left, left);
        line.right = Math.max(line.right, right);
    }
    return lines;
}

/** `from`–`to` 这段正文每行一块，坐标相对 `origin` 的左上角（与画它的那一层在同一处）；视图没有排版时是空的。 */
export function glowBoxes(editor: Editor, from: number, to: number, origin: HTMLElement): readonly GlowBox[] {
    const start = editor.view.domAtPos(from, 1);
    const end = editor.view.domAtPos(to, -1);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const base = origin.getBoundingClientRect();
    return lineBoxes(range.getClientRects()).map(({top, bottom, left, right}) => ({top: top - base.top, left: left - base.left, width: right - left, height: bottom - top}));
}
