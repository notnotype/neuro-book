<script setup lang="ts">
/**
 * 产品的工作台外壳（同名 .md）：布局文档的 store 接到表面，标题栏、活动栏、面板头、状态栏与视图内容，按钮接到命令，拖放接到 `layout-drag`。
 */
import {ContextMenu, Popover} from "@notnotype/nb-ui/components";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {ContextMenuCloseReason, ContextMenuItem} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {findTab, findTreeNode, isFloating, isPanelShown, isSectionCollapsed, regionNodeOf, regionOf, regionStripLeafId, roundFloatRect, sectionCollapseBlock, tabKey, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {GridDropPoint, GridDropRect, GridExtent, GridSwap, LayoutFloatResize} from "@notnotype/nb-layout";
import type {LayoutDoc, LayoutFloatRect, PanelName} from "@notnotype/nb-workbench-layout";
import {FloatWindowHandles, useDropTarget} from "@notnotype/nb-layout/vue";
import type {LineChars} from "nbook/shared/line-chars";
import FileIcon from "nbook/ui/file-icons/FileIcon.vue";
import type {TextParams} from "@notnotype/nb-ui/text";
import {computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowReactive, shallowRef, useTemplateRef, watch, watchEffect} from "vue";
import type {Component} from "vue";

import {currentKeyPlatform, formatKeybinding} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {DisplayText} from "nbook/shared/localized-text";
import type {CatppuccinIcon} from "nbook/ui/file-icons/catppuccin";
import TitleActions from "nbook/ui/menus/TitleActions.vue";
import SceneActionStrip from "nbook/ui/menus/SceneActionStrip.vue";
import {provideSceneStageActions} from "nbook/ui/menus/scene-actions";
import {buttonBudget, NO_TITLE_ACTIONS} from "nbook/ui/menus/title-actions";
import type {TitleActionsModel} from "nbook/ui/menus/title-actions";
import {rightmostTopEditorPanel} from "../shell/stage-actions";

import {editorTabKey, WORKBENCH_FILE_DROP} from "../../shared/contracts";
import type {SceneTransitionMode, StatusBarExternalQuota, ViewRailRequestResult, WorkbenchFileDrop, WorkbenchFileDropHost, ZenPaper} from "../../shared/contracts";
import {editorTabIdOf} from "../../shared/editor-panels";
import {ARRANGE_SCENE_VIEW_COMMAND, TOGGLE_SCENE_VIEW_COMMAND, TOGGLE_SCENE_VIEW_FLOAT_COMMAND, TOGGLE_ZEN_COMMAND, TOGGLE_ZEN_MARKS_COMMAND} from "../../shared/scenes";
import {DOCK_COMMAND, FLOAT_COMMAND, SET_PANEL_COLLAPSED_COMMAND, TOGGLE_PANEL_MAXIMIZED_COMMAND} from "../commands/panel-commands";
import {MOVE_VIEW_COMMAND, moveTargetItem, moveTargetsFor} from "../commands/view-commands";
import {AGENT_CONVERSATION_VIEW_ID, SELECT_SCENE_COMMAND, SET_MODE_COMMAND, TOGGLE_COMPANION_COMMAND} from "../commands/scene-commands";
import {COMPANION_DEFAULT_WIDTH} from "../../shared/companions";
import type {CompanionAnchor, CompanionMode, CompanionPosition, CompanionSize} from "../../shared/companions";
import type {SceneViewForm, WorkbenchMode} from "../../shared/scenes";
import {workbenchText} from "../../shared/text";
import type {WorkbenchTextKey} from "../../shared/text";
import {OPEN_VIEW_COMMAND} from "../../shared/views";
import {NOTIFICATIONS_VIEW} from "../notifications";
import type {FloatRailState, LayoutDocStore} from "../state/layout-doc-store";
import type {CompanionSource} from "../companions";
import {AGENT_CONVERSATION_CONTAINER, zenEditorPanel} from "../state/scene-projection";
import {companionCorner, heldCardSize, isSceneFloatPanel, PART_MAX_HEIGHT, layoutSceneFloat, layoutSceneFloats, SCENE_DOCK_BAND, SCENE_NARROW_WIDTH, sceneFloatPanelId, spotForCompanion, spotForPart} from "../state/scene-floats";
import type {SceneClearBand, SceneFloatLayouts, SceneFloatRoom} from "../state/scene-floats";
import {scenePieces} from "../state/scene-store";
import type {LiftedPart} from "../state/scene-store";
import type {ScenePiece, SceneStore} from "../state/scene-store";
import type {SceneTabs} from "../state/scene-tabs";
import {canResetContainer, containerHomeRegion, containerMoveTargets, containerRegion, regionContainers, regionSections, viewSection} from "../state/containers";
import {entriesOnRail, focusLandings, isSoleWindow, layoutStructureKey, mergedSections, panelTitle, regionEntries, regionEntryIntent, regionVisible, standbyViews, titleOnlyPanels, viewIdOf, viewKey} from "../state/layout-present";
import type {ContainerEntry, FocusLanding} from "../state/layout-present";
import {createLayoutPolicy, panelConstraints} from "../state/layout-constraints";
import type {DropSplit} from "../state/layout-constraints";
import type {PaneFocusMover} from "../commands/pane-focus-commands";
import {dropLabelOf, presentDrag} from "../drag-presentation";
import {createLayoutDrag, windowDragRegion} from "../layout-drag";
import type {LayoutDrag, LayoutDragDrop, LiveCardRefresh, SceneDragRules, ScenePlace} from "../layout-drag";
import {dropKeyOf} from "../entry-drop";
import type {WorkbenchDragSource, WorkbenchDropAction} from "../entry-drop";
import type {ViewSource} from "../views/registry";
import {useViewInstances} from "../views/view-instances";
import type {EditorAreaContext, EditorTabDrag, ItemMeasure, RightEdge, PanelFrameControl, ZenPageSettings} from "../contracts";
import {sceneSwitchingKey} from "../contracts";
import type {PanelHeadSlots} from "../views/view-head";
import {mountEditorArea} from "../editor-area";
import type {EditorAreaSource} from "../editor-area";
import {SHELL_ISLAND_HEAD_HEIGHT, SHELL_STATUSBAR_HEIGHT, SHELL_TITLEBAR_HEIGHT} from "../shell/sizes";
import WorkbenchDragFeedback from "./WorkbenchDragFeedback.vue";
import WorkbenchPanelHead from "./WorkbenchPanelHead.vue";
import type {PanelFrameAction, PanelHeadTab, PanelViewHead} from "./WorkbenchPanelHead.vue";
import {auxiliaryRoleOf} from "../auxiliary-header";
import type {AuxiliaryHeaderEntry} from "../auxiliary-header";
import type {AuxiliaryHeaderStore} from "../state/auxiliary-header-store";
import WorkbenchAuxiliaryHeader from "./WorkbenchAuxiliaryHeader.vue";
import WorkbenchRegionStrip from "./WorkbenchRegionStrip.vue";
import type {RegionStripEntry} from "./WorkbenchRegionStrip.vue";
import WorkbenchSceneBottomBar from "./WorkbenchSceneBottomBar.vue";
import type {SceneBottomBarActivity, SceneBottomBarZen} from "./WorkbenchSceneBottomBar.vue";
import WorkbenchStatusBar from "./WorkbenchStatusBar.vue";
import type {StatusBarLocalService} from "./WorkbenchStatusBar.vue";
import WorkbenchSurface from "./WorkbenchSurface.vue";
import WorkbenchTitleBar from "./WorkbenchTitleBar.vue";
import type {TitleBarSceneItem} from "./WorkbenchTitleBar.vue";
import WorkbenchToolStrip from "./WorkbenchToolStrip.vue";
import WorkbenchFloatRailHandle from "./WorkbenchFloatRailHandle.vue";
import type {ToolStripEntry, ToolStripItem, ToolStripSegment} from "./WorkbenchToolStrip.vue";
import WorkbenchViewFrame from "./WorkbenchViewFrame.vue";
import WorkbenchZenBar from "./WorkbenchZenBar.vue";
import type {ZenBarCommand} from "./WorkbenchZenBar.vue";
import WorkbenchZenDirectory from "./WorkbenchZenDirectory.vue";
import {useSceneTransition} from "./use-scene-transition";
import type {ShellChrome, ViewInstanceRef} from "../titlebar/titlebar-source";
import {OPEN_SETTINGS_COMMAND, SETTINGS_WINDOW_OPEN_KEY, TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {SET_PART_HIDDEN_COMMAND} from "../commands/part-commands";
import {SWITCH_APPEARANCE_COMMAND} from "../commands/theme-commands";
import {OPEN_COMMANDS_ID} from "../commands/open-commands";
import type {WorkbenchGridIssue} from "../grid-diagnostics";

defineOptions({name: "WorkbenchShell"});

const props = defineProps<{
    /** 外壳挂上时交出移动焦点的实现，返回撤销（`commands/pane-focus-commands.ts`）。 */
    attachPaneFocus?: (move: PaneFocusMover) => () => void;
    layout: LayoutDocStore;
    /** 场景与双维状态 store；未给时按传统 IDE 外壳运行。 */
    scenes?: SceneStore;
    /** 右栏顶头里钉着哪些视图；不给就钉不住。 */
    auxiliaryHeader?: AuxiliaryHeaderStore;
    /** 场景里哪些编辑器标签画出来、哪块编辑组不画标签条；与 `scenes` 成对给。 */
    sceneTabs?: Pick<SceneTabs, "shown" | "stagePanel">;
    /** 写作搭子（`workbench.companions`）：浮动 Agent 场景里挂的轻浮层；没有时场景里不画搭子，右下角也没有胶囊。 */
    companions?: CompanionSource;
    /** 搭子的承载组件（`createCompanionHost`），与 `companions` 成对给。 */
    companionHost?: Component;
    /** 收起的搭子在右下角占的高度（含离底边的距离，没有时为 0）变了时交出：页面根上的通知整列抬到它上面，不盖住胶囊。 */
    reportCompanionCorner?: (reserve: number) => void;
    commands: CommandService;
    views: ViewSource;
    /** 编辑器槽的提供者；没有时（或没有贡献）槽里是欢迎文字。 */
    editorArea?: EditorAreaSource;
    /** 标题栏的菜单与搜索、两侧的条目；没有时标题栏只有品牌与项目名。 */
    chrome?: ShellChrome;
    project: string | null;
    /** 此刻生效的明暗（跟随系统时已换算成亮或暗）：场景顶栏的明暗按钮画相反的那一个。 */
    appearance?: "light" | "dark";
    /** 通知中心里没看过的条数（状态栏铃铛的点）；没有通知服务时不给。 */
    unreadNotifications?: number;
    /** 状态栏按需显示的外部 Agent 额度胶囊与双家总览弹层数据；没有已启用且已登录的外部程序时为 null。 */
    externalQuota?: StatusBarExternalQuota | null;
    /** 点开状态栏外部额度弹层或点弹层内刷新按钮。 */
    onRefreshExternalQuota?: () => void;
    /** 点了状态栏外部额度弹层底部的“去外部 Agent 管理…”。 */
    onOpenExternalQuotaSettings?: () => void;
    /** 状态栏按需显示的本地服务或多实例提示；单实例正常态为 null。 */
    localService?: StatusBarLocalService | null;
    /** 点了状态栏本地服务浮层里的“切换为桌面托管”。 */
    onAdoptLocalService?: () => void;
    /** 点了状态栏本地服务浮层里的“本地服务设置…”。 */
    onOpenLocalServiceSettings?: () => void;
    /** 场景与模式切换动画档位（设置 `nbook.workbench/sceneTransition`）；缺省 `crossfade`，减弱动效时自动回退 `none`。 */
    sceneTransition?: SceneTransitionMode;
    /** 禅模式的纸宽与两个小开关（设置 `nbook.workbench/zenPaper`、`zenFocusParagraph`、`zenCenterLine`）；缺省标准、都关。 */
    zenPaper?: ZenPaper;
    /** 稿纸上拖出来的字数（`nbook.workbench/zenLineChars`）；`preset` 跟档位。 */
    zenLineChars?: LineChars | "preset";
    zenFocusParagraph?: boolean;
    zenCenterLine?: boolean;
    /** 顶上那条的“版面”里改了这三项：写进设置。 */
    setZenPage?: (patch: {readonly paper?: ZenPaper; readonly chars?: LineChars | null; readonly focusParagraph?: boolean; readonly centerLine?: boolean}) => void;
    /** 拖动时画不画落点分区（设置 `nbook.workbench/dropSectors`）；缺省画。 */
    dropSectors?: boolean;
    /** 拖动的手感（设置 `nbook.workbench/dragFeel`）；缺省实时布局。 */
    dragFeel?: "live" | "indicator";
    /** 卡片什么时候缩小（设置 `nbook.workbench/dragCardShrink`）；缺省离开标签条就缩。 */
    dragCardShrink?: "strip" | "panel";
    /** 卡片的尺寸多久写一次（设置 `nbook.workbench/dragCardRefresh`）；缺省跟随屏幕每帧写。 */
    dragCardRefresh?: LiveCardRefresh;
    /** 拖到四周时怎么分（设置 `nbook.workbench/dropSplit`）；缺省只分本窗口。 */
    dropSplit?: DropSplit;
    /**
     * 网格的诊断与被拒的提交（`grid-diagnostics.ts`）。必填：外壳只有插件入口一个挂载点，漏接时网格的诊断全部静默丢掉。
     * 入口交出的属性不经类型检查核对，漏传只有开发构建里 Vue 的警告，由 workbench-shell 的 e2e 守着。
     */
    reportGridIssues: (issues: readonly WorkbenchGridIssue[]) => void;
}>();

const resolver = useText();
const text = (value: DisplayText): string => resolver.t(value);
/** 外壳自己的目录文字（命名空间 `nbook.workbench`）；语言随窗口的端口切换。 */
const message = (key: WorkbenchTextKey, params?: TextParams): string => resolver.t(workbenchText(key, params));
const welcome = computed(() => (props.project === null ? message("shell.welcome.noProject") : message("shell.welcome.withProject", {name: props.project})));

const state = computed(() => props.layout.state);
const doc = computed(() => props.layout.actions.document());
/** 此刻生效的呈现文档：场景模式下是底层文档的非破坏子集投影，IDE 模式下即底层文档本身。 */
const effectiveDoc = computed(() => props.layout.actions.effectiveDocument());
/**
 * 画出来的文档：拖动中可能是实时布局的预览。表面、面板头读它：预览里新拆的面板不在 `doc` 里。命令、菜单、实例、活动栏、拖动判定读 `doc`：预览不改可见性，活动栏不跟预览，落点才稳。
 */
const renderedDoc = computed(() => props.layout.actions.rendered());
const catalog = computed(() => state.value.catalog);
// 这两样放在最前面：下面同步跑的 watch 一开始就会读到它们。
const hostEl = ref<HTMLElement | null>(null);
/** 没拖动过的搭子此刻停在哪、多大；null 是缺省的右下角（稿纸给它让位）。 */
const companionSpot = shallowRef<{readonly anchor: CompanionAnchor; readonly size: CompanionSize; readonly rect: LayoutFloatRect} | null>(null);

const workbenchMode = computed<WorkbenchMode | undefined>(() => props.scenes?.state.mode);
const activeScene = computed(() => props.scenes?.state.activeScene ?? null);
/** 右栏此刻是主舞台的那个场景（Agent 景）；IDE 模式与别的场景里为 null。 */
const stageScene = computed(() => (workbenchMode.value === "scene" && activeScene.value?.declaration.agentMode === "stage" ? activeScene.value : null));
const titleBarScenes = computed<ReadonlyArray<TitleBarSceneItem>>(() => (props.scenes?.state.scenes ?? []).map((entry) => ({
    id: entry.id,
    title: text(entry.declaration.title),
    icon: entry.declaration.icon,
    ...(entry.declaration.description === undefined ? {} : {description: text(entry.declaration.description)}),
})));
/** 场景模式里声明了浮动 Agent 的场景挂搭子：IDE 模式与 Agent 主舞台场景里没有它。 */
const companionShown = computed(() => {
    const current = props.companions?.current.value;
    if (current == null || props.companionHost === undefined || props.scenes === undefined) return false;
    // 出错卸下的搭子不再挂。
    if (props.companions?.broken?.value.has(current.id) === true) return false;
    // 引导里选了“纯手搓”且没有动过搭子：不出现搭子。
    if (props.scenes.state.companionHidden) return false;
    if (workbenchMode.value !== "scene" || activeScene.value === null) return false;
    if ((activeScene.value.declaration.agentMode ?? "floating") !== "floating") return false;
    // 消息视图已经浮着（IDE 模式里浮出的）：它就是这个场景里的对话，不再叠一个搭子。
    const view = findTab(doc.value, viewKey(AGENT_CONVERSATION_VIEW_ID));
    return view === null || !isFloating(doc.value, view.panel);
});
/** 首次挂出写作搭子后用 `v-show` + `inert` + `content-visibility: hidden` 保活，避免场景↔IDE 热切反复销毁重挂；插件撤下或出错时仍正常卸载。 */
const companionEverShown = ref(false);
watch(companionShown, (shown) => {
    if (shown) companionEverShown.value = true;
}, {immediate: true});
const companionMounted = computed(() => {
    if (!companionEverShown.value || props.scenes === undefined || props.companionHost === undefined) return false;
    const current = props.companions?.current.value;
    if (current == null || props.companions?.broken?.value.has(current.id) === true) return false;
    return true;
});
/** 右岛与停靠的搭子并排时稿面至少还剩这么宽：版心与两边的页边都不变窄。 */
const DOCK_BESIDE_ISLAND_PAPER = 780;
/** 停靠占多宽还没量到过时按这个判：`WritingCompanion` 的 380 加两边的呼吸边距。 */
const COMPANION_DOCKED_WIDTH = 408;
/** 停靠得了：右岛没开，或窗口宽到右岛、停靠的搭子与稿面排得下。 */
const companionDockable = computed(() => zen.value !== null || sceneIslandView.value === null
    || windowWidth.value - COMPANION_DOCKED_WIDTH - regionWidth("sidebar", () => true) - islandWidth.value >= DOCK_BESIDE_ISLAND_PAPER);
/** 此刻画成哪种形态：记着停靠、右边又被右岛占着时先浮着，记录不动，右岛一收就停回去。 */
const companionMode = computed<CompanionMode>(() => {
    const mode = props.scenes?.state.companion.mode ?? "collapsed";
    return mode === "dock" && !companionDockable.value ? "float" : mode;
});
/**
 * 停靠形态让出的右侧宽度（`FloatingShell` 的 `dockedWidth`）：主画布右边留出这一条，搭子不压住稿面。窗口不够宽（让位后画布不足 `COMPANION_YIELD_MIN_CANVAS`）时
 * 不让位，搭子盖在上面；收起、轻浮窗形态没有让位。
 */
const companionDockedWidth = ref(0);
const windowWidth = ref(typeof window === "undefined" ? 1440 : window.innerWidth);
const windowHeight = ref(typeof window === "undefined" ? 900 : window.innerHeight);
/** 让位之后画布至少这么宽（场景侧栏约 280 加稿面 560），不够时停靠的搭子盖在上面。 */
const COMPANION_YIELD_MIN_CANVAS = 840;
/** 搭子浮着、没拖动过。 */
const companionAnchored = computed(() => companionShown.value && companionMode.value === "float" && props.scenes?.state.companion.position === null);
/** 没拖动过的浮窗（右侧视图、搭子）从窗口右边占掉的宽度，写在外壳根的 `--workbench-float-reserve` 上：稿纸有地方时按它让开，字不被盖住。 */
const floatReserve = computed(() => {
    // 禅模式里浮窗开合都不挪稿纸。
    if (zen.value !== null) return 0;
    const view = sceneFloatLayout.value?.reserve ?? 0;
    // 开着右岛时稿纸已经窄了一截；右下角被分出来的窗占着时搭子挪到了别处。这两样搭子都浮在稿纸上，不再让。
    if (!companionAnchored.value || sceneIslandView.value !== null || companionSpot.value !== null) return view;
    // 搭子按它实际的宽让位；窄窗口里它被收窄到左右各留边（`FloatingShell`）。
    const width = props.scenes?.state.companion.size?.width ?? COMPANION_DEFAULT_WIDTH;
    return Math.max(view, Math.min(width, windowWidth.value - 34) + 28);
});
/** 开着右岛时收着的搭子挪到岛的左边，不盖住岛的底栏；量的是右栏此刻的宽度。岛被拖出来的那一会儿不挪。 */
const companionShift = ref(0);
const companionYield = computed(() => (zen.value === null && companionShown.value && windowWidth.value - companionDockedWidth.value >= COMPANION_YIELD_MIN_CANVAS ? companionDockedWidth.value : 0));

// ── 场景右侧按需打开的视图（docs/specs/ui/workbench-shell.md 输出 46） ─────────

/** 禅模式自己的那一份开合；null 是普通工作台。 */
const zen = computed(() => props.scenes?.state.zen ?? null);
/** 右侧的主视图与它能分出来的几面，各自怎么摆；收着、不在场景里时是空的。宽度取画布的（布局投影也按它判窄），还没量到时取窗口的。 */
const scenePieceList = computed((): ReadonlyArray<ScenePiece> => {
    const scene = workbenchMode.value === "scene" ? activeScene.value : null;
    if (scene === null || props.scenes === undefined) return [];
    return scenePieces(scene, props.scenes.state.ephemeral, state.value.extent?.width ?? windowWidth.value).filter(({viewId}) => catalog.value.has(viewId));
});
/** 用户在 IDE 模式里自己把主视图浮出来、场景就用那扇窗时，那扇窗归 IDE 布局管。 */
const ownedByIde = ({viewId, from, form}: ScenePiece): boolean => {
    const at = from === null && form === "float" ? findTab(doc.value, viewKey(viewId)) : null;
    return at !== null && isFloating(doc.value, at.panel);
};
/** 其中自己占一块面板、归场景管的：停着的与浮着的。 */
const placedPieces = computed(() => scenePieceList.value.filter((piece) => piece.form !== "stacked" && !ownedByIde(piece)));
const sceneFloats = computed(() => placedPieces.value.filter(({form}) => form === "float"));
/** 右岛里最上面的那个视图；右岛收着时为 null。 */
const sceneIslandView = computed(() => placedPieces.value.find(({form}) => form === "island")?.viewId ?? null);
const pieceIn = (of: LayoutDoc, panel: string): ScenePiece | null => placedPieces.value.find(({viewId}) => of.panels[panel]?.active === viewKey(viewId)) ?? null;
/** 分出来的几面各自占的面板。 */
const scenePartPanels = computed<ReadonlySet<string>>(() => new Set(placedPieces.value.flatMap(({viewId, from}) => (from === null ? [] : (panelOfView(viewId) ?? [])))));
/** 有没有右岛可停：禅模式不挪稿纸，窄窗口放不下。 */
const sceneDockable = computed(() => zen.value === null && windowWidth.value >= SCENE_NARROW_WIDTH);
const regionWidth = (region: PanelName, shown: (panel: string) => boolean): number => Math.max(0, ...regionSections(effectiveDoc.value, region).filter(({panel}) => shown(panel)).map(({panel}) => state.value.presented[panel]?.width ?? 0));
const islandWidth = computed(() => (sceneIslandView.value === null ? 0 : regionWidth("auxiliarybar", (panel) => pieceIn(effectiveDoc.value, panel) !== null)));
/** 右岛的外框比里面的视图宽多少：外壳主题的缝与岛的线（`WorkbenchSurface` 写在内容上的内边距）。画出来以后读到的，没画过时按缺省主题。 */
const islandChrome = ref(9);
watch([sceneIslandView, () => state.value.extent === null], () => {
    const content = sceneIslandView.value === null ? null : hostEl.value?.querySelector('[data-surface-content-region="auxiliarybar"]');
    if (content == null) return;
    const {paddingLeft, paddingRight} = getComputedStyle(content);
    const next = Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight);
    if (Number.isFinite(next)) islandChrome.value = next;
}, {immediate: true, flush: "post"});
/** 右岛里面多宽；收着时按再打开的宽，几张浮着的卡不跟着它开合变宽变窄。 */
const auxColumnWidth = computed((): number | null => {
    const main = scenePieceList.value.find(({from}) => from === null)?.viewId ?? activeScene.value?.declaration.detachableViews?.[0]?.from;
    const width = islandWidth.value > 0 ? islandWidth.value : main === undefined ? 0 : restingIslandWidth(main, state.value.extent?.width ?? 0);
    return width > 0 ? width - islandChrome.value : null;
});
/** 同一个量也写在外壳根上（`--workbench-corner-reserve`）：页面里贴右下角的浮钮（例如伏笔账本的“待排章”）按它往上让。 */
const cornerReserve = ref(0);
/** 场景最底细栏可见时，固定定位的写作搭子与通知气泡需在窗口底缘让出细栏与展开着 Scene 底部面板的高度（IDE 模式恒为 0）。 */
const sceneBottomBarVisible = computed(() => workbenchMode.value === "scene" && zen.value === null && !effectiveDoc.value.hiddenBars.includes("statusbar"));
const scenePanelReserve = computed(() => {
    if (!sceneBottomBarVisible.value || !props.layout.actions.partVisible("panel")) return 0;
    const hit = regionNodeOf(effectiveDoc.value, "panel");
    if (hit === null) return 0;
    const stripId = regionStripLeafId("panel");
    const stripHeight = state.value.presented[stripId]?.height ?? 0;
    let bodyHeight = 0;
    for (const leaf of treeLeaves(hit.node)) {
        if (leaf.id === stripId) continue;
        bodyHeight = Math.max(bodyHeight, state.value.presented[leaf.id]?.height ?? 0);
    }
    const total = stripHeight + bodyHeight;
    return total > 0 ? total + 5 : 0;
});
/**
 * 底部面板展开时，只有面板上方留得下可用高度才把写作搭子与浮着的本章剧情抬到面板上方；
 * 空间不够（1180×720 或面板拖高时）就留在右侧叠在面板上面，绝不压成细条也不跳到左侧目录上；收起面板后自动回到原位。
 */
const liftAboveScenePanel = computed(() => {
    if (scenePanelReserve.value <= 0) return false;
    const canvasH = state.value.extent?.height ?? Math.max(0, windowHeight.value - SHELL_TITLEBAR_HEIGHT);
    const above = canvasH - SHELL_STATUSBAR_HEIGHT - scenePanelReserve.value;
    const hasMainFloat = sceneFloats.value.some(({from}) => from === null);
    const expandedCompanion = companionShown.value && companionMode.value !== "collapsed";
    if (hasMainFloat && expandedCompanion) return above >= 646;
    if (expandedCompanion) return above >= 480;
    if (hasMainFloat) return above >= 380;
    // 仅收起的搭子胶囊占 52px：上方留 ≥ 120px 即抬到面板上方，不挡面板头右端按钮。
    return above >= 120;
});
const companionBottomInset = computed(() => (sceneBottomBarVisible.value ? SHELL_STATUSBAR_HEIGHT + (liftAboveScenePanel.value ? scenePanelReserve.value : 0) : 0));
/** 悬浮球舞台安全内距：避开左栏、右岛（拖动拖出右岛时不让位）、顶栏与写作景标签栏，确保不压住侧栏也不逃出编辑区舞台。 */
const companionOrbLeftInset = computed(() => (zen.value !== null ? 0 : regionWidth("sidebar", () => true)));
const companionOrbRightInset = computed(() => {
    if (zen.value !== null) return 0;
    if (sceneIslandView.value !== null && liftedCard.value?.key === viewKey(sceneIslandView.value)) return 0;
    return Math.max(islandWidth.value, companionShift.value);
});
const companionOrbTopInset = computed(() => floatTopInset.value + (zen.value === null && activeScene.value?.declaration.focusEditor === true ? SHELL_ISLAND_HEAD_HEIGHT : 0));
const sceneFloatRoom = computed((): SceneFloatRoom | null => {
    const area = state.value.extent;
    if (area === null || props.scenes === undefined) return null;
    // 停靠的搭子放不下、盖在画布上时，它盖住的那一段不算画布；右岛占的也不算。
    const covered = companionShown.value && companionMode.value === "dock" ? companionDockedWidth.value - companionYield.value : 0;
    return {
        area: {width: area.width - covered - islandWidth.value, height: Math.max(0, area.height - companionBottomInset.value)},
        paperStart: regionWidth("sidebar", () => true),
        corner: cornerReserve.value,
        // 开着右岛时搭子让着窗（`companionSpot`），窗不用管它。
        companion: companionAnchored.value && sceneIslandView.value === null && props.scenes.state.companion.size === undefined,
        zen: zen.value !== null,
        column: auxColumnWidth.value,
        avoidSidebar: scenePanelReserve.value > 0,
    };
});
const sceneFloatLayout = computed((): SceneFloatLayouts | null => {
    const room = sceneFloats.value.length === 0 ? null : sceneFloatRoom.value;
    if (room === null) return null;
    // 拿起的只是露出的一截、内容还没量到：先开一般高，量到了再顺着长。
    const lifted = props.scenes?.state.ephemeral.lifted ?? null;
    const unmeasured = (viewId: string): number | null => (lifted?.peek === true && lifted.viewId === viewId ? PART_MAX_HEIGHT : null);
    return layoutSceneFloats(sceneFloats.value.map((piece) => ({...piece, fit: instances.headOf(piece.viewId)?.head.fit?.value ?? unmeasured(piece.viewId)})), room, state.value.extent ?? room.area);
});
// 同步写：缩放、拖动落账时预览先撤，晚一拍就会先跳回旧矩形再到新的。
watch(sceneFloatLayout, (next) => {
    if (next !== null) props.layout.actions.acceptSceneFloatRects(next.rects);
}, {immediate: true, flush: "sync"});
/** 正文里光标在的那一处，跟着文档改动走；点了别处、焦点不在正文里也留着。 */
let writingAt: Range | null = null;
/** 正在写的那一行在画布里的上下边；没在写、滚出了视口时为 null。 */
function writingLine(canvas: DOMRect): SceneClearBand | null {
    if (writingAt === null || !writingAt.startContainer.isConnected) return null;
    const {startContainer} = writingAt;
    // 空段落里的光标量不出矩形，取那一段的。
    const line = writingAt.getClientRects()[0] ?? (startContainer instanceof Element ? startContainer : startContainer.parentElement)?.getBoundingClientRect();
    return line === undefined || line.height === 0 || line.bottom <= canvas.top || line.top >= canvas.bottom ? null : {top: line.top - canvas.top, bottom: line.bottom - canvas.top};
}
const canvasRect = (): DOMRect | null => hostEl.value?.querySelector("[data-workbench-surface]")?.getBoundingClientRect() ?? null;
/** 右岛关着时缺省的右下角是不是压在分出来的窗上。主视图也浮着时两样另有一套排法（`layoutSceneFloat`），不走这里。 */
function cornerTaken(area: GridExtent, size: CompanionSize | null): boolean {
    if (sceneFloats.value.some(({from}) => from === null)) return false;
    const corner = companionCorner(area, size);
    return Object.values(sceneFloatLayout.value?.rects ?? {}).some((rect) => rect.x + rect.width > corner.x && rect.y + rect.height > corner.y);
}
function placeCompanion(): void {
    const room = companionAnchored.value ? sceneFloatRoom.value : null;
    const size = props.scenes?.state.companion.size ?? null;
    if (room === null || (sceneIslandView.value === null && !cornerTaken(room.area, size))) {
        companionSpot.value = null;
        return;
    }
    const canvas = canvasRect();
    if (canvas === null) return;
    const rect = spotForCompanion({area: room.area, paperStart: room.paperStart, size, taken: Object.values(sceneFloatLayout.value?.rects ?? {}), clear: writingLine(canvas), avoidSidebar: scenePanelReserve.value > 0});
    companionSpot.value = {rect, size: {width: rect.width, height: rect.height}, anchor: {right: window.innerWidth - canvas.left - rect.x - rect.width, bottom: Math.max(0, window.innerHeight - canvas.top - rect.y - rect.height - companionBottomInset.value)}};
}
// 展开、右岛开合、窗口变了时找地方。浮窗自己挪动时不跟着动：新浮出来的会让开搭子，作者拖到搭子上的由作者。
watch(() => (companionAnchored.value ? [sceneIslandView.value, sceneFloatRoom.value, props.scenes?.state.companion.size] : null), placeCompanion, {flush: "post"});
onMounted(placeCompanion);
let writingFrame = 0;
/** 写着写着写到搭子底下了，让它再找一次地方；没碰着就不动，不跟着光标晃。 */
function onSelectionChange(): void {
    const selection = document.getSelection();
    const node = selection?.focusNode ?? null;
    const leaf = (node instanceof Element ? node : node?.parentElement)?.closest("[data-editor-prose], .ProseMirror")?.closest<HTMLElement>("[data-content-leaf]")?.dataset.contentLeaf;
    if (selection === null || node === null || leaf === undefined || effectiveDoc.value.panels[leaf]?.role !== "editor") return;
    writingAt = document.createRange();
    writingAt.setStart(node, selection.focusOffset);
    if (companionSpot.value === null || writingFrame !== 0) return;
    writingFrame = requestAnimationFrame(() => {
        writingFrame = 0;
        const canvas = canvasRect();
        const line = canvas === null ? null : writingLine(canvas);
        const now = companionSpot.value?.rect;
        if (line !== null && now !== undefined && now.x + now.width > (sceneFloatRoom.value?.paperStart ?? 0) && line.top < now.y + now.height && line.bottom > now.y) placeCompanion();
    });
}
onMounted(() => document.addEventListener("selectionchange", onSelectionChange));
onBeforeUnmount(() => {
    document.removeEventListener("selectionchange", onSelectionChange);
    cancelAnimationFrame(writingFrame);
});
/** 展开着浮在画布上的搭子占着哪里，作者拖到哪都算；没有时为 null。 */
function companionRect(canvas: DOMRect | null): LayoutFloatRect | null {
    if (canvas === null || !companionShown.value || companionMode.value !== "float") return null;
    const rect = document.querySelector("[data-workbench-companion]")?.getBoundingClientRect();
    return rect === undefined || rect.width === 0 ? null : {x: rect.left - canvas.left, y: rect.top - canvas.top, width: rect.width, height: rect.height};
}
const sceneCard = (viewId: string): HTMLElement | null => hostEl.value?.querySelector<HTMLElement>(`[data-scene-card="${CSS.escape(viewId)}"]`) ?? null;
// 不是拖出来的（从菜单里浮出来）：这时给它定一个地方记下来，之后写到哪它都不动。同步做：主视图里那张卡还在，量得到它多高。
watch(() => {
    const unplaced = sceneFloats.value.filter(({from, placement}) => from !== null && placement.position === null).map(({viewId}) => viewId).join(" ");
    return unplaced === "" || sceneFloatRoom.value === null ? "" : unplaced;
}, (unplaced) => {
    const room = unplaced === "" ? null : sceneFloatRoom.value;
    if (room === null) return;
    const canvas = canvasRect();
    for (const viewId of unplaced.split(" ")) {
        const rectsOf = (pieces: ReadonlyArray<ScenePiece>) => pieces.flatMap((piece) => sceneFloatLayout.value?.rects[piece.viewId] ?? []);
        const taken = rectsOf(sceneFloats.value.filter(({from, placement}) => from !== null && placement.position !== null));
        const avoid = [...rectsOf(sceneFloats.value.filter(({from}) => from === null)), ...[companionRect(canvas) ?? []].flat()];
        const height = sceneCard(viewId)?.offsetHeight ?? 0;
        const width = sceneFloatLayout.value?.rects[viewId]?.width ?? null;
        if (activeScene.value !== null) props.scenes?.actions.movePart(activeScene.value.id, viewId, spotForPart({area: room.area, fit: height > 0 ? height : null, taken, avoid, clear: canvas === null ? null : writingLine(canvas), width}));
    }
}, {immediate: true, flush: "sync"});
// 刚浮出来的在最上面。
watch(() => sceneFloats.value.map(({viewId}) => viewId), (now, before = []) => {
    for (const viewId of now) if (!before.includes(viewId)) props.layout.actions.raiseFloat(sceneFloatPanelId(viewId));
}, {immediate: true});
/** 场景的一块浮在这里、这么大。 */
function setPieceRect({viewId, from, placement}: ScenePiece, rect: LayoutFloatRect): void {
    const scene = activeScene.value;
    if (scene === null) return;
    const before = sceneFloatLayout.value?.rects[viewId]?.width;
    if (from === null) props.scenes?.actions.setAuxRect(scene.id, roundFloatRect(rect));
    else props.scenes?.actions.setPartRect(scene.id, viewId, roundFloatRect(rect), placement.size?.width === undefined && before !== undefined && Math.round(before) === Math.round(rect.width));
}
function resizeFloat(panel: string, next: LayoutFloatRect, direction: LayoutFloatResize): void {
    const piece = pieceIn(effectiveDoc.value, panel);
    if (piece === null) props.layout.actions.resizeFloat(panel, next, direction);
    else setPieceRect(piece, next);
}
function moveFloat(panel: string, position: {readonly x: number; readonly y: number}): void {
    const piece = pieceIn(effectiveDoc.value, panel);
    const rect = piece === null ? undefined : sceneFloatLayout.value?.rects[piece.viewId];
    if (piece === null) props.layout.actions.moveFloat(panel, position);
    else if (rect !== undefined) movePiece(piece, {...rect, ...position});
}
/** 场景的一块挪到这里。分出来的一面没缩放过时跟着内容长，挪它不定下大小；`card` 是用手从主视图里拿出来的那张多大。 */
function movePiece(piece: ScenePiece, rect: LayoutFloatRect, card?: GridExtent): void {
    if (piece.from === null) {
        setPieceRect(piece, rect);
        return;
    }
    if (activeScene.value === null) return;
    props.scenes?.actions.movePart(activeScene.value.id, piece.viewId, {position: {x: Math.round(rect.x), y: Math.round(rect.y)}, ...(card === undefined ? {} : {card})});
}
/** 松手处放不下整扇窗，被挪回画布里：从手里的位置滑过去。 */
function slideInto(viewId: string, from: LayoutFloatRect): void {
    const to = sceneFloatLayout.value?.rects[viewId];
    if (to === undefined || (to.x === from.x && to.y === from.y)) return;
    const panel = CSS.escape(sceneFloatPanelId(viewId));
    void nextTick(() => {
        // 外框、内容与窗头按钮是三层，一起滑。
        for (const layer of hostEl.value?.querySelectorAll<HTMLElement>(`[data-leaf="${panel}"], [data-content-leaf="${panel}"], [data-float-chrome="${panel}"]`) ?? []) {
            const duration = motionMs(layer, "--motion-move");
            if (duration > 0) layer.animate([{translate: `${String(from.x - to.x)}px ${String(from.y - to.y)}px`}, {translate: "0px 0px"}], {duration, easing: getComputedStyle(layer).getPropertyValue("--ease-layout") || "ease-out"});
        }
    });
}
/** 场景自己管的一块放下：改场景的摆法；别的都归布局。 */
function commitDrop(source: WorkbenchDragSource, action: WorkbenchDropAction, part: string | undefined, keyboard: boolean): void {
    const tab = source.kind === "tab" ? source.tab : source.kind === "panel" ? (effectiveDoc.value.panels[source.panel]?.active ?? null) : null;
    const piece = tab === null ? undefined : scenePieceList.value.find((item) => viewKey(item.viewId) === tab && !ownedByIde(item));
    if (piece !== undefined && action.kind === "float") {
        movePiece(piece, action.rect, source.kind === "tab" && !keyboard && pickedUp?.viewId === piece.viewId ? pickedUp.card : undefined);
        if (piece.from !== null && !keyboard) slideInto(piece.viewId, action.rect);
    }
    else props.layout.actions.commitDrop(source, action, part, keyboard);
}
/** 分隔线松手：场景里拖着收起、拉开侧栏只改这个场景，布局文档不动。 */
function commitGesture(...gesture: Parameters<LayoutDocStore["actions"]["commitGesture"]>): void {
    const [before, after, collapsed] = gesture;
    const island = placedPieces.value.filter(({form}) => form === "island").flatMap(({viewId, from}) => {
        const panel = panelOfView(viewId);
        const height = panel === null ? undefined : after[panel]?.height;
        return panel === null || height === undefined ? [] : [{viewId, from, panel, height}];
    });
    const [main, part] = island;
    // 右岛上下两节的分高是场景的摆法：记比例，不写进主视图在 IDE 布局里那一节的高度。
    if (main !== undefined && part !== undefined && activeScene.value !== null && before[part.panel]?.height !== part.height) props.scenes?.actions.setPartRatio(activeScene.value.id, part.viewId, part.height / (main.height + part.height));
    const kept = Object.fromEntries((part === undefined ? [] : island).flatMap(({panel}) => (before[panel] === undefined ? [] : [[panel, before[panel]]])));
    const changed = props.layout.actions.commitGesture(before, {...after, ...kept}, collapsed);
    if (changed.sidebar !== null && activeScene.value !== null) props.scenes?.actions.setSceneSidebarHidden(activeScene.value.id, changed.sidebar);
    if (changed.panel !== null && activeScene.value !== null) props.scenes?.actions.setScenePanelOpen(activeScene.value.id, !changed.panel);
    if (changed.panelHeight !== null) props.scenes?.actions.setScenePanelHeight(changed.panelHeight);
}
function closeSceneView(): void {
    const scene = activeScene.value;
    if (scene === null) return;
    // 分出来浮着的几面不跟着收。
    const panels = placedPieces.value.filter(({from, form}) => from === null || form === "island").flatMap(({viewId}) => panelOfView(viewId) ?? []);
    if (panels.length > 0) refocusSceneAction(panels.map(inPanel).join(", "));
    props.scenes?.actions.setAuxView(scene.id, null);
}
/** 分出来的一面叠回主视图；浮着时沿同一条落回动画滑进原位，焦点在它里面时跟到主视图。 */
function stackPart(piece: ScenePiece): void {
    const {viewId, from, form} = piece;
    const scene = activeScene.value;
    if (scene === null || from === null) return;
    // 同一张卡已在落回动画中：忽略连点或连按 Esc，不并发第二条动画，也不提前抢焦点。
    const currentLifted = props.scenes?.state.ephemeral.lifted ?? null;
    if (currentLifted?.landing !== undefined && currentLifted.viewId === viewId) return;
    const panel = panelOfView(viewId);
    const focused = panel !== null && document.activeElement?.closest(inPanel(panel)) != null;
    const main = panelOfView(from);
    if (focused && main === null) document.querySelector<HTMLElement>("[data-scene-action]")?.focus();
    const restoreFocusTo = focused && main !== null ? main : null;
    if (form === "float") {
        const animated = landWindow({viewId, rect: null, returning: true}, {restoreFocusTo});
        props.scenes?.actions.arrangePart(scene.id, viewId, "stacked");
        if (!animated && restoreFocusTo !== null) void nextTick(() => recoverFocus(panelLandings(restoreFocusTo)));
        return;
    }
    props.scenes?.actions.arrangePart(scene.id, viewId, "stacked");
    if (restoreFocusTo !== null) void nextTick(() => recoverFocus(panelLandings(restoreFocusTo)));
}
/** 一块面板的头与内容：两层分开画，都带着面板 id。 */
const inPanel = (panel: string): string => `[data-leaf="${CSS.escape(panel)}"], [data-content-leaf="${CSS.escape(panel)}"]`;
/** 正在里面写字的元素。 */
const typingIn = (target: Element): boolean => target instanceof HTMLElement && (target.isContentEditable || target.matches("textarea, input:not([type='button'], [type='checkbox'], [type='radio'], [type='submit'])"));
/**
 * 焦点在场景的浮窗里按 Escape：主视图的关掉，分出来的一面叠回去。正写着字时先只离开输入，焦点落到这扇窗的头上，再按一次才收。
 * 禅模式里主视图由 `onZenKeyDown` 按层收。
 */
function onSceneFloatEscape(event: KeyboardEvent): void {
    if (sceneFloats.value.length === 0 || event.isComposing || event.keyCode === 229 || event.repeat || escapeTaken(event)) return;
    const {target} = event;
    const piece = target instanceof Element ? sceneFloats.value.find(({viewId}) => target.closest(inPanel(sceneFloatPanelId(viewId))) !== null) : undefined;
    if (piece === undefined || (zen.value !== null && piece.from === null)) return;
    event.preventDefault();
    if (typingIn(target as Element)) recoverFocus(panelLandings(sceneFloatPanelId(piece.viewId)));
    else if (piece.from === null) closeSceneView();
    else stackPart(piece);
}
/** 场景右侧的东西要关了，关了以后不可交互：焦点在它里面（`within`）时还给主画布头栏里打开它的那一枚。要在关之前调用，那一枚此刻还按下着。 */
function refocusSceneAction(within: string): void {
    if (document.activeElement?.closest(within) != null) document.querySelector<HTMLElement>('[data-scene-action][aria-pressed="true"]')?.focus();
}
const onWindowResize = (): void => {
    windowWidth.value = window.innerWidth;
    windowHeight.value = window.innerHeight;
};
onMounted(() => window.addEventListener("resize", onWindowResize));
/**
 * Agent 景没打开“对照文档”时编辑区不在呈现树里（`scene-projection.ts` 的独占舞台）：消息里的文件链接、“查看请求”这类别处打开的文件与页面
 * 落进看不见的编辑组，点了像没反应。编辑组里出现新的活动标签（新打开或切到别的标签）时展开对照文档，打开的东西随之可见。
 * 只看底层文档里编辑组的活动标签：用户在舞台里看不到编辑组，这时它的变化只可能来自别处的打开。
 */
const editorActives = computed<ReadonlySet<string>>(() => {
    const keys = new Set<string>();
    for (const [panelId, panel] of Object.entries(doc.value.panels)) {
        if (panel.role === "editor" && panel.active !== null) keys.add(`${panelId}\u0000${panel.active}`);
    }
    return keys;
});
// 布局记录读完之前树是缺省的，读完那一刻编辑组整个换掉，不算“别处打开”：前后两次都已读完才看。
watch([() => props.layout.state.ready, editorActives] as const, ([ready, next], [wasReady, previous]) => {
    if (!ready || !wasReady) return;
    const scenes = props.scenes;
    const scene = activeScene.value;
    if (scenes === undefined || scene === null || workbenchMode.value !== "scene") return;
    if (scene.declaration.primaryRegion !== "auxiliarybar" || scene.declaration.showEditorWithStage === true || scenes.state.ephemeral.stageEditorOpen) return;
    if ([...next].some((key) => !previous.has(key))) scenes.actions.setStageEditorOpen(true);
});

/**
 * 收起的搭子占着右下角：量 `FloatingShell` 收起锚点（`data-floating-shell-collapsed`）的高度加离底边的距离，交给页面根上的通知让位。
 * 胶囊的尺寸归贡献方，这里只量不猜；用 `offsetHeight` 不用外框，胶囊弹出时的缩放不影响结果。展开、离开浮动场景或没有胶囊时交 0。
 */
const companionLayer = ref<HTMLElement | null>(null);
const COMPANION_CORNER_GAP = 8;
let cornerObserver: ResizeObserver | null = null;
let cornerMutations: MutationObserver | null = null;
let observedCornerAnchor: HTMLElement | null = null;
let cornerMeasureFrame = 0;
let reportedCorner = -1;

function reportCorner(reserve: number): void {
    const barReserve = companionBottomInset.value;
    const pageReserve = Math.max(0, reserve - barReserve);
    const notificationReserve = Math.max(reserve, barReserve > 0 ? barReserve + COMPANION_CORNER_GAP : 0);
    if (pageReserve === cornerReserve.value && notificationReserve === reportedCorner) return;
    cornerReserve.value = pageReserve;
    reportedCorner = notificationReserve;
    props.reportCompanionCorner?.(notificationReserve);
}
function readCornerBottom(anchor: HTMLElement): number {
    const parsed = Number.parseFloat(getComputedStyle(anchor).bottom);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
}
function measureCorner(anchor: HTMLElement, observedHeight?: number): void {
    const orb = anchor.querySelector<HTMLElement>("[data-companion-orb]");
    if (orb !== null && (orb.dataset.orbSide === "left" || orb.dataset.orbBottomCorner === "false")) {
        reportCorner(0);
        return;
    }
    const height = observedHeight ?? anchor.offsetHeight;
    const bottom = readCornerBottom(anchor);
    reportCorner(height > 0 && Number.isFinite(bottom) ? Math.ceil(height + bottom + COMPANION_CORNER_GAP) : 0);
}
function stopCornerTracking(): void {
    cornerObserver?.disconnect();
    cornerObserver = null;
    cornerMutations?.disconnect();
    cornerMutations = null;
    observedCornerAnchor = null;
    if (cornerMeasureFrame) {
        cancelAnimationFrame(cornerMeasureFrame);
        cornerMeasureFrame = 0;
    }
}
function syncCornerAnchor(): void {
    const anchor = companionLayer.value?.querySelector<HTMLElement>("[data-floating-shell-collapsed]") ?? null;
    if (anchor === null || anchor.dataset.corner?.startsWith("bottom") !== true) {
        cornerObserver?.disconnect();
        cornerObserver = null;
        observedCornerAnchor = null;
        reportCorner(0);
        return;
    }
    if (anchor !== observedCornerAnchor) {
        cornerObserver?.disconnect();
        cornerObserver = null;
        observedCornerAnchor = anchor;
        if (typeof ResizeObserver !== "undefined") {
            const nativeObserver = Function.prototype.toString.call(ResizeObserver).includes("[native code]");
            cornerObserver = new ResizeObserver((entries) => {
                const entry = entries[entries.length - 1];
                const h = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height;
                measureCorner(anchor, h !== undefined ? Math.round(h) : undefined);
            });
            cornerObserver.observe(anchor);
            if (!nativeObserver) measureCorner(anchor);
            return;
        }
    }
    if (typeof requestAnimationFrame === "function") {
        if (!cornerMeasureFrame) {
            cornerMeasureFrame = requestAnimationFrame(() => {
                cornerMeasureFrame = 0;
                if (observedCornerAnchor !== null) measureCorner(observedCornerAnchor);
            });
        }
    } else {
        measureCorner(anchor);
    }
}
watch([companionShown, companionMode, companionLayer, companionBottomInset], async () => {
    stopCornerTracking();
    if (!companionShown.value || companionMode.value !== "collapsed") {
        reportCorner(0);
        return;
    }
    await nextTick();
    const layer = companionLayer.value;
    if (layer === null) {
        reportCorner(0);
        return;
    }
    syncCornerAnchor();
    // 搭子宿主是异步加载的（load()），胶囊里的按钮也要等联系人读完才挂上：监听子树变化，挂上即量并跟尺寸。
    if (typeof MutationObserver !== "undefined") {
        cornerMutations = new MutationObserver(() => syncCornerAnchor());
        cornerMutations.observe(layer, {childList: true, subtree: true, attributes: true, attributeFilter: ["data-corner", "style", "data-orb-side", "data-orb-bottom-corner"]});
    }
}, {immediate: true, flush: "post"});
onBeforeUnmount(() => {
    stopCornerTracking();
    reportCorner(0);
});
/** 窄于这个宽度时浮窗会盖住整页：没有自己展开过的搭子按收起呈现。 */
watch(() => windowWidth.value < SCENE_NARROW_WIDTH, (narrow) => props.scenes?.actions.setCompanionNarrow(narrow), {immediate: true});
onBeforeUnmount(() => window.removeEventListener("resize", onWindowResize));
/** 当前场景在主画布头栏最右端的动作；IDE 模式里没有。 */
const sceneActionDecls = computed(() => (workbenchMode.value === "scene" ? (activeScene.value?.declaration.titlebarActions ?? []) : []));
const sceneActions = computed(() => props.chrome?.sceneActions(sceneActionDecls.value, resolver, (id) => catalog.value.has(id)) ?? []);
const runSceneAction = (id: string): void => {
    props.chrome?.runSceneAction(sceneActionDecls.value, id);
};
/** 场景模式是否拥有左岛：没有左岛的场景（如因果、Agent）不显示左岛收起钮、左岛底设置入口或主区展开钮（方案 A）。 */
const sceneHasSidebar = computed(() => workbenchMode.value === "scene" && activeScene.value?.declaration.sidebarContainer != null);
const sceneSidebarPanels = computed<ReadonlyArray<string>>(() => {
    if (!sceneHasSidebar.value) return [];
    return regionSections(renderedDoc.value, "sidebar")
        .filter((section) => isPanelShown(renderedDoc.value, section.panel) && !state.value.sceneRemoved.has(section.panel))
        .map((section) => section.panel);
});
const SCENE_SIDEBAR_COLLAPSE_ACTION = "nbook.workbench.scene-sidebar-collapse";
const SCENE_SIDEBAR_EXPAND_ACTION = "nbook.workbench.scene-sidebar-expand";
const isSceneSidebarTop = (panelId: string): boolean => sceneSidebarPanels.value[0] === panelId && !isFloating(renderedDoc.value, panelId) && state.value.overlayPanel !== panelId;
const sceneSidebarCollapsed = computed(() => sceneHasSidebar.value && !props.layout.actions.partVisible("sidebar") && state.value.maximized === null);
/** 呈现树中全部可见的编辑组（按遍历顺序）。 */
const visibleEditorPanels = computed<ReadonlyArray<string>>(() => treeLeaves(renderedDoc.value.tree.root)
    .map((leaf) => leaf.id)
    .filter((id) => renderedDoc.value.panels[id]?.role === "editor" && !state.value.sceneRemoved.has(id)));
/** 呈现树中最左上角的那块编辑组：场景左栏收起时只在这块主区左上角露出展开钮，不随分屏重复。 */
const firstMainEditorPanel = computed<string | null>(() => visibleEditorPanels.value[0] ?? null);
/** 呈现树中最右且最上的可见编辑组：多栏分屏时场景动作只画在这一栏标签条最右端一次。 */
const rightmostMainEditorPanel = computed<string | null>(() => rightmostTopEditorPanel(
    renderedDoc.value.tree.root,
    (id) => renderedDoc.value.panels[id]?.role === "editor" && !state.value.sceneRemoved.has(id),
));
const editorPanelHasVisibleTabs = (panelId: string): boolean => (renderedDoc.value.panels[panelId]?.tabs ?? []).some((tab) => {
    const id = editorTabIdOf(tabKey(tab));
    return id !== null && editorTabShown(id);
});
/** 这一块编辑组此刻画不画标签条：IDE 模式照旧始终画；场景模式主画布页（`stagePanel`）不画；无可见标签时仅唯一可见组或最右最上组隐藏空白标签条，其余空分栏保留标签条方便拖回标签和点菜单。 */
const editorPanelStrip = (panelId: string): boolean => {
    if (stagePanel.value === panelId) return false;
    if (workbenchMode.value !== "scene") return true;
    if (editorPanelHasVisibleTabs(panelId)) return true;
    return visibleEditorPanels.value.length > 1 && panelId !== rightmostMainEditorPanel.value;
};
const headlessEditorPanels = computed<ReadonlySet<string>>(() => {
    if (workbenchMode.value !== "scene") return new Set();
    const result = new Set<string>();
    for (const [panelId, panel] of Object.entries(renderedDoc.value.panels)) {
        if (panel.role === "editor" && !editorPanelStrip(panelId)) result.add(panelId);
    }
    return result;
});
/** 有标签条的主区（写作、设定）：展开钮内嵌在标签条左端，不压住第一张标签；无标签条的主舞台（编排、扮演）或无标签空态用主区左上轻浮展开钮。 */
const editorStripExpandActive = computed(() => sceneSidebarCollapsed.value && editorArea.value !== null && firstMainEditorPanel.value !== null && editorPanelStrip(firstMainEditorPanel.value));
const floatingSidebarExpandShown = computed(() => sceneSidebarCollapsed.value && !editorStripExpandActive.value);
/** 场景动作能否落进最右最上编辑组的标签条右端。 */
const editorStripSceneActionsActive = computed(() => workbenchMode.value === "scene" && zen.value === null && sceneActions.value.length > 0 && activeScene.value?.declaration.primaryRegion === "editor" && editorArea.value !== null && rightmostMainEditorPanel.value !== null && editorPanelStrip(rightmostMainEditorPanel.value));
/** 右栏作主舞台的场景（Agent 景）：最上方可见右栏面板的面板头最右端流式承接场景动作。 */
const stageAuxSceneActionPanel = computed<string | null>(() => {
    if (workbenchMode.value !== "scene" || zen.value !== null || sceneActions.value.length === 0) return null;
    if (activeScene.value?.declaration.primaryRegion !== "auxiliarybar") return null;
    const hit = regionSections(renderedDoc.value, "auxiliarybar")
        .find((section) => isPanelShown(renderedDoc.value, section.panel) && !state.value.sceneRemoved.has(section.panel));
    return hit?.panel ?? null;
});
/** 由自带头栏的非编辑器主舞台（因果、编排、扮演）通过 `useSceneStageActions` 自行流式承接时的认领计数。 */
const stageActionsClaimCount = ref(0);
const stageActionsSceneId = computed<string | null>(() => (workbenchMode.value === "scene" && zen.value === null ? (activeScene.value?.id ?? null) : null));
const stageProvidedActions = computed(() => (workbenchMode.value === "scene" && zen.value === null && !editorStripSceneActionsActive.value && stageAuxSceneActionPanel.value === null ? sceneActions.value : []));
provideSceneStageActions({
    sceneId: stageActionsSceneId,
    actions: stageProvidedActions,
    run: runSceneAction,
    claim: () => {
        stageActionsClaimCount.value += 1;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            stageActionsClaimCount.value = Math.max(0, stageActionsClaimCount.value - 1);
        };
    },
});
/**
 * 外壳浮放层严格限用于“编辑器场景且当前无打开标签的空白主画布”（写作、设定关完标签时不画空白标签条，原位浮放在右上角）；
 * 自带头栏的主舞台（因果、编排、Agent、扮演）一律由各自头栏流式承接，禁止浮放叠压。
 */
