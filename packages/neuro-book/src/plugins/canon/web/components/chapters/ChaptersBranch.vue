<script setup lang="ts">
/**
 * 章节目录的一层（`ChaptersView.md`）：卷与章的行，卷里再画一层自己。只管画；焦点、键盘、开合与读数都从 `ChaptersView`
 * 注入，点击也交回它。
 */
import {computed, inject} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import {useCanonText} from "../../text";
import {chapterRowId, chapterProgress, formatCount, nodeId, outlineTotals} from "./chapters-outline";
import type {ChapterProgress, OutlineChapter, OutlineGroup, OutlineNode} from "./chapters-outline";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";
import OutlineNameInput from "./OutlineNameInput.vue";

defineOptions({name: "ChaptersBranch"});

/** `parent` 是这一层所在的卷的键，根为 null：新建的那一行按它认自己插在哪一层。 */
const props = defineProps<{nodes: readonly OutlineNode[]; depth: number; parent: string | null}>();

const tree = inject(chaptersTreeKey)!;
const text = useCanonText();
const port = useText();

const renamedTo = (node: OutlineNode): string | null => (tree.renamed.value?.id === nodeId(node) ? tree.renamed.value.title : null);
const renaming = (node: OutlineNode): boolean => tree.edit.value?.mode === "rename" && tree.edit.value.id === nodeId(node);
type Item = OutlineNode | {readonly kind: "draft"; readonly of: "chapter" | "volume"};
/** 这一层要画的：卷与章，正在新建时在它的位置插一行输入框。 */
const items = computed((): readonly Item[] => {
    const edit = tree.edit.value;
    if (edit?.mode !== "create" || edit.parent !== props.parent) return props.nodes;
    const at = edit.after === null ? -1 : props.nodes.findIndex((node) => nodeId(node) === edit.after);
    const end = at < 0 ? props.nodes.length : at + 1;
    return [...props.nodes.slice(0, end), {kind: "draft", of: edit.kind}, ...props.nodes.slice(end)];
});
/** 行的键。要写成一次调用：`v-memo` 把键的表达式原样拼进比较里，直接写三元式会被拆开，比到还没有的那一行上。 */
const keyOf = (node: Item): string => (node.kind === "draft" ? "draft" : nodeId(node));
const titleOf = (node: OutlineChapter): string => renamedTo(node) ?? node.title ?? text("chapterOutline.untitled", {index: node.index});
const progressOf = (node: OutlineChapter): ChapterProgress => chapterProgress(tree.counts.value[node.chapter], tree.digests.value[node.chapter]);
const PROGRESS_TEXT = {written: "chapterOutline.progressWritten", writing: "chapterOutline.progressWriting", outline: "chapterOutline.progressOutline", blank: "chapterOutline.progressBlank"} as const;
const progressText = (progress: ChapterProgress): string | undefined => (progress === "pending" ? undefined : text(PROGRESS_TEXT[progress]));

/** 行尾：有字写字数，没字写“细纲”或“未写”，读不出来写“—”，还没读到是占位小条。 */
const endOf = (node: OutlineChapter): {readonly state: "ready" | "unavailable" | "pending"; readonly label: string; readonly hint?: string} => {
    const count = tree.counts.value[node.chapter];
    if (count === undefined) return {state: "pending", label: ""};
    if (count.kind === "unavailable") return {state: "unavailable", label: "—", hint: text("chapterOutline.wordsUnavailable")};
    if (count.words === 0) return {state: "ready", label: text(progressOf(node) === "outline" ? "chapterOutline.outlineOnly" : "chapterOutline.blank")};
    const value = formatCount(count.words);
    return {state: "ready", label: value, hint: text("chapterOutline.words", {count: count.words, value})};
};

const digestOf = (node: OutlineChapter) => {
    const digest = tree.digests.value[node.chapter];
    return digest === undefined || digest.beats === 0 ? null : digest;
};
const digestShown = (node: OutlineChapter): boolean => tree.outlined.value || node.chapter === tree.active.value;

