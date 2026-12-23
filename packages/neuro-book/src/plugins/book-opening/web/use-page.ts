/** 页面此刻的明暗与减弱动效：画布上的颜色与相位不能写在样式里，只能读出来交给引擎。 */

import {onBeforeUnmount, ref} from "vue";
import type {Ref} from "vue";

export function usePageDark(): Readonly<Ref<boolean>> {
    const root = document.documentElement;
    const read = (): boolean => root.dataset.nbAppearance === "dark";
    const dark = ref(read());
    const observer = new MutationObserver(() => {
        dark.value = read();
    });
    observer.observe(root, {attributes: true, attributeFilter: ["data-nb-appearance"]});
    onBeforeUnmount(() => observer.disconnect());
    return dark;
}

export function useReducedMotion(): Readonly<Ref<boolean>> {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = ref(media.matches);
    const update = (): void => {
        reduced.value = media.matches;
    };
    media.addEventListener("change", update);
    onBeforeUnmount(() => media.removeEventListener("change", update));
    return reduced;
}
