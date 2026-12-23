<script setup lang="ts">
/**
 * 章节目录的一层（`ChaptersView.md`）：卷与章的行，卷里再画一层自己。只管画；焦点、键盘、开合与读数都从 `ChaptersView`
 * 注入，点击也交回它。
 */
import {inject} from "vue";

import {useCanonText} from "../../text";
import {chapterRowId, chapterProgress, formatCount, outlineTotals} from "./chapters-outline";
import type {ChapterProgress, OutlineChapter, OutlineGroup, OutlineNode} from "./chapters-outline";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";

defineOptions({name: "ChaptersBranch"});

const props = defineProps<{nodes: readonly OutlineNode[]; depth: number}>();

const tree = inject(chaptersTreeKey)!;
const text = useCanonText();

const titleOf = (node: OutlineChapter): string => node.title ?? text("chapterOutline.untitled", {index: node.index});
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
</script>

<template>
    <div v-for="(node, at) in props.nodes" :key="node.kind === 'chapter' ? node.chapter : node.key" role="none" :class="node.kind === 'group' ? 'chapters-volume' : 'chapters-item'">
        <template v-if="node.kind === 'group'">
            <div
                :id="tree.domId(node.key)"
                role="treeitem"
                class="chapters-volume__head"
                :style="{'--depth': props.depth}"
                :aria-level="props.depth + 1"
                :aria-setsize="props.nodes.length"
                :aria-posinset="at + 1"
                aria-selected="false"
                :aria-expanded="tree.expanded(node.key)"
                :data-tree-id="node.key"
                :data-group="node.title"
                :data-holds-active="holdsActive(node.children) ? '' : undefined"
                :data-focused="tree.focus.value === node.key ? '' : undefined"
                @click="tree.press(node.key)"
            >
                <span class="chapters-volume__twisty i-lucide-chevron-right" data-tree-toggle aria-hidden="true"></span>
                <span class="chapters-volume__name" :title="node.title">{{ node.title }}</span>
                <span class="chapters-volume__stats" data-volume-stats>{{ statsOf(node) }}</span>
                <span class="chapters-volume__bar" aria-hidden="true"><span class="chapters-volume__fill" :style="{transform: `scaleX(${String(draftedOf(node))})`}" data-volume-drafted></span></span>
            </div>
            <Transition name="nb-ui-expand">
                <div v-if="tree.expanded(node.key)" class="nb-ui-expand" role="group">
                    <div class="chapters-volume__body"><ChaptersBranch :nodes="node.children" :depth="props.depth + 1" /></div>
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
            :aria-setsize="props.nodes.length"
            :aria-posinset="at + 1"
            :aria-selected="node.chapter === tree.active.value"
            :aria-current="node.chapter === tree.active.value ? 'true' : undefined"
            :data-tree-id="chapterRowId(node.chapter)"
            :data-chapter="node.chapter"
            :data-progress="progressOf(node)"
            :data-focused="tree.focus.value === chapterRowId(node.chapter) ? '' : undefined"
            @click="tree.press(chapterRowId(node.chapter))"
        >
            <span class="chapters-row__glyph" :role="progressText(progressOf(node)) === undefined ? undefined : 'img'" :aria-label="progressText(progressOf(node))" :title="progressText(progressOf(node))"></span>
            <span class="chapters-row__index">{{ node.index }}</span>
            <span class="chapters-row__name" :title="titleOf(node)">{{ titleOf(node) }}</span>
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

<style scoped>
.chapters-volume + .chapters-volume,
.chapters-item + .chapters-volume,
.chapters-volume + .chapters-item {
    margin-top: var(--space-2);
}

/* 卷头：卷名与章数字数一行，下面一条已写章数的比例微线。 */
.chapters-volume__head {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 6px;
    padding: 5px var(--space-2) 5px calc(6px + var(--depth) * 12px);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    cursor: default;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.chapters-volume__head:hover {
    background: var(--bg-hover);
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
    font-size: var(--text-sm);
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
    margin-top: 3px;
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
    padding: 6px var(--space-2) 6px calc(4px + max(var(--depth), 1) * 9px);
    border-radius: var(--radius-control);
    color: var(--text-main);
    cursor: default;
    user-select: none;
    content-visibility: auto;
    contain-intrinsic-height: auto 32px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.chapters-row:hover {
    background: var(--bg-hover);
}

.chapters-row[aria-selected="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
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
    font-size: var(--text-md);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-row:is([data-progress="outline"], [data-progress="blank"]):not([aria-selected="true"]) .chapters-row__name {
    color: var(--text-secondary);
}

.chapters-row[aria-selected="true"] .chapters-row__name {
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

.chapters-row__digest {
    grid-column: 3 / -1;
    min-width: 0;
}

.chapters-row__digest-line {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-row__beats {
    margin-right: 6px;
    font-variant-numeric: tabular-nums;
}

/* 选中行的底色上，次级色不够 4.5:1：随行的文字色。 */
.chapters-row[aria-selected="true"] :is(.chapters-row__glyph, .chapters-row__index, .chapters-row__words, .chapters-row__digest-line) {
    color: inherit;
}

[role="tree"]:focus-visible :is(.chapters-row, .chapters-volume__head)[data-focused] {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
}
</style>
