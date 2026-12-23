/**
 * 编排景右岛的调度（docs/specs/plot/chapter-arrange.md 输出 29）：右岛是“本章剧情”视图的位置，在编排景里换成三个页签：本章剧情、
 * 未讲拍、伏笔构想。
 *
 * 未讲拍与伏笔构想属于编排页：拍要从右岛拖进画布、构想要与画布下的丝弦共用一份账本与编辑抽屉。所以右岛只给两个空容器
 * （`poolHost`、`ideasHost`），由编排页把内容 `Teleport` 进去；岛不在编排景里时 `hosted` 为假，编排页用自己的侧栏。
 * 右岛开合、画成岛还是浮窗归工作台，这里只经命令开合。
 */

import {computed, shallowRef} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

export type ArrangeIslandTab = "cheat" | "pool" | "ideas";

/** 编排页交给右岛用的：当前章、换章，与页签上的数。 */
export interface ArrangeIslandPage {
    readonly chapter: () => string | null;
    goChapter(chapter: string): void;
    readonly untold: () => number;
    readonly ideas: () => number;
}

export interface ArrangeIslandController {
    /** 窗口在编排景里，编排页的侧栏内容归右岛。 */
    readonly hosted: ComputedRef<boolean>;
    /** 右岛开着。 */
    readonly visible: ComputedRef<boolean>;
    readonly tab: ShallowRef<ArrangeIslandTab>;
    /** 两个容器是右岛渲染的元素；这个文件也在没有 DOM 类型的检查范围里，写成 `object`，编排页用 `instanceof HTMLElement` 取。 */
    readonly poolHost: ShallowRef<object | null>;
    readonly ideasHost: ShallowRef<object | null>;
    readonly page: ShallowRef<ArrangeIslandPage | null>;
    /** 换到这一页；右岛收着时打开。 */
    show(tab: ArrangeIslandTab): void;
    close(): void;
}

export interface ArrangeIslandOptions {
    readonly hosted: () => boolean;
    readonly visible: () => boolean;
    /** 打开收着的、或收起开着的右岛。 */
    readonly toggle: () => void;
}

export function createArrangeIsland(options: ArrangeIslandOptions): ArrangeIslandController {
    const hosted = computed(options.hosted);
    const visible = computed(() => hosted.value && options.visible());
    const tab = shallowRef<ArrangeIslandTab>("pool");
    return {
        hosted,
        visible,
        tab,
        poolHost: shallowRef(null),
        ideasHost: shallowRef(null),
        page: shallowRef(null),
        show(next) {
            tab.value = next;
            if (hosted.value && !visible.value) options.toggle();
        },
        close() {
            if (visible.value) options.toggle();
        },
    };
}
