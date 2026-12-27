<script setup lang="ts">
/**
 * 编辑组的标签条（同名 .md）：标签里写什么与状态位。缺省一行，放不下时收窄、再横向滚动；打开多行时放不下就换行。两种都是 `TabStrip` 的
 * 两个分区（固定的、普通的），一行时用样式并排。
 */
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {TabStrip} from "@notnotype/nb-workbench-layout/vue";
import {computed, nextTick, useTemplateRef, watch} from "vue";

import {editorTabKey} from "nbook/plugins/workbench/shared/contracts";
import FileIcon from "nbook/ui/file-icons/FileIcon.vue";

import {useLineStarts} from "../use-line-starts";
import {useTabRow} from "../use-tab-row";
import type {CatppuccinIcon} from "nbook/ui/file-icons/catppuccin";

export interface TabItem {
    readonly id: string;
    readonly label: string;
    /** 悬停提示：完整地址。 */
    readonly title: string;
    readonly preview: boolean;
    readonly dirty: boolean;
    readonly active: boolean;
    readonly pinned: boolean;
    /** 场景的首页：没有关闭按钮，拖不走。 */
    readonly fixed?: boolean;
    /** 文件图标；页面标签没有。 */
    readonly icon: CatppuccinIcon | null;
    /** 页面标签的图标：lucide 的类名（输出 53）；文件标签没有。与 `icon` 至多给一个。 */
    readonly iconClass?: string | null;
    /** 同名提示（`…/notes`、根名或编辑器名，docs/specs/workbench/editor.md 输出 56）；不同名时为 null。 */
    readonly hint: string | null;
}

const props = withDefaults(defineProps<{
    tabs: ReadonlyArray<TabItem>;
    /** 正被实时布局拖着、还在标签条里的标签（标签键）：留着盒子、看不见，别的标签滑开。 */
    draggingTab?: string | null;
    label: string;
    closeLabel: (label: string) => string;
    unpinLabel: (label: string) => string;
    unsavedLabel: string;
    /** 固定标签的读屏文字（固定改变“关闭其他”“关闭右侧”的行为，只靠图钉与位置读屏器听不出来）。 */
    pinnedLabel: string;
    /** 行尾列出全部标签的按钮的名称。 */
    allTabsLabel: string;
    /** 多行（设置 `wrapTabs`）：固定标签排在最前，普通标签接着排，放不下时换行；否则固定一行，放不下时横向滚动。 */
    wrap?: boolean;
    /** 这一组是活动组：它的活动标签名字加粗、页面图标用强调色。 */
    groupActive?: boolean;
    /** 标签的可访问描述：怎么用键盘拿起（docs/specs/ui/workbench-layout.md 输出 31）。 */
    dragHint?: string;
}>(), {draggingTab: null, wrap: false, groupActive: true, dragHint: ""});
const emit = defineEmits<{
    (event: "activate", id: string): void;
    /** 双击：preview 转正。 */
    (event: "keep", id: string): void;
    (event: "close", id: string): void;
    /** 点固定标签的图钉：取消固定。 */
    (event: "unpin", id: string): void;
    (event: "move", id: string, delta: -1 | 1): void;
    /** 右键、Shift+F10 或菜单键：在视口坐标 (x, y) 打开这个标签的菜单。 */
    (event: "menu", id: string, x: number, y: number): void;
    /** 全部标签按全名摆要多宽（像素），见 `useTabRow`；多行时不给。 */
    (event: "wants", width: number): void;
}>();

