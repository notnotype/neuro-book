<script setup lang="ts">
/**
 * 资源管理器的树（同名 .md）：共用树 `VirtualTree`（`@notnotype/nb-tree/vue`）加文件的行与落点规则。虚拟窗口、焦点、拖动手势、
 * 落点反馈的像素、拖影与动画都在共用树里；这里只把文件的行交给它、按 `DropAction` 说怎么画与怎么写，并接两种树外落点。
 */
import {VirtualTree} from "@notnotype/nb-tree/vue";
import type {TreeDropFeedback, TreeDropTarget} from "@notnotype/nb-tree/vue";
import type {Modifiers, MotionNote, TreeKey} from "@notnotype/nb-tree";
import {computed, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import {dropKey} from "../actions/drop";
import type {DropAction, DropOver} from "../actions/drop";
import type {KeyOutcome} from "../controller";
import {useRootLabel} from "../root-label";
import {useExplorerText} from "../text";
import {resolveOutsideTarget} from "../tree-drag";
import {parentAddress} from "../tree/address";
import {displayLabel} from "../tree/rows";
import type {Row} from "../tree/rows";
import type {WorkbenchFileDropHost, WorkbenchReferenceDropHost} from "nbook/plugins/workbench/shared/contracts";
import ExplorerRow from "./ExplorerRow.vue";

const props = defineProps<{
    rows: ReadonlyArray<Row>;
    selected: ReadonlyArray<string>;
    focus: string | null;
    label: string;
    handleKey: (key: TreeKey, page: number) => KeyOutcome;
    /** 项目根显示的作品名；不给时显示“项目”。 */
    projectTitle?: string | null;
    /** 正在内联输入的行：新建的输入行或改名的资源行，以及名字、错误文字与是否在提交。 */
    editing?: {readonly id: string; readonly name: string; readonly error: string | null; readonly busy: boolean} | null;
    /** 要滚进视野的行，`seq` 变了才滚；只滚动，不动焦点与选择（跟随当前对话）。 */
    scrollRequest?: {readonly id: string; readonly seq: number} | null;
    /** 拖动过了门槛：返回 false 时不起拖。缺省不能拖。 */
    startDrag?: (id: string) => boolean;
    /** 这个落点此刻的动作，只读。缺省没有落点。 */
    previewDrop?: (over: DropOver | null) => DropAction;
    /** 拖动中：被拖的源（行 id）与最后显示的落点动作；不在拖动为 null。 */
    drag?: {readonly sources: ReadonlyArray<string>; readonly action: DropAction} | null;
    /** 缩进参考线：不画、悬停或有焦点时画、一直画；默认 `hover`。 */
    indentGuides?: "none" | "hover" | "always";
    /** 设置“隐藏 Markdown 扩展名”；默认 false。 */
    hideMarkdownExtension?: boolean;
    /** 宿主最近一次提交的结构变化预告：之后的刷新里认出这些地址才放动画。 */
    motion?: MotionNote | null;
    /** 会话行的相对时间按它算。 */
    now?: number;
}>();

const text = useExplorerText();
const rootLabel = useRootLabel();

const emit = defineEmits<{
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    (event: "retry", address: string): void;
    (event: "focus-change", focused: boolean): void;
    (event: "edit-input", name: string): void;
    (event: "edit-commit"): void;
    (event: "edit-cancel"): void;
    (event: "drag-hover", over: DropOver | null): void;
    (event: "drag-drop", over: DropOver | null): void;
    (event: "drag-cancel"): void;
    /** 拖动中指针在收起的目录行中段停了 600 毫秒：展开它。 */
    (event: "drag-expand", id: string): void;
    /** 离列表末尾还有多少像素（会话视图据此取下一批）。 */
    (event: "end-distance", distance: number): void;
}>();

const tree = ref<{focus(): void} | null>(null);

// ---- 拖动：手势、落点几何与反馈的像素在共用树里；落点的规则与提交在控制器（`previewDrop`）。 ----

/** 树外的目标先认工作台与收引用的地方（`tree-drag.ts`），认不出就没有落点。 */
const toOver = (target: TreeDropTarget): DropOver | null => {
    if (target.kind !== "outside") return target;
    const outside = resolveOutsideTarget(target.root, target.top, target.point);
    if (outside === null) return null;
    return outside.kind === "editor" ? {kind: "editor", host: outside.host, drop: outside.drop} : {kind: "reference", host: outside.host, label: outside.label};
};
const resolveDrop = (target: TreeDropTarget): {readonly over: DropOver; readonly action: DropAction} | null => {
    const over = toOver(target);
    return over === null ? null : {over, action: props.previewDrop?.(over) ?? {kind: "none"}};
};

/** 移入画目标目录整段的浅底、目录行再深一档；调整顺序与放到某个位置画插入线，接收目录整段铺更浅的底。树外的落点不在树里画。 */
const feedback = (action: DropAction): TreeDropFeedback | null => {
    if (action.kind === "move") return {kind: action.kind, band: action.target, header: true};
    if (action.kind === "reorder") return {kind: action.kind, band: action.parent, line: action.line};
    if (action.kind === "place") return {kind: action.kind, band: action.target, line: action.line};
    return null;
};

/** 只在落点动作是“移入这个目录”、目录收起着时展开：拖着目录停在它自己身上（没有落点）不展开。 */
const expandOnHover = (over: DropOver, action: DropAction): string | null => {
    if (over.kind !== "row" || action.kind !== "move" || action.target !== over.id) return null;
    const row = rowOf(over.id);
    return row !== undefined && row.expandable && !row.expanded ? row.id : null;
};

const rowOf = (id: string): Row | undefined => props.rows.find((candidate) => candidate.id === id);
const nameOfRow = (id: string): string => {
    const row = rowOf(id);
    if (row?.kind === "entry") return row.named === undefined ? displayLabel(row, props.hideMarkdownExtension === true) : text(`tree.${row.named}`);
    if (row?.kind === "root") return rootLabel(row.scheme, props.projectTitle);
    if (row?.kind === "session-group") return text("tree.childSessions");
    return id;
};
/** 行 id 的父目录：资源行带着；源都是资源行。 */
const parentOf = (id: string): string | null => {
    const row = rowOf(id);
    return row?.kind === "entry" ? row.parent : null;
};

/** 树找上级用：画着的行按行自己说的（子会话挂在“子会话”分组下，地址看不出来），不在的按地址。 */
const rowParents = computed(() => new Map(props.rows.map((row) => [row.id, row.parent])));
const upperOf = (id: string): string | null => rowParents.value.get(id) ?? parentAddress(id);

/** 拖影与播报：被拖的名字（多项写“N 项”）与动作（移入哪里、放到谁的前后、在这一组打开）；没有落点时动作为空。 */
const describeDrag = (sources: ReadonlyArray<string>, action: DropAction): {readonly what: string; readonly action: string} => {
    const what = sources.length === 0 ? "" : sources.length === 1 ? nameOfRow(sources[0] as string) : text("tree.dragItems", {count: sources.length});
    return {what, action: actionLabel(sources, action)};
};
function actionLabel(sources: ReadonlyArray<string>, action: DropAction): string {
    if (action.kind === "none") return "";
    if (action.kind === "open") return action.skipped > 0 ? text("tree.drop.openSome", {label: action.drop.label, skipped: action.skipped}) : action.drop.label;
    if (action.kind === "reference") return action.label;
    if (action.kind === "move") return text(action.ordered ? "tree.drop.intoLast" : "tree.drop.into", {name: nameOfRow(action.target)});
    const name = nameOfRow(action.anchor.id);
    // 换了接收目录（有源不在这一层）才说移入哪里。
    const into = action.kind === "place" && sources.some((source) => parentOf(source) !== action.target);
    if (into) return text(action.anchor.side === "after" ? "tree.drop.afterInto" : "tree.drop.beforeInto", {name, target: nameOfRow(action.target)});
    return text(action.anchor.side === "after" ? "tree.drop.after" : "tree.drop.before", {name});
}

/** 根行在全部根里的位置：根的个数随方案表变，不再固定为两个。 */
const rootPositions = computed(() => {
    const roots = props.rows.filter((row) => row.kind === "root");
    return new Map(roots.map((row, index) => [row.id, {index: index + 1, count: roots.length}]));
});

/**
 * 树外的落点：反馈归工作台或收引用的那一方画，这里只报它。指针下的落点由 `drag-hover` 记下（共用树同步发出：边缘滚动中松手时
 * “发布”和“放下”在同一个调用栈里），放下、取消、离开都是 null。
 */
// shallowRef：落点里的 `host` 是工作台与对话视图的对象，原样交回给它们，不能被包成响应式代理。
const hovered = shallowRef<DropOver | null>(null);
const onHover = (over: DropOver | null): void => {
    hovered.value = over;
    emit("drag-hover", over);
};
// 先交给宿主提交或取消，再撤下树外的反馈（同迁移前：反馈随手势收场撤下，在提交之后）。
const onDrop = (over: DropOver | null): void => {
    emit("drag-drop", over);
    hovered.value = null;
};
const onCancel = (): void => {
    emit("drag-cancel");
    hovered.value = null;
};
let shownHost: WorkbenchFileDropHost | null = null;
watch(() => {
    const over = hovered.value;
    return props.drag?.action.kind === "open" && over?.kind === "editor" ? over : null;
}, (next) => {
    if (shownHost !== null && shownHost !== next?.host) shownHost.show(null);
    shownHost = next?.host ?? null;
    shownHost?.show(next?.drop ?? null);
}, {flush: "sync"});
onBeforeUnmount(() => shownHost?.show(null));
let shownReference: WorkbenchReferenceDropHost | null = null;
watch(() => {
    const over = hovered.value;
    return props.drag?.action.kind === "reference" && over?.kind === "reference" ? over.host : null;
}, (next) => {
    if (shownReference === next) return;
    shownReference?.show(false);
    shownReference = next;
    shownReference?.show(true);
}, {flush: "sync"});
onBeforeUnmount(() => shownReference?.show(false));
// 控制器结束了这场拖动：树外的落点一并撤下（共用树那边的手势随 `drag` 变 null 收场，不一定再发 `drag-hover`）。
watch(() => props.drag == null, (ended) => {
    if (ended) hovered.value = null;
}, {flush: "sync"});

/**
 * 主稿本（活页夹）与它里面的行画成一张浮起的纸：行是虚拟列表里各自定位的一条，纸也按行画，首尾两行各收圆角。值是这一行在纸上的位置；
 * `chapters` 是夹里直接放着与分卷里的章节文件数，展开着才数得出。
 */
const paper = computed<ReadonlyMap<string, {readonly first: boolean; readonly last: boolean; readonly chapters: number | null}>>(() => {
    const map = new Map<string, {first: boolean; last: boolean; chapters: number | null}>();
    props.rows.forEach((row, at) => {
        if (row.kind !== "entry" || !row.binder) return;
        let end = at + 1;
        while (end < props.rows.length && props.rows[end]!.depth > row.depth) end += 1;
        const inside = props.rows.slice(at, end);
        const chapters = inside.filter((item) => item.kind === "entry" && item.type === "file" && item.address.endsWith(".md")).length;
        inside.forEach((item, index) => map.set(item.id, {first: index === 0, last: index === inside.length - 1, chapters: index === 0 && row.expanded && chapters > 0 ? chapters : null}));
    });
    return map;
});

defineExpose({focus: () => tree.value?.focus()});
</script>

<template>
    <VirtualTree
        ref="tree"
        :rows="rows"
        :selected="selected"
        :focus="focus"
        :label="label"
        :handle-key="handleKey"
        :editing-id="editing?.id ?? null"
        :scroll-request="scrollRequest ?? null"
        :start-drag="startDrag"
        :resolve-drop="resolveDrop"
        :action-key="dropKey"
        :drag="drag ?? null"
        :feedback="feedback"
        :describe-drag="describeDrag"
        :expand-on-hover="expandOnHover"
        :indent-guides="indentGuides ?? 'hover'"
        :guide-from="1"
        :motion="motion ?? null"
        :parent-of="upperOf"
        @row-press="(id, modifiers, part) => emit('row-press', id, modifiers, part)"
        @row-activate="(id) => emit('row-activate', id)"
        @row-context="(id, x, y) => emit('row-context', id, x, y)"
        @focus-change="(focused) => emit('focus-change', focused)"
        @drag-hover="onHover"
        @drag-drop="onDrop"
        @drag-cancel="onCancel"
        @drag-expand="(id) => emit('drag-expand', id)"
        @end-distance="(distance) => emit('end-distance', distance)"
    >
        <template #row="slot">
            <ExplorerRow
                v-bind="slot.bind"
                :row="slot.row"
                :root-position="slot.row.kind === 'root' ? rootPositions.get(slot.row.id) ?? null : null"
                :project-title="projectTitle ?? null"
                :dom-id="slot.domId"
                :selected="slot.selected"
                :active="slot.active"
                :height="slot.height"
                :edit="slot.editing && editing != null ? editing : null"
                :hide-markdown-extension="hideMarkdownExtension === true"
                :guide-active="slot.guideActive"
                :now="now"
                :paper="paper.get(slot.row.id) ?? null"
                @edit-input="(name) => emit('edit-input', name)"
                @edit-commit="emit('edit-commit')"
                @edit-cancel="emit('edit-cancel')"
                @press="slot.press"
                @activate="slot.activate"
                @context="slot.context"
                @retry="slot.row.kind !== 'edit' && emit('retry', slot.row.id)"
            />
        </template>
    </VirtualTree>
</template>
