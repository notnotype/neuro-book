/**
 * 工作台场景贡献点 `workbench.scenes`（w00066/t05）：声明式定义工作台的场景视图子集。
 *
 * 每个场景都是 IDE 全功能模式的一个投影子集：隐藏无关条与区域、把目标容器与视图聚焦到主舞台，
 * 切换场景和切换 IDE 模式不改写底层布局文档，已打开的编辑器标签与对话实例原样保活。
 * 顶层声明式（同 `workbench.viewContainers`、`workbench.themes`）：内置插件与第三方插件
 * （如编排、扮演等）均可声明自己的场景，工作台按 `order` 收集并呈现。
 */

import type {DeepReadonly} from "@vue/reactivity";
import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import {conventionCompleter} from "nbook/shared/convention-keys";
import type {Written} from "nbook/shared/convention-keys";
import {TextSchema} from "nbook/shared/text";

import {workbenchText} from "./text";

export const WORKBENCH_SCENES_POINT = "workbench.scenes";

/** 工作台外壳的两个工作维度：`scene` 为场景模式（缺省），`ide` 为全功能 IDE 模式。 */
export type WorkbenchMode = "scene" | "ide";

/** 场景主聚焦区：`editor` 以正文/条目编辑区为中心；`auxiliarybar` 把 Agent 对话升格为宽敞主舞台。 */
export type ScenePrimaryRegion = "editor" | "auxiliarybar";

/** 场景底部面板行为：`hidden` 默认隐藏；`collapsed-on-demand` 按需展开到指定视图；`visible` 默认显示。 */
export type ScenePanelMode = "hidden" | "collapsed-on-demand" | "visible";

/** Agent 在该场景下的呈现方式：`floating` 按需浮动窗唤出；`stage` 升格为主舞台；`docked` 停靠右栏。 */
export type SceneAgentMode = "floating" | "stage" | "docked";

export const SCENE_ID_MAX_LENGTH = 128;
const SCENE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;

/** 首批三个内置场景的贡献 id（`order`: 写作 10、设定 20、Agent 30）。 */
export const WRITING_SCENE_ID = "nbook.scene.writing";
export const CANON_SCENE_ID = "nbook.scene.canon";
export const AGENT_SCENE_ID = "nbook.scene.agent";
export const DEFAULT_SCENE_ID = WRITING_SCENE_ID;

/** 书架建好作品后用来指定打开时先落在哪个场景的地址参数（`web/launch-scene.ts`）；值是名字，不是场景 id。 */
export const LAUNCH_SCENE_PARAM = "scene";

/** 内置插件的常用视图与隐式容器 id 常量，只作声明引用，不引入运行时跨插件依赖。 */
const CANON_CHAPTERS_VIEW = "nbook.canon.chapters";
const CANON_ENTRIES_VIEW = "nbook.canon.entries";
const CANON_PENDING_VIEW = "nbook.canon.pending";
const CANON_REVISIONS_VIEW = "nbook.canon.revisions";
const AGENT_CONVERSATION_VIEW = "nbook.agent.conversation";

