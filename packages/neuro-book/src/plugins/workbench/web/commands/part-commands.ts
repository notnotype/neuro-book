/**
 * 区域显隐命令 `nbook.view.set-part-hidden`（docs/specs/workbench/commands.md 第二批，docs/specs/ui/workbench-layout.md
 * 输出 35）：标题栏的布局按钮、视图菜单与命令面板走同一条。参数都可以省略：`part` 省略时经选择服务选区域
 * （命令面板对普通候选执行 `{}`），`hidden` 省略时按“可见”切换。
 */

import type {PanelName} from "@notnotype/nb-workbench-layout";
import {Type} from "typebox";
import {nextTick} from "vue";

import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import type {DisplayText} from "nbook/shared/localized-text";

import type {QuickPick} from "../../shared/contracts";
import {workbenchText} from "../../shared/text";
import type {LayoutDocStore} from "../state/layout-doc-store";
import {workbenchState} from "../state/public-state";
import {sceneAuxView} from "../state/scene-store";
import type {SceneStore} from "../state/scene-store";

export const SET_PART_HIDDEN_COMMAND = "nbook.view.set-part-hidden";

export const TOGGLEABLE_PARTS = ["sidebar", "auxiliarybar", "panel", "activitybar", "statusbar"] as const;
export type ToggleablePart = (typeof TOGGLEABLE_PARTS)[number];

export const PART_COMMAND_DECLARATIONS = {
    [SET_PART_HIDDEN_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Hide or show the sidebar, the auxiliary bar, the panel, the activity bar or the status bar; showing also restores a collapsed or dragged-closed area. Without a part, the user picks one; without hidden, toggles.",
        args: Type.Object({
            part: Type.Optional(Type.Union(TOGGLEABLE_PARTS.map((part) => Type.Literal(part)))),
            hidden: Type.Optional(Type.Boolean()),
        }, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
} as const satisfies Readonly<Record<string, WrittenCommandDeclaration>>;

const PART_LABELS: Readonly<Record<ToggleablePart, DisplayText>> = {
    sidebar: workbenchText("partCommands.parts.sidebar"),
    auxiliarybar: workbenchText("partCommands.parts.auxiliarybar"),
    panel: workbenchText("partCommands.parts.panel"),
    activitybar: workbenchText("partCommands.parts.activitybar"),
    statusbar: workbenchText("partCommands.parts.statusbar"),
};

const TEXT = {
    visible: workbenchText("partCommands.visible"),
    hidden: workbenchText("partCommands.hidden"),
    placeholder: workbenchText("partCommands.placeholder"),
    noLayout: workbenchText("layout.notOpen"),
} as const;

const DONE: CommandResult<null> = {ok: true, value: null};

/** 场景的临时状态改完后显示这个区域：窄窗口里放不下时临时展示（docs/specs/ui/workbench-layout.md 输出 10）。场景投影由监听在下一次刷新时交给 store，先等它。 */
export async function presentInScene(store: LayoutDocStore, region: PanelName): Promise<void> {
    await nextTick();
    store.actions.presentRegion(region);
}

export function partCommands(
    layout: () => LayoutDocStore | null,
    quickPick: QuickPick,
    scenes?: SceneStore | null,
): {readonly [SET_PART_HIDDEN_COMMAND]: CommandImplementation} {
    return {
        [SET_PART_HIDDEN_COMMAND]: {
            run: async (args) => {
                const store = layout();
                if (store === null) return {ok: false, code: "unavailable", reason: TEXT.noLayout};
                const given = args as {readonly part?: ToggleablePart; readonly hidden?: boolean};
                let part = given.part;
                if (part === undefined) {
                    const picked = await quickPick.pick({
                        title: workbenchText("commands.nbook.view.set-part-hidden.title"),
                        placeholder: TEXT.placeholder,
                        items: TOGGLEABLE_PARTS.map((id) => ({id, label: PART_LABELS[id], detail: store.actions.partVisible(id) ? TEXT.visible : TEXT.hidden})),
                    });
                    if (picked.kind === "unavailable") return {ok: false, code: "unavailable", reason: picked.reason};
                    if (picked.kind !== "item") return DONE;
                    part = TOGGLEABLE_PARTS.find((id) => id === picked.id);
                    if (part === undefined) return DONE;
                }
                // 画成轻浮窗的按需视图不在右栏里，右栏的可见性说明不了它开没开着。
                const auxOpen = part === "auxiliarybar" && scenes != null && scenes.state.mode === "scene" && scenes.state.activeScene !== null
                    && sceneAuxView(scenes.state.activeScene, scenes.state.ephemeral) !== null;
                // 禅模式里侧栏一直收着，说明不了目录抽屉开没开着。
                const zen = scenes?.state.zen ?? null;
                const nextHidden = given.hidden ?? (part === "sidebar" && zen !== null ? zen.directory : auxOpen || store.actions.partVisible(part));
                // 场景模式下，用户点状态栏“显示/隐藏面板”或切换侧栏时，改场景内的临时覆写而不破坏底层 IDE 布局记录。
                if (scenes != null && scenes.state.mode === "scene") {
                    const sceneId = scenes.state.activeSceneId;
                    if (part === "panel") {
                        scenes.actions.setScenePanelOpen(sceneId, !nextHidden);
                        if (!nextHidden) await presentInScene(store, part);
                        return DONE;
                    }
                    if (part === "sidebar") {
                        scenes.actions.setSceneSidebarHidden(sceneId, nextHidden);
                        if (!nextHidden && zen === null) await presentInScene(store, part);
                        return DONE;
                    }
                    // 右栏在浮动 Agent 的场景里只放按需打开的视图：显示就是打开第一个，藏起就是收起。没有这样的视图时照旧改 IDE 的布局。
                    const onDemand = scenes.state.activeScene?.declaration.onDemandAuxViews ?? [];
                    if (part === "auxiliarybar" && onDemand[0] !== undefined) {
                        scenes.actions.setAuxView(sceneId, nextHidden ? null : onDemand[0]);
                        return DONE;
                    }
                }
                // 选择期间布局可能换了：按执行这一刻的可见性切换。
                store.actions.setPartHidden(part, nextHidden);
                return DONE;
            },
        },
    };
}
