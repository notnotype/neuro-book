<script setup lang="ts">
/**
 * 侧栏“章节”目录（同名 .md）：共用树 `VirtualTree` 加卷与章的行。章表、折叠、字数、当前章都由宿主给，这里只管键盘焦点
 * 与“画出来的是哪几章”。
 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";
import type {Directive} from "vue";

import {Button} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";
import {navigate, prune, rowIndent} from "@notnotype/nb-tree";
import type {TreeKey} from "@notnotype/nb-tree";
import {VirtualTree} from "@notnotype/nb-tree/vue";

import type {WordCount} from "../../chapter-words";
import {useCanonText} from "../../text";
import {chapterRowId, countChapters, formatWordCount, outlineRows} from "./chapters-outline";
import type {OutlineNode, OutlineRow} from "./chapters-outline";

const props = withDefaults(defineProps<{
    status: "loading" | "ready" | "empty" | "failed";
    outline: readonly OutlineNode[];
    collapsed: readonly string[];
    counts: Readonly<Record<string, WordCount>>;
    active?: string | null;
    disconnected?: boolean;
}>(), {active: null, disconnected: false});

const emit = defineEmits<{
    (event: "open", chapter: string): void;
    (event: "update:collapsed", value: string[]): void;
    (event: "visible", chapters: string[]): void;
    (event: "retry"): void;
}>();

const text = useCanonText();

const rows = computed(() => outlineRows(props.outline, props.collapsed));
const rowById = computed(() => new Map(rows.value.map((row) => [row.id, row])));
const total = computed(() => countChapters(props.outline));
const selected = computed(() => (props.active === null ? [] : [chapterRowId(props.active)]));

/* ---------- 加载指示：读得快的不闪（延迟出现、至少停留）；根上的 aria-busy 不延迟。 ---------- */

const loading = computed(() => props.status === "loading");
const showLoading = useDelayedVisibility(loading);

/* ---------- 画出来的章：行挂载与卸载时登记，同一帧的变化合成一次 `visible`。 ---------- */

const seen = new Map<Element, string>();
let lastSent = "";
let queued = false;
const flush = (): void => {
    queued = false;
    const chapters = [...new Set(seen.values())];
    const key = chapters.join("\u0000");
    if (key === lastSent) return;
    lastSent = key;
    emit("visible", chapters);
};
const touch = (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(flush);
};
const vSeen: Directive<Element, string | null> = {
    mounted(el, binding) {
        if (binding.value !== null) seen.set(el, binding.value);
        touch();
    },
    updated(el, binding) {
        if (binding.value === binding.oldValue) return;
        if (binding.value === null) seen.delete(el);
        else seen.set(el, binding.value);
        touch();
    },
    unmounted(el) {
        seen.delete(el);
        touch();
    },
};
onBeforeUnmount(() => seen.clear());

/* ---------- 焦点：键盘焦点所在的行归这里；行没了回到最近的仍在的上级。 ---------- */

const focus = shallowRef<string | null>(null);
watch(rows, (next, previous) => {
    if (focus.value === null) return;
    const parents = new Map(previous.map((row) => [row.id, row.parent]));
    focus.value = prune({selected: [], focus: focus.value, anchor: null}, next, previous, (id) => parents.get(id) ?? null).focus;
});
// 当前章换了：焦点跟过去，用 Tab 进树时从它开始；它在收起的卷里时焦点不动。
const activeRow = computed(() => {
    if (props.active === null) return null;
    const id = chapterRowId(props.active);
    return rowById.value.has(id) ? id : null;
});
watch(activeRow, (id) => {
    if (id !== null) focus.value = id;
}, {immediate: true});
const onFocusChange = (focused: boolean): void => {
    if (focused && focus.value === null) focus.value = rows.value[0]?.id ?? null;
};

const toggle = (id: string): void => {
    emit("update:collapsed", props.collapsed.includes(id) ? props.collapsed.filter((key) => key !== id) : [...props.collapsed, id]);
};
const activate = (row: OutlineRow): void => {
    if (row.kind === "chapter") emit("open", row.chapter);
    else toggle(row.id);
};
const onPress = (id: string, _modifiers: unknown, part: "twisty" | "row"): void => {
    const row = rowById.value.get(id);
    if (row === undefined) return;
    focus.value = id;
    if (part === "twisty" && row.kind === "group") toggle(id);
    else activate(row);
};

/** 方向键只移焦点（单选、不跟着选中），左右收起展开卷，Enter、Space 打开章或开合卷。 */
const handleKey = (key: TreeKey, page: number): "none" | "handled" => {
    const current = focus.value === null ? undefined : rowById.value.get(focus.value);
    // Space 同 Enter：不接住它浏览器会翻一页、焦点行不动。
    if ((key.key === "Enter" || (key.key === " " && !key.shift)) && !key.alt && !key.toggle) {
        if (current === undefined) return "none";
        activate(current);
        return "handled";
    }
    const effect = navigate(rows.value, {selected: selected.value, focus: focus.value, anchor: null}, key, page, {selectOnMove: false, multiple: false});
    if (effect === null) return "none";
    switch (effect.kind) {
        case "none":
        case "menu": return "handled";
        case "select":
            focus.value = effect.selection.focus;
            return "handled";
        case "expand":
        case "collapse":
            toggle(effect.id);
            return "handled";
    }
};