const byKey = computed(() => new Map(props.tabs.map((tab) => [editorTabKey(tab.id), tab])));
const items = computed(() => props.tabs.map((tab) => ({
    id: editorTabKey(tab.id),
    title: tab.label,
    tooltip: tab.title,
    iconClass: tab.iconClass ?? (tab.icon === null ? "i-lucide-panel-top" : "i-lucide-file-text"),
    partition: tab.pinned ? "pinned" : "normal",
    attrs: {
        "data-editor-tab": tab.id,
        ...(tab.preview ? {"data-editor-tab-preview": ""} : {}),
        ...(tab.dirty ? {"data-editor-tab-dirty": ""} : {}),
        ...(tab.pinned ? {"data-editor-tab-pinned": ""} : {}),
        ...(tab.fixed === true ? {"data-editor-tab-fixed": "", "data-no-drag-start": ""} : {}),
        // 名字显示不全时，没有状态要一直看得见的标签先把关闭的位置让给名字。
        ...(!props.wrap && !tab.dirty && !tab.pinned && row.cut.value.has(editorTabKey(tab.id)) ? {"data-editor-tab-cut": ""} : {}),
    },
})));
const active = computed(() => {
    const id = props.tabs.find((tab) => tab.active)?.id;
    return id === undefined ? null : editorTabKey(id);
});
const tabOf = (key: string): TabItem => byKey.value.get(key) as TabItem;
/** 把标签键换回标签 id 再发：编辑器的事件都按 id。 */
const idOf = (key: string): string => tabOf(key).id;

const bar = useTemplateRef<{readonly $el: HTMLElement; focusTab(id: string): void; reveal(id: string): void}>("bar");
const probe = useTemplateRef<HTMLElement>("probe");
const row = useTabRow({
    root: () => bar.value?.$el ?? null,
    probe: () => probe.value,
    tabs: () => props.tabs.map((tab) => ({id: editorTabKey(tab.id), title: tab.label, hint: tab.hint, icon: tab.icon !== null || (tab.iconClass ?? null) !== null, pinned: tab.pinned})),
    active: () => active.value,
    dragging: () => props.draggingTab !== null,
    wants: (width) => emit("wants", width),
});
useLineStarts(() => bar.value?.$el ?? null, () => props.wrap);
const widthOf = (id: string): number | undefined => (props.wrap ? undefined : row.layout.value.widths.get(id));
const overflow = computed(() => !props.wrap && row.layout.value.overflow);

/**
 * 宽度重新算过（字体读到了、改窗口、标签增减）：选中的那张可能被挤出去，再滚回来。比的是算出来的数，所以打字标成未保存不会把用户滚开的
 * 位置拉回来；冻着宽度时不滚，关闭按钮要留在指针下面。
 */
watch(() => JSON.stringify([row.layout.value.pinsStay, row.layout.value.overflow, [...row.layout.value.widths.values()]]), () => {
    if (!props.wrap && row.layout.value.slack === 0 && active.value !== null) bar.value?.reveal(active.value);
}, {flush: "post"});

/** 多行时标签区的高度封顶在 3 行，换了次序（固定、取消固定、拖动）选中的那张可能落到看不见的行里，尺寸却没变：滚回来。 */
watch(() => (props.wrap ? props.tabs.map((tab) => tab.id).join("\n") : null), (order) => {
    if (order !== null && active.value !== null) bar.value?.reveal(active.value);
}, {flush: "post"});

/** 固定的在前、普通的在后；没有固定标签时不留空的一段。 */
const partitions = computed(() => {
    const normal = {id: "normal", layout: "scroll" as const};
    return props.tabs.some((tab) => tab.pinned) ? [{id: "pinned", layout: "scroll" as const}, normal] : [normal];
});

/** 点关闭：补上来的那张把关闭按钮送到指针下面（输出 77）。 */
function closeByPointer(id: string): void {
    row.closing(editorTabKey(id));
    emit("close", id);
}
/** 指针离开标签栏才重新排匀；排匀之后选中的那张可能被挤出去，再滚回来。 */
function onPointer(inside: boolean): void {
    if (row.pointer(inside) && active.value !== null) bar.value?.reveal(active.value);
}

/** 全部标签的名单：完整名字（连同名提示）、当前项、固定与未保存。 */
const allTabs = computed((): DropdownMenuItemData[] => props.tabs.map((tab) => ({
    id: editorTabKey(tab.id),
    label: tab.hint === null ? tab.label : `${tab.label} · ${tab.hint}`,
    title: tab.title,
    type: "radio",
    group: "tabs",
    checked: tab.active,
    ...(tab.pinned || tab.dirty ? {shortcut: [...(tab.pinned ? [props.pinnedLabel] : []), ...(tab.dirty ? [props.unsavedLabel] : [])].join(" · ")} : {}),
})));
function pick(key: string): void {
    emit("activate", idOf(key));
    void nextTick(() => bar.value?.focusTab(key));
}
</script>

