<script setup lang="ts">
/**
 * 侧栏“设定”里的条目树（同名 .md，docs/specs/canon/author-ui.md 输出 2、5）：共用树 `VirtualTree`（`@notnotype/nb-tree/vue`）加条目的行。
 * 各层读到的数据、展开了哪些、选中哪个都由宿主给；焦点行与按字母跳转的那一串在这里（单选，方向键只移焦点、Enter 打开）。
 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {Button, ContextMenu, EmptyState} from "@notnotype/nb-ui/components";
import {findByPrefix, navigate, prune, TYPEAHEAD_RESET} from "@notnotype/nb-tree";
import type {MotionNote, TreeKey} from "@notnotype/nb-tree";
import {VirtualTree} from "@notnotype/nb-tree/vue";
import type {TreeDropFeedback, TreeDropTarget} from "@notnotype/nb-tree/vue";

import {ENTRY_KINDS} from "../../../shared/entry-kinds";
import {useCanonText} from "../../text";
import "nbook/ui/sidebar/sidebar-paper.css";
import {entryDrop, entryDropKey, NO_DROP} from "./entry-drop";
import type {EntryDropAction, EntryDropOver, EntryMove} from "./entry-drop";
import {entryStamps, kindTone} from "./entry-look";
import {entryRows, FOLDER_PREFIX, ROOT_LAYER} from "./entry-tree";
import type {EntryTreeItem, EntryTreeLayer, EntryTreeRow} from "./entry-tree";

const props = withDefaults(defineProps<{
    layers: Readonly<Record<string, EntryTreeLayer>>;
    expanded: readonly string[];
    selected?: string;
    disconnected?: boolean;
    /** 有右键菜单“在它下面新建”，空着时是带新建按钮的空状态；默认 false。 */
    creatable?: boolean;
    /** 现在不能写：空状态的按钮禁用，悬停提示是它。 */
    blockedReason?: string;
    /** 空状态里有“新建人物”（“人物”这个种类登记了）；默认 true。 */
    createPerson?: boolean;
    /** 条目能拖（输出 61）；现在不能写时宿主给 false。默认 false。 */
    movable?: boolean;
}>(), {createPerson: true});

const emit = defineEmits<{
    (event: "open", id: string): void;
    (event: "update:expanded", value: string[]): void;
    (event: "more", parent: string | null): void;
    (event: "retry"): void;
    /** 右键菜单里的“在它下面新建”；`parent` 为 null 是在根这一层（空白处、分组行、“再显示”上右键）。只在宿主接了它时有菜单。 */
    (event: "create", parent: string | null): void;
    /** 空状态的“新建人物”。 */
    (event: "create-person"): void;
    /** 拖动放下（输出 61）：把条目放到这里；宿主在一次写入里先写 `keep`（有时）、再写 `placement`。 */
    (event: "move", move: EntryMove): void;
}>();

const text = useCanonText();

const rows = computed(() => entryRows(props.layers, props.expanded));
const rowById = computed(() => new Map(rows.value.map((row) => [row.id, row])));
const selected = computed(() => (props.selected === undefined ? [] : [props.selected]));

const rootState = computed<"loading" | "empty" | "tree">(() => {
    const root = props.layers[ROOT_LAYER];
    if (root === undefined || (root.loading && root.items.length === 0)) return "loading";
    return root.items.length === 0 ? "empty" : "tree";
});

