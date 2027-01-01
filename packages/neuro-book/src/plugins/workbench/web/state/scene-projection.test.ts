/**
 * 工作台双维架构、场景目录排序与单树非破坏投影测试（w00066/t05）：
 * 验证写作、设定、Agent 三景与 IDE 模式的投影规则、尺寸放宽、右轨预算与编辑器标签零丢失保活。
 */

import {describe, expect, it} from "bun:test";

import {createGrid} from "@notnotype/nb-layout";
import {applyGestureCommit, findTab, floatTab, insertTab, moveTabToEdge, projectLayoutDoc, regionOf, setActiveContainer, setPanelCollapsed, tabKey, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc, LayoutResult} from "@notnotype/nb-workbench-layout";

import {
    AGENT_SCENE_ID,
    BUILTIN_SCENE_CONTRIBUTIONS,
    CANON_SCENE_ID,
    WRITING_SCENE_ID,
} from "../../shared/scenes";
import type {SceneDeclaration} from "../../shared/scenes";
import {PROJECT_VIEW_CONTAINER} from "../../shared/views";
import type {ViewCatalog} from "../views/registry";
import {regionAnchor, regionSections, settleContainers} from "./containers";
import type {ContainerCatalog} from "./containers";
import {defaultLayoutDoc, INITIAL_EDITOR_PANEL, openNewViewSection} from "./default-tree";
import {createLayoutPolicy, layoutProjectionOptions, railBaseline, railBudget} from "./layout-constraints";
import {effectiveVisibleTabs} from "./layout-present";
import {sceneAuxFloat} from "./scene-store";
import {sceneFloatPanelId} from "./scene-floats";
import {projectSceneLayout} from "./scene-projection";
import {buildSceneCatalog} from "./scene-store";
import type {SceneEphemeralState} from "./scene-store";

const PRODUCT_VIEWS: ViewCatalog = new Map([
    ["nbook.explorer", {title: "文件", icon: "i-lucide-files", location: "sidebar", container: PROJECT_VIEW_CONTAINER, order: 0, layout: "fill", weight: 3}],
    ["nbook.explorer.sessions", {title: "会话", icon: "i-lucide-messages-square", location: "sidebar", container: PROJECT_VIEW_CONTAINER, order: 1, layout: "fill", weight: 2}],
    ["nbook.explorer.agent", {title: "Agent 设定", icon: "i-lucide-bot", location: "sidebar", container: PROJECT_VIEW_CONTAINER, order: 2, layout: "fill", collapsed: true}],
    ["nbook.explorer.reference", {title: "参考资料", icon: "i-lucide-library", location: "sidebar", container: PROJECT_VIEW_CONTAINER, order: 3, layout: "fill", collapsed: true}],
    ["nbook.plot.nav", {title: "剧情", icon: "i-lucide-waypoints", location: "sidebar", container: "nbook.story", order: 0, layout: "scroll", weight: 2, collapsed: false}],
    ["nbook.canon.entries", {title: "设定", icon: "i-lucide-book-open", location: "sidebar", container: "nbook.story", order: 10, layout: "fill", weight: 3, collapsed: false}],
    ["nbook.canon.chapters", {title: "章节", icon: "i-lucide-list-tree", location: "sidebar", order: 20, layout: "fill"}],
    ["nbook.canon.pending", {title: "待处理", icon: "i-lucide-circle-alert", location: "panel", order: 5, layout: "fill", revealRegion: false}],
    ["nbook.canon.revisions", {title: "改动记录", icon: "i-lucide-history", location: "panel", order: 6, layout: "fill", revealRegion: false}],
    ["nbook.plot.chapter-cheat", {title: "本章剧情", icon: "i-lucide-scroll-text", location: "auxiliarybar", order: 20, layout: "fill", revealRegion: false, defaultPlaced: false}],
    ["nbook.plot.chapter-draft", {title: "草稿", icon: "i-lucide-feather", location: "auxiliarybar", order: 21, layout: "fill", revealRegion: false, defaultPlaced: false}],
    ["nbook.plot.chapter-beats", {title: "节拍", icon: "i-lucide-list", location: "auxiliarybar", order: 22, layout: "fill", revealRegion: false, defaultPlaced: false, sceneOnly: true}],
    ["nbook.plot.chapter-outline", {title: "细纲", icon: "i-lucide-list-tree", location: "auxiliarybar", order: 23, layout: "fill", revealRegion: false, defaultPlaced: false, sceneOnly: true}],
    ["nbook.plot.chapter-wants", {title: "读者惦记", icon: "i-lucide-flag", location: "auxiliarybar", order: 27, layout: "fill", revealRegion: false, defaultPlaced: false, sceneOnly: true}],
    ["nbook.agent.conversation", {title: "对话", icon: "i-lucide-messages-square", location: "auxiliarybar", order: 0, layout: "fill", confinedTo: "auxiliarybar"}],
]);

const PRODUCT_CONTAINERS: ContainerCatalog = new Map([
    [PROJECT_VIEW_CONTAINER, {title: "项目", icon: "i-lucide-folder-kanban", location: "sidebar", order: 0}],
    ["nbook.story", {title: "故事", icon: "i-lucide-book-open", location: "sidebar", order: 10}],
]);

const BASE_EPHEMERAL: SceneEphemeralState = {
    sidebarView: {},
    auxView: {},
    lifted: null, arrangement: {},
    stageEditorOpen: false,
    panelOpen: {},
    sidebarHidden: {},
    agentRailCollapsed: false,
    stageContainer: {},
    zen: null,
};

function makeProductDoc(): LayoutDoc {
    const base = defaultLayoutDoc(PRODUCT_VIEWS, PRODUCT_CONTAINERS);
    const withTab = insertTab(base, {panel: INITIAL_EDITOR_PANEL, tab: {kind: "tab", type: "nbook.editor", tabId: "chapter-1"}, index: 0});
    if (!withTab.ok) throw new Error(withTab.message);
    return withTab.doc;
}

const SCENES = buildSceneCatalog(BUILTIN_SCENE_CONTRIBUTIONS.map((item) => ({
    capability: item.capability,
    id: item.id,
    plugin: "nbook.workbench",
    entry: null,
    location: "browser",
    declaration: item.declaration,
})));

const sceneById = (id: string) => SCENES.find((entry) => entry.id === id)!;

