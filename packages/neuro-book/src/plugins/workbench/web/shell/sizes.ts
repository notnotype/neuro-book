/**
 * 工作台布局用到的尺寸常量与默认尺寸（docs/specs/ui/workbench-layout.md）：`state/layout-constraints.ts` 把它们交给
 * nb-layout 当约束，`state/default-tree.ts` 用它们建默认树。不依赖 nb-ui，服务端与 Bun 测试可以加载。
 */

// ── 产品常量 ─────────────────────────────────────────────────────────────────

/** 可调整边界的流内宽度：命中区由绝对定位扩展，不吃叶宽。 */
export const SASH_PX = 1;
export const SHELL_TITLEBAR_HEIGHT = 44;
export const SHELL_STATUSBAR_HEIGHT = 28;

/**
 * 水平面板高度：默认 200、最小 80、收起时只剩 32px 标题头。没有固定上限：面板能一直拖到编辑器的最小尺寸，再往前就是
 * 编辑器拖到零，即最大化。
 */
export const SHELL_PANEL_DEFAULT_HEIGHT = 200;
export const SHELL_PANEL_MIN_HEIGHT = 80;
export const SHELL_PANEL_COLLAPSED_HEIGHT = 32;
/** 底部面板卡片顶上的 34px 暖纸入口条高（无底槽浮纸页签）。 */
export const SHELL_REGION_STRIP_HEIGHT = 34;
/** 侧栏里独占一栏的一节、右栏最上面一节的头：标题的中线和编辑区标签的文字同高（docs/specs/ui/workbench-layout.md 输出 52 的“岛顶行”）。 */
export const SHELL_ISLAND_HEAD_HEIGHT = 46;

/** 侧栏一个容器里上下叠着几节时每一节的头：几节同高，收起的一节就是这么高的一行。 */
export const SHELL_SIDEBAR_SECTION_HEAD_HEIGHT = 36;

/** IDE 布局里右栏有 ≥2 个容器时顶上第一层区域切换栏的高（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）。 */
export const SHELL_AUXILIARY_HEADER_HEIGHT = 36;
/** 右栏出现第一层区域切换栏时，紧接其下的第二层活动视图内头高（两层合高 70px）。 */
export const SHELL_AUXILIARY_TIER2_HEAD_HEIGHT = 34;

/** 左右面板宽度：最小 160，同样没有固定上限。 */
export const SHELL_PANEL_MIN_WIDTH = 160;

/** 拖到零的收起与恢复阈值（CSS px），与 nb-ui 的默认策略同值，这里只是显式声明。 */
export const SHELL_DRAG_COLLAPSE_THRESHOLD = 24;

/** ActivityBar 卡片宽（刚性）：32px 按钮加两侧余量。 */
export const SHELL_ACTIVITYBAR_WIDTH = 48;
/** 侧轨收着时的卡片宽（docs/specs/ui/workbench-layout.md 输出 50）：同活动栏，左轨就是活动栏。 */
export const SHELL_RAIL_WIDTH = SHELL_ACTIVITYBAR_WIDTH;

/**
 * 侧栏、右栏新生成时的宽（叶宽）。左边整座岛（侧轨在里面）320，比叶宽 45：轨 48，减去岛两边缝里算在叶上的 3。
 * 右边没有侧轨，岛 380（开发者定稿 `right-final`），叶比岛宽出两边的缝与软边，缺省主题里约 14。
 * 左栏按分节标题行露得出两个动作定：标题行的预算（`WorkbenchShell.vue` 的 `headOwnReserve` 与 `buttonBudget`）到 272 才有两个，
 * 留 3 的余量。改那边的留宽时这个数要重算。
 */
export const SHELL_SIDEBAR_DEFAULT_WIDTH = 275;
export const SHELL_SIDEBAR_MIN_WIDTH = 160;
export const SHELL_SIDEBAR_MAX_WIDTH = 560;
export const SHELL_AUXILIARYBAR_DEFAULT_WIDTH = 394;
export const SHELL_AUXILIARYBAR_MIN_WIDTH = 160;
/** 右栏上限：max(360, 视口宽 × 0.45)。 */
export const SHELL_AUXILIARYBAR_MAX_FLOOR_WIDTH = 360;
export const SHELL_AUXILIARYBAR_MAX_VIEWPORT_RATIO = 0.45;

/** 第一次生成默认树时侧栏、右栏与面板的尺寸意图（CSS px）。 */
export const SHELL_SIZE_DEFAULTS = {
    sidebarWidth: SHELL_SIDEBAR_DEFAULT_WIDTH,
    auxiliarybarWidth: SHELL_AUXILIARYBAR_DEFAULT_WIDTH,
    panelHeight: SHELL_PANEL_DEFAULT_HEIGHT,
} as const;
