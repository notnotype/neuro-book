<script setup lang="ts">
/**
 * 完整工作台顶栏方案 A Lab 夹具（`WorkbenchSurface` · `scene-topbar-plan-a*`）：
 * 复用真实的 `WorkbenchTitleBar`（内含 `WorkbenchSceneBar`）、`WorkbenchSurface`、`WorkbenchPanelHead`、
 * `WorkbenchToolStrip` 与 `WorkbenchStatusBar`，在 1440 / 1080 / 960 / 920 亮暗双态下呈现：
 * - 无底槽浮纸 `ViewSwitch`（8px 圆角、粗体预留宽、切换 0px 挪位）；
 * - 前置故事线「按章节自动」统一收紧为 28px 高、8px 圆角按钮；
 * - ≥ 1020px 时 6 景（含扮演）完整平铺展开，宽度不足整体收为「当前场景 ▾」下拉；
 * - 方案 A：顶栏左上干净留给《星瑕》，侧栏开关下沉到左岛头右端，收起后在主区左上角自然露出轻盈展开钮（无左岛的场景彻底不显示），
 *   设置齿轮移出场景顶栏右段并保留作品菜单与左栏底部入口，IDE 模式活动栏底设置齿轮保持不动。
 */
import {
    applyGestureCommit,
    presentationCollapse,
    projectLayoutDoc,
    setBarHidden,
    setPanelHidden,
    tabKey,
} from "@notnotype/nb-workbench-layout";
import type {GridExtent} from "@notnotype/nb-layout";
import type {LayoutDoc, PanelName} from "@notnotype/nb-workbench-layout";
import {IconButton} from "@notnotype/nb-ui/components";
import {computed, ref, shallowRef, watch} from "vue";

