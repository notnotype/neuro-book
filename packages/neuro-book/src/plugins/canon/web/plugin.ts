/**
 * `nbook.canon` 的浏览器入口：不存世界，按调用方提供世界客户端，以调用方的身份经远程服务转给本窗口绑定的项目实例
 * （docs/specs/canon/project.md 输出 1）。没有绑定项目的窗口调用得到 `no-project`。
 *
 * 作者界面（docs/specs/canon/author-ui.md）也在这里：侧栏视图“设定”、底部面板的“待处理”与“改动记录”、条目页、回执页、变更详情页、
 * 内置模块的视图标签（`canon.tag-views`，模块分页按版式画它们）、状态栏的“待处理 N”与公开状态
 * `nbook.canon/hasPending`、命令，以及挂还原对话框的页面浮层。界面用本入口自己的身份建一份读取层（`world.ts`）：状态栏条数要
 * 一直读“待处理”一组，所以窗口绑定了项目时启动就建（就订阅世界），窗口停止时释放。视图、页面与命令的实现要在启动时交出，所以
 * 入口在启动时激活。保存后的提示与还原的对话框在窗口里各一份，几种页面共用。
 */

import {BUILTIN_DIALECT_TABLE} from "@notnotype/nb-markdown-core";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry, provideService, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {computed, defineComponent, h, inject, shallowRef, watch} from "vue";
import type {ComponentDeclaration} from "@notnotype/nb-canon";

