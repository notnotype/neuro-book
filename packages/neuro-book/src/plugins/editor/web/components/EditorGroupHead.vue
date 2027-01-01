<script setup lang="ts">
/** 一个编辑组的头（同名 .md）：提示条、标签条、标题动作与标签的右键菜单。画在工作台的外框里，内容从它下面开始。 */
import {Button, ContextMenu, IconButton} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {Component} from "vue";

import {fileIconForName} from "nbook/ui/file-icons/file-icons";
import SceneActionStrip from "nbook/ui/menus/SceneActionStrip.vue";
import {editorSceneTier, estimateSceneActionsWidth} from "nbook/ui/menus/scene-actions";
import type {EditorSceneTier, SceneActionItem} from "nbook/ui/menus/scene-actions";
import TitleActions from "nbook/ui/menus/TitleActions.vue";
import {titleModelFor} from "nbook/ui/menus/title-actions";
import type {TitleActionEntry, TitleActionsModel} from "nbook/ui/menus/title-actions";

import {schemeTitle} from "nbook/plugins/files/shared/contracts";
import type {PanelFrameControl} from "nbook/plugins/workbench/web/contracts";

import type {EditorArea} from "../area";
import {nameOf} from "../documents/address";
import {pageIdOf} from "../pages";
import type {EditorPageSource} from "../pages";
import {tabHints} from "../tab-hints";
import {fileDetail, tabLabel} from "../tab-label";
import type {TabMenuEntry} from "../tab-menu";
import {useEditorText} from "../text";
import {EDITOR_TAB_ROW_WANTS, EDITOR_TAB_STRIP_MIN, EDITOR_TITLE_MAX_BUTTONS, editorTitleReserve} from "../title-actions";
import EditorTabBar from "./EditorTabBar.vue";
import type {TabItem} from "./EditorTabBar.vue";
import {useEditorGroupRoot} from "./useEditorGroupRoot";
import type {EditorIntent} from "./useEditorGroupRoot";

export interface EditorGroupTabMenu {
    /** 标签的菜单项；标签已不在为 null。 */
    readonly entries: (tabId: string) => ReadonlyArray<TabMenuEntry> | null;
    /** 菜单身份；标签已不在为 null。 */
    readonly identity: (tabId: string) => string | null;
}

export interface EditorGroupTitleActions {
    /** 画在哪一组上。 */
    readonly group: string;
    /** 按组给出的按钮个数拼好的标题动作。 */
    readonly model: (maxButtons: number) => TitleActionsModel;
    /** “⋯”的菜单身份：组、它的活动标签与地址。 */
    readonly identity: string;
}

const props = withDefaults(defineProps<{
    area: EditorArea;
    groupId: string;
    pages?: EditorPageSource | null;
    /** 标签条右侧的标题动作，每组画自己的（docs/specs/workbench/editor.md 输出 34）；组里没有标签时为 null。 */
    titleActions?: EditorGroupTitleActions | null;
    /** 标签的右键菜单（输出 57）；没有时右键不出菜单。 */
    tabMenu?: EditorGroupTabMenu | null;
    /** 多行标签（设置 `nbook.editor/wrapTabs`，输出 54）；缺省关。 */
    wrapTabs?: boolean;
    /** 正被实时布局拖着、还在标签条里的标签（标签键）。 */
    draggingTab?: string | null;
    /** 场景模式左栏收起时，画在标签条最左端的轻盈展开按钮；无左栏或左栏展开着时为 null。 */
    leadingAction?: PanelFrameControl | null;
    /** 外壳的框架按钮（浮动窗的“回到停靠”），画在标题动作之后。 */
    frameActions?: ReadonlyArray<PanelFrameControl>;
    /** 是否处于场景模式：启用单栏 460/340px 逐级让位；IDE 模式恒为 false，保持零改动。 */
    sceneMode?: boolean;
    /** 场景模式主画布头栏最右端的动作（仅最右最上编辑组收到）；IDE 模式为空。 */
    sceneActions?: ReadonlyArray<SceneActionItem>;
    /** Markdown 格式工具栏一键展开/收起按钮（`Aa`，直连 `TOGGLE_TOOLBAR_COMMAND`）；非 Markdown 或沉浸态为 null。 */
    toolbarToggle?: {readonly active: boolean; readonly label: string} | null;
    /** 活动控件自己的标题按钮（控件合同的 `titleTool`）；没有为 null。沉浸态照样画。 */
    titleTool?: Component | null;
    /** 画不画标签条那一行；场景的主画布不画（docs/specs/ui/workbench-shell.md 输出 46），提示条照样有。 */
    strip?: boolean;
    /** 这个标签列不列进标签条：场景只列属于它的。不给时全都列。 */
    tabShown?: ((tabId: string) => boolean) | undefined;
}>(), {strip: true, tabShown: undefined, pages: null, titleActions: null, tabMenu: null, wrapTabs: false, draggingTab: null, leadingAction: null, frameActions: () => [], sceneMode: false, sceneActions: () => [], toolbarToggle: null, titleTool: null});

