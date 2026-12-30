<script setup lang="ts">
/**
 * 侧栏“章节”目录（同名 .md）：卷与章的树。章表、折叠、字数、拍点、当前章都由宿主给，这里只管键盘焦点、卷签、查找、定位与换章时的滚动。
 *
 * 不用共用的 `VirtualTree`：它要求行高相同，而这里卷头、当前章的纸片、点开的章、空白章高度都不同，还要展开收起。几百章全画出来，
 * 没进视野的行由 `content-visibility` 免掉排版。
 */
import {computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, toRef, useId, useTemplateRef, watch} from "vue";

import {AlertDialog, Button, ContextMenu, IconButton, OverlayScrollbar} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";
import type {TreeKey} from "@notnotype/nb-tree";
import {modifiersOf, TreeDragGhost, useTreeSelection} from "@notnotype/nb-tree/vue";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import "nbook/ui/sidebar/sidebar-paper.css";
import SidebarFind from "nbook/ui/sidebar/SidebarFind.vue";

import type {ChapterBeat, ChapterDigest} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import {useCanonText} from "../../text";
import ChaptersBranch from "./ChaptersBranch.vue";
import ChaptersVolumes from "./ChaptersVolumes.vue";
import {orderedChaptersIn, spotOf} from "./chapters-edit";
import type {ChaptersEditor, OutlineDrop} from "./chapters-edit";
import {chapterRowId, countChapters, formatCount, outlineRows, outlineTotals} from "./chapters-outline";
import type {OutlineGroup, OutlineRow, OutlineNode} from "./chapters-outline";
import {searchOutline} from "./chapters-search";
import {chaptersTreeKey, wordsSum} from "./chapters-tree";
import type {ChaptersDensity} from "./chapters-tree";
import {DENSITIES, densityItems, moreItems} from "./chapters-tools";
import type {ChaptersTools} from "./chapters-tools";
import {motionOf, slideRows} from "./outline-motion";
import {useChapterSettle} from "./use-chapter-settle";
import {useOutlineDrag} from "./use-outline-drag";
import {useOutlineEdit} from "./use-outline-edit";

