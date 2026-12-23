/** `ChaptersView` 交给它的每一层（`ChaptersBranch.vue`）的状态与动作：层数不定，逐层传属性会把同一组写很多遍。 */

import type {InjectionKey, Ref} from "vue";

import type {ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import type {useCanonText} from "../../text";
import {formatCount, shortCount} from "./chapters-outline";

export interface ChaptersTree {
    readonly counts: Readonly<Ref<Readonly<Record<string, WordCount>>>>;
    readonly digests: Readonly<Ref<Readonly<Record<string, ChapterDigest>>>>;
    readonly active: Readonly<Ref<string | null>>;
    /** 每章都带微摘；为假时只有当前章带。 */
    readonly outlined: Readonly<Ref<boolean>>;
    /** 键盘焦点所在的行 id。 */
    readonly focus: Readonly<Ref<string | null>>;
    expanded(key: string): boolean;
    domId(row: string): string;
    press(row: string): void;
}

/** 卷头与底栏的合计：一万起按语言的大单位写（11.4万字、114k words），以下写完整的数。 */
export function wordsSum(text: ReturnType<typeof useCanonText>, words: number): string {
    const short = shortCount(words, Number(text("chapterOutline.shortScale")));
    return short === null ? text("chapterOutline.words", {count: words, value: formatCount(words)}) : text("chapterOutline.wordsShort", {value: short});
}

export const chaptersTreeKey: InjectionKey<ChaptersTree> = Symbol("canon-chapters-tree");
