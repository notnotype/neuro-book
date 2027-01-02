import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {CANON_COMPONENTS_POINT, CANON_DIAGNOSTICS_POINT, CANON_ENTRY_KINDS_POINT, CANON_MARKS_POINT, CANON_RECORDS_POINT, CANON_TAGS_POINT, ORG_MAIN_PRESET, PERSON_MAIN_PRESET} from "nbook/plugins/canon/shared/contracts";
import {WORKBENCH_SCENES_POINT} from "nbook/plugins/workbench/shared/contracts";

import {COMPONENT_IDS, ENTRY_TYPES, PLOT_COMPONENTS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_PLUGIN_ID, PLOT_RECORDS, PLOT_VIEW_TAGS} from "./shared/declarations";
import {foreshadowMarks, knowingMarks} from "./shared/note-marks";
import {PLOT_SCENES} from "./shared/scenes";
import {splitSettings} from "./shared/split-settings";

/**
 * 剧情插件（docs/specs/plot/）：知识点与知情、伏笔、角色的目标与态度、决策的守卫、写作指示与写完以后的检查，建在世界引擎的
 * 条目、Component、讲述、标注与在场之上（ADR 0041），不改内核的格式。声明是顶层贡献；项目入口登记诊断的计算、提供读取视图；
 * 服务端入口替项目入口调模型（`modelsKey` 只在服务端进程）。浏览器入口是剧情侧的作者界面（`web/`，docs/specs/plot/author-ui.md）。
 */
export const descriptor: PluginDescriptor = {
    id: PLOT_PLUGIN_ID,
    version: PRODUCT_VERSION,
    locations: ["project", "server", "browser"],
    contributions: [
        ...PLOT_COMPONENTS.map(({id, ...declaration}) => ({capability: CANON_COMPONENTS_POINT, id, declaration})),
        ...PLOT_MARKS.map(({id, ...declaration}) => ({capability: CANON_MARKS_POINT, id, declaration})),
        ...PLOT_RECORDS.map(({id, ...declaration}) => ({capability: CANON_RECORDS_POINT, id, declaration})),
        ...PLOT_DIAGNOSTICS.map(({id, ...declaration}) => ({capability: CANON_DIAGNOSTICS_POINT, id, declaration})),
        ...PLOT_VIEW_TAGS.map(({id, declaration}) => ({capability: CANON_TAGS_POINT, id, declaration})),
        ...Object.entries(PLOT_SCENES).map(([id, declaration]) => ({capability: WORKBENCH_SCENES_POINT, id, declaration})),
        knowingMarks.settingContribution,
        foreshadowMarks.settingContribution,
        ...splitSettings.contributions,
        // 人物的“主要角色”预设追加“知道什么”（态度已并入内置 nbook.canon.rel，w00039 t48）。
        {capability: CANON_ENTRY_KINDS_POINT, id: `${PLOT_PLUGIN_ID}.person`, declaration: {kind: ENTRY_TYPES.person, presets: [{id: PERSON_MAIN_PRESET, components: [COMPONENT_IDS.knowing]}]}},
        // 组织的“主要势力”追加“知道什么”（这个模块本来就适用于组织）：以组织为单位追踪掌握的秘密（w00039 t49）。
        {capability: CANON_ENTRY_KINDS_POINT, id: `${PLOT_PLUGIN_ID}.organization`, declaration: {kind: ENTRY_TYPES.organization, presets: [{id: ORG_MAIN_PRESET, components: [COMPONENT_IDS.knowing]}]}},
        // 剧情条目种类登记：目标在默认条目树中隐藏（hiddenInTree: true），改由人物页「目标」分页与全局目标表管理（goals.md / author-ui.md）。
        {capability: CANON_ENTRY_KINDS_POINT, id: `${PLOT_PLUGIN_ID}.kind.foreshadow`, declaration: {kind: ENTRY_TYPES.foreshadow, components: [COMPONENT_IDS.foreshadow], order: 10, icon: "i-lucide-bookmark"}},
        {capability: CANON_ENTRY_KINDS_POINT, id: `${PLOT_PLUGIN_ID}.kind.point`, declaration: {kind: ENTRY_TYPES.point, components: [COMPONENT_IDS.point], order: 11, icon: "i-lucide-key-round"}},
        {capability: CANON_ENTRY_KINDS_POINT, id: `${PLOT_PLUGIN_ID}.kind.goal`, declaration: {kind: ENTRY_TYPES.goal, components: [COMPONENT_IDS.goal], order: 12, icon: "i-lucide-target", hiddenInTree: true}},
    ],
};