import {type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {WorkbenchMode} from "nbook/plugins/workbench/shared/scenes";
import {workbenchText, type WorkbenchTextKey} from "nbook/plugins/workbench/shared/text";
import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import type {PanelFrameAction, PanelHeadTab} from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import WorkbenchStatusBar from "nbook/plugins/workbench/web/components/WorkbenchStatusBar.vue";
import WorkbenchSurface from "nbook/plugins/workbench/web/components/WorkbenchSurface.vue";
import WorkbenchTitleBar from "nbook/plugins/workbench/web/components/WorkbenchTitleBar.vue";
import type {TitleBarSceneItem} from "nbook/plugins/workbench/web/components/WorkbenchTitleBar.vue";
import WorkbenchToolStrip from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import type {ToolStripEntry, ToolStripItem} from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import type {StripEntry} from "nbook/plugins/workbench/web/items/registry";
import {FLAT_CARDS, type CardSpacing} from "nbook/plugins/workbench/web/shell/adjacency";
import {settleContainers} from "nbook/plugins/workbench/web/state/containers";
import {defaultLayoutDoc} from "nbook/plugins/workbench/web/state/default-tree";
import {collapseOrder, createLayoutPolicy, layoutProjectionOptions} from "nbook/plugins/workbench/web/state/layout-constraints";
import {effectiveVisibleTabs, regionEntries, regionVisible, titleOnlyPanels} from "nbook/plugins/workbench/web/state/layout-present";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import type {MenuGroup} from "nbook/plugins/workbench/web/titlebar/menu-model";
import type {ShownSceneAction} from "nbook/plugins/workbench/web/titlebar/titlebar-source";
import type {ViewCatalog} from "nbook/plugins/workbench/web/views/registry";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {workbenchSceneLocale} from "./workbench-text";

const props = defineProps<LabFixtureProps>();
const locale = workbenchSceneLocale(props.scene);
const english = locale === "en-US";

const textEngine = createHostTextEngine({locale});
textEngine.register("nbook.workbench", workbenchCatalogs.catalogs, workbenchCatalogs.source);
provideHostText(textEngine.port);
const message = (key: WorkbenchTextKey): string => textEngine.port.t(workbenchText(key));

interface DemoSceneSpec extends TitleBarSceneItem {
    readonly hasSidebar: boolean;
    readonly hasEditorTabs: boolean;
}

const SCENES: ReadonlyArray<DemoSceneSpec> = [
    {id: "nbook.scene.writing", title: english ? "Write" : "写作", icon: "i-lucide-feather", hasSidebar: true, hasEditorTabs: true},
    {id: "nbook.scene.canon", title: english ? "Canon" : "设定", icon: "i-lucide-book-marked", hasSidebar: true, hasEditorTabs: true},
    {id: "nbook.scene.causal", title: english ? "Causal" : "因果", icon: "i-lucide-network", hasSidebar: false, hasEditorTabs: false},
    {id: "nbook.scene.arrange", title: english ? "Arrange" : "编排", icon: "i-lucide-columns-3", hasSidebar: true, hasEditorTabs: false},
    {id: "nbook.scene.agent", title: "Agent", icon: "i-lucide-sparkles", hasSidebar: false, hasEditorTabs: false},
    {id: "nbook.scene.roleplay", title: english ? "Roleplay" : "扮演", icon: "i-lucide-drama", hasSidebar: true, hasEditorTabs: false},
];

const CHAPTERS_VIEW = "nbook.canon.chapters";
const CHAT_VIEW = "nbook.agent.conversation";
const CATALOG: ViewCatalog = new Map([
    [CHAPTERS_VIEW, {title: english ? "Chapters" : "目录", icon: "i-lucide-list-tree", location: "sidebar", order: 1, layout: "fill"}],
    [CHAT_VIEW, {title: english ? "Chat" : "对话", icon: "i-lucide-messages-square", location: "auxiliarybar", order: 1, layout: "scroll"}],
]);

const mode = ref<WorkbenchMode>(props.scene === "scene-topbar-plan-a-ide" ? "ide" : "scene");
const activeSceneId = ref("nbook.scene.writing");
const sidebarCollapsed = ref(props.scene === "scene-topbar-plan-a-collapsed");
const settingsOpen = ref(false);
const vellumOpen = ref(false);
const cheatOpen = ref(false);
const appearance = ref<"light" | "dark">(typeof document !== "undefined" && document.documentElement.dataset.nbAppearance === "dark" ? "dark" : "light");

watch(() => props.scene, (next) => {
    mode.value = next === "scene-topbar-plan-a-ide" ? "ide" : "scene";
    sidebarCollapsed.value = next === "scene-topbar-plan-a-collapsed";
});

const activeScene = computed(() => SCENES.find((scene) => scene.id === activeSceneId.value) ?? SCENES[0]!);

function buildBaseDoc(): LayoutDoc {
    const base = defaultLayoutDoc(CATALOG);
    const body = base.tree.root.kind === "branch" ? base.tree.root.children[0] : undefined;
    if (body?.kind === "branch") {
        const sidebarNode = body.children[1];
        const auxNode = body.children[3];
        if (sidebarNode !== undefined) sidebarNode.size = {...sidebarNode.size, width: 256};
        if (auxNode !== undefined) auxNode.size = {...auxNode.size, width: 340};
    }
    return settleContainers(base);
}

const baseDoc = shallowRef<LayoutDoc>(buildBaseDoc());
const extent = shallowRef<GridExtent | null>(null);
const cardSpacing = shallowRef<CardSpacing>(FLAT_CARDS);
const presented = shallowRef<Readonly<Record<string, GridExtent>>>({});
const preview = shallowRef<Readonly<Record<string, GridExtent>> | null>(null);

const effectiveDoc = computed<LayoutDoc>(() => {
    let next = baseDoc.value;
    const isScene = mode.value === "scene";
    const hideAct = setBarHidden(next, "activitybar", isScene);
    if (hideAct.ok) next = hideAct.doc;
    const hideStatus = setBarHidden(next, "statusbar", isScene);
    if (hideStatus.ok) next = hideStatus.doc;

    const wantSidebarHidden = isScene ? (!activeScene.value.hasSidebar || sidebarCollapsed.value) : sidebarCollapsed.value;
    const sideRes = setPanelHidden(next, "sidebar", wantSidebarHidden);
    if (sideRes.ok) next = sideRes.doc;

    const wantAuxHidden = isScene && !cheatOpen.value;
    const auxRes = setPanelHidden(next, "auxiliarybar", wantAuxHidden);
    if (auxRes.ok) next = auxRes.doc;

    const panelRes = setPanelHidden(next, "panel", true);
    if (panelRes.ok) next = panelRes.doc;
    return next;
});

const options = computed(() => layoutProjectionOptions({
    doc: effectiveDoc.value,
    catalog: CATALOG,
    viewportWidth: extent.value?.width ?? 1440,
    cardSpacing: cardSpacing.value,
    hideAuxiliaryRail: true,
}));
const collapse = computed(() => (extent.value === null
    ? {removed: new Set<string>(), squeezed: false}
    : presentationCollapse(effectiveDoc.value, extent.value, {...options.value, order: collapseOrder(effectiveDoc.value), focused: null})));
const projection = computed(() => projectLayoutDoc(effectiveDoc.value, layoutProjectionOptions({
    doc: effectiveDoc.value,
    catalog: CATALOG,
    viewportWidth: extent.value?.width ?? 1440,
    cardSpacing: cardSpacing.value,
    removed: collapse.value.removed,
    squeezed: collapse.value.squeezed,
    hideAuxiliaryRail: true,
})));
const titleOnly = computed(() => titleOnlyPanels(effectiveDoc.value));
const visible = computed(() => effectiveVisibleTabs(effectiveDoc.value, {sizes: presented.value, preview: preview.value, removed: collapse.value.removed, maximized: null, fillers: projection.value.fillers}));
const sidebarShowing = computed(() => regionVisible(effectiveDoc.value, "sidebar", {removed: collapse.value.removed, maximized: null}, visible.value));
const auxShowing = computed(() => regionVisible(effectiveDoc.value, "auxiliarybar", {removed: collapse.value.removed, maximized: null}, visible.value));

const showInlineExpand = computed(() => mode.value === "scene" && activeScene.value.hasSidebar && !sidebarShowing.value && activeScene.value.hasEditorTabs);
const showFloatingExpand = computed(() => mode.value === "scene" && activeScene.value.hasSidebar && !sidebarShowing.value && !activeScene.value.hasEditorTabs);

const MENUS = computed<MenuGroup[]>(() => {
    const entry = (id: string, label: string, shortcut: string | null = null) => ({
        id, command: id, args: {}, label, enabled: true, reason: null, shortcut, checked: null, context: null, icon: null, placement: "inline" as const,
    });
    return [
        {id: "file", label: english ? "File" : "文件", sections: [[entry("save", english ? "Save" : "保存", "Ctrl+S")]]},
        {id: "edit", label: english ? "Edit" : "编辑", sections: [[entry("undo", english ? "Undo" : "撤销", "Ctrl+Z")]]},
        {id: "view", label: english ? "View" : "视图", sections: [[entry("palette", english ? "Command Palette" : "命令面板", "Ctrl+Shift+P")]]},
        {id: "help", label: english ? "Help" : "帮助", sections: [[entry("docs", english ? "Documentation" : "文档")]]},
    ];
});

const LEADING_ITEMS = computed<StripEntry[]>(() => [{
    id: "nbook.canon.line",
    title: english ? "Story Line" : "故事线",
    alignment: "left",
    order: 10,
    priority: 50,
    command: {id: "nbook.canon.pick-line", args: {}},
    text: english ? "Auto by chapter" : "按章节自动",
    tooltip: english ? "Follow each chapter's timeline automatically" : "哪一章讲哪条线，就看哪条线",
    state: "normal",
    icon: null,
    hover: null,
    disabledReason: null,
}]);

const SCENE_ACTIONS = computed<ShownSceneAction[]>(() => {
    if (activeSceneId.value === "nbook.scene.writing") {
        return [
            {id: "vellum", title: english ? "Vellum" : "硫酸纸", icon: "i-lucide-sticky-note", pressed: vellumOpen.value, badge: null, dot: false, disabledReason: null},
            {id: "cheat", title: english ? "Chapter Plot" : "本章剧情", icon: "i-lucide-scroll-text", pressed: cheatOpen.value, badge: null, dot: false, disabledReason: null},
        ];
    }
    if (activeSceneId.value === "nbook.scene.canon") {
        return [{id: "pending", title: english ? "Pending" : "待处理", icon: "i-lucide-circle-alert", pressed: false, badge: 3, dot: false, disabledReason: null}];
    }
    if (activeSceneId.value === "nbook.scene.roleplay") {
        return [
            {id: "radar", title: english ? "Lore Radar" : "设定雷达", icon: "i-lucide-book-marked", pressed: cheatOpen.value, badge: null, dot: false, disabledReason: null},
            {id: "harvest", title: english ? "Harvest" : "收拢入书", icon: "i-lucide-scroll-text", pressed: null, badge: null, dot: false, disabledReason: null},
        ];
    }
    return [];
});

const layoutButtons = computed(() => ({
    sidebar: {pressed: sidebarShowing.value, disabled: false},
    panel: {pressed: false, disabled: false},
    auxiliarybar: {pressed: auxShowing.value, disabled: false},
}));

const activityEntries = computed<ToolStripEntry[]>(() => regionEntries(effectiveDoc.value, "sidebar", CATALOG).map((entry) => ({
    id: entry.id,
    label: english ? "Chapters" : "目录",
    icon: entry.label.icon,
    tooltip: english ? "Chapters" : "目录",
    viewId: CHAPTERS_VIEW,
    current: entry.current,
    pressed: entry.current && sidebarShowing.value,
})));

const activityItems = computed<ToolStripItem[]>(() => [
    {id: "profile", title: english ? "Profile" : "个人资料尚未开放", icon: "i-lucide-user", interactive: false, pressed: null, disabledReason: null},
    {id: "settings", title: message("titlebar.settings"), icon: "i-lucide-settings", interactive: true, pressed: settingsOpen.value, disabledReason: null},
]);

const CHAPTERS = [
    {id: "ch1", volume: true, title: english ? "Vol. 1 · Tides of Starflaw" : "第一卷 · 星瑕潮声", words: ""},
    {id: "ch1-1", volume: false, title: english ? "Ch. 1 · The Stopped Watch" : "第一章 · 停摆的怀表", words: "3,420"},
    {id: "ch1-2", volume: false, title: english ? "Ch. 2 · Salt Fog Harbor" : "第二章 · 盐雾港的来信", words: "4,180"},
    {id: "ch1-3", volume: false, title: english ? "Ch. 3 · Lantern on the Pier" : "第三章 · 潮声里的旧灯塔", words: "3,890", active: true},
    {id: "ch1-4", volume: false, title: english ? "Ch. 4 · Paper Archive" : "第四章 · 失落的航海志", words: "2,960"},
    {id: "ch2", volume: true, title: english ? "Vol. 2 · Deep Reef" : "第二卷 · 深礁回响", words: ""},
    {id: "ch2-1", volume: false, title: english ? "Ch. 5 · Night Ferry" : "第五章 · 午夜渡船", words: "3,110"},
];

function headTabs(panelId: string): PanelHeadTab[] {
    return (effectiveDoc.value.panels[panelId]?.tabs ?? []).map((tab) => {
        const id = tabKey(tab);
        const isChat = tab.kind === "view" && tab.viewId === CHAT_VIEW;
        return {
            id,
            label: isChat ? (english ? "Chat" : "对话") : (english ? "Chapters" : "目录"),
            icon: isChat ? "i-lucide-messages-square" : "i-lucide-list-tree",
        };
    });
}

function frameActionsFor(panelId: string): PanelFrameAction[] {
    const active = effectiveDoc.value.panels[panelId]?.active;
    if (mode.value === "scene" && active === `view:${CHAPTERS_VIEW}`) {
        return [{
            id: "nbook.workbench.scene-sidebar-collapse",
            icon: "i-lucide-panel-left-close",
            label: message("titlebar.collapseSidebar"),
            disabled: false,
        }];
    }
    return [];
}

function onPanelAction(actionId: string): void {
    if (actionId === "nbook.workbench.scene-sidebar-collapse") sidebarCollapsed.value = true;
}

function onSceneAction(actionId: string): void {
    if (actionId === "vellum") vellumOpen.value = !vellumOpen.value;
    if (actionId === "cheat" || actionId === "radar") cheatOpen.value = !cheatOpen.value;
}

function onTogglePart(part: PanelName): void {
    if (part === "sidebar") sidebarCollapsed.value = !sidebarCollapsed.value;
    if (part === "auxiliarybar") cheatOpen.value = !cheatOpen.value;
}

function onSetAppearance(next: "light" | "dark"): void {
    appearance.value = next;
    if (typeof document !== "undefined") document.documentElement.dataset.nbAppearance = next;
}

function onGestureCommit(before: Readonly<Record<string, GridExtent>>, after: Readonly<Record<string, GridExtent>>, collapsed: Readonly<Record<string, boolean>>): void {
    baseDoc.value = applyGestureCommit(baseDoc.value, projection.value, {before, after, collapsed}).doc;
}
</script>

<template>
    <div class="plan-a-shell" data-lab-subject :data-workbench-mode="mode" :data-workbench-scene="activeSceneId">
        <div class="plan-a-shell__titlebar">
            <WorkbenchTitleBar
                :project="english ? 'Starflaw' : '星瑕'"
                :menus="MENUS"
                search-shortcut="Ctrl+Shift+P"
                :layout="layoutButtons"
                :items="LEADING_ITEMS"
                :shelf="english ? 'Back to Bookshelf' : '回到书架'"
                :mode="mode"
                :scenes="SCENES"
                :active-scene-id="activeSceneId"
                :scene-actions="SCENE_ACTIONS"
                :appearance="appearance"
                :settings="{open: settingsOpen}"
                @select-scene="(id) => (activeSceneId = id)"
                @set-mode="(next) => (mode = next)"
                @toggle-part="onTogglePart"
                @run-scene-action="onSceneAction"
                @set-appearance="onSetAppearance"
                @toggle-settings="settingsOpen = !settingsOpen"
            />
        </div>

        <div class="plan-a-shell__surface-wrap">
            <button
                v-if="showFloatingExpand"
                type="button"
                class="plan-a-shell__floating-expand nb-ui-focus-ring"
                :aria-label="message('titlebar.expandSidebar')"
                :title="message('titlebar.expandSidebar')"
                data-scene-sidebar-expand
                @click="sidebarCollapsed = false"
            >
                <span class="i-lucide-panel-left-open size-4" aria-hidden="true"></span>
            </button>

            <WorkbenchSurface
                class="plan-a-shell__surface"
                :doc="effectiveDoc"
                :projection="projection"
                :title-only-panels="titleOnly"
                context-key="lab:topbar-plan-a"
                @extent="(next) => (extent = next)"
                @card-spacing="(spacing) => (cardSpacing = spacing)"
                @presented="(sizes) => (presented = sizes)"
                @preview="(sizes) => (preview = sizes)"
                @gesture-commit="onGestureCommit"
            >
                <template #activitybar="{joined}">
                    <WorkbenchToolStrip
                        :joined="joined"
                        :label="message('shell.activityBar')"
                        :more-label="message('common.more')"
                        :entries="activityEntries"
                        :items="activityItems"
                        @select="sidebarCollapsed = !sidebarCollapsed"
                        @run-item="(id) => { if (id === 'settings') settingsOpen = !settingsOpen; }"
                    />
                </template>
                <template #statusbar>
                    <WorkbenchStatusBar
                        :project="english ? 'Starflaw' : '星瑕'"
                        :panel-hidden="true"
                        :panel-toggle-disabled="false"
                        :problems="[]"
                        :unread-notifications="2"
                    />
                </template>
                <template #head="{panelId, idPrefix}">
                    <div v-if="effectiveDoc.panels[panelId]?.role === 'editor'" class="plan-a-editor-head" :class="{'plan-a-editor-head--hidden': mode === 'scene' && !activeScene.hasEditorTabs}">
                        <template v-if="mode === 'ide' || activeScene.hasEditorTabs">
                            <div v-if="showInlineExpand" class="plan-a-editor-head__leading">
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-panel-left-open"
                                    :aria-label="message('titlebar.expandSidebar')"
                                    :title="message('titlebar.expandSidebar')"
                                    data-scene-sidebar-expand
                                    @click="sidebarCollapsed = false"
                                />
                            </div>
                            <div class="plan-a-editor-head__tabs" role="tablist">
                                <button type="button" role="tab" aria-selected="true" class="plan-a-editor-head__tab is-active">
                                    <span class="i-lucide-file-text size-3.5 shrink-0 text-[var(--accent-main)]" aria-hidden="true"></span>
                                    <span class="truncate">{{ english ? "Ch. 3 · Lantern on the Pier" : "第三章 · 潮声里的旧灯塔" }}</span>
                                </button>
                                <button type="button" role="tab" aria-selected="false" class="plan-a-editor-head__tab">
                                    <span class="i-lucide-file-text size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true"></span>
                                    <span class="truncate">{{ english ? "Ch. 2 · Salt Fog Harbor" : "第二章 · 盐雾港的来信" }}</span>
                                </button>
                            </div>
                        </template>
                    </div>
                    <WorkbenchPanelHead
                        v-else
                        :panel-id="panelId"
                        :label="headTabs(panelId)[0]?.label ?? panelId"
                        :tabs="headTabs(panelId)"
                        :active="effectiveDoc.panels[panelId]?.active ?? null"
                        :more-label="message('common.more')"
                        :id-prefix="idPrefix"
                        :title-only="true"
                        :frame-shown="mode === 'scene'"
                        :frame-actions="frameActionsFor(panelId)"
                        @action="onPanelAction"
                    >
                        <template v-if="effectiveDoc.panels[panelId]?.active === `view:${CHAPTERS_VIEW}`" #actions>
                            <IconButton size="xs" icon-class="i-lucide-plus" :aria-label="english ? 'New chapter' : '新建章节'" :title="english ? 'New chapter' : '新建章节'" />
                            <IconButton size="xs" icon-class="i-lucide-search" :aria-label="english ? 'Search chapters' : '查找章节'" :title="english ? 'Search chapters' : '查找章节'" />
                        </template>
                    </WorkbenchPanelHead>
                </template>
                <template #content="{contentKey}">
                    <div v-if="contentKey === `view:${CHAPTERS_VIEW}`" class="plan-a-sidebar">
                        <div class="plan-a-sidebar__list">
                            <div
                                v-for="item in CHAPTERS"
                                :key="item.id"
                                class="plan-a-sidebar__row"
                                :class="{'is-volume': item.volume, 'is-active': item.active}"
                            >
                                <span v-if="item.volume" class="i-lucide-chevron-down size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true"></span>
                                <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
                                <span v-if="item.words" class="shrink-0 tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]">{{ item.words }}</span>
                            </div>
                        </div>
                        <div class="plan-a-sidebar__stats">
                            <span>{{ english ? "17,560 words · Today +1,240" : "全书 1.7 万字 · 今日 +1,240" }}</span>
                        </div>
                        <footer v-if="mode === 'scene'" class="plan-a-sidebar__foot" data-scene-sidebar-foot>
                            <button
                                type="button"
                                class="plan-a-sidebar__settings nb-ui-focus-ring nbook-toggle"
                                :aria-label="message('titlebar.settings')"
                                :title="message('titlebar.settings')"
                                :aria-pressed="settingsOpen"
                                data-scene-sidebar-settings
                                @click="settingsOpen = !settingsOpen"
                            >
                                <span class="i-lucide-settings size-3.5 shrink-0" aria-hidden="true"></span>
                                <span>{{ message("titlebar.settings") }}</span>
                            </button>
                        </footer>
                    </div>
                    <div v-else-if="contentKey === `view:${CHAT_VIEW}`" class="plan-a-aux">
                        <div class="plan-a-aux__card">
                            <div class="plan-a-aux__title">{{ english ? "Chapter 3 · Beat Summary" : "第三章 · 本章剧情提要" }}</div>
                            <p class="plan-a-aux__text">{{ english ? "Lin discovers the stopped brass watch still hums when the tide turns at dusk." : "林雾在退潮前的石阶旁听见旧怀表重新走动的微弱蜂鸣，确认潮汐与星瑕裂隙同步。" }}</p>
                        </div>
                    </div>
                    <article v-else class="plan-a-prose">
                        <div class="plan-a-prose__sheet">
                            <h1 class="plan-a-prose__h1">{{ english ? "Chapter 3 · Lantern on the Pier" : "第三章 · 潮声里的旧灯塔" }}</h1>
                            <p class="plan-a-prose__p">{{ english ? "Rain brushed against the salt-stained glass of the harbor watchtower. On the pine desk lay a brass pocket watch whose hands had been frozen at 4:17 for seven winters." : "细雨斜斜掠过盐雾港的旧灯塔窗格，在青灰石台上洇开一层潮润的光。松木长桌上摊着半册泛黄的航海志，页角压着那枚停摆了七个冬天的黄铜怀表。" }}</p>
                            <p class="plan-a-prose__p">{{ english ? "She lifted the lantern toward the breakwater. Far beyond the reef, a pale silver thread flickered once across the horizon — the exact pulse recorded in her father's ledger." : "林雾把风灯往前推了半寸，火苗在玻璃罩里轻轻晃了一下。防波堤外传来低沉的退潮声，极远处的暗礁上空掠过一道几乎看不见的银白细光，正与父亲留下的潮汐录严丝合缝。" }}</p>
                        </div>
                    </article>
                </template>
            </WorkbenchSurface>
        </div>
    </div>
</template>

<style scoped>
.plan-a-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: min(calc(100dvh - 32px), 860px);
    min-height: 640px;
    min-width: 0;
    overflow: hidden;
    border-radius: var(--radius-panel);
    box-shadow: 0 0 0 1px var(--divider);
    background: var(--shell-ground, var(--bg-main));
    color: var(--text-main);
    font-family: var(--font-ui);
}

