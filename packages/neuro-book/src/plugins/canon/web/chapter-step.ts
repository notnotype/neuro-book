/**
 * 编辑器里开着的这一章，前后各是哪一章：按目录从上到下的次序（同章节视图，`chapters-outline.ts`），不按编号。开着的不是章节正文时两边都没有。
 *
 * 只在开着章节时读章表，读取层替它保持新的；重读的那一会儿留着上一份，换章的按钮不闪一下灰。
 */

import {computed, shallowRef, watch} from "vue";
import type {ComputedRef} from "vue";

import type {CanonOutputs} from "../shared/contracts";
import {buildOutline, chapterOfAddress, chaptersToRead} from "./components/chapters/chapters-outline";
import type {CanonWorld} from "./world";

export interface ChapterStep {
    readonly previous: ComputedRef<string | null>;
    readonly next: ComputedRef<string | null>;
    release(): void;
}

/** `chapters` 里 `active` 往前或往后一章；到头了、或 `active` 不在里面时为 null。 */
export function neighbourChapter(chapters: readonly string[], active: string | null, step: -1 | 1): string | null {
    const at = active === null ? -1 : chapters.indexOf(active);
    return at < 0 ? null : chapters[at + step] ?? null;
}

export function createChapterStep(world: CanonWorld | null, activeAddress: () => string | null): ChapterStep {
    const active = computed(() => {
        const address = activeAddress();
        return address === null ? null : chapterOfAddress(address);
    });
    const table = shallowRef<CanonOutputs["chapters"] | null>(null);
    const stop = watch(() => active.value !== null, (wanted, _was, onCleanup) => {
        if (!wanted || world === null) return;
        const read = world.read("chapters", {});
        const stopRead = watch(() => read.state.value.data, (data) => {
            if (data !== undefined) table.value = data;
        }, {immediate: true});
        onCleanup(() => {
            stopRead();
            read.release();
        });
    }, {immediate: true});
    const order = computed(() => (table.value === null ? [] : chaptersToRead(buildOutline(table.value.items, table.value.groups), [], null)));
    return {
        previous: computed(() => neighbourChapter(order.value, active.value, -1)),
        next: computed(() => neighbourChapter(order.value, active.value, 1)),
        release: stop,
    };
}
