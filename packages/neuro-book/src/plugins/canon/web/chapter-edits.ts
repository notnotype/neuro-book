/** 章与卷的改动的来源登记处（`chapterEditsKey`）：canon 只读活页夹，写入由剧情插件登记；没有来源时目录是只读的。 */

import type {ShallowRef} from "vue";

import type {ChapterEdits, ChapterEditSource} from "../shared/contracts";
import {createSourceSlot} from "./source-slot";

export interface ChapterEditRegistry extends ChapterEdits {
    readonly source: Readonly<ShallowRef<ChapterEditSource | null>>;
}

export function createChapterEdits(): ChapterEditRegistry {
    const slot = createSourceSlot<ChapterEditSource>();
    return {source: slot.source, register: slot.register};
}