/** 行尾的说明：已删除优先于未出场（已删除的条目不再谈出不出场）。 */
const noteOf = (item: EntryTreeItem): string | null => (item.deleted ? text("entries.deleted") : item.appeared ? null : text("entries.unappeared"));
const titleOf = (row: EntryTreeRow): string => {
    switch (row.kind) {
        case "folder": return row.title;
        case "entry": return row.item.name;
        case "more": return text("entries.more", {count: row.count});
        case "loading": return text("entries.loading");
    }
};
const isPerson = (item: EntryTreeItem): boolean => item.type.trim() === ENTRY_KINDS.person;
/** 人物的单字印章，按此刻读到的全部人物取分得开的字；展开更多以后同名字的可能换一个字。 */
const stamps = computed(() => {
    const people = new Map<string, EntryTreeItem>();
    for (const layer of Object.values(props.layers)) for (const item of layer.items) if (isPerson(item)) people.set(item.id, item);
    return entryStamps([...people.values()]);
});
const stampOf = (row: EntryTreeRow): string | undefined => (row.kind === "entry" && isPerson(row.item) ? stamps.value.get(row.item.id) : undefined);
/** 行首的色点或印章用哪一档色相：条目按种类；分组名就是一个种类时用它的，否则看成员共同的种类。 */
const toneOf = (row: EntryTreeRow): string | undefined => {
    if (row.kind === "entry") return kindTone(row.item.type);
    if (row.kind !== "folder") return undefined;
    const byName = kindTone(row.title);
    return byName === kindTone("") && row.memberType !== null ? kindTone(row.memberType) : byName;
};
/** 分组里有几条：根这一层读全了才写，读到一半的数会一截一截地变。 */
const folderCounts = computed<ReadonlyMap<string, number>>(() => {
    const root = props.layers[ROOT_LAYER];
    const counts = new Map<string, number>();
    if (root === undefined || root.remaining > 0) return counts;
    for (const item of root.items) counts.set(item.folder, (counts.get(item.folder) ?? 0) + 1);
    return counts;
});
const countOf = (row: EntryTreeRow): string | undefined => {
    const count = row.kind === "folder" ? folderCounts.value.get(row.title) : undefined;
    return count === undefined ? undefined : String(count);
};
/** 名字后面那一句简介：最上面一层的条目才写，名字长的不写（剩下的地方只够几个字，成了省略号）。 */
const BRIEF_NAME_MAX = 7;
const briefOf = (row: EntryTreeRow): string => (row.kind === "entry" && (row.parent === null || row.parent.startsWith(FOLDER_PREFIX)) && [...row.item.name].length <= BRIEF_NAME_MAX ? row.item.brief ?? "" : "");
/** 行首留白：分组与它的条目齐头，下级条目往里缩一格。分组下的条目深一层是树的层级，不是视觉上的一格。 */
const STEP = 20;
const indents = computed<ReadonlyMap<string, number>>(() => {
    const map = new Map<string, number>();
    for (const row of rows.value) map.set(row.id, row.parent === null || row.parent.startsWith(FOLDER_PREFIX) ? 8 : (map.get(row.parent) ?? 8) + STEP);
    return map;
});
/** 次级色：没出场、已删除的条目，“再显示”与“读取中”（选中的行上不用，见样式）。 */
const mutedOf = (row: EntryTreeRow): boolean => (row.kind === "entry" ? !row.item.appeared || row.item.deleted : row.kind !== "folder");

/* ---------- 焦点：键盘焦点所在的行归这里（宿主只管选中哪个条目）；行没了回到最近的仍在的上级。 ---------- */

const focus = shallowRef<string | null>(null);
watch(rows, (next, previous) => {
    if (focus.value === null) return;
    const gone = previous.findIndex((row) => row.id === focus.value && row.kind === "more");
    if (gone >= 0 && !next.some((row) => row.id === focus.value)) {
        // 读完了最后一页，“再显示”没了：落到新读出的第一项，接着往下看；按“回到上级”会被送回这一层的开头。
        const before = gone > 0 ? next.findIndex((row) => row.id === previous[gone - 1]!.id) : -1;
        const landing = next.slice(before + 1).find((row) => row.focusable !== false);
        if (landing !== undefined) {
            focus.value = landing.id;
            return;
        }
    }
    const parents = new Map(previous.map((row) => [row.id, row.parent]));
    focus.value = prune({selected: [], focus: focus.value, anchor: null}, next, previous, (id) => parents.get(id) ?? null).focus;
});

/**
 * 焦点跟着宿主的选中走（输出 5“用 Tab 进树时从选中的条目开始”）：作者在别处换了打开的条目，回到树上从它开始，
 * 共用树把焦点行滚进视口。选中的条目不在可见的行里（在收起的分组下）时焦点不动。
 */
watch(() => props.selected, (id) => {
    if (id !== undefined && rowById.value.has(id)) focus.value = id;
}, {immediate: true});

/** 用 Tab 进树时还没有焦点行（没有选中的条目）：从第一行开始，方向键才有起点。 */
const onFocusChange = (focused: boolean): void => {
    if (focused && focus.value === null) focus.value = rows.value.find((row) => row.focusable !== false)?.id ?? null;
};

/* ---------- 接着读：点“再显示”，或滚到离底不远时自动读一页。 ---------- */

