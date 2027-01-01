/**
 * 场景模式对单棵布局文档的非破坏投影（w00066/t05）：
 * 在 `mode === "scene"` 时，从底层权威的 `LayoutDoc` 纯函数派生这一刻呈现用的文档视图与隐藏面板集，
 * 绝不改写底层布局记录，也绝不销毁/重建树上已有面板与编辑器标签。
 */

import {barOfRef, findTab, isFloating, openFloatPanel, raiseFloat, regionNodeOf, regionOf, removeTab, setActiveContainer, setBarHidden, setContainerRail, setPanelCollapsed, setPanelHidden, setSiblingShares, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc, LayoutFloatRect, PanelName} from "@notnotype/nb-workbench-layout";

import {SHELL_SIZE_DEFAULTS, SHELL_STATUSBAR_HEIGHT} from "../shell/sizes";

import {implicitContainerOf, regionAnchor, regionSections} from "./containers";
import {openNewViewSection} from "./default-tree";
import {viewKey} from "./layout-present";
import {sceneFloatPanelId} from "./scene-floats";
import {scenePieces, sceneSidebarView} from "./scene-store";
import type {SceneEntry, SceneEphemeralState} from "./scene-store";
import {CUSTOM_CONTAINER_PREFIX, IMPLICIT_CONTAINER_PREFIX} from "../../shared/views";
import type {ViewCatalog} from "../views/registry";

export const AGENT_CONVERSATION_CONTAINER = "view:nbook.agent.conversation";
const EMPTY_SET: ReadonlySet<string> = new Set();

/** 场景的浮窗停在哪（外壳按 `scene-floats.ts` 算）与先后。 */
export interface SceneFloatWindows {
    /** 键是视图 id。 */
    readonly rects: Readonly<Record<string, LayoutFloatRect>>;
    /** 点过、拖过的视图 id，最后一个在最上面；不在里面的在它们下面，主视图在分出来的几面下面。 */
    readonly raised: ReadonlyArray<string>;
    /** 它们整个压在 IDE 里浮出来的窗上面。 */
    readonly front: boolean;
}
export const INITIAL_SCENE_FLOATS: SceneFloatWindows = {rects: {}, raised: [], front: true};
/** 外壳还没量到画布时先用的矩形：量到之后马上换掉，看不到它。 */
const UNMEASURED_FLOAT: LayoutFloatRect = {x: 0, y: 0, width: 368, height: 480};
/** 上下摆、没拖过分隔线时分出来的一面占多高。 */
const DEFAULT_PART_RATIO = 0.42;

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
    /** 作者按需打开、停在右岛里的分节；没有时是空的。窗口窄了先让出左岛，它们不收走（docs/specs/ui/workbench-layout.md 输出 10）。 */
    readonly islandPanels: ReadonlyArray<string>;
    /** 右栏是主舞台：它的侧轨（联系人）在最左、舞台居中、对照文档在右，和 IDE 里的次序反过来（只换呈现，不改文档）。 */
    readonly auxiliaryLeading: boolean;
    /** 场景里 Agent 舞台与编辑区并排对照时，给右栏一个宽敞的呈现宽度（不改 IDE 意图）。 */
    readonly stageAuxiliaryWidth?: number;
    /** 侧栏收起时的窄轨卡片宽；没有声明时不带，侧栏收到零。 */
    readonly collapsedRailWidth?: number;
}

