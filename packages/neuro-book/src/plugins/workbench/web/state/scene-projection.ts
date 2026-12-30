/**
 * 场景模式对单棵布局文档的非破坏投影（w00066/t05）：
 * 在 `mode === "scene"` 时，从底层权威的 `LayoutDoc` 纯函数派生这一刻呈现用的文档视图与隐藏面板集，
 * 绝不改写底层布局记录，也绝不销毁/重建树上已有面板与编辑器标签。
 */

import {findTab, isFloating, regionNodeOf, setActiveContainer, setBarHidden, setContainerRail, setPanelCollapsed, setPanelHidden, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc, PanelName} from "@notnotype/nb-workbench-layout";

import {implicitContainerOf, regionAnchor, regionSections} from "./containers";
import {openNewViewSection} from "./default-tree";
import {viewKey} from "./layout-present";
import {sceneAuxFloat, sceneAuxView, sceneSidebarView} from "./scene-store";
import type {SceneEntry, SceneEphemeralState} from "./scene-store";
import type {ViewCatalog} from "../views/registry";

export const AGENT_CONVERSATION_CONTAINER = "view:nbook.agent.conversation";
const EMPTY_SET: ReadonlySet<string> = new Set();

export interface SceneProjectionSpec {
    readonly scene: SceneEntry;
    readonly ephemeral: SceneEphemeralState;
    /** 这个标签此刻在场景里画不画（`scene-tabs.ts`）；不给时全都画。 */
    readonly tabShown?: (key: string) => boolean;
}

export interface ProjectedScene {
    /** 投影后仅用于呈现的布局文档（不写回存储）。 */
    readonly doc: LayoutDoc;
    /** 场景过滤掉的面板 id（合进 `projectLayoutDoc` 的 `removed` 与 `effectiveVisibleTabs`）。 */
    readonly removedPanels: ReadonlySet<string>;
    /** 是否放宽右栏最大宽度限制（Agent 主舞台景）。 */
    readonly unboundedAuxiliaryBar: boolean;
    /** 是否隐藏右轨（写作/设定景里 Agent 以浮动窗唤出，右侧不留 48px 空轨）。 */
    readonly hideAuxiliaryRail: boolean;
    /** 允许无编辑区时由右栏自身为侧轨提供展开预算（Agent 纯舞台模式）。 */
    readonly allowStageRailFallback: boolean;
    /** 右栏是主舞台：它的侧轨（联系人）在最左、舞台居中、对照文档在右，和 IDE 里的次序反过来（只换呈现，不改文档）。 */
    readonly auxiliaryLeading: boolean;
    /** 场景里 Agent 舞台与编辑区并排对照时，给右栏一个宽敞的呈现宽度（不改 IDE 意图）。 */
    readonly stageAuxiliaryWidth?: number;
    /** 侧栏收起时的窄轨卡片宽；没有声明时不带，侧栏收到零。 */
    readonly collapsedRailWidth?: number;
}

