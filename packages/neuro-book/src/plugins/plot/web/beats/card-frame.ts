/** “本章剧情”的一张卡此刻画在哪：面板里，还是它自己那扇浮窗里。由面板与浮窗的组件提供，`ChapterCard.vue` 读。 */

import type {InjectionKey} from "vue";

import type {PlotCard} from "../../shared/sidebar";
import type {CardPlaces} from "./card-places";

export interface CardFrame {
    /** 这里能不能把卡拿出去；不能时为 null。 */
    readonly places: CardPlaces | null;
    /** 这扇浮窗装的是哪一张；面板里是 null。 */
    readonly floating: PlotCard | null;
    /** 分屏开着两章时卡头上写的是哪一章；平时是 null。 */
    readonly chapter?: () => string | null;
    /** 这张卡自己多高，浮窗没拉过大小时跟着它长。 */
    readonly fit?: (height: number) => void;
}

export const CARD_FRAME: InjectionKey<CardFrame> = Symbol("nbook.plot/card-frame");
export const NO_FRAME: CardFrame = {places: null, floating: null};
