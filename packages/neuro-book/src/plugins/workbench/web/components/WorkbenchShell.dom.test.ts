/**
 * WorkbenchShell 顶栏方案 A 行为测试（w00076/t16）：
 * - 场景模式有左岛（写作景）：左岛头右端常显收起钮，齿轮在标题栏里，顶栏左上不摆侧栏开关；
 * - 点击左岛头收起钮后左栏收起，主区左上角自然露出展开钮；点击展开钮后左栏恢复、展开钮消失；
 * - 无左岛场景（因果景）：彻底不渲染左岛收起钮、左岛底设置入口或主区展开钮；
 * - IDE 模式：齿轮同样在标题栏里，不出现场景左岛收起钮。
 * 以及禅模式的外壳：只剩稿纸与顶上那条、目录抽屉里是同一份章节视图、Escape 一次收一层、退出原样回来。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {projectLayoutDoc, setBarHidden, setPanelCollapsed, setPanelHidden} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc} from "@notnotype/nb-workbench-layout";
import {afterEach, describe, expect, it} from "vitest";
import {computed, defineComponent, h, markRaw, nextTick, ref, shallowRef} from "vue";
import type {Component} from "vue";

import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {SETTINGS_WINDOW_OPEN_KEY, TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {provideText} from "nbook/shared/testing/text-port";

import {BUILTIN_SCENE_CONTRIBUTIONS, TOGGLE_SCENE_VIEW_COMMAND, TOGGLE_ZEN_COMMAND, WRITING_SCENE_ID} from "../../shared/scenes";
import type {SceneViewForm, WorkbenchMode} from "../../shared/scenes";
import {workbenchTestText} from "../../testing/text";
import {SET_PART_HIDDEN_COMMAND} from "../commands/part-commands";
import type {LayoutDocStore} from "../state/layout-doc-store";
import {defaultLayoutDoc, openNewViewSection} from "../state/default-tree";
import {layoutProjectionOptions} from "../state/layout-constraints";
import {sceneFloatPanelId} from "../state/scene-floats";
import {projectSceneLayout} from "../state/scene-projection";
import type {SceneArrangement} from "../state/records";
import type {LiftedPart, SceneEntry, SceneEphemeralState, SceneStore, ZenState} from "../state/scene-store";
import type {ShellChrome} from "../titlebar/titlebar-source";
import type {ViewCatalog, ViewSource} from "../views/registry";
import WorkbenchPanelHead from "./WorkbenchPanelHead.vue";
import WorkbenchShell from "./WorkbenchShell.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const CHAPTERS_VIEW = "nbook.canon.chapters";

const CHEAT_VIEW = "nbook.plot.chapter-cheat";
const BEATS_VIEW = "nbook.plot.chapter-beats";
const DRAFT_VIEW = "nbook.plot.chapter-draft";

const CATALOG: ViewCatalog = new Map([
    [CHAPTERS_VIEW, {title: "章节", icon: "i-lucide-list-tree", location: "sidebar", order: 10, layout: "fill"}],
    [CHEAT_VIEW, {title: "本章剧情", icon: "i-lucide-scroll-text", location: "auxiliarybar", order: 20, layout: "fill", revealRegion: false, defaultPlaced: false}],
    [BEATS_VIEW, {title: "细纲", icon: "i-lucide-list-ordered", location: "auxiliarybar", order: 21, layout: "fill", revealRegion: false, defaultPlaced: false, sceneOnly: true}],
    [DRAFT_VIEW, {title: "粗纲", icon: "i-lucide-file-text", location: "auxiliarybar", order: 22, layout: "fill", revealRegion: false, defaultPlaced: false, sceneOnly: true}],
]);

const SCENES: ReadonlyArray<SceneEntry> = [
    ...BUILTIN_SCENE_CONTRIBUTIONS.map((item) => ({
        id: item.id,
        plugin: "nbook.workbench",
        order: item.declaration.order ?? 0,
        custom: false,
        declaration: item.declaration,
    })),
    {
        id: "nbook.scene.causal",
        plugin: "nbook.plot",
        order: 25,
        custom: false,
        declaration: {
            title: "因果",
            icon: "i-lucide-network",
            order: 25,
            primaryRegion: "editor",
            sidebarContainer: null,
            visibleViews: [],
            panel: "hidden",
            showActivityBar: false,
            showStatusBar: true,
            agentMode: "floating",
            hideEditorTabs: true,
        } as const,
    },
].sort((a, b) => a.order - b.order);

function createFixture(initialMode: WorkbenchMode = "scene", initialSceneId = WRITING_SCENE_ID, initialAccount: Component | null = null) {
    const mode = ref<WorkbenchMode>(initialMode);
    const activeSceneId = ref(initialSceneId);
    const account = shallowRef<Component | null>(initialAccount);
    const sidebarHidden = ref<Record<string, boolean>>({});
    const panelOpen = ref<Record<string, boolean>>({});
    const settingsOpen = ref(false);
    const zen = shallowRef<ZenState | null>(null);
    const patchZen = (patch: Partial<ZenState>): void => {
        if (zen.value !== null) zen.value = {...zen.value, ...patch};
    };
    const auxView = ref<Record<string, string>>({});
    const lifted = shallowRef<LiftedPart | null>(null);
    const arrangement = ref<Record<string, SceneArrangement>>({});
    const extent = shallowRef<{readonly width: number; readonly height: number} | null>({width: 1440, height: 900});
    const activated: string[] = [];
    const baseDoc = shallowRef<LayoutDoc>(defaultLayoutDoc(CATALOG));
    const executed: Array<{id: string; args: unknown}> = [];

    const activeScene = computed(() => SCENES.find((entry) => entry.id === activeSceneId.value) ?? SCENES[0]!);
    const ephemeral = computed<SceneEphemeralState>(() => ({
        sidebarView: {},
        auxView: auxView.value,
        lifted: lifted.value,
        arrangement: arrangement.value,
        stageEditorOpen: false,
        panelOpen: panelOpen.value,
        sidebarHidden: sidebarHidden.value,
        agentRailCollapsed: false,
        stageContainer: {},
        zen: zen.value,
    }));
    const projected = computed(() => (mode.value === "scene"
        ? projectSceneLayout(baseDoc.value, {scene: activeScene.value, ephemeral: ephemeral.value}, 1440, CATALOG)
        : null));
    const effectiveDoc = computed(() => projected.value?.doc ?? baseDoc.value);
    const sceneRemoved = computed(() => projected.value?.removedPanels ?? new Set<string>());
    const projection = computed(() => projectLayoutDoc(effectiveDoc.value, layoutProjectionOptions({
        doc: effectiveDoc.value,
        catalog: CATALOG,
        viewportWidth: 1440,
        removed: sceneRemoved.value,
        hideAuxiliaryRail: projected.value?.hideAuxiliaryRail,
    })));
    const sidebarVisible = computed(() => effectiveDoc.value.panels.sidebar?.hidden !== true);
    const panelVisible = computed(() => (mode.value === "scene"
        ? panelOpen.value[activeSceneId.value] === true
        : effectiveDoc.value.panels.panel?.hidden !== true));

    const layout = {
        state: {
            get ready() { return true; },
            get catalog() { return CATALOG; },
            get containers() { return new Map(); },
            get visibleTabs() { return new Set([...(sidebarVisible.value ? [`view:${CHAPTERS_VIEW}`] : []), ...Object.values(auxView.value).map((id) => `view:${id}`)]); },
            get collapse() { return {removed: new Set<string>(), squeezed: false}; },
            get sceneRemoved() { return sceneRemoved.value; },
            get maximized() { return null; },
            get overlayPanel() { return null; },
            get presented() { return {}; },
            get rail() { return null; },
            get railPreview() { return null; },
            get extent() { return extent.value; },
            get floatRails() { return new Map(); },
            get problems() { return []; },
            get outsideSkeleton() { return false; },
            get recordRepairs() { return []; },
        },
        actions: {
            document: () => baseDoc.value,
            effectiveDocument: () => effectiveDoc.value,
            rendered: () => effectiveDoc.value,
            renderedPresentation: () => projection.value,
            projectionOptions: () => layoutProjectionOptions({doc: effectiveDoc.value, catalog: CATALOG, viewportWidth: 1440}),
            floats: () => effectiveDoc.value.floats.map((item) => ({id: item.panel, rect: item.rect})),
            partVisible: (part: string) => (part === "sidebar" ? sidebarVisible.value : part === "panel" ? panelVisible.value : false),
            acceptRailBounds: () => undefined,
            acceptEditorDrag: () => undefined,
            acceptExtent: () => undefined,
            acceptCardSpacing: () => undefined,
            acceptPresented: () => undefined,
            acceptPreview: () => undefined,
            commitGesture: () => ({sidebar: null, panel: null, panelHeight: null}),
            focusPanel: () => undefined,
            raiseFloat: () => undefined,
            activate: (key: string) => void activated.push(key),
            reorderTab: () => undefined,
            closeTab: () => undefined,
            toggleMaximized: () => undefined,
            showContainer: () => undefined,
            moveContainer: () => undefined,
            resetContainer: () => undefined,
            permitsMoveContainer: () => true,
            moveEntryBefore: () => undefined,
            railWidthOf: () => 0,
            floatRailHandle: () => null,
            floatBounds: () => ({min: {width: 240, height: 180}, max: {width: 800, height: 600}}),
            previewFloat: () => undefined,
            resizeFloat: () => undefined,
            acceptSceneFloatRects: () => undefined,
            moveFloat: () => undefined,
            previewRailWidth: () => undefined,
            commitRailWidth: () => undefined,
            previewFloatRailWidth: () => undefined,
            commitFloatRailWidth: () => undefined,
            requestRailExpanded: () => ({ok: false as const}),
            requestFloatRailExpanded: () => ({ok: false as const}),
            retry: () => undefined,
            discard: () => undefined,
        },
    } as unknown as LayoutDocStore;

    const scenes = {
        state: {
            get mode() { return mode.value; },
            get activeSceneId() { return activeSceneId.value; },
            get activeScene() { return activeScene.value; },
            get scenes() { return SCENES; },
            get ready() { return true; },
            get ephemeral() { return ephemeral.value; },
            get companion() { return {mode: "collapsed" as const, restore: "float" as const, position: null}; },
            get companionHidden() { return true; },
            get rightEdgeTaken() { return false; },
            get zen() { return zen.value; },
        },
        actions: {
            setSceneSidebarHidden: (sceneId: string, hidden: boolean) => {
                sidebarHidden.value = {...sidebarHidden.value, [sceneId]: hidden};
            },
            setScenePanelOpen: (sceneId: string, open: boolean) => {
                panelOpen.value = {...panelOpen.value, [sceneId]: open};
            },
            setScenePanelHeight: () => undefined,
            setScenePanelContainer: () => undefined,
            setCompanionNarrow: () => undefined,
            setZenDirectory: (directory: boolean) => patchZen({directory}),
            setAuxView: (sceneId: string, nextAux: string | null) => {
                if (zen.value !== null) {
                    patchZen({auxView: nextAux});
                    return;
                }
                const next = {...auxView.value};
                if (nextAux === null) delete next[sceneId];
                else next[sceneId] = nextAux;
                auxView.value = next;
            },
            setLifted: (next: LiftedPart | null) => {
                lifted.value = next;
            },
            arrangePart: (sceneId: string, viewId: string, form: SceneViewForm) => {
                const prev = arrangement.value[sceneId] ?? {aux: {form: "island" as const, position: null}, parts: {}};
                const prevPart = prev.parts?.[viewId] ?? {form: "stacked" as const, position: null};
                arrangement.value = {
                    ...arrangement.value,
                    [sceneId]: {
                        ...prev,
                        parts: {...prev.parts, [viewId]: {...prevPart, form}},
                    },
                };
            },
            yieldRightEdge: () => undefined,
            setAuxRect: () => undefined,
            setStageEditorOpen: () => undefined,
            setCompanionMode: () => undefined,
            setCompanionPosition: () => undefined,
            expandCompanion: () => undefined,
            showStageContainer: () => undefined,
            setAgentRailCollapsed: () => undefined,
        },
    } as unknown as SceneStore;

    const commands = {
        execute: async (id: string, args: Record<string, unknown> = {}) => {
            executed.push({id, args});
            if (id === TOGGLE_ZEN_COMMAND) zen.value = zen.value === null ? {directory: false, auxView: null, auxRect: null, parts: {}, companion: false, companionPosition: null, marksHidden: false} : null;
            if (id === SET_PART_HIDDEN_COMMAND && args.part === "sidebar") {
                const nextHidden = typeof args.hidden === "boolean" ? args.hidden : sidebarVisible.value;
                if (mode.value === "scene") {
                    sidebarHidden.value = {...sidebarHidden.value, [activeSceneId.value]: nextHidden};
                } else {
                    const updated = setPanelHidden(baseDoc.value, "sidebar", nextHidden);
                    if (updated.ok) baseDoc.value = updated.doc;
                }
            }
            if (id === SET_PART_HIDDEN_COMMAND && args.part === "panel") {
                const currentOpen = panelOpen.value[activeSceneId.value] === true;
                const nextHidden = typeof args.hidden === "boolean" ? args.hidden : currentOpen;
                if (mode.value === "scene") {
                    panelOpen.value = {...panelOpen.value, [activeSceneId.value]: !nextHidden};
                } else {
                    const updated = setPanelHidden(baseDoc.value, "panel", nextHidden);
                    if (updated.ok) baseDoc.value = updated.doc;
                }
            }
            if (id === TOGGLE_SETTINGS_COMMAND) {
                settingsOpen.value = !settingsOpen.value;
            }
            return {ok: true as const, value: null};
        },
        get: () => ({ok: false as const, code: "not-found" as const}),
        isEnabled: () => ({ok: true as const, value: true}),
        onDidExecute: () => () => undefined,
    } as unknown as CommandService;

    const DummySidebarView = defineComponent({
        name: "DummySidebarView",
        props: {context: {type: Object, required: true}},
        setup: (props) => () => h("div", {"data-dummy-chapters": "", "data-dummy-location": `${String(props.context.id)}:${String(props.context.location.value)}`}, "章节目录"),
    });

    const views: ViewSource = {
        delivery: () => ({kind: "available"}),
        load: async () => ({status: "loaded", component: DummySidebarView}),
        retry: async () => ({status: "activated"}),
    };

    const chrome: ShellChrome = {
        menus: () => [],
        searchShortcut: () => "Ctrl+Shift+P",
        commandTitle: (id) => (id === TOGGLE_SETTINGS_COMMAND ? "设置" : id === TOGGLE_ZEN_COMMAND ? "禅模式" : null),
        statusEntries: () => [],
        statusMeasure: () => null,
        titleEntries: () => [],
        commandShortcut: () => null,
        book: () => null,
        account: () => account.value,
        runBook: () => false,
        activityEntries: () => [],
        sceneActions: () => [],
        isOn: (key) => (key === SETTINGS_WINDOW_OPEN_KEY ? settingsOpen.value : false),
        runSceneAction: () => undefined,
        runItem: () => undefined,
        viewActions: (viewId) => ({buttons: viewId === CHEAT_VIEW ? [{key: "note", command: "nbook.plot.note", title: "记一拍", icon: "i-lucide-plus", disabledReason: null}] : [], menu: []}),
        runViewAction: () => undefined,
    };

    const wrapper = mount(WorkbenchShell, {
        props: {
            layout,
            scenes,
            commands,
            views,
            chrome,
            project: "星瑕",
            appearance: "light",
            reportGridIssues: () => undefined,
        },
        global: {provide: provideText(workbenchTestText("zh-CN"))},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return {wrapper, commands, zen, mode, activeSceneId, sidebarHidden, settingsOpen, account, executed, baseDoc, auxView, lifted, arrangement, activated};
}

describe("WorkbenchShell 顶栏方案 A（左岛头收起钮 + 主区左上展开钮 + 标题栏的齿轮）", () => {
    it("写作景（有左岛）：左岛头右端常显收起钮，左栏底没有设置那一行，收起后主区左上露出展开钮并可对称展开", async () => {
        const {wrapper, settingsOpen} = createFixture("scene", WRITING_SCENE_ID);
        await nextTick();
        await nextTick();

        // 顶栏没有侧栏开关
        expect(wrapper.find("[data-titlebar-scene-sidebar]").exists()).toBe(false);

        // 左岛头右端常显收起钮，无主区展开钮
        const collapseBtn = wrapper.get('[data-panel-action="nbook.workbench.scene-sidebar-collapse"]');
        expect(collapseBtn.attributes("aria-label")).toBe("收起侧栏");
        expect(wrapper.find("[data-scene-sidebar-expand]").exists()).toBe(false);

        // 设置的齿轮统一在顶栏右上角，左栏底和场景最底细栏都没有第二处设置入口。
        expect(wrapper.find("[data-scene-sidebar-foot]").exists()).toBe(false);
        expect(wrapper.find("[data-scene-bottom-settings]").exists()).toBe(false);
        expect(wrapper.find("[data-scene-bottom-appearance]").exists()).toBe(false);
        expect(wrapper.find("[data-scene-bottom-account]").exists()).toBe(false);
        const gear = wrapper.get("[data-titlebar-settings]");
        expect(gear.attributes("aria-pressed")).toBe("false");
        await gear.trigger("click");
        await nextTick();
        expect(settingsOpen.value).toBe(true);
        expect(wrapper.get("[data-titlebar-settings]").attributes("aria-pressed")).toBe("true");

        // 点击左岛头收起钮 -> 左栏收起，主区左上角自然露出展开钮
        await collapseBtn.trigger("click");
        await nextTick();
        await nextTick();
        const expandBtn = wrapper.get("[data-scene-sidebar-expand]");
        expect(expandBtn.attributes("aria-label")).toBe("展开侧栏");

        // 点击主区左上角展开钮 -> 左栏恢复，展开钮消失，收起钮回到左岛头
        await expandBtn.trigger("click");
        await nextTick();
        await nextTick();
        expect(wrapper.find("[data-scene-sidebar-expand]").exists()).toBe(false);
        expect(wrapper.find('[data-panel-action="nbook.workbench.scene-sidebar-collapse"]').exists()).toBe(true);
    });

    it("无左岛场景（因果景）：彻底不显示左岛收起钮、主区展开钮，顶栏的齿轮仍在且最底细栏不画禅模式", async () => {
        const {wrapper} = createFixture("scene", "nbook.scene.causal");
        await nextTick();
        await nextTick();

        expect(wrapper.find("[data-titlebar-scene-sidebar]").exists()).toBe(false);
        expect(wrapper.find('[data-panel-action="nbook.workbench.scene-sidebar-collapse"]').exists()).toBe(false);
        expect(wrapper.find("[data-scene-sidebar-expand]").exists()).toBe(false);
        expect(wrapper.find("[data-titlebar-settings]").exists()).toBe(true);
        expect(wrapper.find("[data-scene-bottom-settings]").exists()).toBe(false);
        expect(wrapper.find("[data-scene-bottom-zen]").exists()).toBe(false);
    });

    it("IDE 模式：齿轮仍在标题栏里，不渲染场景最底细栏，也不出现场景左岛收起钮、主区展开钮", async () => {
        const {wrapper, settingsOpen} = createFixture("ide", WRITING_SCENE_ID);
        await nextTick();
        await nextTick();

        expect(wrapper.find('[data-panel-action="nbook.workbench.scene-sidebar-collapse"]').exists()).toBe(false);
        expect(wrapper.find("[data-scene-sidebar-expand]").exists()).toBe(false);
        expect(wrapper.find("[data-workbench-scene-bottom-bar]").exists()).toBe(false);
        await wrapper.get("[data-titlebar-settings]").trigger("click");
        expect(settingsOpen.value).toBe(true);
    });

    it("账号头像位：场景模式与 IDE 模式（无论活动栏显隐）均只在顶栏右上角出现 1 处，底栏与活动栏零重复；账户未启用时不画头像", async () => {
        const MockAvatar = markRaw(defineComponent({
            name: "ShellMockAvatar",
            props: {placement: {type: String, default: "header"}},
            setup: (props) => () => h("button", {type: "button", "data-account-avatar": "", "data-placement": props.placement}, "夏"),
        }));
        const {wrapper, mode, account, baseDoc} = createFixture("scene", WRITING_SCENE_ID, MockAvatar);
        await nextTick();
        await nextTick();
        expect(wrapper.findAll("[data-account-avatar]")).toHaveLength(1);
        expect(wrapper.get("[data-workbench-titlebar] [data-account-avatar]").attributes("data-placement")).toBe("titlebar");
        expect(wrapper.find("[data-workbench-scene-bottom-bar] [data-account-avatar]").exists()).toBe(false);
        expect(wrapper.find("[data-activity-account] [data-account-avatar]").exists()).toBe(false);

        // IDE 模式活动栏显示：仍在顶栏右上角，活动栏底部不再重复画头像。
        mode.value = "ide";
        await nextTick();
        await nextTick();
        expect(wrapper.findAll("[data-account-avatar]")).toHaveLength(1);
        expect(wrapper.get("[data-workbench-titlebar] [data-account-avatar]").attributes("data-placement")).toBe("titlebar");
        expect(wrapper.find("[data-activity-account]").exists()).toBe(false);

        // IDE 模式隐藏活动栏：头像仍在顶栏右上角，同一屏只有 1 处。
        const hidden = setBarHidden(baseDoc.value, "activitybar", true);
        if (hidden.ok) baseDoc.value = hidden.doc;
        await nextTick();
        await nextTick();
        expect(wrapper.findAll("[data-account-avatar]")).toHaveLength(1);
        expect(wrapper.get("[data-workbench-titlebar] [data-account-avatar]").attributes("data-placement")).toBe("titlebar");
        expect(wrapper.find("[data-activity-account]").exists()).toBe(false);

        // 重新显示活动栏：头像仍在顶栏右上角，活动栏无重复。
        const restored = setBarHidden(baseDoc.value, "activitybar", false);
        if (restored.ok) baseDoc.value = restored.doc;
        await nextTick();
        await nextTick();
        expect(wrapper.findAll("[data-account-avatar]")).toHaveLength(1);
        expect(wrapper.get("[data-workbench-titlebar] [data-account-avatar]").attributes("data-placement")).toBe("titlebar");
        expect(wrapper.find("[data-activity-account]").exists()).toBe(false);

        account.value = null;
        await nextTick();
        expect(wrapper.findAll("[data-account-avatar]")).toHaveLength(0);
        expect(wrapper.find("[data-titlebar-settings]").exists()).toBe(true);
    });

    it("场景模式最底细栏的底部面板开关默认收起、点开再点收起且与 IDE 独立；有未读通知时安静露铃铛、无未读时不占位", async () => {
        const {wrapper, mode, baseDoc} = createFixture("scene", WRITING_SCENE_ID);
        await nextTick();
        await nextTick();
        const toggle = () => wrapper.get("[data-scene-bottom-panel-toggle]");
        expect(toggle().attributes("aria-pressed")).toBe("false");
        expect(wrapper.get("[data-scene-bottom-zen]").attributes("aria-label")).toContain("禅模式");
        expect(wrapper.find("[data-scene-bottom-notifications]").exists()).toBe(false);
        expect(wrapper.find("[data-scene-bottom-activity]").exists()).toBe(false);

        await toggle().trigger("click");
        await nextTick();
        await nextTick();
        expect(toggle().attributes("aria-pressed")).toBe("true");
        // IDE 底层文档里的 panel 仍保持隐藏，不互相污染
        expect(baseDoc.value.panels.panel?.hidden).toBe(true);

        await toggle().trigger("click");
        await nextTick();
        await nextTick();
        expect(toggle().attributes("aria-pressed")).toBe("false");

        await wrapper.setProps({unreadNotifications: 2});
        await nextTick();
        expect(wrapper.find("[data-scene-bottom-notifications]").exists()).toBe(true);
        await wrapper.setProps({unreadNotifications: 0});
        await nextTick();
        expect(wrapper.find("[data-scene-bottom-notifications]").exists()).toBe(false);

        mode.value = "ide";
        await nextTick();
        expect(wrapper.find("[data-workbench-scene-bottom-bar]").exists()).toBe(false);
    });
});

describe("禅模式的外壳", () => {
    const settle = async (): Promise<void> => {
        for (let index = 0; index < 4; index += 1) await nextTick();
    };
    const press = async (key = "Escape", init: KeyboardEventInit = {}): Promise<KeyboardEvent> => {
        const event = new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init});
        document.body.dispatchEvent(event);
        await settle();
        return event;
    };

    it("进去：标题栏收掉、不可交互，只留稿纸与顶上那条；出来标题栏与左岛原样回来", async () => {
        const {wrapper, commands} = createFixture("scene", WRITING_SCENE_ID);
        await settle();
        const titlebar = () => wrapper.get<HTMLElement>("[data-shell-titlebar]").element;
        const before = titlebar().style.height;
        expect([before !== "0px", wrapper.find("[data-zen-bar]").exists()]).toEqual([true, false]);

        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        expect(titlebar().style.height).toBe("0px");
        expect(titlebar().hasAttribute("inert")).toBe(true);
        expect(wrapper.find("[data-scene-sidebar-expand]").exists()).toBe(false);
        expect(wrapper.get("[data-zen-bar]").attributes("data-shown")).toBe("");

        await wrapper.get("[data-zen-exit]").trigger("click");
        await settle();
        expect([titlebar().style.height, titlebar().hasAttribute("inert"), wrapper.find("[data-zen-bar]").exists()]).toEqual([before, false, false]);
        expect(wrapper.find('[data-panel-action="nbook.workbench.scene-sidebar-collapse"]').exists()).toBe(true);
    });

    it("目录抽屉里是章节视图的同一个实例；按在外面就收，退出后它回到左岛", async () => {
        const {wrapper, commands, zen} = createFixture("scene", WRITING_SCENE_ID);
        await settle();
        const chapters = wrapper.get("[data-dummy-chapters]").element;
        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        await wrapper.get("[data-zen-directory-toggle]").trigger("click");
        await settle();
        const drawer = wrapper.get("[data-zen-directory]");
        expect([drawer.attributes("data-open"), drawer.element.contains(chapters)]).toEqual(["", true]);

        wrapper.get("[data-workbench-shell]").element.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await settle();
        expect([zen.value?.directory, drawer.attributes("data-open")]).toEqual([false, undefined]);

        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        expect(wrapper.find("[data-zen-directory]").exists()).toBe(false);
        expect(wrapper.get("[data-dummy-chapters]").element).toBe(chapters);
    });

    it("指针贴到窗口左缘拉出目录；收掉以后指针离开过左缘才再拉", async () => {
        const {commands, zen} = createFixture("scene", WRITING_SCENE_ID);
        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        const move = async (clientX: number, init: PointerEventInit = {}): Promise<boolean | undefined> => {
            window.dispatchEvent(new PointerEvent("pointermove", {clientX, clientY: 300, ...init}));
            await settle();
            return zen.value?.directory;
        };
        expect(await move(3, {buttons: 1})).toBe(false);
        expect(await move(3)).toBe(true);
        await press();
        expect(await move(5)).toBe(false);
        await move(400);
        expect(await move(5)).toBe(true);
    });

    it("Escape 先收目录、再退出；别处处理过的、组字中的、有浮层开着的不算", async () => {
        const {wrapper, commands, zen} = createFixture("scene", WRITING_SCENE_ID);
        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        await wrapper.get("[data-zen-directory-toggle]").trigger("click");

        await press("Escape", {isComposing: true});
        expect(zen.value?.directory).toBe(true);
        const layer = document.body.appendChild(document.createElement("div"));
        layer.setAttribute("data-dismissable-layer", "");
        await press();
        expect(zen.value?.directory).toBe(true);
        layer.remove();
        const handled = (event: Event): void => event.preventDefault();
        document.body.addEventListener("keydown", handled);
        await press();
        document.body.removeEventListener("keydown", handled);
        expect(zen.value?.directory).toBe(true);

        expect((await press()).defaultPrevented).toBe(true);
        expect([zen.value === null, zen.value?.directory]).toEqual([false, false]);
        await press();
        expect(zen.value).toBeNull();
        expect((await press()).defaultPrevented).toBe(false);
    });

    it("焦点在正文里按 Escape 也退出：编辑器对每个 Escape 都 preventDefault，不当成被处理过", async () => {
        const {commands, zen} = createFixture("scene", WRITING_SCENE_ID);
        await commands.execute(TOGGLE_ZEN_COMMAND, {});
        await settle();
        const prose = document.body.appendChild(document.createElement("div"));
        prose.setAttribute("data-editor-prose", "");
        prose.addEventListener("keydown", (event) => event.preventDefault());
        prose.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await settle();
        prose.remove();
        expect(zen.value).toBeNull();
    });
});

describe("借进场景的视图（IDE 布局里放在别处）", () => {
    it("标题区、动作、所在区域照常，点标题不改 IDE 布局里那一节的收起状态", async () => {
        const fixture = createFixture("scene", WRITING_SCENE_ID);
        const placed = openNewViewSection(fixture.baseDoc.value, CHEAT_VIEW, "sidebar", `view:${CHEAT_VIEW}`, CATALOG);
        if (!placed.ok) throw new Error(placed.message);
        const section = placed.doc.panels;
        const original = Object.keys(section).find((id) => section[id]!.tabs.some((tab) => tab.kind === "view" && tab.viewId === CHEAT_VIEW))!;
        const collapsed = setPanelCollapsed(placed.doc, original, true);
        if (!collapsed.ok) throw new Error(collapsed.message);
        fixture.baseDoc.value = collapsed.doc;
        fixture.auxView.value = {[WRITING_SCENE_ID]: CHEAT_VIEW};
        await flushPromises();

        const borrowed = `scene:${CHEAT_VIEW}`;
        const head = fixture.wrapper.findAllComponents(WorkbenchPanelHead).find((item) => item.props("panelId") === borrowed)!;
        expect(head.props("titleOnly")).toBe(true);
        expect(head.text()).toContain("本章剧情");
        expect(fixture.wrapper.find('[data-title-action-key="note"]').exists()).toBe(true);
        expect(document.querySelector(`[data-dummy-location^="${CHEAT_VIEW}:"]`)?.getAttribute("data-dummy-location")).toBe(`${CHEAT_VIEW}:auxiliarybar`);
        head.vm.$emit("activate", `view:${CHEAT_VIEW}`);
        expect(fixture.activated).toEqual([]);
    });
});

describe("场景浮卡收回动画并发与打断保护", () => {
    interface PendingAnimation {
        readonly element: HTMLElement;
        readonly cancelled: boolean;
        readonly settle: () => void;
    }

    function installControllableAnimations(layers: ReadonlyArray<HTMLElement>): {
        readonly started: PendingAnimation[];
        readonly finishAll: () => void;
    } {
        const started: PendingAnimation[] = [];
        for (const layer of layers) {
            layer.animate = () => {
                let resolveFinished!: (value: Animation) => void;
                let rejectFinished!: (reason?: unknown) => void;
                const finished = new Promise<Animation>((resolve, reject) => {
                    resolveFinished = resolve;
                    rejectFinished = reject;
                });
                let cancelled = false;
                const fake = {
                    finished,
                    cancel: () => {
                        if (cancelled) return;
                        cancelled = true;
                        rejectFinished(new DOMException("cancelled", "AbortError"));
                    },
                } as unknown as Animation;
                const record: PendingAnimation = {
                    element: layer,
                    get cancelled() { return cancelled; },
                    settle: () => {
                        if (!cancelled) resolveFinished(fake);
                    },
                };
                started.push(record);
                return fake;
            };
        }
        return {
            started,
            finishAll: () => {
                for (const item of started) item.settle();
            },
        };
    }

    async function mountFloatingBeats() {
        document.documentElement.style.setProperty("--motion-move", "200ms");
        document.documentElement.style.setProperty("--motion-fast", "140ms");
        const fixture = createFixture("scene", WRITING_SCENE_ID);
        fixture.auxView.value = {[WRITING_SCENE_ID]: CHEAT_VIEW};
        fixture.arrangement.value = {
            [WRITING_SCENE_ID]: {
                aux: {form: "island", position: null},
                parts: {[BEATS_VIEW]: {form: "float", position: {x: 620, y: 120}}},
            },
        };
        await flushPromises();
        await nextTick();
        const surface = fixture.wrapper.get<HTMLElement>("[data-workbench-surface]").element;
        surface.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900);
        // happy-dom 没有 elementsFromPoint，拖动手势判定需要它返回画布。
        Object.assign(document, {elementsFromPoint: () => [surface]});
        const panelId = sceneFloatPanelId(BEATS_VIEW);
        const layers = [
            fixture.wrapper.get<HTMLElement>(`[data-leaf="${panelId}"]`).element,
            fixture.wrapper.get<HTMLElement>(`[data-content-leaf="${panelId}"]`).element,
            fixture.wrapper.get<HTMLElement>(`[data-float-chrome="${panelId}"]`).element,
        ];
        // happy-dom 的 getComputedStyle 不从 documentElement 继承自定义属性，直接写在浮窗外框上提供动效时长。
        layers[0]!.style.setProperty("--motion-move", "200ms");
        layers[0]!.style.setProperty("--motion-fast", "140ms");
        const animations = installControllableAnimations(layers);
        return {fixture, panelId, layers, animations};
    }

    afterEach(() => {
        document.documentElement.style.removeProperty("--motion-move");
        document.documentElement.style.removeProperty("--motion-fast");
    });

    it("连点浮卡收回钮与在浮窗内连按 Escape：不并发第二组动画，不提前剥离 data-part-landing，收尾干净清掉 lifted", async () => {
        const {fixture, panelId, layers, animations} = await mountFloatingBeats();
        const retractBtn = fixture.wrapper.get(`[data-leaf="${panelId}"] [data-panel-action="${TOGGLE_SCENE_VIEW_COMMAND}"]`);

        await retractBtn.trigger("click");
        await nextTick();
        await nextTick();
        expect(fixture.lifted.value?.landing).toBeTypeOf("number");
        expect(animations.started).toHaveLength(layers.length);
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(true);

        // 动画进行中再次点击收回钮与触发 Escape，均应被忽略。
        await retractBtn.trigger("click");
        layers[1]!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(animations.started).toHaveLength(layers.length);
        expect(animations.started.every((item) => !item.cancelled)).toBe(true);
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(true);

        // 放行动画收尾后，lifted 清空、动画全部 cancel、属性清理完毕。
        animations.finishAll();
        await flushPromises();
        await nextTick();
        expect(fixture.lifted.value).toBeNull();
        expect(animations.started.every((item) => item.cancelled)).toBe(true);
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(false);
    });

    it("收回动画途中切换场景：立即取消在途 WAAPI 动画并清理 data-part-landing 与 lifted", async () => {
        const {fixture, panelId, layers, animations} = await mountFloatingBeats();
        const retractBtn = fixture.wrapper.get(`[data-leaf="${panelId}"] [data-panel-action="${TOGGLE_SCENE_VIEW_COMMAND}"]`);

        await retractBtn.trigger("click");
        await nextTick();
        await nextTick();
        expect(animations.started).toHaveLength(layers.length);
        expect(fixture.lifted.value?.landing).toBeTypeOf("number");

        // 落回途中切走场景：必须立刻取消在途动画并清理状态，不留悬挂 landing。
        fixture.activeSceneId.value = "nbook.scene.causal";
        await flushPromises();
        await nextTick();
        expect(animations.started.every((item) => item.cancelled)).toBe(true);
        expect(fixture.lifted.value).toBeNull();
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(false);
    });

    it("第一张浮卡收回途中拖动第二张浮卡：立即取消旧动画并清理旧卡状态，旧动画结束不误清第二张浮卡的拖动状态", async () => {
        const {fixture, panelId, layers, animations} = await mountFloatingBeats();
        // 同时打开第二张浮卡（粗纲），验证第一张飞回途中拖动第二张不会互相干扰或被旧动画清掉 lifted。
        fixture.arrangement.value = {
            [WRITING_SCENE_ID]: {
                aux: {form: "island", position: null},
                parts: {
                    [BEATS_VIEW]: {form: "float", position: {x: 620, y: 120}},
                    [DRAFT_VIEW]: {form: "float", position: {x: 220, y: 140}},
                },
            },
        };
        await flushPromises();
        await nextTick();
        const draftPanelId = sceneFloatPanelId(DRAFT_VIEW);
        const retractBtn = fixture.wrapper.get(`[data-leaf="${panelId}"] [data-panel-action="${TOGGLE_SCENE_VIEW_COMMAND}"]`);

        await retractBtn.trigger("click");
        await nextTick();
        await nextTick();
        expect(animations.started).toHaveLength(layers.length);
        expect(fixture.lifted.value?.viewId).toBe(BEATS_VIEW);
        expect(fixture.lifted.value?.landing).toBeTypeOf("number");

        // 第一张卡飞行途中，抓住第二张浮卡（粗纲）的标题条并直接拖到右栏上触发 `sceneDragRules.item().over()`。
        const auxLeaf = fixture.wrapper.get<HTMLElement>(`[data-leaf="section:${CHEAT_VIEW}"]`).element;
        auxLeaf.getBoundingClientRect = () => new DOMRect(1040, 60, 380, 800);
        const root = fixture.wrapper.get<HTMLElement>("[data-workbench-shell]").element;
        root.setPointerCapture = () => undefined;
        root.hasPointerCapture = () => true;
        root.releasePointerCapture = () => undefined;
        const draftHead = fixture.wrapper.get<HTMLElement>(`[data-leaf="${draftPanelId}"] [data-panel-head]`).element;
        draftHead.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 9, button: 0, isPrimary: true, clientX: 280, clientY: 160, bubbles: true}));
        window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 9, buttons: 1, clientX: 1100, clientY: 120, bubbles: true}));
        await flushPromises();
        await nextTick();

        // 拖动已真正启动，旧卡在途动画全部取消、data-part-landing 已移除，新 lifted 属于粗纲且不携带旧 landing 轮次。
        expect(document.documentElement.hasAttribute("data-workbench-dragging")).toBe(true);
        expect(animations.started.every((item) => item.cancelled)).toBe(true);
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(false);
        expect(fixture.lifted.value?.viewId).toBe(DRAFT_VIEW);
        expect(fixture.lifted.value?.landing).toBeUndefined();

        // 旧动画 promise 随后结束也不得清掉第二张卡正在拖动中的 lifted 或卸载第二张浮窗。
        animations.finishAll();
        await flushPromises();
        expect(document.documentElement.hasAttribute("data-workbench-dragging")).toBe(true);
        expect(fixture.lifted.value?.viewId).toBe(DRAFT_VIEW);
        expect(fixture.lifted.value?.landing).toBeUndefined();
        expect(fixture.wrapper.find(`[data-leaf="${draftPanelId}"]`).exists()).toBe(true);

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(document.documentElement.hasAttribute("data-workbench-dragging")).toBe(false);
    });

    it("目标槽位祖先携带非常规 transform 导致 DOMMatrix 抛错时，落回仍可安全收尾不卡死 lifted", async () => {
        const {fixture, panelId, layers, animations} = await mountFloatingBeats();
        // 在画布内构造一个带非法 transform 的目标槽位，验证 settledSlotRect 与 landWindow 的 try/finally 兜底。
        const surface = fixture.wrapper.get<HTMLElement>("[data-workbench-surface]").element;
        const badAncestor = document.createElement("div");
        badAncestor.style.transform = "translateX(var(--broken-swap))";
        const slot = document.createElement("div");
        slot.setAttribute("data-scene-slot", BEATS_VIEW);
        slot.getBoundingClientRect = () => new DOMRect(1059, 103, 365, 400);
        badAncestor.appendChild(slot);
        surface.appendChild(badAncestor);

        const retractBtn = fixture.wrapper.get(`[data-leaf="${panelId}"] [data-panel-action="${TOGGLE_SCENE_VIEW_COMMAND}"]`);
        await retractBtn.trigger("click");
        await nextTick();
        await nextTick();
        expect(animations.started).toHaveLength(layers.length);

        animations.finishAll();
        await flushPromises();
        await nextTick();
        expect(fixture.lifted.value).toBeNull();
        for (const layer of layers) expect(layer.hasAttribute("data-part-landing")).toBe(false);
    });
});
