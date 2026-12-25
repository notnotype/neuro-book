/**
 * 因果景四个页签里的窗口（docs/specs/plot/causal-net.md 的“因果景的四个页签”）：页签都留着实例，窗口却画在页面最上面，
 * 换了页签还浮着就盖住别的页签、几个页签各开一个会叠起来。窗口只在自己的页签在前面时画。
 */

import {computed, inject, watch} from "vue";
import type {ComputedRef, InjectionKey} from "vue";

import type {CausalHubTab} from "./pages";

/** 枢纽此刻在前面的页签；不在枢纽里（单独的页、章节编排）时没有提供。 */
export const HUB_TAB_KEY: InjectionKey<ComputedRef<CausalHubTab>> = Symbol("nbook.plot.hub-tab");

/** 在 `setup` 里调用。返回窗口此刻画不画：离开页签时没填过的直接关掉，填了一半的收起来、回来再画。 */
export function useHubWindow(options: {readonly tab: CausalHubTab; readonly open: () => boolean; readonly dirty: () => boolean; readonly close: () => void}): ComputedRef<boolean> {
    const current = inject(HUB_TAB_KEY, null);
    const front = computed(() => current === null || current.value === options.tab);
    watch(front, (now) => {
        if (!now && options.open() && !options.dirty()) options.close();
    });
    return computed(() => options.open() && front.value);
}