/** 离最后一行的底不到这么多像素就接着读。 */
const AUTO_MORE_DISTANCE = 120;
type MoreRow = Extract<EntryTreeRow, {kind: "more"}>;
/** 末行是“再显示”时才自动读；夹在中间的那些（展开的条目下面）要作者自己点。 */
const tailMore = computed((): MoreRow | null => {
    const last = rows.value.at(-1);
    return last?.kind === "more" ? last : null;
});
/** 这一层读到哪了：读成一页它就变，读失败它不变。 */
const tailProgress = computed(() => (tailMore.value === null ? null : `${tailMore.value.layer}:${String(props.layers[tailMore.value.layer]?.items.length ?? 0)}:${String(tailMore.value.count)}`));
/** 已经为它读过一次的进度：读失败时进度不变，不再自动重试，等作者点。 */
let asked: string | null = null;
let endDistance = Number.POSITIVE_INFINITY;
const askMore = (row: MoreRow): void => {
    if (row === tailMore.value) asked = tailProgress.value;
    emit("more", row.layer === ROOT_LAYER ? null : row.layer);
};
const autoMore = (): void => {
    if (tailMore.value === null || props.disconnected || endDistance >= AUTO_MORE_DISTANCE || asked === tailProgress.value) return;
    askMore(tailMore.value);
};
const onEndDistance = (distance: number): void => {
    endDistance = distance;
    autoMore();
};
// 行数变了，手上的距离就过期了：等共用树按新的行数再报一次，不按旧的多读一页。
watch(() => rows.value.length, () => {
    endDistance = Number.POSITIVE_INFINITY;
});
// 新的一页全落在收起的分组里时行数不变，共用树不再报距离：按手上的接着读，直到填满一屏或读完。
watch(tailProgress, () => {
    asked = null;
    autoMore();
}, {flush: "post"});

const toggle = (id: string): void => {
    emit("update:expanded", props.expanded.includes(id) ? props.expanded.filter((item) => item !== id) : [...props.expanded, id]);
};

/** 点或按 Enter 一行：条目打开（不动展开：它下面又有子条目，打开它不该顺带收起），分组展开收起，“再显示”读下一页。 */
const activate = (row: EntryTreeRow): void => {
    if (row.kind === "entry") emit("open", row.id);
    else if (row.kind === "folder") toggle(row.id);
    else if (row.kind === "more") askMore(row);
};

const onPress = (id: string, _modifiers: unknown, part: "twisty" | "row"): void => {
    const row = rowById.value.get(id);
    if (row === undefined) return;
    focus.value = id;
    // 箭头只展开收起、不打开（20 像素见方的点击目标）。
    if (part === "twisty" && row.expandable) toggle(id);
    else activate(row);
};

/** 按字母跳转：连打的几个字在 `TYPEAHEAD_RESET` 内算一串。 */
let typed = "";
let typedTimer: ReturnType<typeof setTimeout> | null = null;
onBeforeUnmount(() => {
    if (typedTimer !== null) clearTimeout(typedTimer);
});
const typeahead = (char: string): boolean => {
    if (typedTimer !== null) clearTimeout(typedTimer);
    typedTimer = setTimeout(() => {
        typed = "";
        typedTimer = null;
    }, TYPEAHEAD_RESET);
    typed += char;
    const found = findByPrefix(rows.value, focus.value, typed, titleOf);
    if (found !== null) focus.value = found;
    return true;
};

/** 树上的按键：方向键只移焦点（单选、不跟着选中），左右展开收起，Enter 打开，菜单键开右键菜单，字母跳转。 */
const handleKey = (key: TreeKey, page: number): "none" | "handled" | {readonly menu: string} => {
    const current = focus.value === null ? undefined : rowById.value.get(focus.value);
    // Space 同 Enter：单选的树没有“切换选择”，树又是滚动层，不接住它浏览器会翻一页、焦点行不动。
    if ((key.key === "Enter" || (key.key === " " && !key.shift)) && !key.alt && !key.toggle) {
        if (current === undefined) return "none";
        activate(current);
        return "handled";
    }
    const effect = navigate(rows.value, {selected: selected.value, focus: focus.value, anchor: null}, key, page, {selectOnMove: false, multiple: false});
    if (effect === null) return key.key.length === 1 && key.key !== " " && !key.toggle && !key.alt && typeahead(key.key) ? "handled" : "none";
    switch (effect.kind) {
        case "none": return "handled";
        case "select":
            focus.value = effect.selection.focus;
            return "handled";
        case "expand":
        case "collapse":
            toggle(effect.id);
            return "handled";
        case "menu":
            return props.creatable ? {menu: effect.id} : "none";
    }
};