describe("场景目录排序与扩展性", () => {
    it("按 order 排序内置与第三方场景，第三方未写 order 排在内置场景之后（1000）", () => {
        const extra: SceneDeclaration = {title: "剧本编排", icon: "i-lucide-clapperboard", primaryRegion: "editor", sidebarContainer: null};
        const catalog = buildSceneCatalog([
            ...BUILTIN_SCENE_CONTRIBUTIONS.map((item) => ({
                capability: item.capability, id: item.id, plugin: "nbook.workbench", entry: null, location: "browser" as const, declaration: item.declaration,
            })),
            {capability: "workbench.scenes", id: "acme.plot.arrange", plugin: "acme.plot", entry: null, location: "browser", declaration: extra},
        ]);
        expect(catalog.map((item) => item.id)).toEqual([WRITING_SCENE_ID, CANON_SCENE_ID, AGENT_SCENE_ID, "acme.plot.arrange"]);
    });
});

describe("单树非破坏场景投影", () => {
    it("写作景：隐藏活动栏与右栏/右轨，显示最底细栏，侧栏换成章节目录，底层文档与编辑器标签原样保留", () => {
        const doc = makeProductDoc();
        const projected = projectSceneLayout(doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: BASE_EPHEMERAL}, 1600);

        expect(projected.doc.hiddenBars).toContain("activitybar");
        expect(projected.doc.hiddenBars).not.toContain("statusbar");
        expect(projected.doc.panels.sidebar?.hidden).toBeFalsy();
        expect(projected.doc.panels.sidebar?.activeContainer).toBe("view:nbook.canon.chapters");
        expect(projected.doc.panels.auxiliarybar?.hidden).toBe(true);
        expect(projected.doc.panels.panel?.hidden).toBe(true);
        expect(projected.hideAuxiliaryRail).toBe(true);

        // 章节目录自己占一个容器，文件树及其分节不在写作景的侧栏里。
        expect(projected.removedPanels.has("section:nbook.canon.chapters")).toBe(false);

        // 底层文档零破坏，编辑器标签原样保活
        expect(doc.hiddenBars).toEqual([]);
        expect(doc.panels.auxiliarybar?.hidden).toBeFalsy();
        expect(projected.doc.panels[INITIAL_EDITOR_PANEL]?.tabs).toEqual(doc.panels[INITIAL_EDITOR_PANEL]?.tabs);

        // 打开写作景“设定参考”后侧栏无缝切到设定条目树，不修改原文档
        const withRef = projectSceneLayout(doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, sidebarView: {[WRITING_SCENE_ID]: "nbook.canon.entries"}}}, 1600);
        expect(withRef.doc.panels.sidebar?.activeContainer).toBe("nbook.story");
        expect(withRef.removedPanels.has("section:nbook.canon.entries")).toBe(false);
        expect(withRef.removedPanels.has("section:nbook.plot.nav")).toBe(true);
    });

    it("禅模式：写作景只剩活动编辑组，两条栏、侧栏、底部面板与右栏都收着；底层文档不动，退出后与原来一样", () => {
        const split = insertTab(makeProductDoc(), {panel: INITIAL_EDITOR_PANEL, tab: {kind: "tab", type: "nbook.editor", tabId: "chapter-2"}, index: 1});
        if (!split.ok) throw new Error(split.message);
        const moved = moveTabToEdge(split.doc, {tab: tabKey({kind: "tab", type: "nbook.editor", tabId: "chapter-2"}), target: {kind: "split", panel: INITIAL_EDITOR_PANEL, edge: "right"}}, createLayoutPolicy());
        if (!moved.ok) throw new Error(moved.message);
        const doc = moved.doc;
        const before = JSON.stringify(doc);
        const groups = treeLeaves(doc.tree.root).map((leaf) => leaf.id).filter((id) => doc.panels[id]?.role === "editor");
        expect(groups).toHaveLength(2);
        const open: SceneEphemeralState = {
            ...BASE_EPHEMERAL,
            panelOpen: {[WRITING_SCENE_ID]: true},
            auxView: {[WRITING_SCENE_ID]: "nbook.plot.chapter-cheat"},
            sidebarHidden: {[WRITING_SCENE_ID]: false},
        };
        const scene = sceneById(WRITING_SCENE_ID);
        const plain = projectSceneLayout(doc, {scene, ephemeral: open}, 1600, PRODUCT_VIEWS);
        const zen = {directory: true, auxView: null, auxRect: null, parts: {}, companion: false, companionPosition: null, marksHidden: false};

        for (const current of groups) {
            const projected = projectSceneLayout({...doc, currentEditor: current}, {scene, ephemeral: {...open, zen}}, 1600, PRODUCT_VIEWS);
            expect(projected.doc.hiddenBars).toEqual(expect.arrayContaining(["activitybar", "statusbar"]));
            for (const region of ["sidebar", "panel", "auxiliarybar"] as const) expect(projected.doc.panels[regionAnchor(projected.doc, region)!]?.hidden).toBe(true);
            expect(groups.filter((id) => !projected.removedPanels.has(id))).toEqual([current]);
        }
        expect(JSON.stringify(doc)).toBe(before);
        expect(projectSceneLayout(doc, {scene, ephemeral: open}, 1600, PRODUCT_VIEWS)).toEqual(plain);
    });

    describe("“故事”容器里的上下两节，场景左岛只要“设定”", () => {
        /** 场景左岛此刻展开画着哪些视图；左岛收着时没有。 */
        const sidebarViews = (doc: LayoutDoc, scene: string, ephemeral: SceneEphemeralState = BASE_EPHEMERAL): Array<string | null> => {
            const projected = projectSceneLayout(doc, {scene: sceneById(scene), ephemeral}, 1600);
            const anchor = projected.doc.panels[regionAnchor(projected.doc, "sidebar")!]!;
            if (anchor.hidden === true) return [];
            return regionSections(projected.doc, "sidebar")
                .filter((section) => section.container === anchor.activeContainer && !projected.removedPanels.has(section.panel) && projected.doc.panels[section.panel]?.collapsed !== true)
                .map((section) => section.viewId);
        };
        const must = (result: LayoutResult): LayoutDoc => {
            if (!result.ok) throw new Error(result.message);
            return result.doc;
        };
        const sectionOf = (doc: LayoutDoc, viewId: string): string => regionSections(doc, "sidebar").find((section) => section.viewId === viewId)!.panel;
        const withReference: SceneEphemeralState = {...BASE_EPHEMERAL, sidebarView: {[WRITING_SCENE_ID]: "nbook.canon.entries"}};

        it("设定景与写作景的设定参考都只有“设定”，“剧情”不冒出来；底层文档两节都在", () => {
            const doc = makeProductDoc();
            expect(sidebarViews(doc, CANON_SCENE_ID)).toEqual(["nbook.canon.entries"]);
            expect(sidebarViews(doc, WRITING_SCENE_ID, withReference)).toEqual(["nbook.canon.entries"]);
            expect(regionSections(doc, "sidebar").filter((section) => section.container === "nbook.story").map((section) => section.viewId)).toEqual(["nbook.plot.nav", "nbook.canon.entries"]);
        });

        it("IDE 模式里把“设定”收成了标题行：场景里照样展开，回去还是收着", () => {
            const base = makeProductDoc();
            const section = sectionOf(base, "nbook.canon.entries");
            const doc = must(setPanelCollapsed(base, section, true));
            for (const [scene, ephemeral] of [[CANON_SCENE_ID, BASE_EPHEMERAL], [WRITING_SCENE_ID, withReference]] as const) {
                expect(projectSceneLayout(doc, {scene: sceneById(scene), ephemeral}, 1600).doc.panels[section]?.collapsed).toBeFalsy();
                expect(sidebarViews(doc, scene, ephemeral)).toEqual(["nbook.canon.entries"]);
            }
            expect(doc.panels[section]?.collapsed).toBe(true);
        });

        it("“设定”被拖进侧栏的别的容器：左岛跟到那里，也只画它", () => {
            const base = makeProductDoc();
            const doc = settleContainers(must(moveTabToEdge(base, {tab: "view:nbook.canon.entries", target: {kind: "split", panel: sectionOf(base, "nbook.explorer"), edge: "bottom"}, container: PROJECT_VIEW_CONTAINER}, createLayoutPolicy())));
            expect(sidebarViews(doc, CANON_SCENE_ID)).toEqual(["nbook.canon.entries"]);
        });

        it("“设定”浮在外面：借回左岛，不拿“剧情”顶上", () => {
            const doc = settleContainers(must(floatTab(makeProductDoc(), {tab: "view:nbook.canon.entries", rect: {x: 10, y: 10, width: 300, height: 200}}, createLayoutPolicy())));
            expect(sidebarViews(doc, CANON_SCENE_ID)).toEqual(["nbook.canon.entries"]);
        });
    });

    it("写作景按需打开右栏的视图：右岛只有它，消息视图不出现、右侧不留窄轨；场景没有备着的视图打不开", () => {
        const doc = makeProductDoc();
        const cheat = "nbook.plot.chapter-cheat";
        const projected = projectSceneLayout(doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, auxView: {[WRITING_SCENE_ID]: cheat}}}, 1440);
        expect(projected.doc.panels.auxiliarybar?.hidden).toBeFalsy();
        expect(projected.doc.panels.auxiliarybar?.activeContainer).toBe(`view:${cheat}`);
        expect(projected.hideAuxiliaryRail).toBe(true);
        const visible = effectiveVisibleTabs(projected.doc, {sizes: {}, preview: null, removed: projected.removedPanels, maximized: null, fillers: new Set()});
        expect(visible.has("view:nbook.agent.conversation")).toBe(false);

        const refused = projectSceneLayout(doc, {scene: sceneById(CANON_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, auxView: {[CANON_SCENE_ID]: cheat}}}, 1440);
        expect(refused.doc.panels.auxiliarybar?.hidden).toBe(true);
    });

    it("按需打开的视图在 IDE 布局里被放到别处时，场景临时借到右岛，底层布局原样（输出 46）", () => {
        const cheat = "nbook.plot.chapter-cheat";
        const scene = sceneById(WRITING_SCENE_ID);
        const open = {scene, ephemeral: {...BASE_EPHEMERAL, auxView: {[WRITING_SCENE_ID]: cheat}}};
        for (const [region, container] of [["sidebar", PROJECT_VIEW_CONTAINER], ["sidebar", `view:${cheat}`], ["panel", `view:${cheat}`]] as const) {
            const placed = openNewViewSection(makeProductDoc(), cheat, region, container, PRODUCT_VIEWS);
            if (!placed.ok) throw new Error(placed.message);
            const folded = region === "sidebar" ? setPanelCollapsed(placed.doc, placed.panel, true) : {ok: true as const, doc: placed.doc};
            if (!folded.ok) throw new Error(folded.message);
            const doc = folded.doc;
            const before = structuredClone(doc);

            const projected = projectSceneLayout(doc, open, 1440, PRODUCT_VIEWS);
            const hit = findTab(projected.doc, `view:${cheat}`)!;
            expect(regionOf(projected.doc, hit.panel)).toBe("auxiliarybar");
            expect(projected.doc.panels.auxiliarybar?.hidden).toBeFalsy();
            expect(projected.doc.panels[hit.panel]?.collapsed).toBeFalsy();
            expect(doc).toEqual(before);

            // 场景里的尺寸会写回底层文档（拖右岛、结构操作之前），临时那一节不能和原来的那一节撞 id，否则原来的高度被改掉。
            const shown = projectLayoutDoc(projected.doc, layoutProjectionOptions({doc: projected.doc, catalog: PRODUCT_VIEWS, viewportWidth: 1440, removed: projected.removedPanels, hideAuxiliaryRail: true}));
            const sizes = createGrid<string>(shown.input, {sashSize: shown.sashSize}).layout({width: 1440, height: 900}).sizes;
            const visible = effectiveVisibleTabs(projected.doc, {sizes, preview: null, removed: projected.removedPanels, maximized: null, fillers: shown.fillers});
            expect(visible.has(`view:${cheat}`)).toBe(true);
            const original = (of: LayoutDoc) => treeLeaves(of.tree.root).find((leaf) => leaf.id === placed.panel)?.size;
            // 拖右岛左缘：右岛里的节点都宽出 40。
            const dragged = Object.fromEntries(Object.entries(sizes).map(([id, size]) => [id, size.width === sizes[hit.panel]?.width ? {...size, width: size.width + 40} : size]));
            expect(original(applyGestureCommit(doc, shown, {before: sizes, after: dragged, collapsed: {}}).doc)).toEqual(original(doc));
        }
    });

    it("浮出去的按需视图同样借到右岛", () => {
        const cheat = "nbook.plot.chapter-cheat";
        const placed = openNewViewSection(makeProductDoc(), cheat, "sidebar", PROJECT_VIEW_CONTAINER, PRODUCT_VIEWS);
        if (!placed.ok) throw new Error(placed.message);
        const floated = floatTab(placed.doc, {tab: `view:${cheat}`, rect: {x: 100, y: 100, width: 320, height: 400}}, createLayoutPolicy());
        if (!floated.ok) throw new Error(floated.message);
        const projected = projectSceneLayout(floated.doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, auxView: {[WRITING_SCENE_ID]: cheat}}}, 1440, PRODUCT_VIEWS);
        expect(regionOf(projected.doc, findTab(projected.doc, `view:${cheat}`)!.panel)).toBe("auxiliarybar");
        expect(projected.doc.floats).toEqual([]);
    });

    it("场景自己的侧栏视图与底部面板视图被放到别处时，也借回场景声明的区域", () => {
        const move = (viewId: string, region: "auxiliarybar" | "sidebar"): LayoutDoc => {
            const doc = defaultLayoutDoc(new Map([...PRODUCT_VIEWS].filter(([id]) => id !== viewId)), PRODUCT_CONTAINERS);
            const placed = openNewViewSection(doc, viewId, region, `view:${viewId}`, PRODUCT_VIEWS);
            if (!placed.ok) throw new Error(placed.message);
            return placed.doc;
        };
        const regionIn = (doc: LayoutDoc, scene: string, viewId: string, ephemeral: Partial<SceneEphemeralState>): string | null => {
            const projected = projectSceneLayout(doc, {scene: sceneById(scene), ephemeral: {...BASE_EPHEMERAL, ...ephemeral}}, 1440, PRODUCT_VIEWS);
            return regionOf(projected.doc, findTab(projected.doc, `view:${viewId}`)!.panel);
        };
        const entries = "nbook.canon.entries";
        expect(regionIn(move(entries, "auxiliarybar"), WRITING_SCENE_ID, entries, {sidebarView: {[WRITING_SCENE_ID]: entries}})).toBe("sidebar");
        expect(regionIn(move("nbook.canon.pending", "sidebar"), CANON_SCENE_ID, "nbook.canon.pending", {panelOpen: {[CANON_SCENE_ID]: true}})).toBe("panel");
    });

    it("IDE 里浮着的按需视图在场景里也要浮着时（窄屏或改为浮窗），用原来那扇窗", () => {
        const floated = floatTab(makeProductDoc(), {tab: "view:nbook.plot.chapter-cheat", rect: {x: 40, y: 40, width: 300, height: 400}}, createLayoutPolicy());
        const opened = floated.ok ? floated : openNewViewSection(makeProductDoc(), "nbook.plot.chapter-cheat", "sidebar", "view:nbook.plot.chapter-cheat", PRODUCT_VIEWS);
        if (!opened.ok) throw new Error(opened.message);
        const float = floated.ok ? floated : floatTab(opened.doc, {tab: "view:nbook.plot.chapter-cheat", rect: {x: 40, y: 40, width: 300, height: 400}}, createLayoutPolicy());
        if (!float.ok) throw new Error(float.message);
        const open = {...BASE_EPHEMERAL, auxView: {[WRITING_SCENE_ID]: "nbook.plot.chapter-cheat"}};
        for (const [ephemeral, width] of [[open, 500], [{...open, arrangement: {[WRITING_SCENE_ID]: {aux: {form: "float" as const, position: null}}}}, 1600]] as const) {
            const projected = projectSceneLayout(float.doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral}, width, PRODUCT_VIEWS);
            expect(projected.doc.floats).toEqual(float.doc.floats);
            expect(findTab(projected.doc, "view:nbook.plot.chapter-cheat")).toEqual(findTab(float.doc, "view:nbook.plot.chapter-cheat"));
        }
    });

    it("场景常驻的侧栏视图被移走时借回左岛；挪到侧栏别的容器时左岛跟过去", () => {
        const sidebarViews = (doc: LayoutDoc, sceneId: string): Array<string | null> => {
            const projected = projectSceneLayout(doc, {scene: sceneById(sceneId), ephemeral: BASE_EPHEMERAL}, 1600, PRODUCT_VIEWS);
            const anchor = projected.doc.panels[regionAnchor(projected.doc, "sidebar")!]!;
            if (anchor.hidden === true) return [];
            return regionSections(projected.doc, "sidebar").filter((section) => section.container === anchor.activeContainer && !projected.removedPanels.has(section.panel)).map((section) => section.viewId);
        };
        const base = makeProductDoc();
        for (const [sceneId, viewId] of [[CANON_SCENE_ID, "nbook.canon.entries"], [WRITING_SCENE_ID, "nbook.canon.chapters"]] as const) {
            const floated = floatTab(base, {tab: `view:${viewId}`, rect: {x: 10, y: 10, width: 300, height: 200}}, createLayoutPolicy());
            const inProject = moveTabToEdge(base, {tab: `view:${viewId}`, target: {kind: "split", panel: regionSections(base, "sidebar").find((section) => section.viewId === "nbook.explorer")!.panel, edge: "bottom"}, container: PROJECT_VIEW_CONTAINER}, createLayoutPolicy());
            if (!floated.ok || !inProject.ok) throw new Error("移不动");
            expect(sidebarViews(settleContainers(floated.doc), sceneId)).toEqual([viewId]);
            expect(sidebarViews(settleContainers(inProject.doc), sceneId)).toEqual([viewId]);
        }
    });

    it("底部面板视图原来的容器留着别的视图时，展开面板看到的仍是场景要的那一个", () => {
        const base = makeProductDoc();
        const sectionOf = (doc: LayoutDoc, viewId: string): string => regionSections(doc, "sidebar").find((section) => section.viewId === viewId)!.panel;
        const pending = moveTabToEdge(base, {tab: "view:nbook.canon.pending", target: {kind: "split", panel: sectionOf(base, "nbook.explorer"), edge: "bottom"}, container: "view:nbook.canon.pending"}, createLayoutPolicy());
        if (!pending.ok) throw new Error(pending.message);
        // 别的视图并进了“待处理”的隐式容器、两个一起在侧栏：借回来的“待处理”只能另起一个容器。
        const merged = moveTabToEdge(pending.doc, {tab: "view:nbook.explorer.reference", target: {kind: "split", panel: sectionOf(pending.doc, "nbook.canon.pending"), edge: "bottom"}, container: "view:nbook.canon.pending"}, createLayoutPolicy());
        if (!merged.ok) throw new Error(merged.message);
        // 底部面板此刻停在场景不要的“会话”上。
        const sessions = moveTabToEdge(merged.doc, {tab: "view:nbook.explorer.sessions", target: {kind: "split", panel: regionSections(merged.doc, "panel")[0]!.panel, edge: "bottom"}, container: "view:nbook.explorer.sessions"}, createLayoutPolicy());
        if (!sessions.ok) throw new Error(sessions.message);
        const settled = settleContainers(sessions.doc);
        const shown = setActiveContainer(settled, regionAnchor(settled, "panel")!, "view:nbook.explorer.sessions");
        if (!shown.ok) throw new Error(shown.message);
        const open = {...BASE_EPHEMERAL, panelOpen: {[CANON_SCENE_ID]: true}};
        const projected = projectSceneLayout(shown.doc, {scene: sceneById(CANON_SCENE_ID), ephemeral: open}, 1600, PRODUCT_VIEWS);
        const anchor = projected.doc.panels[regionAnchor(projected.doc, "panel")!]!;
        const active = regionSections(projected.doc, "panel").filter((section) => section.container === anchor.activeContainer).map((section) => section.viewId);
        expect(active).toContain("nbook.canon.pending");
    });

    it("右侧视图浮着：开成一扇自己的浮动窗，右栏收着、不留窄轨；窄屏不管选没选浮窗都这样；布局文档不动", () => {
        const doc = makeProductDoc();
        const cheat = "nbook.plot.chapter-cheat";
        const scene = sceneById(WRITING_SCENE_ID);
        const open = {...BASE_EPHEMERAL, auxView: {[WRITING_SCENE_ID]: cheat}};
        const floating = {...open, arrangement: {[WRITING_SCENE_ID]: {aux: {form: "float" as const, position: null}}}};
        const rect = {x: 1000, y: 56, width: 368, height: 600};
        // IDE 里已经有别的浮动窗：场景那扇压在上面，或被它压着。
        const other = floatTab(doc, {tab: "view:nbook.explorer", rect: {x: 10, y: 10, width: 300, height: 200}}, createLayoutPolicy());
        if (!other.ok) throw new Error(other.message);
        const before = JSON.stringify(other.doc);

        for (const [ephemeral, width] of [[floating, 1440], [open, 600]] as const) for (const front of [true, false]) {
            const projected = projectSceneLayout(other.doc, {scene, ephemeral}, width, PRODUCT_VIEWS, {rects: {[cheat]: rect}, raised: [], front});
            const id = sceneFloatPanelId(cheat);
            expect(projected.doc.panels.auxiliarybar?.hidden).toBe(true);
            expect(projected.hideAuxiliaryRail).toBe(true);
            expect(findTab(projected.doc, `view:${cheat}`)?.panel).toBe(id);
            expect(projected.doc.floats.find((float) => float.panel === id)?.rect).toEqual(rect);
            expect(projected.doc.floats).toHaveLength(2);
            expect(projected.doc.floats.at(-1)?.panel === id).toBe(front);
        }
        expect(JSON.stringify(other.doc)).toBe(before);

        expect(sceneAuxFloat(scene, open, 1440)).toBeNull();
        expect(sceneAuxFloat(scene, floating, 1440)).toBe(cheat);
        expect(sceneAuxFloat(scene, open, 600)).toBe(cheat);
        // 收着时没有窗。
        expect(projectSceneLayout(doc, {scene, ephemeral: {...floating, auxView: {}}}, 1440, PRODUCT_VIEWS).doc.floats).toEqual([]);
    });

    describe("从右侧视图里分出来的一面（输出 46）", () => {
        const [cheat, draft] = ["nbook.plot.chapter-cheat", "nbook.plot.chapter-draft"];
        const scene = sceneById(WRITING_SCENE_ID);
        const arranged = (aux: "island" | "float", form: "stacked" | "island" | "float", over: {readonly ratio?: number} = {}): SceneEphemeralState => ({
            ...BASE_EPHEMERAL,
            auxView: {[WRITING_SCENE_ID]: cheat},
            arrangement: {[WRITING_SCENE_ID]: {aux: {form: aux, position: null}, parts: {[draft]: {form, position: null, ...over}}}},
        });
        const panelOf = (doc: LayoutDoc, viewId: string): string | null => findTab(doc, `view:${viewId}`)?.panel ?? null;
        /** 右岛里看得见的视图，从上到下。 */
        const island = ({doc, removedPanels}: ReturnType<typeof projectSceneLayout>): (string | null)[] => (doc.panels.auxiliarybar?.hidden === true
            ? []
            : regionSections(doc, "auxiliarybar").filter((section) => !removedPanels.has(section.panel) && section.container === doc.panels.auxiliarybar?.activeContainer).map((section) => section.viewId));
        const project = (ephemeral: SceneEphemeralState, width = 1440, doc = makeProductDoc()) => {
            const before = JSON.stringify(doc);
            const projected = projectSceneLayout(doc, {scene, ephemeral}, width, PRODUCT_VIEWS);
            expect(JSON.stringify(doc)).toBe(before);
            return projected;
        };

        it("叠着：布局里没有它；上下摆：同在右岛，主视图在上，按记着的比例分高", () => {
            const stacked = project(arranged("island", "stacked"));
            expect(island(stacked)).toEqual([cheat]);
            expect(panelOf(stacked.doc, draft)).toBeNull();

            for (const ratio of [0.3, 0.6]) {
                const split = project(arranged("island", "island", {ratio}));
                expect(island(split)).toEqual([cheat, draft]);
                const projected = projectLayoutDoc(split.doc, layoutProjectionOptions({doc: split.doc, catalog: PRODUCT_VIEWS, viewportWidth: 1440, removed: split.removedPanels}));
                const {sizes} = createGrid<string>(projected.input, {sashSize: projected.sashSize}).layout({width: 1440, height: 856});
                const height = (viewId: string): number => sizes[panelOf(split.doc, viewId)!]!.height;
                expect(height(draft) / (height(cheat) + height(draft))).toBeCloseTo(ratio, 1);
            }
        });

        it("主视图浮着时右岛只有它；它浮着时右岛只有主视图；都浮着时右岛收着、各开一扇", () => {
            const alone = project(arranged("float", "island"));
            expect(island(alone)).toEqual([draft]);
            expect(alone.doc.floats.map((float) => float.panel)).toEqual([sceneFloatPanelId(cheat)]);
            const out = project(arranged("island", "float"));
            expect(island(out)).toEqual([cheat]);
            expect(out.doc.floats.map((float) => float.panel)).toEqual([sceneFloatPanelId(draft)]);
            const both = project(arranged("float", "float"));
            expect(island(both)).toEqual([]);
            expect(both.doc.floats.map((float) => float.panel).sort()).toEqual([sceneFloatPanelId(cheat), sceneFloatPanelId(draft)].sort());
        });

        it("几张卡各浮一扇；不能停进右岛的那几张记成停靠时照叠着画", () => {
            const [beats, wants] = ["nbook.plot.chapter-beats", "nbook.plot.chapter-wants"];
            const cards = (form: "float" | "island"): SceneEphemeralState => ({
                ...arranged("island", "float"),
                arrangement: {[WRITING_SCENE_ID]: {aux: {form: "island", position: null}, parts: Object.fromEntries([draft, beats, wants].map((view) => [view, {form, position: null}]))}},
            });
            expect(project(cards("float")).doc.floats.map((float) => float.panel).sort()).toEqual([beats, wants, draft].map(sceneFloatPanelId).sort());
            expect(island(project(cards("island")))).toEqual([cheat, draft]);
        });

        it("点过的那扇在上面", () => {
            const top = (raised: readonly string[]) => projectSceneLayout(makeProductDoc(), {scene, ephemeral: arranged("float", "float")}, 1440, PRODUCT_VIEWS, {rects: {}, raised, front: true}).doc.floats.at(-1)?.panel;
            expect(top([draft, cheat])).toBe(sceneFloatPanelId(cheat));
            expect(top([cheat, draft])).toBe(sceneFloatPanelId(draft));
        });

        it("主视图收着：浮着的留着，叠着、停在右岛的跟着收；窄窗口里只有主视图", () => {
            const closed = project({...arranged("island", "float"), auxView: {}});
            expect(closed.doc.floats.map((float) => float.panel)).toEqual([sceneFloatPanelId(draft)]);
            expect(island(closed)).toEqual([]);
            for (const form of ["stacked", "island"] as const) {
                const gone = project({...arranged("island", form), auxView: {}});
                expect(gone.doc.floats).toEqual([]);
                expect(island(gone)).toEqual([]);
            }
            const narrow = project(arranged("float", "float"), 600);
            expect(narrow.doc.floats.map((float) => float.panel)).toEqual([sceneFloatPanelId(cheat)]);
        });

        it("IDE 布局里它放在别处：场景照自己的摆法画，布局文档不动", () => {
            const placed = openNewViewSection(makeProductDoc(), draft, "sidebar", "nbook.story", PRODUCT_VIEWS, undefined, "ide-draft");
            if (!placed.ok) throw new Error(placed.message);
            expect(island(project(arranged("island", "island"), 1440, placed.doc))).toEqual([cheat, draft]);
        });
    });

    it("设定景：侧栏切到真实设定目录树，底部面板默认按需隐藏、展开时聚焦待处理视图", () => {
        const doc = makeProductDoc();
        const collapsed = projectSceneLayout(doc, {scene: sceneById(CANON_SCENE_ID), ephemeral: BASE_EPHEMERAL}, 1600);
        expect(collapsed.doc.panels.sidebar?.activeContainer).toBe("nbook.story");
        expect(collapsed.doc.panels.panel?.hidden).toBe(true);
        expect(collapsed.hideAuxiliaryRail).toBe(true);

        const expanded = projectSceneLayout(doc, {
            scene: sceneById(CANON_SCENE_ID),
            ephemeral: {...BASE_EPHEMERAL, panelOpen: {[CANON_SCENE_ID]: true}},
        }, 1600);
        expect(expanded.doc.panels.panel?.hidden).toBeFalsy();
        expect(expanded.doc.panels.panel?.activeContainer).toBe("view:nbook.canon.pending");

        // 设定景展开底部面板后显式切到通知或后台任务等其他容器时，不再被强制拉回待处理容器
        const withExtra = openNewViewSection(doc, "nbook.tasks.list", "panel", "view:nbook.tasks.list", new Map([
            ...PRODUCT_VIEWS,
            ["nbook.tasks.list", {title: "后台任务", icon: "i-lucide-list-checks", location: "panel", order: 10, layout: "fill"}],
        ]));
        if (!withExtra.ok) throw new Error(withExtra.message);
        const switchedToTasks = projectSceneLayout(withExtra.doc, {
            scene: sceneById(CANON_SCENE_ID),
            ephemeral: {...BASE_EPHEMERAL, scenePanelOpen: true, panelContainer: "view:nbook.tasks.list"},
        }, 1600);
        expect(switchedToTasks.doc.panels.panel?.hidden).toBeFalsy();
        expect(switchedToTasks.doc.panels.panel?.activeContainer).toBe("view:nbook.tasks.list");
        // 底层 IDE 布局里的 panel 隐藏态不受场景展开影响
        expect(withExtra.doc.panels.panel?.hidden).toBe(true);
    });

    it("Agent 景：舞台换看右栏里已有的另一个视图，底层布局不变；那个视图不在右栏时回到对话视图", () => {
        const legacyDoc = defaultLayoutDoc(
            new Map([...PRODUCT_VIEWS, ["nbook.plot.chapter-cheat", {title: "本章剧情", icon: "i-lucide-scroll-text", location: "auxiliarybar", order: 20, layout: "fill", revealRegion: false}]]),
            PRODUCT_CONTAINERS,
        );
        const before = legacyDoc.panels.auxiliarybar?.activeContainer;
        const plot = projectSceneLayout(legacyDoc, {scene: sceneById(AGENT_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, stageContainer: {[AGENT_SCENE_ID]: "view:nbook.plot.chapter-cheat"}}}, 1600);
        expect(plot.doc.panels.auxiliarybar?.activeContainer).toBe("view:nbook.plot.chapter-cheat");
        expect(legacyDoc.panels.auxiliarybar?.activeContainer).toBe(before);

        const defaultDoc = makeProductDoc();
        const unplaced = projectSceneLayout(defaultDoc, {scene: sceneById(AGENT_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, stageContainer: {[AGENT_SCENE_ID]: "view:nbook.plot.chapter-cheat"}}}, 1600);
        expect(unplaced.doc.panels.auxiliarybar?.activeContainer).toBe("view:nbook.agent.conversation");
    });

    it("Agent 景：消息视图升格为宽敞主舞台并展开右轨预算，按需可开启对照文档，且 IDE 原有右栏宽度不被破坏", () => {
        const doc = makeProductDoc();
        const extent = {width: 1600, height: 900};
        const stage = projectSceneLayout(doc, {scene: sceneById(AGENT_SCENE_ID), ephemeral: BASE_EPHEMERAL}, extent.width);

        expect(stage.unboundedAuxiliaryBar).toBe(true);
        expect(stage.allowStageRailFallback).toBe(true);
        expect(stage.hideAuxiliaryRail).toBe(false);
        expect(stage.removedPanels.has(INITIAL_EDITOR_PANEL)).toBe(true);
        expect(stage.doc.panels.auxiliarybar?.rail?.["view:nbook.agent.conversation"]?.expanded).toBe(true);

        // 求解真实呈现树：消息主舞台告别 400px 窄缝，占满主画布（>1200px）
        const collapsedProjection = projectLayoutDoc(stage.doc, layoutProjectionOptions({
            doc: stage.doc,
            catalog: PRODUCT_VIEWS,
            viewportWidth: extent.width,
            removed: stage.removedPanels,
            unboundedAuxiliaryBar: stage.unboundedAuxiliaryBar,
            hideAuxiliaryRail: stage.hideAuxiliaryRail,
        }));
        const baselineLayout = createGrid<string>(collapsedProjection.input, {sashSize: collapsedProjection.sashSize}).layout(extent);
        const baseline = railBaseline(stage.doc, collapsedProjection, baselineLayout, {allowStageFallback: stage.allowStageRailFallback});
        expect(baseline).not.toBeNull();
        expect(baseline!.region).toBeGreaterThan(1200);

        const budget = railBudget({baseline: baseline!, request: 300, segment: {minimum: 200, maximum: 420, chatMinimum: 320}});
        expect(budget.result).toBe("done");
        expect(budget.width).toBe(300);

        // 有效可见标签集合只含消息视图，不含被停放的编辑器标签（实例保活不卸载）
        const visible = effectiveVisibleTabs(stage.doc, {
            sizes: baselineLayout.sizes,
            preview: null,
            removed: stage.removedPanels,
            maximized: null,
            fillers: collapsedProjection.fillers,
        });
        expect(visible.has("view:nbook.agent.conversation")).toBe(true);
        expect(visible.has("tab:chapter-1")).toBe(false);

        // 打开“对照文档”后编辑区与宽敞 Agent 舞台并排显示
        const split = projectSceneLayout(doc, {scene: sceneById(AGENT_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, stageEditorOpen: true}}, extent.width);
        expect(split.removedPanels.has(INITIAL_EDITOR_PANEL)).toBe(false);
        expect(split.stageAuxiliaryWidth).toBeGreaterThanOrEqual(800);

        // 三座岛从左到右是联系人、聊天、对照文档；同一份文档在写作景里不换次序。
        const splitProjection = projectLayoutDoc(split.doc, layoutProjectionOptions({
            doc: split.doc,
            catalog: PRODUCT_VIEWS,
            viewportWidth: extent.width,
            removed: split.removedPanels,
            hideAuxiliaryRail: split.hideAuxiliaryRail,
            auxiliaryLeading: split.auxiliaryLeading,
        }));
        const leafIds = (node: typeof splitProjection.input): string[] => (node.kind === "leaf" ? [node.id] : node.children.flatMap(leafIds));
        const order = leafIds(splitProjection.input);
        const left = (id: string): number => {
            expect(order).toContain(id);
            return order.indexOf(id);
        };
        expect(splitProjection.rails[0]?.side).toBe("start");
        expect(left(splitProjection.rails[0]!.leaf)).toBeLessThan(left("section:nbook.agent.conversation"));
        expect(left("section:nbook.agent.conversation")).toBeLessThan(left(INITIAL_EDITOR_PANEL));
        expect(projectSceneLayout(doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: BASE_EPHEMERAL}, extent.width).auxiliaryLeading).toBe(false);

        // Agent 纯舞台里展开底部面板：面板放在主舞台下方（根节点垂直子节点），不横向并排抢主舞台宽度，左侧联系人轨仍在
        const withPanel = projectSceneLayout(doc, {
            scene: sceneById(AGENT_SCENE_ID),
            ephemeral: {...BASE_EPHEMERAL, scenePanelOpen: true},
        }, extent.width);
        expect(withPanel.doc.panels.panel?.hidden).toBeFalsy();
        const withPanelProj = projectLayoutDoc(withPanel.doc, layoutProjectionOptions({
            doc: withPanel.doc,
            catalog: PRODUCT_VIEWS,
            viewportWidth: extent.width,
            removed: withPanel.removedPanels,
            unboundedAuxiliaryBar: withPanel.unboundedAuxiliaryBar,
            hideAuxiliaryRail: withPanel.hideAuxiliaryRail,
            allowStageRailFallback: withPanel.allowStageRailFallback,
            auxiliaryLeading: withPanel.auxiliaryLeading,
        }));
        const withPanelResult = createGrid<string>(withPanelProj.input, {sashSize: withPanelProj.sashSize}).layout(extent);
        const panelAnchorId = [...withPanelProj.regionAnchors].find(([, anchor]) => anchor === "panel")?.[0];
        const stageAnchorId = [...withPanelProj.regionAnchors].find(([, anchor]) => anchor === "auxiliarybar")?.[0];
        expect(panelAnchorId).toBeDefined();
        expect(stageAnchorId).toBeDefined();
        expect(withPanelResult.sizes[panelAnchorId!]!.width).toBeGreaterThanOrEqual(extent.width - 20);
        expect(withPanelResult.sizes[panelAnchorId!]!.height).toBeLessThan(extent.height * 0.5);
        expect(withPanelResult.sizes[stageAnchorId!]!.width).toBeGreaterThan(900);
        expect(withPanelProj.rails.some((rail) => rail.region === "auxiliarybar")).toBe(true);
        expect(doc.panels.panel?.hidden).toBe(true);

        // Agent 景开“对照文档”时展开底部面板：同样横跨整个主舞台与对照文档下方，且使用场景自己的面板高度、不继承 IDE 的高度
        const withSplitPanel = projectSceneLayout(doc, {
            scene: sceneById(AGENT_SCENE_ID),
            ephemeral: {...BASE_EPHEMERAL, stageEditorOpen: true, scenePanelOpen: true, panelHeight: 310},
        }, extent.width);
        const withSplitPanelProj = projectLayoutDoc(withSplitPanel.doc, layoutProjectionOptions({
            doc: withSplitPanel.doc,
            catalog: PRODUCT_VIEWS,
            viewportWidth: extent.width,
            removed: withSplitPanel.removedPanels,
            unboundedAuxiliaryBar: withSplitPanel.unboundedAuxiliaryBar,
            hideAuxiliaryRail: withSplitPanel.hideAuxiliaryRail,
            auxiliaryLeading: withSplitPanel.auxiliaryLeading,
            ...(withSplitPanel.stageAuxiliaryWidth === undefined ? {} : {regionWidth: withSplitPanel.stageAuxiliaryWidth}),
        }));
        const withSplitPanelResult = createGrid<string>(withSplitPanelProj.input, {sashSize: withSplitPanelProj.sashSize}).layout(extent);
        const splitPanelId = [...withSplitPanelProj.regionAnchors].find(([, anchor]) => anchor === "panel")?.[0];
        expect(splitPanelId).toBeDefined();
        expect(withSplitPanelResult.sizes[splitPanelId!]!.width).toBeGreaterThanOrEqual(extent.width - 20);
        expect(Math.abs(withSplitPanelResult.sizes[splitPanelId!]!.height - 310)).toBeLessThanOrEqual(4);
    });

    it("窄屏（< 640px）在写作/设定景默认自动收起侧栏让出正文宽度，用户显式展开后生效", () => {
        const doc = makeProductDoc();
        const narrowDefault = projectSceneLayout(doc, {scene: sceneById(WRITING_SCENE_ID), ephemeral: BASE_EPHEMERAL}, 390);
        expect(narrowDefault.doc.panels[regionAnchor(narrowDefault.doc, "sidebar")!]?.hidden).toBe(true);

        const narrowExplicitOpen = projectSceneLayout(
            doc,
            {scene: sceneById(WRITING_SCENE_ID), ephemeral: {...BASE_EPHEMERAL, sidebarHidden: {[WRITING_SCENE_ID]: false}}},
            390,
        );
        expect(narrowExplicitOpen.doc.panels[regionAnchor(narrowExplicitOpen.doc, "sidebar")!]?.hidden).toBeFalsy();
    });

    it("声明了窄轨的场景收起侧栏时停在轨宽、视图照样可见；窄屏与没有声明的场景整个收起", () => {
        const doc = makeProductDoc();
        const writing = sceneById(WRITING_SCENE_ID);
        const railedScene = {...writing, declaration: {...writing.declaration, collapsedRailWidth: 60}};
        const ephemeral = {...BASE_EPHEMERAL, sidebarHidden: {[WRITING_SCENE_ID]: true}};
        const present = (scene: typeof writing, width: number) => {
            const projected = projectSceneLayout(doc, {scene, ephemeral}, width);
            const projection = projectLayoutDoc(projected.doc, layoutProjectionOptions({
                doc: projected.doc, catalog: PRODUCT_VIEWS, viewportWidth: width, removed: projected.removedPanels, hideAuxiliaryRail: true, collapsedRailWidth: projected.collapsedRailWidth,
            }));
            const sizes = createGrid<string>(projection.input, {sashSize: projection.sashSize}).layout({width, height: 800}).sizes;
            const visible = effectiveVisibleTabs(projected.doc, {sizes, preview: null, removed: projected.removedPanels, maximized: null, railed: projection.collapsedRails});
            const region = [...projection.regionAnchors].find(([, anchor]) => anchor === regionAnchor(projected.doc, "sidebar"))![0];
            return {width: sizes[region]?.width, chapters: visible.has("view:nbook.canon.chapters")};
        };
        expect(present(railedScene, 1440)).toEqual({width: 60, chapters: true});
        expect(present(railedScene, 600)).toEqual({width: 0, chapters: false});
        expect(present(writing, 1440)).toEqual({width: 0, chapters: false});
        // 只是投影：底层文档没有记下收起。
        expect(doc.panels[regionAnchor(doc, "sidebar")!]?.collapsed).toBeUndefined();
    });

    it("旧存档里浮着的细纲卡（nbook.plot.chapter-outline）照样浮回原处，和粗纲、节拍的浮窗一起", () => {
        const doc = makeProductDoc();
        const writing = sceneById(WRITING_SCENE_ID);
        const ephemeral: SceneEphemeralState = {
            ...BASE_EPHEMERAL,
            auxView: {[WRITING_SCENE_ID]: "nbook.plot.chapter-cheat"},
            arrangement: {
                [WRITING_SCENE_ID]: {
                    aux: {form: "island"},
                    parts: {
                        "nbook.plot.chapter-outline": {form: "float", position: {x: 420, y: 120}},
                        "nbook.plot.chapter-beats": {form: "float", position: {x: 520, y: 140}},
                        "nbook.plot.chapter-draft": {form: "float", position: {x: 200, y: 140}},
                    },
                },
            },
        };
        const projected = projectSceneLayout(doc, {scene: writing, ephemeral}, 1440, PRODUCT_VIEWS);
        const floatPanels = projected.doc.floats.map((win) => win.panel).sort();
        expect(floatPanels).toEqual([sceneFloatPanelId("nbook.plot.chapter-beats"), sceneFloatPanelId("nbook.plot.chapter-draft"), sceneFloatPanelId("nbook.plot.chapter-outline")].sort());
    });
});