<template>
    <TabStrip
        ref="bar"
        class="editor-tabs"
        :class="wrap ? 'editor-tabs--rows' : 'editor-tabs--line'"
        :style="wrap ? undefined : {'--editor-tab-slack': `${String(row.layout.value.slack)}px`}"
        :partitions="partitions"
        :flow="wrap"
        :width-of="widthOf"
        animate-moves
        :items="items"
        :active="active"
        :label="label"
        :drag-hint="dragHint"
        :placeholder="draggingTab"
        :data-wrap="wrap ? '' : undefined"
        :data-pins-flow="overflow && !row.layout.value.pinsStay ? '' : undefined"
        :data-group-active="groupActive ? '' : undefined"
        data-editor-tabs
        @activate="(key: string) => emit('activate', idOf(key))"
        @keep="(key: string) => emit('keep', idOf(key))"
        @close="(key: string) => emit('close', idOf(key))"
        @reorder="(key: string, delta: -1 | 1) => emit('move', idOf(key), delta)"
        @hover="onPointer"
        @context-menu="(key: string, at: {x: number; y: number}) => emit('menu', idOf(key), at.x, at.y)"
    >
        <template #tab="{item}">
            <FileIcon v-if="tabOf(item.id).icon !== null" :icon="tabOf(item.id).icon!" class="editor-tab__icon" />
            <span v-else-if="(tabOf(item.id).iconClass ?? null) !== null" :class="tabOf(item.id).iconClass" class="editor-tab__icon editor-tab__icon--page" aria-hidden="true" data-editor-tab-icon />
            <span class="editor-tab__label" :class="tabOf(item.id).preview ? 'editor-tab__label--preview' : ''" :data-text="item.title" data-editor-tab-label>{{ item.title }}</span>
            <span v-if="tabOf(item.id).hint !== null" class="editor-tab__hint" data-editor-tab-hint>{{ tabOf(item.id).hint }}</span>
            <span v-if="tabOf(item.id).pinned" class="sr-only">（{{ pinnedLabel }}）</span>
            <span v-if="tabOf(item.id).dirty" class="sr-only">（{{ unsavedLabel }}）</span>
        </template>
        <template #action="{item}">
            <!-- 状态位：固定的是图钉（点它取消固定）；否则未保存是圆点，活动、悬停或聚焦时换成关闭。不进 Tab 顺序（键盘用 Delete）。 -->
            <button
                v-if="tabOf(item.id).pinned"
                type="button"
                class="editor-tab__action nb-ui-focus-ring-inset"
                :aria-label="unpinLabel(item.title)"
                tabindex="-1"
                :data-editor-tab-unpin="idOf(item.id)"
                data-editor-tab-action
                data-no-drag-start
                @click="emit('unpin', idOf(item.id))"
            >
                <Transition name="editor-tab-dot"><span v-if="tabOf(item.id).dirty" class="editor-tab__dot" aria-hidden="true"></span></Transition>
                <span class="i-lucide-pin size-3.5" :class="tabOf(item.id).dirty ? 'editor-tab__reveal' : ''" aria-hidden="true"></span>
            </button>
            <button
                v-else-if="tabOf(item.id).fixed !== true"
                type="button"
                class="editor-tab__action editor-tab__close nb-ui-focus-ring-inset"
                :aria-label="closeLabel(item.title)"
                tabindex="-1"
                :data-editor-tab-close="idOf(item.id)"
                data-editor-tab-action
                data-no-drag-start
                @click="closeByPointer(idOf(item.id))"
            >
                <Transition name="editor-tab-dot"><span v-if="tabOf(item.id).dirty" class="editor-tab__dot" aria-hidden="true"></span></Transition>
                <span class="i-lucide-x size-3.5 editor-tab__reveal" aria-hidden="true"></span>
            </button>
        </template>
        <template #trailing>
            <DropdownMenu v-if="overflow" :items="allTabs" align="end" root-class="editor-tabs__all" wrap @select="pick">
                <IconButton size="xs" icon-class="i-lucide-chevron-down" :aria-label="allTabsLabel" :title="allTabsLabel" data-editor-all-tabs data-no-drag-start />
            </DropdownMenu>
            <span ref="probe" class="editor-tabs__probe" aria-hidden="true">章名 Aa</span>
        </template>
    </TabStrip>
