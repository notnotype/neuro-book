/** 节拍、细纲两页上刚变的那几条：和这一章上一次的汇总比出来，亮一下就算看过。 */

import {computed, onScopeDispose, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {ChapterOutline} from "../../core/outline";
import {beatLooks, touchedBeats} from "./chapter-outline-view";

/** 亮着的时间，同 `ChapterItemRow.vue` 与 `ChapterOutlinePane.vue` 里那段渐隐。 */
export const TOUCHED_MS = 1500;
const NONE: ReadonlySet<string> = new Set();

/**
 * `outline` 是这一章的汇总（等着换章时为 null），`scope` 是哪一章、按哪条线，`shown` 是这一页正画着（或它的卡单独浮着）。
 * 一章第一次读到时只记下来，不算变：整章都亮等于没标。在组件的 `setup` 里调用。
 */
export function useTouchedBeats(options: {readonly outline: Readonly<Ref<ChapterOutline | null>>; readonly scope: Readonly<Ref<string>>; readonly shown: Readonly<Ref<boolean>>}): {
    /** 正亮着的。 */
    readonly lit: ComputedRef<ReadonlySet<string>>;
    /** 变过、还没去看。 */
    readonly waiting: ComputedRef<boolean>;
} {
    const looks = new Map<string, ReadonlyMap<string, string>>();
    const touched = shallowRef<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
    const put = (scope: string, beats: ReadonlySet<string>): void => void (touched.value = new Map([...touched.value, [scope, beats]]));
    watch(options.outline, (outline) => {
        if (outline === null) return;
        const scope = options.scope.value;
        const now = beatLooks(outline.groups);
        const before = looks.get(scope);
        looks.set(scope, now);
        if (before === undefined) return;
        const next = new Set([...(touched.value.get(scope) ?? []), ...touchedBeats(before, now)].filter((beat) => now.has(beat)));
        put(scope, next);
    }, {immediate: true});
    const here = computed(() => touched.value.get(options.scope.value) ?? NONE);
    const lit = computed(() => (options.shown.value ? here.value : NONE));
    let timer: ReturnType<typeof setTimeout> | undefined;
    // 亮着的时候又变了一条：重新计时，旧的几条多亮一会儿，不各自一闪一闪。
    watch(lit, (now) => {
        clearTimeout(timer);
        if (now.size === 0) return;
        const scope = options.scope.value;
        timer = setTimeout(() => put(scope, NONE), TOUCHED_MS);
    });
    onScopeDispose(() => clearTimeout(timer));
    return {lit, waiting: computed(() => !options.shown.value && here.value.size > 0)};
}