const emit = defineEmits<{
    (event: "intent", intent: EditorIntent): void;
    /** 点了标题动作：交出它的 key，由宿主执行。 */
    (event: "title-action", key: string): void;
    /** 点了标签菜单的一项：交出被右击的标签 id 与项的 key，由宿主执行。 */
    (event: "tab-menu", tabId: string, key: string): void;
    /** 点了 Tab 栏右端的格式工具栏快捷开关（Aa）。 */
    (event: "toggle-toolbar"): void;
    /** 点了场景动作按钮：交出动作 id，由外壳经命令服务执行。 */
    (event: "scene-action", id: string): void;
}>();

const port = useText();
const t = useEditorText();

const root = useEditorGroupRoot({area: () => props.area, groupId: () => props.groupId, intent: (intent) => emit("intent", intent)});

/*
 * 交给标签条的文案函数在 setup 里建一次：写在模板里的箭头函数每次本组件重渲染都是新的，标签条拿到新 prop 就跟着重渲染，
 * 标签多时每次都要重画一整条。本组件随标签条宽度（标题动作的取舍）重渲染，改窗口大小时每一步都会。
 */
const closeLabel = (name: string): string => t("tab.close", {name});
const unpinLabel = (name: string): string => t("tab.unpin", {name});

const group = computed(() => props.area.groups.shown.value.find((candidate) => candidate.id === props.groupId) ?? null);
const active = computed(() => props.area.groups.activeGroup.value === props.groupId);

const tabs = computed((): TabItem[] => {
    const shown = (group.value?.tabs ?? []).filter((tab) => props.tabShown?.(tab.id) ?? true).map((tab) => ({tab, page: pageIdOf(tab.address), label: tabLabel(props.area, tab, port, props.pages), detail: tab.kind === "file" ? fileDetail(props.area, tab.address, port) : null}));
    // 同名提示只看文件标签（输出 56）。
    const hints = tabHints(shown.flatMap(({tab, page, label, detail}) => (page === null && tab.kind === "file" ? [{id: tab.id, label, detail, address: tab.address, editor: tab.editor}] : [])), {
        root: (scheme) => (scheme === "project" ? t("root.project") : scheme === "user" ? t("root.user") : port.t(schemeTitle(scheme))),
        editor: (id) => port.t(props.area.editors.declaration(id)?.title ?? id),
    });
    // 场景的首页排在最前（`PanelTabs.fixed`）：只是画的先后，布局文档里的顺序不动，回到 IDE 模式还在原处。
    const fixed = (id: string): boolean => props.area.groups.fixed(id);
    const items = shown.map(({tab, page, label}): TabItem => ({
        id: tab.id,
        label,
        title: page === null ? tab.address : label,
        preview: tab.preview,
        // 页面标签没有文档，圆点取页面自己报告的未提交内容（输出 68）。
        dirty: tab.kind === "page" ? props.pages?.uncommitted(tab) === true : props.area.documents.get(tab.address)?.dirty.value === true,
        active: tab.id === group.value?.active,
        pinned: tab.kind === "file" && tab.pinned === true,
        icon: page === null ? fileIconForName(nameOf(tab.address)) : null,
        iconClass: page === null || tab.kind !== "page" ? null : props.pages?.icon(tab) ?? null,
        hint: hints.get(tab.id) ?? null,
        fixed: fixed(tab.id),
    }));
    return [...items.filter((item) => item.fixed), ...items.filter((item) => !item.fixed)];
});

