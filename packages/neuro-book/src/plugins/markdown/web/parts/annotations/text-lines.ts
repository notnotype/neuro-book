/** 量正文里一截字占的几行。小卡片与行下的小字都照它摆。 */

import type {Editor} from "@tiptap/core";

import type {Box} from "./card-place";

export const union = (rects: ReadonlyArray<Box>): Box => ({top: Math.min(...rects.map(({top}) => top)), bottom: Math.max(...rects.map(({bottom}) => bottom)), left: Math.min(...rects.map(({left}) => left)), right: Math.max(...rects.map(({right}) => right))});

/** 这个位置所在的那一段。 */
export function blockAt(editor: Editor, pos: number): Node {
    const at = editor.state.doc.resolve(pos);
    return (at.depth === 0 ? null : editor.view.nodeDOM(at.before())) ?? editor.view.dom;
}

/** 一个词占的那几行，从上到下，视口坐标。只算正文字，不算注音的读音。 */
export function linesOf(editor: Editor, from: number, to: number): Box[] {
    const start = editor.view.domAtPos(from, 1);
    const end = editor.view.domAtPos(to, -1);
    const whole = document.createRange();
    whole.setStart(start.node, start.offset);
    whole.setEnd(end.node, end.offset);
    const lines: Box[] = [];
    const walker = document.createTreeWalker(blockAt(editor, from), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (!whole.intersectsNode(node) || node.parentElement?.closest(".nb-ruby-text") != null) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (node === start.node) range.setStart(node, start.offset);
        if (node === end.node) range.setEnd(node, end.offset);
        for (const rect of [...range.getClientRects()].filter(({width, height}) => width > 0 && height > 0)) {
            const near = lines.findIndex((line) => rect.top < line.bottom && rect.bottom > line.top);
            // 交出普通对象：`DOMRect` 的坐标不是自有属性，用的人 `{...line}` 复制会全丢。
            if (near === -1) lines.push(union([rect]));
            else lines[near] = union([lines[near]!, rect]);
        }
    }
    return lines.sort((a, b) => a.top - b.top);
}
