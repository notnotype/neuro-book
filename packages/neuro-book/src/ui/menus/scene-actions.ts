/**
 * 场景主画布头栏右端的动作条数据与单栏窄宽逐级让位计算（docs/specs/ui/workbench-shell.md 输出 46）：
 * - 档位 0（`W >= 460px`）：场景动作带图标与文字，编辑器工具展开；
 * - 档位 1（`340px <= W < 460px`）：先收场景动作文字只留图标（保留微点与计数），编辑器工具仍展开；
 * - 档位 2（`W < 340px`）：再收编辑器工具进“⋯”，场景动作仍留外面作纯图标，确保至少当前活动标签完整可读。
 * 放宽回退加 24px 滞回防抖动。纯模块，不碰 DOM。
 */

export interface SceneActionItem {
    readonly id: string;
    readonly title: string;
    readonly icon: string;
    /** 按需打开的右侧视图以轻浮窗浮着时切换的图标；省略时用 `i-lucide-picture-in-picture-2`。 */
    readonly floatIcon?: string;
    /** 没有按下态的普通按钮是 null。 */
    readonly pressed: boolean | null;
    /** 按需右侧视图此刻以轻浮窗浮着（`pressed === true` 时生效）；停靠或关闭时为 false。 */
    readonly floating?: boolean;
    /** 计数；没有声明、还没就绪或为 0 时是 null。 */
    readonly badge: number | null;
    /** 声明了计数槽：即使 count === 0 也预留等宽，0 ↔ N 切换 0px 位移。 */
    readonly hasBadge?: boolean;
    /** 提醒微点（如写作景有新稿子待挑）：在未按下且没有计数时于图标右上角安静亮起。 */
    readonly dot: boolean;
    /** 命令此刻不可用的原因；可用时为 null。 */
    readonly disabledReason: string | null;
    /** 完整读屏名与悬停提示（已含打开/浮窗/计数/待挑状态）；省略时由 `title` 与 `badge` 推导。 */
    readonly ariaLabel?: string;
}

/** 单栏编辑组收起场景动作文字的阈值（CSS px）。 */
export const EDITOR_SCENE_TIER_WIDE = 460;
/** 单栏编辑组收起编辑器工具进“⋯”的阈值（CSS px）。 */
export const EDITOR_SCENE_TIER_NARROW = 340;
/** 往回放宽时的滞回宽（CSS px），避免拖窗在边界来回抖动。 */
export const EDITOR_SCENE_TIER_HYSTERESIS = 24;

export type EditorSceneTier = 0 | 1 | 2;

export function editorSceneTier(width: number | null, current: EditorSceneTier | null = null): EditorSceneTier {
    if (width === null || width <= 0) return 0;
    if (current === null || current === 0) {
        return width < EDITOR_SCENE_TIER_NARROW ? 2 : width < EDITOR_SCENE_TIER_WIDE ? 1 : 0;
    }
    if (current === 1) {
        if (width < EDITOR_SCENE_TIER_NARROW) return 2;
        if (width >= EDITOR_SCENE_TIER_WIDE + EDITOR_SCENE_TIER_HYSTERESIS) return 0;
        return 1;
    }
    if (width >= EDITOR_SCENE_TIER_WIDE + EDITOR_SCENE_TIER_HYSTERESIS) return 0;
    if (width >= EDITOR_SCENE_TIER_NARROW + EDITOR_SCENE_TIER_HYSTERESIS) return 1;
    return 2;
}

const COMPACT_BTN_PX = 30;
const COMPACT_BADGED_BTN_PX = 44;
const FULL_BADGED_BTN_PX = 90;
const DIVIDER_PX = 9;
const GAP_PX = 4;

/** 估算按钮文字宽度（中文约 12.5px、ASCII 约 7px），用于给编辑组标题动作预留宽度。 */
function labelWidthPx(title: string): number {
    let width = 0;
    for (const ch of title) width += (ch.codePointAt(0) ?? 0) > 0x7f ? 12.5 : 7;
    return Math.ceil(width);
}

/** 估算场景动作条在编辑组头里占掉的总宽度（含左侧细竖线与按钮间距），供编辑器工具预算扣减。 */
export function estimateSceneActionsWidth(
    actions: ReadonlyArray<SceneActionItem>,
    compact: boolean,
    divider = true,
): number {
    if (actions.length === 0) return 0;
    let total = divider ? DIVIDER_PX : 0;
    for (const [index, action] of actions.entries()) {
        if (index > 0) total += GAP_PX;
        const badged = action.hasBadge === true || action.badge !== null;
        if (compact) {
            total += badged ? COMPACT_BADGED_BTN_PX : COMPACT_BTN_PX;
        } else {
            const estimated = 18 + 14 + 5 + labelWidthPx(action.title);
            total += badged ? Math.max(FULL_BADGED_BTN_PX, estimated + 22) : Math.max(72, estimated);
        }
    }
    return total;
}
