/**
 * 浮层的虚拟锚点：把编辑器里的位置（选区、某个位置、批注所在行、块的顶边）换成每帧重读的矩形，交给 `AnchoredPopover` 与
 * `SuggestionMenu`。窄屏下底部的工具条与软键盘盖在稿面滚动容器上面，锚点也可能滚出容器：这两件事组件的 `collisionBoundary`
 * 管不到（它只挪浮层，不挪锚点，边界元素也扣不掉盖住的那一截），所以在这里把锚点矩形夹进安全区（`clampRectToCompactSafeArea`）。
 * 左右夹进容器交给 `collisionBoundary`（`compactBoundary`）。
 *
 * 底部要让出的高度（`readBottomReserve`）每次量矩形时现读，不在创建锚点时按值捕获：软键盘常在卡片打开、输入框取得焦点之后才弹出，
 * 这时高度才变大，锚点要跟着更新。
 */

import {posToDOMRect} from "@tiptap/core";
import type {Editor} from "@tiptap/core";

export interface VirtualAnchor {
    getBoundingClientRect: () => DOMRect;
    contextElement?: Element;
}

/** 容器不超过这个宽度算窄屏：浮层水平居中、竖直方向避开底部。与外壳的手机断点（容器 720 像素，Spec 输出 26f）一致。 */
const COMPACT_ANCHOR_MAX_WIDTH = 720;

function isCompact(width: number): boolean {
    return width > 0 && width <= COMPACT_ANCHOR_MAX_WIDTH;
}

/** 浮层的左右边界：窄屏是稿面滚动容器，宽屏不另设（以视口为界）。 */
export function compactBoundary(contextElement: Element | null): Element | null {
    return contextElement !== null && isCompact(contextElement.getBoundingClientRect().width) ? contextElement : null;
}

/**
 * 窄屏时把锚点矩形夹进容器的安全区：上边留 8 像素，下边让出 `bottomReservePx`（底部工具条与软键盘盖在容器上的高度）。
 * 宽屏原样返回。`centerX` 为真时水平对准容器中线（居中浮层），否则水平位置不动。
 */
export function clampRectToCompactSafeArea(rect: DOMRect, contextElement: Element | null, bottomReservePx: number, centerX: boolean): DOMRect {
    if (contextElement === null) return rect;
    const container = contextElement.getBoundingClientRect();
    if (!isCompact(container.width)) return rect;
    const safeTop = container.top + 8;
    const safeBottom = Math.max(safeTop + 24, container.bottom - bottomReservePx - 8);
    const clampedTop = Math.min(Math.max(rect.top, safeTop), safeBottom - Math.min(rect.height, 24));
    const clampedHeight = Math.max(1, Math.min(rect.height, safeBottom - clampedTop));
    if (centerX) return new DOMRect(container.left + container.width / 2, clampedTop, 0, clampedHeight);
    return new DOMRect(rect.left, clampedTop, rect.width, clampedHeight);
}

function withContext(anchor: Omit<VirtualAnchor, "contextElement">, contextElement: Element | null): VirtualAnchor {
    return contextElement === null ? anchor : {...anchor, contextElement};
}

/** 当前选区（折叠时是光标）的矩形。 */
export function createSelectionAnchor(editor: Editor, contextElement: Element | null, readBottomReserve: () => number): VirtualAnchor {
    return withContext(
        {
            getBoundingClientRect: () => {
                const {from, to} = editor.state.selection;
                return clampRectToCompactSafeArea(posToDOMRect(editor.view, from, to), contextElement, readBottomReserve(), true);
            },
        },
        contextElement,
    );
}

/** 文档里某个位置的矩形；位置每帧重读（斜杠触发点会随输入移动文档，但起点不变）。 */
export function createPosAnchor(editor: Editor, contextElement: Element | null, readPos: () => number, readBottomReserve: () => number): VirtualAnchor {
    return withContext(
        {
            getBoundingClientRect: () => {
                const max = editor.state.doc.content.size;
                const clamped = Math.max(0, Math.min(readPos(), max));
                return clampRectToCompactSafeArea(posToDOMRect(editor.view, clamped, clamped), contextElement, readBottomReserve(), false);
            },
        },
        contextElement,
    );
}

/** `from` 到 `to` 在 `midY` 那一行上的最左缘；这一行没有它们的文字时为 null。 */
function leftOnLine(editor: Editor, from: number, to: number, midY: number, lineHeight: number): number | null {
    const {view} = editor;
    const max = view.state.doc.content.size;
    try {
        const start = view.domAtPos(Math.max(0, Math.min(from, max)));
        const end = view.domAtPos(Math.max(0, Math.min(to, max)));
        const range = document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        let left: number | null = null;
        for (const rect of Array.from(range.getClientRects())) {
            // 跨行的矩形（高度超过一行半）不是这一行上的字。
            if (rect.width === 0 || rect.top > midY || rect.bottom < midY || rect.height > lineHeight * 1.8) continue;
            left = left === null ? rect.left : Math.min(left, rect.left);
        }
        return left;
    } catch {
        return null;
    }
}

/** 批注卡的锚点：批注所在行，水平方向对准这一行上被批注文字的最左缘。 */
export function createCommentLineAnchor(
    editor: Editor,
    contextElement: Element | null,
    readPos: () => number,
    readRanges: () => ReadonlyArray<{readonly from: number; readonly to: number}>,
    readBottomReserve: () => number,
): VirtualAnchor {
    return withContext(
        {
            getBoundingClientRect: () => {
                const max = editor.state.doc.content.size;
                const at = Math.max(0, Math.min(readPos(), max));
                const caret = posToDOMRect(editor.view, at, at);
                const middle = (caret.top + caret.bottom) / 2;
                let left = caret.left;
                for (const range of readRanges()) {
                    const edge = leftOnLine(editor, range.from, range.to, middle, caret.height);
                    if (edge !== null) left = Math.min(left, edge);
                }
                return clampRectToCompactSafeArea(new DOMRect(left, caret.top, Math.max(caret.width, 4), caret.height), contextElement, readBottomReserve(), true);
            },
        },
        contextElement,
    );
}

/** 块的顶边（方言块的编辑微条贴在它上方）。 */
export function createNodeTopAnchor(editor: Editor, contextElement: Element | null, readPos: () => number, readBottomReserve: () => number): VirtualAnchor {
    return withContext(
        {
            getBoundingClientRect: () => {
                const dom = editor.view.nodeDOM(readPos());
                if (!(dom instanceof Element)) return new DOMRect(0, 0, 0, 0);
                const rect = dom.getBoundingClientRect();
                return clampRectToCompactSafeArea(new DOMRect(rect.left, rect.top, rect.width, 1), contextElement, readBottomReserve(), true);
            },
        },
        contextElement,
    );
}
