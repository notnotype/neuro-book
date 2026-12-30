<script setup lang="ts">
/**
 * 侧栏“章节”目录（同名 .md）：卷与章的树。章表、折叠、字数、微摘、当前章都由宿主给，这里只管键盘焦点、查找与定位。
 *
 * 不用共用的 `VirtualTree`：它要求行高相同，而这里卷头、带微摘的章、不带微摘的章三种高度，微摘还要展开收起。几百章全画出来，
 * 没进视野的行由 `content-visibility` 免掉排版。
 */
import {computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, toRef, useId, watch} from "vue";

import {AlertDialog, Button, ContextMenu, IconButton, Input, OverlayScrollbar} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";
import type {TreeKey} from "@notnotype/nb-tree";
import {modifiersOf, TreeDragGhost, useTreeSelection} from "@notnotype/nb-tree/vue";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import type {ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import {useCanonText} from "../../text";
import ChaptersBranch from "./ChaptersBranch.vue";
import {orderedChaptersIn, spotOf} from "./chapters-edit";
import type {ChaptersEditor, OutlineDrop} from "./chapters-edit";
import {chapterRowId, countChapters, filterOutline, formatCount, outlineRows, outlineTotals} from "./chapters-outline";
import type {OutlineRow, OutlineNode} from "./chapters-outline";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";
import {slideRows} from "./outline-motion";
import {useOutlineDrag} from "./use-outline-drag";
import {useOutlineEdit} from "./use-outline-edit";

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
    /** 改章与卷的入口；没有时目录只读：没有新建、菜单里只有打开、不能拖。 */
    editor?: ChaptersEditor | null;
    /** 章的右键菜单里有“版本历史”；点了发 `versions`。 */
    versions?: boolean;
    /** 面板头给的位置；没有时头画在自己里面。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
}>(), {digests: () => ({}), outlined: false, active: null, todayAdded: null, disconnected: false, editor: null, versions: false, headSlots: null});

const emit = defineEmits<{
    /** 单击：先看看（编辑器开 preview 标签）。 */
    (event: "open", chapter: string): void;
    /** 双击、Enter 与菜单“打开”：开常驻标签。 */
    (event: "keep", chapter: string): void;
    (event: "open-aside", chapter: string): void;
    (event: "versions", chapter: string): void;
    /** 改动没有做成：标题与原因，由宿主发通知。起名与删除的原因写在输入框下、确认框里，不经这里。 */
    (event: "refused", title: string, message: string): void;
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

/* ---------- 焦点与正交多选：共用 `@notnotype/nb-tree/vue` `useTreeSelection` ---------- */

const scroller = shallowRef<HTMLElement | null>(null);
const ghostRef = ref<InstanceType<typeof TreeDragGhost> | null>(null);
const treeSelection = useTreeSelection<OutlineRow>({
    rows: () => rows.value,
    selectOnPlainClick: false,
    selectableRow: (row) => row.kind === "chapter",
    selectAllRow: (row) => !searching.value && row.kind === "chapter",
});
const {focus, selectedSet} = treeSelection;
const selectedChapters = computed<readonly string[]>(() => {
    if (treeSelection.selection.value.selected.length === 0) return [];
    const picked = new Set<string>();
    for (const rowId of treeSelection.selection.value.selected) {
        const row = rowById.value.get(rowId);
        if (row?.kind === "chapter") picked.add(row.chapter);
    }
    return picked.size === 0 ? [] : orderedChaptersIn(props.outline, picked);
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

// 当前章换了：焦点跟过去（多选集为空时同步连选锚点），用 Tab 进树时从它开始；它在收起的卷里时焦点不动。
const activeRow = computed(() => {
    if (props.active === null) return null;
    const id = chapterRowId(props.active);
    return rowById.value.has(id) ? id : null;
});
watch([activeRow, scroller], ([id, box], [previous]) => {
    if (id === null) return;
    if (id !== previous || focus.value === null) treeSelection.setFocus(id, {syncAnchorWhenEmpty: true});
    if (box !== null) reveal(id);
}, {immediate: true, flush: "post"});
const onFocus = (): void => {
    if (focus.value === null) treeSelection.setFocus(rows.value[0]?.id ?? null, {syncAnchorWhenEmpty: true});
};

const toggle = (id: string): void => {
    if (searching.value) return;
    emit("update:collapsed", props.collapsed.includes(id) ? props.collapsed.filter((key) => key !== id) : [...props.collapsed, id]);
};
const activateRow = (id: string, keep = false): void => {
    const row = rowById.value.get(id);
    if (row === undefined) return;
    if (row.kind !== "chapter") toggle(id);
    else if (keep) emit("keep", row.chapter);
    else emit("open", row.chapter);
};
const press = (id: string, event: MouseEvent): void => {
    const outcome = treeSelection.press(id, modifiersOf(event));
    if (outcome === "activate") activateRow(id);
};
/** 双击章行。两下单击已经各走过一次 `press`，这里只把它留下；带修饰键的双击是在改选择。 */
const keepRow = (id: string, event: MouseEvent): void => {
    const {toggle: toggled, range} = modifiersOf(event);
    if (!toggled && !range) activateRow(id, true);
};

/* ---------- 改动：起名、新建、挪动、删除（use-outline-edit.ts），拖动（use-outline-drag.ts） ---------- */

const focusTree = (): void => scroller.value?.focus({preventScroll: true});
const editing = useOutlineEdit({
    text,
    editor: () => props.editor,
    outline: () => props.outline,
    counts: () => props.counts,
    digests: () => props.digests,
    collapsed: () => props.collapsed,
    setCollapsed: (keys) => emit("update:collapsed", keys),
    searching,
    closeFind: () => setFinding(false),
    focus,
    setFocus: (id) => treeSelection.setFocus(id, {syncAnchorWhenEmpty: true}),
    selectedChapters: () => selectedChapters.value,
    setSelectedChapters: (chapters, focusChapter) => {
        treeSelection.setSelected(
            chapters.map(chapterRowId),
            focusChapter == null ? undefined : chapterRowId(focusChapter),
        );
    },
    focusTree,
    reveal: (id) => reveal(id),
    open: (chapter, aside) => (aside ? emit("open-aside", chapter) : emit("keep", chapter)),
    versions: () => (props.versions ? (chapter) => emit("versions", chapter) : null),
    refused: (title, message) => emit("refused", title, message),
});
const {edit, deleteOpen, deleteDialog, confirmDelete} = editing;
onBeforeUnmount(editing.dispose);

/** 一项的名字；不在目录里时为空串。 */
const nameAt = (id: string): string => {
    const node = spotOf(props.outline, id)?.node;
    return node === undefined ? "" : editing.nameOf(node);
};
const dragWhatOf = (sources: readonly string[]): string => {
    if (sources.length === 0) return "";
    if (sources.length === 1) return nameAt(sources[0]!);
    return text("chapterOutline.dragChapters", {count: sources.length});
};

const drag = useOutlineDrag({
    scroller,
    outline: () => props.outline,
    movable: () => !searching.value && edit.value === null && editing.writable() !== null,
    sourcesOf: (pressedId) => {
        const row = rowById.value.get(pressedId);
        if (row === undefined) return [];
        if (row.kind === "group") return [pressedId];
        return treeSelection.dragSources(pressedId, {canDrag: (item) => item.kind === "chapter"});
    },
    collapsed: (key) => closed.value.includes(key),
    expand: (key) => toggle(key),
    commit: (drop, sources) => void editing.move(drop.move, sources[0]!, false),
    onCancel: ({sources, point}) => {
        const first = sources[0];
        const what = dragWhatOf(sources);
        if (first === undefined || what === "" || scroller.value === null) return;
        const el = scroller.value.querySelector<HTMLElement>(`[id="${CSS.escape(domId(first))}"]`);
        const rect = el?.getBoundingClientRect();
        const to = rect === undefined ? null : {x: rect.left + 12, y: rect.top};
        ghostRef.value?.flyBack({from: point, to, what, motionRoot: scroller.value});
    },
});
const DROP_TEXT = {into: "chapterOutline.dropInto", before: "chapterOutline.dropBefore", after: "chapterOutline.dropAfter"} as const;
const dropText = (drop: OutlineDrop): string => text(DROP_TEXT[drop.how], {name: nameAt(drop.target)});

slideRows(scroller, () => props.outline);

/* ---------- 右键菜单与“新建”按钮的菜单：同一个浮层 ---------- */

const menu = shallowRef<{readonly x: number; readonly y: number; readonly items: ContextMenuItem[]; readonly anchor: Element | null; readonly row: string | null} | null>(null);
/**
 * 菜单里选的事等菜单收起、焦点回到目录以后再做：起名的输入框与确认框要自己拿焦点，确认框关掉时也要把焦点还给目录，而不是还给
 * 已经不在的菜单项。
 */
let picked: (() => void) | null = null;
const later = (items: readonly ContextMenuItem[]): ContextMenuItem[] => items.map((item) => ({
    ...item,
    ...(item.children === undefined ? {} : {children: later(item.children)}),
    ...(item.action === undefined ? {} : {action: () => { picked = item.action!; }}),
}));
function openMenu(id: string | null, x: number, y: number, anchor: Element | null = null): void {
    const items = later(editing.menuItems(id));
    menu.value = items.length === 0 ? null : {x, y, items, anchor, row: id};
}
function closeMenu(reason: "select" | "outside" | "escape" | "tab"): void {
    menu.value = null;
    const next = picked;
    picked = null;
    if (reason !== "outside") focusTree();
    if (next !== null) void nextTick(next);
}
/** 键盘打开的菜单（菜单键、Shift+F10）也走这里：那时事件落在目录自己身上，按焦点所在的行开，贴着那一行。 */
function onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    const target = event.target as Element;
    const pressed = target.closest<HTMLElement>("[data-tree-id]")?.dataset["treeId"] ?? null;
    if (pressed !== null) {
        treeSelection.context(pressed);
        openMenu(pressed, event.clientX, event.clientY);
        return;
    }
    const keyboard = event.button !== 2;
    const row = keyboard && focus.value !== null ? scroller.value?.querySelector(`[id="${CSS.escape(domId(focus.value))}"]`) ?? null : null;
    if (row === null) {
        openMenu(null, event.clientX, event.clientY);
        return;
    }
    const box = row.getBoundingClientRect();
    openMenu(focus.value, box.left + 24, box.bottom);
}
function toggleCreate(event: MouseEvent): void {
    if (menu.value !== null) {
        menu.value = null;
        return;
    }
    const button = event.currentTarget as HTMLElement;
    const box = button.getBoundingClientRect();
    openMenu(null, box.left, box.bottom + 4, button);
}

/** 改动的按键，同资源管理器：F2 改名、Delete 删除、Alt+↑ 与 Alt+↓ 挪一格、Ctrl+Enter 在侧边打开。认得就返回 true。 */
function editKey(event: KeyboardEvent, id: string): boolean {
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const row = rowById.value.get(id);
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && row?.kind === "chapter") {
        emit("open-aside", row.chapter);
        return true;
    }
    if (props.editor === null) return false;
    if (plain && event.key === "F2") editing.rename(id);
    else if (plain && event.key === "Delete") editing.remove(id);
    else if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        if (!searching.value) editing.step(id, event.key === "ArrowUp" ? -1 : 1);
    } else return false;
    return true;
}

