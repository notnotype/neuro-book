/** 写“已用时”的界面共用的钟。 */

import {onScopeDispose, ref, watch} from "vue";
import type {Ref} from "vue";

/** 每秒走一格的钟，`active` 为假时停着。在 `setup` 里调用。 */
export function useSecondClock(active: () => boolean): Readonly<Ref<number>> {
    const now = ref(Date.now());
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = (): void => {
        if (timer !== null) clearInterval(timer);
        timer = null;
    };
    watch(active, (running) => {
        now.value = Date.now();
        stop();
        if (running) {
            timer = setInterval(() => {
                now.value = Date.now();
            }, 1000);
        }
    }, {immediate: true});
    onScopeDispose(stop);
    return now;
}
