/**
 * 章节目录里“N 拍与一行微摘”的来源登记处（`chapterDigestsKey`，docs/specs/canon/author-ui.md 的“章节目录”）：canon 不认识拍，
 * 由剧情插件登记一个来源；没有来源时目录只有章名与字数。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import type {ChapterDigest, ChapterDigests, ChapterDigestSource} from "../shared/contracts";
import {createSourceSlot} from "./source-slot";

const NONE: ReadonlyMap<string, ChapterDigest> = new Map();

export interface ChapterDigestRegistry extends ChapterDigests {
    /** 按章 id；来源还没读到或没有来源时是空表。 */
    readonly digests: ComputedRef<ReadonlyMap<string, ChapterDigest>>;
    want(): void;
}

export function createChapterDigests(): ChapterDigestRegistry {
    const slot = createSourceSlot<ChapterDigestSource>();
    return {digests: computed(() => slot.source.value?.digests() ?? NONE), want: slot.want, register: slot.register};
}
