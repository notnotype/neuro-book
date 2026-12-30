<script setup lang="ts">
/**
 * 章节目录的一层（`ChaptersView.md`）：卷头与章节卡，卷里再画一层自己。只管画；焦点、键盘、开合与读数都从 `ChaptersView`
 * 注入，点击也交回它。
 */
import {computed, inject, shallowRef, watch} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import {useCanonText} from "../../text";
import {chapterRowId, chapterProgress, formatCount, nodeId, outlineTotals} from "./chapters-outline";
import type {ChapterProgress, OutlineChapter, OutlineGroup, OutlineNode} from "./chapters-outline";
import {excerpt, markMatch} from "./chapters-search";
import type {Marked} from "./chapters-search";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";
import ChapterBeats from "./ChapterBeats.vue";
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
    return {state: "ready", label: text("chapterOutline.words", {count: count.words, value: formatCount(count.words)})};
};
/** 序号补到两位：一列对齐，扫的时候眼睛不左右跳。 */
const ordinalOf = (node: OutlineChapter): string => String(node.index).padStart(2, "0");

const digestOf = (node: OutlineChapter) => {
    const digest = tree.digests.value[node.chapter];
    return digest === undefined || digest.beats === 0 ? null : digest;
};

/* ---------- 查找：命中的章画成紧凑的一行，不画针脚；拍最多两条，其余点开看。 ---------- */

const HIT_BEATS = 2;
const allHits = shallowRef<ReadonlySet<string>>(new Set());
watch(tree.query, () => {
    allHits.value = new Set();
});
const mark = (value: string): Marked => markMatch(value, tree.query.value) ?? {before: value, hit: "", after: ""};
const hitBeats = (node: OutlineChapter): readonly {readonly at: number; readonly marked: Marked}[] => {
    const hit = tree.hitOf(node.chapter);
    const list = tree.digests.value[node.chapter]?.list ?? [];
    const shown = hit === null ? [] : allHits.value.has(node.chapter) ? hit.beats : hit.beats.slice(0, HIT_BEATS);
    return shown.flatMap((at) => (list[at] === undefined ? [] : [{at, marked: excerpt(mark(list[at].text))}]));
};
const hitMore = (node: OutlineChapter): number => (allHits.value.has(node.chapter) ? 0 : Math.max(0, (tree.hitOf(node.chapter)?.beats.length ?? 0) - HIT_BEATS));
const hitLine = (node: OutlineChapter): Marked | null => (tree.hitOf(node.chapter)?.line === true ? excerpt(mark(tree.digests.value[node.chapter]?.line ?? "")) : null);
const showAllHits = (node: OutlineChapter): void => {
    allHits.value = new Set([...allHits.value, node.chapter]);
};
const wrote = (node: OutlineChapter, at: number): boolean => tree.digests.value[node.chapter]?.list?.[at]?.written === true;

const isCurrent = (node: OutlineChapter): boolean => node.chapter === tree.active.value;
/** 卡此刻怎么画：当前章是浮起的纸片，点开偷看的章一层浅底，刚离开的章留着高度。 */
const lookOf = (node: OutlineChapter): "current" | "peek" | undefined => {
    if (isCurrent(node)) return "current";
    return tree.hitOf(node.chapter) === null && tree.beatsOpen(node.chapter) ? "peek" : undefined;
};

const totalsOf = (node: OutlineGroup) => outlineTotals(node.children, tree.counts.value);
const statsOf = (node: OutlineGroup): string => {
    const chapters = text("chapterOutline.volumeChapters", {count: node.chapters});
    const {words, complete} = totalsOf(node);
    if (!complete || words === 0) return chapters;
    return text("chapterOutline.volumeStats", {chapters, words: wordsSum(text, words)});
};
const draftedOf = (node: OutlineGroup): string => text("chapterOutline.volumeDrafted", {drafted: totalsOf(node).drafted, chapters: node.chapters});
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
    // 微摘换了对象就重画：逐拍的清单在里面，`chapter-digest.ts` 每次重算都给新的，所以先按内容比过（`ChaptersView` 的 `digests`）。
    return [
        ...place, ...marks, node.index, node.title, isCurrent(node), tree.density.value, tree.beatsOpen(node.chapter), tree.lingering.value.has(node.chapter),
        tree.query.value, tree.hitOf(node.chapter), allHits.value.has(node.chapter),
        count?.kind, count?.kind === "ready" ? count.words : null,
        tree.digests.value[node.chapter],
    ];
};
</script>

