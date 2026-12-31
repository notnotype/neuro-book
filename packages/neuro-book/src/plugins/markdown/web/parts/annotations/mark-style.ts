/**
 * 把作者选的配色写到页面根上（docs/specs/workbench/prose-marks.md 输出 39）：正文、行下的小字、小卡片与弹层里的样例都从根上取，换配色时
 * 一起变，编辑器里的标记不用重画。
 */

import {watchEffect} from "vue";

import {markStyleText} from "../../../shared/mark-look";
import type {MarkLook} from "../../../shared/mark-look";

/** 入口会在没有 DOM 的环境里激活（Bun 的窗口测试），也在后端的类型检查范围里：从 globalThis 取，没有就什么都不做。 */
interface StyleHost {
    readonly document?: {
        readonly head: {append(node: unknown): void};
        createElement(name: "style"): {textContent: string | null; remove(): void; setAttribute(name: string, value: string): void};
    };
}

/** `look` 读响应式的值；交回撤下它的函数。 */
export function installMarkStyle(look: () => MarkLook): () => void {
    const {document} = globalThis as StyleHost;
    if (document === undefined) return () => undefined;
    const element = document.createElement("style");
    element.setAttribute("data-prose-marks-style", "");
    document.head.append(element);
    // `sync`：拖浓淡的滑块时，正文与弹层里的样例在同一帧里变。
    const stop = watchEffect(() => {
        element.textContent = markStyleText(look());
    }, {flush: "sync"});
    return () => {
        stop();
        element.remove();
    };
}