/** 打开着的标签菜单：被右击的标签、位置与打开时的身份；身份变了（标签关闭、换组、换编辑器）就关上（输出 57）。 */
const tabMenuState = shallowRef<{readonly tabId: string; readonly x: number; readonly y: number; readonly identity: string} | null>(null);
const openTabMenu = (tabId: string, x: number, y: number): void => {
    const identity = props.tabMenu?.identity(tabId) ?? null;
    tabMenuState.value = identity === null ? null : {tabId, x, y, identity};
};
watch(() => (tabMenuState.value === null ? null : props.tabMenu?.identity(tabMenuState.value.tabId) ?? null), (identity) => {
    if (tabMenuState.value !== null && identity !== tabMenuState.value.identity) tabMenuState.value = null;
});
const tabMenuItems = computed((): ContextMenuItem[] => {
    const opened = tabMenuState.value;
    if (opened === null) return [];
    return (props.tabMenu?.entries(opened.tabId) ?? []).map((entry) => (entry.kind === "separator"
        ? {separator: true}
        : {
            label: entry.label,
            disabled: entry.disabled,
            ...(entry.shortcut === null ? {} : {shortcut: entry.shortcut}),
            ...(entry.reason === null ? {} : {title: entry.reason}),
            action: () => emit("tab-menu", opened.tabId, entry.key),
        }));
});

/** 标签条一行的宽度：标题动作按它决定放几个按钮，先给标签留够（输出 34）。 */
const stripRow = ref<HTMLElement | null>(null);
const stripWidth = ref<number | null>(null);
let observer: ResizeObserver | null = null;
let measureFrame = 0;
let pendingWidth: number | null | undefined;
function flushStripWidth(): void {
    measureFrame = 0;
    if (pendingWidth !== undefined) {
        stripWidth.value = pendingWidth;
        pendingWidth = undefined;
    }
}
// 这一行随场景出现与消失，跟着元素换；优先消费 ResizeObserver 回调盒宽并用单帧 rAF 合并，避免切景期反复读 clientWidth。
watch(stripRow, (element) => {
    observer?.disconnect();
    observer = null;
    if (measureFrame) {
        cancelAnimationFrame(measureFrame);
        measureFrame = 0;
    }
    pendingWidth = undefined;
    if (element === null || typeof ResizeObserver !== "function") return;
    observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        const raw = entry?.contentBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width ?? element.clientWidth;
        const next = raw > 0 ? Math.round(raw) : null;
        if (next === stripWidth.value && pendingWidth === undefined) return;
        pendingWidth = next;
        if (typeof requestAnimationFrame !== "function") {
            flushStripWidth();
            return;
        }
        if (!measureFrame) measureFrame = requestAnimationFrame(flushStripWidth);
    });
    observer.observe(element);
}, {flush: "post"});
onBeforeUnmount(() => {
    observer?.disconnect();
    if (measureFrame) cancelAnimationFrame(measureFrame);
});

/** 场景模式下按单栏实测宽度的让位档位（0: >=460 完整；1: 340–459 先收场景按钮文字；2: <340 再收编辑器工具进 ⋯）。 */
const sceneTier = ref<EditorSceneTier>(0);
let sceneTierMeasured = false;
watch([() => props.sceneMode, stripWidth] as const, ([inScene, width]) => {
    if (!inScene || width === null) {
        sceneTier.value = 0;
        sceneTierMeasured = false;
        return;
    }
    sceneTier.value = editorSceneTier(width, sceneTierMeasured ? sceneTier.value : null);
    sceneTierMeasured = true;
}, {immediate: true});

