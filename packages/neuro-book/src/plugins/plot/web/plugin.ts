/**
 * `nbook.plot` 的浏览器入口：剧情侧的作者界面（docs/specs/plot/author-ui.md）。侧栏“故事”里的“剧情”分节、编辑区里的几张表、三个视图标签的界面
 * （知道什么、目标与态度、谁知道，模块的默认版式摆它们）与条目页的附加分页“经历”，读取都经 canon 浏览器入口交的读取服务（`canonReadsKey`）：剧情的远程读取挂进
 * 窗口的同一份读取层，世界变了、窗口换了线以后与 canon 的读取同一轮换上。
 * 视图、页面与命令的实现要在启动时交出，所以入口在启动时激活。
 */

import {Type} from "typebox";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {Text, TextRef} from "@notnotype/nb-ui/text";

import {computed, defineAsyncComponent, defineComponent, effectScope, h, onScopeDispose, provide, shallowRef, watch} from "vue";
import type {ComputedRef, PropType, Ref} from "vue";

import {CANON_ENTRY_TABS_POINT, CANON_OPEN_CHAPTER_COMMAND, CANON_TAG_VIEWS_POINT, canonReadsKey, chapterDigestsKey, chapterEditsKey, chapterWordCountsKey, entryCautionsKey, entryForeshadowsKey, nameSettings, OPEN_ENTRY_COMMAND, PERSON_COMPONENT, REL_COMPONENT, STORY_VIEW_CONTAINER} from "nbook/plugins/canon/shared/contracts";
import type {CanonNameRules, EntryTabDeclaration} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ComponentViewContext, EntryTabContext} from "nbook/plugins/canon/web/component-views";
import type {ContributionViewImplementation} from "nbook/plugins/canon/web/contribution-views";
import type {TagViewImplementation} from "nbook/plugins/canon/web/tag-kit";
import {COMMANDS_POINT, commandServiceKey, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {CLOSE_PAGE_COMMAND, documentCoordinatorKey, EDITOR_ACTIVE_PAGE_TYPE_KEY, EDITOR_PAGES_POINT, EDITOR_TITLE_POINT, EDITOR_VISIBLE_DOCUMENT_KEY, EDITOR_VISIBLE_DOCUMENTS_KEY, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration, EditorTitleItemDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {EXPLORER_CONTEXT_POINT} from "nbook/plugins/explorer/shared/contracts";
import type {ExplorerContextItemDeclaration} from "nbook/plugins/explorer/shared/contracts";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import {MARKDOWN_ANNOTATIONS_POINT, turnOffAnnotation, turnOnAnnotation} from "nbook/plugins/markdown/shared/contracts";
import {modelsSettingsContract, PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND, SETTINGS_PAGES_POINT, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {ARRANGE_SCENE_VIEW_COMMAND, HIDE_VIEW_COMMAND, OPEN_VIEW_COMMAND, SCENE_AUX_VIEW_STATE, SCENE_FORMS_STATE, SCENE_RETURNING_STATE, sceneFormOf, SELECT_SCENE_COMMAND, STACK_SCENE_VIEWS_COMMAND, TOGGLE_SCENE_VIEW_COMMAND, VIEW_HEAD, VIEW_HEAD_COLLAPSED, VIEW_OWN_HEAD, VIEW_SURFACE, viewHeadOf, WORKBENCH_ACTIVE_SCENE_STATE, WORKBENCH_MODE_STATE, WORKBENCH_VIEWS_POINT, WRITING_SCENE_ID, ZEN_STATE} from "nbook/plugins/workbench/shared/contracts";
import type {SceneViewForm, ViewCollapsedHeadOptIn, ViewDeclaration, ViewHeadOptIn, ViewOwnHeadOptIn, ViewSurfaceOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext, ViewImplementation} from "nbook/plugins/workbench/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {workflowRunsUiKey} from "nbook/plugins/workflow/shared/contracts";
import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";
import {windowCloseKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";
import {boundText} from "nbook/shared/use-plugin-text";
import {settingsPage} from "nbook/ui/settings/settings-page";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";

import {descriptor} from "../plugin";
import {MARK_IDS, VIEW_TAG_IDS} from "../shared/declarations";
import {foreshadowMarks, knowingMarks} from "../shared/note-marks";
import {
    CAUSAL_NET_PAGE,
    CHAPTER_ARRANGE_PAGE,
    CHAPTER_CHEAT_PAGE,
    CHAPTER_CHEAT_VIEW,
    CHAPTER_DRAFT_VIEW,
    DECISIONS_PAGE,
    GOALS_PAGE,
    LEDGER_PAGE,
    OPEN_ARRANGE_COMMAND,
    OPEN_CAUSAL_NET_COMMAND,
    OPEN_DECISIONS_COMMAND,
    OPEN_DUAL_VIEW_COMMAND,
    OPEN_GOALS_COMMAND,
    OPEN_LEDGER_COMMAND,
    OPEN_SECRETS_COMMAND,
    OPEN_TIMELINE_COMMAND,
    OPEN_WORLDLINES_COMMAND,
    PLOT_CARD_VIEWS,
    PLOT_CARDS,
    PLOT_NAV_VIEW,
    SECRETS_PAGE,
    TIMELINE_PAGE,
    TOGGLE_DUAL_VIEW_COMMAND,
    DUAL_VIEW_SHOWN_STATE,
} from "../shared/sidebar";
import type {PlotCard} from "../shared/sidebar";
import {ARRANGE_SCENE_ID, CAUSAL_SCENE_ID} from "../shared/scenes";
import type zhCN from "../locales/zh-CN.json";
import {PLOT_TEXT_NAMESPACE, plotText} from "../shared/text";
import {chapterOfSplit, SPLIT_FLOW} from "../shared/split";
import {SPLIT_ROLE, SPLIT_SECTION, SPLIT_SECTION_DECLARATION, splitSettings} from "../shared/split-settings";
import {createSplitModels} from "./split-models";
import {createAuditStats} from "./audit-stats";
import {arrangeSketch} from "./nav-items";
import {createPlotAuthorClient} from "./author";
import type {PlotAuthorClient} from "./author";
import {arrangeStrandsOf, arrangeStrandsStore, memoryArrangeStrands} from "./beats/arrange-strands-record";
import {createArrangeIsland} from "./beats/arrange-island";
import {firstBinderChapterId, parseBinderChapterId} from "./beats/chapter-address";
import {chapterDigestSource} from "./beats/chapter-digest";
import {chapterDraftsOf} from "./beats/chapter-draft-store";
import {cheatSessionOf} from "./beats/chapter-cheat-session";
import {createChapterSplits, provideChapterSplits} from "./beats/chapter-split";
import {SPLIT_PLACE} from "./beats/split-place";
import type {SplitPlace} from "./beats/split-place";
import {chapterEditSource} from "./beats/chapter-edits";
import {firstChapterOf, firstChapterStore, memoryFirstChapter} from "./beats/first-chapter-record";
import {guardDrafts, localDraftKeep} from "./beats/draft-keep";
import {keepTypedWords, localTypingKeep} from "./beats/typing-keep";
import {chapterBeatFilter} from "./beats/chapter-line";
import {inlineChapterSource} from "./beats/inline-chapter";
import type {ProseSpot} from "./beats/chapter-items";
import type {CardPlaces} from "./beats/card-places";
import type {ChapterWriting} from "./beats/chapter-write";
import {DEFAULT_NAME_RULES} from "./beats/chapter-canon-types";
import type {ChapterCanonSource, ProseTermHit} from "./beats/chapter-canon-types";
import type {DraftPlace} from "./beats/draft-place";
import {createChapterNoteProviders} from "./chapter-notes";
import {entryCautionSource} from "./entry-caution";
import {entryForeshadowSource} from "./entry-foreshadows";
import {provideBeatText} from "./beats/beat-text";
import {createPlotBeatsSharedStore} from "./beats/shared-store";
import {createCausalHub, openCausalDecisions} from "./beats/causal-hub";
import {newDecisionsState, newGoalsState, newLedgerState, newSecretsState, newTimelineState} from "./pages";
import type {CausalHubTab, CausalNetPageState, ChapterArrangePageState, DecisionsPageState, GoalsPageState, LedgerPageState, PlotTable, SecretsPageState, TimelinePageState} from "./pages";
import {guardCalendarDraft, newCalendarDraftSlot} from "./timeline/calendar-keep";
import type {TimelineAsk, TimelineJumps} from "./timeline/jumps";

export {CAUSAL_NET_PAGE, CHAPTER_ARRANGE_PAGE, CHAPTER_CHEAT_PAGE, CHAPTER_CHEAT_VIEW, DECISIONS_PAGE, GOALS_PAGE, LEDGER_PAGE, OPEN_ARRANGE_COMMAND, OPEN_CAUSAL_NET_COMMAND, OPEN_DECISIONS_COMMAND, OPEN_DUAL_VIEW_COMMAND, OPEN_GOALS_COMMAND, OPEN_LEDGER_COMMAND, OPEN_SECRETS_COMMAND, OPEN_TIMELINE_COMMAND, OPEN_WORLDLINES_COMMAND, PLOT_NAV_VIEW, SECRETS_PAGE, TIMELINE_PAGE, TOGGLE_DUAL_VIEW_COMMAND};
const SPLIT_WORDS = {write: "cheat.split.writeLabel", drop: "cheat.split.dropPatchLabel", keep: "cheat.split.keepLabel", remove: "cheat.split.removeLabel", offline: "cheat.offlineReadonly"} as const;
/** 窗口不窄于这个宽度时，因果网与章节编排并排还放得下右岛。 */
const DUAL_VIEW_ISLAND_MIN_WIDTH = 1520;
/** 原生 nb-layout「本章剧情」视图与呼出命令。 */
export const OPEN_CHAPTER_CHEAT_COMMAND = "nbook.plot.open-chapter-cheat";
/** 开关按钮用：没在显示就打开，正在显示就收起。 */
export const TOGGLE_CHAPTER_CHEAT_COMMAND = "nbook.plot.toggle-chapter-cheat";
/** 资源管理器活页夹章节右键直达命令。 */
export const REVEAL_IN_ARRANGE_COMMAND = "nbook.plot.reveal-in-arrange";
export const REVEAL_IN_CAUSAL_NET_COMMAND = "nbook.plot.reveal-in-causal-net";
/** 人物页的附加分页“目标”（紧跟 `rel`，输出 17）。 */
export const GOALS_TAB = "nbook.plot.goals";
/** 人物页的附加分页“经历”（输出 18；不再受 `needsChanges` 隐藏，无章作品可看/加前史）。 */
export const EXPERIENCE_TAB = "nbook.plot.experience";

/**
 * 追踪剧情总览页与分屏「本章剧情」各自跟随的文档地址：
 * - `lastDocument`（供时间轴与因果网时间轴页签）只跟 `activeDocument`，仅在会话首帧尚未记录过任何文档时
 *   借 `visibleDocument` 补一次（刷新恢复），避免双组同组打开普通页面时误跳到另一组的文件；
 * - `followedChapterDocument`（供「本章剧情」）优先跟 `activeDocument`，仅在活动组无文件且正显示
 *   「本章剧情」伴随页（或刷新首帧尚未见过任何文件）时回退到并排可见的正文章节（`visibleDocument`）。
 */
export function createPlotDocumentFollow(sources: {
    readonly activeDocument: Readonly<Ref<string>>;
    readonly visibleDocument: Readonly<Ref<string>>;
    readonly activePageType: Readonly<Ref<string>>;
}): {
    readonly lastDocument: Readonly<Ref<string>>;
    readonly followedChapterDocument: ComputedRef<string>;
    readonly dispose: () => void;
} {
    const lastDocument = shallowRef("");
    const lastChapterDocument = shallowRef("");
    const stop = watch([sources.activeDocument, sources.visibleDocument, sources.activePageType], ([active, visible, pageType]) => {
        if (active !== "") {
            lastDocument.value = active;
            if (parseBinderChapterId(active) !== null) lastChapterDocument.value = active;
            return;
        }
        const initialRestore = lastDocument.value === "";
        if (initialRestore && visible !== "") lastDocument.value = visible;
        if ((pageType === CHAPTER_CHEAT_PAGE || (initialRestore && lastChapterDocument.value === "")) && parseBinderChapterId(visible) !== null) {
            lastChapterDocument.value = visible;
        }
    }, {immediate: true, flush: "sync"});
    const followedChapterDocument = computed(() => {
        const active = sources.activeDocument.value;
        if (parseBinderChapterId(active) !== null) return active;
        if (active === "" && sources.activePageType.value === CHAPTER_CHEAT_PAGE && parseBinderChapterId(sources.visibleDocument.value) !== null) {
            return sources.visibleDocument.value;
        }
        return lastChapterDocument.value;
    });
    return {lastDocument, followedChapterDocument, dispose: stop};
}

const plotState = definePublicState("nbook.plot", {
    hasProject: {type: "boolean", unready: false, reason: plotText("page.unbound")},
    /** 工作台处于 IDE 模式（场景模式下“本章剧情”由对应场景顶栏动作承接，不重复露出编辑器标题按钮）。 */
    inIdeMode: {type: "boolean", unready: false},
    /** 当前已打开活页夹章节正文，或本章剧情已开着可对称收起。 */
    canToggleCheat: {type: "boolean", unready: false, reason: plotText("cheat.needOpenChapter")},
    /** “本章剧情”此刻画在屏幕上（IDE 向右分屏页或场景右岛/浮窗）。 */
    cheatShown: {type: "boolean", unready: false},
    /** 正写着的这一章有稿子在写、写好了还没定，而“本章剧情”没开着：顶栏与禅模式的按钮上亮一个点。 */
    hasPendingDrafts: {type: "boolean", unready: false},
    /** 因果网图与章节编排此刻都画在屏幕上。 */
    dualViewShown: {type: "boolean", unready: false},
});

/** 侧栏“故事”容器（canon 声明）里的上面一节，下面一节是 canon 的“设定”。 */
const PLOT_NAV_VIEW_DECLARATION: Written<ViewDeclaration, "title"> = {
    icon: "i-lucide-waypoints",
    container: STORY_VIEW_CONTAINER,
    location: "sidebar",
    order: 0,
    // 与“设定”按 3.5:8 分：默认窗口（高 900）下画布、待定与四张表刚好放得下，其余的高度给条目树。
    weight: 3.5,
    collapsed: false,
    layout: "scroll",
};

const CHAPTER_CHEAT_VIEW_DECLARATION: Written<ViewDeclaration, "title"> = {
    icon: "i-lucide-scroll-text",
    location: "auxiliarybar",
    order: 20,
    layout: "fill",
    revealRegion: false,
    defaultPlaced: false,
    minimumSize: {width: 240, height: 160},
};
const CHAPTER_DRAFT_VIEW_DECLARATION: Written<ViewDeclaration, "title"> = {
    icon: "i-lucide-feather",
    location: "auxiliarybar",
    order: 21,
    layout: "fill",
    revealRegion: false,
    defaultPlaced: false,
    minimumSize: {width: 240, height: 140},
};
/** “本章剧情”里拿出来单独摆的几张卡：只在写作景里各自浮着，IDE 布局里没有它们的位置。 */
const PLOT_CARD_ICONS = {
    beats: "i-lucide-list",
    outline: "i-lucide-list-tree",
    relations: "i-lucide-users",
    knowing: "i-lucide-eye",
    present: "i-lucide-user-round",
    wants: "i-lucide-heart",
    seeds: "i-lucide-flag",
    due: "i-lucide-clock",
} as const satisfies Readonly<Record<PlotCard, string>>;
const plotCardDeclaration = (card: PlotCard): Written<ViewDeclaration, "title"> => ({
    icon: PLOT_CARD_ICONS[card],
    location: "auxiliarybar",
    order: 22 + PLOT_CARDS.indexOf(card),
    layout: "fill",
    revealRegion: false,
    defaultPlaced: false,
    movable: false,
    sceneOnly: true,
    minimumSize: {width: 260, height: 96},
});
/** 窗头那一条有多高：和卡头同高，拿出去、放回来时第一行不跳。 */
const PLOT_CARD_BAND = 44;
const CHAPTER_CHEAT_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {
    icon: "i-lucide-scroll-text",
    restore: true,
    companion: true,
};

const EDITOR_TITLE_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: EditorTitleItemDeclaration}> = [
    {
        id: "nbook.plot.title.cheat",
        declaration: {
            section: "plot",
            order: 20,
            command: TOGGLE_CHAPTER_CHEAT_COMMAND,
            icon: "i-lucide-scroll-text",
            label: plotText("titleItems.cheat"),
            showLabel: true,
            toggled: plotState.key("cheatShown"),
            when: {requires: [plotState.key("hasProject"), plotState.key("inIdeMode")]},
        },
    },
    {
        id: "nbook.plot.title.dual",
        declaration: {
            section: "plot",
            order: 30,
            command: TOGGLE_DUAL_VIEW_COMMAND,
            icon: "i-lucide-columns-2",
            label: plotText("titleItems.dualView"),
            toggled: plotState.key("dualViewShown"),
            placement: "menu",
            when: {requires: [plotState.key("hasProject")]},
        },
    },
];

const EXPLORER_CONTEXT_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: ExplorerContextItemDeclaration}> = [
    {
        id: "nbook.plot.explorer.arrange",
        declaration: {
            section: "plot",
            order: 10,
            command: REVEAL_IN_ARRANGE_COMMAND,
            label: plotText("explorerItems.arrange"),
            context: "selection",
            extensions: [".md"],
            when: {requires: [plotState.key("hasProject")]},
        },
    },
    {
        id: "nbook.plot.explorer.causal-net",
        declaration: {
            section: "plot",
            order: 20,
            command: REVEAL_IN_CAUSAL_NET_COMMAND,
            label: plotText("explorerItems.causalNet"),
            context: "selection",
            extensions: [".md"],
            when: {requires: [plotState.key("hasProject")]},
        },
    },
];

/** 无参数的单例页面，刷新后恢复；标题由约定键补（`editorPages.<本地 id>.title`）。 */
const TABLE_PAGE: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-table-2", restore: true};
const CAUSAL_NET_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-network", restore: true};
const CHAPTER_ARRANGE_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-columns-3", restore: true};
const TIMELINE_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-calendar-days", restore: true};
const DECISIONS_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-circle-help", restore: true};

/** 人物页“目标”分页：紧跟 `nbook.canon.rel`（含空态分页）。 */
const GOALS_DECLARATION: EntryTabDeclaration = {requires: PERSON_COMPONENT, afterComponent: REL_COMPONENT, order: 10, icon: "i-lucide-target"};
/** 人物页“经历”分页：固定 5 核心分页之一，无章作品也可读取并添加前史。 */
const EXPERIENCE_DECLARATION: EntryTabDeclaration = {requires: PERSON_COMPONENT, icon: "i-lucide-footprints"};

const NO_ARGS = Type.Object({}, {additionalProperties: false});
const OPEN_CAUSAL_NET_ARGS = Type.Object({
    beat: Type.Optional(Type.String()),
    group: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
const OPEN_ARRANGE_ARGS = Type.Object({
    chapter: Type.Optional(Type.String()),
    group: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
const OPEN_TIMELINE_ARGS = Type.Object({beat: Type.Optional(Type.String())}, {additionalProperties: false});
const OPEN_WORLDLINES_ARGS = Type.Object({line: Type.Optional(Type.String())}, {additionalProperties: false});
const OPEN_DUAL_VIEW_ARGS = Type.Object({
    beat: Type.Optional(Type.String()),
    chapter: Type.Optional(Type.String()),
}, {additionalProperties: false});
const REVEAL_CHAPTER_ARGS = Type.Object({
    addresses: Type.Optional(Type.Array(Type.String())),
    chapter: Type.Optional(Type.String()),
}, {additionalProperties: false});
/** 都只改这个窗口的布局（打开页面或视图），不改作品；Agent 读剧情走 `canon.*` eval 方法。 */
const COMMAND_DECLARATIONS: Readonly<Record<string, WrittenCommandDeclaration>> = {
    [OPEN_CHAPTER_CHEAT_COMMAND]: {category: plotText("commands.category"), description: "Open and focus the native Chapter Plot Cheat Sheet view following the active prose chapter.", args: NO_ARGS, effect: "write", keybinding: "Mod+Shift+H", when: {requires: [plotState.key("hasProject")]}, expose: {agent: "never"}},
    [OPEN_DUAL_VIEW_COMMAND]: {category: plotText("commands.category"), description: "Open the native side-by-side full-book Dual Plot View (Causal Net on the left, Chapter Arrange on the right).", args: OPEN_DUAL_VIEW_ARGS, effect: "write", when: {requires: [plotState.key("hasProject")]}, expose: {agent: "never"}},
    [TOGGLE_CHAPTER_CHEAT_COMMAND]: {category: plotText("commands.category"), description: "Show the Chapter Plot split beside the active chapter manuscript, or close it when it is already showing.", args: NO_ARGS, effect: "write", when: {requires: [plotState.key("hasProject"), plotState.key("canToggleCheat")]}, expose: {human: false, agent: "never"}},
    [TOGGLE_DUAL_VIEW_COMMAND]: {category: plotText("commands.category"), description: "Open the side-by-side Dual Plot View, or close its second canvas when both are showing.", args: NO_ARGS, effect: "write", when: {requires: [plotState.key("hasProject")]}, expose: {human: false, agent: "never"}},
    [REVEAL_IN_ARRANGE_COMMAND]: {category: plotText("commands.category"), description: "Reveal the selected binder chapter in Chapter Arrange.", args: REVEAL_CHAPTER_ARGS, effect: "write", when: {requires: [plotState.key("hasProject")]}, expose: {human: false, agent: "never"}},
    [REVEAL_IN_CAUSAL_NET_COMMAND]: {category: plotText("commands.category"), description: "Reveal the selected binder chapter in Causal Net.", args: REVEAL_CHAPTER_ARGS, effect: "write", when: {requires: [plotState.key("hasProject")]}, expose: {human: false, agent: "never"}},
    [OPEN_CAUSAL_NET_COMMAND]: {category: plotText("commands.category"), description: "Open the Causal Net canvas of story beats, scenes, causes and worldlines.", args: OPEN_CAUSAL_NET_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_ARRANGE_COMMAND]: {category: plotText("commands.category"), description: "Open the Chapter Arrange canvas to place story beats into chapters, volumes and perspectives.", args: OPEN_ARRANGE_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_TIMELINE_COMMAND]: {category: plotText("commands.category"), description: "Open the story timeline: when each beat happens in the book's own calendar, with statements that clash.", args: OPEN_TIMELINE_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_WORLDLINES_COMMAND]: {category: plotText("commands.category"), description: "Open the story timeline with its worldline tracks shown, optionally switching to one line.", args: OPEN_WORLDLINES_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_SECRETS_COMMAND]: {category: plotText("commands.category"), description: "Open the Who Knows What table: each secret, who knows it, what the reader knows, and how it will be revealed.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_LEDGER_COMMAND]: {category: plotText("commands.category"), description: "Open the foreshadowing ledger: each foreshadowing thread, its stage, when it was last mentioned and what is planned next.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_DECISIONS_COMMAND]: {category: plotText("commands.category"), description: "Open the pending decisions and constraints table.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_GOALS_COMMAND]: {category: plotText("commands.category"), description: "Open the goals table: each main character's goals, conflicts, progress and attitudes.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
};

/** 一张剧情总览页：高亮由 `nbook.editor/activePageType` 统一驱动。页面只有一级，不给面包屑：标签与侧栏“剧情”里亮着的那一项已经说清在哪。 */
function tablePage<State extends object>(table: PlotTable, load: () => Promise<{default: unknown}>, initialState: () => State, extra: Record<string, unknown>, uncommitted?: () => boolean): EditorPageImplementation<State> {
    return {
        load: async () => {
            const Page = (await load()).default as Parameters<typeof h>[0];
            return defineComponent({
                name: `PlotTablePage-${table}`,
                props: {context: {type: Object as PropType<EditorPageContext<State>>, required: true}},
                setup: (props) => () => h(Page, {state: props.context.state, ...extra}),
            });
        },
        initialState,
        ...(uncommitted === undefined ? {} : {uncommitted}),
    };
}

/** 附加分页的界面：条目页给 `{context}`，这里另给读取层与剧情的客户端。 */
function entryTab(load: () => Promise<{default: unknown}>, reads: CanonReads, client: PlotAuthorClient, extra: Record<string, unknown> = {}): ContributionViewImplementation {
    return {
        load: async () => {
            const View = (await load()).default as Parameters<typeof h>[0];
            return defineComponent({
                props: {context: {type: Object as PropType<EntryTabContext>, required: true}},
                setup: (props) => () => h(View, {context: props.context, reads, client, ...extra}),
            });
        },
    };
}

/**
 * 视图标签的界面：条目页经 `context` 给这个模块的读写入口（自己的分页里可写，别处只读），这里另给读取层与剧情的客户端。条目上没有
 * 这个模块时宿主不画界面，`context` 总在；保险起见没有时什么也不画。宿主另给的属性（`TagViewProps` 的其余几项，视图标签不带属性）
 * 这里用不着，只声明 `context`、不往下传：跨插件的运行时导入只能指向 canon 的 `shared/contracts.ts`。
 */
function boardView(load: () => Promise<{default: unknown}>, reads: CanonReads, client: PlotAuthorClient): TagViewImplementation {
    return {
        load: async () => {
            const View = (await load()).default as Parameters<typeof h>[0];
            return defineComponent({
                inheritAttrs: false,
                props: {context: {type: Object as PropType<ComponentViewContext>, required: false}},
                setup: (props) => () => (props.context === undefined ? null : h(View, {context: props.context, reads, client})),
            });
        },
    };
}

export const plotBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        // 命令与公开状态服务可选：只装读取层的测试窗口没有工作台，也没有命令或状态服务。
        dependencies: [{key: canonReadsKey}, {key: chapterDigestsKey, required: false}, {key: chapterEditsKey, required: false}, {key: entryForeshadowsKey, required: false}, {key: entryCautionsKey, required: false}, {key: chapterWordCountsKey, required: false}, {key: documentCoordinatorKey, required: false}, {key: filesKey, required: false}, {key: inlineAiKey, required: false}, {key: windowTextKey, required: false}, {key: commandServiceKey, required: false}, {key: publicStateKey, required: false}, {key: windowCloseKey, required: false}, {key: storageKey, required: false}, {key: windowProjectKey, required: false}, {key: diagnosticsKey, required: false}, {key: settingsKey, required: false}, {key: workflowRunsUiKey, required: false}],
        contributions: [
            knowingMarks.contribution,
            foreshadowMarks.contribution,
            {capability: SETTINGS_PAGES_POINT, id: SPLIT_SECTION, declaration: SPLIT_SECTION_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: CAUSAL_NET_PAGE, declaration: CAUSAL_NET_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: CHAPTER_ARRANGE_PAGE, declaration: CHAPTER_ARRANGE_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: TIMELINE_PAGE, declaration: TIMELINE_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: SECRETS_PAGE, declaration: TABLE_PAGE},
            {capability: EDITOR_PAGES_POINT, id: LEDGER_PAGE, declaration: TABLE_PAGE},
            {capability: EDITOR_PAGES_POINT, id: DECISIONS_PAGE, declaration: DECISIONS_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: GOALS_PAGE, declaration: TABLE_PAGE},
            {capability: WORKBENCH_VIEWS_POINT, id: PLOT_NAV_VIEW, declaration: PLOT_NAV_VIEW_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: CHAPTER_CHEAT_PAGE, declaration: CHAPTER_CHEAT_PAGE_DECLARATION},
            {capability: WORKBENCH_VIEWS_POINT, id: CHAPTER_CHEAT_VIEW, declaration: CHAPTER_CHEAT_VIEW_DECLARATION},
            {capability: WORKBENCH_VIEWS_POINT, id: CHAPTER_DRAFT_VIEW, declaration: CHAPTER_DRAFT_VIEW_DECLARATION},
            ...PLOT_CARDS.map((card) => ({capability: WORKBENCH_VIEWS_POINT, id: PLOT_CARD_VIEWS[card], declaration: plotCardDeclaration(card)})),
            ...plotState.contributions,
            ...EDITOR_TITLE_ITEMS.map(({id, declaration}) => ({capability: EDITOR_TITLE_POINT, id, declaration})),
            ...EXPLORER_CONTEXT_ITEMS.map(({id, declaration}) => ({capability: EXPLORER_CONTEXT_POINT, id, declaration})),
            // 视图标签的标题由约定键补（`tagViews.<本地 id>.title`）。
            ...Object.values(VIEW_TAG_IDS).map((id) => ({capability: CANON_TAG_VIEWS_POINT, id, declaration: {}})),
            {capability: CANON_ENTRY_TABS_POINT, id: GOALS_TAB, declaration: GOALS_DECLARATION},
            {capability: CANON_ENTRY_TABS_POINT, id: EXPERIENCE_TAB, declaration: EXPERIENCE_DECLARATION},
            ...Object.entries(COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
        ],
        activate: async (context) => {
            const reads = context.services.require(canonReadsKey);
            const resolvedCommands = await context.services.resolve(commandServiceKey);
            const commands = resolvedCommands.status === "resolved" ? resolvedCommands.instance : null;
            const resolvedState = await context.services.resolve(publicStateKey);
            const stateService = resolvedState.status === "resolved" ? resolvedState.instance : null;
            const client = createPlotAuthorClient(() => context.remote);
            const execute = (id: string, args: unknown): void => void commands?.execute(id, args);
            const newEntry = (): void => execute("nbook.canon.new-entry", {});
            const open = (id: string): void => execute(OPEN_ENTRY_COMMAND, {id});
            const openModels = (): void => execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, layer: "user"});
            const openPlotRole = (): void => execute(OPEN_SETTINGS_COMMAND, {section: ROLES_SECTION, focus: SPLIT_ROLE, layer: "user"});
            const openSplitSettings = (): void => execute(OPEN_SETTINGS_COMMAND, {section: SPLIT_SECTION, layer: "user"});
            // 先交翻译端口：拍商店读进来的章名、卷名就按界面语言写。没有窗口引擎的测试场地按源语言取字
            const windowText = await context.services.resolve(windowTextKey);
            if (windowText.status === "resolved" && !context.signal.aborted) {
                context.signal.addEventListener("abort", provideBeatText(windowText.instance.port), {once: true});
            }
            // 窗口级共用拍商店（因果网图 t59、章节编排 t60、本章剧情共用此单实例）
            const beatsStore = createPlotBeatsSharedStore(reads, client, {
                openRevision: (revision) => execute("nbook.canon.open-receipt", {revision}),
            });
            context.scope.register({kind: "plot-beats-store", label: `${descriptor.id} beats store`, value: beatsStore, release: (value) => value.dispose()});
            /** 各章的拍：章节目录与“剧情”分节里章节编排的小图共用。 */
            const digestSource = chapterDigestSource(beatsStore, () => reads.line.value);
            const chapterDigests = await context.services.resolve(chapterDigestsKey);
            if (chapterDigests.status === "resolved") {
                const release = chapterDigests.instance.register(digestSource);
                context.signal.addEventListener("abort", release, {once: true});
            }
            const chapterEdits = await context.services.resolve(chapterEditsKey);
            if (chapterEdits.status === "resolved" && !context.signal.aborted) {
                const release = chapterEdits.instance.register(chapterEditSource(beatsStore, (chapter) => (cheatSessionOf(client).fresh.value = chapter)));
                context.signal.addEventListener("abort", release, {once: true});
            }
            const entryForeshadows = await context.services.resolve(entryForeshadowsKey);
            if (entryForeshadows.status === "resolved" && !context.signal.aborted) {
                const source = entryForeshadowSource(reads, client);
                const release = entryForeshadows.instance.register(source);
                context.signal.addEventListener("abort", () => {
                    release();
                    source.dispose();
                }, {once: true});
            }
            const entryCautions = await context.services.resolve(entryCautionsKey);
            if (entryCautions.status === "resolved" && !context.signal.aborted) context.signal.addEventListener("abort", entryCautions.instance.register(entryCautionSource(client)), {once: true});
            const inlineAi = await context.services.resolve(inlineAiKey);
            const text = boundText<typeof zhCN>(await windowTextPort(context.services, () => "zh-CN"), PLOT_TEXT_NAMESPACE);
            const settings = await context.services.resolve(settingsKey);
            const turn = (setting: typeof knowingMarks.setting) => async (on: boolean): Promise<boolean> => settings.status === "resolved" && (on ? turnOnAnnotation : turnOffAnnotation)(settings.instance, setting);
            const chapterNotes = createChapterNoteProviders({reads, client, text, switchKnowing: turn(knowingMarks.setting), switchForeshadow: turn(foreshadowMarks.setting)});
            context.signal.addEventListener("abort", () => chapterNotes.dispose(), {once: true});
            if (inlineAi.status === "resolved" && !context.signal.aborted) {
                const release = inlineAi.instance.registerChapterSource(inlineChapterSource({reads, client, beatsStore, text}));
                context.signal.addEventListener("abort", release, {once: true});
            }
            const writing: ChapterWriting | null = inlineAi.status !== "resolved" ? null : {
                enabled: computed(() => inlineAi.instance.assist.value !== "manual"),
                open: (address, dock) => inlineAi.instance.chapterDraft(address, {dock}),
                openSettings: (which, focus) => execute(OPEN_SETTINGS_COMMAND, {section: which === "roles" ? ROLES_SECTION : PROVIDERS_SECTION, ...(which === "roles" && focus ? {focus} : {}), layer: "user"}),
                addressOf: async (chapter) => (await chapterWords?.addressOf(chapter)) ?? null,
                show: async (chapter) => {
                    const done = await commands?.execute(CANON_OPEN_CHAPTER_COMMAND, {chapter});
                    return done?.ok === true && (done.value as {readonly opened: boolean}).opened;
                },
            };
            const stateText = (key: string): string => {
                if (stateService === null) return "";
                const read = stateService.read(key);
                return read.status === "ready" && typeof read.value === "string" ? read.value : "";
            };
            const activeDocument = computed(() => stateText("nbook.editor/activeDocument"));
            const visibleDocument = computed(() => stateText(EDITOR_VISIBLE_DOCUMENT_KEY) || activeDocument.value);
            const activePageType = computed(() => stateText(EDITOR_ACTIVE_PAGE_TYPE_KEY));
            /** 眼前开着的几章；两章以上时“本章剧情”的卡头才写章名。 */
            const visibleChapters = computed<readonly string[]>((before) => {
                const now = [...new Set(stateText(EDITOR_VISIBLE_DOCUMENTS_KEY).split("\n").flatMap((address) => parseBinderChapterId(address) ?? []))];
                return before !== undefined && before.join("\n") === now.join("\n") ? before : now;
            });
            const {lastDocument, followedChapterDocument, dispose: stopDocumentFollow} = createPlotDocumentFollow({activeDocument, visibleDocument, activePageType});
            context.signal.addEventListener("abort", stopDocumentFollow, {once: true});
            const timelineAsk = shallowRef<TimelineAsk | null>(null);
            const calendarDraft = newCalendarDraftSlot();
            const timelineJumps: TimelineJumps = {
                openCausalNet: (beat) => execute(OPEN_CAUSAL_NET_COMMAND, {beat}),
                openArrange: (chapter) => execute(OPEN_ARRANGE_COMMAND, chapter === null ? {} : {chapter}),
                openChapter: (chapter) => execute(CANON_OPEN_CHAPTER_COMMAND, {chapter}),
                openEntry: open,
                openLedger: () => execute(OPEN_LEDGER_COMMAND, {}),
                hasForeshadow: (beat) => beatsStore.snapshot.value?.changes.find((change) => change.id === beat)?.marks?.some((mark) => mark.kind === MARK_IDS.node) === true,
            };
            const wordCounts = await context.services.resolve(chapterWordCountsKey);
            const chapterWords = wordCounts.status === "resolved" ? wordCounts.instance : null;
            const resolvedDocuments = await context.services.resolve(documentCoordinatorKey);
            const documents = resolvedDocuments.status === "resolved" ? resolvedDocuments.instance : null;
            const resolvedFiles = await context.services.resolve(filesKey);
            const files = resolvedFiles.status === "resolved" ? resolvedFiles.instance : null;

            const addressOfChapter = async (chapter: string): Promise<string | null> => {
                const active = activeDocument.value;
                if (active !== "" && parseBinderChapterId(active) === chapter) return active;
                const followed = followedChapterDocument.value;
                if (followed !== "" && parseBinderChapterId(followed) === chapter) return followed;
                return (await chapterWords?.addressOf(chapter)) ?? null;
            };
            const canonSource: ChapterCanonSource = {
                readProse: async (chapter) => {
                    const address = await addressOfChapter(chapter);
                    if (address === null) return null;
                    const liveSnap = documents?.snapshots?.([address]).find((item) => item.address === address);
                    if (liveSnap !== undefined) return liveSnap.text;
                    const disk = await files?.read(address);
                    return disk?.ok === true ? disk.value.text : null;
                },
                nameRules: (): CanonNameRules => {
                    if (settings.status !== "resolved") return DEFAULT_NAME_RULES;
                    const s = settings.instance;
                    const defs = nameSettings.settings;
                    return {
                        aliases: s.get(defs["names.aliases"]),
                        kinds: s.get(defs["names.kinds"]),
                        skipCommon: s.get(defs["names.skipCommon"]),
                        always: s.get(defs["names.always"]),
                        never: s.get(defs["names.never"]),
                    };
                },
            };
            const locateProse = async (chapter: string, hit: ProseTermHit): Promise<void> => {
                const address = await addressOfChapter(chapter);
                if (address !== null) {
                    const done = await commands?.execute("nbook.editor.open", {
                        address,
                        mode: "preview",
                        revealHit: {rawStart: hit.rawStart, rawEnd: hit.rawEnd, matchedText: hit.matchedText, matchCase: true, glow: true},
                    });
                    if (done?.ok === true) return;
                }
                execute(CANON_OPEN_CHAPTER_COMMAND, {chapter, spot: {paragraph: hit.paragraph, offset: hit.offset, quote: hit.matchedText}});
            };
            const storage = await context.services.resolve(storageKey);
            const boundProject = await context.services.resolve(windowProjectKey);
            const diagnostics = await context.services.resolve(diagnosticsKey);
            const arrangeStrands = storage.status === "resolved" && diagnostics.status === "resolved" && boundProject.status === "resolved" && boundProject.instance.project !== null
                ? arrangeStrandsOf(arrangeStrandsStore.create(context, {storage: storage.instance, diagnostics: diagnostics.instance}))
                : memoryArrangeStrands();
            const firstChapter = storage.status === "resolved" && diagnostics.status === "resolved"
                ? firstChapterOf(firstChapterStore.create(context, {storage: storage.instance, diagnostics: diagnostics.instance}))
                : memoryFirstChapter();
            const arrangeIsland = createArrangeIsland({
                hosted: () => stateText(WORKBENCH_MODE_STATE) === "scene" && stateText(WORKBENCH_ACTIVE_SCENE_STATE) === ARRANGE_SCENE_ID,
                visible: () => stateText(SCENE_AUX_VIEW_STATE) === CHAPTER_CHEAT_VIEW,
                toggle: () => execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW}),
            });
            const causalHub = createCausalHub({
                hosted: () => stateText(WORKBENCH_MODE_STATE) === "scene" && stateText(WORKBENCH_ACTIVE_SCENE_STATE) === CAUSAL_SCENE_ID,
            });
            /** 打开一张总览：在因果景里是换到主画布的那个页签（主画布不在前面时先回到它），别处照常打开单独的页。 */
            const openTable = async (tab: CausalHubTab, page: string): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                return commands.execute(OPEN_PAGE_COMMAND, {id: causalHub.show(tab) ? CAUSAL_NET_PAGE : page});
            };
            /** 两块并排（两张画布，或稿面与编排）时，窗口窄于这个宽度右岛就收起：再挤，画布露不出两列章，稿面也没有一行该有的宽。 */
            const makeRoomForDual = async (): Promise<void> => {
                const viewId = stateText(SCENE_AUX_VIEW_STATE);
                if (viewId !== "" && (globalThis as {readonly innerWidth?: number}).innerWidth! < DUAL_VIEW_ISLAND_MIN_WIDTH) await commands?.execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId});
            };
            /** “本章剧情”视图实例（场景模式的右岛或浮窗，或老用户留在右栏的视图）与编辑区分屏页的可见态。 */
            const cheatContext = shallowRef<ViewContext | null>(null);
            let cheatPagesMounted = 0;
            const cheatPageMounted = shallowRef(false);
            const inSceneMode = computed(() => stateText(WORKBENCH_MODE_STATE) === "scene");
            const inIdeMode = computed(() => !inSceneMode.value);
            const hostedInSceneAux = computed(() => inSceneMode.value && (stateText(WORKBENCH_ACTIVE_SCENE_STATE) === WRITING_SCENE_ID || stateText(WORKBENCH_ACTIVE_SCENE_STATE) === ARRANGE_SCENE_ID));
            // 活动页面已经是本章剧情时即视为已打开，消除首次冷点击动态加载组件期间的一帧灰置闪烁。
            const cheatPageOpen = computed(() => cheatPageMounted.value || activePageType.value === CHAPTER_CHEAT_PAGE);
            const cheatViewVisible = computed(() => cheatContext.value?.visible.value ?? false);
            const cheatShown = computed(() => (inSceneMode.value ? (hostedInSceneAux.value && (stateText(SCENE_AUX_VIEW_STATE) === CHAPTER_CHEAT_VIEW || cheatViewVisible.value)) : (cheatPageOpen.value || cheatViewVisible.value)));
            const canToggleCheat = computed(() => arrangeIsland.hosted.value || parseBinderChapterId(activeDocument.value) !== null || (hostedInSceneAux.value && followedChapterDocument.value !== "") || cheatShown.value);
            // 网图要在前面（因果景里换到别的页签就不算），编排页挂着时才向右岛登记自己。
            const dualViewShown = computed(() => causalHub.front.value === "net" && arrangeIsland.page.value !== null);
            /** 看着正文的这一章的稿：只问有没有在等的，稿纸与“稿子”页各开各的，看到的是同一份。 */
            const draftScope = effectScope(true);
            context.signal.addEventListener("abort", () => draftScope.stop(), {once: true});
            const chapterDraft = draftScope.run(() => (inlineAi.status === "resolved" ? inlineAi.instance.chapterDraft(computed(() => followedChapterDocument.value || null)) : null)) ?? null;
            const draftGoing = computed(() => {
                const now = writing?.enabled.value === true ? chapterDraft?.value ?? null : null;
                return now !== null && (now.undecided.value || (now.state.value !== null && now.state.value.phase !== "ready"));
            });
            // 关着的时候写好了：再打开就直接到那一页。
            draftScope.run(() => watch(cheatShown, (shown) => {
                if (shown && draftGoing.value) cheatSessionOf(client).pane.value = "prose";
            }, {flush: "sync"}));
            const publishedState = bindingsOf(plotState, {
                hasPendingDrafts: computed(() => draftGoing.value),
                hasProject: computed(() => reads.connection.value !== "no-project"),
                inIdeMode,
                canToggleCheat,
                cheatShown,
                dualViewShown,
            });

            const openDualView = async (args?: {readonly beat?: string; readonly chapter?: string}): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                if (typeof args?.beat === "string" && args.beat.trim() !== "") beatsStore.requestBeatJump(args.beat);
                if (typeof args?.chapter === "string" && args.chapter.trim() !== "") beatsStore.requestChapterJump(args.chapter);
                await makeRoomForDual();
                causalHub.show("net");
                const left = await commands.execute(OPEN_PAGE_COMMAND, {id: CAUSAL_NET_PAGE});
                if (!left.ok) return left;
                return commands.execute(OPEN_PAGE_COMMAND, {id: CHAPTER_ARRANGE_PAGE, group: "side"});
            };

            const resolveFirstBeatOfChapter = async (chapterId: string): Promise<string | null> => {
                const loaded = await beatsStore.ensureLoaded();
                if (!loaded.ok) return null;
                const state = beatsStore.beatState();
                if (state === null) return null;
                const seen = chapterBeatFilter(beatsStore, reads.line.value);
                const telling = state.tellings
                    .filter((t) => t.chapterId === chapterId && seen(chapterId, t.beatId))
                    .slice()
                    .sort((a, b) => a.order - b.order)[0];
                return telling?.beatId ?? null;
            };

            const missing: CommandResult<unknown> = {ok: false, code: "unavailable", reason: "no command service in this window"};
            const openCheatInIde = async (): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                if (cheatViewVisible.value) return commands.execute(OPEN_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW});
                return commands.execute(OPEN_PAGE_COMMAND, {id: CHAPTER_CHEAT_PAGE, group: "side"});
            };
            const closeCheatInIde = async (): Promise<CommandResult<unknown>> => {
                if (commands === null) return missing;
                if (cheatPageOpen.value) {
                    const closed = await commands.execute(CLOSE_PAGE_COMMAND, {id: CHAPTER_CHEAT_PAGE});
                    if (closed.ok) await commands.execute("nbook.editor.focus", {});
                    return closed;
                }
                return commands.execute(HIDE_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW});
            };
            const commandImplementations: Record<string, CommandImplementation> = {
                [OPEN_CHAPTER_CHEAT_COMMAND]: {
                    run: async () => {
                        if (commands === null) return missing;
                        if (hostedInSceneAux.value) {
                            if (stateText(SCENE_AUX_VIEW_STATE) === CHAPTER_CHEAT_VIEW || cheatViewVisible.value) return {ok: true, value: null};
                            return commands.execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW});
                        }
                        if (inSceneMode.value) return {ok: false, code: "unavailable", reason: plotText("cheat.needOpenChapter")};
                        return openCheatInIde();
                    },
                },
                [TOGGLE_CHAPTER_CHEAT_COMMAND]: {
                    run: async () => {
                        if (commands === null) return missing;
                        if (hostedInSceneAux.value) return commands.execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW});
                        if (inSceneMode.value) return {ok: false, code: "unavailable", reason: plotText("cheat.needOpenChapter")};
                        return cheatShown.value ? closeCheatInIde() : openCheatInIde();
                    },
                },
                [TOGGLE_DUAL_VIEW_COMMAND]: {
                    run: async () => {
                        if (!dualViewShown.value) return openDualView();
                        if (commands === null) return missing;
                        // 关掉“第二块”：编排景的主画布是编排，关掉它会被场景重新打开，所以那里关网图。
                        return commands.execute(CLOSE_PAGE_COMMAND, {id: arrangeIsland.hosted.value ? CAUSAL_NET_PAGE : CHAPTER_ARRANGE_PAGE});
                    },
                },
                [OPEN_DUAL_VIEW_COMMAND]: {
                    run: async (rawArgs) => openDualView(rawArgs as {readonly beat?: string; readonly chapter?: string} | undefined),
                },
                [REVEAL_IN_ARRANGE_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const args = rawArgs as {readonly addresses?: readonly string[]; readonly chapter?: string} | undefined;
                        const chapterId = (typeof args?.chapter === "string" && args.chapter.trim() !== "" ? args.chapter : null) ?? firstBinderChapterId(args?.addresses);
                        if (chapterId === null) return {ok: false, code: "unavailable", reason: plotText("cheat.notChapterFile")};
                        beatsStore.requestChapterJump(chapterId);
                        return commands.execute(OPEN_PAGE_COMMAND, {id: CHAPTER_ARRANGE_PAGE});
                    },
                },
                [REVEAL_IN_CAUSAL_NET_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const args = rawArgs as {readonly addresses?: readonly string[]; readonly chapter?: string} | undefined;
                        const chapterId = (typeof args?.chapter === "string" && args.chapter.trim() !== "" ? args.chapter : null) ?? firstBinderChapterId(args?.addresses);
                        if (chapterId === null) return {ok: false, code: "unavailable", reason: plotText("cheat.notChapterFile")};
                        const beatId = await resolveFirstBeatOfChapter(chapterId);
                        if (beatId !== null) beatsStore.requestBeatJump(beatId);
                        causalHub.show("net");
                        return commands.execute(OPEN_PAGE_COMMAND, {id: CAUSAL_NET_PAGE});
                    },
                },
                [OPEN_CAUSAL_NET_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const args = rawArgs as {readonly beat?: string; readonly group?: string} | undefined;
                        if (typeof args?.beat === "string" && args.beat.trim() !== "") {
                            beatsStore.requestBeatJump(args.beat);
                        }
                        causalHub.show("net");
                        return commands.execute(OPEN_PAGE_COMMAND, {id: CAUSAL_NET_PAGE, ...(args?.group === undefined ? {} : {group: args.group})});
                    },
                },
                [OPEN_ARRANGE_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const args = rawArgs as {readonly chapter?: string; readonly group?: string} | undefined;
                        if (typeof args?.chapter === "string" && args.chapter.trim() !== "") {
                            beatsStore.requestChapterJump(args.chapter);
                        }
                        return commands.execute(OPEN_PAGE_COMMAND, {id: CHAPTER_ARRANGE_PAGE, ...(args?.group === undefined ? {} : {group: args.group})});
                    },
                },
                [OPEN_TIMELINE_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const beat = (rawArgs as {readonly beat?: string} | undefined)?.beat?.trim() ?? "";
                        if (beat !== "") timelineAsk.value = {beat};
                        return openTable("timeline", TIMELINE_PAGE);
                    },
                },
                [OPEN_WORLDLINES_COMMAND]: {
                    run: async (rawArgs) => {
                        if (commands === null) return missing;
                        const line = (rawArgs as {readonly line?: string} | undefined)?.line?.trim() ?? "";
                        if (line !== "") reads.setLine(line);
                        timelineAsk.value = {rail: true};
                        return openTable("timeline", TIMELINE_PAGE);
                    },
                },
                [OPEN_SECRETS_COMMAND]: {run: async () => openTable("secrets", SECRETS_PAGE)},
                [OPEN_LEDGER_COMMAND]: {run: async () => openTable("ledger", LEDGER_PAGE)},
                [OPEN_DECISIONS_COMMAND]: {
                    run: async () => {
                        if (commands === null) return missing;
                        return openCausalDecisions({
                            inArrangeScene: () => arrangeIsland.hosted.value,
                            selectCausalScene: () => commands.execute(SELECT_SCENE_COMMAND, {sceneId: CAUSAL_SCENE_ID}),
                            openTable: () => openTable("decisions", DECISIONS_PAGE),
                        });
                    },
                },
                [OPEN_GOALS_COMMAND]: {run: async () => openTable("goals", GOALS_PAGE)},
            };

            const windowClose = await context.services.resolve(windowCloseKey);
            const stopGuarding = guardCalendarDraft(calendarDraft, globalThis, windowClose.status === "resolved" ? windowClose.instance : null, () => execute(OPEN_TIMELINE_COMMAND, {}));
            if (context.signal.aborted) stopGuarding();
            else context.signal.addEventListener("abort", stopGuarding, {once: true});
            if (boundProject.status === "resolved" && boundProject.instance.project !== null && !context.signal.aborted) {
                const keep = localDraftKeep(boundProject.instance.project.id);
                const drafts = chapterDraftsOf(client, keep);
                const typingKeep = localTypingKeep(boundProject.instance.project.id);
                const typed = keepTypedWords(cheatSessionOf(client), typingKeep, () => reads.connection.value !== "no-project");
                const openPlotOf = (chapter: string): void => {
                    execute(CANON_OPEN_CHAPTER_COMMAND, {chapter});
                    if (!cheatShown.value) execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {});
                };
                const runs = await context.services.resolve(workflowRunsUiKey);
                if (runs.status === "resolved" && !context.signal.aborted) {
                    const say = (ref: Text | TextRef): string => (windowText.status === "resolved" ? windowText.instance.port.t(ref) : "");
                    // 运行列表里写它在拆哪一章；看运行的人多半是从后台任务点过来的。
                    const chapterName = (chapter: string): string | null => {
                        const found = beatsStore.beatState()?.chapters.find((item) => item.id === chapter);
                        return found === undefined ? null : found.title.trim() === "" || found.title === found.label ? found.label : `${found.label} ${found.title}`;
                    };
                    const splits = createChapterSplits({
                        project: boundProject.instance.project.id,
                        window: crypto.randomUUID(),
                        client,
                        flows: runs.instance,
                        drafts,
                        session: cheatSessionOf(client),
                        store: beatsStore,
                        nameOf: chapterName,
                        blocked: () => (reads.writeBlocked.value !== null ? say(reads.writeBlocked.value) : reads.connection.value === "online" ? null : say(plotText("cheat.offlineReadonly"))),
                        text: (key) => say(plotText(SPLIT_WORDS[key])),
                        report: (message) => {
                            if (diagnostics.status === "resolved") diagnostics.instance.record({level: "warn", event: "plot.split", message, source: {plugin: descriptor.id}});
                        },
                    });
                    provideChapterSplits(client, splits);
                    context.scope.register({kind: "plot-chapter-splits", label: `${descriptor.id} chapter splits`, value: splits, release: (value) => value.dispose()});
                    const project = boundProject.instance.project.id;
                    const Artifact = defineAsyncComponent(async () => (await import("./components/beats/SplitRunArtifact.vue")).default);
                    const Open = defineAsyncComponent(async () => (await import("./components/beats/SplitRunOpen.vue")).default);
                    const handleProp = {handle: {type: Object as PropType<WorkflowRunHandle>, required: true}} as const;
                    const withdraw = runs.instance.contribute([SPLIT_FLOW], {
                        describeRun: (run) => {
                            const chapter = chapterOfSplit(run);
                            const name = chapter === null ? null : chapterName(chapter);
                            return name === null ? null : {scope: name};
                        },
                        stageLabels: {read: plotText("cheat.split.stageRead"), split: plotText("cheat.split.stageSplit"), check: plotText("cheat.split.stageCheck")},
                        artifact: defineComponent({name: "PlotSplitArtifact", props: handleProp, setup: (own) => () => h(Artifact, {
                            handle: own.handle,
                            chapterName,
                            read: async (run: string) => {
                                const read = await client.split!("lines", {project, run});
                                return read.ok ? read.value : null;
                            },
                        })}),
                        // 拆好了等着写、没拆成要改粗纲，都是去那一章。
                        actions: defineComponent({name: "PlotSplitActions", props: handleProp, setup: (own) => () => h(Open, {handle: own.handle, onOpen: openPlotOf})}),
                    });
                    context.signal.addEventListener("abort", withdraw, {once: true});
                }
                const stopDraftGuard = guardDrafts(drafts, globalThis, windowClose.status === "resolved" ? windowClose.instance : null, (chapter) => {
                    cheatSessionOf(client).pane.value = "draft";
                    openPlotOf(chapter);
                });
                // 不等作者打开那一章：上次没存完的，连上就补存。
                const stopRecover = watch(() => reads.connection.value, (now) => {
                    if (now !== "online") return;
                    drafts.recover();
                    typed.recover();
                }, {immediate: true});
                context.signal.addEventListener("abort", () => {
                    stopDraftGuard();
                    stopRecover();
                    keep.close();
                    typed.stop();
                    typingKeep.close();
                }, {once: true});
            }

            const zenOn = computed(() => {
                const read = stateService?.read(ZEN_STATE);
                return read?.status === "ready" && read.value === true;
            });
            /** 场景里草稿怎么摆；场景没有声明它能单独摆、本章剧情没开着、窗口太窄时为 null。 */
            const draftPlace = computed((): DraftPlace | null => {
                const forms = stateText(SCENE_FORMS_STATE);
                const form = sceneFormOf(forms, CHAPTER_DRAFT_VIEW);
                return form === null ? null : {
                    form,
                    mainDocked: sceneFormOf(forms, CHAPTER_CHEAT_VIEW) === "island",
                    dockable: !zenOn.value,
                    returning: stateText(SCENE_RETURNING_STATE) === CHAPTER_DRAFT_VIEW,
                    arrange: (next) => execute(ARRANGE_SCENE_VIEW_COMMAND, {viewId: CHAPTER_DRAFT_VIEW, form: next}),
                };
            });
            const formOf = (viewId: string): SceneViewForm | null => sceneFormOf(stateText(SCENE_FORMS_STATE), viewId);
            const cardPlaces: CardPlaces = {
                get available() {
                    return PLOT_CARDS.some((card) => formOf(PLOT_CARD_VIEWS[card]) !== null);
                },
                floating: (card) => formOf(card === "draft" ? CHAPTER_DRAFT_VIEW : PLOT_CARD_VIEWS[card]) === "float",
                get returning() {
                    const viewId = stateText(SCENE_RETURNING_STATE);
                    if (viewId === CHAPTER_DRAFT_VIEW) return "draft";
                    return PLOT_CARDS.find((card) => PLOT_CARD_VIEWS[card] === viewId) ?? null;
                },
                set: (card, floating) => execute(ARRANGE_SCENE_VIEW_COMMAND, {viewId: PLOT_CARD_VIEWS[card], form: floating ? "float" : "stacked"}),
                stackAll: () => execute(STACK_SCENE_VIEWS_COMMAND, {}),
                showPanel: () => {
                    if (stateText(SCENE_AUX_VIEW_STATE) !== CHAPTER_CHEAT_VIEW) execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId: CHAPTER_CHEAT_VIEW});
                },
            };
            const openArrange = (chapter?: string): void => execute(OPEN_ARRANGE_COMMAND, chapter ? {chapter} : {});
            /** 稿面旁边打开一张剧情页面：稿面没开着时没有可以并排的，写作景会整页换走，所以先把这一章打开。 */
            const openBeside = async (command: string, args: Readonly<Record<string, string>>, chapterId?: string): Promise<void> => {
                await makeRoomForDual();
                if (chapterId) await commands?.execute(CANON_OPEN_CHAPTER_COMMAND, {chapter: chapterId});
                execute(command, {group: "side", ...args});
            };
            /** 面板与单独摆着的几张卡用同一套：它们看同一份，先挂上的那个建。 */
            const actions = {
                reads,
                client,
                beatsStore,
                activeDocument,
                visibleChapters,
                onOpenCausalNet: (beatId: string) => void openBeside(OPEN_CAUSAL_NET_COMMAND, {beat: beatId}),
                onOpenArrange: (chapterId: string) => openArrange(chapterId),
                onOpenArrangeSplit: (chapterId?: string) => openBeside(OPEN_ARRANGE_COMMAND, chapterId ? {chapter: chapterId} : {}, chapterId),
                onOpenChapter: (chapter: string, spot?: ProseSpot) => execute(CANON_OPEN_CHAPTER_COMMAND, {chapter, ...(spot === undefined ? {} : {spot})}),
                onOpenEntry: (id: string) => execute(OPEN_ENTRY_COMMAND, {id}),
                onNewEntry: newEntry,
                onLocateProse: (chapter: string, hit: ProseTermHit) => void locateProse(chapter, hit),
                canonSource,
                onOpenLedger: () => execute(OPEN_LEDGER_COMMAND, {}),
                onOpenDecisions: () => execute(OPEN_DECISIONS_COMMAND, {}),
                onOpenSecrets: () => execute(OPEN_SECRETS_COMMAND, {}),
                onOpenModels: openModels,
            };
            const splitPlace: SplitPlace = {
                choices: () => {
                    if (settings.status !== "resolved") return {extra: ""};
                    const {"split.extra": extra} = splitSettings.settings;
                    return {extra: settings.instance.get(extra)};
                },
                open: openSplitSettings,
                openRole: openPlotRole,
            };
            const chapterCheatView: ViewImplementation & ViewHeadOptIn = {
                [VIEW_HEAD]: "start",
                load: async () => {
                    const [{default: View}, {default: Island}] = await Promise.all([import("./components/beats/ChapterCheatView.vue"), import("./components/beats/ArrangeIsland.vue")]);
                    return defineComponent({
                        name: "ChapterCheatViewHost",
                        inheritAttrs: false,
                        props: {context: {type: Object as PropType<ViewContext>, required: true}},
                        setup(props) {
                            provide(SPLIT_PLACE, splitPlace);
                            cheatContext.value = props.context;
                            onScopeDispose(() => {
                                // 新一代实例可能已经先挂上了：只清掉自己交的那一份。
                                if (cheatContext.value === props.context) cheatContext.value = null;
                            });
                            return () => {
                                const headSlots = viewHeadOf(props.context)?.slots.value ?? null;
                                if (!arrangeIsland.hosted.value) return h(View, {headSlots, draftPlace: draftPlace.value, places: cardPlaces, firstChapter, writing, onOpenSplitSettings: openSplitSettings, ...actions});
                                // 编排景：这个视图的位置是三页签的右岛，“本章剧情”是其中一页，跟着编排页当前的章。
                                const page = arrangeIsland.page.value;
                                return h(Island, {island: arrangeIsland, headSlots}, () => h(View, {
                                    ...actions,
                                    visibleChapters: undefined,
                                    onOpenSplitSettings: openSplitSettings,
                                    firstChapter,
                                    writing,
                                    follow: () => page?.chapter() ?? null,
                                    onOpenChapter: (chapter: string) => page?.goChapter(chapter),
                                    // 编排景里“在编排里看”就是换到那一章。
                                    onOpenArrange: (chapterId: string) => page?.goChapter(chapterId),
                                }));
                            };
                        },
                    });
                },
            };

            const chapterDraftView: ViewImplementation & ViewHeadOptIn & ViewOwnHeadOptIn & ViewSurfaceOptIn = {
                [VIEW_HEAD]: "start",
                [VIEW_OWN_HEAD]: {band: PLOT_CARD_BAND},
                [VIEW_SURFACE]: "paper",
                load: async () => {
                    const {default: View} = await import("./components/beats/ChapterDraftView.vue");
                    return defineComponent({
                        name: "ChapterDraftViewHost",
                        inheritAttrs: false,
                        props: {context: {type: Object as PropType<ViewContext>, required: true}},
                        setup(props) {
                            provide(SPLIT_PLACE, splitPlace);
                            return () => h(View, {
                                reads,
                                client,
                                beatsStore,
                                activeDocument,
                                visibleChapters,
                                place: draftPlace.value,
                                headSlots: viewHeadOf(props.context)?.slots.value ?? null,
                                ownHead: viewHeadOf(props.context)?.ownHead.value ?? false,
                                onOpenEntry: (id: string) => execute(OPEN_ENTRY_COMMAND, {id}),
                                onOpenModels: openModels,
                            });
                        },
                    });
                },
            };

            const plotCardView = (card: PlotCard): ViewImplementation & ViewHeadOptIn & ViewOwnHeadOptIn & ViewSurfaceOptIn => ({
                [VIEW_HEAD]: "start",
                [VIEW_OWN_HEAD]: {band: PLOT_CARD_BAND},
                [VIEW_SURFACE]: "paper",
                load: async () => {
                    const {default: View} = await import("./components/beats/ChapterCardView.vue");
                    return defineComponent({
                        name: "ChapterCardViewHost",
                        inheritAttrs: false,
                        props: {context: {type: Object as PropType<ViewContext>, required: true}},
                        setup(props) {
                            provide(SPLIT_PLACE, splitPlace);
                            const head = viewHeadOf(props.context);
                            const onFit = (height: number): void => {
                                if (head?.fit !== undefined) head.fit.value = height;
                            };
                            return () => h(View, {card, places: cardPlaces, firstChapter, onFit, ...actions});
                        },
                    });
                },
            });

            /** “剧情”分节实例的上下文，做法同 `cheatContext`。 */
            const navContext = shallowRef<ViewContext | null>(null);
            const audit = createAuditStats({
                reads,
                client,
                counting: () => stateText(WORKBENCH_MODE_STATE) !== "scene" || stateText(WORKBENCH_ACTIVE_SCENE_STATE) === CAUSAL_SCENE_ID,
                visible: () => navContext.value?.visible.value ?? false,
                signal: context.signal,
            });
            const arrange = computed(() => {
                const snapshot = beatsStore.snapshot.value;
                return snapshot === null ? null : arrangeSketch(snapshot.chapters, digestSource.digests());
            });
            const plotNavView: ViewImplementation & ViewHeadOptIn & ViewCollapsedHeadOptIn = {
                [VIEW_HEAD]: "start",
                [VIEW_HEAD_COLLAPSED]: true,
                // 收起、没加载时照样读：标题后的计数与活动栏“故事”入口的计数都是它。
                badge: () => audit.pending.value,
                load: async () => {
                    const {default: View} = await import("./components/PlotNavView.vue");
                    return defineComponent({
                        name: "PlotNavViewHost",
                        inheritAttrs: false,
                        props: {context: {type: Object as PropType<ViewContext>, required: true}},
                        setup(props) {
                            navContext.value = props.context;
                            onScopeDispose(() => {
                                if (navContext.value === props.context) navContext.value = null;
                            });
                            const head = viewHeadOf(props.context);
                            // 章节编排的小图要读全书的拍：看得见时才读，收着时不读。
                            watch(() => props.context.visible.value && reads.connection.value !== "no-project", (now) => {
                                if (now) digestSource.want();
                            }, {immediate: true});
                            return () => h(View, {
                                stats: audit.stats.value,
                                arrange: arrange.value,
                                collapsed: head?.collapsed?.value === true,
                                headSlots: head?.slots.value ?? null,
                                bound: reads.connection.value !== "no-project",
                                activePage: stateText(EDITOR_ACTIVE_PAGE_TYPE_KEY),
                                onOpen: (command: string) => execute(command, {}),
                                onOpenAside: (page: string) => execute(OPEN_PAGE_COMMAND, {id: page, group: "side"}),
                            });
                        },
                    });
                },
            };

            /** IDE 模式下编辑区向右分屏打开的“本章剧情”页面：跟随当前或最近打开的活页夹章节正文，可自由拖宽窄、关闭或拖到别处。 */
            const chapterCheatPage: EditorPageImplementation<Record<string, unknown>> = {
                load: async () => {
                    const {default: View} = await import("./components/beats/ChapterCheatView.vue");
                    return defineComponent({
                        name: "ChapterCheatPageHost",
                        inheritAttrs: false,
                        props: {context: {type: Object as PropType<EditorPageContext<Record<string, unknown>>>, required: true}},
                        setup(props) {
                            provide(SPLIT_PLACE, splitPlace);
                            cheatPagesMounted += 1;
                            cheatPageMounted.value = true;
                            onScopeDispose(() => {
                                cheatPagesMounted = Math.max(0, cheatPagesMounted - 1);
                                cheatPageMounted.value = cheatPagesMounted > 0;
                            });
                            const openArrange = (chapter?: string): void => execute(OPEN_ARRANGE_COMMAND, chapter ? {chapter} : {});
                            const openBeside = async (command: string, args: Readonly<Record<string, string>>, chapterId?: string): Promise<void> => {
                                if (chapterId) await commands?.execute(CANON_OPEN_CHAPTER_COMMAND, {chapter: chapterId});
                                execute(command, {group: "side", ...args});
                            };
                            return () => h(View, {
                                reads,
                                client,
                                beatsStore,
                                activeDocument: followedChapterDocument,
                                visibleChapters,
                                initialState: props.context.state,
                                firstChapter,
                                onOpenCausalNet: (beatId: string) => void openBeside(OPEN_CAUSAL_NET_COMMAND, {beat: beatId}),
                                onOpenArrange: (chapterId: string) => openArrange(chapterId),
                                onOpenArrangeSplit: (chapterId?: string) => void openBeside(OPEN_ARRANGE_COMMAND, chapterId ? {chapter: chapterId} : {}, chapterId),
                                onOpenChapter: (chapter: string, spot?: ProseSpot) => execute(CANON_OPEN_CHAPTER_COMMAND, {chapter, ...(spot === undefined ? {} : {spot})}),
                                onOpenEntry: (id: string) => execute(OPEN_ENTRY_COMMAND, {id}),
                                onNewEntry: newEntry,
                                onLocateProse: (chapter: string, hit: ProseTermHit) => void locateProse(chapter, hit),
                                canonSource,
                                onOpenLedger: () => execute(OPEN_LEDGER_COMMAND, {}),
                                onOpenDecisions: () => execute(OPEN_DECISIONS_COMMAND, {}),
                                onOpenSecrets: () => execute(OPEN_SECRETS_COMMAND, {}),
                                onOpenModels: openModels,
                                onOpenSplitSettings: openSplitSettings,
                            });
                        },
                    });
                },
                initialState: () => ({}),
            };

            const splitModels = createSplitModels(context.remote.use(modelsSettingsContract));
            context.signal.addEventListener("abort", () => splitModels.dispose(), {once: true});
            /** “拆节拍”设置的那一页：没有设置服务的测试场地没有设置窗口，也就没有这一页。 */
            const splitSettingsPage = settingsPage(() => import("./components/settings/SplitSettingsPage.vue"), () => ({settings: settings.status === "resolved" ? settings.instance : null, models: splitModels, openRole: openPlotRole}));
            return {
                contributions: {
                    [SETTINGS_PAGES_POINT]: {[SPLIT_SECTION]: splitSettingsPage},
                    [EDITOR_PAGES_POINT]: {
                        [CHAPTER_CHEAT_PAGE]: chapterCheatPage,
                        [CAUSAL_NET_PAGE]: tablePage<CausalNetPageState>("causalNet", () => import("./components/beats/CausalHubPage.vue"), () => ({worldId: "", direction: "auto"}), {
                            reads,
                            client,
                            hub: causalHub,
                            timeline: {jumps: timelineJumps, activeDocument: lastDocument, ask: timelineAsk, calendar: calendarDraft},
                            open,
                            beatsStore,
                            openArrange: (chapterId?: string) => execute(OPEN_ARRANGE_COMMAND, chapterId ? {chapter: chapterId} : {}),
                            newEntry,
                            decisionsStats: () => audit.stats.value.decisions,
                            // 时间轴只有在因果景里才是这一页的页签
                        }, () => causalHub.hosted.value && calendarDraft.draft !== null),
                        [CHAPTER_ARRANGE_PAGE]: tablePage<ChapterArrangePageState>("arrange", () => import("./components/beats/ChapterArrangePage.vue"), () => ({direction: "auto", layout: "single", sideOpen: null, rhythm: false, strands: true, strandScale: "coaxial"}), {
                            reads,
                            client,
                            beatsStore,
                            island: arrangeIsland,
                            chapterWords,
                            strands: arrangeStrands,
                            openEntry: open,
                            openChapter: (chapter: string) => execute(CANON_OPEN_CHAPTER_COMMAND, {chapter}),
                        }),
                        [TIMELINE_PAGE]: tablePage<TimelinePageState>("timeline", () => import("./components/timeline/TimelinePage.vue"), newTimelineState, {reads, client, beatsStore, jumps: timelineJumps, activeDocument: lastDocument, ask: timelineAsk, calendar: calendarDraft}, () => calendarDraft.draft !== null),
                        [SECRETS_PAGE]: tablePage<SecretsPageState>("secrets", () => import("./components/SecretsPage.vue"), newSecretsState, {reads, client, open, newEntry}),
                        [LEDGER_PAGE]: tablePage<LedgerPageState>("ledger", () => import("./components/LedgerPage.vue"), newLedgerState, {
                            reads,
                            client,
                            open,
                            openChapter: (chapter: string) => execute(OPEN_ARRANGE_COMMAND, {chapter}),
                        }),
                        [DECISIONS_PAGE]: tablePage<DecisionsPageState>("decisions", () => import("./components/DecisionsPage.vue"), newDecisionsState, {reads, client, open}),
                        [GOALS_PAGE]: tablePage<GoalsPageState>("goals", () => import("./components/GoalsPage.vue"), newGoalsState, {reads, client, open}),
                    },
                    [MARKDOWN_ANNOTATIONS_POINT]: {[knowingMarks.id]: chapterNotes.knowing, [foreshadowMarks.id]: chapterNotes.foreshadow},
                    [WORKBENCH_VIEWS_POINT]: {[PLOT_NAV_VIEW]: plotNavView, [CHAPTER_CHEAT_VIEW]: chapterCheatView, [CHAPTER_DRAFT_VIEW]: chapterDraftView, ...Object.fromEntries(PLOT_CARDS.map((card) => [PLOT_CARD_VIEWS[card], plotCardView(card)]))},
                    [PUBLIC_STATE_POINT]: Object.fromEntries(publishedState.bindings),
                    [EDITOR_TITLE_POINT]: menuImplementations(EDITOR_TITLE_ITEMS),
                    [EXPLORER_CONTEXT_POINT]: menuImplementations(EXPLORER_CONTEXT_ITEMS),
                    [COMMANDS_POINT]: commandImplementations,
                    [CANON_TAG_VIEWS_POINT]: {
                        [VIEW_TAG_IDS.knowing]: boardView(() => import("./components/KnowingView.vue"), reads, client),
                        [VIEW_TAG_IDS.point]: boardView(() => import("./components/PointView.vue"), reads, client),
                    },
                    [CANON_ENTRY_TABS_POINT]: {
                        [GOALS_TAB]: entryTab(() => import("./components/CharacterGoalsTab.vue"), reads, client, {openAllGoals: () => execute(OPEN_GOALS_COMMAND, {})}),
                        [EXPERIENCE_TAB]: entryTab(() => import("./components/ExperienceTab.vue"), reads, client),
                    },
                },
            };
        },
    })],
};
