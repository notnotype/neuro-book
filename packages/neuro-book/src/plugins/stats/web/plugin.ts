/**
 * `nbook.stats` 浏览器位置的视图入口（docs/specs/stats/local.md 输出 13、14、18）：编辑区里的“统计”页、命令“打开统计”、设置里的
 * “统计”页、活动栏底部的统计图标与状态栏的“今日”。与送数端（`client/browser.ts` 的入口）分开：送数端在每个窗口都要跑，测试场地只装它。
 *
 * 编辑页与命令的实现要在启动时交出，没有按页面或命令激活的事件，所以入口在启动时激活（同 plot）。激活时不读：读数在页面挂上时才发。
 * 三样共用一份读数：同一个窗口里清除成功后，开着的统计页立即重读，没开着就把读数作废；别的窗口靠拿到焦点时的重读。
 *
 * 用渲染函数包页面，组件在 `load()` 里动态导入：插件的合同测试在 bun test 里导入插件，bun 不能加载 `.vue`。
 */

import {Type} from "typebox";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {computed, defineComponent, h, onBeforeUnmount, onMounted, shallowRef} from "vue";
import type {Component, PropType} from "vue";

import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {SETTINGS_PAGES_POINT, TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {PUBLIC_STATE_POINT} from "nbook/plugins/state/shared/contracts";
import {WORKBENCH_ACTIVITYBAR_ITEMS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ActivityBarItemDeclaration, ItemDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {ItemImplementation} from "nbook/plugins/workbench/web/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {clockKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {statsBrowserPlugin} from "../client/browser";
import {statsAdminContract, statsReadContract} from "../shared/contracts";
import {statsText} from "../shared/text";
import {STATS_RANGES} from "./dashboard";
import type {ModelMetric, StatsRange} from "./dashboard";
import {createDashboardStore} from "./dashboard-store";
import type {DashboardStore, StatsClearResult} from "./dashboard-store";
import {createTodayStore} from "./today-store";
import type {TodayStore} from "./today-store";

export const DASHBOARD_PAGE = "nbook.stats.dashboard";
export const SHOW_COMMAND = "nbook.stats.show";
/** 设置页的 id 与插件 id 相同；标题与说明的键因此是 `settingsPages.nbook.stats.*`。 */
export const STATS_SECTION = "nbook.stats";

/** 无参数的页面，同时只开一个，刷新后恢复；标题由约定键补（`editorPages.dashboard.title`）。 */
const DASHBOARD_DECLARATION: Omit<EditorPageDeclaration, "title"> = {icon: "i-lucide-chart-column", instances: false, restore: true};

/** 只改这个窗口的布局（打开页面），不改作品；标题由约定键补（`commands.show.title`）。 */
const SHOW_DECLARATION: WrittenCommandDeclaration = {
    category: statsText("commands.category"),
    description: "Open the Statistics page: words written per day across all projects and model usage on this machine.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "write",
    expose: {agent: "never"},
};

// “统计与隐私”页的第一个分区。清除只在用户层。
const STATS_PAGE: WrittenSettingsPageDeclaration = {
    title: statsText("settingsPages.nbook.stats.title"),
    description: statsText("settingsPages.nbook.stats.description"),
    icon: "i-lucide-chart-column",
    category: "app",
    place: "privacy",
    order: 10,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    keywords: [statsText("keywords.words"), statsText("keywords.usage"), statsText("keywords.clear")],
};

/** 活动栏底部的统计图标（输出 18）：排在设置齿轮（1000）之上；标题由约定键补（`activityItems.dashboard.title`）。 */
export const DASHBOARD_ACTIVITY_ITEM = "nbook.stats.dashboard";
const ACTIVITY_DECLARATION: Written<ActivityBarItemDeclaration, "title"> = {icon: "i-lucide-chart-column", order: 900, command: {id: SHOW_COMMAND}};

/** 状态栏的“今日”（输出 18）：右侧、排在编辑器的字数（20）之前；今天还没有字数时不显示。标题由约定键补（`statusItems.today.title`）。 */
export const TODAY_STATUS_ITEM = "nbook.stats.today";
export const statsState = definePublicState("nbook.stats", {
    hasToday: {type: "boolean", unready: false, reason: statsText("state.hasToday.reason")},
    /** 今天全部作品的净增；`hasToday` 为假时没有意义。章节目录的底栏读它（键在 `shared/contracts.ts`）。 */
    todayAdded: {type: "number", unready: 0},
});
const TODAY_DECLARATION: Written<ItemDeclaration, "title"> = {alignment: "right", order: 18, priority: 18, command: {id: SHOW_COMMAND}, when: {requires: [statsState.key("hasToday")]}};

/** 字数接连变化时，开着的统计页隔多久重读一次。 */
const DASHBOARD_RELOAD_MS = 1500;

/** 标签里留着的视图状态（刷新后恢复）。 */
interface DashboardState {
    range: StatsRange;
    tab: "writing" | "models";
    metric: ModelMetric;
    chart: "line" | "bar";
}

const DEFAULT_STATE: DashboardState = {range: "30d", tab: "writing", metric: "tokens", chart: "line"};

/** 旧版本的标签里只有 `range`，或值已不认识：缺的、不认识的按缺省补。 */
function normalize(state: DashboardState): void {
    if (!STATS_RANGES.includes(state.range)) state.range = DEFAULT_STATE.range;
    if (state.tab !== "writing" && state.tab !== "models") state.tab = DEFAULT_STATE.tab;
    if (state.metric !== "tokens" && state.metric !== "cost" && state.metric !== "requests") state.metric = DEFAULT_STATE.metric;
    if (state.chart !== "line" && state.chart !== "bar") state.chart = DEFAULT_STATE.chart;
}

/** 作品 id 到作品名：统计页挂上时读一次书架的作品列表；读不到为 null，页面按 id 留空。 */
type ProjectNames = () => Promise<ReadonlyMap<string, string> | null>;

/** 页面挂上（标签显示出来）时重读，挂着期间窗口每拿到一次焦点重读一次；`mounted` 记着有没有开着的页面，给清除之后用。 */
function dashboardPage(store: DashboardStore, mounted: {count: number}, names: ProjectNames, reread$: () => void): EditorPageImplementation<DashboardState> {
    return {
        load: async () => {
            const Page = (await import("./components/StatsPage.vue")).default as Component;
            return defineComponent({
                name: "StatsDashboardHost",
                props: {context: {type: Object as PropType<EditorPageContext<DashboardState>>, required: true}},
                setup(props) {
                    normalize(props.context.state);
                    const projects = shallowRef<ReadonlyMap<string, string> | null>(null);
                    const loadNames = (): void => {
                        void names().then((value) => {
                            projects.value = value;
                        });
                    };
                    // 重读时作品名一起重读：统计页开着时在别处新建、改名的作品，回来拿到焦点就对上。
                    const reread = (): void => {
                        void store.reload();
                        loadNames();
                        reread$();
                    };
                    onMounted(() => {
                        mounted.count += 1;
                        reread();
                        // 标签的 state 比这份读数活得久：编辑器按标签留着它（`editor/web/pages.ts` 的 `context`），插件停用再启用时 store
                        // 重建、“全部”回到没读过，标签却还停在“全部”上，要先请求一次。
                        if (props.context.state.range === "all") void store.includeAll();
                        globalThis.addEventListener("focus", reread);
                    });
                    onBeforeUnmount(() => {
                        mounted.count -= 1;
                        globalThis.removeEventListener("focus", reread);
                    });
                    const pick = (range: StatsRange): void => {
                        props.context.state.range = range;
                        if (range === "all") void store.includeAll();
                    };
                    const state = props.context.state;
                    return () => h(Page, {
                        year: store.year.value,
                        all: store.all.value,
                        range: state.range,
                        tab: state.tab,
                        metric: state.metric,
                        chart: state.chart,
                        projects: projects.value,
                        "onUpdate:range": pick,
                        "onUpdate:tab": (tab: DashboardState["tab"]) => {
                            state.tab = tab;
                        },
                        "onUpdate:metric": (metric: ModelMetric) => {
                            state.metric = metric;
                        },
                        "onUpdate:chart": (chart: DashboardState["chart"]) => {
                            state.chart = chart;
                        },
                        onRetry: reread,
                    });
                },
            });
        },
        initialState: () => ({...DEFAULT_STATE}),
    };
}

/**
 * 设置窗口给页面 `context`；这页要的是“打开统计”、清除与三个数，和统计视图读同一份读数：挂上时重读，挂着时也记进 `mounted`，清除
 * 之后数跟着归零。
 */
function settingsHost(component: Component, store: DashboardStore, mounted: {count: number}, open: (() => void) | undefined, clear: () => Promise<StatsClearResult>): Component {
    return defineComponent({
        name: "StatsSettingsHost",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup() {
            onMounted(() => {
                mounted.count += 1;
                void store.reload();
            });
            onBeforeUnmount(() => {
                mounted.count -= 1;
            });
            return () => h(component, {open, clear, read: store.year.value});
        },
    });
}

/**
 * 状态栏的“今日”：文字随读数变；点它打开统计（声明里的命令）。没有工作台的窗口没有读数（`today` 为 null），条目的 `when` 为假、不显示，
 * 实现仍要交（贡献点要求每条声明都有实现）。
 */
function todayItem(today: TodayStore | null): ItemImplementation {
    return {
        text: () => {
            const added = today?.added.value ?? 0;
            return added === 0 ? statsText("status.unchanged") : added > 0 ? statsText("status.added", {count: added}) : statsText("status.removed", {count: -added});
        },
        measure: () => {
            const added = today?.added.value ?? null;
            return added === null ? null : {of: "today", count: added};
        },
        tooltip: () => statsText("status.tooltip"),
    };
}

const viewEntry = defineEntry({
    id: "view",
    location: "browser",
    activationEvents: ["onStartup"],
    // 命令服务可选：没有工作台的窗口（设置窗口、测试窗口）没有命令服务，命令照常登记、执行时报不可用。
    dependencies: [{key: clockKey}, {key: commandServiceKey, required: false}],
    contributions: [
        {capability: EDITOR_PAGES_POINT, id: DASHBOARD_PAGE, declaration: DASHBOARD_DECLARATION},
        {capability: COMMANDS_POINT, id: SHOW_COMMAND, declaration: SHOW_DECLARATION},
        {capability: SETTINGS_PAGES_POINT, id: STATS_SECTION, declaration: STATS_PAGE},
        {capability: WORKBENCH_ACTIVITYBAR_ITEMS_POINT, id: DASHBOARD_ACTIVITY_ITEM, declaration: ACTIVITY_DECLARATION},
        {capability: WORKBENCH_STATUSBAR_ITEMS_POINT, id: TODAY_STATUS_ITEM, declaration: TODAY_DECLARATION},
        ...statsState.contributions,
    ],
    activate: async (context) => {
        const clock = context.services.require(clockKey);
        const resolved = await context.services.resolve(commandServiceKey);
        const commands = resolved.status === "resolved" ? resolved.instance : null;
        const store = createDashboardStore(context.remote.use(statsReadContract), () => localDate(clock.now()));
        context.onStop(() => store.dispose());
        const mounted = {count: 0};
        const admin = context.remote.use(statsAdminContract);
        const clear = async (): Promise<StatsClearResult> => {
            const result = await admin.clear({});
            if (!result.ok) return {ok: false, code: result.code};
            if (mounted.count > 0) void store.reload();
            else store.invalidate();
            return {ok: true};
        };
        const missing: CommandResult<unknown> = {ok: false, code: "unavailable", reason: "no command service in this window"};
        const show: CommandImplementation = {run: async () => (commands === null ? missing : commands.execute(OPEN_PAGE_COMMAND, {id: DASHBOARD_PAGE}))};
        // 设置里的“打开统计”：先关掉设置窗口（这一页开着，窗口一定开着，切换就是关），再打开统计。没有命令服务的窗口不给这一行。
        const openFromSettings = commands === null ? undefined : (): void => {
            // 设置窗口有没保存的改动时会先问、不关：那时不打开统计，留在设置里。
            void commands.execute(TOGGLE_SETTINGS_COMMAND, {}).then((closed) => (closed.ok ? commands.execute(SHOW_COMMAND, {}) : closed));
        };

        // 状态栏的“今日”只在有工作台（有命令服务）的窗口里读；别的窗口不轮询。
        const today = commands === null ? null : createTodayStore(context.remote.use(statsReadContract), () => localDate(clock.now()), clock);
        if (today !== null) {
            context.onStop(() => today.dispose());
            // 正文落盘后服务端推来“字数变了”：状态栏与章节目录的“今日”、开着的统计页跟着换。统计页一次要读一年，连着写时至多每
            // `DASHBOARD_RELOAD_MS` 重读一次。订阅断了不管：窗口拿到焦点与每分钟的重读照旧。
            let cancelReload: (() => void) | null = null;
            const reloadSoon = (): void => {
                if (mounted.count === 0 || cancelReload !== null) return;
                cancelReload = clock.schedule(() => {
                    cancelReload = null;
                    if (mounted.count > 0) void store.reload();
                }, DASHBOARD_RELOAD_MS);
            };
            context.onStop(() => cancelReload?.());
            const reread = (): void => {
                today.refresh();
                reloadSoon();
            };
            void context.remote.use(statsReadContract).events.dailyChanged.subscribe({}, reread, {onResync: reread});
            globalThis.addEventListener("focus", today.refresh);
            context.onStop(() => globalThis.removeEventListener("focus", today.refresh));
        }
        const hasToday = computed(() => today !== null && today.added.value !== null);
        const published = bindingsOf(statsState, {hasToday, todayAdded: computed(() => today?.added.value ?? 0)});

        const projectsRemote = context.remote.use(projectsRemoteContract);
        const names: ProjectNames = async () => {
            const result = await projectsRemote.list({});
            return result.ok ? new Map(result.value.map((project) => [project.id, project.name])) : null;
        };
        return {
            contributions: {
                [EDITOR_PAGES_POINT]: {[DASHBOARD_PAGE]: dashboardPage(store, mounted, names, () => today?.refresh())},
                [COMMANDS_POINT]: {[SHOW_COMMAND]: show},
                [SETTINGS_PAGES_POINT]: {
                    [STATS_SECTION]: settingsPage(async () => settingsHost((await import("./components/StatsSettingsPage.vue")).default, store, mounted, openFromSettings, clear)),
                },
                [WORKBENCH_ACTIVITYBAR_ITEMS_POINT]: {[DASHBOARD_ACTIVITY_ITEM]: Object.freeze({})},
                [WORKBENCH_STATUSBAR_ITEMS_POINT]: {[TODAY_STATUS_ITEM]: todayItem(today)},
                [PUBLIC_STATE_POINT]: Object.fromEntries(published.bindings),
            },
        };
    },
});

/** 窗口里装的 `nbook.stats`：送数端加视图入口。只测送数端的场地仍用 `statsBrowserPlugin`。 */
export const statsWindowPlugin: PluginDefinition = {
    ...statsBrowserPlugin,
    entries: [...statsBrowserPlugin.entries, viewEntry],
};