.plan-a-shell__titlebar {
    flex: none;
    height: 44px;
    min-width: 0;
}

.plan-a-shell__surface-wrap {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.plan-a-shell__surface {
    flex: 1 1 auto;
    min-height: 0;
}

.plan-a-shell__floating-expand {
    position: absolute;
    top: 10px;
    left: 16px;
    z-index: 20;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: var(--radius-button-md);
    background: color-mix(in srgb, var(--panel-surface) 88%, transparent);
    box-shadow: var(--elevation-raised);
    color: var(--text-secondary);
    cursor: pointer;
    backdrop-filter: blur(8px);
}

.plan-a-shell__floating-expand:hover {
    border-color: var(--border-strong);
    background: var(--panel-surface);
    color: var(--text-main);
}

.plan-a-editor-head {
    display: flex;
    align-items: flex-start;
    height: 40px;
    min-width: 0;
    padding-inline: 8px;
}

.plan-a-editor-head--hidden {
    height: 0;
    overflow: hidden;
}

.plan-a-editor-head__leading {
    display: flex;
    flex: none;
    align-items: center;
    height: 24px;
    margin-top: 10px;
    margin-inline-end: 6px;
}

.plan-a-editor-head__tabs {
    display: flex;
    flex: 1 1 auto;
    align-items: flex-end;
    gap: 2px;
    height: 100%;
    min-width: 0;
    padding-top: 6px;
}

.plan-a-editor-head__tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 220px;
    height: 34px;
    padding-inline: 12px;
    border: 0;
    border-radius: var(--radius-button-md) var(--radius-button-md) 0 0;
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
}

