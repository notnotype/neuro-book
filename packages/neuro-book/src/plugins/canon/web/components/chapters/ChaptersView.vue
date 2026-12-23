<script setup lang="ts">
/**
 * 侧栏“章节”目录（同名 .md）：卷与章的树。章表、折叠、字数、微摘、当前章都由宿主给，这里只管键盘焦点、查找与定位。
 *
 * 不用共用的 `VirtualTree`：它要求行高相同，而这里卷头、带微摘的章、不带微摘的章三种高度，微摘还要展开收起。几百章全画出来，
 * 没进视野的行由 `content-visibility` 免掉排版。
 */
import {computed, nextTick, provide, shallowRef, toRef, useId, watch} from "vue";

import {Button, IconButton, Input, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";
import {navigate, prune} from "@notnotype/nb-tree";
import type {TreeKey} from "@notnotype/nb-tree";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import type {ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import {useCanonText} from "../../text";
import ChaptersBranch from "./ChaptersBranch.vue";
import {chapterRowId, countChapters, filterOutline, formatCount, outlineRows, outlineTotals} from "./chapters-outline";
import type {OutlineNode} from "./chapters-outline";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";

const props = withDefaults(defineProps<{
    status: "loading" | "ready" | "empty" | "failed";
    outline: readonly OutlineNode[];
    collapsed: readonly string[];
    counts: Readonly<Record<string, WordCount>>;
    digests?: Readonly<Record<string, ChapterDigest>>;
    outlined?: boolean;
    active?: string | null;
    todayAdded?: number | null;
    disconnected?: boolean;
    /** 面板头给的位置；没有时头画在自己里面。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
}>(), {digests: () => ({}), outlined: false, active: null, todayAdded: null, disconnected: false, headSlots: null});

const emit = defineEmits<{
    (event: "open", chapter: string): void;
    (event: "update:collapsed", value: string[]): void;
    (event: "update:outlined", value: boolean): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
const uid = useId();

/* ---------- 查找：命中的章所在的卷一律展开，不改作者自己收起的状态。 ---------- */

const finding = shallowRef(false);
const query = shallowRef("");
const searching = computed(() => finding.value && query.value.trim() !== "");
const shown = computed(() => (searching.value ? filterOutline(props.outline, query.value, (index) => text("chapterOutline.untitled", {index})) : props.outline));
const closed = computed<readonly string[]>(() => (searching.value ? [] : props.collapsed));

const rows = computed(() => outlineRows(shown.value, closed.value));
const rowById = computed(() => new Map(rows.value.map((row) => [row.id, row])));
const total = computed(() => countChapters(props.outline));

/* ---------- 加载指示：读得快的不闪（延迟出现、至少停留）；根上的 aria-busy 不延迟。 ---------- */

const loading = computed(() => props.status === "loading");
const showLoading = useDelayedVisibility(loading);

/* ---------- 底栏：全书与今日。全书要等每一章都读完，不把读到一半的数当总数。 ---------- */

const bookWords = computed(() => {
    const {words, complete} = outlineTotals(props.outline, props.counts);
    return complete ? text("chapterOutline.total", {words: wordsSum(text, words)}) : null;
});
const today = computed(() => {
    const added = props.todayAdded;
    if (added === null) return null;
    const size = Math.abs(added);
    return text("chapterOutline.today", {words: text("chapterOutline.words", {count: size, value: `${added < 0 ? "−" : ""}${formatCount(size)}`})});
});

/* ---------- 焦点：键盘焦点所在的行归这里；行没了回到最近的仍在的上级。 ---------- */

const scroller = shallowRef<HTMLElement | null>(null);
const focus = shallowRef<string | null>(null);
watch(rows, (next, previous) => {
    if (focus.value === null) return;
    const parents = new Map(previous.map((row) => [row.id, row.parent]));
    focus.value = prune({selected: [], focus: focus.value, anchor: null}, next, previous, (id) => parents.get(id) ?? null).focus;
});

const domId = (row: string): string => `${uid}-${encodeURIComponent(row)}`;
/** 把一行滚进视野：已经看得见就不动。用键盘移动、换当前章时直接到位，不带滚动动画。 */
function reveal(row: string, block: "nearest" | "center" = "nearest"): void {
    const box = scroller.value;
    const el = box?.querySelector<HTMLElement>(`[id="${CSS.escape(domId(row))}"]`);
    if (box == null || el == null) return;
    const outer = box.getBoundingClientRect();
    const inner = el.getBoundingClientRect();
    if (block === "center") box.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
    else if (inner.top < outer.top) box.scrollTop += inner.top - outer.top - 8;
    else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom + 8;
}

// 当前章换了：焦点跟过去，用 Tab 进树时从它开始；它在收起的卷里时焦点不动。
const activeRow = computed(() => {
    if (props.active === null) return null;
    const id = chapterRowId(props.active);
    return rowById.value.has(id) ? id : null;
});
watch([activeRow, scroller], ([id, box], [previous]) => {
    if (id === null) return;
    if (id !== previous || focus.value === null) focus.value = id;
    if (box !== null) reveal(id);
}, {immediate: true, flush: "post"});
const onFocus = (): void => {
    if (focus.value === null) focus.value = rows.value[0]?.id ?? null;
};

const toggle = (id: string): void => {
    if (searching.value) return;
    emit("update:collapsed", props.collapsed.includes(id) ? props.collapsed.filter((key) => key !== id) : [...props.collapsed, id]);
};
const press = (id: string): void => {
    const row = rowById.value.get(id);
    if (row === undefined) return;
    focus.value = id;
    if (row.kind === "chapter") emit("open", row.chapter);
    else toggle(id);
};

/** 方向键只移焦点（单选、不跟着选中），左右收起展开卷，Enter、Space 打开章或开合卷。 */
function onKeydown(event: KeyboardEvent): void {
    const key: TreeKey = {key: event.key, shift: event.shiftKey, alt: event.altKey, toggle: event.ctrlKey || event.metaKey};
    const current = focus.value;
    if ((key.key === "Enter" || (key.key === " " && !key.shift)) && !key.alt && !key.toggle) {
        if (current === null) return;
        event.preventDefault();
        press(current);
        return;
    }
    const page = Math.max(1, Math.floor((scroller.value?.clientHeight ?? 0) / 32) - 1);
    const effect = navigate(rows.value, {selected: activeRow.value === null ? [] : [activeRow.value], focus: current, anchor: null}, key, page, {selectOnMove: false, multiple: false});
    if (effect === null) return;
    event.preventDefault();
    if (effect.kind === "select") {
        focus.value = effect.selection.focus;
        if (focus.value !== null) reveal(focus.value);
    } else if (effect.kind === "expand" || effect.kind === "collapse") toggle(effect.id);
}

/* ---------- 查找与定位 ---------- */

const findInput = shallowRef<HTMLElement | null>(null);
function setFinding(open: boolean): void {
    finding.value = open;
    if (open) void nextTick(() => findInput.value?.querySelector("input")?.focus());
    else query.value = "";
}
function closeFind(): void {
    setFinding(false);
    scroller.value?.focus({preventScroll: true});
}
/** 查找框里回车打开第一个命中的章。 */
function openFirst(): void {
    const first = rows.value.find((row) => row.kind === "chapter");
    if (searching.value && first?.kind === "chapter") emit("open", first.chapter);
}

/** 当前章所在的每一层卷；不在目录里为 null。 */
function volumesOf(nodes: readonly OutlineNode[], chapter: string): string[] | null {
    for (const node of nodes) {
        if (node.kind === "chapter") {
            if (node.chapter === chapter) return [];
            continue;
        }
        const inside = volumesOf(node.children, chapter);
        if (inside !== null) return [node.key, ...inside];
    }
    return null;
}
const locatable = computed(() => props.status === "ready" && props.active !== null && volumesOf(props.outline, props.active) !== null);
async function locate(): Promise<void> {
    const chapter = props.active;
    if (chapter === null) return;
    const volumes = volumesOf(props.outline, chapter);
    if (volumes === null) return;
    if (finding.value) setFinding(false);
    if (volumes.some((key) => props.collapsed.includes(key))) emit("update:collapsed", props.collapsed.filter((key) => !volumes.includes(key)));
    await nextTick();
    focus.value = chapterRowId(chapter);
    reveal(chapterRowId(chapter), "center");
    scroller.value?.focus({preventScroll: true});
}

provide(chaptersTreeKey, {
    counts: toRef(props, "counts"),
    digests: toRef(props, "digests"),
    active: toRef(props, "active"),
    outlined: toRef(props, "outlined"),
    focus,
    expanded: (key) => !closed.value.includes(key),
    domId,
    press,
});

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="chapters-view" :aria-busy="loading ? 'true' : undefined" data-chapters-view :data-outlined="props.outlined ? '' : undefined">
        <!-- 面板头给了位置就送进去，没有（并成标签条、Lab）时画在自己顶上；同一份内容，两处不会同时在。 -->
        <header v-show="headAt === null" class="chapters-view__head">
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <span class="chapters-view__title" data-chapters-title>{{ text("chapterOutline.title") }}</span>
                <span v-if="props.status === 'ready'" class="chapters-view__count" data-chapters-count>{{ text("chapterOutline.count", {count: total}) }}</span>
            </Teleport>
            <span class="flex-1"></span>
            <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                <template v-if="props.status === 'ready'">
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-text"
                        :aria-pressed="props.outlined"
                        :aria-label="text(props.outlined ? 'chapterOutline.hideDigests' : 'chapterOutline.showDigests')"
                        :title="text(props.outlined ? 'chapterOutline.hideDigests' : 'chapterOutline.showDigests')"
                        data-chapters-density
                        @click="emit('update:outlined', !props.outlined)"
                    />
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-search"
                        :aria-pressed="finding"
                        :aria-label="text('chapterOutline.find')"
                        :title="text('chapterOutline.find')"
                        data-chapters-find
                        @click="finding ? closeFind() : setFinding(true)"
                    />
                </template>
            </Teleport>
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
        <template v-else>
            <Transition name="nb-ui-expand">
                <div v-if="finding" class="nb-ui-expand flex-none">
                    <div>
                        <div ref="findInput" class="chapters-view__find" @keydown.esc.stop.prevent="closeFind" @keydown.enter.prevent="openFirst">
                            <Input
                                v-model="query"
                                type="text"
                                size="sm"
                                clearable
                                icon-class="i-lucide-search"
                                :clear-label="text('chapterOutline.findClear')"
                                :placeholder="text('chapterOutline.findPlaceholder')"
                                :aria-label="text('chapterOutline.find')"
                                data-chapters-find-input
                            />
                        </div>
                    </div>
                </div>
            </Transition>
            <div class="chapters-view__main">
                <div
                    ref="scroller"
                    class="chapters-view__scroll"
                    role="tree"
                    tabindex="0"
                    :aria-label="text('chapterOutline.label')"
                    :aria-activedescendant="focus !== null && rowById.has(focus) ? domId(focus) : undefined"
                    data-tree
                    @focus="onFocus"
                    @keydown="onKeydown"
                >
                    <ChaptersBranch :nodes="shown" :depth="0" />
                </div>
                <p v-if="rows.length === 0" class="chapters-view__none" role="status" data-chapters-none>{{ text("chapterOutline.findEmpty", {query: query.trim()}) }}</p>
                <OverlayScrollbar :target="scroller" />
            </div>
            <footer class="chapters-view__foot" data-chapters-foot>
                <span class="chapters-view__sums">
                    <span v-if="bookWords !== null" data-chapters-total>{{ bookWords }}</span>
                    <span v-if="today !== null" :title="text('chapterOutline.todayHint')" data-chapters-today>{{ today }}</span>
                </span>
                <IconButton
                    size="sm"
                    icon-class="i-lucide-locate"
                    :disabled="!locatable"
                    :aria-label="text('chapterOutline.locate')"
                    :title="text(locatable ? 'chapterOutline.locate' : 'chapterOutline.locateNone')"
                    data-chapters-locate
                    @click="locate"
                />
            </footer>
        </template>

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
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-1) var(--space-3);
}

.chapters-view__title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.chapters-view__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal, 400);
    font-variant-numeric: tabular-nums;
}

.chapters-view__find {
    padding: 3px var(--space-3) var(--space-2);
}

.chapters-view__main {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.chapters-view__scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px var(--space-2) var(--space-4);
    outline: none;
}

.chapters-view__none {
    position: absolute;
    inset: var(--space-2) var(--space-4) auto;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.chapters-view__foot {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 40px;
    margin-inline: var(--space-3);
    /* 读数与卷头的文字、面板头的标题同一条竖线。 */
    padding: var(--space-1) 0 var(--space-1) 9px;
    border-top: var(--border-w) solid var(--divider);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.chapters-view__sums {
    display: flex;
    min-width: 0;
    gap: var(--space-3);
    overflow: hidden;
    white-space: nowrap;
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
</style>
