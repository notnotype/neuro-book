/**
 * 外壳按容器宽度分的版：手机、能不能双页对开、阅读方式的降级。看容器宽而不是视口宽：阅读器可以嵌在 Lab 的画布、
 * 应用的面板里，视口宽不代表它拿到的宽。
 */

import {computed, onBeforeUnmount, onMounted, ref} from "vue";
import type {Ref} from "vue";

import {MOBILE_BREAKPOINT_PX, SPREAD_MIN_WIDTH_PX} from "../../layout";
import type {ReadingMode} from "../../prefs";

export function useShellLayout(options: {
    readonly root: Ref<HTMLElement | null>;
    readonly mode: () => ReadingMode;
    /** 并栏的评论抽屉开着：正文列让出右侧，放不下两页，对开降成单页。 */
    readonly dockOpen: () => boolean;
}) {
    const containerWidth = ref(typeof window === "undefined" ? 1440 : window.innerWidth);
    let observer: ResizeObserver | null = null;

    onMounted(() => {
        const root = options.root.value;
        if (root === null) return;
        // 布局还没算出来（宽为 0）时退回视口宽，免得首帧被当成手机闪一下。
        containerWidth.value = root.clientWidth || window.innerWidth;
        if (typeof ResizeObserver === "undefined") return;
        observer = new ResizeObserver((entries) => {
            const width = entries[0]?.contentRect.width;
            if (typeof width === "number" && width > 0) containerWidth.value = Math.round(width);
        });
        observer.observe(root);
    });
    onBeforeUnmount(() => observer?.disconnect());

    const isMobile = computed(() => containerWidth.value <= MOBILE_BREAKPOINT_PX);
    const canSpread = computed(() => !isMobile.value && containerWidth.value >= SPREAD_MIN_WIDTH_PX && !options.dockOpen());
    const effectiveMode = computed<ReadingMode>(() => (options.mode() === "paged-spread" && !canSpread.value ? "paged-single" : options.mode()));
    const isPaged = computed(() => effectiveMode.value !== "scroll");

    return {isMobile, canSpread, effectiveMode, isPaged};
}