/** `Aa` 快捷钮占位宽度（含左侧留白）：算标题动作最多放几个按钮时先扣掉它。 */
const TOOLBAR_TOGGLE_WIDTH = 34;
/** 控件的标题按钮占位宽度（28 加两侧留白）。 */
const TITLE_TOOL_WIDTH = 32;
const sceneActionsCompact = computed(() => props.sceneMode && sceneTier.value >= 1);
const sceneActionsReserve = computed(() => (props.sceneActions.length === 0 ? 0 : estimateSceneActionsWidth(props.sceneActions, sceneActionsCompact.value, true)));
/** 除了“⋯”、一张标签与“全部标签”按钮就不剩多少时，Aa 快捷钮也收起（editor.md 输出 34）；场景模式在档位 2（< 340px）统一收起。 */
const showToolbarToggle = computed(() => {
    if (props.toolbarToggle === null) return false;
    if (props.sceneMode) return sceneTier.value < 2;
    return stripWidth.value === null || stripWidth.value >= EDITOR_TAB_STRIP_MIN + 50;
});
/** 和 Aa 同一个道理：窄到放不下时先让它，标签要紧；场景模式在档位 2（< 340px）统一收起。 */
const showTitleTool = computed(() => {
    if (props.titleTool === null) return false;
    if (props.sceneMode) return sceneTier.value < 2;
    return stripWidth.value === null || stripWidth.value >= EDITOR_TAB_STRIP_MIN + 50 + (showToolbarToggle.value ? TOOLBAR_TOGGLE_WIDTH : 0);
});
const titleBudgetWidth = computed(() => (stripWidth.value === null ? null : Math.max(0, stripWidth.value - sceneActionsReserve.value - (showToolbarToggle.value ? TOOLBAR_TOGGLE_WIDTH : 0) - (showTitleTool.value ? TITLE_TOOL_WIDTH : 0))));
const TOOLBAR_TOGGLE_MENU_KEY = "editor-head:toolbar-toggle";
const TITLE_TOOL_MENU_KEY = "editor-head:title-tool";
const foldedToolRef = ref<HTMLElement | null>(null);
const foldedToolTrigger = (): HTMLButtonElement | null => foldedToolRef.value?.querySelector<HTMLButtonElement>("button") ?? null;
const sceneFoldedTools = computed(() => props.sceneMode && sceneTier.value >= 2);
const foldedToolLabel = computed(() => {
    if (!sceneFoldedTools.value || props.titleTool === null) return null;
    const btn = foldedToolTrigger();
    const label = btn?.getAttribute("aria-label") ?? btn?.getAttribute("title") ?? btn?.textContent?.trim();
    return label && label.length > 0 ? label : null;
});
/** 标签都按全名摆要多宽，标签条给。多行时放不下就换行，标题动作只让出一张标签的位置。 */
const tabsWant = ref(0);
const titleReserve = computed(() => editorTitleReserve(props.wrapTabs ? EDITOR_TAB_ROW_WANTS : tabsWant.value));
const titleModel = computed((): TitleActionsModel | null => {
    if (props.titleActions === null && !(sceneFoldedTools.value && (props.toolbarToggle !== null || props.titleTool !== null))) return null;
    // 场景模式档位 2（< 340px）：编辑器工具（含格式工具栏 Aa 与标记工具）全部收进 “⋯”，场景动作留外面作纯图标，确保至少 1 个活动标签看得全。
    if (sceneFoldedTools.value) {
        const base = props.titleActions?.model(0) ?? {buttons: [], menu: []};
        const folded: TitleActionEntry[] = [];
        if (props.toolbarToggle !== null) {
            folded.push({
                key: TOOLBAR_TOGGLE_MENU_KEY,
                command: "nbook.editor.toggle-toolbar",
                title: props.toolbarToggle.label,
                icon: "i-lucide-type",
                disabledReason: null,
                pressed: props.toolbarToggle.active,
            });
        }
        if (props.titleTool !== null) {
            const label = foldedToolLabel.value;
            if (label !== null) {
                folded.push({
                    key: TITLE_TOOL_MENU_KEY,
                    command: "nbook.editor.title-tool",
                    title: label,
                    icon: "i-lucide-a-large-small",
                    disabledReason: null,
                });
            }
        }
        if (folded.length === 0) return base;
        return {buttons: base.buttons, menu: [folded, ...base.menu]};
    }
    if (props.titleActions === null) return null;
    // 仅承载了场景动作的最右最上栏在档位 0/1（>= 340px）改用固定最小预留，先收场景按钮文字、保留编辑器工具展开；
    // 无场景动作的左/中分栏与 IDE 模式沿用 `titleReserve`，不挤占多标签空间。
    if (props.sceneMode && props.sceneActions.length > 0) return titleModelFor(props.titleActions.model, titleBudgetWidth.value, EDITOR_TAB_STRIP_MIN, EDITOR_TITLE_MAX_BUTTONS);
    return titleModelFor(props.titleActions.model, titleBudgetWidth.value, titleReserve.value, EDITOR_TITLE_MAX_BUTTONS);
});
const onTitleActionRun = (key: string): void => {
    if (key === TOOLBAR_TOGGLE_MENU_KEY) {
        emit("toggle-toolbar");
        return;
    }
    if (key === TITLE_TOOL_MENU_KEY) {
        foldedToolTrigger()?.click();
        return;
    }
    emit("title-action", key);
};
const hasTitleActions = computed(() => titleModel.value !== null && (titleModel.value.buttons.length > 0 || titleModel.value.menu.length > 0));
const hasToolsBeforeScene = computed(() => (showToolbarToggle.value && props.toolbarToggle !== null) || showTitleTool.value || hasTitleActions.value);
</script>