/** 方向键只移焦点（Shift+方向键跨卷连选章，Ctrl+Space 切选，Escape 清空多选），Enter、Space 打开章或开合卷，Mod+Z 撤销目录改动并阻断穿透正文。 */
function onKeydown(event: KeyboardEvent): void {
    if (event.target !== scroller.value) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === "z" && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            if (props.editor !== null) void editing.undo();
            return;
        }
        if ((lower === "z" && event.shiftKey) || (lower === "y" && !event.shiftKey)) {
            event.preventDefault();
            event.stopPropagation();
            if (props.editor !== null) void editing.redo();
            return;
        }
    }
    const key: TreeKey = {key: event.key, shift: event.shiftKey, alt: event.altKey, toggle: event.ctrlKey || event.metaKey};
    const current = focus.value;
    if (current !== null && editKey(event, current)) {
        event.preventDefault();
        return;
    }
    if ((key.key === "Enter" || (key.key === " " && !key.shift)) && !key.alt && !key.toggle) {
        if (current === null) return;
        event.preventDefault();
        treeSelection.clearSelection();
        activateRow(current, true);
        return;
    }
    const page = Math.max(1, Math.floor((scroller.value?.clientHeight ?? 0) / 32) - 1);
    const effect = treeSelection.handleKey(key, page);
    if (effect === null) return;
    event.preventDefault();
    if (effect.kind === "select") {
        if (effect.selection.focus !== null) reveal(effect.selection.focus);
    } else if (effect.kind === "expand" || effect.kind === "collapse") {
        toggle(effect.id);
    } else if (effect.kind === "menu") {
        const row = scroller.value?.querySelector(`[id="${CSS.escape(domId(effect.id))}"]`) ?? null;
        if (row !== null) {
            const box = row.getBoundingClientRect();
            openMenu(effect.id, box.left + 24, box.bottom);
        }
    }
}

