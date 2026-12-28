/**
 * 多行标签时给每行打头的标签外框标 `data-line-start`，样式据此不画行首那条竖线（EditorTabBar.md 的“外观”）。
 * 换行由 flex-wrap 决定，CSS 选不到行首，只能按排版结果量；`TabStrip` 拖动时自己重排、不经这里的属性，所以看 DOM 变化。
 */

import {inject, onBeforeUnmount, onMounted, watch} from "vue";

import {watchSize, watchSizeKey} from "./use-tab-row";

export function useLineStarts(root: () => HTMLElement | null, wrap: () => boolean): void {
    const sizes = inject(watchSizeKey, watchSize);
    let stop: (() => void) | null = null;

    const mark = (): void => {
        let top: number | null = null;
        for (const frame of root()?.querySelectorAll<HTMLElement>(".nb-tab-frame") ?? []) {
            frame.toggleAttribute("data-line-start", wrap() && frame.offsetTop !== top);
            top = frame.offsetTop;
        }
    };
    const start = (): void => {
        stop?.();
        stop = null;
        mark();
        const element = root();
        if (element === null || !wrap()) return;
        const mutations = new MutationObserver(mark);
        // 不看属性：`mark` 自己写的就是属性。名字变长会让换行的位置跟着变，所以看文字。
        mutations.observe(element, {childList: true, characterData: true, subtree: true});
        const resized = sizes([element], mark);
        stop = () => {
            mutations.disconnect();
            resized();
        };
    };

    onMounted(start);
    watch(wrap, start, {flush: "post"});
    onBeforeUnmount(() => stop?.());
}
