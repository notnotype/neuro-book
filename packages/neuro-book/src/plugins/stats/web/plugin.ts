/**
 * `nbook.stats` 浏览器位置的视图入口（docs/specs/stats/local.md 输出 13、14）：编辑区里的“统计”页、命令“打开统计”与设置里的
 * “统计”页。与送数端（`client/browser.ts` 的入口）分开：送数端在每个窗口都要跑，测试场地只装它。
 *
 * 编辑页与命令的实现要在启动时交出，没有按页面或命令激活的事件，所以入口在启动时激活（同 plot）。激活时不读：读数在页面挂上时才发。
 * 三样共用一份读数：同一个窗口里清除成功后，开着的统计页立即重读，没开着就把读数作废；别的窗口靠拿到焦点时的重读。
 *
 * 用渲染函数包页面，组件在 `load()` 里动态导入：插件的合同测试在 bun test 里导入插件，bun 不能加载 `.vue`。
 */

import {Type} from "typebox";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h, onBeforeUnmount, onMounted} from "vue";
import type {Component, PropType} from "vue";

import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {SETTINGS_PAGES_POINT} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {clockKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {statsBrowserPlugin} from "../client/browser";
import {statsAdminContract, statsReadContract} from "../shared/contracts";
import {statsText} from "../shared/text";
import type {StatsRange} from "./dashboard";
import {createDashboardStore} from "./dashboard-store";
import type {DashboardStore, StatsClearResult} from "./dashboard-store";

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

// order 50：“网络”（40）之后。清除只在用户层。
const STATS_PAGE: WrittenSettingsPageDeclaration = {
    title: statsText("settingsPages.nbook.stats.title"),
    description: statsText("settingsPages.nbook.stats.description"),
    icon: "i-lucide-chart-column",
    category: "app",
    order: 50,
    layout: "column",
    layers: ["user"],
    keywords: [statsText("keywords.words"), statsText("keywords.usage")],
};

interface DashboardState {
    range: StatsRange;
}

/** 页面挂上（标签显示出来）时重读，挂着期间窗口每拿到一次焦点重读一次；`mounted` 记着有没有开着的页面，给清除之后用。 */
function dashboardPage(store: DashboardStore, mounted: {count: number}): EditorPageImplementation<DashboardState> {
    return {
        load: async () => {
            const Page = (await import("./components/StatsPage.vue")).default as Component;
            return defineComponent({
                name: "StatsDashboardHost",
                props: {context: {type: Object as PropType<EditorPageContext<DashboardState>>, required: true}},
                setup(props) {
                    const reread = (): void => void store.reload();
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
                    return () => h(Page, {
                        year: store.year.value,
                        all: store.all.value,
                        range: props.context.state.range,
                        "onUpdate:range": pick,
                        onRetry: reread,
                    });
                },
            });
        },
        initialState: () => ({range: "30d"}),
    };
}

/** 设置窗口给页面 `context`；这页只要清除，所以只把 `clear` 交给页面组件（页面因此能在 Lab 里直接摆）。 */
function settingsHost(component: Component, clear: () => Promise<StatsClearResult>): Component {
    return defineComponent({
        name: "StatsSettingsHost",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup: () => () => h(component, {clear}),
    });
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
        return {
            contributions: {
                [EDITOR_PAGES_POINT]: {[DASHBOARD_PAGE]: dashboardPage(store, mounted)},
                [COMMANDS_POINT]: {[SHOW_COMMAND]: show},
                [SETTINGS_PAGES_POINT]: {
                    [STATS_SECTION]: settingsPage(async () => settingsHost((await import("./components/StatsSettingsPage.vue")).default, clear)),
                },
            },
        };
    },
});

/** 窗口里装的 `nbook.stats`：送数端加视图入口。只测送数端的场地仍用 `statsBrowserPlugin`。 */
export const statsWindowPlugin: PluginDefinition = {
    ...statsBrowserPlugin,
    entries: [...statsBrowserPlugin.entries, viewEntry],
};
