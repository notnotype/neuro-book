/**
 * `FilterBar` 的单行收纳算法（纯函数，行为合同见 `FilterBar.md`）。
 *
 * 给定可用宽度与每项以选中态渲染时的实测宽度，决定前排直接展示的项数 `visibleCount`，其余收进末端“更多”菜单。
 *
 * 关键不变量：**计算不接收当前选中项**。只要各选项宽度与容器宽度不变，末端“更多”总是按所有收起项中最宽那一项的显影宽度
 * （以及“更多 N”闲置宽度）预留空间，因此用户切换前排或选中收起项时，前排各项的数量、位置与宽度均不变化。
 */

export interface FilterBarPackItem {
    readonly key: string;
    /** 该项以选中态（粗体、含图标与计数槽）渲染时的实测像素宽。 */
    readonly width: number;
    /** 该项被收进“更多”且处于选中态时，“更多”触发器显示该项的实测像素宽。 */
    readonly moreWidth: number;
}

export interface FilterBarPackInput {
    readonly items: readonly FilterBarPackItem[];
    /** 给定收起项数，“更多”处于闲置态（如“更多 4”）时的实测像素宽。 */
    readonly moreIdleWidth: (hiddenCount: number) => number;
    /** 相邻按钮之间的间距（像素）。 */
    readonly gap: number;
    /** 筛选条的可用像素宽。 */
    readonly available: number;
}

export interface FilterBarPackResult {
    /** 前排可见项数；前 `visibleCount` 项直接排开，其余收进“更多”。 */
    readonly visibleCount: number;
    /** 全部项不收起时的自然总宽（像素）。 */
    readonly naturalWidth: number;
}

/**
 * 计算单行最多可放下的前排项数。
 * - `available <= 0`（尚未完成布局测量）时返回全部项，避免闪现“更多”；
 * - 全部项总宽不超过 `available` 或总项数不超过 1 时全部展示，不显示“更多”；
 * - 放不下时按从大到小找最大前缀 `k >= 1`，使前 `k` 项加预留的末端“更多”不超过 `available`；
 * - 极窄容器连 1 项加“更多”也放不下时保底保留首项（由外层按钮收缩截断文字，保证单行不溢出）。
 */
export function packFilterBar(input: FilterBarPackInput): FilterBarPackResult {
    const count = input.items.length;
    if (count === 0) return {visibleCount: 0, naturalWidth: 0};

    const gap = Math.max(0, input.gap);
    let naturalWidth = 0;
    for (let index = 0; index < count; index += 1) {
        naturalWidth += Math.ceil(input.items[index]!.width);
    }
    naturalWidth += gap * (count - 1);

    if (input.available <= 0 || count === 1 || naturalWidth <= input.available) {
        return {visibleCount: count, naturalWidth};
    }

    // 前缀和：prefix[k] = items[0..k-1] 宽度之和。
    const prefix = new Array<number>(count + 1);
    prefix[0] = 0;
    for (let index = 0; index < count; index += 1) {
        prefix[index + 1] = prefix[index]! + Math.ceil(input.items[index]!.width);
    }

    // 从后往前维护后缀的最大 moreWidth，单次线性扫描即可完成所有 k 的判断。
    let maxHiddenMoreWidth = 0;
    for (let k = count - 1; k >= 1; k -= 1) {
        maxHiddenMoreWidth = Math.max(maxHiddenMoreWidth, Math.ceil(input.items[k]!.moreWidth));
        const hiddenCount = count - k;
        const reservedMore = Math.max(Math.ceil(input.moreIdleWidth(hiddenCount)), maxHiddenMoreWidth);
        // k 个可见项 + 1 个“更多”按钮，共 k 个间距。
        const needed = prefix[k]! + gap * k + reservedMore;
        if (needed <= input.available) {
            return {visibleCount: k, naturalWidth};
        }
    }

    return {visibleCount: 1, naturalWidth};
}