<template>
    <div
        class="editor-group-head"
        :data-editor-group-head="groupId"
        :data-editor-group-head-active="active ? '' : undefined"
        @keydown="root.onKeydown"
        @focusin="root.onFocusIn"
        @focusout="root.onFocusOut"
        @pointerdown="root.onPointerDown"
    >
        <!-- 提示是整个编辑器区一条（例如换文档前有未裁决输入）：显示在动作发生的活动组顶部。 -->
        <p v-if="active && area.notice.value !== null" class="editor-group-head__notice" role="status" data-editor-notice>
            <span class="editor-group-head__notice-text">{{ port.t(area.notice.value) }}</span>
            <Button size="sm" variant="ghost" @click="area.dismissNotice()">{{ t("area.dismiss") }}</Button>
        </p>
        <div v-if="strip" ref="stripRow" class="editor-group-head__strip" :class="{'editor-group-head__strip--rows': wrapTabs}" :data-panel-strip="groupId" :data-editor-head-tier="sceneMode ? sceneTier : undefined">
            <div v-if="leadingAction !== null" class="editor-group-head__leading" data-no-drag>
                <IconButton
                    size="xs"
                    :icon-class="leadingAction.icon"
                    :aria-label="leadingAction.label"
                    :title="leadingAction.label"
                    :data-panel-action="leadingAction.id"
                    data-scene-sidebar-expand
                    @click="leadingAction.run()"
                />
            </div>
            <EditorTabBar
                class="editor-group-head__tabs"
                :tabs="tabs"
                :label="t('area.tabsLabel')"
                :close-label="closeLabel"
                :unpin-label="unpinLabel"
                :unsaved-label="t('tab.unsaved')"
                :pinned-label="t('tab.pinned')"
                :all-tabs-label="t('tab.all')"
                :wrap="wrapTabs"
                :dragging-tab="draggingTab"
                :group-active="active"
                :drag-hint="t('tab.dragHint')"
                @activate="(id: string) => area.activate(id)"
                @keep="(id: string) => area.keep(id)"
                @unpin="(id: string) => area.setPinned(id, false)"
                @close="(id: string) => void area.close(id)"
                @move="(id: string, delta: -1 | 1) => area.groups.move(id, delta)"
                @menu="openTabMenu"
                @wants="(width: number) => (tabsWant = width)"
            />
            <ContextMenu :open="tabMenuState !== null" :x="tabMenuState?.x ?? 0" :y="tabMenuState?.y ?? 0" :items="tabMenuItems" @request-close="tabMenuState = null" />
            <button
                v-if="showToolbarToggle && toolbarToggle !== null"
                type="button"
                class="editor-group-head__aa nb-ui-focus-ring-inset select-none"
                :class="{'is-active': toolbarToggle.active}"
                :aria-label="toolbarToggle.label"
                :title="toolbarToggle.label"
                :aria-pressed="toolbarToggle.active"
                data-editor-toolbar-toggle
                data-no-drag
                @mousedown.prevent
                @click="emit('toggle-toolbar')"
            >Aa</button>
            <div v-if="showTitleTool" class="editor-group-head__tool" data-editor-title-tool data-no-drag>
                <component :is="titleTool" />
            </div>
            <span v-else-if="sceneFoldedTools && titleTool !== null" ref="foldedToolRef" class="editor-group-head__folded-tool" aria-hidden="true" data-no-drag>
                <component :is="titleTool" />
            </span>
            <TitleActions
                v-if="hasTitleActions"
                class="editor-group-head__title-actions select-none"
                :class="{'editor-group-head__title-actions--before-scene': sceneActions.length > 0}"
                :model="titleModel!"
                :identity="titleActions?.identity ?? groupId"
                :more-label="t('area.moreActions')"
                :return-focus="() => active"
                data-editor-title-actions
                data-no-drag
                @run="onTitleActionRun"
            />
            <SceneActionStrip
                v-if="sceneActions.length > 0"
                class="editor-group-head__scene-actions"
                :actions="sceneActions"
                :compact="sceneActionsCompact"
                :divider="hasToolsBeforeScene"
                data-no-drag
                @run="(id: string) => emit('scene-action', id)"
            />
            <div v-if="frameActions.length > 0" class="editor-group-head__frame" data-no-drag>
                <IconButton
                    v-for="action in frameActions"
                    :key="action.id"
                    size="xs"
                    :icon-class="action.icon"
                    :aria-label="action.label"
                    :title="action.label"
                    :data-panel-action="action.id"
                    @click="action.run()"
                />
            </div>
        </div>
    </div>
