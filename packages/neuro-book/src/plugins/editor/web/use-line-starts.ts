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
        const frames = [...(root()?.querySelectorAll<HTMLElement>(".nb-tab-frame") ?? [])];
        if (!wrap()) {
            for (const frame of frames) {
                if (frame.hasAttribute("data-line-start")) frame.removeAttribute("data-line-start");
            }
            return;
        }
        // 读-写分离：先收集全部 offsetTop，再统一更新属性，避免循环内交错读写导致逐项强制回流。
        const tops = frames.map((frame) => frame.offsetTop);
        let top: number | null = null;
        for (let i = 0; i < frames.length; i += 1) {
            const frame = frames[i]!;
            const nextTop = tops[i]!;
            const isStart = nextTop !== top;
            if (frame.hasAttribute("data-line-start") !== isStart) frame.toggleAttribute("data-line-start", isStart);
            top = nextTop;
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