const titleOf = (row: Extract<OutlineRow, {kind: "chapter"}>): string => row.title ?? text("chapterOutline.untitled", {index: row.index});
/** 行尾字数的三种样子：读到了（`label` 是写好的字）、读不出来、还没读。 */
const wordsOf = (row: Extract<OutlineRow, {kind: "chapter"}>): {readonly state: "ready" | "unavailable" | "pending"; readonly label: string} => {
    const count = props.counts[row.chapter];
    if (count === undefined) return {state: "pending", label: ""};
    return count.kind === "ready" ? {state: "ready", label: text("chapterOutline.words", {count: count.words, value: formatWordCount(count.words)})} : {state: "unavailable", label: ""};
};
</script>

<template>
    <div class="chapters-view" :aria-busy="loading ? 'true' : undefined" data-chapters-view>
        <header class="chapters-view__head">
            <span class="chapters-view__title">{{ text("chapterOutline.title") }}</span>
            <span v-if="props.status === 'ready'" class="chapters-view__count" data-chapters-count>{{ text("chapterOutline.count", {count: total}) }}</span>
        </header>

        <div v-if="props.status === 'loading'" class="chapters-view__state">
            <!-- 延迟出现：读得快的不闪；根上的 aria-busy 一直在。 -->
            <template v-if="showLoading">
                <p class="chapters-view__line" role="status" data-chapters-loading>
                    <span class="i-lucide-loader-circle size-3.5 shrink-0 animate-spin" aria-hidden="true"></span>
                    <span>{{ text("chapterOutline.loading") }}</span>
                </p>
                <div class="chapters-view__bars" aria-hidden="true">
                    <span v-for="bar in 5" :key="bar" class="chapters-view__bar nb-shimmer"></span>
                </div>
            </template>
        </div>
        <div v-else-if="props.status === 'failed'" class="chapters-view__state" role="alert" data-chapters-failed>
            <p class="chapters-view__line chapters-view__line--main">
                <span class="i-lucide-triangle-alert size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true"></span>
                <span>{{ text("chapterOutline.failed") }}</span>
            </p>
            <p class="chapters-view__line">{{ text("chapterOutline.failedNext") }}</p>
            <div><Button variant="secondary" size="sm" @click="emit('retry')">{{ text("world.retry") }}</Button></div>
        </div>
        <div v-else-if="props.status === 'empty'" class="chapters-view__state" data-chapters-empty>
            <p class="chapters-view__line">{{ text("chapterOutline.empty") }}</p>
        </div>
        <VirtualTree
            v-else
            class="min-h-0 flex-1"
            :rows="rows"
            :selected="selected"
            :focus="focus"
            :label="text('chapterOutline.label')"
            :multiple="false"
            :handle-key="handleKey"
            indent-guides="none"
            @row-press="onPress"
            @focus-change="onFocusChange"
        >
            <template #row="slot">
                <div
                    v-bind="slot.bind"
                    :id="slot.domId"
                    v-seen="slot.row.kind === 'chapter' ? slot.row.chapter : null"
                    role="treeitem"
                    class="chapters-row"
                    :class="slot.row.kind === 'group' ? 'chapters-row--group' : 'chapters-row--chapter'"
                    :style="{height: `${slot.height}px`, paddingLeft: `${rowIndent(slot.row.depth)}px`}"
                    :aria-level="slot.row.depth + 1"
                    :aria-setsize="slot.row.setsize"
                    :aria-posinset="slot.row.posinset"
                    :aria-selected="slot.selected"
                    :aria-expanded="slot.row.kind === 'group' ? slot.row.expanded : undefined"
                    :aria-current="slot.row.kind === 'chapter' && slot.row.chapter === props.active ? 'true' : undefined"
                    :data-tree-id="slot.row.id"
                    :data-chapter="slot.row.kind === 'chapter' ? slot.row.chapter : undefined"
                    :data-group="slot.row.kind === 'group' ? slot.row.title : undefined"
                    :data-active="slot.active ? 'true' : undefined"
                    @click="slot.press($event, 'row')"
                >
                    <template v-if="slot.row.kind === 'group'">
                        <span class="chapters-row__twisty" data-tree-twisty data-tree-toggle @click.stop="slot.press($event, 'twisty')">
                            <span class="i-lucide-chevron-right size-3.5" :class="slot.row.expanded ? 'rotate-90' : ''" aria-hidden="true"></span>
                        </span>
                        <span class="min-w-0 truncate">{{ slot.row.title }}</span>
                        <span class="chapters-row__number chapters-row__end">{{ slot.row.chapters }}</span>
                    </template>
                    <template v-else>
                        <span class="chapters-row__number chapters-row__index">{{ slot.row.index }}</span>
                        <span class="min-w-0 truncate chapters-row__name">{{ titleOf(slot.row) }}</span>
                        <span class="chapters-row__end chapters-row__words" data-chapter-words>
                            <template v-if="wordsOf(slot.row).state === 'ready'">{{ wordsOf(slot.row).label }}</template>
                            <span v-else-if="wordsOf(slot.row).state === 'unavailable'" :title="text('chapterOutline.wordsUnavailable')" :aria-label="text('chapterOutline.wordsUnavailable')">—</span>
                            <span v-else class="chapters-row__pending nb-shimmer" aria-hidden="true"></span>
                        </span>
                    </template>
                </div>
            </template>
        </VirtualTree>

        <!-- 断开的提示叠在底部边缘，不进文档流：出现与消失不顶动目录。 -->
        <Transition name="chapters-edge">
            <div v-if="props.disconnected" class="chapters-view__edge" role="status" data-chapters-disconnected>
                <span class="min-w-0 flex-1 truncate">{{ text("world.disconnected") }}</span>
                <Button variant="primary" size="sm" @click="emit('retry')">{{ text("world.retry") }}</Button>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.chapters-view {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 0;
    min-width: 0;
    flex-direction: column;
    color: var(--text-main);
}

