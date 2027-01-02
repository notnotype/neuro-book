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

/**
 * 编辑区里哪些标签算这个场景的：`manuscript` 是文件（正文与资料），`canon` 是设定的页面，`all` 不筛。
 * 筛掉的标签只是这个场景里不画，仍开着、仍保活。
 */
export type SceneTabScope = "manuscript" | "canon" | "all";

/** 设定页面的 id 都以它开头：`tabScope: "canon"` 按它认。 */
export const CANON_PAGE_PREFIX = "nbook.canon.";

export const SCENE_ID_MAX_LENGTH = 128;
const SCENE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;

/** 工作台自带的三个场景（`order`: 写作 10、设定 20、Agent 30）；因果 25、编排 28 由剧情插件贡献（`plot/shared/scenes.ts`）。 */
export const WRITING_SCENE_ID = "nbook.scene.writing";
export const CANON_SCENE_ID = "nbook.scene.canon";
export const AGENT_SCENE_ID = "nbook.scene.agent";
export const DEFAULT_SCENE_ID = WRITING_SCENE_ID;

/** 书架建好作品后用来指定打开时先落在哪个场景的地址参数（`web/launch-scene.ts`）；值是名字，不是场景 id。 */
export const LAUNCH_SCENE_PARAM = "scene";

/** 内置插件的常用视图与容器 id 常量，只作声明引用，不引入运行时跨插件依赖。 */
const CANON_CHAPTERS_VIEW = "nbook.canon.chapters";
const CANON_ENTRIES_VIEW = "nbook.canon.entries";
/** 设定插件声明的侧栏容器“故事”：上节“剧情”、下节“设定”。 */
const STORY_VIEW_CONTAINER = "nbook.story";
const CANON_PENDING_VIEW = "nbook.canon.pending";
const CANON_GALLERY_PAGE = "nbook.canon.gallery";
const CANON_REVISIONS_VIEW = "nbook.canon.revisions";
const AGENT_CONVERSATION_VIEW = "nbook.agent.conversation";
const CHAPTER_CHEAT_VIEW = "nbook.plot.chapter-cheat";
const CHAPTER_DRAFT_VIEW = "nbook.plot.chapter-draft";
/** “本章剧情”的纸卡离它两边各这么远，同 `ChapterCheatView.vue` 里 `.ccv-content` 的左右内边距。 */
const CHAPTER_CARD_INSET = 12;
/** “本章剧情”里能单独摆出来的几张卡；视图登记在剧情插件里（`plot/shared/sidebar.ts`）。 */
const CHAPTER_CARD_VIEWS = [
    "nbook.plot.chapter-beats",
    "nbook.plot.chapter-outline",
    "nbook.plot.chapter-relations",
    "nbook.plot.chapter-knowing",
    "nbook.plot.chapter-present",
    "nbook.plot.chapter-wants",
    "nbook.plot.chapter-seeds",
    "nbook.plot.chapter-due",
] as const;

/** 场景动作用到的工作台命令；实现在 `web/commands/`。 */
export const SELECT_SCENE_COMMAND = "nbook.view.select-scene";
export const TOGGLE_SCENE_VIEW_COMMAND = "nbook.view.toggle-scene-view";
/** 右侧按需打开的视图在右岛与浮窗之间切换。 */
export const TOGGLE_SCENE_VIEW_FLOAT_COMMAND = "nbook.view.toggle-scene-view-float";
/** 右侧视图或从它里面分出来的一面，指定一种摆法；参数见 `SceneViewForm`。 */
export const ARRANGE_SCENE_VIEW_COMMAND = "nbook.view.arrange-scene-view";
/** 从右侧视图里分出来浮着的几面，全部叠回去。 */
export const STACK_SCENE_VIEWS_COMMAND = "nbook.view.stack-scene-views";
export const TOGGLE_STAGE_EDITOR_COMMAND = "nbook.view.toggle-stage-editor";
/** 进出禅模式；暂时不画正文里的标记。 */
export const TOGGLE_ZEN_COMMAND = "nbook.view.toggle-zen";
export const TOGGLE_ZEN_MARKS_COMMAND = "nbook.view.toggle-zen-marks";
/** 别的插件与场景声明要读的工作台公开状态（`web/state/public-state.ts`）。 */
export const WORKBENCH_MODE_STATE = "nbook.workbench/mode";
export const WORKBENCH_ACTIVE_SCENE_STATE = "nbook.workbench/activeScene";
export const SCENE_SIDEBAR_VIEW_STATE = "nbook.workbench/sceneSidebarView";
export const SCENE_AUX_VIEW_STATE = "nbook.workbench/sceneAuxView";
/** 右侧此刻怎么摆：`<视图 id>=<摆法>` 用空格隔开，先主视图、再它能分出来的每一面；主视图没开着时只有浮着的那几面，在 IDE 模式里是空串。读它用 `sceneFormOf`。 */
export const SCENE_FORMS_STATE = "nbook.workbench/sceneForms";
/** 正拿着的那一面此刻停在主视图上面：松手就叠回去，主视图据此给它让出地方；没有时是空串。 */
export const SCENE_RETURNING_STATE = "nbook.workbench/sceneReturning";
export const ZEN_STATE = "nbook.workbench/zen";