const floatingStageActionsShown = computed(() => workbenchMode.value === "scene"
    && zen.value === null
    && sceneActions.value.length > 0
    && !editorStripSceneActionsActive.value
    && stageAuxSceneActionPanel.value === null
    && stageActionsClaimCount.value === 0
    && activeScene.value?.declaration.primaryRegion === "editor"
    && activeScene.value?.declaration.stageSurface === undefined);
const floatingStageActionsStyle = computed(() => {
    const rightOffset = companionYield.value + islandWidth.value;
    if (rightOffset <= 0) return undefined;
    return {"--scene-stage-actions-right": `calc(${String(rightOffset)}px + var(--shell-gap, 0px) + var(--shell-island-line-width, 0px) + 8px)`};
});
const editorSceneActions = (panelId: string) => (editorStripSceneActionsActive.value && panelId === rightmostMainEditorPanel.value ? sceneActions.value : []);
/** 场景模式里声明了编辑区沉浸的场景（写作景）：编辑组收起面包屑与格式工具条。IDE 模式永远不收。 */
const focusEditor = computed(() => workbenchMode.value === "scene" && activeScene.value?.declaration.focusEditor === true);
/** 主画布占着的那块编辑组：不画标签条与面包屑。IDE 模式里是 null。 */
const stagePanel = computed(() => (zen.value !== null ? zenPanel.value : props.sceneTabs?.stagePanel() ?? null));
// ── 禅模式（docs/specs/ui/workbench-shell.md“禅模式”） ─────────────────────

