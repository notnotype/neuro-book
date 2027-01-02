import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";

import {appearanceSetting, DRAG_SECTION, DRAG_SECTION_DECLARATION, dragCardRefreshSetting, dragCardShrinkSetting, dragFeelSetting, dropSectorsSetting, dropSplitSetting, sceneTransitionSetting, themeSetting, zenCenterLineSetting, zenFocusParagraphSetting, zenLineCharsSetting, ZEN_SECTION, ZEN_SECTION_DECLARATION, zenPaperSetting} from "./shared/contracts";
import {BUILTIN_SCENE_CONTRIBUTIONS, scenesPoint} from "./shared/scenes";
import {workbenchText} from "./shared/text";
import {BUILTIN_THEME_CONTRIBUTIONS, themesPoint} from "./shared/themes";
import {PROJECT_VIEW_CONTAINER, viewContainersPoint, WORKBENCH_VIEW_CONTAINERS_POINT} from "./shared/views";
import type {ViewContainerDeclaration} from "./shared/views";

/** 侧栏的内置容器“项目”（docs/specs/ui/workbench-layout.md 输出 1）：资源管理器与会话是它的两个分节。 */
const PROJECT_CONTAINER_DECLARATION: ViewContainerDeclaration = {title: workbenchText("viewContainers.project.title"), icon: "i-lucide-folder-kanban", location: "sidebar", order: 0};

/** 工作台：窗口的根界面（外壳与布局、命令面板、产品主题、场景目录）。主题与明暗两项配置、内置的视图容器与场景在这里声明。 */
export const descriptor: PluginDescriptor = {id: "nbook.workbench", version: PRODUCT_VERSION, locations: ["browser"], contributionPoints: [themesPoint, viewContainersPoint, scenesPoint], contributions: [{capability: WORKBENCH_VIEW_CONTAINERS_POINT, id: PROJECT_VIEW_CONTAINER, declaration: PROJECT_CONTAINER_DECLARATION}, ...BUILTIN_SCENE_CONTRIBUTIONS, themeSetting.contribution, appearanceSetting.contribution, sceneTransitionSetting.contribution, dropSectorsSetting.contribution, dragFeelSetting.contribution, dragCardShrinkSetting.contribution, dragCardRefreshSetting.contribution, dropSplitSetting.contribution, zenPaperSetting.contribution, zenLineCharsSetting.contribution, zenFocusParagraphSetting.contribution, zenCenterLineSetting.contribution, {capability: SETTINGS_SECTIONS_POINT, id: DRAG_SECTION, declaration: DRAG_SECTION_DECLARATION}, {capability: SETTINGS_SECTIONS_POINT, id: ZEN_SECTION, declaration: ZEN_SECTION_DECLARATION}, ...BUILTIN_THEME_CONTRIBUTIONS]};
