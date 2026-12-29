/** 历法草稿的撤销与重做：删掉一个月、统一天数、换模板都不先问，按错了退得回来。连着打字算一步。 */

import {computed, shallowRef, watch} from "vue";
import type {Ref} from "vue";

const LIMIT = 100;
/** 停下来超过这么久，再打字算新的一步。 */
const TYPING_PAUSE = 800;

export interface DraftHistory {
    readonly canUndo: Readonly<Ref<boolean>>;
    readonly canRedo: Readonly<Ref<boolean>>;
    undo(): void;
    redo(): void;
    /** 换成另一份存着的：原来那几步对它没有意义。 */
    reset(): void;
}

export function useDraftHistory<T extends object>(draft: Ref<T | null>, typing: () => boolean, now: () => number = Date.now): DraftHistory {
    const past = shallowRef<readonly string[]>([]);
    const future = shallowRef<readonly string[]>([]);
    const written = (): string => JSON.stringify(draft.value);
    let last = written();
    let typedAt: number | null = null;
    watch(draft, () => {
        const next = written();
        if (next === last) return;
        const at = now();
        const same = typing() && typedAt !== null && at - typedAt < TYPING_PAUSE;
        if (!same && last !== "null") past.value = [...past.value, last].slice(-LIMIT);
        typedAt = typing() ? at : null;
        future.value = [];
        last = next;
    }, {deep: true});
    const go = (from: typeof past, to: typeof past): void => {
        const step = from.value.at(-1);
        if (step === undefined) return;
        to.value = [...to.value, last];
        from.value = from.value.slice(0, -1);
        last = step;
        typedAt = null;
        draft.value = JSON.parse(step) as T;
    };
    return {
        canUndo: computed(() => past.value.length > 0),
        canRedo: computed(() => future.value.length > 0),
        undo: () => go(past, future),
        redo: () => go(future, past),
        reset: () => {
            past.value = [];
            future.value = [];
            last = written();
            typedAt = null;
        },
    };
}