const totalsOf = (node: OutlineGroup) => outlineTotals(node.children, tree.counts.value);
const statsOf = (node: OutlineGroup): string => {
    const chapters = text("chapterOutline.volumeChapters", {count: node.chapters});
    const {words, complete} = totalsOf(node);
    if (!complete || words === 0) return chapters;
    return text("chapterOutline.volumeStats", {chapters, words: wordsSum(text, words)});
};
const draftedOf = (node: OutlineGroup): number => (node.chapters === 0 ? 0 : totalsOf(node).drafted / node.chapters);
const holdsActive = (nodes: readonly OutlineNode[]): boolean => nodes.some((node) => (node.kind === "chapter" ? node.chapter === tree.active.value : holdsActive(node.children)));

/**
 * 一行画出来的样子取决于什么（`v-memo`）：都没变就不重画这一行。一本书几百章，读到一章的字数、挪一次焦点都只该动一两行。
 * 模板里新读一样会变的东西，要在这里补上，否则那一行停在旧的样子。语言也在里面：没重画的行不会再去取文字。
 */
const memoOf = (node: Item, at: number): unknown[] => {
    const place = [port.locale.value, at, items.value.length, props.depth];
    if (node.kind === "draft") return [...place, node.of];
    const id = nodeId(node);
    // 450–1500 章性能红线：只放布尔值（`.has(id)` / `=== id`），严禁将数组或 Set 对象引用放入 `v-memo`。
    const marks = [
        tree.focus.value === id,
        tree.selectedSet.value.has(id),
        tree.draggedSet.value.has(id),
        tree.landedSet.value.has(id),
        tree.menuFor.value === id,
        renaming(node),
        renamedTo(node),
    ];
    if (node.kind === "group") return [...place, ...marks, node, tree.expanded(node.key), statsOf(node), draftedOf(node), holdsActive(node.children)];
    const count = tree.counts.value[node.chapter];
    const digest = tree.digests.value[node.chapter];
    return [
        ...place, ...marks, node.index, node.title, node.chapter === tree.active.value, digestShown(node),
        count?.kind, count?.kind === "ready" ? count.words : null,
        digest?.beats, digest?.written, digest?.line,
    ];
};
</script>