/** 根据场景声明与临时覆写，把底层 `LayoutDoc` 投影为当前场景的呈现视图。纯函数，不修改原文档。 */
export function projectSceneLayout(doc: LayoutDoc, spec: SceneProjectionSpec, viewportWidth: number, catalog?: ViewCatalog, floats: SceneFloatWindows = INITIAL_SCENE_FLOATS): ProjectedScene {
    const {scene, ephemeral} = spec;
    const decl = scene.declaration;
    let next = doc;
    const zen = ephemeral.zen !== null;
    const borrow = (viewId: string, region: PanelName): void => {
        // 只补目录里登记着的视图：没装的插件不造坏占位。
        if (catalog === undefined || catalog.has(viewId)) next = borrowView(next, viewId, region, catalog);
    };

    // 1. 活动栏与状态栏显隐
    const wantActivityBar = !zen && decl.showActivityBar === true;
    const wantStatusBar = !zen && decl.showStatusBar !== false;
    next = applyResult(next, setBarHidden(next, "activitybar", !wantActivityBar));
    next = applyResult(next, setBarHidden(next, "statusbar", !wantStatusBar));

    // 2. 侧栏：按场景声明的容器；用户换看了 `sidebarTabs` 里别的视图时是那个视图的容器。窄屏 < 640px 默认收起以让正文占满视口。
    const sidebarView = sceneSidebarView(scene, ephemeral);
    const switchedSidebar = sidebarView !== null && sidebarView !== decl.sidebarTabs?.[0];
    // 左岛这一刻要看的视图：换看了别的就是那一个，否则是场景声明的那几个（没有 `sidebarTabs` 的场景也一样要借）。
    const sidebarViews = switchedSidebar ? [sidebarView] : (decl.visibleViews ?? []);
    const declaredSidebar = decl.sidebarContainer ?? null;
    // 没有左岛的场景不借：它的 `visibleViews` 说的是主舞台（Agent 景的消息视图）。
    if (switchedSidebar || declaredSidebar !== null) for (const viewId of sidebarViews) borrow(viewId, "sidebar");
    const desiredSidebarContainer = sceneSidebarContainer(next, sidebarViews, declaredSidebar);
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

    // 3. 底部面板：场景模式自己记开合、高度与当前容器（`workbench.scene-panel`），完全不写也不继承 IDE 面板的开合/折叠/高度/页签
    const panelOpenOverride = ephemeral.panelOpen[scene.id];
    const panelOpen = !zen && (panelOpenOverride !== undefined ? panelOpenOverride : (ephemeral.scenePanelOpen ?? (decl.panel === "visible")));
    const panelAnchor = regionAnchor(next, "panel");
    const scenePanelHeight = ephemeral.panelHeight ?? SHELL_SIZE_DEFAULTS.panelHeight;
    if (panelOpen) {
        for (const viewId of decl.panelViews ?? []) borrow(viewId, "panel");
        const explicitView = ephemeral.panelView ?? (ephemeral.panelContainer?.startsWith(IMPLICIT_CONTAINER_PREFIX) === true ? ephemeral.panelContainer.slice(IMPLICIT_CONTAINER_PREFIX.length) : null);
        if (explicitView !== null && (catalog === undefined || catalog.has(explicitView))) borrow(explicitView, "panel");
    }
    if (panelAnchor !== null) {
        if (!panelOpen) {
            next = applyResult(next, setPanelHidden(next, panelAnchor, true));
        } else {
            next = applyResult(next, setPanelHidden(next, panelAnchor, false));
            next = applyResult(next, setPanelCollapsed(next, panelAnchor, false));
            const panelEntries = next.panels[panelAnchor]?.entries ?? [];
            const explicitContainer = ephemeral.panelContainer ?? null;
            let chosenContainer: string | null = null;
            if (explicitContainer !== null && panelEntries.includes(explicitContainer)) {
                chosenContainer = explicitContainer;
            } else {
                const sections = regionSections(next, "panel");
                const preferredContainers = (decl.panelViews ?? []).flatMap((viewId) => sections.find((section) => section.viewId === viewId)?.container ?? []);
                chosenContainer = preferredContainers.find((container) => panelEntries.includes(container)) ?? panelEntries[0] ?? null;
            }
            if (chosenContainer !== null) {
                next = applyResult(next, setActiveContainer(next, panelAnchor, chosenContainer));
                for (const section of regionSections(next, "panel")) {
                    if (section.container === chosenContainer) next = applyResult(next, setPanelCollapsed(next, section.panel, false));
                }
            }
            next = withPanelHeight(next, scenePanelHeight);
        }
    }

    // 4. 右栏（Agent 呈现：floating / stage / docked）。floating 只把消息视图拿出右栏，右栏本身留给按需打开的视图：没有打开时整个收着。
    const agentMode = decl.agentMode ?? "floating";
    const pieces = scenePieces(scene, ephemeral, viewportWidth).filter(({viewId, form}) => form !== "stacked" && (catalog === undefined || catalog.has(viewId)));
    for (const {viewId, from, form, placement} of pieces) {
        if (form !== "island") continue;
        if (from === null) borrow(viewId, "auxiliarybar");
        else next = islandPart(next, viewId, from, placement.ratio ?? DEFAULT_PART_RATIO, catalog);
    }
    const floating = pieces.filter(({viewId, from, form}) => {
        if (form !== "float") return false;
        // 主视图在 IDE 里本来就浮着：用原来那扇窗。
        const at = from === null ? findTab(next, viewKey(viewId)) : null;
        return at === null || !isFloating(next, at.panel);
    }).map((piece) => piece.viewId);
    next = floatViews(next, floating, floats);
    // 浮着时右栏照收着的画。
    const islandViews = pieces.filter(({form}) => form === "island").map((piece) => piece.viewId);
    const auxView = islandViews[0] ?? null;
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

    // 5b. 右栏按需打开时只留打开的那几个视图：用户把它和消息视图放在同一个容器里也一样
    if (agentMode === "floating" && auxSection !== undefined) {
        for (const section of regionSections(next, "auxiliarybar")) {
            if (section.container === auxSection.container && (section.viewId === null || !islandViews.includes(section.viewId))) removed.add(section.panel);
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
    // Agent 景（无论是否打开“对照文档”）底部面板一律横跨整个主舞台下方，不挤在右边编辑列里。
    if (isStage && auxHasSections && panelOpen) next = placePanelBelowStage(next, scenePanelHeight);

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
        islandPanels: agentMode !== "floating" || auxSection === undefined ? [] : regionSections(next, "auxiliarybar").filter((section) => section.container === auxSection.container && !removed.has(section.panel)).map((section) => section.panel),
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
 * 场景的左岛看哪个容器（`views` 是这一刻要看的视图）：`declared` 里有它们就是它，否则跟到侧栏里第一个装着它们的容器。
 * 侧栏里一个都没有（它们的插件没装，借不进来）而声明的容器里还有别的分节时，没有可看的：左岛缺省收着，不拿场景不要的分节顶上。
 */
function sceneSidebarContainer(doc: LayoutDoc, views: ReadonlyArray<string>, declared: string | null): string | null {
    const wanted = new Set(views);
    const sections = regionSections(doc, "sidebar");
    const hosting = sections.filter((section) => section.viewId !== null && wanted.has(section.viewId)).map((section) => section.container);
    if (hosting.length > 0) return declared !== null && hosting.includes(declared) ? declared : hosting[0]!;
    if (wanted.size === 0) return declared;
    return sections.some((section) => section.container === declared) ? null : declared;
}

/**
 * 场景要在 `region` 里画一个视图，而这份 IDE 布局里它不在那儿（声明了 `defaultPlaced: false` 还没放过，或作者移到了别的区域、浮了出去）：
 * 在投影副本里借到 `region`。只改副本，回到 IDE 时原位置、顺序、高度与收起状态都还是记录里的。
 *
 * 借来的分节不能沿用原来的面板 id：场景里的手势与结构操作按 id 把呈现尺寸写回底层文档，撞上原来那一节就会改掉它的高度。
 */
function borrowView(doc: LayoutDoc, viewId: string, region: PanelName, catalog: ViewCatalog | undefined): LayoutDoc {
    const found = findTab(doc, viewKey(viewId));
    if (found !== null && !isFloating(doc, found.panel) && regionOf(doc, found.panel) === region) return doc;
    const without = found === null ? doc : applyResult(doc, removeTab(doc, viewKey(viewId)));
    // 别的视图还在它的隐式容器里时另起一个容器：同一个容器 id 不能同时在两个区域。
    const own = implicitContainerOf(viewId);
    const container = Object.values(without.panels).some((panel) => panel.container === own) ? `${CUSTOM_CONTAINER_PREFIX}scene-${viewId}` : own;
    const placed = openNewViewSection(without, viewId, region, container, catalog, undefined, found === null ? undefined : `scene:${viewId}`);
    return placed.ok ? placed.doc : doc;
}

/** 把视图从它在 IDE 布局里的位置（没放过就没有）拿出来；只改投影副本。 */
function takenOut(doc: LayoutDoc, viewId: string): LayoutDoc {
    return findTab(doc, viewKey(viewId)) === null ? doc : applyResult(doc, removeTab(doc, viewKey(viewId)));
}

/** 每个视图单独开一扇窗，按先后叠。 */
function floatViews(doc: LayoutDoc, viewIds: ReadonlyArray<string>, {rects, raised, front}: SceneFloatWindows): LayoutDoc {
    const below = doc.floats.map((float) => float.panel);
    let next = doc;
    for (const viewId of [...viewIds].sort((left, right) => raised.indexOf(left) - raised.indexOf(right))) {
        const without = takenOut(next, viewId);
        const opened = openFloatPanel(without, {id: sceneFloatPanelId(viewId), panel: {role: "tool", tabs: [{kind: "view", viewId}], active: viewKey(viewId)}, rect: rects[viewId] ?? UNMEASURED_FLOAT});
        if (opened.ok) next = opened.doc;
    }
    return front || next === doc ? next : below.reduce((current, panel) => applyResult(current, raiseFloat(current, panel)), next);
}

/**
 * 从 `from` 里分出来的一面停进右岛：`from` 也停着时接在它下面、同一个容器里分高（`ratio` 是它占的），否则右岛只有它。
 * 分节的面板 id 另起，同 `borrowView`：拖分隔线的高度由外壳记到摆法里，不按 id 写回布局文档。
 */
function islandPart(doc: LayoutDoc, viewId: string, from: string, ratio: number, catalog: ViewCatalog | undefined): LayoutDoc {
    const without = takenOut(doc, viewId);
    const main = regionSections(without, "auxiliarybar").find((section) => section.viewId === from);
    const placed = openNewViewSection(without, viewId, "auxiliarybar", main?.container ?? `${CUSTOM_CONTAINER_PREFIX}scene-${viewId}`, catalog, undefined, `scene:${viewId}`);
    if (!placed.ok) return doc;
    if (main === undefined) return placed.doc;
    // 在 IDE 里收成标题行的，这里要展开才分得了高。
    const open = applyResult(placed.doc, setPanelCollapsed(placed.doc, main.panel, false));
    return applyResult(open, setSiblingShares(open, [{node: main.panel, share: 1 - ratio}, {node: placed.panel, share: ratio}]));
}

function addRegionPanels(doc: LayoutDoc, region: PanelName, target: Set<string>): void {
    const hit = regionNodeOf(doc, region);
    if (hit === null) return;
    for (const leaf of treeLeaves(hit.node)) target.add(leaf.id);
}

/** 仅在投影副本中写入场景自己记住的底部面板高度，不改写 IDE 布局文档。 */
function withPanelHeight(doc: LayoutDoc, height: number): LayoutDoc {
    const panelHit = regionNodeOf(doc, "panel");
    if (panelHit === null) return doc;
    type SnapshotNode = LayoutDoc["tree"]["root"];
    const updateTree = (node: SnapshotNode): SnapshotNode => {
        if (node.id === panelHit.node.id) {
            const resizeSubtree = (sub: SnapshotNode): SnapshotNode => (sub.kind === "leaf"
                ? {...sub, size: {...sub.size, height}}
                : {...sub, size: {...sub.size, height}, children: sub.children.map(resizeSubtree)});
            return resizeSubtree(node);
        }
        if (node.kind === "leaf") return node;
        const children = node.children.map(updateTree);
        return children.every((child, index) => child === node.children[index]) ? node : {...node, children};
    };
    const nextRoot = updateTree(doc.tree.root);
    return nextRoot === doc.tree.root ? doc : {...doc, tree: {...doc.tree, root: nextRoot}};
}

/**
 * Agent 景（含开启/关闭“对照文档”）里将底部面板在投影副本中移至垂直根节点下、主体行与底栏之间，
 * 使底部面板横跨整个主舞台下方，同时保留主舞台作为主体行直接子项以正常画左侧联系人轨。
 */
function placePanelBelowStage(doc: LayoutDoc, height: number): LayoutDoc {
    const root = doc.tree.root;
    if (root.kind !== "branch" || root.orientation !== "vertical") return doc;
    const panelHit = regionNodeOf(doc, "panel");
    if (panelHit === null) return doc;
    const panelNode = panelHit.node;
    type SnapshotNode = LayoutDoc["tree"]["root"];
    const stripPanel = (node: SnapshotNode): SnapshotNode | null => {
        if (node.id === panelNode.id) return null;
        if (node.kind === "leaf") return node;
        const children = node.children.map(stripPanel).filter((child): child is SnapshotNode => child !== null);
        if (children.length === 0) return null;
        return children.length === node.children.length && children.every((child, index) => child === node.children[index]) ? node : {...node, children};
    };
    const nextChildren: SnapshotNode[] = [];
    let inserted = false;
    for (const child of root.children) {
        const isStatusbar = child.kind === "leaf" && barOfRef(child.ref) === "statusbar";
        if (isStatusbar && !inserted) {
            nextChildren.push({...panelNode, size: {width: root.size.width, height}});
            inserted = true;
        }
        const stripped = stripPanel(child);
        if (stripped === null) continue;
        if (!isStatusbar && stripped.kind === "branch") {
            const bodyHeight = Math.max(240, root.size.height - height - SHELL_STATUSBAR_HEIGHT);
            nextChildren.push({...stripped, size: {...stripped.size, height: bodyHeight}});
        } else {
            nextChildren.push(stripped);
        }
    }
    if (!inserted) nextChildren.push({...panelNode, size: {width: root.size.width, height}});
    return {...doc, tree: {...doc.tree, root: {...root, children: nextChildren}}};
}

function applyResult(fallback: LayoutDoc, result: {readonly ok: boolean; readonly doc?: LayoutDoc}): LayoutDoc {
    return result.ok && result.doc !== undefined ? result.doc : fallback;
}
