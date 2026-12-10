import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import type {Ref} from "vue";

import {COMPACT_MAX_WIDTH, DRAWER_MAX_WIDTH, HEADER_TIGHT_MAX_WIDTH, KEYBOARD_MIN_LIFT} from "./studio-model";

/**
 * 按工作台根节点的容器宽度（不是窗口宽度）分档，并在手机壳里跟踪软键盘。
 *
 * 宽度量不到（0，例如无布局引擎的测试环境）时按桌面算：宁可多画一个常驻目录，也不要在读不到尺寸时把整页收成手机壳。
 */
export function useStudioLayout(root: Ref<HTMLElement | null>): {
    width: Ref<number>;
    compact: Ref<boolean>;
    drawerMode: Ref<boolean>;
    tight: Ref<boolean>;
    keyboardLift: Ref<number>;
} {
    const width = ref(0);
    const keyboardLift = ref(0);
    const compact = computed(() => width.value > 0 && width.value <= COMPACT_MAX_WIDTH);
    const drawerMode = computed(() => width.value > 0 && width.value <= DRAWER_MAX_WIDTH);
    const tight = computed(() => width.value > 0 && width.value <= HEADER_TIGHT_MAX_WIDTH);
    let observer: ResizeObserver | null = null;

    function refreshLift(): void {
        const vv = window.visualViewport;
        if (!vv || !compact.value) {
            keyboardLift.value = 0;
            return;
        }
        // 覆盖式软键盘只缩小 visualViewport、不缩小布局视口：差值就是键盘盖住的高度。
        // 页面自己随键盘变矮（resize-content）时差值为 0，工具条已经贴在底边，不再上抬。
        const delta = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        keyboardLift.value = delta > KEYBOARD_MIN_LIFT ? delta : 0;
    }

    onMounted(() => {
        const el = root.value;
        if (el) {
            width.value = Math.round(el.getBoundingClientRect().width);
            if (typeof ResizeObserver !== "undefined") {
                observer = new ResizeObserver((entries) => {
                    const next = entries[0]?.contentRect.width;
                    if (typeof next === "number") width.value = Math.round(next);
                });
                observer.observe(el);
            }
        }
        window.visualViewport?.addEventListener("resize", refreshLift);
        window.visualViewport?.addEventListener("scroll", refreshLift);
        refreshLift();
    });

    onBeforeUnmount(() => {
        observer?.disconnect();
        window.visualViewport?.removeEventListener("resize", refreshLift);
        window.visualViewport?.removeEventListener("scroll", refreshLift);
    });

    watch(compact, refreshLift);

    return {width, compact, drawerMode, tight, keyboardLift};
}
