/** 草稿此刻怎么摆、能换成哪几种（docs/specs/ui/workbench-shell.md 输出 46 的“从右侧视图里分出来的一面”）。摆放归工作台，这里只把它画成菜单。 */

import type {SceneViewForm} from "nbook/plugins/workbench/shared/contracts";

import type {usePlotText} from "../text";

export interface DraftPlace {
    readonly form: SceneViewForm;
    /** “本章剧情”自己停在右岛：停进去是上下摆，否则右岛只有草稿。 */
    readonly mainDocked: boolean;
    /** 有右岛可停；禅模式里没有。 */
    readonly dockable: boolean;
    /** 正拿着它停在面板上面，松手就叠回去。 */
    readonly returning?: boolean;
    arrange(form: SceneViewForm): void;
}

/** 菜单项，`DropdownMenuItemData` 的一种；插件入口也用这个文件，引它的类型会把组件库带进没有 DOM 类型的检查。 */
interface PlaceItem {
    readonly id: string;
    readonly type: "radio";
    readonly group: string;
    readonly label: string;
    readonly checked: boolean;
    readonly disabled: boolean;
}

const PREFIX = "draft-place:";

/** “摆法”的几项，单选。 */
export function draftPlaceItems(place: DraftPlace, text: ReturnType<typeof usePlotText>): PlaceItem[] {
    const option = (form: SceneViewForm, label: string, disabled = false): PlaceItem => ({id: `${PREFIX}${form}`, type: "radio", group: "draft-place", label, checked: place.form === form, disabled});
    return [
        option("stacked", text("cheat.placeStacked")),
        option("island", text(place.mainDocked ? "cheat.placeSplit" : "cheat.placeIsland"), !place.dockable),
        option("float", text("cheat.placeFloat")),
    ];
}

/** 选中的是“摆法”里的一项就照做；不是时交回 false。 */
export function pickDraftPlace(place: DraftPlace, id: string): boolean {
    if (!id.startsWith(PREFIX)) return false;
    const form = id.slice(PREFIX.length) as SceneViewForm;
    if (form !== place.form) place.arrange(form);
    return true;
}