/* ---------- 查找与定位 ---------- */

const findInput = shallowRef<HTMLElement | null>(null);
function setFinding(open: boolean): void {
    finding.value = open;
    if (open) {
        treeSelection.clearSelection();
        void nextTick(() => findInput.value?.querySelector("input")?.focus());
    } else {
        query.value = "";
    }
}
function closeFind(): void {
    setFinding(false);
    scroller.value?.focus({preventScroll: true});
}
/** 查找框里回车打开第一个命中的章。 */
function openFirst(): void {
    const first = rows.value.find((row) => row.kind === "chapter");
    if (searching.value && first?.kind === "chapter") emit("keep", first.chapter);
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
    treeSelection.setFocus(chapterRowId(chapter), {syncAnchorWhenEmpty: true});
    reveal(chapterRowId(chapter), "center");
    scroller.value?.focus({preventScroll: true});
}

provide(chaptersTreeKey, {
    counts: toRef(props, "counts"),
    digests: toRef(props, "digests"),
    active: toRef(props, "active"),
    outlined: toRef(props, "outlined"),
    focus,
    selectedSet,
    expanded: (key) => !closed.value.includes(key),
    domId,
    press,
    keep: keepRow,
    edit,
    name: editing.name,
    nameError: editing.nameError,
    naming: editing.naming,
    placeholder: editing.placeholder,
    renamed: editing.renamed,
    landedSet: editing.landedSet,
    menuFor: computed(() => menu.value?.row ?? null),
    draggedSet: drag.draggedSet,
    commitName: (via) => void editing.commitName(via),
    cancelName: editing.cancelName,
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
                        class="nbook-toggle chapters-view__tool" data-chapters-density
                        @click="emit('update:outlined', !props.outlined)"
                    />
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-search"
                        :aria-pressed="finding"
                        :aria-label="text('chapterOutline.find')"
                        :title="text('chapterOutline.find')"
                        class="nbook-toggle chapters-view__tool" data-chapters-find
                        @click="finding ? closeFind() : setFinding(true)"
                    />
                </template>
                <!-- 空书也留着“新建”：可以先建卷。 -->
                <template v-if="props.status === 'ready' || props.status === 'empty'">
                    <IconButton
                        v-if="editing.editable.value"
                        size="xs"
                        icon-class="i-lucide-plus"
                        aria-haspopup="menu"
                        :aria-expanded="menu !== null && menu.anchor !== null"
                        :disabled="editing.blocked.value !== null"
                        :aria-label="text('chapterOutline.create')"
                        :title="editing.blocked.value ?? text('chapterOutline.create')"
                        class="chapters-view__tool"
                        data-chapters-create
                        @click="toggleCreate"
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
        <div v-else-if="props.status === 'empty' && edit === null" class="chapters-view__state" data-chapters-empty>
            <p class="chapters-view__line">{{ text("chapterOutline.empty") }}</p>
            <div v-if="editing.editable.value"><Button variant="secondary" size="sm" :disabled="editing.blocked.value !== null" :title="editing.blocked.value ?? undefined" data-chapters-create-first @click="editing.createChapter(null)">{{ text("chapterOutline.newChapter") }}</Button></div>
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
                    aria-multiselectable="true"
                    :aria-label="text('chapterOutline.label')"
                    :aria-activedescendant="focus !== null && rowById.has(focus) ? domId(focus) : undefined"
                    :data-menu-active="menu !== null ? '' : undefined"
                    data-tree
                    @focus="onFocus"
                    @keydown="onKeydown"
                    @contextmenu="onContextMenu"
                >
                    <div role="none" data-outline-rows><ChaptersBranch :nodes="shown" :depth="0" :parent="null" /></div>
                    <div v-if="drag.mark.value !== null" class="chapters-drop" aria-hidden="true" :data-outline-drop="drag.mark.value.drop.how">
                        <div v-if="drag.mark.value.band !== null" class="chapters-drop__band" :style="{top: `${drag.mark.value.band.top}px`, height: `${drag.mark.value.band.height}px`}"></div>
                        <div v-if="drag.mark.value.line !== null" class="chapters-drop__line" :style="{top: `${drag.mark.value.line.top - 1}px`, left: `${drag.mark.value.line.left}px`}"></div>
                    </div>
                </div>
                <p v-if="rows.length === 0 && searching" class="chapters-view__none" role="status" data-chapters-none>{{ text("chapterOutline.findEmpty", {query: query.trim()}) }}</p>
                <OverlayScrollbar :target="scroller" />
            </div>
            <footer class="chapters-view__foot" data-chapters-foot>
                <span class="chapters-view__sums">
                    <span v-if="bookWords !== null" data-chapters-total>{{ bookWords }}</span>
                    <span v-if="today !== null" :title="text('chapterOutline.todayHint')" data-chapters-today>{{ today }}</span>
                </span>
                <IconButton
                    size="xs"
                    icon-class="i-lucide-locate"
                    :disabled="!locatable"
                    :aria-label="text('chapterOutline.locate')"
                    :title="text(locatable ? 'chapterOutline.locate' : 'chapterOutline.locateNone')"
                    class="chapters-view__tool"
                    data-chapters-locate
                    @click="locate"
                />
            </footer>
        </template>

        <ContextMenu v-if="menu !== null" :open="true" :x="menu.x" :y="menu.y" :items="menu.items" :anchor="menu.anchor" @request-close="closeMenu" />
        <AlertDialog
            v-model:open="deleteOpen"
            :title="deleteDialog.title"
            :description="deleteDialog.description"
            :confirm-label="text('chapterOutline.deleteConfirm')"
            :run="confirmDelete"
            data-chapters-delete
        />
        <TreeDragGhost
            ref="ghostRef"
            :active="drag.dragged.value.length > 0"
            :point="drag.point.value"
            :what="dragWhatOf(drag.dragged.value)"
            :action="drag.mark.value === null ? '' : dropText(drag.mark.value.drop)"
        />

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
    padding: 10px var(--space-4) 6px 17px;
}

.chapters-view__title {
    color: var(--text-main);
    align-self: baseline;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 24px;
}

/* 与标题同一条基线：两处的头都是弹性行，字号不同时居中对齐会差一像素。 */
.chapters-view__count {
    align-self: baseline;
    margin-inline-start: 3px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-normal, 400);
    font-variant-numeric: tabular-nums;
}