import {COMMANDS_POINT, commandServiceKey, currentKeyPlatform, formatKeybinding} from "nbook/plugins/commands/shared/contracts";
import type {CommandResult} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_ACTIVE_DOCUMENT_KEY, EDITOR_ACTIVE_PAGE_TYPE_KEY, editorComponentsKey, editorFileTitlesKey, editorTypingKey, EDITOR_LANGUAGES_POINT, EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import {filesKey, formatResource} from "nbook/plugins/files/shared/contracts";
import {EXPORT_BOOK_COMMAND} from "nbook/plugins/export/shared/contracts";
import {OPEN_VERSIONS_COMMAND} from "nbook/plugins/history/shared/contracts";
import {SEARCH_OPEN_COMMAND} from "nbook/plugins/search/shared/contracts";
import {IMAGE_FOLDER_DEFAULT, imageFolderSetting} from "nbook/plugins/editor/shared/contracts";
import {MARKDOWN_ANNOTATIONS_POINT, turnOffAnnotation, turnOnAnnotation} from "nbook/plugins/markdown/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import type {SettingDefinition} from "nbook/shared/settings";
import type {EditorPageDeclaration, EditorTypingHold} from "nbook/plugins/editor/shared/contracts";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import {STATS_HAS_TODAY_STATE, STATS_TODAY_ADDED_STATE} from "nbook/plugins/stats/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {notificationsKey, quickPickKey, VIEW_HEAD, WORKBENCH_MODE_STATE, WORKBENCH_OVERLAYS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_TITLEBAR_ITEMS_POINT, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ItemDeclaration, OverlayDeclaration, ViewHeadOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {WrittenViewDeclaration} from "nbook/plugins/workbench/shared/views";
import type {ItemImplementation, ViewImplementation, WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";

import {descriptor} from "../plugin";
import {FACT_SHAPES} from "./components/groups/facts-shapes";
import {CANON_TAG_VIEWS_POINT, FIELDS_TAG, HELD_ITEMS_TAG, INVENTORY_TAG, ITEM_FACTS_TAG, ITEMS_HERE_TAG, LOOK_FACTS_TAG, MEMBERS_TAG, ORG_FACTS_TAG, PEOPLE_HERE_TAG, PANEL_BOARD_TAG, PERSON_FACTS_TAG, PIPS_TAG, PLACE_FACTS_TAG, RELATIONS_TAG, SKILLS_TAG, SPECIES_FACTS_TAG, STAT_BAR_TAG, tagViewsPoint, TERRITORY_TAG, WARDROBE_TAG} from "../shared/tags";
import type {TagViewDeclaration} from "../shared/tags";
import {CANON_ENTRY_TABS_POINT, entryTabsPoint} from "../shared/entry-tabs";
import {CANON_ENTRY_KINDS_POINT, entryKindsPoint, hiddenEntryKinds, mergeEntryKinds} from "../shared/entry-kinds";
import {nameMarks, nameSettings} from "../shared/name-marks";
import {createCanonImages} from "./images";
import type {EntryKindDeclaration} from "../shared/entry-kinds";
import type {EntryTabDeclaration} from "../shared/entry-tabs";
import {CANON_COMPONENTS_POINT, componentsPoint} from "../shared/components";
import {CANON_CHAPTERS_VIEW_ID, STORY_VIEW_CONTAINER, canonClientKey, chapterDigestsKey, chapterEditsKey, canonReadsKey, canonWorldContract, chapterWordCountsKey, entryCautionsKey, entryForeshadowsKey} from "../shared/contracts";
import type {CanonClient, ChapterBeat, ChapterWordCount} from "../shared/contracts";
import {canonText} from "../shared/text";
import {createCanonClient} from "./client";
import {chapterFileName, freeOrdinalName} from "../shared/binder-files";
import {binderAddress, listBinder} from "./binder-listing";
import {createChangePage} from "./change-page";
import {CANON_COMMAND_DECLARATIONS, canonCommands, CHANGE_PAGE, EDITOR_OPEN_COMMAND, ENTRY_PAGE, GALLERY_PAGE, NEW_ENTRY_COMMAND, OPEN_CHANGE_COMMAND, OPEN_ENTRY_COMMAND, OPEN_RECEIPT_COMMAND, PENDING_VIEW, PICK_LINE_COMMAND, RECEIPT_PAGE, REVISIONS_VIEW, SHOW_PENDING_COMMAND, SHOW_REVISIONS_COMMAND, UNPIN_LINE_COMMAND} from "./commands";
import {createChapterStep} from "./chapter-step";
import {MODULE_CONTEXT_KEY} from "./component-views";
import {ContributionViews} from "./contribution-views";
import {createTagKit, TAG_VIEW_PROPS, TagViewRegistry} from "./tag-kit";
import type {TagViewImplementation} from "./tag-kit";
import {useCanonText} from "./text";
import type {ComponentViewContext} from "./component-views";
import {createCalendarWorld} from "./calendar-world";
import {createChapterDigests} from "./chapter-digests";
import {createChapterEdits} from "./chapter-edits";
import {createChapterWords} from "./chapter-words";
import type {ChapterWords} from "./chapter-words";
import {createChapterFileTitles} from "./chapter-file-titles";
import {beatRange} from "./beat-spot";
import {chaptersViewState, createChaptersViewHost} from "./chapters-view";
import type {ChaptersTools} from "./components/chapters/chapters-options";
import {createEntriesViewHost, entriesViewState, startNewEntry} from "./entries-view";
import {createEntryCautions} from "./entry-cautions";
import {createEntryForeshadows} from "./entry-foreshadows";
import {createGalleryPage} from "./gallery-page";
import {componentIcon} from "./components/entry-page/entry-tabs";
import {ENTRY_LANGUAGE, ENTRY_LANGUAGE_DECLARATION, entryLanguageDefinition} from "./entry-language";
import {createEntryPage, ENTRY_PAGE_ICON, originsFetcher} from "./entry-page";
import {createLayoutDrafts} from "./layout-drafts";
import {writeBlocked} from "./writable";
import {createTextDrafts} from "./text-drafts";
import {createNotices} from "./notices";
import {createPendingCount} from "./pending-count";
import {createPendingView, pendingViewState, pickFirstPending} from "./pending-view";
import {createReceiptPage} from "./receipt-page";
import {createCanonReads} from "./reads-service";
import {createRevertRequests} from "./revert";
import {createRevisionsView, revisionsViewState} from "./revisions-view";
import {createWindowLine} from "./window-line";
import {createNameProvider} from "./names/name-provider";
import {canonBookPageEntry, canonSettingsEntry} from "./settings-entry";
import {canonToolCardsEntry} from "./tool-cards";
import type {WindowLine} from "./window-line";
import {createCanonWorld} from "./world";
import type {CanonWorld} from "./world";

export const ENTRIES_VIEW_ID = "nbook.canon.entries";
/** 侧栏“章节”：写小说的人看的目录（卷与章、字数），取代文件树放在写作景的左栏。 */
export const CHAPTERS_VIEW_ID = CANON_CHAPTERS_VIEW_ID;
/** 底部面板的待处理、改动记录视图（author-ui.md 输出 23、24）；回执页的面包屑指着改动记录。 */
export const PENDING_VIEW_ID = PENDING_VIEW;
export const REVISIONS_VIEW_ID = REVISIONS_VIEW;
/** 状态栏的“待处理 N”（输出 25）。 */
export const PENDING_COUNT_ITEM = "nbook.canon.pending-count";
/** 状态栏的“故事线：……”（输出 34）。 */
export const LINE_ITEM = "nbook.canon.line";
/** 标题栏的“在看「线名」”：点了做的事与状态栏那一条不同，id 不能相同（外壳按 id 找条目的命令）。 */
export const PINNED_LINE_ITEM = "nbook.canon.pinned-line";
/** 选线时“跟着当前章”那一项的 id；线的项是 `line:<线 id>`，不会与它撞。 */
const FOLLOW_ITEM = "follow";
/** 挂还原对话框的页面浮层。 */
const REVERT_OVERLAY = "nbook.canon.revert";
const REVERT_OVERLAY_DECLARATION: OverlayDeclaration = {};

/** author-ui.md 输出 1：容器“故事”的下节，排在“剧情”（`nbook.plot.nav`，0）之后、分得高一些。标题由约定键补（`views.<id>.title`）。 */
const ENTRIES_VIEW: WrittenViewDeclaration = {icon: "i-lucide-book-open", container: STORY_VIEW_CONTAINER, location: "sidebar", order: 10, weight: 8, collapsed: false, layout: "fill"};
/** 侧栏“章节”视图：自己一个入口，排在“项目”（0）与“故事”（10）之后。标题由约定键补（`views.chapters.title`）。 */
/** 工作台的命令与公开状态：浮动、最大化与此刻是不是最大化着。 */
const VIEW_FLOAT_COMMAND = "nbook.view.float";
const TOGGLE_PANEL_MAXIMIZED_COMMAND = "nbook.view.toggle-panel-maximized";
const WORKBENCH_MAXIMIZED_STATE = "nbook.workbench/maximized";

const CHAPTERS_VIEW: WrittenViewDeclaration = {icon: "i-lucide-list-tree", location: "sidebar", order: 20, layout: "fill"};
/**
 * 底部面板的两个视图（author-ui.md 输出 33）：不写容器，各是一个隐式容器，入口条上各是一个入口；不因它们让底部面板默认显示，
 * 经状态栏条目、入口条、命令与回执页的面包屑打开（workbench/views.md 输出 18）。`order` 排在后台任务（10）与通知（20）前面，
 * 两个挨着。
 */
const PENDING_VIEW_DECLARATION: WrittenViewDeclaration = {icon: "i-lucide-circle-alert", location: "panel", order: 5, layout: "fill", revealRegion: false};
const REVISIONS_VIEW_DECLARATION: WrittenViewDeclaration = {icon: "i-lucide-history", location: "panel", order: 6, layout: "fill", revealRegion: false};

/** 公开状态 `nbook.canon/hasPending`：状态栏条目的 `when`（输出 25）。 */
export const canonState = definePublicState("nbook.canon", {
    hasPending: {type: "boolean", unready: false, reason: canonText("state.hasPending.reason")},
    /** 窗口在看的线（输出 34）：空串是跟着当前章。 */
    line: {type: "string", unready: ""},
    lineReady: {type: "boolean", unready: false, reason: canonText("state.lineReady.reason")},
    /** 开着的这一章在目录里前后还有没有章：上一章、下一章的 `when`。 */
    hasPreviousChapter: {type: "boolean", unready: false, reason: canonText("state.hasPreviousChapter.reason")},
    hasNextChapter: {type: "boolean", unready: false, reason: canonText("state.hasNextChapter.reason")},
    /** 作者把窗口固定在主线以外的一条线上：标题栏的条目据此出现。 */
    linePinned: {type: "boolean", unready: false, reason: canonText("state.linePinned.reason")},
    /** 待处理的条数：场景动作的计数读它。 */
    pendingCount: {type: "number", unready: 0},
    /** 底部面板可见且当前活动视图为 `nbook.canon.pending`：设定景“待处理”按钮的按下态读它。 */
    pendingActive: {type: "boolean", unready: false},
});
/** 状态栏左侧；标题由约定键补（`statusItems.pending-count.title`）。 */
const PENDING_COUNT_DECLARATION: Written<ItemDeclaration, "title"> = {alignment: "left", order: 10, priority: 40, command: {id: SHOW_PENDING_COMMAND}, when: {requires: [canonState.key("hasPending")]}};
/** 状态栏右侧；标题由约定键补（`statusItems.line.title`）。线表读到以后才显示。 */
const LINE_DECLARATION: Written<ItemDeclaration, "title"> = {alignment: "right", order: 50, priority: 30, command: {id: PICK_LINE_COMMAND}, when: {requires: [canonState.key("lineReady")]}};

/** 场景顶栏书名右边的条目：平时不占位，固定看着主线以外的一条线时才写出线名，点它就不再固定；标题由约定键补（`titlebarItems.pinned-line.title`）。 */
const LINE_CAPSULE_DECLARATION: Written<ItemDeclaration, "title"> = {alignment: "left", order: 10, priority: 50, command: {id: UNPIN_LINE_COMMAND}, when: {requires: [canonState.key("linePinned")]}, dismisses: true};

/** 状态栏上的“故事线：……”（输出 34）：只有主线时说主线；有几条线时跟着当前章就说跟着当前章，选了线说线名。 */
function lineItemText(line: WindowLine) {
    const options = line.options.value;
    const chosen = options.find((option) => option.id === line.line.value);
    if (options.length <= 1 || chosen?.name === null) return canonText("statusItems.line.main");
    if (chosen === undefined) return canonText("statusItems.line.follow");
    return canonText("statusItems.line.named", {name: chosen.name});
}

/** 条目页：每个条目一个标签，刷新后恢复（author-ui.md 的“输入与前置条件”）。标题由约定键补（`editorPages.entry.title`）。 */
const ENTRY_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: ENTRY_PAGE_ICON, instances: true, restore: true};
/** 回执页：每次修订一个标签，刷新后恢复。标题由约定键补（`editorPages.receipt.title`）。 */
const RECEIPT_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-receipt-text", instances: true, restore: true};
/** 图鉴墙：一份，设定景里总是开着（场景的首页）；别处经设定左栏底部的入口打开。标题由约定键补（`editorPages.gallery.title`）。 */
const GALLERY_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-layout-grid", restore: true};
/** 变更详情页：每条剧情变更一个标签，刷新后恢复。标题由约定键补（`editorPages.change.title`）。 */
const CHANGE_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-milestone", instances: true, restore: true};