/** 稿纸所在的那块编辑组：投影已经把别的都收掉了。 */
const zenPanel = computed(() => (zen.value === null ? null : zenEditorPanel(effectiveDoc.value, state.value.sceneRemoved)));
/** 平时稿面离窗口顶的距离，量不到时（没有排版）按标题栏加标签条算。 */
const ZEN_LEAD = 84;
let zenLead = ZEN_LEAD;
const zenPage = shallowRef<ZenPageSettings | null>(null);
/** 进出的那一下：网格直接到位，不做收起侧栏的过渡，纸不跟着一路变宽。 */
const zenSwitching = ref(false);
/*
 * 同步：命令改完状态的那一刻，屏幕上还是旧的样子。先量稿面在哪，再把设定交给稿纸，稿纸跟着量正在看的那一行；之后才轮到各处重画。
 */
watch(
    () => [zen.value !== null, zen.value?.marksHidden === true, props.zenPaper ?? "standard", props.zenFocusParagraph === true, props.zenCenterLine === true, props.zenLineChars ?? "preset"] as const,
    ([on, marksHidden, paper, focusParagraph, centerLine, lineChars], previous) => {
        if (on && previous?.[0] !== true) {
            const at = hostEl.value?.querySelector<HTMLElement>(`[data-content-leaf="${CSS.escape(zenEditorPanel(effectiveDoc.value) ?? "")}"] [data-editor-content]`)?.getBoundingClientRect();
            zenLead = at === undefined || at.height === 0 ? ZEN_LEAD : Math.max(0, Math.round(at.top));
        }
        if (on !== (previous?.[0] ?? false)) {
            zenSwitching.value = true;
            surface.value?.settleMotion();
            // 网格把新尺寸写进 DOM 是下一帧的事，再多等一帧才放开。
            requestAnimationFrame(() => requestAnimationFrame(() => (zenSwitching.value = false)));
            void nextTick(keepFocusInManuscript);
        }
        zenPage.value = on ? {paper, chars: lineChars === "preset" ? null : lineChars, setWidth: (patch) => props.setZenPage?.(patch), focusParagraph, centerLine, marksHidden, lead: zenLead} : null;
    },
    {flush: "sync"},
);
/** 进出时按下的那枚按钮随标题栏或顶条一起没了：焦点还给正文，接着就能写。焦点本来就在正文里时不碰。 */
function keepFocusInManuscript(): void {
    const active = document.activeElement;
    if (active === null || active === document.body || active.closest("[data-shell-titlebar], [data-zen-bar-layer], [inert]") !== null) focusManuscript();
}
function focusManuscript(): void {
    run("nbook.editor.focus");
}
const zenDecl = computed(() => activeScene.value?.declaration.zen ?? null);
const KEY_PLATFORM = currentKeyPlatform();
/** 命令的名字加快捷键；命令不在目录里时为 null。可用与否读公开状态，跟着变。 */
function zenCommand(id: string | undefined): ZenBarCommand | null {
    const title = id === undefined ? null : (props.chrome?.commandTitle(id, resolver) ?? null);
    if (id === undefined || title === null) return null;
    const enabled = props.commands.isEnabled(id);
    return {title: withShortcut(title, id), disabled: !(enabled.ok && enabled.value)};
}
function withShortcut(title: string, id: string): string {
    const command = props.commands.get(id);
    const binding = command.ok ? command.value.keybinding : undefined;
    return binding === undefined ? title : `${title} (${formatKeybinding(binding, KEY_PLATFORM)})`;
}
const zenChapter = computed(() => {
    const panel = zenPanel.value;
    const tab = panel === null ? null : editorTabIdOf(effectiveDoc.value.panels[panel]?.active ?? "");
    if (tab === null) return null;
    const drag = editorTabs.value;
    const title = drag?.title?.(tab) ?? null;
    if (title === null) return drag?.ghost(tab)?.label ?? null;
    // 没起名的章，标签上写的就是“第 N 章”。
    return title.detail === null || title.detail === title.label ? title.label : `${title.detail} · ${title.label}`;
});
const zenMeasure = (id: string | undefined): ItemMeasure | null => (id === undefined ? null : (props.chrome?.statusMeasure(id) ?? null));
const zenWords = computed(() => (zen.value === null ? null : zenMeasure(zenDecl.value?.words)));
/** 进来以后每一章从多少字写起：换到别的章再回来，各章的增减都算在“本次”里。 */
const zenBaseline = shallowRef<ReadonlyMap<string, {readonly from: number; readonly to: number}>>(new Map());
watch([() => zen.value !== null, zenWords] as const, ([on, words]) => {
    if (!on) zenBaseline.value = new Map();
    else if (words !== null) zenBaseline.value = new Map(zenBaseline.value).set(words.of, {from: zenBaseline.value.get(words.of)?.from ?? words.count, to: words.count});
}, {immediate: true});
/** 今日还没有记录就是 0；没有统计的窗口不写今日。 */
const zenCounts = computed(() => {
    const today = zenDecl.value?.today;
    return {
        chapter: zenWords.value?.count ?? null,
        session: [...zenBaseline.value.values()].reduce((sum, {from, to}) => sum + to - from, 0),
        today: today === undefined || props.chrome?.statusEntries(resolver).some((entry) => entry.id === today) !== true ? null : (zenMeasure(today)?.count ?? 0),
    };
});
/** 顶条里的场景动作只留“开合一个视图”的：进出禅模式另有退出。 */
const zenActions = computed(() => {
    const kept = new Set(sceneActionDecls.value.filter((action) => action.command.id === TOGGLE_SCENE_VIEW_COMMAND).map((action) => action.id));
    return sceneActions.value.filter((action) => kept.has(action.id));
});
/** 目录抽屉放的视图：场景左岛的第一个。 */
const zenDirectoryView = computed(() => {
    const view = zen.value === null ? null : (activeScene.value?.declaration.sidebarTabs?.[0] ?? null);
    return view !== null && catalog.value.has(view) ? view : null;
});
const zenDirectoryBody = shallowRef<HTMLElement | null>(null);
const zenDirectorySlots = shallowRef<PanelHeadSlots | null>(null);
function setZenDirectory(open: boolean): void {
    const within = document.activeElement?.closest("[data-zen-directory]") != null;
    props.scenes?.actions.setZenDirectory(open);
    if (!open && within) focusManuscript();
}
/** 指针停在窗口左缘这么宽的一条里：拉出目录。顶上让给顶条。 */
const ZEN_EDGE = {width: 14, top: 56};
/** 指针离开过左缘才再拉一次：按 Escape 收掉目录时指针往往还停在那里，手一抖又出来就收不掉了。 */
let edgeArmed = true;
function onZenPointerMove(event: PointerEvent): void {
    if (event.clientX >= ZEN_EDGE.width) edgeArmed = true;
    else if (edgeArmed && event.buttons === 0 && event.pointerType !== "touch" && event.clientX < ZEN_EDGE.width && event.clientY >= ZEN_EDGE.top && zen.value?.directory === false) {
        edgeArmed = false;
        setZenDirectory(true);
    }
}
/** 按在抽屉外面就收目录：点正文是要接着写。弹层画在页面根上，不算外面。 */
function onZenPointerDown(event: PointerEvent): void {
    if (zen.value?.directory !== true || !(event.target instanceof Element)) return;
    if (event.target.closest("[data-zen-directory], [data-zen-bar-layer], [data-dismissable-layer], [role='menu'], [role='dialog']") === null) setZenDirectory(false);
}
/** Escape 按下的那一刻有没有浮层开着：浮层自己的监听先跑，轮到这里时它可能已经关了。 */
let layerAtEscape = false;
function onZenKeyCapture(event: KeyboardEvent): void {
    if (event.key === "Escape") layerAtEscape = document.querySelector("[data-dismissable-layer], [data-anchored-popover], [role='menu'], [role='dialog'][aria-modal='true']") !== null;
}
/**
 * 别处处理过这次 Escape。正文与对话输入框里的不看 `defaultPrevented`：ProseMirror 对每个 Escape 都 `preventDefault`，有没有人处理都一样；
 * 里面真正处理它的（查找条、斜杠菜单）会停住冒泡，或者正开着浮层。
 */
const escapeTaken = (event: KeyboardEvent): boolean => layerAtEscape || (event.defaultPrevented && !(event.target instanceof Element && event.target.closest(".ProseMirror, [data-editor-prose]") !== null));
/** Escape 一次收一层：先是更里层的东西（查找条、弹层、选中菜单自己处理），再目录、剧情、写作助手，最后才退出。 */
function onZenKeyDown(event: KeyboardEvent): void {
    const now = zen.value;
    if (now === null || event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.repeat || escapeTaken(event)) return;
    event.preventDefault();
    if (now.directory) setZenDirectory(false);
    else if (sceneFloats.value.some(({from}) => from === null)) {
        closeSceneView();
        focusManuscript();
    } else if (companionShown.value && now.companion) {
        props.scenes?.actions.setCompanionMode("collapsed");
        focusManuscript();
    } else run(TOGGLE_ZEN_COMMAND);
}
/** 平时在写作助手浮窗里按 Escape 收成胶囊，焦点回稿面；禅模式里由上面那一个按层收。输入框自己用掉的（收候选、停下回复）停住冒泡或 `preventDefault`。 */
function onCompanionEscape(event: KeyboardEvent): void {
    if (zen.value !== null || companionMode.value !== "float" || event.isComposing || event.keyCode === 229 || event.repeat || escapeTaken(event)) return;
    event.preventDefault();
    props.scenes?.actions.setCompanionMode("collapsed");
    focusManuscript();
}
watch(() => zen.value !== null, (on) => {
    const toggle = on ? "addEventListener" : "removeEventListener";
    window[toggle]("pointermove", onZenPointerMove as EventListener, {passive: true});
    window[toggle]("pointerdown", onZenPointerDown as EventListener, true);
    window[toggle]("keydown", onZenKeyCapture as EventListener, true);
    window[toggle]("keydown", onZenKeyDown as EventListener);
});
onBeforeUnmount(() => {
    window.removeEventListener("pointermove", onZenPointerMove);
    window.removeEventListener("pointerdown", onZenPointerDown, true);
    window.removeEventListener("keydown", onZenKeyCapture, true);
    window.removeEventListener("keydown", onZenKeyDown);
});
/** 浮窗离窗口顶多远：平时是标题栏，禅模式里是顶条下面。 */
const floatTopInset = computed(() => (zen.value === null ? SHELL_TITLEBAR_HEIGHT : 46));

/** 内容层里的视图送去哪个外面的空位：只有禅模式的目录抽屉；不是时为 null，留在自己的面板里。 */
const outletOf = (viewId: string | null): HTMLElement | null => (viewId !== null && zenDirectoryView.value === viewId ? zenDirectoryBody.value : null);

/** 场景的标签条只列属于它的标签；没有场景的宿主全都列。 */
const editorTabShown = (tabId: string): boolean => props.sceneTabs?.shown(editorTabKey(tabId)) ?? true;

function collapseSceneSidebar(): void {
    run(SET_PART_HIDDEN_COMMAND, {part: "sidebar", hidden: true});
    void nextTick(() => void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const active = root.ownerDocument.activeElement;
        if (active !== null && active !== root.ownerDocument.body && active.closest("[inert]") === null && active.isConnected) return;
        root.querySelector<HTMLElement>("[data-scene-sidebar-expand]")?.focus({preventScroll: true});
    }));
}

function expandSceneSidebar(): void {
    run(SET_PART_HIDDEN_COMMAND, {part: "sidebar", hidden: false});
    void nextTick(() => void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const active = root.ownerDocument.activeElement;
        if (active !== null && active !== root.ownerDocument.body && active.closest("[inert]") === null && active.isConnected) return;
        root.querySelector<HTMLElement>(`[data-panel-action="${CSS.escape(SCENE_SIDEBAR_COLLAPSE_ACTION)}"]`)?.focus({preventScroll: true});
    }));
}

function editorLeadingAction(panelId: string): PanelFrameControl | null {
    if (!editorStripExpandActive.value || panelId !== firstMainEditorPanel.value) return null;
    return {
        id: SCENE_SIDEBAR_EXPAND_ACTION,
        icon: "i-lucide-panel-left-open",
        label: message("titlebar.expandSidebar"),
        run: expandSceneSidebar,
    };
}

function run(id: string, args: Record<string, unknown> = {}): void {
    const returning = id === TOGGLE_PANEL_MAXIMIZED_COMMAND && state.value.overlayPanel !== null && state.value.overlayPanel === args.panelId;
    void props.commands.execute(id, args, {source: "user"}).then((result) => {
        if (returning && result.ok) void nextTick(() => run("nbook.editor.focus"));
    });
}

// 文件树与剧情里的导航都走编辑器命令：用户打开成功后让出临时展示的面板（docs/specs/ui/workbench-layout.md 输出 10）。
onBeforeUnmount(props.commands.onDidExecute((event) => {
    const panel = state.value.overlayPanel;
    if (panel !== null && event.invocation.source === "user" && event.result.ok && (event.id === "nbook.editor.open" || event.id === "nbook.editor.open-page")) props.layout.actions.toggleMaximized(panel);
}));

// ── 编辑器 ────────────────────────────────────────────────────────────────

const editorArea = computed(() => {
    const provider = props.editorArea?.current.value ?? null;
    return provider === null ? null : {id: provider.id, ...mountEditorArea(provider, resolver)};
});

/** 区级组件挂上时交出来（`EditorAreaHostProps`）；还没交时编辑器标签不起拖。 */
const editorTabs = shallowRef<EditorTabDrag | null>(null);
function attachEditorDrag(next: EditorTabDrag | null): void {
    editorTabs.value = next;
    props.layout.actions.acceptEditorDrag(next);
}

const rightEdge: RightEdge = {taken: computed(() => props.scenes?.state.rightEdgeTaken === true), yield: () => props.scenes?.actions.yieldRightEdge()};

/** 每块编辑组一份：别的面板最大化时盖住它，对提供者就是不可见。 */
const editorContexts = new Map<string, EditorAreaContext>();
function editorContextOf(panelId: string): EditorAreaContext {
    let context = editorContexts.get(panelId);
    if (context === undefined) {
        // 浮动窗盖在最大化的面板上面，不算被盖住。
        context = {visible: computed(() => state.value.maximized === null || state.value.maximized === panelId || isFloating(doc.value, panelId)), focus: computed(() => focusEditor.value || stagePanel.value === panelId), rightEdge, zen: zenPage};
        editorContexts.set(panelId, context);
    }
    return context;
}

// ── 视图 ──────────────────────────────────────────────────────────────────

const visibleViews = computed(() => {
    const views = new Set([...state.value.visibleTabs].flatMap((key) => viewIdOf(key) ?? []));
    if (zen.value?.directory === true && zenDirectoryView.value !== null) views.add(zenDirectoryView.value);
    return views;
});
const placedViews = computed(() => new Set(Object.values(effectiveDoc.value.panels).flatMap((panel) => panel.tabs.flatMap((tab) => (tab.kind === "view" ? [tab.viewId] : [])))));
const panelOfView = (viewId: string): string | null => findTab(effectiveDoc.value, viewKey(viewId))?.panel ?? null;
/** 隐藏或拖到零的区域此刻显示的那一节、且它的视图声明了视图段（views.md 输出 21 的“借用”）：不可见也加载、挂上（停放着），侧轨一启动就有它的视图段。按已提交的文档算；声明从注册表同步读，不加载视图。 */
const standbyViewIds = computed(() => standbyViews(effectiveDoc.value, (viewId) => props.views.railOf?.(viewId) != null, (viewId) => props.views.railOf?.(viewId)?.persistent === true, (viewId) => props.views.headsCollapsed?.(viewId) === true));

/**
 * 叠在主视图里、能拿出来的几面：主视图一打开就备好。拿起来那一帧浮窗里就要有同一张卡，现去加载的话头几帧是一扇空窗。
 * 只是加载好组件，没拿出来不挂。
 */
const liftableViews = computed<ReadonlySet<string>>(() => new Set(scenePieceList.value.filter(({from, form}) => from !== null && form === "stacked").map(({viewId}) => viewId)));

const instances = useViewInstances({
    source: props.views,
    visible: () => visibleViews.value,
    standby: () => new Set([...standbyViewIds.value, ...liftableViews.value]),
    placed: () => new Set([...placedViews.value, ...liftableViews.value]),
    location: (viewId) => {
        const panel = panelOfView(viewId);
        return panel === null ? null : regionOf(effectiveDoc.value, panel);
    },
    requestRail: (viewId, expanded) => requestViewRail(viewId, expanded),
    // 主舞台的场景（Agent 景）里，右栏的视图就是舞台本身。
    stage: (viewId) => {
        if (stageScene.value === null) return false;
        const panel = panelOfView(viewId);
        return panel !== null && regionOf(effectiveDoc.value, panel) === "auxiliarybar";
    },
});

// ── 视图段（docs/specs/workbench/views.md 输出 21，docs/specs/ui/workbench-layout.md 输出 50）─────────────────

/** store 按它判当前容器有没有视图段：声明了、交付着、实例没有加载失败或渲染出错（失败时展开出来是一栏空白）。 */
props.layout.actions.acceptRailBounds((viewId) => {
    const status = instances.instances.get(viewId)?.status;
    return status === "render-failed" || status === "load-failed" ? null : props.views.railOf?.(viewId) ?? null;
});

/** 视图段此刻借给谁：右栏当前容器恰有一节、是这个视图（`state.rail`）。 */
const railOwner = computed(() => state.value.rail?.viewId ?? null);

/** 这个视图此刻在哪扇单标签浮动窗里画视图段（输出 51）；不在为 null。 */
function floatRailOfView(viewId: string): FloatRailState | null {
    for (const float of state.value.floatRails.values()) if (float.viewId === viewId) return float;
    return null;
}

/** 右栏此刻显示第一层区域切换栏（输出 50 的“右栏的顶头”）：IDE 布局且右栏有 ≥2 个容器；单容器时自动隐藏第一层。 */
const headerShown = computed(() => props.layout.actions.projectionOptions().regionStrip?.("auxiliarybar") != null);
/** IDE 模式没有右侧竖排侧轨：无论右栏是单视图极简态还是多视图两层态，对话视图的联系人名单都经其面板头标题按钮下方的浮层呈现。 */
const ideRosterMode = computed(() => props.layout.actions.projectionOptions().rail?.("auxiliarybar") == null && workbenchMode.value !== "scene");
const rosterOpen = ref(false);
const rosterHead = ref<HTMLElement | null>(null);
const rosterMain = ref<HTMLElement | null>(null);
const rosterFoot = ref<HTMLElement | null>(null);
const rosterElements = shallowRef<{readonly head: HTMLElement; readonly main: HTMLElement; readonly foot: HTMLElement} | null>(null);
const ROSTER_WIDTH = 340;
const rosterAnchor = computed<HTMLElement | null>(() => {
    const owner = railOwner.value;
    if (!ideRosterMode.value || owner === null) return null;
    const panelId = panelOfView(owner);
    if (panelId === null || isFloating(doc.value, panelId) || !isPanelShown(effectiveDoc.value, panelId)) return null;
    return panelHeadSlots.get(panelId)?.handle ?? null;
});
watch([rosterHead, rosterMain, rosterFoot], ([head, main, foot]) => {
    const elements = head !== null && main !== null && foot !== null ? {head, main, foot} : null;
    rosterElements.value = elements;
    // 名单由视图随后送入浮层，打开后若焦点落在浮层框上则自动聚焦搜索框。
    if (elements !== null) void nextTick(() => nextTick(() => {
        if (document.activeElement?.closest("[data-auxiliary-roster]") != null && !elements.head.contains(document.activeElement)) {
            elements.head.querySelector("input")?.focus({preventScroll: true});
        }
    }));
}, {flush: "post"});

/** 视图的 `request`：只有此刻借着视图段的那个视图能请求（右轨的，或它单独所在的浮动窗的），别的（换了容器、换了位置）是 `revoked`。 */
function requestViewRail(viewId: string, expanded: boolean): ViewRailRequestResult {
    const floating = floatRailOfView(viewId);
    if (floating !== null) {
        const result = props.layout.actions.requestFloatRailExpanded(floating.panel, expanded);
        return result.ok ? result.result : "revoked";
    }
    const rail = state.value.rail;
    if (rail === null || rail.viewId !== viewId) return "revoked";
    if (ideRosterMode.value) {
        // 名单盖在对话上，先回到对话再打开。
        if (expanded && rail.guestContainer !== undefined) selectRegionEntry("auxiliarybar", rail.guestContainer);
        rosterOpen.value = expanded;
        return "done";
    }
    // 借着常驻视图段（输出 50）：收起已经是收着的。
    if (rail.guestContainer !== undefined) {
        if (!expanded) return "done";
        // 右轨只在主舞台场景里有：回到消息视图只改场景的临时状态。
        if (stageScene.value === null) return "revoked";
        props.scenes?.actions.setAgentRailCollapsed(false);
        props.scenes?.actions.showStageContainer(stageScene.value.id, null);
        return state.value.rail?.expanded === true ? "done" : "too-narrow";
    }
    if (props.scenes !== undefined && stageScene.value !== null) {
        props.scenes.actions.setAgentRailCollapsed(!expanded);
    }
    const result = props.layout.actions.requestRailExpanded(rail.container, expanded);
    return result.ok ? result.result : "revoked";
}

/** 右轨在右栏的哪一边：平时在右边，右栏是主舞台时排到左边（输出 50 的“在前侧”）。 */
const railSide = computed(() => props.layout.actions.renderedPresentation().rails[0]?.side ?? "end");
/** 右轨交来的视图段位置。 */
const railElements = shallowRef<{readonly main: HTMLElement; readonly foot: HTMLElement; readonly head: HTMLElement | null} | null>(null);
function setRailElements(main: HTMLElement | null, foot: HTMLElement | null, head: HTMLElement | null = null): void {
    railElements.value = main === null || foot === null ? null : {main, foot, head};
}

/**
 * 分发借用（views.md 输出 21 的“借用”）：同面板头的做法，按已提交的文档汇总、在同一次 flush 里分给每个声明了视图段的实例：借着右轨的那个拿到右轨的位置，
 * 单独在一扇浮动窗里的拿到 `window`（视图画在窗的右边缘，宽是此刻生效的视图段宽，输出 51），各带生效的展开状态；别的都是 `none`。
 * 右轨拆掉时先在这里把位置收回（元素交 null），视图的 `Teleport` 不会往已拆掉的元素里送。
 */
