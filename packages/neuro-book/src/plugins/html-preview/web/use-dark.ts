/** 应用此刻是不是暗色：主题解析完写在文档根上的 `data-nb-appearance`（外观选“跟随系统”时它已经是算好的那一档）。 */

import {onBeforeUnmount, ref} from "vue";
import type {Ref} from "vue";

export function useAppDark(): Readonly<Ref<boolean>> {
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