</template>

<style scoped>
/*
 * 两种摆法同一套外观（输出 54、75）：标签从 7px 处开始、每张 33px，最后一行正好接到下面那张纸。标签首尾相接，没选中的不铺底色，
 * 相邻两张之间一段短竖线分开；选中那张的两脚只占邻居底边的 8px，不到它的字与图标。
 */
.editor-tabs {
    --editor-tab-h: 33px;
    --editor-tab-fade: 20px;
    min-width: 0;
    padding-top: 7px;
    font-size: var(--text-sm);
}

.editor-tabs :deep(.nb-tab-strip__list) {
    align-self: stretch;
    min-height: 0;
}

/* 行首行尾也给选中那张的两脚留位；多行时分区没有盒子，留白写在标签区上。 */
.editor-tabs--rows :deep(.nb-tab-strip__list),
.editor-tabs :deep(.nb-tab-strip__row) {
    padding-inline: 20px;
}

.editor-tabs :deep(.nb-tab-frame) {
    height: var(--editor-tab-h);
    color: var(--text-secondary);
}

/* 多行：最多显示 3 行，组矮时由组头收到 1 行，超出的在标签区里纵向滚动。一张标签不比一行宽，窄组里选中那张的右脚才不被裁掉。 */
.editor-tabs--rows {
    min-height: calc(7px + var(--editor-tab-h));
    max-height: calc(7px + var(--editor-tab-h) * 3);
}

.editor-tabs--rows :deep(.nb-tab-strip__list) {
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
}

.editor-tabs--rows :deep(.nb-tab-frame) {
    max-width: min(224px, 100%);
}

/*
 * 一行：固定标签与普通标签两段并排，普通标签自己横滚，固定标签停在左边；固定的太多或组太窄时（`data-pins-flow`）整排一起滚。
 * 行尾的 `--editor-tab-slack` 是连续关闭时补的空白（输出 77）。
 */
.editor-tabs--line {
    height: 40px;
}

.editor-tabs--line :deep(.nb-tab-strip__list) {
    flex-direction: row;
    overflow: hidden;
    scrollbar-width: none;
    scroll-padding-inline: var(--editor-tab-fade);
}

.editor-tabs--line :deep(.nb-tab-strip__row) {
    scroll-padding-inline: var(--editor-tab-fade);
}

.editor-tabs--line :deep([data-tab-row="normal"]) {
    flex: 1 1 0;
    padding-inline-end: calc(20px + var(--editor-tab-slack, 0px));
}

/* 在普通标签上面：选中的固定标签的右脚伸到它们那一段里。 */
.editor-tabs--line :deep([data-tab-row="pinned"]) {
    z-index: 1;
    position: relative;
    overflow: visible;
    padding-inline-end: 0;
}

.editor-tabs--line :deep([data-tab-row="pinned"] + [data-tab-row="normal"]) {
    padding-inline-start: 8px;
}

.editor-tabs--line[data-pins-flow] :deep(.nb-tab-strip__list) {
    overflow-x: auto;
}

.editor-tabs--line[data-pins-flow] :deep(.nb-tab-strip__row) {
    flex: none;
    overflow: visible;
}

