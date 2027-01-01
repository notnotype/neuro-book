/**
 * 工作台双维与场景命令（w00066/t05）：
 * - `nbook.view.set-mode`：在场景模式与 IDE 全功能模式之间切换（省略参数时直接反转）；
 * - `nbook.view.select-scene`：切换到指定场景（省略参数时打开命令面板选择器列出全部已注册场景）；
 * - `nbook.view.toggle-scene-view`：把当前场景左岛可换看的视图、右栏按需打开的视图换上或收回（场景动作用）；
 * - `nbook.view.toggle-zen`、`nbook.view.toggle-zen-marks`：进出禅模式，在里面暂时不画正文的标记；
 * - `nbook.view.toggle-stage-editor`：Agent 景的对照文档；
 * - `nbook.view.toggle-companion`：在写作/设定等场景下展开或收起写作搭子浮层（`workbench.companions`），展开回到收起前的形态。
 */

import {findTab, isFloating, regionOf} from "@notnotype/nb-workbench-layout";
import {Type} from "typebox";

import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";

import type {QuickPick} from "../../shared/contracts";
import {ARRANGE_SCENE_VIEW_COMMAND, STACK_SCENE_VIEWS_COMMAND, TOGGLE_SCENE_VIEW_COMMAND, TOGGLE_SCENE_VIEW_FLOAT_COMMAND, TOGGLE_STAGE_EDITOR_COMMAND, TOGGLE_ZEN_COMMAND, TOGGLE_ZEN_MARKS_COMMAND} from "../../shared/scenes";
import type {SceneViewForm, WorkbenchMode} from "../../shared/scenes";
import {workbenchText} from "../../shared/text";
import {implicitContainerOf, regionAnchor} from "../state/containers";
import type {LayoutDocStore} from "../state/layout-doc-store";
import {viewKey} from "../state/layout-present";
import {workbenchState} from "../state/public-state";
import {sceneAuxPlacement, sceneAuxView, scenePieces, sceneSidebarView} from "../state/scene-store";
import type {SceneStore} from "../state/scene-store";
import {presentInScene} from "./part-commands";

export const SET_MODE_COMMAND = "nbook.view.set-mode";
export const SELECT_SCENE_COMMAND = "nbook.view.select-scene";
export const TOGGLE_COMPANION_COMMAND = "nbook.view.toggle-companion";

export const AGENT_CONVERSATION_VIEW_ID = "nbook.agent.conversation";
const AGENT_CONVERSATION_TAB_KEY = viewKey(AGENT_CONVERSATION_VIEW_ID);

const Id = Type.String({minLength: 1, maxLength: 160});