/* 头与底栏的图标比章名退后一档；按下的开关用它自己的强调色。 */
.chapters-view__tool:not([aria-pressed="true"], :hover) {
    color: var(--text-muted);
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
    position: relative;
    /* 落点反馈与行的层级只在目录里比，不盖住菜单。 */
    isolation: isolate;
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px 10px var(--space-4);
    outline: none;
}

.chapters-view__scroll[data-outline-dragging] {
    cursor: grabbing;
}

/* 落点：插入线左端一个空心圆标出层级，放进一卷时铺浅底；画法同设定树（nb-tree 的 VirtualTree）。 */
.chapters-drop {
    position: absolute;
    z-index: 1;
    inset: 0 0 auto;
    pointer-events: none;
}

.chapters-drop__band {
    position: absolute;
    right: var(--space-2);
    left: var(--space-2);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
}

.chapters-drop__line {
    position: absolute;
    right: var(--space-2);
    height: 2px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
}

.chapters-drop__line::before {
    content: "";
    position: absolute;
    top: -3px;
    left: -7px;
    box-sizing: border-box;
    width: 8px;
    height: 8px;
    border: 2px solid var(--accent-main);
    border-radius: 50%;
    background: var(--bg-panel);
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
    margin-inline: 16px;
    /* 读数与卷头的文字、面板头的标题同一条竖线。 */
    padding: var(--space-2) 0;
    border-top: var(--border-w) solid var(--divider);
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-variant-numeric: tabular-nums;
}

.chapters-view__sums {
    display: flex;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
}

.chapters-view__sums > * + *::before {
    margin-inline: 8px;
    content: "·";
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