watchEffect(() => {
    const owner = railOwner.value;
    const elements = railElements.value;
    const expanded = state.value.rail?.expanded === true;
    for (const viewId of instances.instances.keys()) {
        const control = instances.railOf(viewId);
        if (control === null) continue;
        const floating = floatRailOfView(viewId);
        if (floating !== null) {
            control.setPlacement({kind: "window", width: floating.width, tooNarrow: floating.tooNarrow});
            control.setExpanded(floating.expanded);
            continue;
        }
        if (ideRosterMode.value) {
            // 浮层淡出完才收回位置，名单不在淡出前先空掉。
            const roster = viewId === owner ? rosterElements.value : null;
            control.setPlacement(roster === null ? {kind: "none"} : {kind: "rail", main: roster.main, foot: roster.foot, head: roster.head, guest: false, side: "end", width: ROSTER_WIDTH, tooNarrow: false, overlay: true});
            control.setExpanded(roster !== null);
            continue;
        }
        const borrowing = viewId === owner && elements !== null && railSegment.value !== null;
        const rail = state.value.rail;
        control.setPlacement(borrowing && rail !== null ? {kind: "rail", main: elements.main, foot: elements.foot, head: rail.expanded ? elements.head : null, guest: rail.guestContainer !== undefined, side: railSide.value, width: rail.width, tooNarrow: rail.tooNarrow} : {kind: "none"});
        // 没有地方时展开状态不动：从浮动窗归位的中途（窗拆了、右轨的元素下一次渲染才挂上）有一刻是 none，翻成 false 的话展开的列表卸掉又重建，焦点跟着丢（views 输出 21）。
        if (borrowing) control.setExpanded(expanded);
    }
});

/** 右轨的视图段（侧轨组件的 `segment`）：当前容器有视图段时才有。 */
const railSegment = computed((): ToolStripSegment | null => {
    const rail = state.value.rail;
    if (rail === null || rail.bounds === null || rail.viewId === null) return null;
    const status = instances.instances.get(rail.viewId)?.status;
    return {
        viewId: rail.viewId,
        guest: rail.guestContainer !== undefined,
        expanded: rail.expanded,
        loading: status === "loading",
        width: rail.expanded ? rail.width : rail.requested,
        // 手柄触界即停在预算给得出的地方（`limit`）：拖过去的那段落账就是意图比呈现宽（输出 50 的“轨宽手柄”）。
        bounds: {minimum: rail.bounds.minimum, maximum: Math.max(rail.bounds.minimum, Math.min(rail.bounds.maximum, rail.limit ?? rail.bounds.maximum)), width: rail.bounds.width},
        revision: layoutStructureKey(doc.value),
        handleDisabled: state.value.maximized !== null,
        labels: {handle: message("shell.rail.handle")},
    };
});

/**
 * 浮动窗里展开的视图段的轨宽手柄（输出 51），按窗记：窗是单标签视图窗、视图段展开着时才有。算一次给模板的 `v-if` 与 `v-bind` 共用，
 * 拖轨宽时外壳每帧重渲染，手柄的 props 只在这些值变了才换。
 */
const floatRailHandles = computed(() => {
    const handles = new Map<string, {readonly width: number; readonly bounds: {readonly minimum: number; readonly maximum: number; readonly width: number}; readonly revision: string; readonly label: string}>();
    const revision = layoutStructureKey(doc.value);
    for (const [panel, rail] of state.value.floatRails) {
        const bounds = props.layout.actions.floatRailHandle(panel);
        if (bounds !== null) handles.set(panel, {width: rail.width, bounds, revision, label: message("shell.rail.handle")});
    }
    return handles;
});

function commitRailWidth(width: number): void {
    const rail = state.value.rail;
    if (rail !== null) props.layout.actions.commitRailWidth(rail.container, width);
}

function layoutOfView(viewId: string): "scroll" | "fill" {
    return catalog.value.get(viewId)?.layout ?? "scroll";
}

/**
 * 内容层里一个标签该画的视图外框（`WorkbenchViewFrame` 的属性与事件）。编辑器标签、声明不在的视图、还没建实例的视图
 * 都没有外框，返回 null：前两种由模板单独成支，最后一种什么也不画，等实例建好再画。
 */
function viewFrameOf(contentKey: string) {
    const viewId = viewIdOf(contentKey);
    const instance = viewId === null ? undefined : instances.instances.get(viewId);
    if (viewId === null || instance === undefined || !catalog.value.has(viewId)) return null;
    return {
        props: {viewId, layout: layoutOfView(viewId), delivery: props.views.delivery(viewId), status: instance.status, error: instance.error, component: instance.component, context: instances.contextOf(viewId), generation: instance.generation, busy: instance.busy},
        on: {
            retryEntry: () => instances.retryEntry(viewId),
            reload: () => instances.reload(viewId),
            retryRender: () => instances.retryRender(viewId),
            renderError: (generation: number, reason: string) => instances.renderError(viewId, generation, reason),
        },
    };
}

const instanceOf = (viewId: string): ViewInstanceRef | null => {
    const generation = instances.generations.value.get(viewId);
    return generation === undefined ? null : {viewId, generation};
};

/** 面板头里除了动作之外要留多宽：一个截断的标签、其余只留图标（标签带的第二档），加框架按钮与内边距。动作透明时也占位（hover-actions.css），不让出来标签带就只剩“更多”。 */
const TAB_TRUNCATED_PX = 96;
const TAB_ICON_PX = 28;
const FRAME_BUTTON_PX = 26;
const HEAD_PADDING_PX = 20;
// 面板与分节的事实按呈现文档读：场景借进来的分节（`scene-projection.ts`）不在底层文档里。
const titleOnlyPanelIds = computed(() => titleOnlyPanels(effectiveDoc.value));
/**
 * 此刻画出来的投影里并进入口条的分节（输出 47）：它是区域唯一的分节，按已提交的文档也收不成标题行；实时布局拖动的预览里并进来的那一节
 * 在已提交的文档里可能还有兄弟，所以展开标记另外按这个排除，头上的几处（标记、点标题、留宽、可访问描述）都经 `foldOf`。
 */
const mergedNow = computed(() => mergedSections(props.layout.actions.renderedPresentation()));
/** 并进入口条的那一节在哪个区域。 */
const mergedRegionOf = (panelId: string): PanelName | null => props.layout.actions.renderedPresentation().strips.find((strip) => strip.merged === panelId)?.region ?? null;
/**
 * 横向分支里收起就是零宽，和隐藏重复，无名面板还找不回来：只有上下排的面板有收起按钮（输出 20）。
 * 带容器的区域里再问库：底部面板的分节、区域此刻唯一显示的分节收不成标题行（输出 11），也没有按钮。和 `setPanelCollapsed` 拒绝的是同一个判定。
 */
const collapsibleIn = (source: LayoutDoc, panelId: string): boolean => findTreeNode(source.tree.root, panelId)?.parent?.orientation === "vertical" && sectionCollapseBlock(source, panelId) === null;
/**
 * 面板头的展开标记（输出 20）：只写标题的头（标记画在标题按钮里）、能收成标题行、没有被最大化（最大化着点标题只激活，还原靠还原按钮）。
 * 按已提交的文档算，和 `titleOnlyPanels` 一样：拖动中预览里这一列只剩一节时标记不跟着消失，标题不横跳。
 * 每块头的模板与点击都要问好几次，`collapsibleIn` 要在树里找节点，所以一份文档只算一次。
 */
const folds = computed<ReadonlyMap<string, {readonly collapsed: boolean}>>(() => {
    const current = effectiveDoc.value;
    const removed = state.value.sceneRemoved;
    return new Map([...titleOnlyPanelIds.value].flatMap((panelId) => {
        if (!collapsibleIn(current, panelId) || state.value.maximized === panelId || mergedNow.value.has(panelId)) return [];
        // 场景自己管的几块没有收成标题行这种摆法：收了会记进 IDE 布局。
        if (pieceIn(current, panelId) !== null) return [];
        // 场景过滤后该区域当前容器只剩这一个可见分节（如写作景里的文件树）：不画折叠箭头，作为干净的单区地标标题。
        const region = regionOf(current, panelId);
        const container = current.panels[panelId]?.container;
        if (region !== null && container !== undefined && removed.size > 0) {
            const remaining = regionSections(current, region).filter((section) => section.container === container && !removed.has(section.panel));
            if (remaining.length <= 1) return [];
        }
        return [[panelId, {collapsed: isSectionCollapsed(current, panelId)}] as const];
    }));
});
const foldOf = (panelId: string): {readonly collapsed: boolean} | null => folds.value.get(panelId) ?? null;
/** 展开标记占的宽度：标题按钮里标记前的 9px、标记 14px、标记与标题之间 5px（WorkbenchPanelHead 的样式）；接管标题区时单独的按钮是 24px 加间距，比这个窄。 */
const FOLD_MARK_PX = 28;
/** 头自己要留的宽：截断的标题、别的标签的图标、框架按钮、内边距与展开标记；入口条交给它的 `head-min-width` 就是这个数。 */
function headOwnReserve(panelId: string): number {
    const panel = renderedDoc.value.panels[panelId];
    // 浮动窗只有“回到停靠”；树里是浮动、最大化（收起不是按钮了，是标题前的标记）。
    const frames = isFloating(renderedDoc.value, panelId) ? 1 : 2;
    const others = titleOnlyPanelIds.value.has(panelId) ? 0 : Math.max(0, (panel?.tabs.length ?? 1) - 1);
    // 底部面板并成一行时头不写标题（标题在入口上，输出 47），不给截断的标题留宽。
    const title = mergedRegionOf(panelId) === "panel" ? 0 : TAB_TRUNCATED_PX;
    return title + TAB_ICON_PX * others + FRAME_BUTTON_PX * frames + HEAD_PADDING_PX + (foldOf(panelId) === null ? 0 : FOLD_MARK_PX);
}

/** 视图动作的预算要扣掉的宽（`buttonBudget`）：头自己留的，并进入口条时再加上入口占的。 */
function headReserved(panelId: string): number {
    const region = mergedRegionOf(panelId);
    return headOwnReserve(panelId) + (region === null ? 0 : stripEntriesReserve(region));
}

/**
 * 并进底部面板的入口条时入口占的宽：每个入口一份，加“更多”。标题入口宽度各不相同，按一个短标题估。
 * 按全部入口算，宁可多扣：少扣时视图动作按钮多画出来、被入口条裁掉，多扣时只是早一点收进“⋯”。
 */
const STRIP_ICON_ENTRY_PX = 26;
const STRIP_TITLE_ENTRY_PX = 72;
function stripEntriesReserve(region: PanelName): number {
    const count = regionEntries(renderedDoc.value, region, catalog.value, state.value.containers).length;
    return count * STRIP_TITLE_ENTRY_PX + STRIP_ICON_ENTRY_PX;
}

/**
 * 入口条叶最近一次不为零的布局宽：区域隐藏、拖到零的那段过渡里它的宽是 0，接管标题区与否照显示着的时候判，头不在收起过程中换画法。
 * 只是缓存，不是响应式状态：读它的地方同时读了 `presented`，宽一变照样重算。
 */
const stripWidths = new Map<PanelName, number>();
function stripWidthOf(region: PanelName): number | null {
    const width = state.value.presented[regionStripLeafId(region)]?.width ?? null;
    if (width !== null && width > 0) {
        stripWidths.set(region, width);
        return width;
    }
    return stripWidths.get(region) ?? width;
}

/** 视图的标题动作（docs/specs/workbench/views.md 输出 10、11）；Lab 里没有命令服务（没有 chrome）时没有。 */
function viewActionsOf(viewId: string, panelId: string): TitleActionsModel {
    // 和头接管标题区按同一个宽（`headWidthOf`）：区域收起的那段过渡里两边都按显示着的时候算，动作不先收进“⋯”。
    const budget = buttonBudget(headWidthOf(panelId), headReserved(panelId), Number.POSITIVE_INFINITY);
    return props.chrome?.viewActions(viewId, catalog.value.get(viewId)?.actions ?? [], resolver, instanceOf(viewId), budget) ?? NO_TITLE_ACTIONS;
}

/**
 * 视图所在面板与容器、交付状态与实例代际任一变化，已打开的菜单就关闭（输出 23）。容器要单独记：只有一个标签的分节换容器时是同一块面板移动，面板 id 不变（输出 27）。
 */
const viewIdentity = (viewId: string): string => `${viewId}|${panelOfView(viewId) ?? ""}|${viewSection(doc.value, viewId)?.container ?? ""}|${props.views.delivery(viewId).kind}|${String(instances.generations.value.get(viewId) ?? 0)}`;

function runViewAction(viewId: string, key: string): void {
    props.chrome?.runViewAction(viewId, catalog.value.get(viewId)?.actions ?? [], key, instanceOf(viewId));
}

// ── 面板头 ────────────────────────────────────────────────────────────────

function tabsIn(source: LayoutDoc, panelId: string): PanelHeadTab[] {
    return (source.panels[panelId]?.tabs ?? []).map((tab) => {
        const declaration = tab.kind === "view" ? catalog.value.get(tab.viewId) : undefined;
        // 声明消失的视图没有标题：标签写它的 id，占位写原因（输出 4）。
        return {id: tabKey(tab), label: declaration === undefined ? (viewIdOf(tabKey(tab)) ?? tabKey(tab)) : text(declaration.title), icon: declaration?.icon ?? "i-lucide-circle-help"};
    });
}

/** 面板头的标签在标题后接视图给的文字与计数（views 输出 17）；活动栏的入口不接，所以只在这里加。 */
const headTabs = (panelId: string): PanelHeadTab[] => tabsIn(renderedDoc.value, panelId).map((tab) => {
    const viewId = viewIdOf(tab.id);
    if (viewId === null) return tab;
    const suffix = props.views.titleSuffix?.(viewId) ?? null;
    const count = props.views.badge?.(viewId) ?? null;
    if (suffix === null && count === null) return tab;
    return {...tab, label: `${tab.label}${suffix === null ? "" : text(suffix)}${count === null ? "" : ` ${String(count)}`}`};
});

const DOCK_ICON = "i-lucide-panel-top";

/** 浮动的编辑组的框架按钮：编辑组的头是编辑器画的，只能交给它。 */
function editorFrameActions(panelId: string): ReadonlyArray<PanelFrameControl> {
    return isFloating(renderedDoc.value, panelId) ? [{id: DOCK_COMMAND, icon: DOCK_ICON, label: message("commands.nbook.view.dock.title"), run: () => run(DOCK_COMMAND, {panelId})}] : [];
}

/**
 * 框架按钮（输出 20）：可用性问命令系统；先读布局状态，让按钮随它重新求值（命令系统的可用性变化不通知）。
 * 没有“隐藏”：能隐藏的是区域，记在锚上，锚没有头；画头的工具面板是分节或浮动窗。
 */
function frameActionsOf(panelId: string): PanelFrameAction[] {
    const panel = renderedDoc.value.panels[panelId];
    void [state.value.ready, state.value.maximized];
    const describe = (id: string, icon: string, title: WorkbenchTextKey, pressed?: boolean): PanelFrameAction => {
        const enabled = props.commands.isEnabled(id);
        return {id, icon, label: message(title), disabled: !(enabled.ok && enabled.value), ...(enabled.ok ? {} : {reason: resolver.t(enabled.reason)}), ...(pressed === undefined ? {} : {pressed})};
    };
    if (isFloating(renderedDoc.value, panelId)) return [describe(DOCK_COMMAND, DOCK_ICON, "commands.nbook.view.dock.title")];
    if (state.value.overlayPanel === panelId) return [describe(TOGGLE_PANEL_MAXIMIZED_COMMAND, "i-lucide-arrow-left", "shell.returnToEditor", true)];
    // 场景模式的底部面板不提供“最大化”与“浮动”按钮：最大化会盖住目录与稿纸且不跨模式共享，浮动会把视图从 IDE 面板里摘走。
    if (workbenchMode.value === "scene" && regionOf(renderedDoc.value, panelId) === "panel") return [];
    const viewId = viewIdOf(panel?.active ?? "");
    const floatable = viewId !== null && catalog.value.get(viewId)?.floatable !== false && catalog.value.get(viewId)?.movable !== false;
    return [
        ...(floatable ? [describe(FLOAT_COMMAND, "i-lucide-picture-in-picture-2", "commands.nbook.view.float.title")] : []),
        describe(TOGGLE_PANEL_MAXIMIZED_COMMAND, "i-lucide-maximize-2", "commands.nbook.view.toggle-panel-maximized.title", state.value.maximized === panelId),
    ];
}

/** 场景自己管的一块：头里是换摆法与“关闭”（分出来的一面是“叠回去”），一直显示。浮动、最大化是 IDE 布局的事，在这里会改到另一个模式的布局。 */
const sceneSideActions = ({from, form, dockable}: ScenePiece): PanelFrameAction[] => [
    ...(form === "island"
        ? [{id: TOGGLE_SCENE_VIEW_FLOAT_COMMAND, icon: "i-lucide-picture-in-picture-2", label: message("shell.sceneFloat.float"), disabled: false}]
        : sceneDockable.value && dockable
            ? [{id: TOGGLE_SCENE_VIEW_FLOAT_COMMAND, icon: "i-lucide-panel-right", label: message("shell.sceneFloat.dock"), disabled: false}]
            : []),
    {id: TOGGLE_SCENE_VIEW_COMMAND, icon: from === null ? "i-lucide-x" : "i-lucide-arrow-right-to-line", label: message(from === null ? "shell.sceneFloat.close" : "shell.sceneFloat.stack"), disabled: false},
];

/** 面板头的动作区是活动视图的；没有动作的面板不在表里。 */
const headActions = computed(() => new Map(Object.entries(effectiveDoc.value.panels).flatMap(([panelId, panel]) => {
    const viewId = viewIdOf(panel.active ?? "");
    if (viewId === null) return [];
    const model = viewActionsOf(viewId, panelId);
    return model.buttons.length > 0 || model.menu.length > 0 ? [[panelId, {viewId, model}] as const] : [];
})));

// ── 视图的标题区（docs/specs/workbench/views.md 输出 19） ─────────────────────

/**
 * 只写标题、活动视图申请了标题区、已就绪且此刻要接管（`claim`）的面板：活动视图与它这一代的标题区。点标题、分发位置、面板头的画法都经这里，
 * 视图交还标题区时三处一起回到普通画法。
 */
function headOfPanel(panelId: string) {
    // 自绘头时没有面板头，也就没有标题区可接管（输出 19 的“自绘头”与接管标题区互斥），视图写的 `claim` 不起作用。
    if (!titleOnlyPanelIds.value.has(panelId) || ownHeadBands.value.has(panelId)) return null;
    const viewId = viewIdOf(renderedDoc.value.panels[panelId]?.active ?? "");
    const control = viewId === null ? null : instances.headOf(viewId);
    return viewId === null || control === null || !control.head.claim.value ? null : {viewId, control};
}

/**
 * 视图接管标题区的最小宽度（views.md 输出 19）：头里留给视图的那一段（头的宽减去框架按钮；并进入口条时再减去入口）窄于它时不接管，头回到普通画法、视图在自己的内容里画头。
 * 只看布局给的宽度，不看视图送进来的内容，所以不会自己来回翻。按对话视图两侧列的实际宽度定；有第二个接管标题区的视图时改成视图声明。
 */
const VIEW_HEAD_MIN_PX = 220;
/** 标题靠左与只交出右端的头（`ViewHeadAlign` 的 `"start"`、`"end"`）只要放得下短标题加一两枚按钮：更窄时视图自己把按钮收进“⋯”。侧栏最窄 200 时照样接管。 */
const VIEW_HEAD_START_MIN_PX = 140;
/**
 * 面板最近一次不为零的布局宽：区域隐藏、拖到零的那段过渡里它的宽是 0，接管与否照显示着的时候判，头不在收起过程中换画法（同 `stripWidthOf`）。
 * 浮动窗不在呈现尺寸里，按记录的矩形：不读画出来的那份，缩放时它每帧变，所有面板头都要跟着重算。只是缓存，读它的地方同时读了 `presented`；
 * 文档里没有了的面板（编辑组每次拆分都是新 id）跟着删掉。
 */
const panelWidths = new Map<string, number>();
watch(() => doc.value.panels, (panels) => {
    for (const id of panelWidths.keys()) if (panels[id] === undefined) panelWidths.delete(id);
});
function headWidthOf(panelId: string): number | null {
    const float = effectiveDoc.value.floats.find((candidate) => candidate.panel === panelId);
    if (float !== undefined) return float.rect.width;
    const width = state.value.presented[panelId]?.width ?? null;
    if (width !== null && width > 0) {
        panelWidths.set(panelId, width);
        return width;
    }
    return panelWidths.get(panelId) ?? width;
}
function panelViewHead(panelId: string): PanelViewHead | null {
    const found = headOfPanel(panelId);
    if (found === null) return null;
    const region = mergedRegionOf(panelId);
    const key = `${found.viewId}:${String(instances.generations.value.get(found.viewId) ?? 0)}`;
    const room = region === null ? headWidthOf(panelId) : stripWidthOf(region) === null ? null : (stripWidthOf(region) as number) - stripEntriesReserve(region);
    const align = found.control.align === true ? null : found.control.align;
    // 标题靠左与只交出右端的头，框架按钮浮在空当里、放不下就不画（WorkbenchPanelHead 的 `frameFits`），不用给它们留宽；场景左岛的“收起”常驻，要留。
    const frame = align === null ? FRAME_BUTTON_PX * 2 : isSceneSidebarTop(panelId) ? FRAME_BUTTON_PX : 0;
    if (room !== null && room - frame - HEAD_PADDING_PX < (align !== null ? VIEW_HEAD_START_MIN_PX : VIEW_HEAD_MIN_PX)) return null;
    return {key, popup: found.control.head.titlePopup.value, ...(align === null ? {} : {align})};
}

// ── 视图自绘头（docs/specs/workbench/views.md 输出 19 的“自绘头”） ─────────────

/**
 * 视图自绘头的面板 → 视图声明的那一条有多高。按已提交的文档算（同只写标题，拖动中标签数变了不跟着变）：在浮动窗里、只写标题、
 * 活动视图声明了自绘头且这一代实例已就绪。加载中、渲染出错、交付撤回时照常画面板头（t18 决定 4），换的时候直接换。
 */
const ownHeadBands = computed<ReadonlyMap<string, number>>(() => new Map(effectiveDoc.value.floats.flatMap(({panel}) => {
    if (!titleOnlyPanelIds.value.has(panel)) return [];
    const viewId = viewIdOf(effectiveDoc.value.panels[panel]?.active ?? "");
    const own = viewId === null ? null : instances.ownHeadOf(viewId);
    return own === null ? [] : [[panel, own.band] as const];
})));
/** 盖在自绘头右端的按钮一组让出的宽度，面板头量了交来，按面板记。 */
const ownHeadInsets = shallowReactive(new Map<string, number>());
/** 交给表面：哪些面板自绘头、内容上写多宽的让位。 */
const ownHeads = computed<ReadonlyMap<string, number>>(() => new Map([...ownHeadBands.value.keys()].map((panel) => [panel, ownHeadInsets.get(panel) ?? 0])));

/**
 * 自绘头的可拖元素上右键（输出 19 的“自绘头”）：按在拖动区的空白处（中间没有可交互的元素，按下的元素自己不直接写字、不是图片）、视图没有处理的，
 * 开这个视图的“移动到”；文字与图片上留给浏览器（复制、存图），按钮上留给视图。监听在外壳根上，冒泡到这里时视图自己的处理已经跑过。
 */
function onOwnHeadContextMenu(event: MouseEvent): void {
    const target = event.target;
    if (event.defaultPrevented || !(target instanceof HTMLElement) || windowDragRegion(target) === null) return;
    if (target.matches("img, svg, svg *") || [...target.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "")) return;
    const panel = target.closest("[data-content-leaf][data-float]")?.getAttribute("data-content-leaf") ?? null;
    const active = panel === null || !ownHeadBands.value.has(panel) ? null : doc.value.panels[panel]?.active ?? null;
    if (active === null) return;
    event.preventDefault();
    openMoveMenu(active, {x: event.clientX, y: event.clientY});
}

/** 面板头交来的位置，按面板记。 */
const panelHeadSlots = shallowReactive(new Map<string, PanelHeadSlots>());

function setPanelHeadSlots(panelId: string, slots: PanelHeadSlots | null): void {
    if (slots === null) panelHeadSlots.delete(panelId);
    else panelHeadSlots.set(panelId, slots);
}

/**
 * 把位置交给视图：每个有标题区的实例，按它此刻所在的面板取那块面板头交来的位置，不在只写标题的面板里就是 null。
 * 按面板汇总再分发，而不是面板头直接写给视图：视图换面板时旧面板头拆掉（交 null）与新面板头画出的先后不定，按面板记就与先后无关。
 */
watchEffect(() => {
    for (const viewId of instances.instances.keys()) {
        const control = instances.headOf(viewId);
        if (control === null) continue;
        const panelId = panelOfView(viewId);
        if (zenDirectoryView.value === viewId) {
            control.setSlots(zenDirectorySlots.value);
            control.setOwnHead(false);
            control.setFoldable(false);
            continue;
        }
        // 刚从布局里拿走：实例随后就删，这一刻关着的内容和它的头可能还画着、正收走，位置留给它用到最后（同 view-instances 的 `placed`）。
        if (panelId === null) continue;
        const owns = headOfPanel(panelId)?.control === control;
        control.setSlots(owns ? panelHeadSlots.get(panelId) ?? null : null);
        control.setOwnHead(ownHeadBands.value.has(panelId) && viewIdOf(effectiveDoc.value.panels[panelId]?.active ?? "") === viewId);
        const fold = foldOf(panelId);
        control.setFoldable(fold !== null, fold?.collapsed === true);
    }
});

/**
 * 点标题（输出 20）：能收成标题行的分节，标题行是开关——展开着点它收起，收着点它展开（`activate` 会把它展开）；视图接管标题区时标题按钮是视图的，
 * 展开着点它照旧通知视图（它开自己的列表），收起走单独的标记（`toggleFold`）。别的面板照旧只激活。只在这里决定，头只发一个事件：两个事件有先后，
 * 先激活（它会展开）再切换就又收回去了。收没收要在 `activate` 之前记下。
 */
function activateTab(panelId: string, key: string): void {
    const owner = headOfPanel(panelId)?.control ?? null;
    // 标题靠左或只交出右端、又没有弹出层时点标题照普通头走；声明了弹出层（例如外部 Agent 会话下拉）时仍通知视图。
    const control = owner === null || (owner.align !== true && owner.head.titlePopup.value === null) ? null : owner;
    const fold = foldOf(panelId);
    if (fold !== null && !fold.collapsed && control === null && key === doc.value.panels[panelId]?.active) {
        run(SET_PANEL_COLLAPSED_COMMAND, {panelId, collapsed: true});
        return;
    }
    const collapsed = isSectionCollapsed(renderedDoc.value, panelId);
    // 借进场景的分节不在底层文档里：激活它的标签会把 IDE 布局里原来那一节展开并存盘。
    if (doc.value.panels[panelId] !== undefined) props.layout.actions.activate(key);
    if (control !== null && !collapsed) control.press();
}

