/**
 * 树 / 布局 → 面板配置的薄投影，分隔线的 aria 用它。
 *
 * 只做字段搬运：呈现 px 来自 `GridLayoutResult`（宿主已夹取并结算），约束也是布局层已经
 * 求过值的有效区间。这里不重算分配、不换算百分比、不二次夹取——数值算法只有
 * `grid-geometry.ts` 一份。
 */
import type {GridAxis, GridLayoutResult, GridNode, GridSizing, SashCollapseState, SplitterCollapseState} from "../grid-types";
import type {SashPanel} from "../grid-geometry";

/**
 * 网格分支里一个孩子的面板配置：和 `SplitterPanelConfig` 只差收起状态。网格的节点展开回到意图，收起策略里没有 `restoreSize`；
 * 这份配置只给分隔线的 aria 读区间，不进独立 `Splitter`。
 */
type GridBranchPanelConfig = Omit<SplitterPanelConfig, "collapse"> & {collapse?: SashCollapseState};

/** 面板配置：呈现 px、有效约束、分配策略与收起状态原样交给渲染层。 */
export function buildGridBranchPanels(
    children: readonly GridNode<unknown>[],
    layout: GridLayoutResult,
    axis: GridAxis,
): GridBranchPanelConfig[] {
    return children.map((child) => {
        const bounds = layout.constraints[child.id];
        return {
            id: child.id,
            defaultSizePx: Math.max(0, layout.sizes[child.id]?.[axis] ?? 0),
            minSizePx: bounds?.minimumSize[axis] ?? 0,
            maxSizePx: bounds?.maximumSize[axis],
            sizing: child.sizing,
            ...(child.collapse === undefined ? {} : {collapse: child.collapse}),
        };
    });
}

/**
 * 面板配置 → 会话输入。`sizesPx` 是当前呈现；缺省时按 `defaultSizePx` 兜底。
 * 独立 `Splitter` 与测试共用这一份换算，避免两处各写一遍默认值。
 */
export function sashPanelsOfConfig(
    panels: readonly SplitterPanelConfig[],
    sizesPx?: readonly number[],
): SashPanel[] {
    return panels.map((panel, index) => {
        const minimum = Math.max(0, panel.minSizePx ?? 0);
        const maximum = Math.max(minimum, panel.maxSizePx ?? Number.MAX_SAFE_INTEGER);
        const collapse = panel.collapse === undefined ? undefined : splitterCollapsePolicy(panel.collapse, panel.defaultSizePx);
        return {
            id: panel.id ?? `panel-${index}`,
            size: Math.max(0, sizesPx?.[index] ?? panel.defaultSizePx ?? 0),
            minimum,
            maximum,
            sizing: (panel.sizing ?? "weight") satisfies GridSizing,
            ...(collapse === undefined ? {} : {collapse}),
        };
    });
}

/** 独立 `Splitter` 收起与恢复阈值的缺省（CSS px），文档写在 `Splitter.md`。 */
const SPLITTER_COLLAPSE_THRESHOLD_PX = 24;

/**
 * 宿主写的收起配置 → 会话用的收起策略：补上没写的阈值与恢复尺寸。拖动判定直接拿阈值做比较，
 * 缺了会让比较恒为假、拖动收不起来，所以缺省只在这一处补，会话层不再兜底。
 */
function splitterCollapsePolicy(collapse: SplitterCollapseState, defaultSizePx: number | undefined): NonNullable<SashPanel["collapse"]> {
    const restoreSize = collapse.restoreSize ?? defaultSizePx;
    return {
        ...collapse,
        collapseThreshold: collapse.collapseThreshold ?? SPLITTER_COLLAPSE_THRESHOLD_PX,
        expandThreshold: collapse.expandThreshold ?? SPLITTER_COLLAPSE_THRESHOLD_PX,
        ...(restoreSize === undefined ? {} : {restoreSize}),
    };
}

/** 求主轴区间只读这几样：网格分支的面板与独立 `Splitter` 的面板都满足它，两边收起策略的其余字段不同。 */
type PanelBoundsInput = Pick<SplitterPanelConfig, "minSizePx" | "maxSizePx"> & {
    collapse?: Pick<SashCollapseState, "collapsed" | "collapsedSize">;
};

/** 面板的主轴区间：收起时锁在收起尺寸，否则取声明的上下界；面板不存在时不设限。 */
export function panelBounds(panel: PanelBoundsInput | undefined): {low: number; high: number} {
    if (panel === undefined) {
        return {low: 0, high: Number.MAX_SAFE_INTEGER};
    }
    if (panel.collapse?.collapsed === true) {
        const size = Math.max(0, panel.collapse.collapsedSize);
        return {low: size, high: size};
    }
    const low = Math.max(0, panel.minSizePx ?? 0);
    return {low, high: Math.max(low, panel.maxSizePx ?? Number.MAX_SAFE_INTEGER)};
}

/** 可访问性上限：面板的主轴上限不可能超过容器可用空间；`available` 是调用方量到的可用长度（CSS px）。 */
export function ariaMax(panel: PanelBoundsInput | undefined, available: number): number {
    const {low, high} = panelBounds(panel);
    return Math.round(Math.max(low, Math.min(high, available)));
}

/**
 * 面板配置：Splitter 的面板声明，也是分隔线 aria 的输入。
 * @experimental
 */
export interface SplitterPanelConfig {
    id?: string;
    /** 主轴初始 px（独立模式下未受控时由它分配）。 */
    defaultSizePx?: number;
    minSizePx?: number;
    maxSizePx?: number;
    /** 主轴分配策略；缺省 `weight`。 */
    sizing?: "fixed" | "weight";
    /** 收起策略与状态；缺省不可收起。显式恢复回到 `restoreSize`。 */
    collapse?: SplitterCollapseState;
    /** 分隔线读屏名称里这块面板的显示名（宿主翻译好的）；缺省用面板 id。 */
    label?: string;
    /**
     * `visible`：这块面板不裁切内容，内容可以伸到相邻面板上面（收起的栏里拉出的抽屉、就地渲染的 `position: fixed` 浮层）；伸出去的部分
     * 压不压得住相邻面板，由内容自己的层级定。缺省 `hidden`：裁切，并且自成层叠上下文，内容的层级出不了这块面板。
     * 只在 `Splitter` 里起作用，Grid 的叶不读它。
     */
    overflow?: "hidden" | "visible";
}
