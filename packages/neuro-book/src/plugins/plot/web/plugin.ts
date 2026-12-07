/**
 * `nbook.plot` 的浏览器入口：剧情侧的作者界面（docs/specs/plot/author-ui.md）。侧栏“剧情”、编辑区里的几张表、三个视图标签的界面
 * （知道什么、目标与态度、谁知道，模块的默认版式摆它们）与条目页的附加分页“经历”，读取都经 canon 浏览器入口交的读取服务（`canonReadsKey`）：剧情的远程读取挂进
 * 窗口的同一份读取层，世界变了、窗口换了线以后与 canon 的读取同一轮换上。
 * 视图、页面与命令的实现要在启动时交出，所以入口在启动时激活。
 */

import {Type} from "typebox";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {defineComponent, h} from "vue";
import type {PropType} from "vue";

import {CANON_ENTRIES_VIEW_ID, CANON_ENTRY_TABS_POINT, CANON_OPEN_CHAPTER_COMMAND, CANON_SIDEBAR_ITEMS_POINT, CANON_TAG_VIEWS_POINT, canonReadsKey, OPEN_ENTRY_COMMAND, PERSON_COMPONENT, REL_COMPONENT} from "nbook/plugins/canon/shared/contracts";
import type {EntryTabDeclaration, SidebarItemDeclaration} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ComponentViewContext, EntryTabContext} from "nbook/plugins/canon/web/component-views";
import type {ContributionViewImplementation} from "nbook/plugins/canon/web/contribution-views";
import type {TagViewImplementation} from "nbook/plugins/canon/web/tag-kit";
import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {OPEN_VIEW_COMMAND} from "nbook/plugins/workbench/shared/contracts";

import {descriptor} from "../plugin";
import {VIEW_TAG_IDS} from "../shared/declarations";
import {plotText} from "../shared/text";
import {createPlotAuthorClient} from "./author";
import type {PlotAuthorClient} from "./author";
import {tableTitle} from "./pages";
import type {DecisionsPageState, GoalsPageState, LedgerPageState, PlotTable, SecretsPageState, WorkshopPageState} from "./pages";
import {setPendingWorkshopLine} from "./workshop-intent";

export const WORKSHOP_PAGE = "nbook.plot.workshop";
export const SECRETS_PAGE = "nbook.plot.secrets";
export const LEDGER_PAGE = "nbook.plot.ledger";
export const DECISIONS_PAGE = "nbook.plot.decisions";
export const GOALS_PAGE = "nbook.plot.goals";
export const OPEN_WORKSHOP_COMMAND = "nbook.plot.open-workshop";
export const OPEN_SECRETS_COMMAND = "nbook.plot.open-secrets";
export const OPEN_LEDGER_COMMAND = "nbook.plot.open-ledger";
export const OPEN_DECISIONS_COMMAND = "nbook.plot.open-decisions";
export const OPEN_GOALS_COMMAND = "nbook.plot.open-goals";
/** 人物页的附加分页“目标”（紧跟 `rel`，输出 17）。 */
export const GOALS_TAB = "nbook.plot.goals";
/** 人物页的附加分页“经历”（输出 18；不再受 `needsChanges` 隐藏，无章作品可看/加前史）。 */
export const EXPERIENCE_TAB = "nbook.plot.experience";

/** 无参数的单例页面，刷新后恢复；标题由约定键补（`editorPages.<本地 id>.title`）。 */
const TABLE_PAGE: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-table-2", restore: true};
const WORKSHOP_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-git-branch", restore: true};
const DECISIONS_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-circle-help", restore: true};