.plan-a-editor-head__tab.is-active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.plan-a-sidebar {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.plan-a-sidebar__list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 8px 12px;
}

.plan-a-sidebar__row {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding-inline: 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.plan-a-sidebar__row.is-volume {
    margin-top: 4px;
    padding-inline: 6px;
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.plan-a-sidebar__row.is-active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.plan-a-sidebar__stats {
    flex: none;
    margin-inline: var(--space-3);
    padding: 8px 6px;
    border-top: var(--border-w) solid var(--divider);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.plan-a-sidebar__foot {
    display: flex;
    flex: none;
    align-items: center;
    margin-inline: var(--space-3);
    padding-block: var(--space-1);
    border-top: var(--border-w) solid var(--divider);
}

.plan-a-sidebar__settings {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding-inline: 8px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
}

.plan-a-sidebar__settings:hover {
    background: var(--workbench-wash-hover);
    color: var(--text-main);
}

.plan-a-prose {
    display: flex;
    justify-content: center;
    height: 100%;
    overflow-y: auto;
    padding: 40px 32px;
    background: var(--panel-surface);
}

.plan-a-prose__sheet {
    width: 100%;
    max-width: 640px;
}

.plan-a-prose__h1 {
    margin: 0 0 24px;
    color: var(--text-main);
    font-family: var(--font-display, var(--font-prose, serif));
    font-size: 22px;
    font-weight: 600;
    line-height: 1.4;
}

.plan-a-prose__p {
    margin: 0 0 18px;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-display, serif));
    font-size: 16px;
    line-height: 1.9;
    text-indent: 2em;
}

.plan-a-aux {
    height: 100%;
    padding: 12px;
}

.plan-a-aux__card {
    padding: 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
}

.plan-a-aux__title {
    margin-bottom: 6px;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.plan-a-aux__text {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.65;
}
</style>