/** 一面怎么摆：叠在主视图里、停在右岛、自己浮着。主视图没有 `stacked`。 */
export type SceneViewForm = "stacked" | "island" | "float";
/** 从 `SCENE_FORMS_STATE` 里读一个视图的摆法；它此刻不能单独摆（场景没有声明、主视图没开着）时为 null。 */
export function sceneFormOf(forms: string, viewId: string): SceneViewForm | null {
    const found = forms.split(" ").find((item) => item.startsWith(`${viewId}=`));
    return found === undefined ? null : (found.slice(viewId.length + 1) as SceneViewForm);
}

const Name = Type.String({pattern: "\\S"});

/** 主画布头栏右端一个场景最多几枚动作：再多就该进菜单或岛头。 */
export const SCENE_ACTIONS_MAX = 3;

/**
 * 场景在主画布头栏最右端的一枚高频动作：点了执行命令，其余都是读公开状态画出来的样子，动作自己不带逻辑。
 * 命令不在目录里（贡献它的插件没启用），或 `args.viewId` 指的视图没有登记时，这一枚不画。
 */
export const SceneActionSchema = Type.Object({
    /** 场景内唯一；`data-scene-action` 写它。 */
    id: Type.String({pattern: "^[a-z][a-z0-9-]*$", maxLength: 64}),
    title: TextSchema,
    /** 可选的静态读屏名与悬停提示（按钮文字取短标签而读屏名要写完整含义时给，如“全书剧情双视图：与章节编排并排对照”）。 */
    ariaLabel: Type.Optional(TextSchema),
    /** 声明了 `badge` 且计数为 0 时的读屏名（如“待处理，当前无待处理项”）。 */
    emptyBadgeLabel: Type.Optional(TextSchema),
    icon: Name,
    command: Type.Object({id: Name, args: Type.Optional(Type.Record(Type.String(), Type.Unknown()))}, {additionalProperties: false}),
    /** 按下态：布尔键为真，或字符串键等于 `value`。不写就是普通按钮，没有按下态。 */
    toggled: Type.Optional(Type.Union([Name, Type.Object({key: Name, value: Type.String()}, {additionalProperties: false})])),
    /** 计数：数字键，大于 0 才画。 */
    badge: Type.Optional(Name),
    /** 提醒微点：布尔键为真时画；有计数时只画计数。 */
    dot: Type.Optional(Name),
    /** 要有这个布尔键为真才按得下去，否则写 `reason`：按了屏幕上不会有变化时用。已经按下的始终能再按一次收回。 */
    needs: Type.Optional(Type.Object({key: Name, reason: TextSchema}, {additionalProperties: false})),
}, {additionalProperties: false});

