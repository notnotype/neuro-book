/**
 * 章节编排第一次打开时的样子（docs/specs/plot/chapter-arrange.md 输出 1、15、25）：横排还是纵排、侧栏开着还是收着。
 *
 * 两个函数都收“整块地方”的尺寸：顶栏以下、画布加侧栏。它不随侧栏开合变，所以方向不会因为开了侧栏自己跳。
 */

/** 标签页窄于它就是窄版（`plot.beat-editor` 术语“窄”）。 */
export const NARROW_WIDTH = 760;
/** 侧栏刚打开时的宽。 */
export const SIDE_WIDTH = 300;

/** 方向选“自动”时：不窄于高就横排。 */
export function arrangeDirectionFor(width: number, height: number): "horizontal" | "vertical" {
    return width >= height ? "horizontal" : "vertical";
}

/** 缺省开不开侧栏：开着时剩给画布的地方自己不算窄，也没有被挤成高大于宽，才开。 */
export function arrangeSideFits(width: number, height: number): boolean {
    const canvas = width - SIDE_WIDTH;
    return canvas >= NARROW_WIDTH && canvas >= height;
}