<template>
    <template v-for="(node, at) in items" :key="keyOf(node)" v-memo="memoOf(node, at)">
        <div v-if="node.kind === 'draft'" role="none" :class="node.of === 'volume' ? 'chapters-volume__head' : 'chapters-row'" :style="{'--depth': props.depth}" data-outline-draft>
            <span aria-hidden="true"></span><span v-if="node.of === 'chapter'" aria-hidden="true"></span>
            <OutlineNameInput :kind="node.of" :creating="true" class="chapters-draft__name" />
        </div>
        <div v-else role="none" :class="node.kind === 'group' ? 'chapters-volume' : 'chapters-item'" :data-outline-node="nodeId(node)">
            <template v-if="node.kind === 'group'">
                <div
                    :id="tree.domId(node.key)"
                    role="treeitem"
                    class="chapters-volume__head"
                    :style="{'--depth': props.depth}"
                    :aria-level="props.depth + 1"
                    :aria-setsize="items.length"
                    :aria-posinset="at + 1"
                    aria-selected="false"
                    :aria-expanded="tree.expanded(node.key)"
                    :data-tree-id="node.key"
                    :data-group="node.title"
                    :data-holds-active="holdsActive(node.children) ? '' : undefined"
                    :data-focused="tree.focus.value === node.key ? '' : undefined"
                    :data-dragged="tree.draggedSet.value.has(node.key) ? '' : undefined"
                    :data-landed="tree.landedSet.value.has(node.key) ? '' : undefined"
                    :data-menu-open="tree.menuFor.value === node.key ? '' : undefined"
                    @click="tree.press(node.key, $event)"
                >
                    <span class="chapters-volume__twisty i-lucide-chevron-right" data-tree-toggle aria-hidden="true"></span>
                    <OutlineNameInput v-if="renaming(node)" class="chapters-volume__naming" kind="volume" :creating="false" />
                    <span v-else class="chapters-volume__name" :title="renamedTo(node) ?? node.title">{{ renamedTo(node) ?? node.title }}</span>
                    <span class="chapters-volume__stats" data-volume-stats>{{ statsOf(node) }}</span>
                    <span class="chapters-volume__bar" aria-hidden="true"><span class="chapters-volume__fill" :style="{transform: `scaleX(${String(draftedOf(node))})`}" data-volume-drafted></span></span>
                </div>
                <Transition name="nb-ui-expand">
                    <div v-if="tree.expanded(node.key)" class="nb-ui-expand" role="group">
                        <div class="chapters-volume__body"><ChaptersBranch :nodes="node.children" :depth="props.depth + 1" :parent="node.key" /></div>
                    </div>
                </Transition>
            </template>
            <div
                v-else
                :id="tree.domId(chapterRowId(node.chapter))"
                role="treeitem"
                class="chapters-row"
                :style="{'--depth': props.depth}"
                :aria-level="props.depth + 1"
                :aria-setsize="items.length"
                :aria-posinset="at + 1"
                :aria-selected="tree.selectedSet.value.has(chapterRowId(node.chapter))"
                :aria-current="node.chapter === tree.active.value ? 'true' : undefined"
                :data-tree-id="chapterRowId(node.chapter)"
                :data-chapter="node.chapter"
                :data-progress="progressOf(node)"
                :data-focused="tree.focus.value === chapterRowId(node.chapter) ? '' : undefined"
                :data-dragged="tree.draggedSet.value.has(chapterRowId(node.chapter)) ? '' : undefined"
                :data-landed="tree.landedSet.value.has(chapterRowId(node.chapter)) ? '' : undefined"
                :data-menu-open="tree.menuFor.value === chapterRowId(node.chapter) ? '' : undefined"
                @click="tree.press(chapterRowId(node.chapter), $event)"
                @dblclick="tree.keep(chapterRowId(node.chapter), $event)"
            >
                <span class="chapters-row__glyph" :role="progressText(progressOf(node)) === undefined ? undefined : 'img'" :aria-label="progressText(progressOf(node))" :title="progressText(progressOf(node))"></span>
                <span class="chapters-row__index">{{ node.index }}</span>
                <OutlineNameInput v-if="renaming(node)" class="chapters-row__naming" kind="chapter" :creating="false" />
                <span v-else class="chapters-row__name" :title="titleOf(node)">{{ titleOf(node) }}</span>
                <span class="chapters-row__words" :title="endOf(node).hint" data-chapter-words>
                    <span v-if="endOf(node).state === 'pending'" class="chapters-row__pending nb-shimmer" aria-hidden="true"></span>
                    <template v-else>{{ endOf(node).label }}</template>
                </span>
                <Transition name="nb-ui-expand">
                    <span v-if="digestOf(node) !== null && digestShown(node)" class="nb-ui-expand chapters-row__digest" data-chapter-digest>
                        <span class="chapters-row__digest-line"><span class="chapters-row__beats">{{ text("chapterOutline.beats", {written: digestOf(node)!.written, beats: digestOf(node)!.beats}) }}</span>{{ digestOf(node)!.line }}</span>
                    </span>
                </Transition>
            </div>
        </div>
    </template>
</template>

<style scoped>
.chapters-volume + .chapters-volume,
.chapters-item + .chapters-volume,
.chapters-volume + .chapters-item {
    margin-top: 5px;
}

/* 展开的一卷后面多空一些：下一卷不贴着上一卷的末章。 */
.chapters-volume:has(> [aria-expanded="true"]) + :is(.chapters-volume, .chapters-item) {
    margin-top: 12px;
}

/*
 * 行与行的底色之间留 4px，选中的与相邻悬停的不粘在一起。这道缝是行自己的透明边：点按、右键、拖动经过缝里仍算在行上，落点不闪。
 * 圆角加上边宽，底色画在边里面，看到的仍是 --radius-control；左右用负外边距补回来，底色与原来一样宽。
 */
.chapters-volume__head,
.chapters-row {
    margin-inline: -2px;
    border: 2px solid transparent;
    border-radius: calc(var(--radius-control) + 2px);
    background-clip: padding-box;
}

/* 卷头：卷名与章数字数一行，下面一条已写章数的比例微线。 */
.chapters-volume__head {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 6px;
    padding: 3px 6px 3px calc(4px + var(--depth) * 12px);
    color: var(--text-secondary);
    cursor: default;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

/* 悬停比右键菜单开着的那一行浅一档，都是中性色；选中的带主题色，三者挨着也分得开。 */
.chapters-volume__head:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 60%, transparent);
    color: var(--text-main);
}

.chapters-volume__head[data-holds-active] {
    color: var(--text-main);
}

