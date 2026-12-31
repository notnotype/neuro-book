/** 页面此刻是不是暗色。能写进样式的写进样式；画布上的颜色、随明暗换一套数据的样张才读它。 */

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