/** 视图接管标题区时单独的展开标记：在展开、收起之间切。 */
function toggleFold(panelId: string): void {
    const fold = foldOf(panelId);
    if (fold !== null) run(SET_PANEL_COLLAPSED_COMMAND, {panelId, collapsed: !fold.collapsed});
}

/**
 * 工具面板的头：画在分节自己的叶里，或并成一行时画在区域的入口条里（输出 47），两处同一组属性与事件。
 */
function toolHeadProps(panelId: string, idPrefix: string): InstanceType<typeof WorkbenchPanelHead>["$props"] {
    const fold = foldOf(panelId);
    const title = text(panelTitle(renderedDoc.value, catalog.value, panelId));
    const viewHead = panelViewHead(panelId);
    const piece = pieceIn(renderedDoc.value, panelId);
    return {
        panelId,
        label: title,
        tabs: headTabs(panelId),
        active: renderedDoc.value.panels[panelId]?.active ?? null,
        moreLabel: message("common.more"),
        idPrefix,
        // 接管标题区时 Enter 是视图的（对话开会话列表），可访问描述不写“展开或收起”。
        dragHint: message(fold === null || (viewHead !== null && viewHead.align !== "end") ? "shell.drag.hint" : "shell.drag.hintFold"),
        draggingTab: dragPlaceholder.value,
        titleOnly: titleOnlyPanelIds.value.has(panelId),
        // 场景左岛顶行右端常显收起钮（方案 A），独立浮窗接管标题带时也常显框架按钮；其它标题靠左的头在场景模式里右端归视图。
        frameShown: piece !== null || isSceneSidebarTop(panelId) || state.value.overlayPanel === panelId || (isFloating(renderedDoc.value, panelId) && ownHeadBands.value.has(panelId)),
        frameActions: piece !== null
            ? sceneSideActions(piece)
            : isSceneSidebarTop(panelId)
                ? [{id: SCENE_SIDEBAR_COLLAPSE_ACTION, icon: "i-lucide-panel-left-close", label: message("titlebar.collapseSidebar"), disabled: !state.value.ready}]
                : viewHead?.align !== undefined && workbenchMode.value === "scene" && !isFloating(renderedDoc.value, panelId) && state.value.overlayPanel !== panelId
                    ? []
                    : frameActionsOf(panelId),
        viewHead,
        fold,
        foldLabel: fold === null ? "" : message(fold.collapsed ? "shell.fold.expand" : "shell.fold.collapse", {title}),
    };
}
function toolHeadEvents(panelId: string): Record<string, (...args: never[]) => void> {
    return {
        activate: (key: string) => activateTab(panelId, key),
        "toggle-fold": () => toggleFold(panelId),
        "head-slots": (slots: PanelHeadSlots | null) => setPanelHeadSlots(panelId, slots),
        reorder: (key: string, delta: -1 | 1) => props.layout.actions.reorderTab(key, delta),
        action: (action: string) => {
            const piece = pieceIn(effectiveDoc.value, panelId);
            if (action === TOGGLE_SCENE_VIEW_FLOAT_COMMAND) run(ARRANGE_SCENE_VIEW_COMMAND, {viewId: piece?.viewId, form: piece?.form === "island" ? "float" : "island"});
            else if (action === TOGGLE_SCENE_VIEW_COMMAND && piece !== null && piece.from !== null) stackPart(piece);
            else if (action === TOGGLE_SCENE_VIEW_COMMAND) closeSceneView();
            else if (action === SCENE_SIDEBAR_COLLAPSE_ACTION) collapseSceneSidebar();
            else run(action, {panelId});
        },
        "context-menu": (key: string, at: {readonly x: number; readonly y: number}) => openMoveMenu(key, at),
    };
}

// ── “移动到” ──────────────────────────────────────────────────────────────

/** `container`：从底部面板并成一行的入口打开时是那个容器，菜单末尾接上它的“移到”（`openStripMenu`）；从标题打开时是 null。 */
const moveMenu = shallowRef<{readonly viewId: string; readonly x: number; readonly y: number; readonly identity: string; readonly container: string | null} | null>(null);

const canMoveView = (key: string): boolean => {
    const viewId = viewIdOf(key);
    return viewId !== null && catalog.value.get(viewId)?.movable !== false;
};

function openMoveMenu(key: string, at: {readonly x: number; readonly y: number}, container: string | null = null): void {
    const viewId = viewIdOf(key);
    if (viewId === null || !canMoveView(key)) return;
    moveMenu.value = {viewId, ...at, identity: viewIdentity(viewId), container};
}

watch(() => (moveMenu.value === null ? null : viewIdentity(moveMenu.value.viewId)), (identity) => {
    if (moveMenu.value !== null && identity !== moveMenu.value.identity) moveMenu.value = null;
});

/** 视图的“移动到”里选的是容器的“移到”时记下那个容器：菜单先跑选中项的动作、再请求关闭，关闭时焦点按容器的规则走（`focusContainer`）。 */
let movedContainer: string | null = null;

/**
 * 键盘关掉或选完之后，焦点回到打开它的标签（选完时标签可能已经在别的面板）；标签不在界面上时回活动栏里它那个容器的入口。
 * 选的是容器的“移到”时去这个容器在新区域里的入口（输出 44）。点到外面时焦点归点到的地方。
 */
function closeMoveMenu(reason: ContextMenuCloseReason): void {
    const opened = moveMenu.value;
    const moved = movedContainer;
    moveMenu.value = null;
    movedContainer = null;
    if (opened === null || reason === "outside") return;
    if (moved !== null) {
        focusContainer(moved);
        return;
    }
    void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const container = viewSection(doc.value, opened.viewId)?.container;
        [root.querySelector<HTMLElement>(`[data-panel-tab="${CSS.escape(viewKey(opened.viewId))}"]`), container === undefined ? null : landingElement(root, {kind: "entry", container})].find(reachable)?.focus({preventScroll: true});
    });
}

const moveMenuItems = computed((): ContextMenuItem[] => {
    const opened = moveMenu.value;
    if (opened === null) return [];
    // 和命令面板第二步同一份目标表与同一套名字（`moveTargetItem`），都经 `move-view` 执行。
    const targets = moveTargetsFor(props.layout, opened.viewId) ?? [];
    const itemsOf = (kind: (typeof targets)[number]["kind"]): ContextMenuItem[] => targets.filter((target) => target.kind === kind).map((target) => {
        const item = moveTargetItem(target);
        return {label: text(item.label), action: () => run(MOVE_VIEW_COMMAND, {viewId: opened.viewId, ...item.args})};
    });
    const [into, fresh, reset] = [itemsOf("container"), itemsOf("new-container"), itemsOf("reset")];
    // 已经独占一个窗的再浮动没有意义。
    const home = panelOfView(opened.viewId);
    const float: ContextMenuItem[] = catalog.value.get(opened.viewId)?.floatable === false || isSoleWindow(doc.value, home) ? [] : [{label: message("commands.nbook.view.float.title"), action: () => run(FLOAT_COMMAND, {tab: viewKey(opened.viewId)})}];
    // 入口代表的容器只有这一节（并成一行，输出 47）：它的“重置”就是视图的“重置位置”，只接“移到”。
    const {container: owner} = opened;
    const container = owner === null ? [] : containerMoveItemsOf(owner).map((item): ContextMenuItem => ({
        ...item,
        action: () => {
            movedContainer = owner;
            item.action?.();
        },
    }));
    // 从顶头与“更多”开的，先列搬到哪一边、浮动与恢复原位，再列并进哪个容器。
    const inHeader = headerShown.value && owner !== null && containerRegion(doc.value, owner) === "auxiliarybar";
    const sections = (inHeader ? [[...container, ...float], reset, into, fresh] : [into, fresh, float, reset, container]).filter((section) => section.length > 0);
    return sections.flatMap((section, index) => (index === 0 ? section : [{separator: true}, ...section]));
});

// ── 活动栏 ────────────────────────────────────────────────────────────────

/** 区域此刻可见（活动栏、入口条的按下态与点了做什么都问它，输出 22、47）。 */
const regionShowing = (region: PanelName): boolean => regionVisible(effectiveDoc.value, region, {removed: new Set([...state.value.collapse.removed, ...state.value.sceneRemoved]), maximized: state.value.maximized}, state.value.visibleTabs as ReadonlySet<string>);

/** 活动栏说的“侧栏可见”（输出 22）：入口的按下态问它。 */
const sidebarShowing = computed(() => regionShowing("sidebar"));

/** 视图的标题；声明消失的视图写它的 id，和面板头的标签一样（输出 4）。 */
const viewTitle = (viewId: string): string => {
    const declaration = catalog.value.get(viewId);
    return declaration === undefined ? viewId : text(declaration.title);
};

/**
 * 图标入口的角标（views.md 输出 17）：容器里各视图 `badge()` 的合计，都没有时是 null。图标入口没有分节头，几个视图的数只能合在入口上；
 * 底部面板的标题入口不用它（见 `stripEntries`）。
 */
const containerCount = (views: readonly string[]): number | null => {
    const total = views.reduce((sum, viewId) => sum + (props.views.badge?.(viewId) ?? 0), 0);
    return total > 0 ? total : null;
};

/**
 * 活动栏与入口条上的一个入口：`pressed` 是按下态（当前容器且区域可见），由调用方按自己区域的可见求值；角标各区域取法不同，由 `countOf` 按入口唯一的那个视图（含几个视图时是 null）给。
 */
function entryOf(entry: ContainerEntry, pressed: boolean, countOf: (viewId: string | null) => number | null): ToolStripEntry & RegionStripEntry {
    const label = text(entry.label.title);
    const views = entry.views.map(viewTitle);
    // 容器的名称就是它唯一那个视图的标题时，悬停文字不把同一个词写两遍。
    const tooltip = views.length === 1 && views[0] === label ? label : message("viewContainers.entryTooltip", {name: label, views: views.join(message("viewContainers.viewSeparator"))});
    const viewId = entry.views.length === 1 ? (entry.views[0] ?? null) : null;
    return {id: entry.id, label, icon: entry.label.icon, tooltip, viewId, current: entry.current, pressed, count: countOf(viewId)};
}

/** 上段的入口：侧栏里的容器，按入口顺序（输出 22、41）。成员是声明消失的视图时照样有入口，点了能看到占位。 */
const toolEntries = computed((): ToolStripEntry[] => regionEntries(renderedDoc.value, "sidebar", catalog.value, state.value.containers).map((entry) => entryOf(entry, entry.current && sidebarShowing.value, () => containerCount(entry.views))));

const stripItems = computed<ToolStripItem[]>(() => (props.chrome?.activityEntries(resolver) ?? []).map((item) => ({id: item.id, title: item.title, icon: item.icon, interactive: item.command !== null, pressed: item.pressed, disabledReason: item.disabledReason})));

let islandObserver: ResizeObserver | null = null;
/** 第一次打开时视图的框晚一步才挂上，所以连实例的状态一起看。 */
watch([sceneIslandView, () => (sceneIslandView.value === null ? null : instances.instances.get(sceneIslandView.value)?.status)], async ([viewId]) => {
    islandObserver?.disconnect();
    islandObserver = null;
    companionShift.value = 0;
    if (viewId === null || typeof ResizeObserver === "undefined") return;
    await nextTick();
    const frame = hostEl.value?.querySelector<HTMLElement>(`[data-view-frame="${CSS.escape(viewId)}"]`);
    if (frame == null || sceneIslandView.value !== viewId) return;
    islandObserver = new ResizeObserver(() => (companionShift.value = frame.offsetWidth));
    islandObserver.observe(frame);
}, {immediate: true, flush: "post"});
onBeforeUnmount(() => islandObserver?.disconnect());

/**
 * 切换容器时卡片不动、里面的内容滚过去（输出 42）：方向跟着入口排的方向，侧栏、右栏的入口竖排在侧轨上，竖着滚；底部面板在入口条下面横着滚。网格同时只有一个交换，
 * `token` 在三个区域之间递增；`WorkbenchSurface` 补上缝宽与裁切窗交给网格。`slides` 记每个区域原地切换过几次：入口的选中标记只在自己的区域切换的那一次滑过去
 * （右轨两端宽度不同、不滚的那次也滑）。
 */
const regionSwap = shallowRef<Omit<GridSwap, "gap" | "window"> | null>(null);
const slides = shallowRef<Readonly<Record<PanelName, number>>>({sidebar: 0, auxiliarybar: 0, panel: 0});

/**
 * 点入口切换容器之前（同一个同步段里接着提交）：区域显示着、里面没有最大化的分节时，给网格一次交换，离开的是当前容器的分节、换上来的是新容器的，
 * 方向按入口顺序。隐藏着、拖到零时按显示长出来（不滚）；有最大化的分节时切换会退出最大化，上一帧是整窗的矩形，照常过渡。列的是文档里的分节，
 * 没呈现出来的（放不下收走的）由网格忽略；入口条叶前后都在，不在交换里，所以它和卡片顶上那一行不动。右栏两个容器的右轨宽度不同时不给交换。
 */
function prepareRegionSwap(region: PanelName, next: string): void {
    // 读已提交的文档，不读入口（入口是拖动预览的）：交换比的是网格上一帧与这一次提交，两头都是已提交的。主舞台与场景底部面板的当前容器只在场景的投影里。
    const committed = (region === "auxiliarybar" && stageScene.value !== null) || (region === "panel" && workbenchMode.value === "scene") ? effectiveDoc.value : doc.value;
    const entries = regionEntries(committed, region, catalog.value, state.value.containers);
    const current = entries.find((entry) => entry.current)?.id;
    const maximized = state.value.maximized;
    if (current === undefined || current === next || !regionShowing(region) || (maximized !== null && regionOf(doc.value, maximized) === region)) return;
    slides.value = {...slides.value, [region]: slides.value[region] + 1};
    // 右轨两端的宽不同（一个展开着视图段、一个收着）时卡片要跟着变宽变窄，原地滚动画不出来：不给交换，整次切换走布局过渡，入口的按下底块照常滑（输出 50 的“切换容器”）。
    if (region === "auxiliarybar" && props.layout.actions.railWidthOf(current) !== props.layout.actions.railWidthOf(next)) return;
    const containers = regionContainers(doc.value, region);
    const sectionsOf = (id: string): string[] => [...(containers.find((container) => container.id === id)?.sections ?? [])];
    const order = entries.map((entry) => entry.id);
    regionSwap.value = {
        token: (regionSwap.value?.token ?? 0) + 1,
        leaving: sectionsOf(current),
        entering: sectionsOf(next),
        axis: entriesOnRail(region, ideRosterMode.value) ? "height" : "width",
        direction: order.indexOf(next) > order.indexOf(current) ? 1 : -1,
    };
}

/**
 * 点活动栏或入口条的入口（输出 22、47）：不是当前容器就切到它（隐藏、拖到零时同一次写入显示），是当前容器且区域可见就隐藏区域。
 * 焦点不在这里管：鼠标点不抢焦点，原处看不见了由下面“焦点”一节的规则接走（输出 42）。
 */
function selectRegionEntry(region: PanelName, container: string): void {
    const overlay = state.value.overlayPanel;
    if (overlay !== null && doc.value.panels[overlay]?.container === container) {
        run(TOGGLE_PANEL_MAXIMIZED_COMMAND, {panelId: overlay});
        return;
    }
    // 右栏是主舞台时换看另一个视图只改场景的临时状态，IDE 模式右栏停在哪不变；舞台一直在，点当前的入口不收起。
    if (region === "auxiliarybar" && stageScene.value !== null && props.scenes !== undefined) {
        prepareRegionSwap(region, container);
        props.scenes.actions.showStageContainer(stageScene.value.id, container === AGENT_CONVERSATION_CONTAINER ? null : container);
        return;
    }
    // 场景模式的底部面板切换容器只记在场景状态里，不改 IDE 底层布局的面板开合与当前容器；点当前已展开容器对称收起场景底部面板。
    if (region === "panel" && workbenchMode.value === "scene" && props.scenes !== undefined) {
        const intent = regionEntryIntent(effectiveDoc.value, region, container, {regionVisible: regionShowing(region)});
        if (intent.kind === "show") {
            prepareRegionSwap(region, intent.container);
            props.scenes.actions.setScenePanelContainer(intent.container);
            if (activeScene.value !== null && !panelVisible.value) props.scenes.actions.setScenePanelOpen(activeScene.value.id, true);
        }
        if (intent.kind === "hide") run(SET_PART_HIDDEN_COMMAND, {part: "panel", hidden: true});
        return;
    }
    const intent = regionEntryIntent(doc.value, region, container, {regionVisible: regionShowing(region)});
    if (intent.kind === "show") {
        prepareRegionSwap(region, intent.container);
        props.layout.actions.showContainer(intent.container);
    }
    // 顶头在右栏里面，点当前的不收起：收起走标题栏的按钮与命令。
    if (intent.kind === "hide" && !(region === "auxiliarybar" && headerShown.value)) run(SET_PART_HIDDEN_COMMAND, {part: region, hidden: true});
}

/**
 * 右栏、底部面板入口条的入口：区域里的容器，按入口顺序（输出 41、47），和活动栏同一个求值；按下态是当前容器且区域可见。
 * 收成一个计算属性：模板里每次现算的话，外壳每渲一次两条入口条都拿到新数组、跟着重渲。
 */
const stripEntries = computed((): Readonly<Record<"auxiliarybar" | "panel", RegionStripEntry[]>> => {
    const entriesOf = (region: "auxiliarybar" | "panel"): RegionStripEntry[] => {
        const showing = regionShowing(region);
        // 底部面板的入口是容器的标题，只含一个视图的写那个视图的语义状态角标或计数（views.md 输出 17）：并成一行时头不写标题，角标只在这里；几个视图的容器各节头
        // 已经各写各的数，入口不再写合计。右栏的入口是右轨上的图标，没有节头，写容器的合计。
        return regionEntries(renderedDoc.value, region, catalog.value, state.value.containers).map((entry) => {
            const base = entryOf(entry, entry.current && showing, (viewId) => (region === "panel" ? (viewId !== null ? props.views.badge?.(viewId) ?? null : null) : containerCount(entry.views)));
            if (region !== "panel" || base.viewId === null) return base;
            const stripBadge = props.views.entryOf?.(base.viewId)?.stripBadge ?? null;
            return stripBadge === null ? base : {...base, badgeText: text(stripBadge.text), badgeTone: stripBadge.tone};
        });
    };
    return {auxiliarybar: entriesOf("auxiliarybar"), panel: entriesOf("panel")};
});
/** 右栏第一层区域切换栏的条目：严格只显示容器/工具名称（绝不用 Bot 人名或头像覆盖区域名），保留待处理提醒状态与钉选状态。 */
const headerEntries = computed((): AuxiliaryHeaderEntry[] => {
    if (!headerShown.value) return [];
    const viewsOf = new Map(regionEntries(renderedDoc.value, "auxiliarybar", catalog.value, state.value.containers).map((entry) => [entry.id, entry.views]));
    return stripEntries.value.auxiliarybar.map((entry): AuxiliaryHeaderEntry => {
        const views = viewsOf.get(entry.id) ?? [];
        const role = auxiliaryRoleOf(views);
        const faces = views.flatMap((viewId) => props.views.entryOf?.(viewId) ?? []);
        const plugin = views.map((viewId) => props.views.pluginOf?.(viewId) ?? null).find((id) => id !== null) ?? null;
        const face = faces[0];
        const detail = face?.detail == null ? plugin ?? (views.length > 1 ? views.map(viewTitle).join(message("viewContainers.viewSeparator")) : null) : text(face.detail);
        return {
            ...entry,
            role,
            ...(role === "plot" && entry.viewId !== null ? {shortLabel: message("shell.auxiliaryHeader.short.plot")} : {}),
            detail,
            waiting: faces.reduce((sum, item) => sum + (item.waiting ?? 0), 0),
            external: plugin !== null,
            pinned: props.auxiliaryHeader?.state.pinned.includes(entry.id) === true,
        };
    });
});
const headerLabels = computed(() => ({
    group: message("shell.auxiliaryHeader.label"),
    more: message("shell.auxiliaryHeader.more"),
    moreCurrent: (name: string) => message("shell.auxiliaryHeader.moreCurrent", {name}),
    moreWaiting: message("shell.auxiliaryHeader.moreWaiting"),
    waiting: (name: string, count: number) => message("shell.auxiliaryHeader.waiting", {name, count}),
    roster: message("shell.auxiliaryHeader.roster"),
    menu: message("shell.auxiliaryHeader.menu"),
    search: message("shell.auxiliaryHeader.search"),
    clear: message("shell.auxiliaryHeader.clear"),
    builtin: message("shell.auxiliaryHeader.builtin"),
    plugins: message("shell.auxiliaryHeader.plugins"),
    empty: message("shell.auxiliaryHeader.empty"),
    pin: message("shell.auxiliaryHeader.pin"),
    unpin: message("shell.auxiliaryHeader.unpin"),
    rowMenu: (name: string) => message("shell.auxiliaryHeader.rowMenu", {name}),
}));

/** 钉上：入口也挪到顶头露着的最后一个之后，已经露着的不动，拖动时顶头的次序和文档的次序是同一个。 */
function pinEntry(container: string, on: boolean): void {
    props.auxiliaryHeader?.actions.setPinned(container, on);
    if (!on) return;
    const others = headerEntries.value.filter((entry) => entry.id !== container);
    const last = others.findLastIndex((entry) => entry.role !== "tool" || entry.pinned);
    props.layout.actions.moveEntryBefore("auxiliarybar", container, others[last + 1]?.id ?? null);
}

const stripEntriesOf = (region: PanelName): RegionStripEntry[] => (region === "sidebar" ? [] : stripEntries.value[region]);

// ── 入口的右键菜单 ────────────────────────────────────────────────────────

const containerMenu = shallowRef<{readonly container: string; readonly x: number; readonly y: number} | null>(null);

/** 容器的“移到”另外两个区域（输出 44）：整个容器搬过去（`moveContainer`）。 */
const containerMoveItemsOf = (container: string): ContextMenuItem[] => containerMoveTargets(doc.value, container).filter((region) => props.layout.actions.permitsMoveContainer(container, region)).map((region): ContextMenuItem => ({
    label: message(`viewContainers.moveTo.${region}`),
    action: () => props.layout.actions.moveContainer(container, region),
}));

/** 容器的菜单（输出 44）：“移到”另外两个区域，然后是“重置”（容器有声明的区域、此刻不在那里时才有）。 */
function containerMenuItemsOf(container: string): ContextMenuItem[] {
    const moves = containerMoveItemsOf(container);
    const home = containerHomeRegion(container, catalog.value, state.value.containers);
    if (home === null || !canResetContainer(doc.value, container, catalog.value, state.value.containers) || !props.layout.actions.permitsMoveContainer(container, home)) return moves;
    return [...moves, {label: message("viewContainers.reset"), action: () => props.layout.actions.resetContainer(container, home)}];
}

const containerMenuItems = computed(() => (containerMenu.value === null ? [] : containerMenuItemsOf(containerMenu.value.container)));

/**
 * 入口条上入口的右键与菜单键（输出 44、47）：容器的菜单。底部面板并成一行时那一节的头不写标题，按下的入口就是它的标题：
 * 这个入口开那个视图的“移动到”（输出 23），和别处点它的标题一样，末尾接上容器的“移到”；视图不让移动时只开容器的菜单。
 */
function openStripMenu(region: PanelName, merged: string | null, container: string, at: {readonly x: number; readonly y: number}): void {
    // 场景模式的底部面板页签不开放 IDE 的“移动到/浮动”右键菜单，避免改写 IDE 布局文档。
    if (workbenchMode.value === "scene" && region === "panel") return;
    const section = merged === null ? undefined : renderedDoc.value.panels[merged];
    const key = section?.active ?? null;
    if (region === "panel" && section?.container === container && key !== null && canMoveView(key)) {
        openMoveMenu(key, at, container);
        return;
    }
    openContainerMenu(container, at);
}

/** 右栏顶头与“更多”里一项的菜单：只含一个视图的开那个视图的“移动到”（并进别的容器、浮动、重置、移到左边或底部），几个视图的开容器的。 */
function openHeaderMenu(container: string, at: {readonly x: number; readonly y: number}): void {
    const viewId = headerEntries.value.find((entry) => entry.id === container)?.viewId ?? null;
    if (viewId !== null && canMoveView(viewKey(viewId))) openMoveMenu(viewKey(viewId), at, container);
    else openContainerMenu(container, at);
}

/** 一项都没有时不开（容器没有成员了）：空菜单只会吃掉一次按键。 */
function openContainerMenu(container: string, at: {readonly x: number; readonly y: number}): void {
    if (containerMenuItemsOf(container).length > 0) containerMenu.value = {container, ...at};
}

// 开着的时候菜单项没了（成员走光了）：关掉，不留一个空菜单。
watch(() => containerMenu.value !== null && containerMenuItems.value.length === 0, (stale) => {
    if (stale) containerMenu.value = null;
});

/** 键盘关掉或选完之后，焦点回到这个容器的入口。点到外面时焦点归点到的地方。 */
function closeContainerMenu(reason: ContextMenuCloseReason): void {
    const opened = containerMenu.value;
    containerMenu.value = null;
    if (opened === null || reason === "outside") return;
    focusContainer(opened.container);
}

/** 焦点去这个容器的入口（搬走了就是新区域里的那一个）；入口够不着（例如活动栏隐藏）时去它第一个分节的标题。等这一轮渲染做完：搬走的入口这时才在新区域里。 */
function focusContainer(container: string): void {
    void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const region = containerRegion(doc.value, container);
        const first = region === null ? undefined : regionContainers(doc.value, region).find((item) => item.id === container)?.sections[0];
        const candidates = [landingElement(root, {kind: "entry", container}), first === undefined ? null : landingElement(root, {kind: "tab", panel: first})];
        candidates.find(reachable)?.focus({preventScroll: true});
    });
}

// ── 标题栏与状态栏 ────────────────────────────────────────────────────────

/** “打开项目”的命令 id：项目插件的公开合同，工作台不为它依赖项目插件的模块。 */
const OPEN_PROJECT_COMMAND = "nbook.project.open";
/** 点左上角的书名：开书籍信息；没有贡献它的插件时退回“打开项目”，按钮不会点了没反应。 */
function openBook(): void {
    if (props.chrome?.runBook() !== true) run(OPEN_PROJECT_COMMAND);
}
/** “回到书架”的命令 id（同上）：命令在目录里时标题栏才画回书架的入口。 */
const BACK_TO_SHELF_COMMAND = "nbook.project.back-to-shelf";
const shelfTitle = computed(() => props.chrome?.commandTitle(BACK_TO_SHELF_COMMAND, resolver) ?? null);