.chapters-volume__twisty {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .chapters-volume__twisty {
    transform: rotate(90deg);
}

.chapters-volume__name {
    min-width: 0;
    overflow: hidden;
    font-size: calc(var(--text-xs) + 0.5px);
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-volume__head[data-holds-active] .chapters-volume__name {
    font-weight: var(--weight-strong);
}

.chapters-volume__stats {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.chapters-volume__bar {
    grid-column: 2 / -1;
    height: 2px;
    margin-top: 5px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.chapters-volume__fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: color-mix(in srgb, var(--text-muted) 55%, transparent);
    transform-origin: left center;
    transition: transform var(--motion-layout) var(--ease-layout), background-color var(--motion-base) var(--ease-layout);
}

.chapters-volume__head[data-holds-active] .chapters-volume__fill {
    background: color-mix(in srgb, var(--accent-main) 62%, transparent);
}

.chapters-volume__body {
    padding-top: 2px;
}

/* 章行：微标、序号、章名、字数，第二行是微摘。行多时没进视野的不排版。 */
.chapters-row {
    display: grid;
    grid-template-columns: 11px minmax(20px, auto) minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 6px;
    padding: 4.5px 6px 4.5px calc(4px + max(var(--depth), 1) * 9px);
    color: var(--text-main);
    cursor: default;
    user-select: none;
    content-visibility: auto;
    contain-intrinsic-height: auto 32px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

/* 每一章都带微摘时行距放宽，两行一组才分得开。 */
[data-outlined] .chapters-row {
    padding-block: 7px;
}

.chapters-row:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 60%, transparent);
}

:is(.chapters-volume__head, .chapters-row)[data-menu-open] {
    background-color: var(--bg-hover);
}

/* 起名时这一行只留输入框，不再叠悬停的底色。 */
:is(.chapters-volume__head:has(.chapters-volume__naming), .chapters-row:has(.chapters-row__naming)):hover {
    background-color: transparent;
}

/* 正交双态：目录多选集（aria-selected）用淡强调底与常规字重，当前编辑章（aria-current）用实强调底与粗字重，章名仍是正文色，序号、字数与微摘转强调色。 */
.chapters-row[aria-selected="true"]:not([aria-current="true"]) {
    background-color: color-mix(in srgb, var(--accent-main) 11%, transparent);
    color: var(--text-main);
}

.chapters-row[aria-selected="true"]:not([aria-current="true"]):hover {
    background-color: color-mix(in srgb, var(--accent-main) 15%, transparent);
}

:root[data-nb-appearance="dark"] .chapters-row[aria-selected="true"]:not([aria-current="true"]) {
    background-color: color-mix(in srgb, var(--accent-main) 15%, transparent);
}

:root[data-nb-appearance="dark"] .chapters-row[aria-selected="true"]:not([aria-current="true"]):hover {
    background-color: color-mix(in srgb, var(--accent-main) 20%, transparent);
}

[role="tree"]:not(:focus-within):not([data-menu-active]) .chapters-row[aria-selected="true"]:not([aria-current="true"]) {
    background-color: color-mix(in srgb, var(--text-main) 8%, var(--bg-hover));
    color: var(--text-main);
}

.chapters-row[aria-current="true"],
.chapters-row[aria-current="true"]:hover {
    background-color: var(--accent-bg);
    color: var(--text-main);
}

/* 当前编辑章同时被选入多选集：保留实强调底与粗字重，叠加一圈 1px 强调色内描边（无左边框色条）区分“已入批”；失焦时同步淡化，键盘焦点环由末尾规则覆盖。 */
.chapters-row[aria-current="true"][aria-selected="true"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 50%, transparent);
}

:root[data-nb-appearance="dark"] .chapters-row[aria-current="true"][aria-selected="true"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 58%, transparent);
}

[role="tree"]:not(:focus-within):not([data-menu-active]) .chapters-row[aria-current="true"][aria-selected="true"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 32%, transparent);
}

/* 进度微标：实心小点是写了，半满是还有拍没写进正文，虚线圈是没有正文；形状不同，不靠颜色分。 */
.chapters-row__glyph {
    justify-self: center;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    color: var(--text-muted);
}

.chapters-row[data-progress="written"] .chapters-row__glyph {
    width: 5px;
    height: 5px;
    background: currentColor;
    opacity: 0.7;
}

