import {onScopeDispose, ref, watch} from "vue";
import type {Ref} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

/** 存得比这还快就不写“正在存”。 */
const SHOW_AFTER_MS = 500;
/** 写上以后，停下来这么久才换回去：一直写着时两次存之间只停几十毫秒。 */
const HIDE_AFTER_MS = 700;

/**
 * 底栏要不要写“正在存”。一直写着时每两秒存一次，照实换字会在眼角一闪一闪；这里让它晚一点出现、晚一点消失，中间不来回换。
 * 没存上、别处改过不走这里，马上写。在组件的 `setup` 里调用。
 */
export function useCalmSaving(busy: Readonly<Ref<boolean>>, clock: RuntimeClock = systemClock): Readonly<Ref<boolean>> {
    const shown = ref(false);
    let cancel: (() => void) | null = null;
    watch(busy, (now) => {
        cancel?.();
        cancel = now === shown.value ? null : clock.schedule(() => (shown.value = now), now ? SHOW_AFTER_MS : HIDE_AFTER_MS);
    }, {immediate: true, flush: "sync"});
    onScopeDispose(() => cancel?.());
    return shown;
}
