<script setup lang="ts">
/** 编辑组的标签条（同名 .md）：标签里写什么与状态位；叠页的画法、键盘、放不下时怎么收在 `TabStack`。 */
import {TabStack} from "@notnotype/nb-workbench-layout/vue";
import {computed} from "vue";

import {editorTabKey} from "nbook/plugins/workbench/shared/contracts";
import FileIcon from "nbook/ui/file-icons/FileIcon.vue";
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
    /** 收起来的一摞的名称：哪一侧、几张；`rest` 是只露面一张时的那一摞。 */
    pileLabel: (side: "before" | "after" | "rest", count: number) => string;
    /** 这一组是活动组：它的活动标签名字加粗、页面图标用强调色。 */
    groupActive?: boolean;
    /** 标签的可访问描述：怎么用键盘拿起（docs/specs/ui/workbench-layout.md 输出 31）。 */
    dragHint?: string;
}>(), {draggingTab: null, groupActive: true, dragHint: ""});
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
    /** 全部标签按全名摆要多宽（像素），见 `TabStack`。 */
    (event: "wants", width: number): void;
}>();

const byKey = computed(() => new Map(props.tabs.map((tab) => [editorTabKey(tab.id), tab])));
const items = computed(() => props.tabs.map((tab) => ({
    id: editorTabKey(tab.id),
    title: tab.label,
    tooltip: tab.title,
    ...(tab.hint === null ? {} : {hint: tab.hint}),
    icon: tab.icon !== null || (tab.iconClass ?? null) !== null,
    iconClass: tab.iconClass ?? (tab.icon === null ? "i-lucide-panel-top" : "i-lucide-file-text"),
    keepsAction: tab.dirty || tab.pinned,
    partition: tab.pinned ? "pinned" : "normal",
    attrs: {
        "data-editor-tab": tab.id,
        ...(tab.preview ? {"data-editor-tab-preview": ""} : {}),
        ...(tab.dirty ? {"data-editor-tab-dirty": ""} : {}),
        ...(tab.pinned ? {"data-editor-tab-pinned": ""} : {}),
    },
})));
const active = computed(() => {
    const id = props.tabs.find((tab) => tab.active)?.id;
    return id === undefined ? null : editorTabKey(id);
});
const tabOf = (key: string): TabItem => byKey.value.get(key) as TabItem;
/** 把标签键换回标签 id 再发：编辑器的事件都按 id。 */
const idOf = (key: string): string => tabOf(key).id;
</script>

<template>
    <TabStack
        class="editor-tabs"
        :items="items"
        :active="active"
        :label="label"
        :pile-label="pileLabel"
        :current="groupActive"
        :drag-hint="dragHint"
        :placeholder="draggingTab"
        :data-group-active="groupActive ? '' : undefined"
        data-editor-tabs
        @activate="(key: string) => emit('activate', idOf(key))"
        @keep="(key: string) => emit('keep', idOf(key))"
        @close="(key: string) => emit('close', idOf(key))"
        @reorder="(key: string, delta: -1 | 1) => emit('move', idOf(key), delta)"
        @wants="(width: number) => emit('wants', width)"
        @context-menu="(key: string, at: {x: number; y: number}) => emit('menu', idOf(key), at.x, at.y)"
    >
        <template #tab="{item}">
            <FileIcon v-if="tabOf(item.id).icon !== null" :icon="tabOf(item.id).icon!" class="editor-tab__icon" />
            <span v-else-if="(tabOf(item.id).iconClass ?? null) !== null" :class="tabOf(item.id).iconClass" class="editor-tab__icon editor-tab__icon--page" aria-hidden="true" data-editor-tab-icon />
            <span class="editor-tab__label" :class="tabOf(item.id).preview ? 'editor-tab__label--preview' : ''" data-editor-tab-label>{{ item.title }}</span>
            <span v-if="tabOf(item.id).hint !== null" class="editor-tab__hint" data-editor-tab-hint>{{ tabOf(item.id).hint }}</span>
            <span v-if="tabOf(item.id).pinned" class="sr-only">（{{ pinnedLabel }}）</span>
            <span v-if="tabOf(item.id).dirty" class="sr-only">（{{ unsavedLabel }}）</span>
        </template>
        <template #action="{item, close}">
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
                v-else
                type="button"
                class="editor-tab__action editor-tab__close nb-ui-focus-ring-inset"
                :aria-label="closeLabel(item.title)"
                tabindex="-1"
                :data-editor-tab-close="idOf(item.id)"
                data-editor-tab-action
                data-no-drag-start
                @click="close"
            >
                <Transition name="editor-tab-dot"><span v-if="tabOf(item.id).dirty" class="editor-tab__dot" aria-hidden="true"></span></Transition>
                <span class="i-lucide-x size-3.5 editor-tab__reveal" aria-hidden="true"></span>
            </button>
        </template>
    </TabStack>
</template>

<style scoped>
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