/** 设置的入口在场景最底细栏与 IDE 标题栏里；执行的命令与读的公开键同书架右上角的齿轮。 */
const settingsEntry = computed(() => {
    if ((props.chrome?.commandTitle(TOGGLE_SETTINGS_COMMAND, resolver) ?? null) === null) return null;
    return {open: props.chrome?.isOn(SETTINGS_WINDOW_OPEN_KEY) === true, shortcut: props.chrome?.commandShortcut(OPEN_SETTINGS_COMMAND) ?? null};
});
const STATS_SHOW_COMMAND = "nbook.stats.show";
const TASKS_STATUS_ITEM_ID = "nbook.tasks.status";
const WORKFLOW_RUNS_VIEW_ID = "nbook.workflow.runs";
const EDITOR_HAS_COMMENTS_KEY = "nbook.editor/hasComments";
const statsAvailable = computed(() => (props.chrome?.commandTitle(STATS_SHOW_COMMAND, resolver) ?? null) !== null);
/** 场景最底细栏的禅模式入口：只在声明了 `zen` 的写作场景显示，没有打开正文时禁用并提示原因。 */
const sceneBottomBarZen = computed<SceneBottomBarZen | null>(() => {
    if (workbenchMode.value !== "scene" || activeScene.value?.declaration.zen === undefined) return null;
    if ((props.chrome?.commandTitle(TOGGLE_ZEN_COMMAND, resolver) ?? null) === null) return null;
    return {disabledReason: props.chrome?.isOn(EDITOR_HAS_COMMENTS_KEY) === true ? null : message("scenes.writing.actions.needsChapter")};
});
/** 场景最底细栏按需静默提示：只在有后台任务在跑/未看失败、或工作流在跑/待确认时出现，无事返回 null 不占位置。 */
const sceneBottomBarActivity = computed<SceneBottomBarActivity | null>(() => {
    if (workbenchMode.value !== "scene") return null;
    const taskEntry = props.chrome?.statusEntries(resolver).find((entry) => entry.id === TASKS_STATUS_ITEM_ID) ?? null;
    if (taskEntry !== null && (taskEntry.icon?.spin === true || taskEntry.state === "error")) {
        return {
            kind: "tasks",
            label: taskEntry.text,
            title: taskEntry.tooltip ?? taskEntry.title,
            icon: taskEntry.icon?.name ?? "i-lucide-list-checks",
            spin: taskEntry.icon?.spin === true,
            tone: taskEntry.state === "error" ? "error" : "info",
        };
    }
    const workflowBadge = props.views.entryOf?.(WORKFLOW_RUNS_VIEW_ID)?.stripBadge ?? null;
    if (workflowBadge !== null) {
        const badgeText = text(workflowBadge.text);
        return {
            kind: "workflow",
            label: badgeText,
            title: badgeText,
            icon: "i-lucide-workflow",
            tone: workflowBadge.tone === "warn" ? "warn" : "info",
        };
    }
    return null;
});
function openSceneActivity(kind: "tasks" | "workflow"): void {
    if (kind === "tasks") {
        props.chrome?.runItem(TASKS_STATUS_ITEM_ID);
        return;
    }
    run(OPEN_VIEW_COMMAND, {viewId: WORKFLOW_RUNS_VIEW_ID});
}
/** 其它 Bot 正在等你处理（`nbook.agent/otherBotWaiting`）：工作台顶栏只亮一枚安静的状态点，点了切过去（conversation.md 边界与兼容）。 */
const OTHER_BOT_WAITING_KEY = "nbook.agent/otherBotWaiting";
const FOCUS_WAITING_BOT_COMMAND = "nbook.agent.focus-waiting-bot";
const otherBotWaiting = computed(() => props.chrome?.isOn(OTHER_BOT_WAITING_KEY) === true);

/** 声明了白纸底色（`VIEW_SURFACE: "paper"`）的工具面板：卡片整体（含面板头）用 `--panel-surface`，与左栏分开。 */
const paperPanels = computed<ReadonlySet<string>>(() => {
    const papers = new Set<string>();
    for (const [panelId, panel] of Object.entries(renderedDoc.value.panels)) {
        if (panel.role !== "tool" || panel.active === null) continue;
        const viewId = viewIdOf(panel.active);
        if (viewId !== null && props.views.surfaceOf?.(viewId) === "paper") papers.add(panelId);
    }
    return papers;
});

const titleMenus = computed(() => props.chrome?.menus(resolver) ?? []);
const panelVisible = computed(() => props.layout.actions.partVisible("panel"));
/** 标题栏三个布局按钮的按下态：区域此刻看得见，与视图菜单的勾选同一判断。 */
const layoutButtons = computed(() => ({
    sidebar: {pressed: props.layout.actions.partVisible("sidebar"), disabled: !state.value.ready},
    panel: {pressed: panelVisible.value, disabled: !state.value.ready},
    auxiliarybar: {pressed: props.layout.actions.partVisible("auxiliarybar"), disabled: !state.value.ready},
}));
const titlebarHeight = computed(() => (zen.value === null ? `${String(SHELL_TITLEBAR_HEIGHT)}px` : "0px"));
/** 状态栏只认一条记录：整棵文档是一条，`record` 没有别的取值。 */
const statusProblems = computed(() => state.value.problems.map((problem) => ({record: "layout", kind: problem.kind, code: problem.code})));

// ── 焦点 ──────────────────────────────────────────────────────────────────

const surface = useTemplateRef<InstanceType<typeof WorkbenchSurface>>("surface");

const sceneTransition = useSceneTransition({
    surfaceRoot: () => surface.value?.rootElement() ?? null,
    mode: () => workbenchMode.value,
    sceneId: () => activeScene.value?.id ?? null,
    sceneOrder: () => (props.scenes?.state.scenes ?? []).map((entry) => entry.id),
    sidebarVisible: () => sidebarShowing.value,
    preference: () => props.sceneTransition ?? "crossfade",
    // 只结算残留动画，不改整棵工作台根的继承 CSS 变量（避免触发全子树 Style Recalc）；
    // 屏蔽 470ms 几何过渡由下方传给 NestedGrid 的 `:gesturing` 零开销接管。
    onSuppressChange: (suppressed) => {
        if (suppressed) surface.value?.settleMotion();
    },
});
provide(sceneSwitchingKey, () => sceneTransition.suppressGridMotion.value);

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** 在界面上、能接焦点：画出来了，也不在停放的内容里。 */
const reachable = (element: HTMLElement | null | undefined): element is HTMLElement => element != null && element.offsetParent !== null && element.closest("[inert]") === null;

/** 面板头上的标题按钮；底部面板并成一行时头不写标题，按下的入口就是它的标题（输出 47）。 */
function titleIn(head: HTMLElement | null): HTMLElement | null {
    return head?.querySelector<HTMLElement>('[data-panel-tab][tabindex="0"]') ?? head?.closest("[data-region-strip]")?.querySelector<HTMLElement>('[data-region-entry][aria-pressed="true"]') ?? null;
}

/** 落点在界面上对应的元素；不保证看得见，调用方用 `reachable` 筛。 */
function landingElement(root: HTMLElement, landing: FocusLanding): HTMLElement | null {
    // 侧栏、右栏的入口在侧轨（`data-tool-entry`），底部面板的在入口条（`data-region-entry`）；容器 id 在三个区域里不重。
    if (landing.kind === "entry") {
        const id = CSS.escape(landing.container);
        const entry = root.querySelector<HTMLElement>(`[data-tool-entry="${id}"], [data-region-entry="${id}"]`);
        if (entry !== null || !headerShown.value || containerRegion(doc.value, landing.container) !== "auxiliarybar") return entry;
        // 只在“更多”里的：菜单开着就是它那一行（浮层在外壳根外面），否则是“更多”。
        return root.ownerDocument.querySelector<HTMLElement>(`[data-view-row="${id}"]`) ?? root.querySelector<HTMLElement>("[data-auxiliary-more]");
    }
    const tab = titleIn(root.querySelector<HTMLElement>(`[data-panel-head="${CSS.escape(landing.panel)}"]`));
    if (landing.kind === "tab") return tab;
    // 切到的分节：里面第一个能聚焦的；内容还没加载出来、或它收成了标题行时给它的标题。
    const key = doc.value.panels[landing.panel]?.active ?? null;
    const inner = key === null ? null : root.querySelector(`[data-content="${CSS.escape(key)}"]`)?.querySelector<HTMLElement>(FOCUSABLE);
    return reachable(inner) ? inner : tab;
}

/**
 * 焦点所在的内容或面板头看不见了（输出 16、42）：`candidates` 按先后给落点，取第一个接得住焦点的，都没有时外壳根。焦点已经去了别处（菜单、对话框、别的面板、活动栏的入口）时不抢。
 * 判断焦点丢了要等渲染之后：面板头被移走时焦点回到 body，内容停放时焦点还在 `inert` 的元素上。
 */
function recoverFocus(candidates: (root: HTMLElement) => ReadonlyArray<HTMLElement | null>): void {
    void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const active = root.ownerDocument.activeElement;
        if (active !== null && active !== root.ownerDocument.body && active.closest("[inert]") === null) return;
        (candidates(root).find(reachable) ?? root).focus({preventScroll: true});
    });
}

/**
 * 头换了地方时焦点跟过去（输出 13、47）：同一块面板的头在入口条与它自己的叶之间搬家（并成一行、分开、最大化、还原、入口条里换了并进来的那一节），
 * 旧头卸掉时焦点在它上面就丢了。焦点进头时记下“哪块面板、哪个元素”（标题、框架按钮的命令、接管标题区时单独的展开标记）；同一块面板的新头挂上、
 * 而焦点已经丢了（在 body 上，或在停放的内容里）时，交给新头里同一个元素，没有就给新头的标题。焦点没丢就不动。
 */
let headFocus: {readonly panel: string; readonly selector: string} | null = null;
function onHostFocusIn(event: FocusEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const head = target?.closest<HTMLElement>("[data-panel-head]") ?? null;
    if (target === null || head === null) {
        headFocus = null;
        return;
    }
    const action = target.closest<HTMLElement>("[data-panel-action]")?.dataset.panelAction;
    const selector = action !== undefined ? `[data-panel-action="${CSS.escape(action)}"]` : target.closest("[data-panel-fold]") !== null && target.tagName === "BUTTON" ? "button[data-panel-fold]" : "[data-panel-tab]";
    headFocus = {panel: head.dataset.panelHead ?? "", selector};
}
function onHeadMounted(panelId: string): void {
    const remembered = headFocus;
    if (remembered === null || remembered.panel !== panelId) return;
    void nextTick(() => {
        const root = hostEl.value;
        if (root === null) return;
        const active = root.ownerDocument.activeElement;
        if (active !== null && active !== root.ownerDocument.body && active.closest("[inert]") === null && active.isConnected) return;
        const heads = [...root.querySelectorAll<HTMLElement>(`[data-panel-head="${CSS.escape(panelId)}"]`)];
        const target = heads.map((head) => head.querySelector<HTMLElement>(remembered.selector) ?? titleIn(head)).find(reachable);
        target?.focus({preventScroll: true});
    });
}

/** 工具面板的落点按 `focusLandings`：同一面板看得见的标签，切走容器后新容器的第一个分节，侧轨（活动栏、右轨）或底部面板入口条里它那个容器的入口。 */
const panelLandings = (panel: string) => (root: HTMLElement): ReadonlyArray<HTMLElement | null> => focusLandings(doc.value, panel, {auxiliaryHeader: ideRosterMode.value}).map((landing) => landingElement(root, landing));

/** 内容被停放时焦点在里面（表面报上来的）。编辑器的内容没有所属的活动栏入口，去活动编辑组的活动标签。 */
function onContentParked(key: string): void {
    const viewId = viewIdOf(key);
    if (viewId === null) {
        recoverFocus((root) => [root.querySelector<HTMLElement>('[data-editor-group-head-active] [data-panel-tab][tabindex="0"]')]);
        return;
    }
    recoverFocus(panelLandings(panelOfView(viewId) ?? ""));
}

// 面板头里的焦点没有人报：头随面板一起从界面上拿走，不是停放。所以这里不看是哪个按钮、哪条命令、哪个快捷键改的文档，只问“焦点所在的面板还显示吗”。
// `focusedPanel` 是表面按焦点事件记的；文档刚变、界面还没重画，它指的还是焦点原来所在的面板。
watch(doc, (next) => {
    const panel = state.value.focusedPanel;
    if (panel !== null && next.panels[panel] !== undefined && !isPanelShown(next, panel)) recoverFocus(panelLandings(panel));
});

let detachPaneFocus: (() => void) | undefined;
onMounted(() => {
    detachPaneFocus = props.attachPaneFocus?.((direction) => {
        surface.value?.moveFocus(direction);
    });
});
onBeforeUnmount(() => detachPaneFocus?.());

// ── 拖放 ──────────────────────────────────────────────────────────────────

const POLICY = createLayoutPolicy({dropSplit: () => props.dropSplit ?? "half"});

function onExtent(next: GridExtent | null): void {
    props.layout.actions.acceptExtent(next);
}

const drag = shallowRef<LayoutDrag | null>(null);
/** 面板此刻在屏幕上的矩形，几块取合起来的外框；一块都没画时为 null。 */
function boundsOf(panels: ReadonlyArray<string | null>): GridDropRect | null {
    const boxes = panels.flatMap((panel) => (panel === null ? [] : (hostEl.value?.querySelector(`[data-leaf="${CSS.escape(panel)}"]`)?.getBoundingClientRect() ?? [])));
    if (boxes.length === 0) return null;
    return {left: Math.min(...boxes.map((box) => box.left)), top: Math.min(...boxes.map((box) => box.top)), right: Math.max(...boxes.map((box) => box.right)), bottom: Math.max(...boxes.map((box) => box.bottom))};
}
/** 场景的一块能停在哪几处（docs/specs/ui/workbench-shell.md 输出 46 的“右岛与浮窗”“从右侧视图里分出来的一面”），拿起那一刻量。 */
function scenePlaces(piece: ScenePiece): ReadonlyArray<ScenePlace> {
    const scene = activeScene.value;
    const {scenes} = props;
    const canvas = hostEl.value?.querySelector("[data-workbench-surface]")?.getBoundingClientRect();
    if (scene === null || scenes === undefined || canvas === undefined) return [];
    const island = boundsOf(placedPieces.value.filter(({form}) => form === "island").map(({viewId}) => panelOfView(viewId)));
    const width = restingIslandWidth(piece.viewId, canvas.width);
    // 右岛空着时靠右缘就算；开着时整座岛都算。
    const dock = {id: "island", label: "shell.sceneFloat.dock", hit: island ?? {...rectOf(canvas), left: canvas.right - SCENE_DOCK_BAND}, area: island ?? {...rectOf(canvas), left: canvas.right - width}} as const;
    if (piece.from === null) return sceneDockable.value ? [{...dock, current: piece.form === "island", place: () => scenes.actions.setAuxFloating(scene.id, false)}] : [];
    const main = scenePieceList.value.find(({viewId}) => viewId === piece.from);
    const box = main === undefined ? null : boundsOf([panelOfView(main.viewId)]);
    const arrange = (form: SceneViewForm) => () => scenes.actions.arrangePart(scene.id, piece.viewId, form);
    // 叠回去的一律不画落点的色块：主视图里自己让出它的地方，色块会盖在手里这张卡上。
    if (!piece.dockable) return box === null ? [] : [{id: "stack", label: "shell.sceneFloat.stack", current: piece.form === "stacked", place: arrange("stacked"), hit: main?.form === "float" && piece.form === "float" ? {...box, bottom: box.top + SHELL_ISLAND_HEAD_HEIGHT} : box, area: null}];
    const stack = {id: "stack", label: "shell.sceneFloat.stack", current: piece.form === "stacked", place: arrange("stacked")} as const;
    const under = {current: piece.form === "island", place: arrange("island")};
    if (main?.form === "island" && island !== null) {
        // 已经上下摆着时按现在的分界，叠着时按对半。
        const seam = piece.form === "island" && box !== null ? box.bottom : (island.top + island.bottom) / 2;
        return [{...stack, hit: {...island, bottom: seam}, area: null}, {...dock, ...under, label: "shell.sceneFloat.split", hit: {...island, top: seam}, area: {...island, top: seam}}];
    }
    // 主视图浮着：叠着时整扇窗都是原处；自己也浮着时只认窗头，不然挪窗经过它就叠回去了。
    const onto = box === null ? [] : [{...stack, hit: piece.form === "float" ? {...box, bottom: box.top + SHELL_ISLAND_HEAD_HEIGHT} : box, area: null}];
    return [...onto, ...(sceneDockable.value ? [{...dock, ...under}] : [])];
}
/** 右岛收着时，再打开这个视图有多宽。 */
function restingIslandWidth(viewId: string, canvas: number): number {
    const {minimumSize, maximumSize} = panelConstraints({role: "tool", tabs: [{kind: "view", viewId}], active: viewKey(viewId)}, "auxiliarybar", catalog.value, canvas);
    return Math.min(maximumSize.width, Math.max(minimumSize.width, regionNodeOf(effectiveDoc.value, "auxiliarybar")?.node.size.width ?? 0));
}
const rectOf = ({left, top, right, bottom}: DOMRect): GridDropRect => ({left, top, right, bottom});
/** 拖动结束前拍下的跟手窗视觉矩形（未夹取，相对网格根）：撤掉 `translate` 后供落回或取消滑回使用。 */
let capturedFloatDrag: {readonly viewId: string; readonly rect: LayoutFloatRect} | null = null;
function measureFloatRect(viewId: string): LayoutFloatRect | null {
    const [frame] = floatLayers(viewId);
    if (frame === undefined) return null;
    const raw = getComputedStyle(frame).getPropertyValue("translate") || "";
    const [x = 0, y = 0] = raw.split(" ").map((part) => Number.parseFloat(part) || 0);
    return {x: frame.offsetLeft + x, y: frame.offsetTop + y, width: frame.offsetWidth, height: frame.offsetHeight};
}
const sceneDragRules: SceneDragRules = {
    item: (tab) => {
        const piece = scenePieceList.value.find(({viewId}) => viewKey(viewId) === tab);
        const room = sceneFloatRoom.value;
        if (piece === undefined || room === null || ownedByIde(piece)) return null;
        // 从右岛拖出来的窗和按“改成浮窗”一样大。
        const {width, height} = piece.from === null
            ? layoutSceneFloat({...room, companion: false, placement: {position: null}}).rect
            : layoutSceneFloats([...scenePieceList.value.filter(({from, form}) => from === null && form === "float"), {viewId: piece.viewId, from: piece.from, inset: piece.inset, placement: {position: null}}], room).rects[piece.viewId]!;
        return {
            size: {width: piece.placement.size?.width ?? width, height: piece.placement.size?.height ?? height},
            places: () => scenePlaces(piece),
            lift: (origin) => (piece.form === "stacked" ? liftPiece(piece, origin) : null),
            over: (place) => {
                cancelActiveLanding({keepLifted: true});
                const prev = props.scenes?.state.ephemeral.lifted ?? null;
                const sameActive = prev !== null && prev.viewId === piece.viewId && prev.landing === undefined;
                // 显式构造不含 `landing` 的对象，避免透传旧落回轮次导致旧动画收尾时把新拖动途中的浮窗误清。
                props.scenes?.actions.setLifted({
                    viewId: piece.viewId,
                    rect: sameActive ? prev.rect : null,
                    returning: place?.id === "stack",
                    ...(sameActive && prev.peek === true ? {peek: true} : {}),
                });
            },
        };
    },
    capture: () => {
        const lifted = props.scenes?.state.ephemeral.lifted ?? null;
        const rect = lifted === null ? null : measureFloatRect(lifted.viewId);
        capturedFloatDrag = lifted !== null && rect !== null ? {viewId: lifted.viewId, rect} : null;
    },
    end: ({kind, action}) => {
        const captured = capturedFloatDrag;
        capturedFloatDrag = null;
        const {lifted} = props.scenes?.state.ephemeral ?? {lifted: null};
        if (lifted === null) return;
        const from = captured?.viewId === lifted.viewId ? captured.rect : undefined;
        const stacking = kind === "committed" && action?.kind === "scene-dock" && action.id === "stack";
        // 拖回面板松手，或从面板拖出途中按 Esc / 原位取消：一律由浮窗本身飞回槽位，不交给滚动区里的卡片去飞（避免裁切与 0 高闪空）。
        if (stacking || (lifted.rect !== null && (kind === "cancelled" || kind === "no-action"))) {
            landWindow(lifted, {from});
            return;
        }
        props.scenes?.actions.setLifted(null);
        // 拖动已有浮窗途中按 Esc 取消：从取消时的手势位置平滑滑回拖动前的浮窗位置。
        if (kind === "cancelled" && from !== undefined) slideInto(lifted.viewId, from);
    },
};
/** 一扇浮窗的三层：外框、内容、窗头按钮，都是网格根的直接子元素、矩形一样。外框在最前。 */
function floatLayersOf(panelId: string): HTMLElement[] {
    const panel = CSS.escape(panelId);
    return ["data-leaf", "data-content-leaf", "data-float-chrome"].flatMap((name) => [...hostEl.value?.querySelectorAll<HTMLElement>(`[${name}="${panel}"]`) ?? []]);
}
/** 一扇场景浮窗的三层：外框、内容、窗头按钮。外框在最前。 */
function floatLayers(viewId: string): HTMLElement[] {
    return floatLayersOf(sceneFloatPanelId(viewId));
}
/** 写在一扇场景浮窗三层上的拖动样式（抓点与起止圆角/投影），不挂工作台根元素以免起拖触发整页重算样式。 */
type FloatDragStyle = {
    readonly panel: string;
    layers: HTMLElement[];
    readonly grab: GridDropPoint;
    readonly from: {readonly radius: string; readonly shadow: string} | null;
};
let floatDragStyle: FloatDragStyle | null = null;
let settlingFloatLayers: HTMLElement[] | null = null;
let floatDragStyleGen = 0;
function flushSettlingFloatStyle(): void {
    if (settlingFloatLayers === null) return;
    clearFloatDragStyle(settlingFloatLayers);
    settlingFloatLayers = null;
}
function writeFloatDragStyle(entry: FloatDragStyle): void {
    const layers = floatLayersOf(entry.panel);
    entry.layers = layers;
    const [frame] = layers;
    for (const layer of layers) {
        layer.style.setProperty("--part-grab-x", `${String(entry.grab.x)}px`);
        layer.style.setProperty("--part-grab-y", `${String(entry.grab.y)}px`);
        if (entry.from !== null && !layer.hasAttribute("data-float-chrome")) {
            layer.style.setProperty("--part-from-radius", entry.from.radius);
        }
    }
    // 投影只在外框层画，且外框层里没有卡片内容子树。
    if (entry.from !== null && frame !== undefined) frame.style.setProperty("--part-from-shadow", entry.from.shadow);
}
function clearFloatDragStyle(layers: ReadonlyArray<HTMLElement>, options: {readonly keepGrab?: boolean} = {}): void {
    for (const layer of layers) {
        if (!options.keepGrab) {
            layer.style.removeProperty("--part-grab-x");
            layer.style.removeProperty("--part-grab-y");
        }
        layer.style.removeProperty("--part-from-radius");
        layer.style.removeProperty("--part-from-shadow");
    }
}
/** 上一次用手从主视图里拿起来的是哪一张、多大：放下时（`commitDrop`）窗照这么大。 */
let pickedUp: {readonly viewId: string; readonly card: GridExtent; readonly radius: string; readonly shadow: string} | null = null;
/**
 * 拿起叠着的一张卡：它的窗就开在卡此刻的位置上，和卡一样大，里面的字不重新折行；画布放不下时才矮一些，矮掉的那截本来就在画布外面。
 * 拿的是叠在后面、只露出一截的那张时量不到它多高，按画布放得下的给，窗跟着内容长。
 */
function liftPiece({viewId}: ScenePiece, origin: GridDropPoint): {readonly panel: string; readonly rect: LayoutFloatRect} | null {
    cancelActiveLanding({keepLifted: true});
    const at = sceneCard(viewId);
    const canvas = state.value.extent;
    if (at === null || canvas === null) return null;
    const peek = at.dataset.sceneCardPeek !== undefined;
    // 露出的那一截两边各缩进一点，整张和放它的那一栏一样宽。
    const [top, box] = [at.getBoundingClientRect().top, (peek ? (at.parentElement ?? at) : at).getBoundingClientRect()];
    const card = heldCardSize({width: Math.round(box.width), height: peek ? canvas.height : Math.round(box.height)}, canvas);
    const rect = roundFloatRect({x: box.left - origin.x, y: top - origin.y, ...card});
    // 抬起从卡此刻的样子起：圆角与影子接着它的过渡（`WorkbenchSurface.vue`）。这里只读，写在 `markFloatMove`。
    const {borderTopLeftRadius: radius, boxShadow: shadow} = getComputedStyle(at);
    pickedUp = {viewId, card, radius, shadow};
    props.scenes?.actions.setLifted({viewId, rect, returning: true, ...(peek ? {peek} : {})});
    return {panel: sceneFloatPanelId(viewId), rect: peek ? {...rect, height: sceneFloatLayout.value?.rects[viewId]?.height ?? rect.height} : rect};
}
// 拿着的是只露出一截的那张：窗画出来才量得到内容多高，跟着改手里那扇的高。
watch(() => {
    const lifted = props.scenes?.state.ephemeral.lifted ?? null;
    return lifted?.peek === true ? (sceneFloatLayout.value?.rects[lifted.viewId]?.height ?? null) : null;
}, (height) => {
    const lifted = props.scenes?.state.ephemeral.lifted ?? null;
    if (height !== null && lifted !== null && lifted.rect !== null) props.layout.actions.previewFloat(sceneFloatPanelId(lifted.viewId), {...lifted.rect, height}, "move");
}, {flush: "sync"});
/**
 * 槽位在画布里的最终位置（视口坐标）：换页过渡（`.cp-swap-enter-active`）刚开始时祖先上还带着几像素的 `transform` 偏移，
 * 从 `getBoundingClientRect()` 里减去后，落点与过渡结束后的面板卡严丝合缝。
 */
function settledSlotRect(element: HTMLElement, stopAt: HTMLElement | null): {readonly left: number; readonly top: number; readonly width: number; readonly height: number} {
    const box = element.getBoundingClientRect();
    if (typeof DOMMatrix !== "function") return {left: box.left, top: box.top, width: box.width, height: box.height};
    let dx = 0;
    let dy = 0;
    for (let at: HTMLElement | null = element; at !== null && at !== stopAt; at = at.parentElement) {
        const transform = getComputedStyle(at).transform;
        if (transform && transform !== "none") {
            try {
                const matrix = new DOMMatrix(transform);
                if (Number.isFinite(matrix.m41) && Number.isFinite(matrix.m42)) {
                    dx += matrix.m41;
                    dy += matrix.m42;
                }
            } catch {
                // 模拟 DOM 或非常规 transform 字符串解析失败时忽略该层偏移，避免中断落回动画收尾。
            }
        }
    }
    return {left: box.left - dx, top: box.top - dy, width: box.width, height: box.height};
}
/** 当前在途的浮卡收回动画句柄：新起落回、起拖、切场景或卸载时统一取消并清理。 */
interface ActiveLanding {
    readonly turn: number;
    readonly viewId: string;
    readonly panel: string;
    moves: Animation[];
    layers: HTMLElement[];
}
let landings = 0;
let activeLanding: ActiveLanding | null = null;
let shellUnmounted = false;
function cancelActiveLanding(options: {readonly keepLifted?: boolean} = {}): void {
    const current = activeLanding;
    if (current === null) return;
    activeLanding = null;
    for (const move of current.moves) move.cancel();
    const layers = current.layers.length > 0 ? current.layers : floatLayersOf(current.panel);
    for (const layer of layers) layer.removeAttribute("data-part-landing");
    if (floatDragStyle?.panel !== current.panel) clearFloatDragStyle(layers);
    if (!options.keepLifted && props.scenes?.state.ephemeral.lifted?.landing === current.turn) {
        props.scenes.actions.setLifted(null);
    }
}
/**
 * 浮卡收回主视图：手里或悬停的那扇窗滑进让出来的地方，到位了才在同一帧换成面板里的那张卡；两处画的是同一张，换过去看不出来。
 * 右栏关着或槽位不可见时，向“本章剧情”按钮方向轻柔收淡退场，不瞬闪消失。
 * 返回是否启动了异步落回动画（减弱动效或缺少浮窗层时返回 false）。
 */
