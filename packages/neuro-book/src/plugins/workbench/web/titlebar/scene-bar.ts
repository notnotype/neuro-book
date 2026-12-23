/**
 * 场景顶栏按宽度分的四档（docs/specs/ui/workbench-shell.md 输出 46）。中间五景的宽度随内容，两侧各得剩下的一半，档的边界按两侧
 * 放得下来定：`wide` 动作带字，`medium` 动作只留图标，`compact` 横排三景、作品名与胶囊收起，`narrow` 五景收成一枚下拉。
 */
export type SceneBarTier = "wide" | "medium" | "compact" | "narrow";

export function sceneBarTier(width: number): SceneBarTier {
    // 还没量到（首帧、没有布局的测试环境）按宽屏画。
    if (width <= 0 || width >= 1180) return "wide";
    if (width >= 780) return "medium";
    return width >= 640 ? "compact" : "narrow";
}

/** 收进作品菜单的场景动作、标题栏条目：菜单项的 id 前缀。 */
export const SCENE_ACTION_PREFIX = "scene-action:";
export const ITEM_PREFIX = "titlebar-item:";