</template>

<style scoped>
/* 标签条露出的是岛的底色，固定一行时不收缩；工作台给头的上限（WorkbenchSurface）。 */
.editor-group-head {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
}

.editor-group-head__leading {
    display: flex;
    flex: none;
    align-items: center;
    height: 24px;
    margin-top: 11px;
    padding-inline-start: var(--space-3);
    padding-inline-end: var(--space-1);
}

.editor-group-head__frame {
    display: flex;
    flex: none;
    align-items: center;
    height: 24px;
    margin-top: 11px;
    padding-inline-end: var(--space-4);
}

.editor-group-head__notice {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    color: var(--status-warning);
    font-size: var(--text-xs);
}

.editor-group-head__notice-text {
    flex: 1 1 0;
    min-width: 0;
}

.editor-group-head__strip {
    display: flex;
    flex: none;
    align-items: flex-start;
    height: 40px;
}

/* 多行（输出 54）：高度随行数，组矮的时候先收它（至少一行，在自己里面纵向滚动）；右边的按钮落在最后一行。 */
.editor-group-head__strip--rows {
    flex: 0 1 auto;
    align-items: stretch;
    height: auto;
    min-height: 40px;
    overflow: hidden;
}

.editor-group-head__strip--rows > :is(.editor-group-head__aa, .editor-group-head__tool, .editor-group-head__title-actions, .editor-group-head__scene-actions, .editor-group-head__frame) {
    align-self: flex-end;
    margin-block: 0 5px;
}

.editor-group-head__tabs {
    flex: 1 1 auto;
    min-width: 0;
}

/* 右边的按钮与标签的文字同一条中线（23px）。 */
.editor-group-head__aa {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    height: 24px;
    margin-top: 11px;
    margin-inline-end: 4px;
    padding-inline: 7px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    letter-spacing: 0.01em;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.editor-group-head__tool {
    flex: none;
    margin-top: 9px;
    margin-inline-end: 4px;
}

.editor-group-head__folded-tool {
    display: inline-flex;
    flex: none;
    width: 0;
    height: 24px;
    margin-top: 11px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
}
.editor-group-head__aa:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.editor-group-head__aa.is-active {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.editor-group-head__title-actions {
    height: 24px;
    margin-top: 11px;
    padding-inline-end: var(--space-4);
}

.editor-group-head__title-actions--before-scene {
    padding-inline-end: 0;
}

/* 场景主画布头栏最右端动作（27px 高，与标签和标题动作的 23px 中线对齐）。 */
.editor-group-head__scene-actions {
    height: 27px;
    margin-top: 9px;
    padding-inline-end: var(--space-4);
}
</style>