function landWindow(lifted: LiftedPart, options: {readonly from?: LayoutFloatRect; readonly restoreFocusTo?: string | null} = {}): boolean {
    const {scenes} = props;
    if (shellUnmounted || scenes === undefined) return false;
    // 同一张卡已在落回途中：忽略重复触发，不并发第二条动画，也不重算起止坐标。
    if (activeLanding !== null && activeLanding.viewId === lifted.viewId && scenes.state.ephemeral.lifted?.landing === activeLanding.turn) {
        return true;
    }
    cancelActiveLanding({keepLifted: true});
    const panel = sceneFloatPanelId(lifted.viewId);
    const layers = floatLayers(lifted.viewId);
    const [frame] = layers;
    const duration = frame === undefined ? 0 : motionMs(frame, "--motion-move");
    if (frame === undefined || duration <= 0) {
        scenes.actions.setLifted(null);
        if (floatDragStyle?.panel !== panel) clearFloatDragStyle(layers);
        return false;
    }
    const from = options.from ?? measureFloatRect(lifted.viewId);
    if (from === null) {
        scenes.actions.setLifted(null);
        if (floatDragStyle?.panel !== panel) clearFloatDragStyle(layers);
        return false;
    }
    // 会话收场或收回按钮提交前把窗留在原处，直到滑到位；实际渲染时 `sceneFloatLayout` 可能按画布边界夹取 `left`/`top`，下面启动动画前按实测 `offsetLeft`/`offsetTop` 补偿起点与终点差值，确保起飞首帧与落位末帧零跳变。
    const turn = ++landings;
    const handle: ActiveLanding = {turn, viewId: lifted.viewId, panel, moves: [], layers};
    activeLanding = handle;
    const landing: LiftedPart = {viewId: lifted.viewId, returning: true, landing: turn, rect: from};
    scenes.actions.setLifted(landing);
    const owns = (): boolean => !shellUnmounted && activeLanding === handle && scenes.state.ephemeral.lifted?.landing === turn;
    // 提交与收场在同一个同步段里，到这里已经知道是收回还是取消。
    void nextTick(async () => {
        let liveLayers: HTMLElement[] = layers;
        try {
            if (!owns()) return;
            const scene = activeScene.value;
            const home = scene === null ? undefined : scenePieces(scene, {...scenes.state.ephemeral, lifted: null}, state.value.extent?.width ?? windowWidth.value).find(({viewId}) => viewId === lifted.viewId);
            liveLayers = floatLayers(lifted.viewId).filter((layer) => layer.isConnected);
            handle.layers = liveLayers;
            const liveFrame = liveLayers[0];
            // 面板开着时收回结果是 `home.form === "stacked"`；面板关着时 `scenePieces` 不再列出已收回的分片（`home === undefined`）。
            // 只要它不再是 `"float"` 或 `"island"`，就说明这次收回已生效。
            if ((home !== undefined && home.form !== "stacked") || liveFrame === undefined) return;
            const canvasEl = hostEl.value?.querySelector<HTMLElement>("[data-workbench-surface]") ?? null;
            const canvas = canvasEl?.getBoundingClientRect() ?? null;
            if (canvas === null) return;
            // `sceneFloatLayout` / `keepVisible` 可能把靠近右缘或底缘的 `landing.rect` 夹回画布内：用实测 `offsetLeft`/`offsetTop` 补偿，避免首帧被夹回跳动及末帧偏离槽位。
            const actualLeft = liveFrame.offsetLeft;
            const actualTop = liveFrame.offsetTop;
            const startDx = from.x - actualLeft;
            const startDy = from.y - actualTop;
            const slot = hostEl.value?.querySelector<HTMLElement>(`[data-scene-slot="${CSS.escape(lifted.viewId)}"]`) ?? null;
            if (slot !== null) {
                const scrollBox = slot.closest<HTMLElement>("[data-cheat-scroll]");
                if (scrollBox !== null) {
                    const sb = scrollBox.getBoundingClientRect();
                    const raw = slot.getBoundingClientRect();
                    if (raw.width > 0 && (raw.top < sb.top || raw.bottom > sb.bottom)) slot.scrollIntoView({block: "nearest", behavior: "instant"});
                }
            }
            const to = slot === null ? undefined : settledSlotRect(slot, canvasEl);
            if (slot !== null && to !== undefined && to.width > 0) {
                // 刷新后未曾量过原高时槽位写的是估算高度：收回时同步成浮窗当前高度，避免先压矮再弹高。
                const estimated = slot.hasAttribute("data-scene-slot-estimated");
                const wanted = estimated ? from.height : (Number.parseFloat(slot.style.height) || to.height);
                if (estimated) slot.style.height = `${String(wanted)}px`;
                const height = Math.min(wanted, Math.max(SHELL_ISLAND_HEAD_HEIGHT, visibleBottom(slot) - to.top));
                const endDx = to.left - canvas.left - actualLeft;
                const endDy = to.top - canvas.top - actualTop;
                // 先一次性读完 `--ease-layout` 与各层 `offsetTop`，再批量写 `data-part-landing` 并启动动画，避免读写交错触发多余布局刷新。
                const easing = getComputedStyle(liveFrame).getPropertyValue("--ease-layout").trim() || "ease-out";
                const insetTops = liveLayers.map((layer) => layer.offsetTop - actualTop);
                for (const layer of liveLayers) layer.setAttribute("data-part-landing", "");
                handle.moves = liveLayers.map((layer, index) => {
                    const insetTop = insetTops[index] ?? 0;
                    const keyframes = [
                        {translate: `${String(startDx)}px ${String(startDy)}px`, width: `${String(from.width)}px`, height: `${String(Math.max(0, from.height - insetTop))}px`},
                        {translate: `${String(endDx)}px ${String(endDy)}px`, width: `${String(to.width)}px`, height: `${String(Math.max(0, height - insetTop))}px`},
                    ];
                    return layer.animate(keyframes, {duration, easing, fill: "forwards"});
                });
                // 浮窗里滚下去看过的，落回去时先回到开头：面板里的卡是从头画的。
                for (const scroller of liveLayers.flatMap((layer) => [...layer.querySelectorAll<HTMLElement>("[data-window-scroll]")])) scroller.scrollTo({top: 0, behavior: "smooth"});
            } else {
                // 右栏关着或目标槽位未显示：朝右栏入口轻柔收淡退场，不凭空瞬闪消失。
                const fast = motionMs(liveFrame, "--motion-fast") || duration;
                const easing = getComputedStyle(liveFrame).getPropertyValue("--ease-dialog-leave").trim() || "ease-in";
                const anchor = hostEl.value?.querySelector<HTMLElement>('[data-scene-action="cheat"]')?.getBoundingClientRect();
                const rawDx = anchor === undefined ? 36 : (anchor.left + anchor.width / 2) - (from.x + canvas.left + from.width / 2);
                const rawDy = anchor === undefined ? -12 : (anchor.top + anchor.height / 2) - (from.y + canvas.top + 22);
                const dist = Math.hypot(rawDx, rawDy);
                const scale = dist > 0 ? Math.min(44, dist * 0.22) / dist : 0;
                const glideX = Math.round(rawDx * scale);
                const glideY = Math.round(rawDy * scale);
                for (const layer of liveLayers) layer.setAttribute("data-part-landing", "");
                const keyframes = [
                    {translate: `${String(startDx)}px ${String(startDy)}px`, transform: "scale(1)", transformOrigin: "top right", opacity: 1},
                    {translate: `${String(startDx + glideX)}px ${String(startDy + glideY)}px`, transform: "scale(0.95)", transformOrigin: "top right", opacity: 0},
                ];
                handle.moves = liveLayers.map((layer) => layer.animate(keyframes, {duration: fast, easing, fill: "forwards"}));
            }
            await Promise.allSettled(handle.moves.map((move) => move.finished));
            if (!owns()) return;
            scenes.actions.setLifted(null);
            await nextTick();
            if (activeLanding !== handle || shellUnmounted) return;
            activeLanding = null;
            for (const move of handle.moves) move.cancel();
            for (const layer of liveLayers) layer.removeAttribute("data-part-landing");
            if (floatDragStyle?.panel !== panel) clearFloatDragStyle(liveLayers);
            if (options.restoreFocusTo != null) recoverFocus(panelLandings(options.restoreFocusTo));
        } finally {
            if (activeLanding === handle) {
                activeLanding = null;
                if (scenes.state.ephemeral.lifted?.landing === turn) scenes.actions.setLifted(null);
                for (const move of handle.moves) move.cancel();
                const targetLayers = liveLayers.length > 0 ? liveLayers : layers;
                for (const layer of targetLayers) layer.removeAttribute("data-part-landing");
                if (floatDragStyle?.panel !== panel) clearFloatDragStyle(targetLayers);
            }
        }
    });
    return true;
}
// 经命令（面板里“单独摆着 · 点此收回”或菜单取消勾选）把单张浮卡收回时，同步接入同一条滑回动画，避免浮窗瞬灭后面板卡从 0 高度闪出。
watch(() => {
    const scene = workbenchMode.value === "scene" ? activeScene.value : null;
    if (scene === null || props.scenes === undefined) return null;
    const width = state.value.extent?.width ?? windowWidth.value;
    const pieces = scenePieces(scene, {...props.scenes.state.ephemeral, lifted: null}, width);
    const mainId = pieces.find(({from}) => from === null)?.viewId ?? "";
    return {
        context: `${scene.id}\u0000${mainId}\u0000${zen.value === null ? "0" : "1"}\u0000${width < SCENE_NARROW_WIDTH ? "1" : "0"}`,
        forms: new Map(pieces.filter(({from}) => from !== null).map(({viewId, form}) => [viewId, form] as const)),
    };
}, (now, before) => {
    if (now === null || before == null || now.context !== before.context) {
        cancelActiveLanding();
        return;
    }
    if (props.scenes?.state.ephemeral.lifted != null) return;
    const retracted: string[] = [];
    for (const [viewId, prevForm] of before.forms) {
        const nextForm = now.forms.get(viewId);
        // 面板开着时收回变成 `"stacked"`；面板关着时 `scenePieces` 不再列出已收回分片（`nextForm === undefined`）。
        if (prevForm === "float" && (nextForm === "stacked" || nextForm === undefined)) retracted.push(viewId);
    }
    if (retracted.length === 1) landWindow({viewId: retracted[0]!, rect: null, returning: true});
}, {flush: "sync"});
/** 这个元素在滚动区里最多看得到哪里。 */
function visibleBottom(element: HTMLElement): number {
    let bottom = Infinity;
    for (let at = element.parentElement; at !== null && at !== hostEl.value; at = at.parentElement) {
        if (getComputedStyle(at).overflowY !== "visible") bottom = Math.min(bottom, at.getBoundingClientRect().bottom);
    }
    return bottom;
}
onMounted(() => {
    drag.value = createLayoutDrag({
        root: hostEl.value!,
        // 画出来的那份：场景里判定与预览都按场景的样子，提交仍落到布局文档（编辑器标签只有一份）。
        doc: () => props.layout.actions.effectiveDocument(),
        scene: () => (workbenchMode.value === "scene" ? sceneDragRules : null),
        catalog: () => catalog.value,
        policy: () => POLICY,
        projection: (of) => props.layout.actions.projectionOptions(of),
        extent: () => state.value.extent,
        maximized: () => state.value.maximized,
        enabled: () => state.value.ready,
        editorTabs: () => editorTabs.value,
        titleOnly: (panel) => titleOnlyPanelIds.value.has(panel),
        ownHead: (panel) => ownHeadBands.value.has(panel),
        sectors: () => props.dropSectors !== false,
        feel: () => props.dragFeel ?? "live",
        cardShrink: () => props.dragCardShrink ?? "strip",
        cardRefresh: () => props.dragCardRefresh ?? "display",
        grid: () => surface.value,
        showPreview: (next) => props.layout.actions.setLivePreview(next),
        moveGhost: (point) => feedback.value?.moveGhost(point),
        floats: () => props.layout.actions.floats(),
        markFloatMove: (panel, rect, grab) => {
            const gen = ++floatDragStyleGen;
            flushSettlingFloatStyle();
            if (panel === null) {
                props.layout.actions.previewFloat(null, null, "move");
                const active = floatDragStyle;
                floatDragStyle = null;
                if (active === null) return;
                // `onEnd` 紧接在本回调之后同步判定是否走 `landWindow`：延到 `nextTick` 再决定清理，避免提前撤掉落回过渡要用的起止圆角与投影。
                const layers = active.layers.length > 0 ? active.layers : floatLayersOf(active.panel);
                settlingFloatLayers = layers;
                void nextTick(() => {
                    if (floatDragStyleGen !== gen) return;
                    const lifted = props.scenes?.state.ephemeral.lifted ?? null;
                    if (lifted?.landing !== undefined && sceneFloatPanelId(lifted.viewId) === active.panel) {
                        settlingFloatLayers = null;
                        return;
                    }
                    clearFloatDragStyle(layers, {keepGrab: true});
                    // 放下成浮窗时保持抓点直到缩小过渡收尾，避免松手瞬间绕中心跳动；`nextTick` 时浏览器尚未为 `scale` 启动 CSS 过渡，等下一帧再查 `getAnimations()`。
                    requestAnimationFrame(() => {
                        if (floatDragStyleGen !== gen) return;
                        const [frame] = layers;
                        const settle = frame?.isConnected ? frame.getAnimations?.().find((animation) => "transitionProperty" in animation && animation.transitionProperty === "scale") : undefined;
                        if (settle === undefined) flushSettlingFloatStyle();
                        else void settle.finished.catch(() => undefined).then(() => {
                            if (floatDragStyleGen === gen) flushSettlingFloatStyle();
                        });
                    });
                });
                return;
            }
            if (floatDragStyle !== null && floatDragStyle.panel !== panel) {
                clearFloatDragStyle(floatDragStyle.layers);
                floatDragStyle = null;
            }
            cancelActiveLanding();
            // 抬起、落下的放大都绕着手抓住的那一点，不绕中心：只写到该场景浮窗的三层元素，不碰工作台根元素。
            if (grab !== undefined && isSceneFloatPanel(panel)) {
                const from = pickedUp !== null && panel === sceneFloatPanelId(pickedUp.viewId)
                    ? {radius: pickedUp.radius, shadow: pickedUp.shadow}
                    : null;
                const entry: FloatDragStyle = {panel, layers: [], grab, from};
                floatDragStyle = entry;
                writeFloatDragStyle(entry);
                // 从面板刚拿起的卡此刻三层尚未挂载；同一微任务补写后在首帧样式计算前到位，`@starting-style` 照常生效。
                if (entry.layers.length === 0) {
                    void nextTick(() => {
                        if (floatDragStyleGen === gen && floatDragStyle === entry) writeFloatDragStyle(entry);
                    });
                }
            }
            props.layout.actions.previewFloat(panel, rect ?? null, "move");
        },
        placeFloat: (panel, offset) => surface.value?.placeFloat(panel, offset),
        floatMinimum: (source) => {
            const home = findTab(effectiveDoc.value, source.tab)?.panel;
            const panel = home === undefined ? undefined : effectiveDoc.value.panels[home];
            // 只有这个标签的约束：工具视图按它声明的，不按来源面板别的标签的并。
            return panel === undefined ? {width: 0, height: 0} : panelConstraints({role: panel.role, tabs: panel.tabs.filter((tab) => tabKey(tab) === source.tab), active: source.tab}, null, catalog.value, state.value.extent?.width ?? 0).minimumSize;
        },
        commit: commitDrop,
    });
});
onBeforeUnmount(() => {
    shellUnmounted = true;
    cancelActiveLanding();
    floatDragStyleGen++;
    flushSettlingFloatStyle();
    if (floatDragStyle !== null) {
        clearFloatDragStyle(floatDragStyle.layers);
        floatDragStyle = null;
    }
    drag.value?.dispose();
});

const feedback = useTemplateRef<InstanceType<typeof WorkbenchDragFeedback>>("feedback");

/** 手势每帧发布；这里只取慢的两样，它们不变下游就不重算，整个外壳不跟着指针重渲染。 */
const dragSource = computed((): WorkbenchDragSource | null => {
    const source = drag.value?.session.state.value?.source ?? null;
    // 从主视图里拿起来的一张卡已经是一扇窗：和拖窗一样画，没有拖影，也不占标签的位置。
    const lifted = source?.kind === "tab" ? (props.scenes?.state.ephemeral.lifted ?? null) : null;
    return lifted === null ? source : {kind: "panel", panel: sceneFloatPanelId(lifted.viewId)};
});
const dragDrop = computed(() => drag.value?.session.state.value?.drop ?? null);

// 资源树的文件拖出树（输出 39）：那一场是资源树自己的会话，判定与反馈还在这里，同一份。
const fileDrops = new WeakMap<WorkbenchFileDrop, LayoutDragDrop>();
const shownFileDrop = shallowRef<LayoutDragDrop | null>(null);
// 只建一个：资源树按它的身份判断换没换外壳。
const fileDropHost: WorkbenchFileDropHost = {
    resolve: (point, top) => {
        const drop = drag.value?.fileDrop(point, top instanceof Element ? top : null) ?? null;
        if (drop === null) return null;
        const file: WorkbenchFileDrop = {action: drop.action, ...(drop.part === undefined ? {} : {part: drop.part}), key: dropKeyOf(drop.action, drop.part), label: dropLabel(drop)};
        fileDrops.set(file, drop);
        return file;
    },
    show: (drop) => {
        shownFileDrop.value = drop === null ? null : (fileDrops.get(drop) ?? null);
    },
    commit: (drop, addresses) => props.layout.actions.commitFiles(addresses, drop.action, drop.part),
};
useDropTarget(hostEl, [WORKBENCH_FILE_DROP], () => fileDropHost);

function ghostOf(source: WorkbenchDragSource): {readonly label: string; readonly icon?: string; readonly fileIcon?: CatppuccinIcon | null} | null {
    // 整窗本身就在跟手，没有拖影。
    if (source.kind === "panel") return null;
    if (source.kind === "container") {
        const entry =
            toolEntries.value.find((item) => item.id === source.container) ??
            headerEntries.value.find((item) => item.id === source.container) ??
            stripEntries.value.auxiliarybar.find((item) => item.id === source.container) ??
            stripEntries.value.panel.find((item) => item.id === source.container);
        return entry === undefined ? null : {label: entry.label, ...(entry.icon === null ? {} : {icon: entry.icon})};
    }
    const editorTab = editorTabIdOf(source.tab);
    if (editorTab !== null) return editorTabs.value?.ghost(editorTab) ?? null;
    const viewId = viewIdOf(source.tab);
    const declaration = viewId === null ? undefined : catalog.value.get(viewId);
    return declaration === undefined ? null : {label: text(declaration.title), icon: declaration.icon};
}

/**
 * 拖动中画什么，只在这里取。这个对象在指针下的落点变了就换（浮动的矩形每帧变），模板和插槽要读下面拆开的几个：
 * 插槽在 NestedGrid 的渲染里跑，直接读它的话每帧都是整个网格和所有面板头重渲染。
 */
const dragView = computed(() => presentDrag({
    live: drag.value?.live.active.value === true,
    source: dragSource.value,
    drop: dragDrop.value ?? shownFileDrop.value,
    lifted: drag.value?.live.card.value != null,
    shownAction: drag.value?.live.shownAction.value ?? null,
    rendered: renderedDoc.value,
    rejected: drag.value?.rejected.value === true,
}));

const dragPlaceholder = computed(() => dragView.value.placeholder);
watch([ideRosterMode, () => state.value.rail?.guestContainer === undefined && state.value.rail?.viewId != null, dragPlaceholder], ([mode, own, dragging]) => {
    if (!mode || !own || dragging !== null) rosterOpen.value = false;
});
const dragSlotPanel = computed(() => dragView.value.slotPanel);
const mergeTarget = computed(() => dragView.value.mergeTarget);
const mergeEntry = computed(() => dragView.value.mergeEntry);
const feedbackSectors = computed(() => dragView.value.feedbackSectors);
const feedbackPreview = computed(() => dragView.value.feedback.preview);
const feedbackKind = computed(() => dragView.value.feedback.kind);
const feedbackLabel = computed(() => {
    const {label} = dragView.value.feedback;
    return label === null ? "" : dropLabel(label);
});
/** 读屏与卡片头的落点文字。 */
const liveLabel = computed(() => {
    const {announce} = dragView.value.feedback;
    return announce === null ? "" : announce === "rejected" ? message("shell.drop.rejected") : dropLabel(announce);
});

/** 跟手的卡片：内容项拿起来了，拖影就不画了。 */
const liftedCard = computed(() => drag.value?.live.card.value ?? null);
const cardTitle = computed(() => (dragSource.value === null ? null : ghostOf(dragSource.value)));
const wantsGhost = computed(() => dragView.value.ghost);
/** 拖影的身份；位置经 `moveGhost` 写。 */
const dragGhost = computed(() => (wantsGhost.value ? cardTitle.value : null));
/** 正被拖着、入口条上留着位置的入口：只含被拖视图的那个容器的。 */
function entryPlaceholderIn(entries: ReadonlyArray<{readonly id: string; readonly viewId: string | null}>): string | null {
    const viewId = dragPlaceholder.value === null ? null : viewIdOf(dragPlaceholder.value);
    return viewId === null ? null : (entries.find((entry) => entry.viewId === viewId)?.id ?? null);
}
const toolPlaceholder = computed(() => entryPlaceholderIn(toolEntries.value));
/** 并入的盖层：矩形按预览算，来源收起时目标会动，盖层跟着过渡。 */
const mergeRect = computed(() => {
    const panel = mergeTarget.value;
    return panel === null ? null : (drag.value?.panelRectIn(renderedDoc.value, panel) ?? null);
});
const mergeStyle = computed(() => {
    const rect = mergeRect.value;
    return rect === null ? {} : {left: `${String(rect.left)}px`, top: `${String(rect.top)}px`, width: `${String(rect.right - rect.left)}px`, height: `${String(rect.bottom - rect.top)}px`};
});
const slotStyle = computed(() => {
    const slot = drag.value?.live.slot.value ?? null;
    return slot === null ? {} : {left: `${String(slot.x)}px`, top: `${String(slot.y)}px`, width: `${String(slot.width)}px`, height: `${String(slot.height)}px`};
});

function dropLabel(drop: LayoutDragDrop): string {
    return dropLabelOf(drop, message, (container) => [...toolEntries.value, ...stripEntries.value.auxiliarybar, ...stripEntries.value.panel].find((entry) => entry.id === container)?.label);
}

const sectorLabels = computed(() => ({
    left: message("shell.drop.sector.left"),
    right: message("shell.drop.sector.right"),
    top: message("shell.drop.sector.top"),
    bottom: message("shell.drop.sector.bottom"),
    whole: message("shell.drop.insert"),
    center: message("shell.drop.addTab"),
}));

/** 呈现降级写在外壳根上（“失败与恢复”）：被收走的面板，压到编辑组时再加一条；记录不合骨架回落了也写一条。 */
const diagnostics = computed(() => {
    const {removed, squeezed} = state.value.collapse;
    return [...removed].map((panel) => `放不下，收走 ${panel}`).concat(squeezed ? ["放不下，压缩编辑组"] : [], state.value.outsideSkeleton ? ["布局记录不合骨架，已用默认布局"] : [], state.value.recordRepairs.length > 0 ? [`布局记录有不认的值，已按缺省读：${state.value.recordRepairs.join("; ")}`] : []).join(" | ");
});

/** 布局里的面板，给外壳根写个数：e2e 和排障用。 */
const panelCount = computed(() => treeLeaves(doc.value.tree.root).filter((leaf) => doc.value.panels[leaf.id] !== undefined).length);
</script>