/* ---------- 拖动（输出 61）：手势、反馈的像素与拖影在共用树里，落点规则在 `entry-drop.ts`，写入归宿主。 ---------- */

const drag = shallowRef<{readonly sources: readonly string[]; readonly action: EntryDropAction} | null>(null);
const actionAt = (over: EntryDropOver | null): EntryDropAction => {
    const source = drag.value?.sources[0];
    return source === undefined || over === null ? NO_DROP : entryDrop(source, rows.value, props.layers, over);
};
const startDrag = (id: string): boolean => {
    const row = rowById.value.get(id);
    if (props.movable !== true || row?.kind !== "entry" || row.item.deleted) return false;
    drag.value = {sources: [id], action: NO_DROP};
    return true;
};
/** 树外没有落点（设定树不往编辑区、对话里拖）。 */
const resolveDrop = (target: TreeDropTarget): {readonly over: EntryDropOver; readonly action: EntryDropAction} | null => (target.kind === "outside" || drag.value === null ? null : {over: target, action: actionAt(target)});
// 共用树同步发出 `drag-hover`，放下时比较的“最后显示的动作”要在这里写好（见 VirtualTree.md 的“拖动”第 2 条）。
const onDragHover = (over: EntryDropOver | null): void => {
    if (drag.value !== null) drag.value = {...drag.value, action: actionAt(over)};
};
/**
 * 结构变化的预告：放下以后树刷新时，被拖的那一行（与接替它的那一行）从原位置滑到新位置。条目的 id 移动后不变，只有新旧位置都看得见
 * 时才有滑动；放进收起的条目时那一行就此不见，靠保存后的提示交代去处。
 */
const motion = shallowRef<MotionNote | null>(null);
let motionSeq = 0;
const onDragDrop = (over: EntryDropOver | null): void => {
    const action = actionAt(over);
    drag.value = null;
    if (action.kind === "none") return;
    const moved = [action.placement.entry, ...(action.keep === null ? [] : [action.keep.entry])];
    motion.value = {id: ++motionSeq, moves: moved.map((id) => ({from: id, to: id})), arrivals: [], departures: []};
    emit("move", {placement: action.placement, keep: action.keep});
};
const onDragCancel = (): void => {
    drag.value = null;
};
const onDragExpand = (id: string): void => {
    if (!props.expanded.includes(id)) emit("update:expanded", [...props.expanded, id]);
};
/** 放进一行（条目、分组）：那一行连同展开的子孙浅底、那一行再深一档；放到两行之间：上级那一层浅底加插入线。 */
const feedback = (action: EntryDropAction): TreeDropFeedback | null => {
    switch (action.kind) {
        case "none": return null;
        case "into":
        case "folder": return {kind: action.kind, band: action.target, header: true};
        case "place": return {kind: "place", band: action.band, line: action.line};
    }
};
/** 停在收起的条目、分组上要放进去时展开它。 */
const expandOnHover = (_over: EntryDropOver, action: EntryDropAction): string | null => {
    if (action.kind !== "into" && action.kind !== "folder") return null;
    const row = rowById.value.get(action.target);
    return row !== undefined && row.expandable && !row.expanded ? row.id : null;
};
const nameOf = (id: string): string => {
    const row = rowById.value.get(id);
    return row === undefined ? "" : titleOf(row);
};
const describeDrag = (sources: readonly string[], action: EntryDropAction): {readonly what: string; readonly action: string} => {
    const what = sources[0] === undefined ? "" : nameOf(sources[0]);
    switch (action.kind) {
        case "none": return {what, action: ""};
        case "into": return {what, action: text("entries.drop.into", {name: nameOf(action.target)})};
        case "folder": return {what, action: text("entries.drop.folder", {name: action.title})};
        case "place": return {what, action: text(action.anchor.side === "after" ? "entries.drop.after" : "entries.drop.before", {name: nameOf(action.anchor.id)})};
    }
};

/* ---------- 右键菜单（输出 4、5）：右键一行、或焦点在一行上按菜单键与 Shift+F10。分组与“再显示”不是条目，按根这一层算。 ---------- */

const menu = shallowRef<{x: number; y: number; parent: string | null} | null>(null);
const openMenu = (id: string | null, x: number, y: number): void => {
    if (!props.creatable) return;
    const row = id === null ? undefined : rowById.value.get(id);
    menu.value = {x, y, parent: row?.kind === "entry" ? row.id : null};
};
/** 不能新建时行上的右键照浏览器的（同空白处 `blank-menu` 为 false）。 */
const onRowContext = (event: MouseEvent, context: (event: MouseEvent) => void): void => {
    if (!props.creatable) return;
    event.preventDefault();
    context(event);
};
const menuItems = computed(() => [{label: text("entries.createUnder"), iconClass: "i-lucide-plus", action: () => emit("create", menu.value?.parent ?? null)}]);
</script>

