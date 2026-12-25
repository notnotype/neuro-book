/**
 * 正文还没读出来就先敲的字（docs/specs/workbench/editor.md 输出 29）。打开一个没读过的文件时，标签已经换过去、控件却还没有正文可放，
 * 这段时间没有能打字的地方，浏览器会把按键丢掉。这里替它收着：`EditorHost.vue` 有一个看不见的输入框，等的时候焦点在那里（输入法照常
 * 组字），正文到了由编辑器区把字写进光标处、把焦点交过去。
 *
 * 字按标签记：等的时候又切去别的标签，先前敲的仍归先前那个标签，它的正文到了照样写进去。还没有标签时（地址还在查、文件还在建）按“哪一次
 * 打开”记（`hold`）：连着点开两章，两次敲的字各归各的，各自查到地址（`expect`）、标签开出来时交给它。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {EditorTypingHold} from "../shared/contracts";

/** 还没有标签的一次打开的收件人：标签 id 不会以它开头。 */
const HOLD_PREFIX = "hold:";
export const isHold = (target: string | null): boolean => target?.startsWith(HOLD_PREFIX) === true;

export interface EarlyTyping {
    /** 此刻敲的字归谁：标签 id 或一次打开，不用收时为 null。组件据此把焦点放进输入框。 */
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
    hold(): EditorTypingHold;
    /**
     * 焦点落到了编辑器区之外，`typing` 是落在能打字的地方（目录的起名框、搜索框）。`hold` 期间去了那里，随后打开的标签不再要焦点：
     * 作者正在那边敲字，这时把焦点抢回来会让字落错地方，起名框还会因为失焦而关掉。最后一次说了算。
     */
    movedOut(typing: boolean): void;
    /**
     * 这个地址的标签开出来了：等着它的那次打开收着的字归它。返回这个标签要不要得焦点；不要的情形是作者去了别处打字，或者又点开了
     * 另一个还没开出来的文件。
     */
    adopt(tabId: string, address: string): boolean;
}

interface Hold {
    readonly id: string;
    address: string | null;
}

export function createEarlyTyping(pendingTab: () => string | null): EarlyTyping {
    const typed = shallowRef<ReadonlyMap<string, string>>(new Map());
    /** 还没有标签接手的几次打开，后来的在后。 */
    const holds = shallowRef<readonly Hold[]>([]);
    /** 已经有标签接手的：输入框换收件人比这里晚一拍，这之间的事件还写着旧的。`before` 是标签里本来就收着的。 */
    const adopted = new Map<string, {readonly tabId: string; readonly before: string}>();
    const away = shallowRef(false);
    const composing = shallowRef(false);
    const taken = shallowRef(0);
    let serial = 0;
    const set = (target: string, text: string): void => {
        if ((typed.value.get(target) ?? "") === text) return;
        const next = new Map(typed.value);
        if (text === "") next.delete(target);
        else next.set(target, text);
        typed.value = next;
    };
    const drop = (hold: Hold): void => {
        holds.value = holds.value.filter((item) => item !== hold);
    };
    return {
        target: computed(() => holds.value.at(-1)?.id ?? pendingTab()),
        waiting: computed(() => [...typed.value.keys()].filter((id) => !isHold(id))),
        composing,
        taken,
        textOf: (target) => typed.value.get(target) ?? "",
        write: (target, text) => {
            const heir = adopted.get(target);
            if (heir !== undefined) set(heir.tabId, heir.before + text);
            else if (!isHold(target) || holds.value.some((hold) => hold.id === target)) set(target, text);
        },
        take: (tabId) => {
            const text = typed.value.get(tabId) ?? "";
            set(tabId, "");
            for (const [id, heir] of adopted) if (heir.tabId === tabId) adopted.delete(id);
            if (text !== "") taken.value += 1;
            return text;
        },
        movedOut: (typing) => {
            away.value = typing && holds.value.length > 0;
        },
        hold: () => {
            serial += 1;
            const hold: Hold = {id: `${HOLD_PREFIX}${String(serial)}`, address: null};
            holds.value = [...holds.value, hold];
            // 作者刚点开了这一个：之前去过哪里都不算了。
            away.value = false;
            return {
                expect: (address) => {
                    hold.address = address;
                },
                release: () => {
                    drop(hold);
                    set(hold.id, "");
                },
            };
        },
        adopt: (tabId, address) => {
            const hold = holds.value.find((item) => item.address === address);
            if (hold === undefined) return true;
            const last = holds.value.at(-1) === hold;
            const held = typed.value.get(hold.id) ?? "";
            const before = typed.value.get(tabId) ?? "";
            adopted.set(hold.id, {tabId, before});
            set(tabId, before + held);
            set(hold.id, "");
            drop(hold);
            return last && !away.value;
        },
    };
}
