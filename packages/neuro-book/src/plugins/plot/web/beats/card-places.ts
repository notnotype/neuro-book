/**
 * “本章剧情”的几张卡此刻叠在面板里还是各自浮着（docs/specs/ui/workbench-shell.md 输出 46 的“从右侧视图里分出来的一面”）。摆放归工作台，
 * 这里只读它、把它画成菜单。粗纲另有三种摆法，见 `draft-place.ts`。
 */

import {PLOT_CARDS} from "../../shared/sidebar";
import type {PlotCard} from "../../shared/sidebar";
import type {usePlotText} from "../text";

/** 读的都是响应式的；同一个窗口里面板与几扇浮着的卡用同一个对象。 */
export interface CardPlaces {
    /** 这里能不能单独摆：IDE 模式、编排景的右岛、窄窗口里不能，这时哪一张都不算浮着。 */
    readonly available: boolean;
    floating(card: PlotCard | "draft"): boolean;
    /** 正拿着、此刻停在面板上面的那一张：松手就回来，面板给它让出地方。 */
    readonly returning: PlotCard | "draft" | null;
    set(card: PlotCard, floating: boolean): void;
    /** 浮着的全部收回。 */
    stackAll(): void;
    /** 打开“本章剧情”面板。 */
    showPanel(): void;
}

export const CARD_NAMES = {
    beats: "cheat.items",
    outline: "cheat.tabOutline",
    relations: "cheat.relations",
    knowing: "cheat.whoKnows",
    present: "cheat.peoplePresent",
    wants: "cheat.wants",
    seeds: "cheat.seedsHere",
    due: "cheat.dueHeading",
} as const satisfies Readonly<Record<PlotCard, string>>;

/** 菜单项，`DropdownMenuItemData` 的一种；不引组件库的类型，理由同 `draft-place.ts`。 */
interface CardItem {
    readonly id: string;
    readonly label: string;
    readonly type?: "checkbox";
    readonly checked?: boolean;
    readonly separator?: boolean;
    readonly disabled?: boolean;
}
const PREFIX = "card:";
const ALL = `${PREFIX}all`;

/** “单独摆”的几项：勾着的浮着；最后一项全部收回。 */
export function cardPlaceItems(places: CardPlaces, text: ReturnType<typeof usePlotText>): CardItem[] {
    return [
        ...PLOT_CARDS.map((card): CardItem => ({id: `${PREFIX}${card}`, type: "checkbox", label: text(CARD_NAMES[card]), checked: places.floating(card)})),
        {id: "card-sep", label: "", separator: true},
        {id: ALL, label: text("cheat.cardsBack"), disabled: !places.floating("draft") && !PLOT_CARDS.some((card) => places.floating(card))},
    ];
}

/** 选中的是“单独摆”里的一项就照做；不是时交回 false。 */
export function pickCardPlace(places: CardPlaces, id: string): boolean {
    if (id === ALL) places.stackAll();
    else {
        const card = PLOT_CARDS.find((item) => id === `${PREFIX}${item}`);
        if (card === undefined) return false;
        places.set(card, !places.floating(card));
    }
    return true;
}