/** 内置标签的界面声明：标题由约定键补（`tagViews.<名>.title`），属性名取 `tagViews.<名>.attributes.<属性>`。 */
function builtinTagView(name: string, attributes: readonly string[]): TagViewDeclaration {
    return {attributes: Object.fromEntries(attributes.map((attribute) => [attribute, {label: {kind: "text", key: `tagViews.${name}.attributes.${attribute}`}}]))};
}

/**
 * 把一个收 `{context}` 的绑定层组件（人物、形象、数值的界面）交成视图标签的界面（tags.md 的视图标签）：从 `TagViewProps` 取宿主给的
 * 入口交给它；没有入口（编辑器里的小块、条目上没有这个模块）时不画。`extra` 是固定给它的别的属性。
 */
function moduleTagView(load: () => Promise<{default: unknown}>, extra: Record<string, unknown> = {}): TagViewImplementation {
    return {
        load: async () => {
            const component = (await load()).default as Parameters<typeof h>[0];
            return defineComponent({
                props: TAG_VIEW_PROPS,
                setup: (props) => () => (props.context === undefined ? null : h(component, {context: props.context as ComponentViewContext, ...extra})),
            });
        },
    };
}

/**
 * 通用字段表 `<Fields module="…" />` 的界面：按属性里的命名空间经条目页注入的 `MODULE_CONTEXT_KEY` 取那个模块的入口（它自己的分页里可写，
 * 别处只读），画通用字段表；没有这个模块时写一句。不走视图标签按类型的绑定，这个能力只给 canon 自己的组件。
 */
const fieldsTagView: TagViewImplementation = {
    load: async () => {
        const FieldsDataView = (await import("./components/groups/FieldsDataView.vue")).default;
        return defineComponent({
            props: TAG_VIEW_PROPS,
            setup: (props) => {
                const contextOf = inject(MODULE_CONTEXT_KEY, null);
                const text = useCanonText();
                return () => {
                    const namespace = (props.attributes as Readonly<Record<string, string>>).module ?? "";
                    const context = contextOf?.(namespace) ?? null;
                    return context === null ? h("p", {class: "text-[length:var(--text-sm)] text-[var(--text-muted)]"}, text("value.noModule", {title: namespace})) : h(FieldsDataView, {key: namespace, context});
                };
            },
        });
    },
};