/** 统一「故事」侧栏顶部的 4 个无框总览入口（标题由约定键 `sidebarItems.<本地 id>.title` 补齐）。 */
const SIDEBAR_ITEMS: Readonly<Record<string, SidebarItemDeclaration>> = {
    "nbook.plot.workshop": {icon: "i-lucide-git-branch", order: 10, command: OPEN_WORKSHOP_COMMAND, pageType: WORKSHOP_PAGE},
    "nbook.plot.ledger": {icon: "i-lucide-bookmark", order: 20, command: OPEN_LEDGER_COMMAND, pageType: LEDGER_PAGE},
    "nbook.plot.secrets": {icon: "i-lucide-eye-off", order: 30, command: OPEN_SECRETS_COMMAND, pageType: SECRETS_PAGE},
    "nbook.plot.decisions": {icon: "i-lucide-circle-help", order: 40, command: OPEN_DECISIONS_COMMAND, pageType: DECISIONS_PAGE},
};

/** 人物页“目标”分页：紧跟 `nbook.canon.rel`（含空态分页）。 */
const GOALS_DECLARATION: EntryTabDeclaration = {requires: PERSON_COMPONENT, afterComponent: REL_COMPONENT, order: 10, icon: "i-lucide-target"};
/** 人物页“经历”分页：固定 5 核心分页之一，无章作品也可读取并添加前史。 */
const EXPERIENCE_DECLARATION: EntryTabDeclaration = {requires: PERSON_COMPONENT, icon: "i-lucide-footprints"};