/* 还有没露出来的标签：那一侧渐隐。 */
.editor-tabs :deep([data-scroll-start]) {
    mask-image: linear-gradient(to right, transparent, #000 var(--editor-tab-fade));
}

.editor-tabs :deep([data-scroll-end]) {
    mask-image: linear-gradient(to left, transparent, #000 var(--editor-tab-fade));
}

.editor-tabs :deep([data-scroll-start][data-scroll-end]) {
    mask-image: linear-gradient(to right, transparent, #000 var(--editor-tab-fade), #000 calc(100% - var(--editor-tab-fade)), transparent);
}

/* 触摸：横着滑是滚动，按住不动是拿起来拖（拖动中会话拦住滚动）。 */
.editor-tabs--line :deep(.nb-tab) {
    touch-action: pan-x;
}

.editor-tabs--rows :deep(.nb-tab) {
    touch-action: pan-y;
}

.editor-tabs--line :deep(.nb-tab-frame:not(:hover, :focus-within, .is-active) > [data-editor-tab-cut]) {
    padding-inline-end: 12px;
}

/* 全部标签：占 36px，和右边的按钮同一条中线。 */
.editor-tabs__all {
    flex: none;
    align-self: flex-start;
    margin: 4px 8px 0 4px;
}

/* 量尺：和标签同一套字体、加粗。 */
.editor-tabs__probe {
    position: absolute;
    visibility: hidden;
    font-weight: var(--weight-strong);
    white-space: nowrap;
    pointer-events: none;
}

.editor-tabs :deep(.nb-tab-frame:hover),
.editor-tabs :deep(.nb-tab-frame.is-active) {
    color: var(--text-main);
}

/* 悬停、按下与拖着时的底色。静止的标签不铺底色，直接坐在标签栏上；只换底色、不挪位置。 */
.editor-tabs :deep(.nb-tab-frame)::before {
    content: "";
    position: absolute;
    inset: 4px 0 0;
    z-index: -1;
    border-radius: 8px 8px 0 0;
    background: transparent;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.editor-tabs :deep(.nb-tab-frame:hover)::before {
    background: var(--editor-tab-sheet-hover);
}

.editor-tabs :deep(.nb-tab-frame:has(> .nb-tab:active))::before {
    background: var(--editor-tab-sheet-press);
}

/* 拖着的那张盖在邻居上，要不透明。 */
.editor-tabs :deep(.nb-tab-frame.nb-tab-frame--placeholder)::before {
    background: var(--editor-tab-sheet-hover);
    box-shadow: 0 0 8px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.editor-tabs :deep(.nb-tab-frame.is-active)::before {
    visibility: hidden;
}

/*
 * 相邻两张之间的短竖线，画在后一张的左缘、不占位置。行首没有（换行后的行首由 `useLineStarts` 标出）；线两边任一张是选中或悬停的时候淡掉，那时底色已经分得清。
 */
.editor-tabs :deep(.nb-tab-frame)::after {
    content: "";
    position: absolute;
    top: 12px;
    bottom: 9px;
    left: 0;
    z-index: -1;
    width: 1px;
    background: var(--editor-tab-rim);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.editor-tabs :deep(.nb-tab-frame:first-child)::after,
.editor-tabs :deep(.nb-tab-frame[data-line-start])::after,
.editor-tabs :deep(.nb-tab-frame.is-active)::after,
.editor-tabs :deep(.nb-tab-frame:hover)::after,
.editor-tabs :deep(.nb-tab-frame.is-active + .nb-tab-frame)::after,
.editor-tabs :deep(.nb-tab-frame:hover + .nb-tab-frame)::after {
    opacity: 0;
}

/* 选中的那张（`TabStrip` 的选中块，换标签时从旧的滑到新的）：两脚以反圆角接到下面。 */
.editor-tabs :deep(.nb-tab-marker) {
    z-index: 0;
    border-radius: 10px 10px 0 0;
    background: var(--panel-surface);
    filter: drop-shadow(0 0 2px color-mix(in srgb, var(--shadow-color) 12%, transparent));
}

.editor-tabs :deep(.nb-tab-marker)::before,
.editor-tabs :deep(.nb-tab-marker)::after {
    content: "";
    position: absolute;
    bottom: 0;
    width: 8px;
    height: 8px;
}

.editor-tabs :deep(.nb-tab-marker)::before {
    right: 100%;
    background: radial-gradient(circle at 0 0, transparent 7.5px, var(--panel-surface) 8px);
}

.editor-tabs :deep(.nb-tab-marker)::after {
    left: 100%;
    background: radial-gradient(circle at 100% 0, transparent 7.5px, var(--panel-surface) 8px);
}

.editor-tabs :deep(.nb-tab) {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    align-self: flex-start;
    gap: 8px;
    width: 100%;
    height: 32px;
    padding: 0 32px 0 12px;
    border-radius: 8px;
    text-align: start;
    /* 写在按钮上，不写在外框上：外框的 `transition` 归 `TabStrip` 的换位，写了会盖掉它。 */
    transition: color var(--motion-fast) ease-out;
}

.editor-tabs[data-group-active] :deep(.nb-tab-frame.is-active > .nb-tab) {
    font-weight: var(--weight-strong);
}

.editor-tabs .editor-tab__action {
    position: absolute;
    top: 4px;
    right: 4px;
    z-index: 1;
}

/* 加粗后的名字先占好宽度：换选中的标签时谁都不挪动（一行时由 `useTabRow` 按加粗的字宽算）。 */
.editor-tabs--rows .editor-tab__label::after {
    content: attr(data-text);
    display: block;
    height: 0;
    overflow: hidden;
    font-weight: var(--weight-strong);
    visibility: hidden;
}

.editor-tab__icon {
    flex: none;
}

/* 页面的 lucide 图标与文件图标同宽。文件图标自带颜色，页面图标跟着标签：活动组里选中的用强调色（输出 75）。 */
.editor-tab__icon--page {
    width: 1rem;
    height: 1rem;
    color: var(--text-muted);
    transition: color var(--motion-base) ease-out;
}

.editor-tabs[data-group-active] :deep(.nb-tab-frame.is-active) .editor-tab__icon--page {
    color: var(--accent-text);
}

.editor-tab__label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 预览标签的名字淡一档：次要色对纸仍不低于 4.5，不用透明度。 */
.editor-tab__label--preview {
    color: var(--text-muted);
}

/* 提示与名字分着标签的宽度：提示至多占一半，过长同样截断，不把名字挤没、不溢出到相邻标签。 */
.editor-tab__hint {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    white-space: nowrap;
}

/* 圆点与关闭（或图钉）叠在同一格里：换来换去不改变宽度。 */
.editor-tab__action {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    transition: background-color var(--motion-fast) ease-out, color var(--motion-fast) ease-out;
}

.editor-tab__action:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.editor-tab__action > * {
    grid-area: 1 / 1;
}

.editor-tab__dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: currentColor;
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

/* 出现未保存、存好了：圆点从中心长出、缩回。 */
.editor-tab-dot-enter-from,
.editor-tab-dot-leave-to {
    opacity: 0;
    transform: scale(0.4);
}

/*
 * 关闭按钮按标签显隐（输出 58）：只在活动、悬停、键盘聚焦的标签上显示。未保存的标签平时是圆点，悬停或有焦点时换成关闭
 * （固定标签换成图钉），选中着也是圆点（输出 75）。不能悬停的设备上一直显示。
 */
.editor-tab__reveal {
    visibility: hidden;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast);
}

.editor-tabs :deep(.nb-tab-frame.is-active) .editor-tab__reveal:only-child,
.editor-tabs :deep(.nb-tab-frame:hover) .editor-tab__reveal,
.editor-tabs :deep(.nb-tab-frame:focus-within) .editor-tab__reveal {
    visibility: visible;
    opacity: 1;
}

.editor-tabs :deep(.nb-tab-frame:hover) .editor-tab__dot,
.editor-tabs :deep(.nb-tab-frame:focus-within) .editor-tab__dot {
    opacity: 0;
}

@media (hover: none) {
    .editor-tab__reveal {
        visibility: visible;
        opacity: 1;
    }

    .editor-tab__dot {
        opacity: 0;
    }
}
</style>