export const canonBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    // 贡献点在每个有本插件的实例里都定义：内置类型是顶层声明，各实例都登记它们（plugin-manifest.md 输出 11）。
    contributionPoints: [componentsPoint, entryTabsPoint, entryKindsPoint, tagViewsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        // 命令服务可选：只装世界客户端的窗口（测试场地、别的插件的测试）没有工作台，也没有命令。
        // 通知可选：没有工作台的窗口里保存后的提示只留在页面顶上那一份。
        // 文件服务可选：变更详情页的“打开这一章”要列活页夹目录找章节文件，没有时找不到。
        // 选线可选：没有工作台的窗口里没有快速选择，选线命令得到 `unavailable`。
        // Storage 可选：没有时主文字的稿只在内存里（author-ui.md 输出 45）。编辑器的组件可选：没有时整篇编辑用普通文本框。
        // 编辑器的文档协调器可选：没有时在章节目录里改名、删章不用带着开着的标签。
        // 设置可选：没有时设定里的图片存进缺省的图片文件夹（输出 53）。
        dependencies: [{key: windowProjectKey}, {key: commandServiceKey, required: false}, {key: notificationsKey, required: false}, {key: filesKey, required: false}, {key: quickPickKey, required: false}, {key: storageKey, required: false}, {key: editorComponentsKey, required: false}, {key: editorFileTitlesKey, required: false}, {key: editorTypingKey, required: false}, {key: documentCoordinatorKey, required: false}, {key: settingsKey, required: false}, {key: publicStateKey, required: false}, {key: windowTextKey, required: false}],
        provides: [canonClientKey, canonReadsKey, chapterDigestsKey, chapterEditsKey, entryForeshadowsKey, entryCautionsKey, chapterWordCountsKey],
        receives: [CANON_ENTRY_TABS_POINT, CANON_TAG_VIEWS_POINT],
        remoteDelegates: [canonWorldContract],
        contributions: [
            {capability: WORKBENCH_VIEWS_POINT, id: ENTRIES_VIEW_ID, declaration: ENTRIES_VIEW},
            {capability: WORKBENCH_VIEWS_POINT, id: CHAPTERS_VIEW_ID, declaration: CHAPTERS_VIEW},
            {capability: WORKBENCH_VIEWS_POINT, id: PENDING_VIEW_ID, declaration: PENDING_VIEW_DECLARATION},
            {capability: WORKBENCH_VIEWS_POINT, id: REVISIONS_VIEW_ID, declaration: REVISIONS_VIEW_DECLARATION},
            {capability: WORKBENCH_STATUSBAR_ITEMS_POINT, id: PENDING_COUNT_ITEM, declaration: PENDING_COUNT_DECLARATION},
            {capability: WORKBENCH_STATUSBAR_ITEMS_POINT, id: LINE_ITEM, declaration: LINE_DECLARATION},
            {capability: WORKBENCH_TITLEBAR_ITEMS_POINT, id: PINNED_LINE_ITEM, declaration: LINE_CAPSULE_DECLARATION},
            ...canonState.contributions,
            {capability: EDITOR_PAGES_POINT, id: ENTRY_PAGE, declaration: ENTRY_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: RECEIPT_PAGE, declaration: RECEIPT_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: CHANGE_PAGE, declaration: CHANGE_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: GALLERY_PAGE, declaration: GALLERY_PAGE_DECLARATION},
            {capability: EDITOR_LANGUAGES_POINT, id: ENTRY_LANGUAGE, declaration: ENTRY_LANGUAGE_DECLARATION},
            {capability: WORKBENCH_OVERLAYS_POINT, id: REVERT_OVERLAY, declaration: REVERT_OVERLAY_DECLARATION},
            // 内置标签的界面（tags.md 输出 7）：贡献 id 与 `canon.tags` 的声明相同；标题补约定键，属性名写在 `tagViews.<名>.attributes` 下。
            {capability: CANON_TAG_VIEWS_POINT, id: STAT_BAR_TAG, declaration: builtinTagView("StatBar", ["of", "max", "label"])},
            {capability: CANON_TAG_VIEWS_POINT, id: PIPS_TAG, declaration: builtinTagView("Pips", ["of", "count", "label"])},
            // 内置的视图标签与通用字段表（tags.md 的视图标签，w00055 t08）：模块的默认版式摆它们。
            ...[PERSON_FACTS_TAG, LOOK_FACTS_TAG, WARDROBE_TAG, PANEL_BOARD_TAG, SKILLS_TAG, INVENTORY_TAG, RELATIONS_TAG, ORG_FACTS_TAG, PLACE_FACTS_TAG, ITEM_FACTS_TAG, SPECIES_FACTS_TAG, MEMBERS_TAG, TERRITORY_TAG, PEOPLE_HERE_TAG, ITEMS_HERE_TAG, HELD_ITEMS_TAG].map((id) => ({capability: CANON_TAG_VIEWS_POINT, id, declaration: builtinTagView(id.slice("nbook.canon.".length), [])})),
            {capability: CANON_TAG_VIEWS_POINT, id: FIELDS_TAG, declaration: builtinTagView("Fields", ["module"])},
            nameMarks.contribution,
            ...Object.entries(CANON_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
        ],
        activate: async (context) => {
            const bound = context.services.require(windowProjectKey).project !== null;
            const resolved = await context.services.resolve(commandServiceKey);
            const commands = resolved.status === "resolved" ? resolved.instance : null;
            // 界面用的那一份客户端与读取层：状态栏的“待处理 N”一开始就要，绑定了项目的窗口在启动时就建（下面的 `pendingCount`）。
            let client: CanonClient | null = null;
            let world: CanonWorld | null = null;
            const clientOf = (): CanonClient => (client ??= createCanonClient(() => context.remote));
            const worldOf = (): CanonWorld | null => {
                if (!bound || context.signal.aborted) return null;
                world ??= createCanonWorld(clientOf());
                return world;
            };
            const pendingCount = createPendingCount(worldOf());
            const windowLine = createWindowLine(worldOf());
            context.signal.addEventListener("abort", () => {
                pendingCount.release();
                windowLine.release();
                world?.dispose();
            }, {once: true});
            const lineItem: ItemImplementation = {
                text: () => lineItemText(windowLine),
                icon: () => ({name: "i-lucide-git-branch"}),
            };
            /** 固定看着的、主线以外的那条线的名字；没有固定或固定在主线时为 null。 */
            const pinnedLine = computed(() => windowLine.options.value.find((option) => option.id === windowLine.line.value)?.name ?? null);
            const lineCapsule: ItemImplementation = {
                text: () => canonText("titlebarItems.pinned-line.text", {name: pinnedLine.value ?? ""}),
                tooltip: () => canonText("titlebarItems.pinned-line.tooltip"),
                icon: () => ({name: "i-lucide-git-branch"}),
                // 看着支线时用提醒色：写进去的东西算在支线上，要一眼看得出不在主线。
                state: () => "warning",
            };
            const quickPick = await context.services.resolve(quickPickKey);
            const pickLine = async (): Promise<CommandResult<unknown>> => {
                if (quickPick.status !== "resolved") return {ok: false, code: "unavailable", reason: "no quick pick in this window"};
                const lost = windowLine.lost.value;
                windowLine.acknowledge();
                const result = await quickPick.instance.pick({
                    title: canonText(lost ? "line.lostTitle" : "line.pickTitle"),
                    placeholder: canonText("line.placeholder"),
                    items: [
                        {id: FOLLOW_ITEM, label: canonText("line.follow")},
                        ...windowLine.options.value.map((option) => ({id: `line:${option.id}`, label: `${"\u3000".repeat(option.depth)}${option.name ?? ""}` || canonText("line.main")})),
                    ],
                });
                if (result.kind === "item") windowLine.set(result.id === FOLLOW_ITEM ? "" : result.id.slice("line:".length));
                return {ok: true, value: null};
            };
            const pendingItem: ItemImplementation = {
                text: () => canonText("statusItems.pending-count.text", {count: pendingCount.count.value ?? 0}),
                icon: () => ({name: "i-lucide-circle-alert"}),
                state: () => "warning",
            };
            const notifications = await context.services.resolve(notificationsKey);
            const execute = (id: string, args: unknown): void => void commands?.execute(id, args);
            const call: CanonClient["call"] = (method, input) => clientOf().call(method, input);
            // 登记的条目种类（输入一节的 `canon.entry-kinds`）：顶层声明，现读；新建对话框与条目页的分页顺序用。
            const entryKinds = () => mergeEntryKinds(context.declarations.list<EntryKindDeclaration>(CANON_ENTRY_KINDS_POINT));
            // 模块类型的分页图标：类型声明的 `icon`（canon.components），没写时通用的“模块”图标。
            const iconOf = (type: string): string => componentIcon((id) => context.declarations.get<ComponentDeclaration>(CANON_COMPONENTS_POINT, id)?.declaration, type);
            const entryTabs = new ContributionViews<EntryTabDeclaration>();
            const tagViews = new TagViewRegistry();
            const tags = createTagKit(worldOf, tagViews);
            context.signal.addEventListener("abort", () => tags.stop(), {once: true});
            const notices = createNotices({
                workbench: notifications.status === "resolved" ? notifications.instance : null,
                receipt: (revision) => execute(OPEN_RECEIPT_COMMAND, {revision}),
                revisions: () => execute(SHOW_REVISIONS_COMMAND, {}),
            });
            // Agent 改了设定：交给提示的 Agent 那一格（author-ui.md 的 Agent 提示）。作者自己的写入不在这里提示（保存后的提示另有）。
            const stopAgentNotices = worldOf()?.onRevision((revision) => {
                if (revision.by.kind === "agent") notices.agentRevised({revision: revision.revision, title: revision.title});
            });
            context.signal.addEventListener("abort", () => stopAgentNotices?.(), {once: true});
            const revert = createRevertRequests();
            // 还原的确认框开着时，作者的提示不自己收起（author-ui.md 输出 18）：对话框与提示都是窗口里一份，暂停接在这一级，
            // 不在各页的宿主里接（几个页面同时挂着会各接一次）。
            let releaseNotice: (() => void) | null = null;
            const stopRevertHold = watch(() => revert.target.value !== null, (open) => {
                if (open && releaseNotice === null) releaseNotice = notices.hold();
                if (!open && releaseNotice !== null) {
                    releaseNotice();
                    releaseNotice = null;
                }
            });
            context.signal.addEventListener("abort", () => stopRevertHold(), {once: true});
            const state = entriesViewState();
            const storage = await context.services.resolve(storageKey);
            const editorComponents = await context.services.resolve(editorComponentsKey);
            const documents = await context.services.resolve(documentCoordinatorKey);
            // 编辑器标签上的章名（docs/specs/workbench/editor.md 输出 78）。
            const fileTitles = await context.services.resolve(editorFileTitlesKey);
            if (fileTitles.status === "resolved" && !context.signal.aborted) {
                const chapters = createChapterFileTitles(worldOf());
                const unregister = fileTitles.instance.register(chapters.of);
                context.signal.addEventListener("abort", () => {
                    unregister();
                    chapters.release();
                }, {once: true});
            }
            const drafts = createTextDrafts({storage: storage.status === "resolved" ? storage.instance : null, world: worldOf, call});
            const layoutDrafts = createLayoutDrafts({storage: storage.status === "resolved" ? storage.instance : null, world: worldOf, call});
            const files = await context.services.resolve(filesKey);
            // 设定里的图片（输出 53）：存进作品设置里的图片文件夹；没有设置服务时用缺省的文件夹。
            const settings = await context.services.resolve(settingsKey);
            const publicStateService = await context.services.resolve(publicStateKey);
            const activePageType = (): string | null => {
                if (publicStateService.status !== "resolved") return null;
                const read = publicStateService.instance.read(EDITOR_ACTIVE_PAGE_TYPE_KEY);
                return read.status === "ready" && typeof read.value === "string" && read.value !== "" ? read.value : null;
            };
            const activeDocument = (): string | null => {
                if (publicStateService.status !== "resolved") return null;
                const read = publicStateService.instance.read(EDITOR_ACTIVE_DOCUMENT_KEY);
                return read.status === "ready" && typeof read.value === "string" && read.value !== "" ? read.value : null;
            };
            const pendingViewVisible = shallowRef(false);
            const panelVisible = (): boolean => {
                if (publicStateService.status !== "resolved") return false;
                const read = publicStateService.instance.read("nbook.workbench/panelVisible");
                return read.status === "ready" && read.value === true;
            };
            const panelActiveContainer = (): string => {
                if (publicStateService.status !== "resolved") return "";
                const read = publicStateService.instance.read("nbook.workbench/panelActiveContainer");
                return read.status === "ready" && typeof read.value === "string" ? read.value : "";
            };
            const chapterStep = createChapterStep(worldOf(), activeDocument);
            context.signal.addEventListener("abort", () => chapterStep.release(), {once: true});
            const publicState = bindingsOf(canonState, {hasNextChapter: computed(() => chapterStep.next.value !== null), hasPending: computed(() => (pendingCount.count.value ?? 0) > 0), hasPreviousChapter: computed(() => chapterStep.previous.value !== null), line: computed(() => windowLine.line.value), lineReady: windowLine.ready, linePinned: computed(() => pinnedLine.value !== null), pendingActive: computed(() => panelVisible() && (panelActiveContainer() === `view:${PENDING_VIEW_ID}` || pendingViewVisible.value)), pendingCount: computed(() => pendingCount.count.value ?? 0)});
            const images = createCanonImages(files.status === "resolved" ? files.instance : null, () => (settings.status === "resolved" ? settings.instance.get(imageFolderSetting) : IMAGE_FOLDER_DEFAULT));
            const page = createEntryPage({
                drafts,
                layoutDrafts,
                sourceInput: editorComponents.status === "resolved" ? editorComponents.instance.components.CodeInput : null,
                world: worldOf,
                fetchOrigins: originsFetcher((input) => clientOf().call("origins", input)),
                call,
                iconOf,
                entryTabs,
                tags,
                prepare: () => tagViews.preload(),
                notices,
                revert,
                execute,
                entriesView: ENTRIES_VIEW_ID,
                windowLine: windowLine,
                shown: (entry) => {
                    state.selected.value = entry;
                },
                entryKinds,
                images,
                componentPlugin: (type) => context.declarations.get(CANON_COMPONENTS_POINT, type)?.plugin ?? null,
            });
            const receiptPage = createReceiptPage({world: worldOf, notices, revert, execute, entriesView: ENTRIES_VIEW_ID, revisionsView: REVISIONS_VIEW_ID});
            // “打开这一章”：章节文件名里带标题，按编号在活页夹目录里找（与项目实例读正文认同一个文件）。
            const chapterAddress = async (chapter: string): Promise<string | null> => {
                if (files.status !== "resolved") return null;
                const path = chapterFileName(await listBinder(files.instance) ?? [], chapter);
                return path === undefined ? null : binderAddress(path);
            };
            // 打开一章就是要写它：焦点交给正文。查地址、建文件、读正文都要一会儿，从点下去起敲的字由编辑器收着，正文到了接上。
            const typing = await context.services.resolve(editorTypingKey);
            const holdTyping = (): EditorTypingHold => (typing.status === "resolved" ? typing.instance.hold() : {expect: () => undefined, release: () => undefined});
            /** 上一次要焦点的打开。连着点两章时按点的先后打开：地址谁先查到不一定，最后停在后点的那一章。 */
            let opening: Promise<unknown> = Promise.resolve();
            const openChapter = async (chapter: string, aside = false, focus = true, held: EditorTypingHold | null = null, mode: "preview" | "permanent" = "permanent"): Promise<boolean> => {
                const hold = held ?? (focus ? holdTyping() : null);
                const before = opening;
                const settled = Promise.withResolvers<null>();
                if (focus) opening = settled.promise;
                try {
                    const address = await chapterAddress(chapter);
                    if (focus) await before;
                    if (address === null) return false;
                    hold?.expect(address);
                    const opened = await commands?.execute(EDITOR_OPEN_COMMAND, {address, mode, ...(focus ? {reveal: "cursor"} : {}), ...(aside ? {group: "side"} : {})});
                    return opened?.ok !== false;
                } finally {
                    hold?.release();
                    settled.resolve(null);
                }
            };
            /** 点目录里的一拍：已写的滚到正文里它的原句、让那一处亮一下，没写的把光标放到文末接着写。原句在正文里找不到了就只打开这一章。 */
            const openBeat = async (chapter: string, beat: Pick<ChapterBeat, "written" | "spot">): Promise<boolean> => {
                const address = await chapterAddress(chapter);
                if (address === null || files.status !== "resolved") return false;
                const read = beat.spot === undefined ? null : await files.instance.read(address);
                const range = read?.ok === true && beat.spot !== undefined ? beatRange(read.value.text, beat.spot) : null;
                const at = range !== null ? {revealHit: {...range, matchedText: beat.spot!.quote, matchCase: true, glow: true}} : {reveal: beat.written ? "cursor" : "end"};
                return (await commands?.execute(EDITOR_OPEN_COMMAND, {address, mode: "preview", ...at}))?.ok !== false;
            };
            const changePage = createChangePage({world: worldOf, call, notices, revert, execute, openChapter, entriesView: ENTRIES_VIEW_ID});
            // 还原的对话框：第一次有人要还原时才挂上（才建读取层），之后留着，关的时候有收起的动画。
            const overlay: WorkbenchOverlayImplementation = {
                load: async () => {
                    const Host = (await import("./components/revisions/RevertHost.vue")).default;
                    return defineComponent({
                        name: "CanonRevertOverlay",
                        setup() {
                            const used = shallowRef(false);
                            watch(() => revert.target.value, (target) => {
                                if (target !== null) used.value = true;
                            }, {immediate: true});
                            return () => {
                                const world = used.value ? worldOf() : null;
                                return world === null ? null : h(Host, {world, client: {call}, requests: revert, notices});
                            };
                        },
                    });
                },
            };
            // 各章字数：第一次有人要时才建（才订阅文件变化），窗口停止时释放；没有文件服务时没有字数。建没建要让读的人跟着重算，用 shallowRef。
            const chapterWords = shallowRef<ChapterWords | null>(null);
            context.signal.addEventListener("abort", () => chapterWords.value?.dispose(), {once: true});
            const wordsOf = (): ChapterWords | null => {
                if (chapterWords.value === null && files.status === "resolved" && !context.signal.aborted) chapterWords.value = createChapterWords({files: files.instance, dialects: BUILTIN_DIALECT_TABLE});
                return chapterWords.value;
            };
            const NO_WORD_COUNTS: ReadonlyMap<string, ChapterWordCount> = new Map();
            const chaptersState = chaptersViewState();
            const chapterDigests = createChapterDigests();
            const chapterEdits = createChapterEdits();
            const textPort = await windowTextPort(context.services, () => "zh-CN");
            /** 命令“新建章节”：接在最后一卷后面，用第一个没被占的“第 N 章”，建好就打开；写入与撤销同章节目录。 */
            const newChapter = async (): Promise<CommandResult<unknown>> => {
                const world = worldOf();
                const source = chapterEdits.source.value;
                if (world === null || source === null) return {ok: false, code: "unavailable", reason: canonText("chapterOutline.createUnavailable")};
                const blocked = writeBlocked(world);
                if (blocked !== null) return {ok: false, code: "unavailable", reason: blocked};
                const read = await call("chapters", {});
                const untitled = (index: number): string => textPort.t(canonText("chapterOutline.untitled", {index}));
                // 读不到章表时不给名字，由写入的一方取缺省的。
                const title = read.ok ? freeOrdinalName(read.value.items.length + 1, read.value.items.map((item) => item.title ?? untitled(item.index)), untitled) : "";
                const hold = holdTyping();
                try {
                    const created = await source.createChapter(title, null);
                    if (!created.ok) return {ok: false, code: "execution-error", reason: created.reason};
                    if (created.chapter !== undefined && !(await openChapter(created.chapter, false, true, hold))) return {ok: false, code: "execution-error", reason: canonText("chapterOutline.openFailedHint")};
                    return {ok: true, value: {chapter: created.chapter ?? null}};
                } finally {
                    hold.release();
                }
            };
            /** 今天的净增字数：统计插件的公开状态；没有它或还没读到时是 null，目录底栏不写。 */
            const todayAdded = (): number | null => {
                if (publicStateService.status !== "resolved") return null;
                const has = publicStateService.instance.read(STATS_HAS_TODAY_STATE);
                const added = publicStateService.instance.read(STATS_TODAY_ADDED_STATE);
                return has.status === "ready" && has.value === true && added.status === "ready" && typeof added.value === "number" ? added.value : null;
            };
            /** 目录“更多”里属于别处的动作：没装那个插件、命令此刻用不了的不列。场景里没有浮动与最大化。 */
            const chaptersTools = (): ChaptersTools => {
                const usable = (id: string): boolean => {
                    const enabled = commands?.isEnabled(id);
                    return enabled?.ok === true && enabled.value;
                };
                const found = commands?.get(SEARCH_OPEN_COMMAND);
                const binding = found?.ok === true ? found.value.keybinding : undefined;
                const read = (key: string): unknown => {
                    const value = publicStateService.status === "resolved" ? publicStateService.instance.read(key) : null;
                    return value?.status === "ready" ? value.value : undefined;
                };
                return {
                    find: usable(SEARCH_OPEN_COMMAND) ? {shortcut: binding === undefined ? "" : formatKeybinding(binding, currentKeyPlatform()), run: (query) => execute(SEARCH_OPEN_COMMAND, query === "" ? {} : {query})} : null,
                    exportBook: usable(EXPORT_BOOK_COMMAND) ? () => execute(EXPORT_BOOK_COMMAND, {}) : null,
                    panel: read(WORKBENCH_MODE_STATE) === "scene" ? null : {
                        maximized: read(WORKBENCH_MAXIMIZED_STATE) === true,
                        float: () => execute(VIEW_FLOAT_COMMAND, {tab: `view:${CHAPTERS_VIEW_ID}`}),
                        toggleMaximized: (panelId) => execute(TOGGLE_PANEL_MAXIMIZED_COMMAND, panelId === null ? {} : {panelId}),
                    },
                };
            };
            const chaptersView: ViewImplementation & ViewHeadOptIn = {
                [VIEW_HEAD]: "start",
                load: async () => createChaptersViewHost((await import("./components/chapters/ChaptersView.vue")).default, {
                    world: worldOf(),
                    state: chaptersState,
                    open: (chapter, aside, focus, mode) => openChapter(chapter, aside, focus, null, mode),
                    openBeat,
                    tools: chaptersTools,
                    addressOf: chapterAddress,
                    versions: (address) => execute(OPEN_VERSIONS_COMMAND, {address}),
                    edits: chapterEdits,
                    documents: documents.status === "resolved" ? documents.instance : null,
                    words: wordsOf,
                    activeAddress: activeDocument,
                    digests: chapterDigests,
                    todayAdded,
                    failed: (title, message) => {
                        if (notifications.status === "resolved") notifications.instance.notify({tone: "error", title, message});
                    },
                }),
            };
            const pendingState = pendingViewState();
            const revisionsView = createRevisionsView({world: worldOf, state: revisionsViewState(), revert, receipt: (revision) => execute(OPEN_RECEIPT_COMMAND, {revision})});
            const pendingView: ViewImplementation = {
                ...createPendingView({
                    world: worldOf,
                    state: pendingState,
                    open: (target) => {
                        if (target.kind === "receipt") execute(OPEN_RECEIPT_COMMAND, {revision: target.id});
                        else execute(target.kind === "entry" ? OPEN_ENTRY_COMMAND : OPEN_CHANGE_COMMAND, {id: target.id});
                    },
                    openChapter: (chapter) => void openChapter(chapter),
                    onVisible: (visible) => {
                        pendingViewVisible.value = visible;
                    },
                }),
                // 入口条与面板头上的计数（workbench/views.md 输出 17）：与状态栏的“待处理 N”同一个读取，两处的数一样。
                badge: () => pendingCount.count.value,
            };
            const entryForeshadows = createEntryForeshadows();
            const entryCautions = createEntryCautions();
            const galleryPage = createGalleryPage({world: worldOf, kinds: entryKinds, foreshadows: entryForeshadows, execute});
            const view: ViewImplementation & ViewHeadOptIn = {
                [VIEW_HEAD]: "start",
                load: async () => createEntriesViewHost((await import("./components/entries/EntryTree.vue")).default, {
                    world: worldOf(),
                    state,
                    open: (id) => execute(OPEN_ENTRY_COMMAND, {id}),
                    activePageType,
                    foreshadows: entryForeshadows,
                    gallery: {page: GALLERY_PAGE, open: () => execute(OPEN_PAGE_COMMAND, {id: GALLERY_PAGE})},
                    create: {
                        dialog: (await import("./components/entries/NewEntryDialog.vue")).default,
                        call,
                        notices,
                        kinds: entryKinds,
                        iconOf,
                        componentPlugin: (type) => context.declarations.get(CANON_COMPONENTS_POINT, type)?.plugin ?? null,
                        failed: (title, message) => {
                            if (notifications.status === "resolved") notifications.instance.notify({tone: "error", title, message});
                        },
                    },
                }),
            };
            const nameRule = <T,>(setting: SettingDefinition<T>): T => (settings.status === "resolved" ? settings.instance.get(setting) : setting.declaration.default) as T;
            const nameProvider = createNameProvider({
                client: clientOf(),
                clock: systemClock,
                rules: () => ({
                    aliases: nameRule(nameSettings.settings["names.aliases"]),
                    kinds: nameRule(nameSettings.settings["names.kinds"]),
                    skipCommon: nameRule(nameSettings.settings["names.skipCommon"]),
                    always: nameRule(nameSettings.settings["names.always"]),
                    never: nameRule(nameSettings.settings["names.never"]),
                }),
                hiddenKinds: () => hiddenEntryKinds(entryKinds()),
                cautions: entryCautions,
                enable: async () => settings.status === "resolved" && turnOnAnnotation(settings.instance, nameMarks.setting),
                disable: async () => settings.status === "resolved" && turnOffAnnotation(settings.instance, nameMarks.setting),
                onRulesChange: (listener) => (settings.status !== "resolved" ? () => undefined : settings.instance.onDidChange((keys) => {
                    if (Object.values(nameSettings.settings).some((setting) => keys.has(setting.key))) listener();
                })),
                signal: context.signal,
            });
            return {
                services: [
                    provideServicePerConsumer(canonClientKey, (consumer) => createCanonClient(bound ? () => context.remote.on(consumer) : null)),
                    // 读取层整个窗口一份（用本入口自己的身份读世界）；门面按调用方给，只为把它的插件 id 放进外部读取的键里。
                    provideServicePerConsumer(canonReadsKey, (consumer) => createCanonReads(worldOf(), consumer.plugin ?? "unknown", windowLine, settings.status === "resolved" ? {settings: settings.instance, world: createCalendarWorld(call)} : null)),
                    provideService(chapterDigestsKey, chapterDigests),
                    provideService(chapterEditsKey, chapterEdits),
                    provideService(entryForeshadowsKey, entryForeshadows),
                    provideService(entryCautionsKey, entryCautions),
                    provideServicePerConsumer(chapterWordCountsKey, (consumer) => ({
                        counts: () => chapterWords.value?.counts.value ?? NO_WORD_COUNTS,
                        want: (chapters) => wordsOf()?.want(chapters, consumer.plugin ?? "unknown"),
                        addressOf: chapterAddress,
                    })),
                ],
                receivers: {[CANON_ENTRY_TABS_POINT]: entryTabs.receiver(), [CANON_TAG_VIEWS_POINT]: tagViews.receiver()},
                contributions: {
                    [MARKDOWN_ANNOTATIONS_POINT]: {[nameMarks.id]: nameProvider},
                    [WORKBENCH_VIEWS_POINT]: {[ENTRIES_VIEW_ID]: view, [CHAPTERS_VIEW_ID]: chaptersView, [PENDING_VIEW_ID]: pendingView, [REVISIONS_VIEW_ID]: revisionsView},
                    [WORKBENCH_STATUSBAR_ITEMS_POINT]: {[PENDING_COUNT_ITEM]: pendingItem, [LINE_ITEM]: lineItem},
                    [WORKBENCH_TITLEBAR_ITEMS_POINT]: {[PINNED_LINE_ITEM]: lineCapsule},
                    [PUBLIC_STATE_POINT]: Object.fromEntries(publicState.bindings),
                    [EDITOR_PAGES_POINT]: {[ENTRY_PAGE]: page, [RECEIPT_PAGE]: receiptPage, [CHANGE_PAGE]: changePage, [GALLERY_PAGE]: galleryPage},
                    [EDITOR_LANGUAGES_POINT]: {[ENTRY_LANGUAGE]: {load: () => Promise.resolve(entryLanguageDefinition)}},
                    [WORKBENCH_OVERLAYS_POINT]: {[REVERT_OVERLAY]: overlay},
                    [CANON_TAG_VIEWS_POINT]: {
                        [STAT_BAR_TAG]: {load: async () => (await import("./components/tags/StatBar.vue")).default},
                        [PIPS_TAG]: {load: async () => (await import("./components/tags/Pips.vue")).default},
                        [PERSON_FACTS_TAG]: moduleTagView(() => import("./components/groups/CharacterView.vue")),
                        [LOOK_FACTS_TAG]: moduleTagView(() => import("./components/groups/LookView.vue"), {part: "facts"}),
                        [WARDROBE_TAG]: moduleTagView(() => import("./components/groups/LookView.vue"), {part: "wardrobe"}),
                        [PANEL_BOARD_TAG]: moduleTagView(() => import("./components/groups/PanelDataView.vue")),
                        [SKILLS_TAG]: moduleTagView(() => import("./components/groups/ModuleListView.vue"), {shape: "skill"}),
                        [INVENTORY_TAG]: moduleTagView(() => import("./components/groups/ModuleListView.vue"), {shape: "bag"}),
                        [RELATIONS_TAG]: moduleTagView(() => import("./components/groups/ModuleListView.vue"), {shape: "rel"}),
                        // 组织、地点、物品、物种的资料卡：人物那张卡带上各自的形状（w00039 t49，author-ui 输出 59）。
                        [MEMBERS_TAG]: moduleTagView(() => import("./components/groups/ModuleListView.vue"), {shape: "members"}),
                        // 查出来的那几块（author-ui 输出 60）：查哪个字段写死在形状里。
                        [TERRITORY_TAG]: moduleTagView(() => import("./components/groups/ReferrersView.vue"), {shape: "territory"}),
                        [PEOPLE_HERE_TAG]: moduleTagView(() => import("./components/groups/ReferrersView.vue"), {shape: "peopleHere"}),
                        [ITEMS_HERE_TAG]: moduleTagView(() => import("./components/groups/ReferrersView.vue"), {shape: "itemsHere"}),
                        [HELD_ITEMS_TAG]: moduleTagView(() => import("./components/groups/ReferrersView.vue"), {shape: "heldItems"}),
                        [ORG_FACTS_TAG]: moduleTagView(() => import("./components/groups/CharacterView.vue"), {shape: FACT_SHAPES.org}),
                        [PLACE_FACTS_TAG]: moduleTagView(() => import("./components/groups/CharacterView.vue"), {shape: FACT_SHAPES.place}),
                        [ITEM_FACTS_TAG]: moduleTagView(() => import("./components/groups/CharacterView.vue"), {shape: FACT_SHAPES.item}),
                        [SPECIES_FACTS_TAG]: moduleTagView(() => import("./components/groups/CharacterView.vue"), {shape: FACT_SHAPES.species}),
                        [FIELDS_TAG]: fieldsTagView,
                    },
                    [COMMANDS_POINT]: canonCommands(commands, {newEntry: (parent) => startNewEntry(state, parent, {nearSelected: true}), pendingShown: () => pickFirstPending(pendingState), pickLine, unpinLine: () => windowLine.set(""), openChapter: (chapter, spot) => (spot === undefined ? openChapter(chapter) : openBeat(chapter, {written: true, spot})), newChapter, neighbour: (step) => (step < 0 ? chapterStep.previous.value : chapterStep.next.value)}),
                },
            };
        },
    }), canonToolCardsEntry, canonSettingsEntry, canonBookPageEntry],
};