export type SceneActionDecl = DeepReadonly<Static<typeof SceneActionSchema>>;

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
    /**
     * 侧栏收起时留下的窄轨卡片宽（px，例如只剩头像的一列）；省略时收起就是整个不见。窗口窄于 640px 时放不下窄轨，一律整个收起。
     * 侧栏里的视图照常在这个宽度里画，要按自己的宽度换成窄轨的样子。
     */
    collapsedRailWidth: Type.Optional(Type.Integer({minimum: 48, maximum: 60})),
    /** 侧栏可见视图白名单；省略时显示该容器下全部视图。未列入的同容器分节只在场景投影里隐藏，不改动底层布局文档。 */
    visibleViews: Type.Optional(Type.Array(Type.String({pattern: "\\S"}), {maxItems: 32})),
    /** 底部面板在该场景下的默认呈现策略；默认 `hidden`。 */
    panel: Type.Optional(Type.Union([Type.Literal("hidden"), Type.Literal("collapsed-on-demand"), Type.Literal("visible")])),
    /** 底部面板按需展开时优先呈现的视图 id 列表。 */
    panelViews: Type.Optional(Type.Array(Type.String({pattern: "\\S"}), {maxItems: 16})),
    /** 是否显示左侧活动栏；场景模式默认 false（由顶栏场景条承担顶层导航）。 */
    showActivityBar: Type.Optional(Type.Boolean()),
    /** 是否显示底部状态栏/细栏；默认 true。场景模式显示最底细栏，禅模式自动隐藏。 */
    showStatusBar: Type.Optional(Type.Boolean()),
    /** 编辑区沉浸：收起面包屑与格式工具条，只留标签与稿面；默认 false。 */
    focusEditor: Type.Optional(Type.Boolean()),
    /** Agent 在该场景下的呈现形态；默认 `floating`。 */
    agentMode: Type.Optional(Type.Union([Type.Literal("floating"), Type.Literal("stage"), Type.Literal("docked")])),
    /** 当 `primaryRegion` 为 `auxiliarybar` 时，默认是否同时显示编辑区作为对照；默认 false，可按需展开。 */
    showEditorWithStage: Type.Optional(Type.Boolean()),
    /**
     * 场景的主画布是编辑区里的这张页面（页面 id，不带参数的单例页面）：每次进入都落到它，不看上次停在哪。
     * 与它同一个插件的页面算这个场景的；打开别的东西时换到认领它的场景。
     */
    stageSurface: Type.Optional(Name),
    /**
     * 场景的首页：这张页面在场景里总是开着，排在标签条最前、关不掉。没有别的标签可看时停在它上面；有的时候不抢走活动标签。
     * 有 `stageSurface` 时不用写。
     */
    defaultPage: Type.Optional(Name),
    /** 标签条里画哪些标签；缺省 `all`。有 `stageSurface` 时按它的插件算，不看这一项。 */
    tabScope: Type.Optional(Type.Union([Type.Literal("manuscript"), Type.Literal("canon"), Type.Literal("all")])),
    /** 主画布那一组不画标签条与面包屑。并排打开的另一组仍有标签条，不然关不掉。 */
    hideEditorTabs: Type.Optional(Type.Boolean()),
    /** 右栏里可以按需打开的视图：平时右栏收着，`nbook.view.toggle-scene-view` 或打开视图的命令把它展开成右岛。 */
    onDemandAuxViews: Type.Optional(Type.Array(Name, {maxItems: 8})),
    /** 能从右侧视图 `from` 里分出来单独摆的一面（docs/specs/ui/workbench-shell.md 输出 46）：缺省叠在 `from` 里，由 `from` 自己画。`from` 要在 `onDemandAuxViews` 里。 */
    detachableViews: Type.Optional(Type.Array(Type.Object({
        view: Name,
        from: Name,
        /** 能不能停进右岛、和主视图上下摆；缺省能。不能的只有叠着与浮着两种。 */
        dockable: Type.Optional(Type.Boolean()),
        /** 它叠在 `from` 里时左右各缩进多少（CSS 像素）。给了，没拉过宽的浮窗就和它叠着时一样宽。 */
        inset: Type.Optional(Type.Number({minimum: 0, maximum: 64})),
    }, {additionalProperties: false}), {maxItems: 12})),
    /** 左岛可以换着看的侧栏视图；第一个是缺省的那个，应当在 `sidebarContainer` 里。 */
    sidebarTabs: Type.Optional(Type.Array(Name, {maxItems: 8})),
    /**
     * 这个场景可以进禅模式：只剩活动编辑组的那张稿纸。写的是顶上那一条里别的插件给的东西：上一章、下一章、查找的命令 id 与状态条目 id；
     * 没有登记的那一枚不画。目录抽屉放 `sidebarTabs` 的第一个。
     */
    zen: Type.Optional(Type.Object({
        previous: Type.Optional(Name),
        next: Type.Optional(Name),
        find: Type.Optional(Name),
        /** 状态栏里交出“正在写的这一章多少字”“今日写了多少字”的条目（`ItemImplementation.measure`）；顶条自己组句子。 */
        words: Type.Optional(Name),
        today: Type.Optional(Name),
    }, {additionalProperties: false})),
    /** 主画布头栏最右端的高频动作（字段沿用 `titlebarActions` 兼容既有场景声明）。 */
    titlebarActions: Type.Optional(Type.Array(SceneActionSchema, {maxItems: SCENE_ACTIONS_MAX})),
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
    const actions = (descriptor.declaration as SceneDeclaration).titlebarActions ?? [];
    if (new Set(actions.map((action) => action.id)).size !== actions.length) return `场景 ${id} 的声明不合格：titlebarActions 里有重复的 id`;
    const {onDemandAuxViews = [], detachableViews = []} = descriptor.declaration as SceneDeclaration;
    const orphan = detachableViews.find(({from}) => !onDemandAuxViews.includes(from));
    if (orphan !== undefined) return `场景 ${id} 的声明不合格：detachableViews 的 from 不在 onDemandAuxViews 里：${orphan.from}`;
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

