/**
 * 账号菜单里的“外观”一项：一个级联父项，子菜单是跟随系统、亮色、暗色三个单选项，当前的选择打勾。菜单发出的 id 用
 * `selectedAppearance` 认；换主题与存下选择由站点做。
 *
 * 纯 TS：这个子路径运行时不导入任何东西，进访客入口块也不带组件。
 */

import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

/** 用户能选的明暗；顺序就是菜单里的顺序，`system` 跟随系统。 */
export const APPEARANCES = ["system", "light", "dark"] as const;
export type Appearance = (typeof APPEARANCES)[number];

/** “外观”父项与三个子项的文字，由站点从自己的目录里取。 */
export interface AppearanceLabels extends Readonly<Record<Appearance, string>> {
    readonly title: string;
}

/** 子项的 id 是 `appearance:<明暗>`，与菜单里别的项分得开。 */
const ID_PREFIX = "appearance:";

export function appearanceMenuItem(labels: AppearanceLabels, current: Appearance): DropdownMenuItemData {
    return {
        id: "appearance",
        label: labels.title,
        children: APPEARANCES.map((appearance) => ({
            id: `${ID_PREFIX}${appearance}`,
            label: labels[appearance],
            type: "radio",
            group: "appearance",
            checked: appearance === current,
        })),
    };
}

/** 菜单发出的 id 是不是“外观”里的一项；是就回那一项的明暗，不是回 `undefined`。 */
export function selectedAppearance(id: string): Appearance | undefined {
    return APPEARANCES.find((appearance) => id === `${ID_PREFIX}${appearance}`);
}
