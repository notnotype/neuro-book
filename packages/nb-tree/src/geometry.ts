/**
 * 行的横向几何（docs/specs/ui/virtual-tree.md 的“行”）：每层缩进多少、第几层的展开箭头中线在哪。行的缩进、缩进参考线、
 * 拖动落点按横向位置选层、插入线左端的圆都按这一份算，改了一处其余跟着变。
 */

/** 每层缩进的像素。 */
export const INDENT = 12;
/** 第 0 层行内容的左内边距（展开箭头的左边）。 */
export const ROW_PADDING = 8;
/** 展开箭头槽的宽度。 */
export const TWISTY = 16;

/** 第 `depth` 层的行内容左内边距。 */
export function rowIndent(depth: number): number {
    return ROW_PADDING + depth * INDENT;
}

/** 第 `depth` 层展开箭头的中线离行左边多远：缩进参考线画在这里，插入线左端的圆心也在这里。 */
export function levelX(depth: number): number {
    return ROW_PADDING + TWISTY / 2 + depth * INDENT;
}

/** 指针离行左边 `x` 像素时落在第几层：在第 d 层展开箭头的中线右边就算第 d 层（`levelX` 的反函数，向下取整）；宿主再夹到可选的层。 */
export function depthAt(x: number): number {
    return Math.floor((x - levelX(0)) / INDENT);
}
