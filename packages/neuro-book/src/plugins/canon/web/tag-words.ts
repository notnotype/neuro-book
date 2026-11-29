/**
 * 登记标签在作者界面里的文字（author-ui.md 输出 48）：按语言的标题与属性名（`TagKit.names`），世界指出的写法问题按问题码译成的
 * 句子（`tag-form.ts` 的 `tagMismatchWords`）。富文本编辑器与阅读视图共用，在组件的 setup 里取。
 */

import {useText} from "@notnotype/nb-ui/text-port";

import type {TagWords} from "./entry-chip";
import type {TagKit} from "./tag-kit";
import {tagMismatchWords} from "./tag-form";
import {useCanonText} from "./text";

export interface AuthorTagWords extends TagWords {
    /** 一个属性在作者界面里的名字；没登记、没写名字时是属性本身。 */
    attribute(name: string, attribute: string): string;
}

export function useTagWords(kit: () => TagKit | null | undefined): AuthorTagWords {
    const text = useCanonText();
    const port = useText();
    const attribute = (name: string, given: string): string => port.t(kit()?.names(name).attribute(given) ?? given);
    return {
        title: (name) => port.t(kit()?.names(name).title ?? name),
        attribute,
        mismatch: (name, mismatch) => {
            const {key, params} = tagMismatchWords(mismatch, (given) => attribute(name, given));
            return text(key, params);
        },
    };
}
