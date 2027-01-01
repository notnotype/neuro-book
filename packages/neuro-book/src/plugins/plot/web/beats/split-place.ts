/** “拆节拍”设置在窗口里的去处：没拆成的那块说明要知道作者单独选过模型、写过要求没有，也从这里打开那一处。由插件入口给两个视图。 */

import type {InjectionKey} from "vue";

import type {SplitChoices} from "../../shared/split-settings";

export interface SplitPlace {
    /** 此刻存着的设置；在 `computed` 里读会跟着变。 */
    readonly choices: () => SplitChoices;
    readonly open: () => void;
}

/** 没有设置窗口的场地不给：那时“去设置”都交给宿主的模型服务页。 */
export const SPLIT_PLACE: InjectionKey<SplitPlace> = Symbol("nbook.plot/split-place");
