/**
 * 工作台双维与场景命令（w00066/t05）：
 * - `nbook.view.set-mode`：在场景模式与 IDE 全功能模式之间切换（省略参数时直接反转）；
 * - `nbook.view.select-scene`：切换到指定场景（省略参数时打开命令面板选择器列出全部已注册场景）；
 * - `nbook.view.toggle-companion`：在写作/设定等场景下展开或收起写作搭子浮层（`workbench.companions`），展开回到收起前的形态。
 */

import {findTab, isFloating} from "@notnotype/nb-workbench-layout";
import {Type} from "typebox";

import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";

import type {QuickPick} from "../../shared/contracts";
import type {WorkbenchMode} from "../../shared/scenes";
import {workbenchText} from "../../shared/text";
import type {LayoutDocStore} from "../state/layout-doc-store";
import {viewKey} from "../state/layout-present";
import {workbenchState} from "../state/public-state";
import type {SceneStore} from "../state/scene-store";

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
        [TOGGLE_COMPANION_COMMAND]: {
            run: () => {
                if (layout() === null) return {ok: false, code: "unavailable", reason: workbenchText("layout.notOpen")};
                scenes.actions.toggleCompanion();
                return DONE;
            },
        },
    };
}