.chapters-view__head {
    display: flex;
    flex-shrink: 0;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--view-inset-inline, 6px) var(--space-1) calc(var(--view-inset-inline, 6px) + var(--space-2));
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.chapters-view__title {
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.chapters-view__count {
    font-variant-numeric: tabular-nums;
}

.chapters-view__state {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
    padding: var(--space-2) var(--space-3);
}

.chapters-view__line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.chapters-view__line--main {
    color: var(--text-main);
}

.chapters-view__bars {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-1);
}

.chapters-view__bar {
    display: block;
    height: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.chapters-view__bar:nth-child(odd) {
    width: 80%;
}

.chapters-view__bar:nth-child(even) {
    width: 60%;
}

.chapters-view__edge {
    position: absolute;
    right: var(--space-2);
    bottom: var(--space-2);
    left: var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.chapters-edge-enter-active,
.chapters-edge-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.chapters-edge-enter-from,
.chapters-edge-leave-to {
    opacity: 0;
    transform: translateY(var(--space-2));
}

/* 行：圆角底色，当前章强调色浅底；树没有焦点时当前章改灰底（同设定树），键盘焦点画内嵌线。
   不写 position：行由树绝对定位（`nb-virtual-tree__row`），盖掉它会让行距翻倍；`::before` 照样相对行定位。 */
.chapters-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding-right: var(--space-2);
    border-radius: var(--radius-control);
    color: var(--text-main);
    font-size: var(--text-sm);
    cursor: default;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.chapters-row:hover {
    background: var(--bg-hover);
}

.chapters-row[aria-selected="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

[data-tree]:not(:focus-within) .chapters-row[aria-selected="true"] {
    background: color-mix(in srgb, var(--text-main) 8%, var(--bg-hover));
    color: var(--text-main);
}

[data-tree]:focus-visible .chapters-row[data-active="true"] {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
}

/* 当前章左缘的竖线：换章时从中间长出来、旧的缩回去。 */
.chapters-row--chapter::before {
    content: "";
    position: absolute;
    top: var(--space-1);
    bottom: var(--space-1);
    left: var(--space-1);
    width: 2px;
    border-radius: 1px;
    background: var(--accent-main);
    transform: scaleY(0);
    transition: transform var(--motion-move) var(--ease-layout);
}

.chapters-row--chapter[aria-selected="true"]::before {
    transform: scaleY(1);
}

/* 卷：分节标题的样子，中等字重。 */
.chapters-row--group {
    gap: var(--space-1);
    font-weight: var(--weight-medium);
}

.chapters-row__twisty {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 20px;
    border-radius: 4px;
    color: var(--text-muted);
}

.chapters-row__twisty:hover {
    background: var(--bg-subtle);
}

.chapters-row__twisty > span {
    transition: rotate var(--motion-move) var(--ease-layout);
}

.chapters-row__number {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/* 序号列留够三位数的宽，章名左缘对齐。 */
.chapters-row__index {
    min-width: 3ch;
    text-align: right;
}

.chapters-row__end {
    flex-shrink: 0;
    margin-left: auto;
}

.chapters-row__words {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.chapters-row__pending {
    display: block;
    width: 2.5rem;
    height: var(--space-2);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

/* 选中行的底色深，次级色的序号与字数在上面不够 4.5:1：随行的文字色。 */
.chapters-row[aria-selected="true"] .chapters-row__number,
.chapters-row[aria-selected="true"] .chapters-row__words,
.chapters-row[aria-selected="true"] .chapters-row__twisty {
    color: inherit;
}
</style>