.chapters-row[data-progress="writing"] .chapters-row__glyph {
    border: 1px solid currentColor;
    background: linear-gradient(90deg, currentColor 50%, transparent 50%);
}

.chapters-row:is([data-progress="outline"], [data-progress="blank"]) .chapters-row__glyph {
    border: 1px dashed currentColor;
}

.chapters-row__index {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
}

.chapters-row__name {
    min-width: 0;
    overflow: hidden;
    font-size: calc(var(--text-sm) - 0.5px);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-row:is([data-progress="outline"], [data-progress="blank"]):not([aria-current="true"]):not([aria-selected="true"]) .chapters-row__name {
    color: var(--text-secondary);
}

.chapters-row[aria-current="true"] .chapters-row__name {
    font-weight: var(--weight-strong);
}

.chapters-row__words {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.chapters-row__pending {
    display: block;
    width: 1.75rem;
    height: var(--space-2);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

:where([inert]) .chapters-row__pending::after {
    animation-play-state: paused;
}

.chapters-row__digest {
    grid-column: 3 / -1;
    min-width: 0;
}

.chapters-row__digest-line {
    overflow: hidden;
    padding-top: 1px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-row__beats {
    margin-right: 6px;
    font-variant-numeric: tabular-nums;
}

/* 当前编辑章的底色上，次级色不够 4.5:1：用强调文字色。 */
.chapters-row[aria-current="true"] :is(.chapters-row__glyph, .chapters-row__index, .chapters-row__words, .chapters-row__digest-line) {
    color: var(--accent-text);
}

.chapters-row[aria-current="true"] .chapters-row__index {
    font-weight: var(--weight-strong);
}

/* 起名时输入框占到行尾：窄侧栏里给名字最多的地方。 */
.chapters-volume__naming,
.chapters-draft__name {
    grid-column: 2 / -1;
}

.chapters-row__naming,
.chapters-row > .chapters-draft__name {
    grid-column: 3 / -1;
}

.chapters-volume__naming {
    font-size: calc(var(--text-xs) + 0.5px);
    font-weight: var(--weight-medium);
}

.chapters-volume__head[data-holds-active] .chapters-volume__naming,
.chapters-row[aria-current="true"] .chapters-row__naming {
    font-weight: var(--weight-strong);
}

.chapters-row__naming,
.chapters-draft__name {
    font-size: calc(var(--text-sm) - 0.5px);
}

.chapters-volume__naming ~ .chapters-volume__stats,
.chapters-row__naming ~ .chapters-row__words {
    display: none;
}

.chapters-volume__head,
.chapters-row {
    position: relative;
}

/* 起名、出错时的说明会撑高这一行，按内容排，不套估计的高度。 */
.chapters-row:is([data-outline-draft], :has(.chapters-row__naming)) {
    content-visibility: visible;
}

/* 下面多出说明时，标记与章号留在输入框那一行。 */
:is(.chapters-volume__head:has(.chapters-volume__naming), .chapters-row:has(.chapters-row__naming)) {
    align-items: start;
}

.chapters-row:has(.chapters-row__naming) > .chapters-row__index {
    line-height: 20px;
}

.chapters-row:has(.chapters-row__naming) > .chapters-row__glyph {
    align-self: start;
    /* 微标大小不一：在 20px 的行高里按自己的高度居中。 */
    margin-block: calc((20px - 9px) / 2);
}

.chapters-row[data-progress="written"]:has(.chapters-row__naming) > .chapters-row__glyph {
    margin-block: calc((20px - 5px) / 2);
}

.chapters-volume__head:has(.chapters-volume__naming) > .chapters-volume__twisty {
    margin-top: 3.5px;
}

:is(.chapters-volume__head, .chapters-row)[data-dragged] > * {
    opacity: 0.45;
}

/* 刚放下、刚建好的一项亮一下再淡去，不动行自己的底色。 */
:is(.chapters-volume__head, .chapters-row)[data-landed]::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
    pointer-events: none;
    opacity: 0;
    animation: chapters-landed calc(var(--motion-base) * 3) var(--ease-layout);
}

@keyframes chapters-landed {
    from {
        opacity: 1;
    }
}

[role="tree"]:focus-visible:not([data-outline-dragging]) :is(.chapters-row, .chapters-volume__head)[data-focused] {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
}
</style>