<template>
    <template v-for="(node, at) in items" :key="keyOf(node)" v-memo="memoOf(node, at)">
        <div v-if="node.kind === 'draft'" role="none" class="chapters-draft" :class="node.of === 'volume' ? 'chapters-draft--volume' : ''" :style="{'--depth': props.depth}" data-outline-draft>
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
                    :title="draftedOf(node)"
                    :data-tree-id="node.key"
                    :data-group="node.title"
                    :data-top="props.depth === 0 ? '' : undefined"
                    :data-holds-active="holdsActive(node.children) ? '' : undefined"
                    :data-focused="tree.focus.value === node.key ? '' : undefined"
                    :data-dragged="tree.draggedSet.value.has(node.key) ? '' : undefined"
                    :data-landed="tree.landedSet.value.has(node.key) ? '' : undefined"
                    :data-menu-open="tree.menuFor.value === node.key ? '' : undefined"
                    @click="tree.press(node.key, $event)"
                >
                    <OutlineNameInput v-if="renaming(node)" class="chapters-volume__naming" kind="volume" :creating="false" />
                    <span v-else class="chapters-volume__name">{{ renamedTo(node) ?? node.title }}</span>
                    <span class="chapters-volume__stats" data-volume-stats>{{ statsOf(node) }}</span>
                    <span class="chapters-volume__twisty i-lucide-chevron-down" data-tree-toggle aria-hidden="true"></span>
                </div>
                <Transition name="nb-ui-expand">
                    <div v-if="tree.expanded(node.key)" class="nb-ui-expand" role="group">
                        <div class="chapters-volume__body">
                            <ChaptersBranch :nodes="node.children" :depth="props.depth + 1" :parent="node.key" />
                            <p v-if="node.children.length === 0" class="chapters-volume__empty">{{ text("chapterOutline.volumeEmpty") }}</p>
                        </div>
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
                :aria-current="isCurrent(node) ? 'true' : undefined"
                :data-tree-id="chapterRowId(node.chapter)"
                :data-chapter="node.chapter"
                :data-progress="progressOf(node)"
                :data-look="lookOf(node)"
                :data-lingering="tree.lingering.value.has(node.chapter) ? '' : undefined"
                :data-hit="tree.hitOf(node.chapter) === null ? undefined : ''"
                :data-focused="tree.focus.value === chapterRowId(node.chapter) ? '' : undefined"
                :data-dragged="tree.draggedSet.value.has(chapterRowId(node.chapter)) ? '' : undefined"
                :data-landed="tree.landedSet.value.has(chapterRowId(node.chapter)) ? '' : undefined"
                :data-menu-open="tree.menuFor.value === chapterRowId(node.chapter) ? '' : undefined"
                @click="tree.press(chapterRowId(node.chapter), $event)"
                @dblclick="tree.keep(chapterRowId(node.chapter), $event)"
            >
                <!-- 纸片单独一层：换章时从旧卡滑到新卡（ChaptersView 放这段动画），字始终压在纸上。 -->
                <span class="chapters-row__sheet" aria-hidden="true" data-chapter-sheet></span>
                <div class="chapters-row__line">
                    <span class="chapters-row__index" :data-wide="node.index > 99 ? '' : undefined">
                        <span class="chapters-row__ordinal"><mark v-if="tree.hitOf(node.chapter)?.number === true" class="chapters-mark">{{ ordinalOf(node) }}</mark><template v-else>{{ ordinalOf(node) }}</template></span>
                        <span class="chapters-row__check i-lucide-check" aria-hidden="true"></span>
                    </span>
                    <OutlineNameInput v-if="renaming(node)" class="chapters-row__naming" kind="chapter" :creating="false" />
                    <span v-else class="chapters-row__name" :data-untitled="(renamedTo(node) ?? node.title) === null ? '' : undefined" :title="titleOf(node)"><template v-if="tree.hitOf(node.chapter) !== null">{{ mark(titleOf(node)).before }}<mark v-if="mark(titleOf(node)).hit !== ''" class="chapters-mark">{{ mark(titleOf(node)).hit }}</mark>{{ mark(titleOf(node)).after }}</template><template v-else>{{ titleOf(node) }}</template></span>
                    <span v-if="progressText(progressOf(node)) !== undefined" class="sr-only" role="img" :aria-label="progressText(progressOf(node))"></span>
                    <span class="chapters-row__end">
                        <span class="chapters-row__words" :title="endOf(node).hint" data-chapter-words>
                            <span v-if="endOf(node).state === 'pending'" class="chapters-row__pending nb-shimmer" aria-hidden="true"></span>
                            <template v-else>{{ endOf(node).label }}</template>
                        </span>
                        <button type="button" class="chapters-row__menu" tabindex="-1" :aria-label="text('chapterOutline.rowMenu', {name: titleOf(node)})" aria-haspopup="menu" data-chapter-menu @click.stop="tree.openRowMenu(chapterRowId(node.chapter), $event.currentTarget as HTMLElement)" @dblclick.stop><span class="i-lucide-ellipsis" aria-hidden="true"></span></button>
                    </span>
                </div>
                <template v-if="tree.hitOf(node.chapter) !== null">
                    <ul v-if="hitBeats(node).length > 0" class="chapters-hits" data-chapter-hits>
                        <li v-for="(beat, nth) in hitBeats(node)" :key="beat.at" class="chapters-hits__row">
                            <button type="button" class="chapters-hits__beat nb-ui-focus-ring-inset" :data-written="wrote(node, beat.at) ? '' : undefined" data-chapter-beat @click.stop="tree.pickBeat(node.chapter, beat.at)" @dblclick.stop><span class="chapters-hits__text">{{ beat.marked.before }}<mark class="chapters-mark">{{ beat.marked.hit }}</mark>{{ beat.marked.after }}</span></button>
                            <button v-if="nth === hitBeats(node).length - 1 && hitMore(node) > 0" type="button" class="chapters-hits__more nb-ui-focus-ring-inset" data-chapter-hits-more @click.stop="showAllHits(node)" @dblclick.stop>{{ text("chapterOutline.hitsMore", {count: hitMore(node)}) }}</button>
                        </li>
                    </ul>
                    <p v-else-if="hitLine(node) !== null" class="chapters-hits__line" data-chapter-hit-line>{{ hitLine(node)!.before }}<mark class="chapters-mark">{{ hitLine(node)!.hit }}</mark>{{ hitLine(node)!.after }}</p>
                </template>
                <template v-else-if="digestOf(node) !== null">
                    <Transition name="nb-ui-expand">
                        <div v-if="tree.density.value !== 'lines'" class="nb-ui-expand">
                            <div>
                                <ChapterBeats
                                    :index="node.index"
                                    :title="titleOf(node)"
                                    :digest="digestOf(node)!"
                                    :current="isCurrent(node)"
                                    :open="tree.beatsOpen(node.chapter)"
                                    @pick="(at: number) => tree.pickBeat(node.chapter, at)"
                                    @toggle="tree.toggleBeats(node.chapter)"
                                />
                            </div>
                        </div>
                    </Transition>
                    <Transition name="nb-ui-expand">
                        <div v-if="tree.density.value === 'digests'" class="nb-ui-expand" data-chapter-digest>
                            <div><p class="chapters-row__digest">{{ digestOf(node)!.line }}</p></div>
                        </div>
                    </Transition>
                </template>
            </div>
        </div>
    </template>
