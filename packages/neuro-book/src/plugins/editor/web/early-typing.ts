/**
 * 正文还没读出来就先敲的字（docs/specs/workbench/editor.md 输出 29）。打开一个没读过的文件时，标签已经换过去、控件却还没有正文可放，
 * 这段时间没有能打字的地方，浏览器会把按键丢掉。这里替它收着：`EditorHost.vue` 有一个看不见的输入框，等的时候焦点在那里（输入法照常
 * 组字），正文到了由编辑器区把字写进光标处、把焦点交过去。
 *
 * 字按标签记：等的时候又切去别的标签，先前敲的仍归先前那个标签，它的正文到了照样写进去。还没有标签时（`hold`：地址还在查、文件
 * 还在建）先记在手里，第一个等着要焦点的标签接手。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

/** 还没有标签时的收件人；标签 id 不会是空串。 */
export const NO_TAB = "";

export interface EarlyTyping {
    /** 此刻敲的字归谁：标签 id、`NO_TAB`，不用收时为 null。组件据此把焦点放进输入框。 */
    readonly target: ComputedRef<string | null>;
    /** 收着字的标签。 */
    readonly waiting: ComputedRef<ReadonlyArray<string>>;
    /** 输入法正在输入框里组字：这时不能把焦点拿走。 */
    readonly composing: ShallowRef<boolean>;
    textOf(target: string): string;
    /** 输入框里现在是这些字。 */
    write(target: string, text: string): void;
    /** 取走一个标签的字。 */
    take(tabId: string): string;
    /** 每取走一次加一：输入框据此清空，焦点还没移走时接着敲的字不会连着取走的再交一遍。 */
    readonly taken: ShallowRef<number>;
    hold(): () => void;
    /** 一个标签开始等焦点：`hold` 期间收着的字归它。 */
    adopt(tabId: string): void;
}

export function createEarlyTyping(pendingTab: () => string | null): EarlyTyping {
    const typed = shallowRef<ReadonlyMap<string, string>>(new Map());
    const holds = shallowRef(0);
    const composing = shallowRef(false);
    const taken = shallowRef(0);
    const set = (target: string, text: string): void => {
        if ((typed.value.get(target) ?? "") === text) return;
        const next = new Map(typed.value);
        if (text === "") next.delete(target);
        else next.set(target, text);
        typed.value = next;
    };
    return {
        target: computed(() => pendingTab() ?? (holds.value > 0 ? NO_TAB : null)),
        waiting: computed(() => [...typed.value.keys()].filter((id) => id !== NO_TAB)),
        composing,
        taken,
        textOf: (target) => typed.value.get(target) ?? "",
        write: (target, text) => {
            // 收件人已经换成标签，输入框的事件却还写着“没有标签”：归给这个标签。
            const pending = pendingTab();
            if (target === NO_TAB && pending !== null) {
                set(NO_TAB, "");
                set(pending, text);
            } else {
                set(target, text);
            }
        },
        take: (tabId) => {
            const text = typed.value.get(tabId) ?? "";
            set(tabId, "");
            if (text !== "") taken.value += 1;
            return text;
        },
        hold: () => {
            holds.value += 1;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                holds.value -= 1;
                if (holds.value === 0) set(NO_TAB, "");
            };
        },
        adopt: (tabId) => {
            const held = typed.value.get(NO_TAB) ?? "";
            if (held === "") return;
            set(tabId, (typed.value.get(tabId) ?? "") + held);
            set(NO_TAB, "");
        },
    };
}
