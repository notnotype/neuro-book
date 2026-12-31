/**
 * 因果网与章节编排的文字（目录在 `locales/` 的 `beats` 组）。
 *
 * 这两块画布的文字大半写在组件以外的纯函数里：拒绝的原因、撤销栈里一步的名字、章与卷的名字。它们从模型一路传到界面，逐个加一个
 * “文字函数”参数会牵动上百处签名，所以翻译端口放在这个模块里，由 `web/plugin.ts` 激活时交来；一个窗口只有一个翻译引擎，多次交来的
 * 是同一个。端口的语言是响应式的，在 `computed` 与模板里取字会跟着换语言。
 *
 * 模块顶层的常量表不能直接存译文（存下的是加载那一刻的语言），要写成取用时才翻译的 getter。
 */

import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";
import type {TextParams} from "@notnotype/nb-ui/text";
import type {TextPort} from "@notnotype/nb-ui/text-port";
import {shallowRef} from "vue";

import zhCN from "../../locales/zh-CN.json";
import {PLOT_TEXT_NAMESPACE, plotText} from "../../shared/text";

export type BeatTextKey = keyof typeof zhCN["beats"] & string;
export type WriteFailureKey = `writeFailure.${keyof typeof zhCN["writeFailure"] & string}`;

/** 还没交来端口时（模型的单元测试）按源语言取字。 */
const source = createMinimalTranslator({catalogs: {[PLOT_TEXT_NAMESPACE]: {"zh-CN": zhCN}}});
const port = shallowRef<Pick<TextPort, "locale" | "t"> | null>(null);

/** 交来窗口的翻译端口；返回收回它的函数。 */
export function provideBeatText(next: Pick<TextPort, "locale" | "t">): () => void {
    port.value = next;
    return () => {
        if (port.value === next) port.value = null;
    };
}

export function beatLocale(): string {
    return port.value?.locale.value ?? "zh-CN";
}

/** 服务给的说明里能直接给作者看的；内部写法（中文界面里没有一个汉字的）不给，返回 null。 */
export function readableDetail(detail: unknown): string | null {
    if (typeof detail !== "string" || detail.trim() === "") return null;
    return beatLocale().startsWith("zh") && !/\p{Script=Han}/u.test(detail) ? null : detail;
}

/** 写入失败的几句与各张表共用（`writeFailure`）。 */
export function writeFailureWords(key: WriteFailureKey): string {
    const ref = plotText(key);
    return port.value === null ? source.translate(ref, "zh-CN") : port.value.t(ref);
}

export function bt(key: BeatTextKey, params?: TextParams): string {
    const ref = plotText(`beats.${key}`, params);
    return port.value === null ? source.translate(ref, "zh-CN") : port.value.t(ref);
}
