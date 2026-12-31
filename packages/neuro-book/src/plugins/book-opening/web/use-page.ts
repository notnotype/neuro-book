/** 页面此刻要不要减弱动效：画布上的相位不能写在样式里，只能读出来交给引擎。 */

import {onBeforeUnmount, ref} from "vue";
import type {Ref} from "vue";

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
