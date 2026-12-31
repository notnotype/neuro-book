/**
 * 场景顶栏按宽度分的四档与场景条显隐判定（docs/specs/ui/workbench-shell.md 输出 46）。
 *
 * 顶栏采用三段居中网格（`minmax(0, 1fr) auto minmax(0, 1fr)`）：
 * - `wide`（≥ 1240；动作多于两枚时每枚再加 120）：动作带文字，作品名与前置条目完整显示，6 景（含扮演）平铺展开；
 * - `medium`（1020–1239）：动作收为纯图标以给居中 6 景让出呼吸空间，作品名与前置条目保留，6 景完整展开；
 * - `compact`（720–1019）：宽度不足以放下整排场景，场景条整体收敛为单个「当前场景 ▾」下拉选择器，动作纯图标，作品名与前置条目保留；
 * - `narrow`（< 720）：最窄档，作品名、前置条目与动作收进作品菜单，场景条为下拉选择器，模式切换收为单枚 `IDE` 按钮。
 *
 * 绝不再出现“摆 5 个把第 6 个孤零零藏进 `...`”的情况：宽够全部展开，不够整体优雅收为下拉。
 */
export type SceneBarTier = "wide" | "medium" | "compact" | "narrow";

/** 6 景（写作 / 设定 / 因果 / 编排 / Agent / 扮演）横向完整平铺的最低有效宽度（CSS px）。 */
export const SCENE_BAR_INLINE_MIN_WIDTH = 1020;

/** 宽屏与中等宽下每增减一个自定义场景的估算步宽及两侧预留宽，用于判断超出 6 景的插件场景能否全展。 */
const WIDE_PER_SCENE_PX = 74;
const MEDIUM_PER_SCENE_PX = 66;
const WIDE_SIDE_RESERVE_PX = 290;
const MEDIUM_SIDE_RESERVE_PX = 220;
const GRID_CHROME_PX = 32;

/** `wide` 的缺省宽按两枚动作算；每多一枚，带字的动作在一侧多占约 60px，场景条居中，两侧都要加。 */
const WIDE_MIN_WIDTH = 1240;
const WIDE_ACTIONS = 2;
const WIDE_PER_ACTION_PX = 120;

export function sceneBarTier(width: number, actionCount = WIDE_ACTIONS): SceneBarTier {
    // 还没量到（首帧、没有布局的测试环境）按宽屏画。
    if (width <= 0 || width >= WIDE_MIN_WIDTH + Math.max(0, actionCount - WIDE_ACTIONS) * WIDE_PER_ACTION_PX) return "wide";
    if (width >= SCENE_BAR_INLINE_MIN_WIDTH) return "medium";
    return width >= 720 ? "compact" : "narrow";
}

/**
 * 判定当前有效宽度与场景总数下，场景条是整排平铺展开还是整体收为「当前场景 ▾」下拉。
 * - `width <= 0`（首帧/无布局测试环境）：展开；
 * - `< 1020px`（`compact` / `narrow`）：整体收下拉；
 * - `≥ 1020px` 且 `sceneCount <= 6`：必定完整展开（6 景含扮演全展，绝不单藏 1 个）；
 * - `≥ 1020px` 且 `sceneCount > 6`（插件注册更多场景）：两侧留足安全边距后全部放得下才全展，放不下整体收下拉。
 */
export function scenesFitInline(width: number, sceneCount: number): boolean {
    if (sceneCount <= 0) return false;
    if (width <= 0) return true;
    const tier = sceneBarTier(width);
    if (tier === "compact" || tier === "narrow") return false;
    if (sceneCount <= 6) return true;
    const sideReserve = tier === "wide" ? WIDE_SIDE_RESERVE_PX : MEDIUM_SIDE_RESERVE_PX;
    const perScene = tier === "wide" ? WIDE_PER_SCENE_PX : MEDIUM_PER_SCENE_PX;
    const centerBudget = width - 2 * sideReserve - GRID_CHROME_PX;
    return sceneCount * perScene <= centerBudget;
}

/** 收进作品菜单的场景动作、标题栏条目：菜单项的 id 前缀。 */
export const SCENE_ACTION_PREFIX = "scene-action:";
export const ITEM_PREFIX = "titlebar-item:";