export const SceneDeclarationSchema = Type.Object({
    /** 场景显示名（界面文字值，未填时登记补约定键 `scenes.<本地 id>.title`）。 */
    title: TextSchema,
    /** 场景图标类名（nb-ui lucide 图标，例如 `i-lucide-feather`）。 */
    icon: Type.String({pattern: "\\S"}),
    /** 场景条中的排序权重，升序；同值按 id。第三方未填时按 1000 排在内置场景之后。 */
    order: Type.Optional(Type.Number({minimum: -1_000_000, maximum: 1_000_000})),
    /** 可选的一句简短说明，用于命令面板、悬停提示或溢出菜单。 */
    description: Type.Optional(TextSchema),
    /** 主聚焦区：决定该场景的中心舞台与尺寸分配。 */
    primaryRegion: Type.Union([Type.Literal("editor"), Type.Literal("auxiliarybar")]),
    /** 侧栏激活的目标容器 id（声明容器或隐式容器 `view:<viewId>`）；null 或省略表示该场景默认隐藏侧栏。 */
    sidebarContainer: Type.Optional(Type.Union([Type.String({pattern: "\\S"}), Type.Null()])),
    /** 侧栏可见视图白名单；省略时显示该容器下全部视图。未列入的同容器分节只在场景投影里隐藏，不改动底层布局文档。 */
    visibleViews: Type.Optional(Type.Array(Type.String({pattern: "\\S"}), {maxItems: 32})),
    /** 底部面板在该场景下的默认呈现策略；默认 `hidden`。 */
    panel: Type.Optional(Type.Union([Type.Literal("hidden"), Type.Literal("collapsed-on-demand"), Type.Literal("visible")])),
    /** 底部面板按需展开时优先呈现的视图 id 列表。 */
    panelViews: Type.Optional(Type.Array(Type.String({pattern: "\\S"}), {maxItems: 16})),
    /** 是否显示左侧活动栏；场景模式默认 false（由顶栏场景条承担顶层导航）。 */
    showActivityBar: Type.Optional(Type.Boolean()),
    /** 是否显示底部状态栏；默认 true。场景模式的三个内置场景都关掉，状态栏只在 IDE 模式里。 */
    showStatusBar: Type.Optional(Type.Boolean()),
    /** 编辑区沉浸：收起面包屑与格式工具条，只留标签与稿面；默认 false。 */
    focusEditor: Type.Optional(Type.Boolean()),
    /** Agent 在该场景下的呈现形态；默认 `floating`。 */
    agentMode: Type.Optional(Type.Union([Type.Literal("floating"), Type.Literal("stage"), Type.Literal("docked")])),
    /** 当 `primaryRegion` 为 `auxiliarybar` 时，默认是否同时显示编辑区作为对照；默认 false，可按需展开。 */
    showEditorWithStage: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export type SceneDeclaration = DeepReadonly<Static<typeof SceneDeclarationSchema>>;

/** 作者写下的场景声明：`title` 可省略，由贡献点补为约定键 `scenes.<本地 id>.title`。 */
export type WrittenSceneDeclaration = Written<SceneDeclaration, "title">;

/** 登记校验：`id` 符合点分小写段且不超过上限，声明体通过 TypeBox 校验。 */
export function validateSceneContribution(descriptor: ContributionDescriptor): string | null {
    const id = descriptor.id;
    if (id.length > SCENE_ID_MAX_LENGTH || !SCENE_ID.test(id)) {
        return `场景 id 必须是点分的小写段、至多 ${SCENE_ID_MAX_LENGTH} 个字符：${id}`;
    }
    if (!Value.Check(SceneDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(SceneDeclarationSchema, descriptor.declaration)][0];
        return `场景 ${id} 的声明不合格：${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}：${first.message}`}`;
    }
    return null;
}

const completeSceneDeclaration = conventionCompleter({
    name: "scenes",
    fields: ["title"],
});

/** `workbench.scenes` 贡献点：顶层声明式，内置与第三方插件均可注册进入顶栏场景条。 */
export const scenesPoint: ContributionPointDefinition = {
    id: WORKBENCH_SCENES_POINT,
    implementation: "none",
    idPrefix: "plugin",
    complete: completeSceneDeclaration,
    validate: validateSceneContribution,
};

/** 首批三个内置场景：写作、设定、Agent。 */
export const BUILTIN_SCENE_CONTRIBUTIONS: ReadonlyArray<{readonly capability: typeof WORKBENCH_SCENES_POINT; readonly id: string; readonly declaration: SceneDeclaration}> = [
    {
        capability: WORKBENCH_SCENES_POINT,
        id: WRITING_SCENE_ID,
        declaration: {
            title: workbenchText("scenes.writing.title"),
            description: workbenchText("scenes.writing.description"),
            icon: "i-lucide-feather",
            order: 10,
            primaryRegion: "editor",
            sidebarContainer: `view:${CANON_CHAPTERS_VIEW}`,
            visibleViews: [CANON_CHAPTERS_VIEW],
            panel: "hidden",
            showActivityBar: false,
            showStatusBar: false,
            focusEditor: true,
            agentMode: "floating",
        },
    },
    {
        capability: WORKBENCH_SCENES_POINT,
        id: CANON_SCENE_ID,
        declaration: {
            title: workbenchText("scenes.canon.title"),
            description: workbenchText("scenes.canon.description"),
            icon: "i-lucide-book-marked",
            order: 20,
            primaryRegion: "editor",
            sidebarContainer: `view:${CANON_ENTRIES_VIEW}`,
            visibleViews: [CANON_ENTRIES_VIEW],
            panel: "collapsed-on-demand",
            panelViews: [CANON_PENDING_VIEW, CANON_REVISIONS_VIEW],
            showActivityBar: false,
            showStatusBar: false,
            agentMode: "floating",
        },
    },
    {
        capability: WORKBENCH_SCENES_POINT,
        id: AGENT_SCENE_ID,
        declaration: {
            title: workbenchText("scenes.agent.title"),
            description: workbenchText("scenes.agent.description"),
            icon: "i-lucide-sparkles",
            order: 30,
            primaryRegion: "auxiliarybar",
            sidebarContainer: null,
            visibleViews: [AGENT_CONVERSATION_VIEW],
            panel: "hidden",
            showActivityBar: false,
            showStatusBar: false,
            agentMode: "stage",
            showEditorWithStage: false,
        },
    },
];
