/**
 * 节拍标签行的单行收纳算法（纯函数，给 `ChapterItemRow` 用）。
 *
 * 给定标签行可用像素宽与各标签自然宽度，返回前排可完整放下的标签数量 `visibleCount`；
 * 剩余标签收进末端一枚 `+N` 小芯片，严格单行、绝不折行、绝不溢出。
 */

export interface BeatChipPackInput {
    /** 每个标签的自然像素宽，与渲染顺序一致。 */
    readonly widths: readonly number[];
    /** 标签行可用于摆放芯片的像素宽（扣除左右内边距）。 */
    readonly available: number;
    /** 相邻标签之间的水平间距（像素）。 */
    readonly gap: number;
    /** 给定收起标签数量 N，返回 `+N` 芯片的像素宽。 */
    readonly overflowWidth: (hiddenCount: number) => number;
}

/** 极窄容器连首芯片加 `+N` 也放不下时，保留首芯片（内部省略号收缩）所需的最小可读宽。 */
const MIN_SOLO_CHIP_PX = 48;

/**
 * 计算单行最多可完整放下的标签数 `visibleCount`（0..widths.length）。
 * - `available <= 0`（尚未完成布局测量或无布局引擎环境）时返回全部标签数；
 * - 全部标签自然总宽不超过 `available`，或仅有 1 枚标签时全部展示，不生成 `+N`；
 * - 放不下时从大到小找最大前缀 `k >= 1`，使前 `k` 枚标签加 `+N` 不超过 `available`；
 * - 连 `k = 1` 也超宽时：若扣掉 `+N` 与间距后仍有 `MIN_SOLO_CHIP_PX` 空间，保留首芯片（由样式收缩截断文字），否则返回 `0`（全部收进 `+N`）。
 */
export function packBeatChips(input: BeatChipPackInput): number {
    const count = input.widths.length;
    if (count === 0) return 0;

    const gap = Math.max(0, input.gap);
    if (!Number.isFinite(input.available) || input.available <= 0 || count === 1) return count;

    const prefix = new Array<number>(count + 1);
    prefix[0] = 0;
    for (let index = 0; index < count; index += 1) {
        prefix[index + 1] = prefix[index]! + Math.ceil(Math.max(0, input.widths[index]!));
    }

    const naturalTotal = prefix[count]! + gap * (count - 1);
    if (naturalTotal <= input.available) return count;

    for (let k = count - 1; k >= 1; k -= 1) {
        const hidden = count - k;
        const needed = prefix[k]! + gap * k + Math.ceil(Math.max(0, input.overflowWidth(hidden)));
        if (needed <= input.available) return k;
    }

    const reserve = Math.ceil(Math.max(0, input.overflowWidth(count - 1))) + gap;
    return input.available - reserve >= MIN_SOLO_CHIP_PX ? 1 : 0;
}