<template>
    <div class="flex h-full min-h-0 min-w-0 flex-col">
        <!-- 空状态与读取占位不进树：给它们一个自己的滚动层，矮侧栏里新建按钮不被裁掉（视图 layout: "fill"，外壳不替它滚）。 -->
        <div v-if="rootState !== 'tree'" class="min-h-0 flex-1 overflow-y-auto">
            <p v-if="rootState === 'loading'" class="px-3 py-2 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
            <EmptyState
                v-else-if="rootState === 'empty' && props.creatable"
                icon-class="i-lucide-book-open"
                :title="text('entries.emptyTitle')"
                :description="text('entries.emptyHint')"
                data-entries-empty
            >
                <template #action>
                    <div class="flex flex-wrap justify-center gap-[var(--space-2)]">
                        <Button v-if="props.createPerson" variant="primary" :disabled="props.blockedReason !== undefined && props.blockedReason !== ''" :title="props.blockedReason || undefined" @click="emit('create-person')">{{ text("entries.createPerson") }}</Button>
                        <Button :variant="props.createPerson ? 'secondary' : 'primary'" :disabled="props.blockedReason !== undefined && props.blockedReason !== ''" :title="props.blockedReason || undefined" @click="emit('create', null)">{{ text("entries.createEntry") }}</Button>
                    </div>
                </template>
            </EmptyState>
            <p v-else-if="rootState === 'empty'" class="px-3 py-2 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.empty") }}</p>
        </div>
        <VirtualTree
            v-else
            class="entry-tree min-h-0 flex-1"
            :rows="rows"
            :selected="selected"
            :focus="focus"
            :label="text('entries.label')"
            :multiple="false"
            :handle-key="handleKey"
            indent-guides="none"
            :blank-menu="props.creatable === true"
            :start-drag="startDrag"
            :resolve-drop="resolveDrop"
            :action-key="entryDropKey"
            :drag="drag"
            :feedback="feedback"
            :describe-drag="describeDrag"
            :expand-on-hover="expandOnHover"
            :motion="motion"
            @row-press="onPress"
            @row-context="openMenu"
            @blank-context="(x: number, y: number) => openMenu(null, x, y)"
            @focus-change="onFocusChange"
            @end-distance="onEndDistance"
            @drag-hover="onDragHover"
            @drag-drop="onDragDrop"
            @drag-cancel="onDragCancel"
            @drag-expand="onDragExpand"
        >
            <template #row="slot">
                <div
                    v-bind="slot.bind"
                    :id="slot.domId"
                    role="treeitem"
                    class="entry-tree-row"
                    :class="slot.row.kind === 'folder' ? 'entry-tree-row--folder' : ''"
                    :style="{height: `${slot.height}px`, paddingLeft: `${indents.get(slot.row.id) ?? 8}px`, '--entry-tone': toneOf(slot.row)}"
                    :aria-level="slot.row.depth + 1"
                    :aria-setsize="slot.row.setsize"
                    :aria-posinset="slot.row.posinset"
                    :aria-selected="slot.selected"
                    :aria-expanded="slot.row.expandable ? slot.row.expanded : undefined"
                    :data-tree-id="slot.row.id"
                    :data-active="slot.active ? 'true' : undefined"
                    @click="slot.press($event, 'row')"
                    @contextmenu="onRowContext($event, slot.context)"
                >
                    <span v-if="stampOf(slot.row) !== undefined" class="entry-tree-row__stamp" :data-stamp="stampOf(slot.row)" aria-hidden="true"></span>
                    <span v-else-if="toneOf(slot.row) !== undefined" class="entry-tree-row__dot" aria-hidden="true"></span>
                    <span class="entry-tree-row__name truncate" :class="mutedOf(slot.row) ? 'entry-tree-row__muted' : ''" :title="titleOf(slot.row)">{{ titleOf(slot.row) }}</span>
                    <span v-if="briefOf(slot.row) !== ''" class="entry-tree-row__brief" :title="briefOf(slot.row)" data-entry-brief>{{ briefOf(slot.row) }}</span>
                    <span v-if="slot.row.kind === 'entry' && noteOf(slot.row.item) !== null" class="entry-tree-row__note">{{ noteOf(slot.row.item) }}</span>
                    <span v-if="countOf(slot.row) !== undefined" class="entry-tree-row__count" :data-count="countOf(slot.row)" aria-hidden="true"></span>
                    <span v-if="slot.row.expandable" class="entry-tree-row__twisty" data-tree-twisty data-tree-toggle @click.stop="slot.press($event, 'twisty')"><span class="i-lucide-chevron-right" :data-open="slot.row.expanded ? '' : undefined" aria-hidden="true"></span></span>
                </div>
            </template>
        </VirtualTree>
        <!-- 停在树下面：出现时只缩短树的视口，行不移动。播报区一直挂着。 -->
        <div role="status" class="shrink-0">
            <div v-if="props.disconnected" class="flex flex-wrap items-center gap-2 border-t border-[var(--divider)] bg-[var(--status-warning-bg)] px-2 py-1.5 text-[length:var(--text-xs)] text-[var(--text-main)]" data-entries-disconnected>
                <span class="i-lucide-alert-triangle size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
                <span class="min-w-0 flex-1">{{ text("world.disconnected") }}</span>
                <Button variant="primary" size="sm" @click="emit('retry')">{{ text("world.retry") }}</Button>
            </div>
        </div>
        <ContextMenu v-if="menu !== null" :open="true" :x="menu.x" :y="menu.y" :items="menuItems" @request-close="menu = null" />
    </div>
