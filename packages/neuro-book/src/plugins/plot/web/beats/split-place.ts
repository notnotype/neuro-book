/** “拆节拍”设置在窗口里的去处：没拆成的那块说明要知道作者写过额外要求没有，也能按原因打开“拆节拍”或默认模型里的“剧情整理”。由插件入口给两个视图。 */

import type {InjectionKey} from "vue";

import type {SplitChoices} from "../../shared/split-settings";

export interface SplitPlace {
    /** 此刻存着的设置；在 `computed` 里读会跟着变。 */
    readonly choices: () => SplitChoices;
    /** 打开“写作与编辑 › 拆节拍”。 */
    readonly open: () => void;
    /** 打开“服务商与模型 › 默认模型”并停在“剧情整理”那一行。 */
    readonly openRole: () => void;
}

/** 没有设置窗口的场地不给：那时“去设置”都交给宿主的模型服务页。 */
export const SPLIT_PLACE: InjectionKey<SplitPlace> = Symbol("nbook.plot/split-place");