export const SCENE_COMMAND_DECLARATIONS = {
    [SET_MODE_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Switch between Scene mode and full IDE mode; omit mode to toggle.",
        args: Type.Object({mode: Type.Optional(Type.Union([Type.Literal("scene"), Type.Literal("ide")]))}, {additionalProperties: false}),
        effect: "write",
        keybinding: "Mod+Alt+I",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [SELECT_SCENE_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Switch to a registered workbench scene by id; omit sceneId to pick from all registered scenes.",
        args: Type.Object({sceneId: Type.Optional(Id)}, {additionalProperties: false}),
        effect: "write",
        keybinding: "Mod+Alt+S",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [TOGGLE_SCENE_VIEW_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In scene mode, show or put away one of the views the current scene offers on demand: a view of its left panel, or a view of its right panel.",
        args: Type.Object({viewId: Id}, {additionalProperties: false}),
        effect: "write",
        // 要给视图 id，命令面板里选不了：由场景动作与快捷键带参数执行。
        expose: {agent: "never", human: false},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [TOGGLE_SCENE_VIEW_FLOAT_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In scene mode, switch the view opened on demand beside the canvas between a docked right panel and a light floating window.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [ARRANGE_SCENE_VIEW_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In scene mode, place the view opened beside the canvas, or a part taken out of it: docked in the right panel, in its own floating window, or (parts only) stacked back into the view it came from.",
        args: Type.Object({viewId: Id, form: Type.Union([Type.Literal("stacked"), Type.Literal("island"), Type.Literal("float")])}, {additionalProperties: false}),
        effect: "write",
        // 要给视图 id，命令面板里选不了：由视图自己的“摆法”菜单带参数执行。
        expose: {agent: "never", human: false},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [STACK_SCENE_VIEWS_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In scene mode, stack every part floating on the canvas back into the view it came from.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [TOGGLE_ZEN_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In the writing scene, enter or leave zen mode: only the manuscript page stays on screen.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        keybinding: "F9",
        // 笔记本的 F9 常归系统（音量、亮度），浏览器插件也爱占它。
        alternateKeybinding: "Alt+Shift+Z",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady"), workbenchState.key("zenOffered")]},
    },
    [TOGGLE_ZEN_MARKS_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In zen mode, hide or show every mark drawn on the manuscript.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        keybinding: "Alt+M",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("zen")]},
    },
    [TOGGLE_STAGE_EDITOR_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "In a conversation-stage scene, show or hide the documents beside the conversation.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady"), workbenchState.key("sceneStage")]},
    },
    [TOGGLE_COMPANION_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Expand or collapse the companion chat overlay in scene mode.",
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        keybinding: "Mod+Alt+A",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
} as const satisfies Readonly<Record<string, WrittenCommandDeclaration>>;

const DONE: CommandResult<null> = {ok: true, value: null};

/** 若 Agent 对话视图正在浮动，将它停靠回右栏（用于切入 Agent 主舞台场景或再次点击收起）。 */
export async function dockFloatingAgent(layout: LayoutDocStore): Promise<boolean> {
    const doc = layout.actions.document();
    const hit = findTab(doc, AGENT_CONVERSATION_TAB_KEY);
    if (hit === null || !isFloating(doc, hit.panel)) return false;
    const result = await layout.actions.dockFloat(hit.panel);
    return result.ok;
}

type SceneCommands = {readonly [K in keyof typeof SCENE_COMMAND_DECLARATIONS]: CommandImplementation};

export function sceneCommands(
    layout: () => LayoutDocStore | null,
    scenes: SceneStore,
    quickPick: QuickPick,
    /** 有没有能挂的写作搭子；它没登记或出错卸下时，切换只会改一份看不见的状态。 */
    companionAvailable: () => boolean = () => true,
    /** 正开着一章正文：禅模式只剩稿纸，没有稿纸时进去是一片空桌面。 */
    manuscriptOpen: () => boolean = () => true,
): SceneCommands {
    async function activateScene(sceneId: string): Promise<CommandResult<null>> {
        const entry = scenes.state.scenes.find((item) => item.id === sceneId);
        if (entry === undefined) {
            return {ok: false, code: "invalid-args", reason: workbenchText("sceneCommands.unknownScene", {sceneId})};
        }
        const store = layout();
        // 切入 Agent 主舞台场景时，若消息视图正在浮动则自动归位到主舞台，避免浮窗与空舞台重叠。
        if (store !== null && entry.declaration.agentMode === "stage") {
            await dockFloatingAgent(store);
        }
        scenes.actions.selectScene(sceneId);
        return DONE;
    }

    return {
        [SET_MODE_COMMAND]: {
            run: (raw) => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const {mode} = raw as {readonly mode?: WorkbenchMode};
                if (mode === undefined) scenes.actions.toggleMode();
                else scenes.actions.setMode(mode);
                return DONE;
            },
        },
        [SELECT_SCENE_COMMAND]: {
            run: async (raw) => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const {sceneId} = raw as {readonly sceneId?: string};
                if (sceneId !== undefined) return activateScene(sceneId);
                const list = scenes.state.scenes;
                const picked = await quickPick.pick({
                    title: workbenchText("sceneCommands.pickScene"),
                    placeholder: workbenchText("sceneCommands.pickPlaceholder"),
                    empty: workbenchText("sceneCommands.noScenes"),
                    items: list.map((entry) => ({
                        id: entry.id,
                        label: entry.declaration.title,
                        ...(entry.declaration.description === undefined ? {} : {detail: entry.declaration.description}),
                    })),
                });
                if (picked.kind === "unavailable") return {ok: false, code: "unavailable", reason: picked.reason};
                if (picked.kind !== "item") return DONE;
                return activateScene(picked.id);
            },
        },
        [TOGGLE_SCENE_VIEW_COMMAND]: {
            run: async (raw) => {
                const store = layout();
                if (store === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const {viewId} = raw as {readonly viewId: string};
                const scene = scenes.state.mode === "scene" ? scenes.state.activeScene : null;
                const tabs = scene?.declaration.sidebarTabs ?? [];
                if (scene !== null && (scene.declaration.onDemandAuxViews ?? []).includes(viewId)) {
                    scenes.actions.setAuxView(scene.id, sceneAuxView(scene, scenes.state.ephemeral) === viewId ? null : viewId);
                    return DONE;
                }
                if (scene !== null && tabs.includes(viewId)) {
                    // 正看着它、侧栏也开着才换回缺省的那个；侧栏收着时按它是要看见它。
                    const showing = sceneSidebarView(scene, scenes.state.ephemeral) === viewId && store.actions.partVisible("sidebar");
                    scenes.actions.showSidebarView(scene.id, showing ? tabs[0]! : viewId);
                    return DONE;
                }
                if (scene !== null && ((scene.declaration.panelViews ?? []).includes(viewId) || store.state.catalog.get(viewId)?.location === "panel")) {
                    const doc = store.actions.document();
                    const hit = findTab(doc, viewKey(viewId));
                    const targetContainer = hit !== null && !isFloating(doc, hit.panel) && regionOf(doc, hit.panel) === "panel"
                        ? (doc.panels[hit.panel]?.container ?? implicitContainerOf(viewId))
                        : implicitContainerOf(viewId);
                    const effective = store.actions.effectiveDocument();
                    const anchor = regionAnchor(effective, "panel");
                    const activeContainer = anchor === null ? null : (effective.panels[anchor]?.activeContainer ?? null);
                    // 面板开着且正停在这个视图才收起；收着或停在别的页签时一律打开并切到它，且不改写 IDE 布局。
                    if (store.actions.partVisible("panel") && activeContainer === targetContainer) {
                        scenes.actions.setScenePanelOpen(scene.id, false);
                    } else {
                        scenes.actions.setScenePanelOpen(scene.id, true);
                        scenes.actions.setScenePanelContainer(targetContainer, viewId);
                        await presentInScene(store, "panel");
                    }
                    return DONE;
                }
                return {ok: false, code: "unavailable", reason: workbenchText("sceneCommands.viewNotOffered")};
            },
        },
        [TOGGLE_SCENE_VIEW_FLOAT_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const scene = scenes.state.mode === "scene" ? scenes.state.activeScene : null;
                if (scene === null || sceneAuxView(scene, scenes.state.ephemeral) === null) return {ok: false, code: "unavailable", reason: workbenchText("sceneCommands.viewNotOffered")};
                scenes.actions.setAuxFloating(scene.id, sceneAuxPlacement(scene, scenes.state.ephemeral).form === "island");
                return DONE;
            },
        },
        [ARRANGE_SCENE_VIEW_COMMAND]: {
            run: (raw) => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const {viewId, form} = raw as {readonly viewId: string; readonly form: SceneViewForm};
                const scene = scenes.state.mode === "scene" ? scenes.state.activeScene : null;
                const piece = scene === null ? undefined : scenePieces(scene, scenes.state.ephemeral, layout()!.state.extent?.width ?? 0).find((item) => item.viewId === viewId);
                if (scene === null || piece === undefined || (piece.from === null && form === "stacked") || (form === "island" && !piece.dockable)) return {ok: false, code: "unavailable", reason: workbenchText("sceneCommands.viewNotOffered")};
                if (piece.from === null) scenes.actions.setAuxFloating(scene.id, form === "float");
                else scenes.actions.arrangePart(scene.id, viewId, form);
                return DONE;
            },
        },
        [STACK_SCENE_VIEWS_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                const scene = scenes.state.mode === "scene" ? scenes.state.activeScene : null;
                if (scene === null || scenes.actions.stackParts(scene.id) === 0) return {ok: false, code: "unavailable", reason: workbenchText("sceneCommands.nothingFloating")};
                return DONE;
            },
        },
        [TOGGLE_ZEN_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                if (scenes.state.zen !== null) {
                    scenes.actions.exitZen();
                    return DONE;
                }
                if (!manuscriptOpen()) return {ok: false, code: "unavailable", reason: workbenchText("scenes.writing.actions.needsChapter")};
                return scenes.actions.enterZen() ? DONE : {ok: false, code: "unavailable", reason: workbenchText("state.zenOffered.reason")};
            },
        },
        [TOGGLE_ZEN_MARKS_COMMAND]: {
            run: () => {
                if (scenes.state.zen === null) return {ok: false, code: "unavailable", reason: workbenchText("state.zen.reason")};
                scenes.actions.setZenMarksHidden(!scenes.state.zen.marksHidden);
                return DONE;
            },
        },
        [TOGGLE_STAGE_EDITOR_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                scenes.actions.toggleStageEditorOpen();
                return DONE;
            },
        },
        [TOGGLE_COMPANION_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                if (!companionAvailable()) return {ok: false, code: "unavailable", reason: workbenchText("sceneCommands.noCompanion")};
                scenes.actions.toggleCompanion();
                return DONE;
            },
        },
    };
}