/** 根据场景声明与临时覆写，把底层 `LayoutDoc` 投影为当前场景的呈现视图。纯函数，不修改原文档。 */
export function projectSceneLayout(doc: LayoutDoc, spec: SceneProjectionSpec, viewportWidth: number, catalog?: ViewCatalog): ProjectedScene {
    const {scene, ephemeral} = spec;
    const decl = scene.declaration;
    let next = doc;
    const zen = ephemeral.zen !== null;
    const canPlaceEphemerally = (viewId: string): boolean => catalog === undefined || catalog.has(viewId);

    // 1. 活动栏与状态栏显隐
    const wantActivityBar = !zen && decl.showActivityBar === true;
    const wantStatusBar = !zen && decl.showStatusBar !== false;
    next = applyResult(next, setBarHidden(next, "activitybar", !wantActivityBar));
    next = applyResult(next, setBarHidden(next, "statusbar", !wantStatusBar));

    // 2. 侧栏：按场景声明的容器；用户换看了 `sidebarTabs` 里别的视图时是那个视图的容器。窄屏 < 640px 默认收起以让正文占满视口。
    const sidebarView = sceneSidebarView(scene, ephemeral);
    if (sidebarView !== null && canPlaceEphemerally(sidebarView) && findTab(next, viewKey(sidebarView)) === null) {
        const placed = openNewViewSection(next, sidebarView, "sidebar", implicitContainerOf(sidebarView), catalog);
        if (placed.ok) next = placed.doc;
    }
    const switchedSidebar = sidebarView !== null && sidebarView !== decl.sidebarTabs?.[0];
    const switchedContainer = switchedSidebar ? (regionSections(next, "sidebar").find((section) => section.viewId === sidebarView)?.container ?? null) : null;
    const desiredSidebarContainer = switchedContainer ?? sceneSidebarContainer(next, decl);
    const sidebarHiddenOverride = ephemeral.sidebarHidden[scene.id];
    const narrowViewport = viewportWidth > 0 && viewportWidth < 640;
    // 禅模式里目录在抽屉里画（外壳搬视图），侧栏整个收着。
    const sidebarHidden = zen || (sidebarHiddenOverride !== undefined
        ? sidebarHiddenOverride
        : (desiredSidebarContainer === null || narrowViewport));
    // 声明了窄轨的场景收起侧栏是停在窄轨上：锚记成收起，不记隐藏（隐藏的画成零）。
    const sidebarRailed = !zen && sidebarHidden && decl.collapsedRailWidth !== undefined && desiredSidebarContainer !== null && !narrowViewport;
    const sidebarAnchor = regionAnchor(next, "sidebar");
    if (sidebarAnchor !== null) {
        if (sidebarHidden && !sidebarRailed) {
            next = applyResult(next, setPanelHidden(next, sidebarAnchor, true));
        } else {
            next = applyResult(next, setPanelHidden(next, sidebarAnchor, false));
            if (desiredSidebarContainer !== null && next.panels[sidebarAnchor]?.entries?.includes(desiredSidebarContainer) === true) {
                next = applyResult(next, setActiveContainer(next, sidebarAnchor, desiredSidebarContainer));
            }
            if (sidebarRailed) next = applyResult(next, setPanelCollapsed(next, sidebarAnchor, true));
        }
    }

    // 3. 底部面板：默认隐藏或按需展开，展开时优先切到场景声明的 panelViews
    const panelOpenOverride = ephemeral.panelOpen[scene.id];
    const panelOpen = !zen && (panelOpenOverride !== undefined ? panelOpenOverride : decl.panel === "visible");
    const panelAnchor = regionAnchor(next, "panel");
    if (panelAnchor !== null) {
        if (!panelOpen) {
            next = applyResult(next, setPanelHidden(next, panelAnchor, true));
        } else {
            next = applyResult(next, setPanelHidden(next, panelAnchor, false));
            const panelEntries = next.panels[panelAnchor]?.entries ?? [];
            const activePanel = next.panels[panelAnchor]?.activeContainer ?? null;
            const preferredContainers = (decl.panelViews ?? []).map((viewId) => `view:${viewId}`);
            if (preferredContainers.length > 0 && (activePanel === null || !preferredContainers.includes(activePanel))) {
                const match = preferredContainers.find((container) => panelEntries.includes(container));
                if (match !== undefined) {
                    next = applyResult(next, setActiveContainer(next, panelAnchor, match));
                }
            }
        }
    }

    // 4. 右栏（Agent 呈现：floating / stage / docked）。floating 只把消息视图拿出右栏，右栏本身留给按需打开的视图：没有打开时整个收着。
    const agentMode = decl.agentMode ?? "floating";
    const requestedAuxView = sceneAuxView(scene, ephemeral);
    // 场景按需视图可能声明了 `defaultPlaced: false` 而不在 IDE 底层文档里：仅对目录里已登记的视图在场景投影副本里临时补上分节（未安装的插件不造坏占位，绝不写回 IDE 布局）。
    if (requestedAuxView !== null && canPlaceEphemerally(requestedAuxView) && findTab(next, viewKey(requestedAuxView)) === null) {
        const placed = openNewViewSection(next, requestedAuxView, "auxiliarybar", implicitContainerOf(requestedAuxView), catalog);
        if (placed.ok) next = placed.doc;
    }
    // 画成轻浮窗时视图由外壳另外画（`WorkbenchSceneFloat`），右栏照收着的画。
    const auxView = sceneAuxFloat(scene, ephemeral, viewportWidth) === null ? requestedAuxView : null;
    const auxSection = auxView === null ? undefined : regionSections(next, "auxiliarybar").find((section) => section.viewId === auxView);
    const auxAnchor = regionAnchor(next, "auxiliarybar");
    if (auxAnchor !== null) {
        if (agentMode === "floating") {
            next = applyResult(next, setPanelHidden(next, auxAnchor, auxSection === undefined));
            if (auxSection !== undefined) next = applyResult(next, setActiveContainer(next, auxAnchor, auxSection.container));
        } else {
            next = applyResult(next, setPanelHidden(next, auxAnchor, false));
            if (agentMode === "stage" && next.panels[auxAnchor]?.entries?.includes(AGENT_CONVERSATION_CONTAINER) === true) {
                const chosen = ephemeral.stageContainer[scene.id];
                const container = chosen !== undefined && next.panels[auxAnchor]?.entries?.includes(chosen) === true ? chosen : AGENT_CONVERSATION_CONTAINER;
                next = applyResult(next, setActiveContainer(next, auxAnchor, container));
                // Agent 景默认展开右轨（联系人与会话列表），除非用户主动收起。
                if (!ephemeral.agentRailCollapsed) {
                    const existing = next.panels[auxAnchor]?.rail?.[AGENT_CONVERSATION_CONTAINER];
                    next = applyResult(next, setContainerRail(next, {
                        anchor: auxAnchor,
                        container: AGENT_CONVERSATION_CONTAINER,
                        intent: {expanded: true, ...(existing?.width === undefined ? {} : {width: existing.width})},
                    }));
                }
            }
        }
    }

    // 5. 收集场景级过滤隐藏的面板
    const removed = new Set<string>();

    // 5a. 侧栏同容器视图过滤：只留场景的视图，换看别的视图时只留换看的那个
    const sidebarViews = switchedContainer !== null && sidebarView !== null ? [sidebarView] : (decl.visibleViews ?? []);
    if ((!sidebarHidden || sidebarRailed) && sidebarViews.length > 0 && sidebarAnchor !== null) {
        const activeSidebarContainer = next.panels[sidebarAnchor]?.activeContainer ?? null;
        if (activeSidebarContainer !== null) {
            const allowed = new Set(sidebarViews);
            const sections = regionSections(next, "sidebar").filter((section) => section.container === activeSidebarContainer);
            const hasMatch = sections.some((section) => section.viewId !== null && allowed.has(section.viewId));
            if (hasMatch) {
                for (const section of sections) {
                    if (section.viewId === null || !allowed.has(section.viewId)) {
                        removed.add(section.panel);
                    }
                }
                // 只剩一节时没有展开标记可点：在 IDE 模式里收成标题行的，这里照展开画，不然左岛只有一行标题、打不开。
                const kept = sections.filter((section) => !removed.has(section.panel));
                if (kept.length === 1) next = applyResult(next, setPanelCollapsed(next, kept[0]!.panel, false));
            }
        }
    }

    // 5b. 右栏按需打开时只留打开的那个视图：用户把它和消息视图放在同一个容器里也一样
    if (agentMode === "floating" && auxSection !== undefined) {
        for (const section of regionSections(next, "auxiliarybar")) {
            if (section.container === auxSection.container && section.viewId !== auxView) removed.add(section.panel);
        }
    }

    // 5c. 活动标签不属于这个场景的编辑组不画；一组都不剩时留下第一组，画成空的编辑组。标签都还在文档里，内容停放、不卸载
    const {tabShown} = spec;
    if (tabShown !== undefined) {
        const groups = treeEditorPanels(next);
        const foreign = groups.filter((id) => {
            const active = next.panels[id]?.active ?? null;
            return active !== null && !tabShown(active);
        });
        const kept = foreign.length > 0 && foreign.length === groups.length ? groups[0] : undefined;
        for (const id of foreign) if (id !== kept) removed.add(id);
        const blank = kept === undefined ? undefined : next.panels[kept];
        if (kept !== undefined && blank !== undefined) next = {...next, panels: {...next.panels, [kept]: {...blank, active: null}}};
    }

    // 禅模式只画正在写的那一组；并排的别的编辑组停放着，内容不卸载
    if (zen) {
        const shown = zenEditorPanel(next, removed);
        for (const id of treeEditorPanels(next)) if (id !== shown) removed.add(id);
    }

    // 5d. Agent 景主舞台：不打开“对照文档”时把编辑区与隐藏区域从呈现树移除，让真实消息视图自动吸收全部宽度
    const isStage = decl.primaryRegion === "auxiliarybar";
    const showEditorWithStage = ephemeral.stageEditorOpen || decl.showEditorWithStage === true;
    const auxHasSections = auxAnchor !== null && regionSections(next, "auxiliarybar").length > 0;
    const soloStage = isStage && !showEditorWithStage && auxHasSections;
    if (soloStage) {
        for (const [panelId, panel] of Object.entries(next.panels)) {
            if (panel.role === "editor" && !isFloating(next, panelId)) {
                removed.add(panelId);
            }
        }
        if (sidebarHidden && !sidebarRailed) addRegionPanels(next, "sidebar", removed);
        if (!panelOpen) addRegionPanels(next, "panel", removed);
    }

    // Agent 景打开“对照文档”时三座岛的配比：舞台占窗口的 52%，剩下的给左边的联系人与右边的对照文档（文档至少 360px，里面含收着的侧轨）
    const stageAuxiliaryWidth = isStage && showEditorWithStage && viewportWidth > 0
        ? Math.max(460, Math.min(Math.round(viewportWidth * 0.52), Math.max(460, viewportWidth - 360)))
        : undefined;

    return {
        doc: next,
        removedPanels: removed.size === 0 ? EMPTY_SET : removed,
        unboundedAuxiliaryBar: isStage,
        hideAuxiliaryRail: agentMode === "floating",
        allowStageRailFallback: soloStage,
        auxiliaryLeading: isStage,
        ...(stageAuxiliaryWidth === undefined ? {} : {stageAuxiliaryWidth}),
        ...(decl.collapsedRailWidth === undefined ? {} : {collapsedRailWidth: decl.collapsedRailWidth}),
    };
}