</template>

<style scoped>
/* 行高 32px：树按 `--control-h-sm` 量一行的高（VirtualTree 的探针），只在这棵树里改。 */
.entry-tree {
    --control-h-sm: 32px;
}

/* 当前条目是一张浮起的纸，别的行没有框；键盘焦点画内嵌线。 */
.entry-tree-row {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
    padding-right: 6px;
    border-radius: 9px;
    color: var(--text-main);
    cursor: default;
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
    user-select: none;
}

.entry-tree-row:hover {
    background: var(--side-hover);
}

.entry-tree-row[aria-selected="true"] {
    background: var(--bg-panel);
    box-shadow: var(--side-lift);
}

[data-tree]:focus-visible .entry-tree-row[data-active="true"] {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

/* 分组头：小一号、中等字重，压在分节头之下、条目之上。 */
.entry-tree-row--folder {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.entry-tree-row__dot {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 3px;
    background: var(--entry-tone);
}

/* 条目的色点占印章那么宽的一格：一列名字从同一处起。 */
.entry-tree-row:not(.entry-tree-row--folder) > .entry-tree-row__dot {
    margin-inline: 6px;
}

.entry-tree-row__stamp {
    display: grid;
    width: 20px;
    height: 20px;
    flex: none;
    place-items: center;
    border-radius: 6px;
    background: color-mix(in srgb, var(--entry-tone) 15%, transparent);
    color: var(--entry-tone);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: 700;
    line-height: 1;
}

.entry-tree-row__stamp::before {
    content: attr(data-stamp);
}

.entry-tree-row__name {
    min-width: 0;
    flex: 0 1 auto;
}

.entry-tree-row__stamp + .entry-tree-row__name {
    font-weight: var(--weight-medium);
}

/* 简介只占名字剩下的地方：先截它，再截名字。 */
.entry-tree-row__brief {
    min-width: 0;
    flex: 1 1 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.entry-tree-row__note {
    flex: none;
    margin-left: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.entry-tree-row__count {
    flex: none;
    margin-left: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
}

/* 数画在伪元素里：读屏已经报“共几项”，不再念一遍。 */
.entry-tree-row__count::before {
    content: attr(data-count);
}

.entry-tree-row__muted {
    color: var(--text-muted);
}

/* 展开标记在行尾，24px 见方的点击目标；转动按位移的时长。 */
.entry-tree-row__twisty {
    display: grid;
    width: 24px;
    height: 24px;
    flex: none;
    place-items: center;
    margin-left: auto;
    margin-right: -4px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 12px;
}

:is(.entry-tree-row__count, .entry-tree-row__note) + .entry-tree-row__twisty {
    margin-left: -4px;
}

.entry-tree-row:not(.entry-tree-row--folder) > .entry-tree-row__twisty:hover {
    background: var(--side-press);
}

.entry-tree-row__twisty > span {
    transition: transform var(--motion-move) var(--ease-layout);
}

.entry-tree-row__twisty > [data-open] {
    transform: rotate(90deg);
}
</style>