const NO_ARGS = Type.Object({}, {additionalProperties: false});
const WORKSHOP_ARGS = Type.Object({line: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
/** 都只改这个窗口的布局（打开页面），不改作品；Agent 读剧情走 `canon.*` eval 方法。 */
const COMMAND_DECLARATIONS: Readonly<Record<string, WrittenCommandDeclaration>> = {
    [OPEN_WORKSHOP_COMMAND]: {category: plotText("commands.category"), description: "Open the Story Workshop dual-tree view, optionally focusing one plotline.", args: WORKSHOP_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_SECRETS_COMMAND]: {category: plotText("commands.category"), description: "Open the Who Knows What table: each secret, who knows it, what the reader knows, and how it will be revealed.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_LEDGER_COMMAND]: {category: plotText("commands.category"), description: "Open the foreshadowing ledger: each foreshadowing thread, its stage, when it was last mentioned and what is planned next.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_DECISIONS_COMMAND]: {category: plotText("commands.category"), description: "Open the pending decisions and constraints table.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
    [OPEN_GOALS_COMMAND]: {category: plotText("commands.category"), description: "Open the goals table: each main character's goals, conflicts, progress and attitudes.", args: NO_ARGS, effect: "write", expose: {agent: "never"}},
};

/** 一张剧情总览页：高亮由 `nbook.editor/activePageType` 统一驱动，面包屑回到统一「故事」侧栏。 */
function tablePage<State extends object>(table: PlotTable, load: () => Promise<{default: unknown}>, initialState: () => State, extra: Record<string, unknown>): EditorPageImplementation<State> {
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
        breadcrumbs: () => [{label: plotText("page.story"), command: {id: OPEN_VIEW_COMMAND, args: {viewId: CANON_ENTRIES_VIEW_ID}}}, {label: tableTitle(table)}],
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
    // `canon.sidebar-items` 是 `implementation: "none"` 仅声明贡献点，须挂在浏览器插件定义顶层（仅浏览器宿主加载）。
    contributions: Object.entries(SIDEBAR_ITEMS).map(([id, declaration]) => ({capability: CANON_SIDEBAR_ITEMS_POINT, id, declaration})),
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        // 命令服务可选：只装读取层的测试窗口没有工作台，也没有命令。
        dependencies: [{key: canonReadsKey}, {key: commandServiceKey, required: false}],
        contributions: [
            {capability: EDITOR_PAGES_POINT, id: WORKSHOP_PAGE, declaration: WORKSHOP_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: SECRETS_PAGE, declaration: TABLE_PAGE},
            {capability: EDITOR_PAGES_POINT, id: LEDGER_PAGE, declaration: TABLE_PAGE},
            {capability: EDITOR_PAGES_POINT, id: DECISIONS_PAGE, declaration: DECISIONS_PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: GOALS_PAGE, declaration: TABLE_PAGE},
            // 视图标签的标题由约定键补（`tagViews.<本地 id>.title`）。
            ...Object.values(VIEW_TAG_IDS).map((id) => ({capability: CANON_TAG_VIEWS_POINT, id, declaration: {}})),
            {capability: CANON_ENTRY_TABS_POINT, id: GOALS_TAB, declaration: GOALS_DECLARATION},
            {capability: CANON_ENTRY_TABS_POINT, id: EXPERIENCE_TAB, declaration: EXPERIENCE_DECLARATION},
            ...Object.entries(COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
        ],
        activate: async (context) => {
            const reads = context.services.require(canonReadsKey);
            const resolved = await context.services.resolve(commandServiceKey);
            const commands = resolved.status === "resolved" ? resolved.instance : null;
            const client = createPlotAuthorClient(() => context.remote);
            const execute = (id: string, args: unknown): void => void commands?.execute(id, args);
            const open = (id: string): void => execute(OPEN_ENTRY_COMMAND, {id});
            const openChapter = async (chapter: string): Promise<{readonly opened: boolean; readonly reason?: string}> => {
                if (commands === null) return {opened: false, reason: "no-file"};
                const res = await commands.execute(CANON_OPEN_CHAPTER_COMMAND, {chapter});
                if (res.ok && typeof res.value === "object" && res.value !== null && "opened" in res.value) {
                    return res.value as {readonly opened: boolean; readonly reason?: string};
                }
                return {opened: false, reason: "no-file"};
            };
            const missing: CommandResult<unknown> = {ok: false, code: "unavailable", reason: "no command service in this window"};
            const commandImplementations: Record<string, CommandImplementation> = {
                [OPEN_WORKSHOP_COMMAND]: {
                    run: async (args) => {
                        const line = typeof (args as {line?: unknown} | undefined)?.line === "string" ? (args as {line: string}).line : null;
                        if (line !== null) setPendingWorkshopLine(line);
                        return commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: WORKSHOP_PAGE});
                    },
                },
                [OPEN_SECRETS_COMMAND]: {run: async () => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: SECRETS_PAGE}))},
                [OPEN_LEDGER_COMMAND]: {run: async () => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: LEDGER_PAGE}))},
                [OPEN_DECISIONS_COMMAND]: {run: async () => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: DECISIONS_PAGE}))},
                [OPEN_GOALS_COMMAND]: {run: async () => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: GOALS_PAGE}))},
            };
            return {
                contributions: {
                    [EDITOR_PAGES_POINT]: {
                        [WORKSHOP_PAGE]: tablePage<WorkshopPageState>("workshop", () => import("./components/workshop/StoryWorkshopPage.vue"), () => ({position: "", planned: false, mode: "carrier", causalView: "outline", line: null, carrier: null, selected: null, localCausalManual: null}), {reads, client, open, openChapter}),
                        [SECRETS_PAGE]: tablePage<SecretsPageState>("secrets", () => import("./components/SecretsPage.vue"), () => ({position: "", planned: false, segment: "all", people: null}), {reads, client, open}),
                        [LEDGER_PAGE]: tablePage<LedgerPageState>("ledger", () => import("./components/LedgerPage.vue"), () => ({position: "", planned: false, segment: "unpaid"}), {reads, client, open}),
                        [DECISIONS_PAGE]: tablePage<DecisionsPageState>("decisions", () => import("./components/DecisionsPage.vue"), () => ({position: "", planned: false, segment: "pending"}), {reads, client, open}),
                        [GOALS_PAGE]: tablePage<GoalsPageState>("goals", () => import("./components/GoalsPage.vue"), () => ({position: "", planned: false, holder: null, finished: false, collapsed: []}), {reads, client, open}),
                    },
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