</template>

<style scoped>
.chapters-volume + .chapters-volume,
.chapters-item + .chapters-volume,
.chapters-volume + .chapters-item {
    margin-top: 8px;
}

/* 卷头吸顶：滚进一卷里仍看得见这是哪一卷。底色同侧栏，盖住滚过去的卡。 */
.chapters-volume__head {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 6px 7px calc(6px + var(--depth) * 12px);
    border-radius: var(--radius-control);
    background: var(--shell-tool-surface);
    color: var(--text-main);
    cursor: default;
    user-select: none;
}

.chapters-volume__head[data-top] {
    position: sticky;
    top: 0;
}

/* 吸住时下沿一小段纸色渐隐，盖住被切掉一半的卡（`data-stuck` 由 ChaptersView 写）。 */
.chapters-volume__head::after {
    position: absolute;
    top: calc(100% - 1px);
    right: 0;
    left: 0;
    height: 20px;
    background: linear-gradient(var(--shell-tool-surface) 40%, transparent);
    content: "";
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.chapters-volume__head[data-stuck]::after {
    opacity: 1;
}

.chapters-volume__name {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-volume__stats {
    flex: none;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.chapters-volume__twisty {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--text-muted);
    opacity: 0.65;
    transform: rotate(-90deg);
    transition: transform var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

[aria-expanded="true"] > .chapters-volume__twisty {
    transform: none;
}

.chapters-volume__head:hover > .chapters-volume__twisty,
.chapters-volume__head[data-menu-open] > .chapters-volume__twisty {
    opacity: 1;
}

.chapters-volume__head[data-menu-open] {
    background: var(--bg-hover);
}

.chapters-volume__empty {
    margin: 0;
    padding: 8px 12px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.chapters-volume__naming {
    min-width: 0;
    flex: 1;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.chapters-volume__naming ~ .chapters-volume__stats {
    display: none;
}

/*
 * 章节卡：章名一行、针脚一行，平时 42px；没有拍的章只有章名一行（29px）。没进视野的不排版。
 * 当前章浮起成一张纸片（`__sheet`），别的章没有框，靠留白分开。
 */
.chapters-row {
    --chapter-paper: var(--side-tile);
    /* 右上角给“更多”常留的一格：字数与拍数都停在它左边，按钮出现和消失时什么都不挪。 */
    --chapter-corner: 22px;
    position: relative;
    margin-inline-start: calc(max(var(--depth) - 1, 0) * 12px);
    padding: 5px 12px 4px;
    border-radius: 10px;
    color: var(--text-main);
    contain-intrinsic-height: auto 42px;
    content-visibility: auto;
    cursor: default;
    transition: background-color var(--motion-fast) var(--ease-layout), margin var(--motion-move) var(--ease-layout), padding var(--motion-move) var(--ease-layout);
    user-select: none;
}

.chapters-item + .chapters-item > .chapters-row {
    margin-top: 2px;
}

.chapters-row:hover,
.chapters-row[data-menu-open] {
    background-color: var(--side-hover);
}

/* 点开偷看的章常驻一层不透明的浅底，和上下的章分得开；清单顶上的“前面 N 拍”也靠它盖住后面的行。 */
.chapters-row[data-look="peek"] {
    background-color: var(--chapter-paper);
}

.chapters-row[data-look="peek"]:hover {
    --chapter-paper: var(--side-tile-hover);
}

.chapters-row[data-look="current"] {
    --chapter-paper: var(--bg-panel);
    background-color: transparent;
}

/* 纸片与投影画在卡的外面一点，不能被裁；留着高度的旧章同样照常排版，收起时才有过渡。 */
.chapters-row:is([data-look], [data-lingering]) {
    content-visibility: visible;
}

[data-density]:not([data-density="lines"]) .chapters-row:is([data-look="current"], [data-lingering]):not([data-hit]) {
    margin-bottom: 8px;
    padding: 8px 12px 7px;
}

[data-density="lines"] .chapters-row {
    padding-block: 5px;
}

.chapters-row[data-hit] {
    padding: 4px 12px 3px;
    contain-intrinsic-height: auto 48px;
}

.chapters-row__sheet {
    position: absolute;
    z-index: 0;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow: var(--side-lift);
    inset: 0;
    opacity: 0;
    pointer-events: none;
}

.chapters-row[data-look="current"] > .chapters-row__sheet {
    opacity: 1;
}

/* 压在纸片底下的另一张：只露出下沿一道，纸是叠着的。 */
.chapters-row__sheet::before {
    position: absolute;
    z-index: -1;
    right: 9px;
    bottom: -4px;
    left: 9px;
    height: 14px;
    border-radius: 0 0 10px 10px;
    background: var(--side-under-sheet);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    content: "";
}

.chapters-row__sheet::after {
    position: absolute;
    border-radius: inherit;
    background: var(--bg-panel);
    content: "";
    inset: 0;
}

.chapters-row > :not(.chapters-row__sheet) {
    position: relative;
}

/* 多选：整张卡一层淡强调底加一圈细边，序号换成勾；当前章同时被选中时盖在纸片上。 */
.chapters-row[aria-selected="true"]::after {
    position: absolute;
    z-index: 1;
    border-radius: inherit;
    background: var(--accent-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 38%, transparent);
    content: "";
    inset: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.chapters-row[aria-selected="true"]:hover:not([data-look]) {
    background-color: transparent;
}

[role="tree"]:not(:focus-within):not([data-menu-active]) .chapters-row[aria-selected="true"]::after {
    opacity: 0.6;
}

.chapters-row__line {
    display: flex;
    min-height: 20px;
    align-items: flex-start;
}

.chapters-row__index {
    position: relative;
    width: 26px;
    flex: none;
    color: var(--text-muted);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.chapters-row__index[data-wide] {
    letter-spacing: -0.3px;
}

.chapters-row__check {
    position: absolute;
    top: 3px;
    left: 0;
    width: 14px;
    height: 14px;
    color: var(--accent-text);
    opacity: 0;
}

.chapters-row[aria-selected="true"] .chapters-row__check {
    opacity: 1;
}

.chapters-row[aria-selected="true"] .chapters-row__ordinal {
    opacity: 0;
}

.chapters-row__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-row__name[data-untitled] {
    color: var(--text-muted);
}

.chapters-row[aria-current="true"] .chapters-row__name {
    color: var(--text-main);
    font-weight: 700;
}

.chapters-row__end {
    position: relative;
    display: flex;
    min-width: calc(54px + var(--chapter-corner));
    height: 20px;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    padding-inline: 8px var(--chapter-corner);
}

.chapters-row__words {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* 在卡的右上角：往外让 4px，三个点（不是按钮的外框）才和别的字一起停在内边距上。 */
.chapters-row__menu {
    position: absolute;
    z-index: 2;
    top: 0;
    right: -4px;
    display: grid;
    width: 24px;
    height: 20px;
    place-items: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: 16px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.chapters-row__menu::before {
    position: absolute;
    content: "";
    inset: -4px -4px -4px 0;
}

.chapters-row:is(:hover, [data-menu-open], [aria-current="true"]) .chapters-row__menu,
[role="tree"]:focus-visible .chapters-row[data-focused] .chapters-row__menu {
    opacity: 1;
}

.chapters-row :deep(.chapter-beats__line) {
    padding-inline-end: var(--chapter-corner);
}

.chapters-row__menu:hover {
    background: var(--side-press);
    color: var(--text-main);
}

@media (hover: none) {
    .chapters-row__menu {
        opacity: 1;
    }
}

.chapters-row__pending {
    display: block;
    width: 1.75rem;
    height: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

:where([inert]) .chapters-row__pending::after {
    animation-play-state: paused;
}

.chapters-row__digest {
    display: -webkit-box;
    overflow: hidden;
    margin: 0;
    padding-top: 3px;
    -webkit-box-orient: vertical;
    color: var(--text-muted);
    font-size: var(--text-xs);
    -webkit-line-clamp: 2;
    line-height: 20px;
}

/* 指过来、当前、点开、菜单开着时才写的几样：全写完或没动笔的章的拍数，与它前面的箭头。 */
.chapters-row:not(:hover, [data-look], [data-menu-open]) :deep(.chapter-beats__count[data-settled]:not(:focus-visible) .chapter-beats__number) {
    opacity: 0;
}

.chapters-row:hover :deep(.chapter-beats__twisty),
.chapters-row :deep(.chapter-beats__count:focus-visible .chapter-beats__twisty) {
    opacity: 0.8;
}

/* 查找的结果：章名一行，下面最多两条命中的拍，字与章名对齐。 */
.chapters-mark {
    border-radius: 2px;
    background: color-mix(in srgb, var(--status-warning) 26%, transparent);
    color: inherit;
}

.chapters-hits {
    margin: 0;
    padding: 0;
    list-style: none;
}

.chapters-hits__row {
    display: flex;
    align-items: center;
}

.chapters-hits__beat,
.chapters-hits__more {
    display: flex;
    height: 24px;
    align-items: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.chapters-hits__beat {
    min-width: 0;
    flex: 1;
    gap: 20px;
    margin-inline: -6px;
    padding-inline: 6px;
    text-align: left;
}

.chapters-hits__beat::before {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--side-stitch-hollow);
    content: "";
}

.chapters-hits__beat[data-written] {
    color: var(--text-secondary);
}

.chapters-hits__beat[data-written]::before {
    background: var(--side-stitch);
    box-shadow: none;
}

.chapters-hits__beat:hover {
    background: var(--side-hover);
}

.chapters-hits__text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-hits__more {
    flex: none;
    margin-inline-start: 4px;
    padding-inline: 6px;
    white-space: nowrap;
}

.chapters-hits__more:hover {
    color: var(--text-main);
}

.chapters-hits__line {
    overflow: hidden;
    margin: 0;
    padding-inline-start: 26px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 起名时输入框占到行尾；毛病写在下面，会撑高这张卡，按内容排。 */
.chapters-row:has(.chapters-row__naming) {
    content-visibility: visible;
}

.chapters-row__naming {
    min-width: 0;
    flex: 1;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.chapters-row__naming ~ .chapters-row__end {
    display: none;
}

.chapters-draft {
    margin-top: 2px;
    margin-inline-start: calc(max(var(--depth) - 1, 0) * 12px);
    padding: 5px 12px 4px 38px;
    border-radius: 10px;
    background: var(--side-tile);
    font-size: var(--text-sm);
}

.chapters-draft--volume {
    margin-top: 8px;
    padding: 7px 6px;
}

.chapters-row[data-dragged] > :not(.chapters-row__sheet),
.chapters-volume__head[data-dragged] > * {
    opacity: 0.45;
}

/* 刚放下、刚建好的一项亮一下再淡去，不动它自己的底色。 */
:is(.chapters-volume__head, .chapters-row)[data-landed]::before {
    position: absolute;
    z-index: 1;
    border-radius: inherit;
    animation: chapters-landed calc(var(--motion-base) * 3) var(--ease-layout);
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
    content: "";
    inset: 0;
    opacity: 0;
    pointer-events: none;
}

@keyframes chapters-landed {
    from {
        opacity: 1;
    }
}

[role="tree"]:focus-visible:not([data-outline-dragging]) :is(.chapters-row, .chapters-volume__head)[data-focused] {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}
</style>
