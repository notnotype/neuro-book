/** 左侧栏视图的头按宽度收放按钮：几个视图用同一条线，拖窄时同时收进“⋯”。 */

import {useLayoutExtent} from "@notnotype/nb-layout/vue";
import {computed} from "vue";
import type {ComputedRef, Ref} from "vue";

/** 窄于它时头上的按钮收进“⋯”（docs/specs/ui/workbench-layout.md 输出 52）。 */
export const SIDEBAR_HEAD_COMPACT = 240;

/** `width` 是视图自己的宽；还没量到（没挂上、停放着）时是 null，按宽的画。头上东西多、在 240 就已经挤的视图给更大的 `below`。 */
export function useSidebarWidth(root: Readonly<Ref<HTMLElement | null>>, below = SIDEBAR_HEAD_COMPACT): {readonly width: ComputedRef<number | null>; readonly compact: ComputedRef<boolean>} {
    const extent = useLayoutExtent(root);
    const width = computed(() => {
        const now = extent.value?.width ?? 0;
        return now === 0 ? null : now;
    });
    return {width, compact: computed(() => width.value !== null && width.value < below)};
}
