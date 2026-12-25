/**
 * “扮演”场景（docs/specs/ui/workbench-shell.md 输出 46）。声明写在插件描述的顶层贡献里：工作台的场景目录只收顶层声明。
 */

import {SCENE_AUX_VIEW_STATE, TOGGLE_SCENE_VIEW_COMMAND} from "nbook/plugins/workbench/shared/contracts";
import type {SceneDeclaration} from "nbook/plugins/workbench/shared/contracts";

import {roleplayText} from "./text";

export const ROLEPLAY_SCENE_ID = "nbook.scene.roleplay";
export const STAGE_PAGE = "nbook.roleplay.stage";
export const LIBRARY_VIEW = "nbook.roleplay.library";
export const RADAR_VIEW = "nbook.roleplay.radar";
export const HARVEST_COMMAND = "nbook.roleplay.harvest";
export const IMPORT_COMMAND = "nbook.roleplay.import-card";
export const CREATE_COMMAND = "nbook.roleplay.new-card";

export const ROLEPLAY_SCENES: Readonly<Record<string, SceneDeclaration>> = {
    [ROLEPLAY_SCENE_ID]: {
        title: roleplayText("scenes.roleplay.title"),
        description: roleplayText("scenes.roleplay.description"),
        icon: "i-lucide-drama",
        order: 40,
        primaryRegion: "editor",
        sidebarContainer: `view:${LIBRARY_VIEW}`,
        visibleViews: [LIBRARY_VIEW],
        panel: "hidden",
        showActivityBar: false,
        showStatusBar: false,
        agentMode: "floating",
        hideEditorTabs: true,
        stageSurface: STAGE_PAGE,
        onDemandAuxViews: [RADAR_VIEW],
        titlebarActions: [
            {
                id: "radar",
                title: roleplayText("scenes.roleplay.actions.radar"),
                icon: "i-lucide-book-marked",
                command: {id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: RADAR_VIEW}},
                toggled: {key: SCENE_AUX_VIEW_STATE, value: RADAR_VIEW},
            },
            {id: "harvest", title: roleplayText("scenes.roleplay.actions.harvest"), icon: "i-lucide-scroll-text", command: {id: HARVEST_COMMAND}},
        ],
    },
};
