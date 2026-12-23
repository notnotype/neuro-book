/**
 * 章节目录里“N 拍与一行微摘”的来源登记处（`chapterDigestsKey`，docs/specs/canon/author-ui.md 的“章节目录”）：canon 不认识拍，
 * 由剧情插件登记一个来源。只认最后登记的一个；没有来源时目录只有章名与字数。
 */

import {computed, shallowRef} from "vue";
import type {ComputedRef} from "vue";

import type {ChapterDigest, ChapterDigests, ChapterDigestSource} from "../shared/contracts";

const NONE: ReadonlyMap<string, ChapterDigest> = new Map();

export interface ChapterDigestRegistry extends ChapterDigests {
    /** 按章 id；来源还没读到或没有来源时是空表。 */
    readonly digests: ComputedRef<ReadonlyMap<string, ChapterDigest>>;
    /** 目录看得见了：让来源开始读。没有来源时不做什么，来源晚到时补上这一次。 */
    want(): void;
}

export function createChapterDigests(): ChapterDigestRegistry {
    const source = shallowRef<ChapterDigestSource | null>(null);
    let wanted = false;
    return {
        digests: computed(() => source.value?.digests() ?? NONE),
        want() {
            wanted = true;
            source.value?.want();
        },
        register(next) {
            source.value = next;
            if (wanted) next.want();
            return () => {
                if (source.value === next) source.value = null;
            };
        },
    };
}