/** 工作台自带的三个场景：写作、设定、Agent。 */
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
            showStatusBar: true,
            focusEditor: true,
            agentMode: "floating",
            tabScope: "manuscript",
            sidebarTabs: [CANON_CHAPTERS_VIEW, CANON_ENTRIES_VIEW],
            onDemandAuxViews: [CHAPTER_CHEAT_VIEW],
            detachableViews: [
                {view: CHAPTER_DRAFT_VIEW, from: CHAPTER_CHEAT_VIEW, inset: CHAPTER_CARD_INSET},
                ...CHAPTER_CARD_VIEWS.map((view) => ({view, from: CHAPTER_CHEAT_VIEW, dockable: false, inset: CHAPTER_CARD_INSET})),
            ],
            titlebarActions: [
                {
                    id: "cheat",
                    title: workbenchText("scenes.writing.actions.cheat"),
                    icon: "i-lucide-panel-right",
                    command: {id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: CHAPTER_CHEAT_VIEW}},
                    toggled: {key: SCENE_AUX_VIEW_STATE, value: CHAPTER_CHEAT_VIEW},
                    // 候选稿待挑的公开状态由剧情线接入；尚未声明前自动安静隐藏。
                    dot: "nbook.plot/hasPendingDrafts",
                },
            ],
            zen: {
                previous: "nbook.canon.previous-chapter",
                next: "nbook.canon.next-chapter",
                find: "nbook.edit.find",
                words: "nbook.editor.word-count",
                today: "nbook.stats.today",
            },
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
            // 左岛只有“设定”一节：同一个容器里的“剧情”由 `visibleViews` 拦在外面，剧情页各有场景。
            sidebarContainer: STORY_VIEW_CONTAINER,
            visibleViews: [CANON_ENTRIES_VIEW],
            panel: "collapsed-on-demand",
            panelViews: [CANON_PENDING_VIEW, CANON_REVISIONS_VIEW],
            showActivityBar: false,
            showStatusBar: true,
            agentMode: "floating",
            tabScope: "canon",
            defaultPage: CANON_GALLERY_PAGE,
            titlebarActions: [
                {
                    id: "pending",
                    title: workbenchText("scenes.canon.actions.pending"),
                    emptyBadgeLabel: workbenchText("scenes.canon.actions.pendingEmpty"),
                    icon: "i-lucide-circle-alert",
                    command: {id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: CANON_PENDING_VIEW}},
                    toggled: "nbook.canon/pendingActive",
                    badge: "nbook.canon/pendingCount",
                },
            ],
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
            showStatusBar: true,
            agentMode: "stage",
            showEditorWithStage: false,
            tabScope: "all",
            titlebarActions: [
                {
                    id: "stage-editor",
                    title: workbenchText("scenes.agent.actions.stageEditor"),
                    icon: "i-lucide-columns-2",
                    command: {id: TOGGLE_STAGE_EDITOR_COMMAND},
                    toggled: "nbook.workbench/stageEditorOpen",
                },
            ],
        },
    },
];
