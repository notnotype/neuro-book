/**
 * 因果景五个页签的前后台生命周期（docs/specs/plot/causal-net.md 的“因果景的五个页签”）：
 * 页签保留已挂载实例，但离开前台时收起或关闭传送到页面顶层的浮窗、释放后台读取句柄并保留上次读到的快照。
 */

import {computed, inject, shallowRef, watch} from "vue";
import type {ComputedRef, InjectionKey} from "vue";

import type {CausalHubTab} from "./pages";

/** 枢纽此刻在前面的页签；不在枢纽里（单独的页、章节编排）时没有提供。 */
export const HUB_TAB_KEY: InjectionKey<ComputedRef<CausalHubTab>> = Symbol("nbook.plot.hub-tab");

/** 在 `setup` 里调用。返回该页签此刻是否在前台；不在枢纽里时恒为真。 */
export function useHubActive(tab: CausalHubTab): ComputedRef<boolean> {
    const current = inject(HUB_TAB_KEY, null);
    return computed(() => current === null || current.value === tab);
}

/**
 * 后台页签把读取输入切为 null 释放读取层句柄期间，继续给出最后一次读到的数据：
 * 切回前台时立即展示已有内容、不闪回空白加载占位，等重读返回后无缝换上最新结果。
 */
export function useKeptHubRead<S extends {readonly data: unknown; readonly error: unknown; readonly stale: boolean}>(read: ComputedRef<S | null> | (() => S | null)): ComputedRef<S | null> {
    const get = typeof read === "function" ? read : () => read.value;
    const last = shallowRef<S | null>(null);
    watch(get, (value) => {
        if (value !== null && value.data !== undefined) last.value = value;
    }, {immediate: true});
    return computed(() => {
        const value = get();
        if (value !== null && (value.data !== undefined || value.error !== null)) return value;
        return last.value === null ? value : {...last.value, stale: true};
    });
}

/** 在 `setup` 里调用。返回窗口此刻画不画：离开页签时没填过的直接关掉，填了一半的收起来、回来再画。 */
export function useHubWindow(options: {readonly tab: CausalHubTab; readonly open: () => boolean; readonly dirty: () => boolean; readonly close: () => void}): ComputedRef<boolean> {
    const front = useHubActive(options.tab);
    watch(front, (now) => {
        if (!now && options.open() && !options.dirty()) options.close();
    });
    return computed(() => options.open() && front.value);
}
