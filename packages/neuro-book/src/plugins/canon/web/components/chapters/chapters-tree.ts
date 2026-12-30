/** `ChaptersView` 交给它的每一层（`ChaptersBranch.vue`）的状态与动作：层数不定，逐层传属性会把同一组写很多遍。 */

import type {InjectionKey, Ref} from "vue";

import type {ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import type {useCanonText} from "../../text";
import {formatCount, shortCount} from "./chapters-outline";
import type {ChaptersDensity} from "./chapters-options";
import type {ChapterHit} from "./chapters-search";

/** 正在起名的那一处：改一项的名字，或新建时插在目录里的一行。 */
export type OutlineEdit =
    | {readonly mode: "rename"; readonly kind: "chapter" | "volume"; readonly id: string; readonly title: string}
    /** `parent` 是放在哪一卷里（null 是根），`after` 是紧跟在哪一项后面（null 是这一层的末尾）。 */
    | {readonly mode: "create"; readonly kind: "chapter" | "volume"; readonly parent: string | null; readonly after: string | null};

export interface ChaptersTree {
    readonly counts: Readonly<Ref<Readonly<Record<string, WordCount>>>>;
    readonly digests: Readonly<Ref<Readonly<Record<string, ChapterDigest>>>>;
    readonly active: Readonly<Ref<string | null>>;
    readonly density: Readonly<Ref<ChaptersDensity>>;
    /** 正在查找的字；没在查找时是空串。 */
    readonly query: Readonly<Ref<string>>;
    /** 这一章怎样命中；没在查找、或因卷名命中留下时为 null。 */
    hitOf(chapter: string): ChapterHit | null;
    /** 拍点清单此刻开着没有：当前章、就地偷看的章、刚离开还没收起的章。 */
    beatsOpen(chapter: string): boolean;
    toggleBeats(chapter: string): void;
    /** 刚离开、暂时留着当前章的高度的章（`use-chapter-settle.ts`）。 */
    readonly lingering: Readonly<Ref<ReadonlySet<string>>>;
    /** 点了这一章清单里的第几拍（从 0 数）。 */
    pickBeat(chapter: string, at: number): void;
    /** 行尾“⋯”：开这一行的菜单。 */
    openRowMenu(row: string, anchor: HTMLElement): void;
    /** 键盘焦点所在的行 id。 */
    readonly focus: Readonly<Ref<string | null>>;
    readonly edit: Readonly<Ref<OutlineEdit | null>>;
    /** 起名输入框里的字、当前的毛病与是否在提交。 */
    readonly name: Ref<string>;
    readonly nameError: Readonly<Ref<string | null>>;
    readonly naming: Readonly<Ref<boolean>>;
    /** 新建时空着会得到的名字。 */
    readonly placeholder: Readonly<Ref<string>>;
    /** 刚改好名字、新目录还没读回来的那一项：先显示新名字，不闪回旧的。 */
    readonly renamed: Readonly<Ref<{readonly id: string; readonly title: string} | null>>;
    /** 目录多选集合（行 id，正交于编辑器当前章 `active`；供 `v-memo` 只读 `has(id)` 布尔值）。 */
    readonly selectedSet: Readonly<Ref<ReadonlySet<string>>>;
    /** 正在被拖拽的一批行 id 集合。 */
    readonly draggedSet: Readonly<Ref<ReadonlySet<string>>>;
    /** 刚放下、刚建好或刚撤销归位的行 id 集合：亮一下。 */
    readonly landedSet: Readonly<Ref<ReadonlySet<string>>>;
    /** 右键菜单开着时它针对的那一行：指针进了菜单，这一行仍亮着。 */
    readonly menuFor: Readonly<Ref<string | null>>;
    /** `enter` 是按了 Enter，`blur` 是点到了别处。 */
    commitName(via: "enter" | "blur"): void;
    cancelName(): void;
    expanded(key: string): boolean;
    domId(row: string): string;
    press(row: string, event: MouseEvent): void;
    keep(row: string, event: MouseEvent): void;
}

/** 一章的字数怎么写。 */
export interface ChapterWords {
    readonly state: "ready" | "unavailable" | "pending";
    readonly label: string;
    readonly hint?: string;
}

/** 有字写字数，没字写“细纲”（`outlined`，已经排了拍）或“未写”，读不出来写“—”，还没读到时由界面画占位小条。 */
export function chapterWords(text: ReturnType<typeof useCanonText>, count: WordCount | undefined, outlined: boolean): ChapterWords {
    if (count === undefined) return {state: "pending", label: ""};
    if (count.kind === "unavailable") return {state: "unavailable", label: "—", hint: text("chapterOutline.wordsUnavailable")};
    if (count.words === 0) return {state: "ready", label: text(outlined ? "chapterOutline.outlineOnly" : "chapterOutline.blank")};
    return {state: "ready", label: text("chapterOutline.words", {count: count.words, value: formatCount(count.words)})};
}

/** 卷头与底栏的合计：一万起按语言的大单位写（11.4万字、114k words），以下写完整的数。 */
export function wordsSum(text: ReturnType<typeof useCanonText>, words: number): string {
    const short = shortCount(words, Number(text("chapterOutline.shortScale")));
    return short === null ? text("chapterOutline.words", {count: words, value: formatCount(words)}) : text("chapterOutline.wordsShort", {value: short});
}

export const chaptersTreeKey: InjectionKey<ChaptersTree> = Symbol("canon-chapters-tree");