const props = withDefaults(defineProps<{
    status: "loading" | "ready" | "empty" | "failed";
    outline: readonly OutlineNode[];
    collapsed: readonly string[];
    counts: Readonly<Record<string, WordCount>>;
    digests?: Readonly<Record<string, ChapterDigest>>;
    density?: ChaptersDensity;
    active?: string | null;
    todayAdded?: number | null;
    disconnected?: boolean;
    /** 改章与卷的入口；没有时目录只读：没有新建、菜单里只有打开、不能拖。 */
    editor?: ChaptersEditor | null;
    /** 章的右键菜单里有“版本历史”；点了发 `versions`。 */
    versions?: boolean;
    /** 目录之外的动作：全书查找、导出、浮动与最大化面板。没有的不出现。 */
    tools?: ChaptersTools | null;
    /** 面板头给的位置；没有时头画在自己里面。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
}>(), {digests: () => ({}), density: "beats", active: null, todayAdded: null, disconnected: false, editor: null, versions: false, tools: null, headSlots: null});

const emit = defineEmits<{
    /** 单击：先看看（编辑器开 preview 标签）。 */
    (event: "open", chapter: string): void;
    /** 双击、Enter 与菜单“打开”：开常驻标签。 */
    (event: "keep", chapter: string): void;
    (event: "open-aside", chapter: string): void;
    (event: "versions", chapter: string): void;
    /** 点了一拍：打开这一章，已写的定位到正文里的原句，没写的把光标放到末尾。 */
    (event: "beat", chapter: string, beat: ChapterBeat): void;
    /** 改动没有做成：标题与原因，由宿主发通知。起名与删除的原因写在输入框下、确认框里，不经这里。 */
    (event: "refused", title: string, message: string): void;
    (event: "update:collapsed", value: string[]): void;
    (event: "update:density", value: ChaptersDensity): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
const uid = useId();

/** 来源每次重算都给新对象：内容没变就留着旧的，别的行不跟着重画（`ChaptersBranch` 的 `v-memo` 按对象比）。 */
const digests = computed<Readonly<Record<string, ChapterDigest>>>((before) => Object.fromEntries(Object.entries(props.digests).map(([chapter, digest]) => {
    const old = before?.[chapter];
    return [chapter, old !== undefined && (old === digest || JSON.stringify(old) === JSON.stringify(digest)) ? old : digest];
})));

/* ---------- 卷签：两卷以上才有；选了一卷只画这一卷，拖动与新建照旧按整本书算。 ---------- */

/** 超过这么多卷时右端多一个列全的菜单：一排签放不下，靠横滑不容易发现。 */
const VOLUME_MENU_FROM = 6;
const volumeGroups = computed<readonly OutlineGroup[]>(() => props.outline.filter((node) => node.kind === "group"));
const pickedVolume = shallowRef<string | null>(null);
/** 选中的卷改了名、删掉了就回到全部。 */
const volume = computed(() => (pickedVolume.value !== null && volumeGroups.value.some((group) => group.key === pickedVolume.value) ? pickedVolume.value : null));
const volumeLabel = (at: number): string => {
    const numerals = text("chapterOutline.numerals");
    return text("chapterOutline.volumeTab", {index: numerals[at] ?? String(at + 1)});
};
const volumeTabs = computed(() => (volumeGroups.value.length < 2 ? [] : [
    {key: null, label: text("chapterOutline.allVolumes"), count: countChapters(props.outline), title: undefined},
    ...volumeGroups.value.map((group, at) => ({key: group.key as string | null, label: volumeLabel(at), count: group.chapters, title: group.title as string | undefined})),
]));
const inVolume = computed<readonly OutlineNode[]>(() => (volume.value === null ? props.outline : volumeGroups.value.filter((group) => group.key === volume.value)));

/* ---------- 查找：命中的章所在的卷一律展开，不改作者自己收起的状态。 ---------- */

const finding = shallowRef(false);
const query = shallowRef("");
const searching = computed(() => finding.value && query.value.trim() !== "");
const found = computed(() => (searching.value ? searchOutline(inVolume.value, query.value, digests.value, (index) => text("chapterOutline.untitled", {index})) : null));
const shown = computed(() => found.value?.nodes ?? inVolume.value);
/** 只画一卷时它总是展开的：选了它又收着，画面就空了。 */
const closed = computed<readonly string[]>(() => (searching.value ? [] : volume.value === null ? props.collapsed : props.collapsed.filter((key) => key !== volume.value)));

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
const foundLabel = computed(() => {
    const now = found.value;
    if (now === null) return "";
    const chapters = text("chapterOutline.volumeChapters", {count: now.chapters});
    return now.beats === 0 ? chapters : text("chapterOutline.foundBeats", {chapters, count: now.beats});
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
/** 吸顶的卷头占的高：它底下的行算看不见。 */
const HEAD_HEIGHT = 34;
/** 把一行滚进视野：已经看得见就不动。用键盘移动、换当前章时直接到位，不带滚动动画。 */
function reveal(row: string): void {
    const box = scroller.value;
    const el = box?.querySelector<HTMLElement>(`[id="${CSS.escape(domId(row))}"]`);
    if (box == null || el == null) return;
    const outer = box.getBoundingClientRect();
    const inner = el.getBoundingClientRect();
    if (inner.top < outer.top + HEAD_HEIGHT) box.scrollTop += inner.top - outer.top - HEAD_HEIGHT - 4;
    else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom + 8;
}

// 当前章换了：焦点跟过去（多选集为空时同步连选锚点），用 Tab 进树时从它开始；它在收起的卷里时焦点不动。
const rowElement = (id: string): HTMLElement | null => scroller.value?.querySelector<HTMLElement>(`[id="${CSS.escape(domId(id))}"]`) ?? null;
const chapterElements = (): HTMLElement[] => [...scroller.value?.querySelectorAll<HTMLElement>("[data-chapter]") ?? []];

/* ---------- 拍点清单开着没有；换章时旧章收不收、列表怎么滚在 use-chapter-settle.ts ---------- */

/** 点开偷看的别的章；当前章缺省开着，作者收起了记在 `currentShut`。 */
const peeking = shallowRef<ReadonlySet<string>>(new Set());
const currentShut = shallowRef(false);
const menuShown = shallowRef(false);
const settle = useChapterSettle({scroller, rowOf: (chapter) => rowElement(chapterRowId(chapter)), rows: chapterElements, menuOpen: menuShown});
const beatsOpen = (chapter: string): boolean => {
    if (props.density === "lines" || searching.value) return false;
    if (chapter === props.active) return !currentShut.value;
    return peeking.value.has(chapter) || settle.lingering.value.has(chapter);
};
function toggleBeats(chapter: string): void {
    if (chapter === props.active) {
        currentShut.value = !currentShut.value;
        return;
    }
    const next = new Set(peeking.value);
    if (!next.delete(chapter)) next.add(chapter);
    peeking.value = next;
}
function pickBeat(chapter: string, at: number): void {
    const beat = digests.value[chapter]?.list?.[at];
    if (beat === undefined) return;
    if (chapter !== props.active) settle.press(chapter);
    emit("beat", chapter, beat);
}

/** 纸片从旧卡滑到新卡。离得太远（跳到别的卷）就直接到位。 */
const SLIDE_LIMIT = 900;
function slideSheet(from: DOMRect | null): void {
    const row = props.active === null ? null : rowElement(chapterRowId(props.active));
    const sheet = row?.querySelector<HTMLElement>("[data-chapter-sheet]") ?? null;
    const motion = scroller.value === null ? null : motionOf(scroller.value);
    if (from === null || row === null || sheet === null || motion === null || motion.duration === 0) return;
    const to = row.getBoundingClientRect();
    if (Math.abs(from.top - to.top) >= SLIDE_LIMIT) return;
    // 位置用 transform、高度用 bottom：卡自己同时在展开，两者各走各的。
    sheet.animate?.([{transform: `translateY(${String(from.top - to.top)}px)`, bottom: `${String(to.height - from.height)}px`}, {transform: "none", bottom: "0px"}], motion);
}

const activeRow = computed(() => {
    if (props.active === null) return null;
    const id = chapterRowId(props.active);
    return rowById.value.has(id) ? id : null;
});
/** 这一次换章是在目录里用指针点出来的：位置已经由 `settle` 对准，不再滚进视野。 */
let placed = false;
let sheetFrom: DOMRect | null = null;
watch(() => props.active, (chapter, previous) => {
    currentShut.value = false;
    if (chapter !== null && peeking.value.has(chapter)) peeking.value = new Set([...peeking.value].filter((item) => item !== chapter));
    sheetFrom = previous == null ? null : rowElement(chapterRowId(previous))?.getBoundingClientRect() ?? null;
    placed = !searching.value && props.density !== "lines" && settle.turnTo(chapter, previous ?? null);
});
watch(() => props.active, () => {
    slideSheet(sheetFrom);
    sheetFrom = null;
}, {flush: "post"});
watch([activeRow, scroller], ([id, box], [previous]) => {
    if (id === null) return;
    if (id !== previous || focus.value === null) treeSelection.setFocus(id, {syncAnchorWhenEmpty: true});
    if (box !== null && !placed) reveal(id);
    placed = false;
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
/** 最近一次单击打开的章：双击留下的是它。 */
let pressedChapter: string | null = null;
const press = (id: string, event: MouseEvent): void => {
    // 双击的第二下算在第一下点的那章上：列表正在对准，第二下可能落到别的章。
    const {toggle: toggled, range} = modifiersOf(event);
    if (event.detail > 1 && !toggled && !range && rowById.value.get(id)?.kind === "chapter") return;
    const outcome = treeSelection.press(id, modifiersOf(event));
    if (outcome !== "activate") return;
    const row = rowById.value.get(id);
    pressedChapter = row?.kind === "chapter" ? row.chapter : null;
    if (row?.kind === "chapter" && row.chapter !== props.active) settle.press(row.chapter);
    activateRow(id);
};
/** 双击章行。两下单击已经各走过一次 `press`，这里只把它留下；带修饰键的双击是在改选择。 */
const keepRow = (id: string, event: MouseEvent): void => {
    const {toggle: toggled, range} = modifiersOf(event);
    if (toggled || range) return;
    // 第一下已经换过去的那章才是要留下的。
    const row = rowById.value.get(id);
    if (row?.kind === "chapter") emit("keep", pressedChapter ?? row.chapter);
    pressedChapter = null;
};

/* ---------- 改动：起名、新建、挪动、删除（use-outline-edit.ts），拖动（use-outline-drag.ts） ---------- */

const focusTree = (): void => scroller.value?.focus({preventScroll: true});
const editing = useOutlineEdit({
    text,
    editor: () => props.editor,
    outline: () => props.outline,
    counts: () => props.counts,
    digests: () => digests.value,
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
    // 只画一卷时按这一卷算落点：空白处是这一卷的末尾，不是全书末尾。
    outline: () => inVolume.value,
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

/* ---------- 菜单：右键、行尾“⋯”、头上的“新建”“更多”、卷签与底栏的“显示方式”共用一个浮层 ---------- */

type MenuOwner = "create" | "more" | "volumes" | "density";
const menu = shallowRef<{readonly x: number; readonly y: number; readonly items: ContextMenuItem[]; readonly anchor: Element | null; readonly row: string | null; readonly owner: MenuOwner | null} | null>(null);
watch(menu, (open) => {
    menuShown.value = open !== null;
}, {flush: "sync"});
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
function openMenu(id: string | null, x: number, y: number, anchor: Element | null = null, owner: MenuOwner | null = null, given: readonly ContextMenuItem[] = editing.menuItems(id)): void {
    const items = later(given);
    menu.value = items.length === 0 ? null : {x, y, items, anchor, row: id, owner};
}
function closeMenu(reason: "select" | "outside" | "escape" | "tab"): void {
    const {anchor = null, owner = null} = menu.value ?? {};
    menu.value = null;
    const next = picked;
    picked = null;
    // 按钮打开的菜单焦点回按钮；选了一项、或在目录里打开的，焦点回目录。
    if (reason !== "outside") {
        if (owner !== null && reason !== "select" && anchor instanceof HTMLElement) anchor.focus({preventScroll: true});
        else focusTree();
    }
    if (next !== null) void nextTick(next);
}
/** 按钮下面打开；开着时再按就收起。 */
function toggleMenu(event: MouseEvent, owner: MenuOwner, items: readonly ContextMenuItem[]): void {
    if (menu.value?.owner === owner) {
        menu.value = null;
        return;
    }
    const button = event.currentTarget as HTMLElement;
    const box = button.getBoundingClientRect();
    openMenu(null, box.left, box.bottom + 4, button, owner, items);
}
function openRowMenu(row: string, anchor: HTMLElement): void {
    if (menu.value?.anchor === anchor) {
        menu.value = null;
        return;
    }
    const box = anchor.getBoundingClientRect();
    treeSelection.context(row);
    openMenu(row, box.left, box.bottom + 4, anchor);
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
    const row = keyboard && focus.value !== null ? rowElement(focus.value) : null;
    if (row === null) {
        openMenu(null, event.clientX, event.clientY);
        return;
    }
    const box = row.getBoundingClientRect();
    openMenu(focus.value, box.left + 24, box.bottom);
}

const densityNow = computed(() => DENSITIES.find((item) => item.id === props.density) ?? DENSITIES[0]!);
const densityMenu = (): ContextMenuItem[] => densityItems(text, props.density, (value) => emit("update:density", value));
const collapsible = computed(() => volumeGroups.value.map((group) => group.key).filter((key) => !props.collapsed.includes(key)));
const moreMenu = (): ContextMenuItem[] => moreItems(text, {
    tools: props.tools,
    // 面板 id 在分节换位、重建以后会变，点的那一刻从面板头上读。
    panelId: () => headAt.value?.end.closest("[data-panel-head]")?.getAttribute("data-panel-head") ?? null,
    outline: props.status === "ready" ? {density: densityMenu(), collapseAll: collapsible.value.length === 0 ? null : () => emit("update:collapsed", [...props.collapsed, ...collapsible.value])} : null,
});
const volumeItems = (): ContextMenuItem[] => [
    {label: text("chapterOutline.allVolumes"), type: "radio", checked: volume.value === null, shortcut: text("chapterOutline.volumeChapters", {count: total.value}), action: () => pickVolume(null)},
    {separator: true},
    ...volumeGroups.value.map((group): ContextMenuItem => ({label: group.title, type: "radio", checked: volume.value === group.key, shortcut: text("chapterOutline.volumeChapters", {count: group.chapters}), action: () => pickVolume(group.key)})),
];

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
    if (key.key === "/" && !key.alt && !key.toggle) {
        event.preventDefault();
        setFinding(true);
        return;
    }
    // 左右键在章上展开、收起拍点；章没有拍、或已经是那个样子时照旧交给树（左键跳到上级卷）。
    const chapterAt = current === null ? undefined : rowById.value.get(current);
    if ((key.key === "ArrowRight" || key.key === "ArrowLeft") && !key.alt && !key.toggle && !key.shift && chapterAt?.kind === "chapter" && props.density !== "lines" && !searching.value) {
        const open = beatsOpen(chapterAt.chapter);
        if ((digests.value[chapterAt.chapter]?.list?.length ?? 0) > 0 && open !== (key.key === "ArrowRight")) {
            event.preventDefault();
            toggleBeats(chapterAt.chapter);
            return;
        }
    }
    if ((key.key === "Enter" || (key.key === " " && !key.shift)) && !key.alt && !key.toggle) {
        if (current === null) return;
        event.preventDefault();
        settle.press(null);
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

/** 让当前章露在列表上三分之一处：前后各看得见几章。 */
function placeActive(): void {
    const box = scroller.value;
    const row = props.active === null ? null : rowElement(chapterRowId(props.active));
    if (box === null || row === null) return;
    box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
}

type ScrollAnchor = {readonly id: string; readonly offset: number};
/** 列表里露出来的第一章，和它离列表顶边多远。 */
function topRow(): ScrollAnchor | null {
    const box = scroller.value;
    if (box === null) return null;
    const top = box.getBoundingClientRect().top;
    for (const row of box.querySelectorAll<HTMLElement>("[data-chapter]")) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom > top) return {id: row.dataset.chapter!, offset: rect.top - top};
    }
    return null;
}
/**
 * 把那一章放回原来的高度。只写回滚动像素不够：查找时行重新建过，没进视野的行（`content-visibility`）先按估计的高度占位，
 * 滚到以后才排成实际高度，上面的内容跟着变长变短，所以接着对齐几帧。
 */
function alignTo(anchor: ScrollAnchor, frames = 6): void {
    const box = scroller.value;
    const row = rowElement(chapterRowId(anchor.id));
    if (box === null || row === null || searching.value) return;
    const off = row.getBoundingClientRect().top - box.getBoundingClientRect().top - anchor.offset;
    if (Math.abs(off) > 0.5) box.scrollTop += off;
    if (frames > 0) requestAnimationFrame(() => alignTo(anchor, frames - 1));
}

const findBox = useTemplateRef<InstanceType<typeof SidebarFind>>("findBox");
const findButton = useTemplateRef<{$el: HTMLElement}>("findButton");
/** 开始查找之前在看哪一卷、滚到哪、当前是哪章；查找完回到原处。 */
let before: {readonly volume: string | null; readonly top: number; readonly anchor: ScrollAnchor | null; readonly active: string | null} | null = null;
watch(searching, (now) => {
    const box = scroller.value;
    if (now) {
        before = {volume: volume.value, top: box?.scrollTop ?? 0, anchor: topRow(), active: props.active};
        // 先在全书里找，免得要找的章在另一卷却显示没有；之后仍可再点某一卷收窄。
        pickedVolume.value = null;
        void settle.quietly(() => {
            if (box !== null) box.scrollTop = 0;
        });
        return;
    }
    const back = before;
    before = null;
    if (back === null) return;
    const moved = back.active !== props.active;
    pickedVolume.value = moved && back.volume !== null && !holdsChapter(back.volume, props.active) ? null : back.volume;
    void settle.quietly(() => {
        if (moved) placeActive();
        else if (box !== null) {
            box.scrollTop = back.top;
            if (back.anchor !== null) alignTo(back.anchor);
        }
    });
});
watch(query, () => {
    if (searching.value && scroller.value !== null) scroller.value.scrollTop = 0;
}, {flush: "post"});
const holdsChapter = (key: string, chapter: string | null): boolean => chapter !== null && (volumesOf(props.outline, chapter)?.includes(key) ?? false);

function setFinding(open: boolean): void {
    finding.value = open;
    if (open) {
        treeSelection.clearSelection();
        void nextTick(() => findBox.value?.focus());
    } else {
        query.value = "";
    }
}
function closeFind(): void {
    setFinding(false);
    findButton.value?.$el.focus({preventScroll: true});
}
/** 查找框里回车去第一处命中：命中的是拍就跳到那一拍，是章就打开它；一处都没有时转去全书里找。 */
function openFirst(): void {
    if (!searching.value) return;
    const first = rows.value.find((row) => row.kind === "chapter");
    if (first?.kind !== "chapter") {
        props.tools?.find?.run(query.value.trim());
        return;
    }
    const hit = found.value?.hits.get(first.chapter);
    if (hit !== undefined && !hit.number && hit.beats.length > 0) pickBeat(first.chapter, hit.beats[0]!);
    else emit("keep", first.chapter);
}

/** 点一个卷签：只留这一卷、从头看；回到“全部”时定位当前章。 */
function pickVolume(key: string | null): void {
    if (key === volume.value) return;
    pickedVolume.value = key;
    treeSelection.clearSelection();
    if (searching.value) return;
    if (key !== null && props.collapsed.includes(key)) emit("update:collapsed", props.collapsed.filter((item) => item !== key));
    void settle.quietly(() => {
        const box = scroller.value;
        if (box === null) return;
        box.scrollTop = 0;
        if (key === null) placeActive();
        const motion = motionOf(box);
        if (motion.duration > 0) box.animate?.([{opacity: 0.2}, {opacity: 1}], motion);
    });
}

/** 吸顶的卷头：滚过去一点才画下沿的渐隐。直接写属性，滚动时不重画目录。 */
function markStuck(): void {
    const box = scroller.value;
    if (box === null) return;
    const top = box.getBoundingClientRect().top;
    for (const head of box.querySelectorAll<HTMLElement>("[data-top]")) head.toggleAttribute("data-stuck", (head.parentElement?.getBoundingClientRect().top ?? top) < top - 3);
}
function onScroll(): void {
    markStuck();
    settle.onScroll();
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
    if (finding.value) {
        before = null;
        setFinding(false);
    }
    if (volume.value !== null && !volumes.includes(volume.value)) pickedVolume.value = null;
    if (volumes.some((key) => props.collapsed.includes(key))) emit("update:collapsed", props.collapsed.filter((key) => !volumes.includes(key)));
    await settle.quietly(() => placeActive());
    treeSelection.setFocus(chapterRowId(chapter), {syncAnchorWhenEmpty: true});
    scroller.value?.focus({preventScroll: true});
}

provide(chaptersTreeKey, {
    counts: toRef(props, "counts"),
    digests,
    active: toRef(props, "active"),
    density: toRef(props, "density"),
    query: computed(() => (searching.value ? query.value.trim() : "")),
    hitOf: (chapter) => found.value?.hits.get(chapter) ?? null,
    beatsOpen,
    toggleBeats,
    lingering: settle.lingering,
    pickBeat,
    openRowMenu,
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
    <div class="chapters-view" :aria-busy="loading ? 'true' : undefined" data-chapters-view :data-density="props.density">
        <!-- 面板头给了位置就送进去，没有（并成标签条、Lab）时画在自己顶上；同一份内容，两处不会同时在。 -->
        <header v-show="headAt === null" class="chapters-view__head">
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <span class="chapters-view__title" data-chapters-title>{{ text("chapterOutline.title") }}</span>
                <span v-if="props.status === 'ready'" class="chapters-view__count" data-chapters-count>{{ text("chapterOutline.count", {count: total}) }}</span>
            </Teleport>
            <span class="flex-1"></span>
            <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                <IconButton
                    v-if="props.status === 'ready'"
                    ref="findButton"
                    size="xs"
                    icon-class="i-lucide-list-filter"
                    :aria-pressed="finding"
                    :aria-label="text('chapterOutline.find')"
                    :title="text('chapterOutline.findHint')"
                    class="nbook-toggle chapters-view__tool" data-chapters-find
                    @click="finding ? closeFind() : setFinding(true)"
                />
                <!-- 空书也留着“新建”：可以先建卷。 -->
                <IconButton
                    v-if="(props.status === 'ready' || props.status === 'empty') && editing.editable.value"
                    size="xs"
                    icon-class="i-lucide-plus"
                    aria-haspopup="menu"
                    :aria-expanded="menu?.owner === 'create'"
                    :disabled="editing.blocked.value !== null"
                    :aria-label="text('chapterOutline.create')"
                    :title="editing.blocked.value ?? text('chapterOutline.create')"
                    class="chapters-view__tool"
                    data-chapters-create
                    @click="toggleMenu($event, 'create', editing.menuItems(null))"
                />
                <IconButton
                    v-if="props.status === 'ready' || props.tools !== null"
                    size="xs"
                    icon-class="i-lucide-ellipsis"
                    aria-haspopup="menu"
                    :aria-expanded="menu?.owner === 'more'"
                    :aria-label="text('chapterOutline.more')"
                    :title="text('chapterOutline.more')"
                    class="chapters-view__tool"
                    data-chapters-more
                    @click="toggleMenu($event, 'more', moreMenu())"
                />
            </Teleport>
            <!-- 查找框盖在标题的位置上，右边的按钮不动。送进面板头时挂在右端那一格，按整行头的宽往左铺。 -->
            <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                <SidebarFind
                    ref="findBox"
                    v-model="query"
                    :open="finding"
                    :label="text('chapterOutline.find')"
                    :placeholder="text('chapterOutline.findPlaceholder')"
                    :close-label="text('chapterOutline.findClose')"
                    data-chapters-find-input
                    @close="closeFind"
                    @submit="openFirst"
                    @down="focusTree(); onFocus()"
                />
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
        <div v-else-if="props.status === 'empty' && edit === null" class="chapters-view__empty" data-chapters-empty>
            <p class="chapters-view__empty-title">{{ text("chapterOutline.empty") }}</p>
            <Button v-if="editing.editable.value" variant="primary" size="md" :disabled="editing.blocked.value !== null" :title="editing.blocked.value ?? undefined" data-chapters-create-first @click="editing.createChapter(null)">{{ text("chapterOutline.newChapter") }}</Button>
        </div>
        <template v-else>
            <ChaptersVolumes
                v-if="volumeTabs.length > 0"
                :tabs="volumeTabs"
                :picked="volume"
                :menu="volumeGroups.length >= VOLUME_MENU_FROM"
                :menu-open="menu?.owner === 'volumes'"
                @pick="pickVolume"
                @menu="(event) => toggleMenu(event, 'volumes', volumeItems())"
            />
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
                    @pointerleave="settle.release"
                    @scroll.passive="onScroll"
                >
                    <div role="none" data-outline-rows><ChaptersBranch :nodes="shown" :depth="0" :parent="null" /></div>
                    <div v-if="drag.mark.value !== null" class="chapters-drop" aria-hidden="true" :data-outline-drop="drag.mark.value.drop.how">
                        <div v-if="drag.mark.value.band !== null" class="chapters-drop__band" :style="{top: `${drag.mark.value.band.top}px`, height: `${drag.mark.value.band.height}px`}"></div>
                        <div v-if="drag.mark.value.line !== null" class="chapters-drop__line" :style="{top: `${drag.mark.value.line.top - 1}px`, left: `${drag.mark.value.line.left}px`}"></div>
                    </div>
                </div>
                <div v-if="rows.length === 0 && searching" class="chapters-view__empty chapters-view__none" role="status" data-chapters-none>
                    <p class="chapters-view__empty-title">{{ text("chapterOutline.findEmpty", {query: query.trim()}) }}</p>
                    <p class="chapters-view__empty-hint">{{ text("chapterOutline.findScope") }}</p>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>
            <footer class="chapters-view__foot" data-chapters-foot>
                <Transition name="chapters-foot">
                    <div v-if="selectedChapters.length > 1" key="selection" class="chapters-view__footline" data-chapters-selection>
                        <span class="chapters-view__sums">{{ text("chapterOutline.selected", {count: selectedChapters.length}) }}</span>
                        <button v-if="editing.editable.value" type="button" class="chapters-link nb-ui-focus-ring-inset" aria-haspopup="menu" :disabled="editing.blocked.value !== null" :title="editing.blocked.value ?? undefined" data-chapters-selection-menu @click="openMenu(chapterRowId(selectedChapters[0]!), $event.clientX, $event.clientY, $event.currentTarget as Element)">{{ text("chapterOutline.selectionActions") }}</button>
                        <IconButton size="xs" icon-class="i-lucide-x" :aria-label="text('chapterOutline.unselect')" :title="text('chapterOutline.unselect')" class="chapters-view__tool" data-chapters-unselect @click="treeSelection.clearSelection()" />
                    </div>
                    <div v-else-if="searching" key="search" class="chapters-view__footline" data-chapters-found>
                        <span class="chapters-view__sums" role="status">{{ foundLabel }}</span>
                        <button v-if="props.tools?.find != null" type="button" class="chapters-link nb-ui-focus-ring-inset" :title="text('chapterOutline.findInBookHint')" data-chapters-find-book @click="props.tools?.find?.run(query.trim())">{{ text("chapterOutline.findInBook") }}<span v-if="props.tools.find.shortcut !== ''" class="chapters-link__key" aria-hidden="true">{{ props.tools.find.shortcut }}</span></button>
                    </div>
                    <div v-else key="totals" class="chapters-view__footline">
                        <span class="chapters-view__sums">
                            <span v-if="bookWords !== null" data-chapters-total>{{ bookWords }}</span>
                            <span v-if="today !== null" :title="text('chapterOutline.todayHint')" data-chapters-today>{{ today }}</span>
                        </span>
                        <IconButton
                            size="xs"
                            :icon-class="densityNow.icon"
                            aria-haspopup="menu"
                            :aria-expanded="menu?.owner === 'density'"
                            :aria-label="text('chapterOutline.density', {name: text(densityNow.key)})"
                            :title="text('chapterOutline.density', {name: text(densityNow.key)})"
                            class="chapters-view__tool"
                            data-chapters-density
                            @click="toggleMenu($event, 'density', densityMenu())"
                        />
                        <IconButton
                            size="xs"
                            icon-class="i-lucide-locate-fixed"
                            :disabled="!locatable"
                            :aria-label="text('chapterOutline.locate')"
                            :title="text(locatable ? 'chapterOutline.locate' : 'chapterOutline.locateNone')"
                            class="chapters-view__tool"
                            data-chapters-locate
                            @click="locate"
                        />
                    </div>
                </Transition>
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
    position: relative;
    display: flex;
    height: 48px;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-1);
    padding-inline: 16px var(--space-4);
    container-type: inline-size;
    /* 画在自己顶上时，查找框的左右留白按这一行头算（SidebarFind.md）。 */
    --sidebar-find-right: 90px;
    --sidebar-find-gap: 76px;
}

.chapters-view__title {
    flex: none;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 24px;
}

/* 窄到放不下时先截它，标题与右端按钮不动。 */
.chapters-view__count {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 头与底栏的图标比章名退后一档；按下的开关用它自己的强调色。 */
.chapters-view__tool:not([aria-pressed="true"], :hover) {
    color: var(--text-muted);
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
    padding: 0 10px 16px;
    outline: none;
    scroll-padding-top: 34px;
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

/* 空书、查不到：一句话居中，下面一个能做的动作。 */
.chapters-view__empty {
    display: grid;
    gap: 8px;
    justify-items: center;
    padding: 56px 14px;
    text-align: center;
}

.chapters-view__empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.chapters-view__empty-hint {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 20px;
}

.chapters-view__none {
    position: absolute;
    inset: 0 0 auto;
}

/* 底栏的三种内容（合计、查找、多选）叠在同一格里淡入淡出，高度不变。 */
.chapters-view__foot {
    position: relative;
    height: 40px;
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.chapters-view__footline {
    position: absolute;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    inset: 0;
    padding: 0 8px 4px 16px;
    white-space: nowrap;
}

.chapters-foot-enter-active,
.chapters-foot-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.chapters-foot-enter-from,
.chapters-foot-leave-to {
    opacity: 0;
}

.chapters-view__sums {
    display: flex;
    min-width: 0;
    flex: 1;
    gap: 10px;
    overflow: hidden;
}

.chapters-link {
    height: 24px;
    flex: none;
    padding-inline: 6px;
    border-radius: var(--radius-control);
    color: var(--accent-text);
    font-size: var(--text-xs);
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.chapters-link__key {
    margin-inline-start: 6px;
}

.chapters-link:not(:disabled):hover {
    background: var(--accent-bg);
}

.chapters-link:disabled {
    color: var(--text-muted);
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