const treeEditorPanels = (doc: LayoutDoc): string[] => treeLeaves(doc.tree.root).map((leaf) => leaf.id).filter((id) => doc.panels[id]?.role === "editor");

/** 禅模式的稿纸是哪块编辑组：活动的那块；它浮着、或在这个场景里不画（`removed`）时取画得出的第一块。 */
export function zenEditorPanel(doc: LayoutDoc, removed: ReadonlySet<string> = EMPTY_SET): string | null {
    const groups = treeEditorPanels(doc).filter((id) => !removed.has(id));
    return groups.find((id) => id === doc.currentEditor) ?? groups[0] ?? null;
}

/**
 * 场景的左岛看哪个容器：声明的那个。场景只要其中几个视图（`visibleViews`）、而用户在 IDE 模式里把它们都拖去了侧栏的别的容器时，跟到那里；
 * 不跟的话声明的容器里只剩场景不要的分节，会照样画出来。侧栏里一个都没有（拖去别的区域、浮着）时没有可看的，左岛缺省收着。
 */
function sceneSidebarContainer(doc: LayoutDoc, decl: SceneEntry["declaration"]): string | null {
    const declared = decl.sidebarContainer ?? null;
    const wanted = new Set(decl.visibleViews ?? []);
    if (declared === null || wanted.size === 0) return declared;
    const sections = regionSections(doc, "sidebar");
    const hosting = sections.filter((section) => section.viewId !== null && wanted.has(section.viewId)).map((section) => section.container);
    if (hosting.length > 0) return hosting.includes(declared) ? declared : hosting[0]!;
    return sections.some((section) => section.container === declared) ? null : declared;
}

function addRegionPanels(doc: LayoutDoc, region: PanelName, target: Set<string>): void {
    const hit = regionNodeOf(doc, region);
    if (hit === null) return;
    for (const leaf of treeLeaves(hit.node)) target.add(leaf.id);
}

function applyResult(fallback: LayoutDoc, result: {readonly ok: boolean; readonly doc?: LayoutDoc}): LayoutDoc {
    return result.ok && result.doc !== undefined ? result.doc : fallback;
}
