/**
 * 剧情插件的两个工作场景：因果、编排（docs/specs/ui/workbench-shell.md 输出 46）。声明写在插件描述（`../plugin.ts`）的顶层贡献里，
 * 工作台的场景目录只收顶层声明。id 用工作台约定的 `nbook.scene.*`，与自带的三个场景排在一条场景条上；标题因此写明，补不了约定键。
 */

import {CANON_ENTRIES_VIEW_ID, STORY_VIEW_CONTAINER} from "nbook/plugins/canon/shared/contracts";
import {SCENE_AUX_VIEW_STATE, TOGGLE_SCENE_VIEW_COMMAND} from "nbook/plugins/workbench/shared/contracts";
import type {SceneDeclaration} from "nbook/plugins/workbench/shared/contracts";

import {CAUSAL_NET_PAGE, CHAPTER_ARRANGE_PAGE, CHAPTER_CHEAT_VIEW, DECISIONS_PAGE, DUAL_VIEW_SHOWN_STATE, OPEN_DECISIONS_COMMAND, TOGGLE_DUAL_VIEW_COMMAND} from "./sidebar";
import {plotText} from "./text";

export const CAUSAL_SCENE_ID = "nbook.scene.causal";
export const ARRANGE_SCENE_ID = "nbook.scene.arrange";

/** 编辑区前面是哪一页（`nbook.editor` 的公开状态）：动作的按下态读它。 */
const ACTIVE_PAGE_STATE = "nbook.editor/activePageType";

const PLOT_SCENE = {
    primaryRegion: "editor",
    // 左岛只有“设定”：同一个容器里的“剧情”分节是 IDE 模式的入口，场景里剧情页各有场景。
    sidebarContainer: STORY_VIEW_CONTAINER,
    visibleViews: [CANON_ENTRIES_VIEW_ID],
    panel: "hidden",
    showActivityBar: false,
    showStatusBar: true,
    agentMode: "floating",
    hideEditorTabs: true,
} as const satisfies Partial<SceneDeclaration>;

export const PLOT_SCENES: Readonly<Record<string, SceneDeclaration>> = {
    [CAUSAL_SCENE_ID]: {
        ...PLOT_SCENE,
        // 网图、伏笔轴、知情表、目标表、时间轴都在主画布顶上的页签里，左栏没有要放的东西：画布占满。
        sidebarContainer: null,
        visibleViews: [],
        title: plotText("scenes.causal.title"),
        description: plotText("scenes.causal.description"),
        icon: "i-lucide-network",
        order: 25,
        stageSurface: CAUSAL_NET_PAGE,
        titlebarActions: [
            {id: "dual-view", title: plotText("titleItems.dualView"), icon: "i-lucide-columns-2", command: {id: TOGGLE_DUAL_VIEW_COMMAND}, toggled: DUAL_VIEW_SHOWN_STATE},
            {id: "decisions", title: plotText("scenes.causal.actions.decisions"), icon: "i-lucide-circle-help", command: {id: OPEN_DECISIONS_COMMAND}, toggled: {key: ACTIVE_PAGE_STATE, value: DECISIONS_PAGE}},
        ],
    },
    [ARRANGE_SCENE_ID]: {
        ...PLOT_SCENE,
        title: plotText("scenes.arrange.title"),
        description: plotText("scenes.arrange.description"),
        icon: "i-lucide-columns-3",
        order: 28,
        stageSurface: CHAPTER_ARRANGE_PAGE,
        onDemandAuxViews: [CHAPTER_CHEAT_VIEW],
        titlebarActions: [
            {id: "dual-view", title: plotText("titleItems.dualView"), icon: "i-lucide-columns-2", command: {id: TOGGLE_DUAL_VIEW_COMMAND}, toggled: DUAL_VIEW_SHOWN_STATE},
            {
                id: "cheat",
                title: plotText("scenes.arrange.actions.cheat"),
                icon: "i-lucide-panel-right",
                command: {id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: CHAPTER_CHEAT_VIEW}},
                toggled: {key: SCENE_AUX_VIEW_STATE, value: CHAPTER_CHEAT_VIEW},
                dot: "nbook.plot/hasPendingDrafts",
            },
        ],
    },
};