<template>
    <div ref="hostEl" class="workbench-shell-host" tabindex="-1" @focusin="onHostFocusIn" @contextmenu="onOwnHeadContextMenu" @keydown.esc.capture="onZenKeyCapture" @keydown.esc="onSceneFloatEscape">
        <div
            class="workbench-shell"
            data-workbench-shell
            :style="{'--workbench-corner-reserve': `${cornerReserve}px`, '--workbench-float-reserve': `${floatReserve}px`}"
            :data-workbench-mode="workbenchMode ?? 'ide'"
            :data-workbench-mode-ready="scenes === undefined || scenes.state.ready ? 'true' : undefined"
            :data-workbench-scene="workbenchMode === 'scene' ? (activeScene?.id ?? '') : undefined"
            :data-scene-transition="sceneTransition.effectiveMode.value"
            :data-scene-transition-active="sceneTransition.active.value ? 'true' : undefined"
            :data-scene-transition-dir="sceneTransition.lastDirection.value"
            :data-scene-transition-sidebar="sceneTransition.lastSidebarKind.value"
            :data-layout-diagnostics="diagnostics"
            :data-panel-count="panelCount"
            :data-zen="zen === null ? undefined : ''"
        >
            <div class="workbench-shell__titlebar-slot" data-shell-titlebar :style="{height: titlebarHeight}" :inert="zen !== null">
                <WorkbenchTitleBar
                    v-if="chrome !== undefined"
                    :project="project"
                    :book="chrome.book()"
                    :menus="titleMenus"
                    :search-shortcut="chrome.searchShortcut()"
                    :layout="layoutButtons"
                    :items="chrome.titleEntries(resolver)"
                    :shelf="shelfTitle"
                    :mode="workbenchMode"
                    :scenes="titleBarScenes"
                    :active-scene-id="activeScene?.id"
                    :appearance="appearance"
                    :settings="settingsEntry"
                    :account="chrome.account?.() ?? null"
                    :bot-waiting="otherBotWaiting"
                    @run="(command, args) => run(command, {...args})"
                    @search="run(OPEN_COMMANDS_ID)"
                    @toggle-part="(part) => run(SET_PART_HIDDEN_COMMAND, {part})"
                    @open-book="openBook"
                    @open-project="run(OPEN_PROJECT_COMMAND)"
                    @back-to-shelf="run(BACK_TO_SHELF_COMMAND)"
                    @toggle-settings="run(TOGGLE_SETTINGS_COMMAND)"
                    @focus-waiting-bot="run(FOCUS_WAITING_BOT_COMMAND)"
                    @run-item="(id) => chrome?.runItem(id)"
                    @select-scene="(sceneId) => run(SELECT_SCENE_COMMAND, {sceneId})"
                    @set-mode="(mode) => run(SET_MODE_COMMAND, {mode})"
                    @set-appearance="(next) => run(SWITCH_APPEARANCE_COMMAND, {appearance: next})"
                />
                <div v-else class="workbench-shell__titlebar">
                    <span class="workbench-shell__app">NeuroBook</span>
                    <span v-if="project !== null" class="workbench-shell__project">{{ project }}</span>
                </div>
            </div>
            <div class="workbench-shell__surface-wrap">
                <button
                    v-if="floatingSidebarExpandShown && zen === null"
                    type="button"
                    class="workbench-shell__sidebar-expand nb-ui-focus-ring"
                    :aria-label="message('titlebar.expandSidebar')"
                    :title="message('titlebar.expandSidebar')"
                    data-scene-sidebar-expand
                    @click="expandSceneSidebar"
                >
                    <span class="i-lucide-panel-left-open size-4" aria-hidden="true"></span>
                </button>
                <div
                    v-if="floatingStageActionsShown"
                    class="workbench-shell__stage-actions"
                    :style="floatingStageActionsStyle"
                    data-scene-stage-actions
                >
                    <SceneActionStrip
                        :actions="sceneActions"
                        :compact="windowWidth < 560"
                        floating
                        @run="runSceneAction"
                    />
                </div>
                <WorkbenchSurface
                    ref="surface"
                    class="workbench-shell__surface"
                :style="{marginInlineEnd: `${String(companionYield)}px`}"
                :doc="renderedDoc"
                :projection="layout.actions.renderedPresentation()"
                :lifted="liftedCard"
                :dragging="dragSource !== null"
                :gesturing="state.railPreview !== null || sceneTransition.suppressGridMotion.value || zenSwitching"
                :floats="layout.actions.floats()"
                :data-drag-feel="drag?.live.active.value === true ? 'live' : 'indicator'"
                :data-live-preview="drag?.live.previewKey.value ?? 'none'"
                :maximized="state.maximized"
                :disabled="!state.ready"
                :title-only-panels="titleOnlyPanelIds"
                :paper-panels="paperPanels"
                :own-heads="ownHeads"
                :slot-panel="dragSlotPanel"
                :scene-hidden="state.sceneRemoved"
                :scene-parts="scenePartPanels"
                :stage-panel="stagePanel"
                :headless-editor-panels="headlessEditorPanels"
                :bare="zen !== null"
                :swap="regionSwap"
                context-key="workbench"
                @extent="onExtent"
                @card-spacing="(spacing) => layout.actions.acceptCardSpacing(spacing)"
                @presented="(sizes) => layout.actions.acceptPresented(sizes)"
                @preview="(sizes) => layout.actions.acceptPreview(sizes)"
                @gesture-commit="commitGesture"
                @focus-panel="(panel) => layout.actions.focusPanel(panel)"
                @raise-float="(panel) => layout.actions.raiseFloat(panel)"
                @content-parked="onContentParked"
                @issues="(issues) => reportGridIssues(issues)"
            >
                <template #activitybar="{joined}">
                    <WorkbenchToolStrip
                        :joined="joined"
                        :label="message('shell.activityBar')"
                        :more-label="message('common.more')"
                        :entries="toolEntries"
                        :placeholder="toolPlaceholder"
                        :highlighted="mergeEntry"
                        :slide-token="slides.sidebar"
                        :items="stripItems"
                        :drag-hint="message('shell.drag.hint')"
                        @select="(id) => selectRegionEntry('sidebar', id)"
                        @run-item="(id) => chrome?.runItem(id)"
                        @context-menu="openContainerMenu"
                    />
                </template>
                <!-- 右轨（输出 50）：右栏的容器入口，和活动栏同一个组件；点、拖、右键同活动栏的上段。 -->
                <template #rail="{joined}">
                    <WorkbenchToolStrip
                        region="auxiliarybar"
                        :side="railSide"
                        :joined="joined"
                        :label="message('shell.auxiliaryRail')"
                        :more-label="message('common.more')"
                        :entries="stripEntries.auxiliarybar"
                        :placeholder="entryPlaceholderIn(stripEntries.auxiliarybar)"
                        :highlighted="mergeEntry"
                        :slide-token="slides.auxiliarybar"
                        :drag-hint="message('shell.drag.hint')"
                        :segment="railSegment"
                        @select="(id) => selectRegionEntry('auxiliarybar', id)"
                        @context-menu="openContainerMenu"
                        @segment-elements="setRailElements"
                        @segment-width-preview="(width) => layout.actions.previewRailWidth(width)"
                        @segment-width-commit="commitRailWidth"
                    />
                </template>
                <template #statusbar>
                    <WorkbenchSceneBottomBar
                        v-if="workbenchMode === 'scene'"
                        :zen="sceneBottomBarZen"
                        :stats-available="statsAvailable"
                        :panel-hidden="!panelVisible"
                        :panel-toggle-disabled="!state.ready"
                        :activity="sceneBottomBarActivity"
                        :unread-notifications="unreadNotifications ?? 0"
                        @toggle-zen="run(TOGGLE_ZEN_COMMAND)"
                        @open-stats="run(STATS_SHOW_COMMAND)"
                        @toggle-panel="run(SET_PART_HIDDEN_COMMAND, {part: 'panel', hidden: panelVisible})"
                        @open-activity="openSceneActivity"
                        @open-notifications="run(OPEN_VIEW_COMMAND, {viewId: NOTIFICATIONS_VIEW})"
                    />
                    <WorkbenchStatusBar
                        v-else
                        :project="project"
                        :panel-hidden="!panelVisible"
                        :panel-toggle-disabled="!state.ready"
                        :problems="statusProblems"
                        :items="chrome?.statusEntries(resolver) ?? []"
                        :external-quota="externalQuota ?? null"
                        :local-service="localService ?? null"
                        @run-item="(id) => chrome?.runItem(id)"
                        :unread-notifications="unreadNotifications ?? 0"
                        @open-notifications="run(OPEN_VIEW_COMMAND, {viewId: NOTIFICATIONS_VIEW})"
                        @refresh-external-quota="onRefreshExternalQuota?.()"
                        @open-external-quota-settings="onOpenExternalQuotaSettings?.()"
                        @adopt-local-service="onAdoptLocalService?.()"
                        @open-local-service-settings="onOpenLocalServiceSettings?.()"
                        @toggle-panel="run(SET_PART_HIDDEN_COMMAND, {part: 'panel', hidden: panelVisible})"
                        @retry="layout.actions.retry()"
                        @discard="layout.actions.discard()"
                    />
                </template>
                <template #empty-region>
                    <div class="workbench-shell__empty-region" data-empty-region>{{ message("shell.emptyRegion") }}</div>
                </template>
                <template #head="{panelId, idPrefix}">
                    <template v-if="renderedDoc.panels[panelId]?.role === 'editor'">
                        <component :is="editorArea.head" v-if="editorArea !== null" :key="editorArea.id" :panel-id="panelId" :dragging-tab="dragPlaceholder" :leading-action="editorLeadingAction(panelId)" :frame-actions="editorFrameActions(panelId)" :scene-mode="workbenchMode === 'scene'" :scene-actions="editorSceneActions(panelId)" :focus="focusEditor || stagePanel === panelId" :strip="editorPanelStrip(panelId)" :tab-shown="editorTabShown" @scene-action="runSceneAction" />
                    </template>
                    <WorkbenchPanelHead v-else v-bind="toolHeadProps(panelId, idPrefix)" v-on="toolHeadEvents(panelId)" @vue:mounted="onHeadMounted(panelId)">
                        <template v-if="headActions.has(panelId)" #actions>
                            <TitleActions :model="headActions.get(panelId)!.model" :identity="viewIdentity(headActions.get(panelId)!.viewId)" :more-label="message('shell.moreActions')" @run="(key) => runViewAction(headActions.get(panelId)!.viewId, key)" />
                        </template>
                        <template v-if="stageAuxSceneActionPanel === panelId" #scene-actions>
                            <SceneActionStrip :actions="sceneActions" :compact="windowWidth < 460" :divider="true" @run="runSceneAction" />
                        </template>
                    </WorkbenchPanelHead>
                </template>
                <template #strip="{region, merged, idPrefix}">
                    <WorkbenchAuxiliaryHeader
                        v-if="region === 'auxiliarybar'"
                        :entries="headerEntries"
                        :labels="headerLabels"
                        :menu-open="moveMenu !== null || containerMenu !== null"
                        :drag-hint="message('shell.drag.hint')"
                        :placeholder="entryPlaceholderIn(headerEntries)"
                        :highlighted="mergeEntry"
                        @select="(id: string) => selectRegionEntry('auxiliarybar', id)"
                        @context-menu="openHeaderMenu"
                        @pin="pinEntry"
                    />
                    <WorkbenchRegionStrip
                        v-else
                        :region="region"
                        :label="message('shell.regionStrip.panel')"
                        :more-label="message('common.more')"
                        :entries="stripEntriesOf(region)"
                        :head-min-width="merged === null ? 0 : headOwnReserve(merged)"
                        :slide-token="slides[region]"
                        :drag-hint="message('shell.drag.hint')"
                        :placeholder="entryPlaceholderIn(stripEntriesOf(region))"
                        :highlighted="mergeEntry"
                        @select="(id) => selectRegionEntry(region, id)"
                        @context-menu="(id, at) => openStripMenu(region, merged, id, at)"
                    >
                        <!-- 并进来的那一节的头：同分节的头，以面板为 key，换了并进来的那一节就是新的头（head-slots 先 null 再给新的、焦点交接）。 -->
                        <!-- 底部面板的入口写着容器的标题，并进来的头不再写一遍（输出 47）。 -->
                        <WorkbenchPanelHead v-if="merged !== null" :key="merged" v-bind="toolHeadProps(merged, idPrefix)" :title-in-entry="region === 'panel'" v-on="toolHeadEvents(merged)" @vue:mounted="onHeadMounted(merged)">
                            <template v-if="headActions.has(merged)" #actions>
                                <TitleActions :model="headActions.get(merged)!.model" :identity="viewIdentity(headActions.get(merged)!.viewId)" :more-label="message('shell.moreActions')" @run="(key) => runViewAction(headActions.get(merged)!.viewId, key)" />
                            </template>
                        </WorkbenchPanelHead>
                    </WorkbenchRegionStrip>
                </template>
                <template #lifted-head>
                    <div class="workbench-shell__card-head" data-drag-card-head>
                        <template v-if="cardTitle !== null">
                            <span v-if="cardTitle.icon !== undefined" class="workbench-shell__card-icon" :class="cardTitle.icon" aria-hidden="true"></span>
                            <FileIcon v-else-if="cardTitle.fileIcon != null" :icon="cardTitle.fileIcon" />
                            <span class="workbench-shell__card-title">{{ cardTitle.label }}</span>
                        </template>
                        <span class="workbench-shell__card-hint" data-drag-card-hint aria-hidden="true">{{ liveLabel }}</span>
                    </div>
                </template>
                <!-- 插槽始终传，条件写在里面：条件插槽编译成动态插槽，外壳每渲一次表面都要跟着更新。 -->
                <template #overlay>
                    <template v-if="drag?.live.active.value === true">
                        <div v-if="drag.live.slot.value !== null" class="workbench-shell__slot" data-live-slot :style="slotStyle"></div>
                        <!-- 按目标换元素：换目标时不从上一块滑过来，在新的这块淡入。 -->
                        <!-- 不写字：落点的文字在卡片头上，盖层中间的字压在内容上，指针在中央时还被卡片挡住。 -->
                        <div v-if="mergeRect !== null" :key="mergeTarget ?? ''" class="workbench-shell__merge" data-live-merge :data-live-merge-panel="mergeTarget" :style="mergeStyle"></div>
                    </template>
                </template>
                <template #float-chrome="{id, rect}">
                    <FloatWindowHandles
                        :rect="rect"
                        :min="layout.actions.floatBounds(id).min"
                        :max="layout.actions.floatBounds(id).max"
                        move-icon-class="i-lucide-grip-horizontal"
                        @preview="(next) => layout.actions.previewFloat(next === null ? null : id, next)"
                        @commit="(next, direction) => resizeFloat(id, next, direction)"
                        @move="(position) => moveFloat(id, position)"
                    />
                    <WorkbenchFloatRailHandle
                        v-if="floatRailHandles.has(id)"
                        v-bind="floatRailHandles.get(id)!"
                        @preview="(width) => layout.actions.previewFloatRailWidth(id, width)"
                        @commit="(width) => layout.actions.commitFloatRailWidth(id, width)"
                    />
                </template>
                <template #own-head="{panelId: id, idPrefix, actionsShown}">
                    <!-- 视图自绘头（views.md 输出 19 的“自绘头”）：盖在视图之上的一条，在内容里，焦点与 F6 算这块面板；窗口零件层的缩放带仍在它上面。 -->
                    <WorkbenchPanelHead
                        v-bind="toolHeadProps(id, idPrefix)"
                        :own-head="{band: ownHeadBands.get(id) ?? 0}"
                        :actions-shown="actionsShown"
                        v-on="toolHeadEvents(id)"
                        @own-head-inset="(width: number) => ownHeadInsets.set(id, width)"
                        @vue:mounted="onHeadMounted(id)"
                    >
                        <template v-if="headActions.has(id)" #actions>
                            <TitleActions :model="headActions.get(id)!.model" :identity="viewIdentity(headActions.get(id)!.viewId)" :more-label="message('shell.moreActions')" @run="(key) => runViewAction(headActions.get(id)!.viewId, key)" />
                        </template>
                    </WorkbenchPanelHead>
                </template>
                <template #content="{contentKey, panelId}">
                    <template v-if="viewIdOf(contentKey) === null">
                        <component :is="editorArea.group" v-if="editorArea !== null" :key="editorArea.id" :panel-id="panelId" :tab-id="editorTabIdOf(contentKey)" :context="editorContextOf(panelId)" data-workbench-editor-area />
                        <div v-else class="workbench-shell__welcome">
                            <h1>NeuroBook</h1>
                            <!-- 这块编辑组有标签时写的是原因（输出 34）：编辑器撤回了，标签还在，再次交付后恢复。 -->
                            <p>{{ (renderedDoc.panels[panelId]?.tabs.length ?? 0) > 0 ? message("shell.editorUnavailable") : welcome }}</p>
                        </div>
                    </template>
                    <div v-else-if="!catalog.has(viewIdOf(contentKey)!)" class="workbench-shell__missing" role="status" data-view-missing>
                        <span>{{ message("shell.missing.view", {viewId: viewIdOf(contentKey)!}) }}</span>
                        <button type="button" class="workbench-shell__missing-close nb-ui-focus-ring" @click="layout.actions.closeTab(contentKey)">{{ message("shell.missing.close") }}</button>
                    </div>
                    <!-- 禅模式的目录送进抽屉里：只搬元素，不重建实例；外层壳始终保留同一结构，切模式时不卸载视图实例。 -->
                    <Teleport v-else-if="viewFrameOf(contentKey) !== null" :to="outletOf(viewIdOf(contentKey))" :disabled="outletOf(viewIdOf(contentKey)) === null">
                        <div class="workbench-shell__view-host">
                            <div class="workbench-shell__view-body">
                                <WorkbenchViewFrame v-bind="viewFrameOf(contentKey)!.props" v-on="viewFrameOf(contentKey)!.on" />
                            </div>
                        </div>
                    </Teleport>
                </template>
                </WorkbenchSurface>
            </div>
        </div>
        <!-- 搭子是固定定位的浮层，不在网格里：首次挂出后用 v-show + inert + content-visibility 保活，避免热切反复卸载重建。 -->
        <div
            v-if="companionMounted && scenes !== undefined"
            v-show="companionShown"
            ref="companionLayer"
            class="workbench-shell__companion"
            :class="[companionShown ? 'contents' : 'workbench-shell__companion--parked', {'workbench-shell__companion--zen': zen !== null}]"
            :inert="!companionShown"
            :aria-hidden="!companionShown ? 'true' : undefined"
            :style="{'--workbench-companion-shift': `${sceneIslandView !== null && liftedCard?.key === viewKey(sceneIslandView) ? 0 : companionShift}px`}"
            @keydown.esc="onCompanionEscape"
        >
            <component
                :is="companionHost"
                :mode="companionMode"
                :position="scenes.state.companion.position"
                :size="companionSpot?.size ?? sceneFloatLayout?.companionSize ?? scenes.state.companion.size ?? null"
                :anchor="companionSpot?.anchor ?? null"
                :dockable="companionDockable"
                :top-inset="floatTopInset"
                :bottom-inset="companionBottomInset"
                :orb-left-inset="companionOrbLeftInset"
                :orb-right-inset="companionOrbRightInset"
                :orb-top-inset="companionOrbTopInset"
                :active="companionShown"
                data-workbench-companion
                @update:mode="(next: CompanionMode) => scenes?.actions.setCompanionMode(next)"
                @update:position="(next: CompanionPosition) => scenes?.actions.setCompanionPosition(next)"
                @update:size="(next: CompanionSize) => scenes?.actions.setCompanionSize(next)"
                @update:dockedWidth="(width: number) => (companionDockedWidth = width)"
                @expand="scenes.actions.expandCompanion()"
            />
        </div>
        <WorkbenchZenDirectory
            v-if="zen !== null && zenDirectoryView !== null"
            :open="zen.directory"
            :label="text(catalog.get(zenDirectoryView)!.title)"
            :view-head="instances.headOf(zenDirectoryView)?.align ?? null"
            @close="setZenDirectory(false)"
            @body="(element) => (zenDirectoryBody = element)"
            @head-slots="(slots) => (zenDirectorySlots = slots)"
        />
        <WorkbenchZenBar
            v-if="zen !== null"
            :chapter="zenChapter"
            :directory-open="zen.directory"
            :previous="zenCommand(zenDecl?.previous)"
            :next="zenCommand(zenDecl?.next)"
            :find="zenCommand(zenDecl?.find)"
            :counts="zenCounts"
            :actions="zenActions"
            :companion="companionShown ? zen.companion : null"
            :marks-hidden="zen.marksHidden"
            :marks-tool="editorArea === null || zenPanel === null ? null : {component: editorArea.titleTool, panelId: zenPanel}"
            :marks-title="withShortcut(message('shell.zen.marksShown'), TOGGLE_ZEN_MARKS_COMMAND)"
            :exit-title="withShortcut(message('shell.zen.exitTitle'), TOGGLE_ZEN_COMMAND)"
            :paper="(zenLineChars ?? 'preset') === 'preset' ? (zenPaper ?? 'standard') : null"
            :focus-paragraph="zenFocusParagraph === true"
            :center-line="zenCenterLine === true"
            :appearance="appearance ?? 'light'"
            @toggle-directory="setZenDirectory(!zen.directory)"
            @previous="run(zenDecl?.previous ?? '')"
            @next="run(zenDecl?.next ?? '')"
            @find="run(zenDecl?.find ?? '')"
            @run-action="(id) => chrome?.runSceneAction(sceneActionDecls, id)"
            @toggle-companion="run(TOGGLE_COMPANION_COMMAND)"
            @toggle-marks="run(TOGGLE_ZEN_MARKS_COMMAND)"
            @exit="run(TOGGLE_ZEN_COMMAND)"
            @update:paper="(paper) => setZenPage?.({paper})"
            @update:focus-paragraph="(focusParagraph) => setZenPage?.({focusParagraph})"
            @update:center-line="(centerLine) => setZenPage?.({centerLine})"
            @layout-closed="focusManuscript"
            @set-appearance="(next) => run(SWITCH_APPEARANCE_COMMAND, {appearance: next})"
        />
        <component :is="editorArea.host" v-if="editorArea !== null" :key="editorArea.id" :attach-tab-drag="attachEditorDrag" />
        <Popover
            v-if="ideRosterMode"
            :open="rosterOpen && rosterAnchor !== null"
            :anchor="rosterAnchor"
            side="bottom"
            align="start"
            :side-offset="6"
            :label="headerLabels.roster"
            content-class="workbench-auxiliary-roster"
            data-auxiliary-roster
            @update:open="(open: boolean) => (rosterOpen = open)"
        >
            <div class="workbench-auxiliary-roster__box">
                <div ref="rosterHead" class="workbench-auxiliary-roster__head"></div>
                <div ref="rosterMain" class="workbench-auxiliary-roster__main"></div>
                <div ref="rosterFoot" hidden></div>
            </div>
        </Popover>
        <ContextMenu :open="moveMenu !== null" :x="moveMenu?.x ?? 0" :y="moveMenu?.y ?? 0" :items="moveMenuItems" @request-close="closeMoveMenu" />
        <ContextMenu :open="containerMenu !== null" :x="containerMenu?.x ?? 0" :y="containerMenu?.y ?? 0" :items="containerMenuItems" @request-close="closeContainerMenu" />
        <WorkbenchDragFeedback ref="feedback" :ghost="dragGhost" :preview="feedbackPreview" :label="feedbackLabel" :kind="feedbackKind" :sectors="feedbackSectors" :sector-labels="sectorLabels" :live-status="liveLabel" />
    </div>
</template>

<!-- 名单浮层经 Teleport 送到页面根上，定宽定高零跳变，不放入 scoped 样式。 -->
<style>
.workbench-auxiliary-roster {
    width: min(340px, calc(100vw - 20px));
    height: min(540px, calc(var(--reka-popover-content-available-height) - 24px));
    min-height: 240px;
    padding: 0;
    border-radius: var(--radius-dialog);
    overflow: hidden;
}

.workbench-auxiliary-roster__box {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.workbench-auxiliary-roster__head:not(:empty) {
    display: flex;
    flex: none;
    align-items: center;
    padding: 8px 10px 4px;
}

.workbench-auxiliary-roster__main {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
}
</style>

<style scoped>
/* 收着的搭子：右岛开着时停在岛的左边（`companionShift`）。 */
.workbench-shell__companion--parked {
    display: none;
    content-visibility: hidden;
}

/* 禅模式里收着的写作助手不留胶囊：打开它在顶条上。 */
.workbench-shell__companion--zen :deep([data-floating-shell-collapsed]) {
    display: none;
}

/* 仅对未自管悬浮球坐标的第三方收起胶囊保留右岛平移；带 `[data-companion-orb]` 的悬浮球直接消费 `orbRightInset` 以防左侧吸附被推离视口。 */
.workbench-shell__companion :deep([data-floating-shell-collapsed]:not(:has([data-companion-orb]))) {
    translate: calc(var(--workbench-companion-shift, 0px) * -1) 0;
    transition: translate var(--motion-layout) var(--ease-layout);
}

/* 卡片的头：跟手的内容上面那一条。 */
.workbench-shell__card-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding-inline: 10px;
    border-bottom: 1px solid var(--divider);
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.workbench-shell__card-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-shell__card-hint {
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

/* 空位：缺省什么都不画，放下才有卡片（输出 38）；边框和底是主题能给的令牌。 */
.workbench-shell__slot {
    position: absolute;
    top: 0;
    left: 0;
    box-sizing: border-box;
    border: 1px solid var(--layout-slot-border);
    border-radius: var(--layout-card-radius);
    background: var(--layout-slot-fill);
    pointer-events: none;
}

/* 并入：目标变暗加内描边。来源收起时目标会动，过渡和外框同一条曲线、同样用 left/top（见 nb-layout 的 `gridRectStyle`）；样式走令牌，主题能换。 */
.workbench-shell__merge {
    position: absolute;
    top: 0;
    left: 0;
    box-sizing: border-box;
    border-radius: var(--layout-card-radius);
    background: var(--layout-merge-fill);
    box-shadow: inset 0 0 0 var(--layout-merge-border-width) var(--layout-merge-border);
    pointer-events: none;
    transition:
        left var(--motion-layout) var(--ease-layout),
        top var(--motion-layout) var(--ease-layout),
        width var(--motion-layout) var(--ease-layout),
        height var(--motion-layout) var(--ease-layout);
    animation: workbench-shell-merge-in var(--motion-fast) var(--ease-layout);
}

@keyframes workbench-shell-merge-in {
    from {
        opacity: 0;
    }
}

.workbench-shell-host {
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    outline: none;
}

/* 外壳根是卡片之间露出的窗体底：主题给 --shell-ground；平铺的主题不给，与部件同一块面板底色。 */
.workbench-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--shell-ground, var(--panel-surface));
    color: var(--text-main);
    font-family: var(--font-ui);
}

/* 只剩一张纸：卡片的缝、圆角、软边与投影都不要（几何那一半由表面的 `bare` 管）。 */
.workbench-shell[data-zen] {
    --shell-gap: 0px;
    --shell-gap-block: 0px;
    --shell-island-line-width: 0px;
    --shell-card-radius: 0px;
    --shell-island-shadow: none;
    --shell-card-shadow: none;
    background: var(--zen-desk, var(--bg-main));
}

/* 收起的侧栏与编辑区之间仍各占 1px 分隔线：露出与稿面同色的桌面，也不让窗口边上拖得动它。 */
.workbench-shell[data-zen] :deep(.nb-grid-sash) {
    visibility: hidden;
}

/* 收起的栏还占着 1 像素的分隔线：稿纸铺过去，底下不露一道桌面。 */
.workbench-shell[data-zen] :deep(.nb-grid-content:has(.markdown-control-root[data-zen])) {
    inset: 0 !important;
    width: auto !important;
    height: auto !important;
}

.workbench-shell[data-zen] :deep(.nb-grid-content:has(.markdown-control-root[data-zen]) > .nb-grid-content__body) {
    width: 100% !important;
    height: 100% !important;
}

.workbench-shell__titlebar-slot {
    flex: none;
    min-width: 0;
    overflow: hidden;
}

.workbench-shell__surface-wrap {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.workbench-shell__surface {
    flex: 1 1 auto;
    min-height: 0;
    transition: margin-inline-end var(--motion-move) var(--ease-layout);
}

/* 画布自己写了 `width: 100%`：停靠的搭子靠外侧边距让位，宽度要改回 `auto`，边距才会收窄画布而不是把它推出去。 */
.workbench-shell__surface-wrap > .workbench-shell__surface {
    width: auto;
}

/* 无标签条的主舞台场景（编排、扮演）左栏收起时，在主区左上角自然露出的轻盈展开钮（方案 A）。 */
.workbench-shell__sidebar-expand {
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
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.workbench-shell__sidebar-expand:hover {
    border-color: var(--border-strong);
    background: var(--panel-surface);
    color: var(--text-main);
}

/* 无标签空画布或无标签条主舞台右上角原位浮放的场景动作承接位（与有标签时标签条右端同坐标）。 */
.workbench-shell__stage-actions {
    position: absolute;
    top: calc(var(--shell-gap-block, 0px) + var(--shell-island-line-width, 0px) + 9px);
    right: var(--scene-stage-actions-right, calc(var(--shell-gap, 0px) + var(--shell-island-line-width, 0px) + 8px));
    z-index: 20;
    display: inline-flex;
    align-items: center;
}

.workbench-shell__view-host {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
}

.workbench-shell__view-body {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
}

@media (prefers-reduced-motion: reduce) {
    .workbench-shell__surface,
    .workbench-shell__sidebar-expand {
        transition: none;
    }
}

.workbench-shell__titlebar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 100%;
    padding-inline: var(--space-3);
    font-size: var(--text-xs);
}

.workbench-shell__app {
    font-weight: 600;
}

.workbench-shell__project {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-shell__missing {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-3);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.workbench-shell__missing-close {
    color: var(--accent-text);
}

/* 打开着的空区域（ADR 0050）：整块卡片里正中一句提示，没有头；整块是落点，提示不接指针。 */
.workbench-shell__empty-region {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: var(--space-3);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-align: center;
    pointer-events: none;
}

.workbench-shell__welcome {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    height: 100%;
    padding: var(--space-4);
    text-align: center;
}

.workbench-shell__welcome h1 {
    margin: 0;
    font-size: var(--text-lg);
}

.workbench-shell__welcome p {
    margin: 0;
    max-width: 40rem;
    color: var(--text-secondary);
}
</style>
