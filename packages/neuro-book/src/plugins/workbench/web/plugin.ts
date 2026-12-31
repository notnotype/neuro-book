/**
 * `nbook.workbench` 浏览器入口：提供窗口挂载的页面表（`/` 与 `/workbench`），定义页面贡献点 `workbench.pages`、视图贡献点
 * `workbench.views`、编辑器槽贡献点 `workbench.editor-area`、三个条目贡献点（状态栏、标题栏、活动栏底部）、页面浮层贡献点
 * `workbench.overlays`、`workbench.companions` 与无项目首页贡献点 `workbench.home`；向活动栏底部贡献头像占位；
 * 向命令系统贡献面板入口命令、切换主题与明暗的命令、五条面板命令，向其它插件提供选择服务（命令面板的选择模式），
 * 公开外壳的布局状态（`state.public`）；`/` 页挂着命令宿主（命令面板与浏览器键位分发）与文档根的设置（界面语言、
 * 产品主题）。布局 store 在外壳页面第一次挂载时才创建（`state/layout-host.ts`）；视图注册表在激活时就建立，接收者从
 * 第一刻起记下交付的句柄（`views/registry.ts`）。
 */

import {computed, defineAsyncComponent, h, shallowRef, watch} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import type {LineChars} from "nbook/shared/line-chars";
import {COMMANDS_POINT, commandServiceKey, currentKeyPlatform, menuImplementations, MenuItemRegistry} from "nbook/plugins/commands/shared/contracts";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {resolverFor} from "nbook/shared/localized-text";
import {bindingsOf} from "nbook/shared/store/public";
import {windowLocale, windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {onboardingSettings} from "nbook/plugins/onboarding/shared/contracts";
import {LOCAL_SERVICE_SECTION, localServiceStateKey} from "nbook/plugins/mcp-server/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_CHOICES_POINT, SETTINGS_PAGES_POINT, settingsKey} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {settingsPage} from "nbook/ui/settings/settings-page";
import {windowConnectionKey, windowDesktopKey, windowNavigationKey, windowPluginFilesKey, windowPluginsKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {OPEN_COMMANDS_DECLARATION, OPEN_COMMANDS_ID, PaletteSlot} from "./commands/open-commands";
import {SWITCH_APPEARANCE_COMMAND, SWITCH_APPEARANCE_DECLARATION, SWITCH_THEME_COMMAND, SWITCH_THEME_DECLARATION, themeCommands} from "./commands/theme-commands";
import type {PaletteHost} from "./commands/palette-host";
import {APP_COMMAND_DECLARATIONS, appCommands} from "./commands/app-commands";
import {PANEL_COMMAND_DECLARATIONS, panelCommands} from "./commands/panel-commands";
import {PANE_FOCUS_COMMAND_DECLARATIONS, paneFocusCommands} from "./commands/pane-focus-commands";
import type {PaneFocusMover} from "./commands/pane-focus-commands";
import {PART_COMMAND_DECLARATIONS, partCommands} from "./commands/part-commands";
import {SCENE_COMMAND_DECLARATIONS, sceneCommands} from "./commands/scene-commands";
import {VIEW_COMMAND_DECLARATIONS, viewCommands} from "./commands/view-commands";
import {settingsFailureRef} from "nbook/shared/settings-failure-text";
import type {SettingDefinition} from "nbook/shared/settings";
import {appearanceSetting, dragCardRefreshSetting, dragCardShrinkSetting, dragFeelSetting, dropSectorsSetting, dropSplitSetting, editorPanelsKey, externalQuotaSlotKey, notificationsKey, quickPickKey, sceneTransitionSetting, THEME_CHOICES_PROVIDER, THEME_SETTINGS_PAGE, themeSetting, WORKBENCH_EDITOR_AREA_POINT, WORKBENCH_PAGES_POINT, WORKBENCH_SCENES_POINT, workbenchCatalogKey, zenCenterLineSetting, zenFocusParagraphSetting, zenLineCharsSetting, zenPaperSetting} from "../shared/contracts";
import type {ZenPaper} from "../shared/contracts";
import type {EditorPanelsService, EditorSaveGate, EditorTabInfo, ExternalQuotaBrowserState, ExternalQuotaSlot, NotificationInput, SceneDeclaration, StatusBarExternalQuota} from "../shared/contracts";
import {createEditorPanels, editorTabIdOf} from "../shared/editor-panels";
import {scenesPoint} from "../shared/scenes";
import {launchSceneOf, withoutLaunchScene} from "./launch-scene";
import {themeScenesPoint, themesPoint, WORKBENCH_THEME_SCENES_POINT, WORKBENCH_THEMES_POINT} from "../shared/themes";
import type {ThemeDeclaration} from "../shared/themes";
import {ThemeCatalog, userThemeAssetUrl} from "./themes";
import {userThemesStore} from "./user-themes-store";
import {openThemeEditorFromSettings, OPEN_THEME_EDITOR_COMMAND, OPEN_THEME_EDITOR_DECLARATION, OPEN_THEME_EDITOR_FLOATING_COMMAND, OPEN_THEME_EDITOR_FLOATING_DECLARATION, THEME_EDITOR_OVERLAY, THEME_EDITOR_PAGE_ID, themeEditorCommands} from "./commands/theme-editor-commands";
import {themeEditorOverlay, themeEditorPage} from "./components/theme-editor/theme-editor-page";
import {ThemeEditorSession} from "./components/theme-editor/theme-editor-session";
import {EDITOR_PAGES_POINT} from "nbook/plugins/editor/shared/contracts";
import {workbenchText} from "../shared/text";
import {USER_THEME_PLUGIN} from "../shared/user-themes";
import {completeHomeDeclaration, validateHomeContribution, WORKBENCH_HOME_POINT, WORKBENCH_PATH} from "../shared/home";
import {activityBarItemsPoint, statusbarItemsPoint, titlebarItemsPoint, WORKBENCH_ACTIVITYBAR_ITEMS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_TITLEBAR_ITEMS_POINT} from "../shared/items";
import type {ActivityBarItemDeclaration, ItemDeclaration} from "../shared/items";
import {titlebarMenuPoint, viewTitlePoint, WORKBENCH_TITLEBAR_MENU_POINT, WORKBENCH_VIEW_TITLE_POINT} from "../shared/menus";
import type {TitlebarMenuItemDeclaration, ViewTitleItemDeclaration} from "../shared/menus";
import {companionsPoint, WORKBENCH_COMPANIONS_POINT} from "../shared/companions";
import {marginSheetsPoint, WORKBENCH_MARGIN_SHEETS_POINT} from "../shared/margin-sheets";
import {overlaysPoint, WORKBENCH_OVERLAYS_POINT} from "../shared/overlays";
import {titlebarBookPoint, WORKBENCH_TITLEBAR_BOOK_POINT} from "../shared/titlebar-book";
import {viewContainersPoint, viewsPoint, WORKBENCH_VIEW_CONTAINERS_POINT, WORKBENCH_VIEWS_POINT} from "../shared/views";
import type {ViewContainerDeclaration, ViewDeclaration} from "../shared/views";
import {workbenchRootKey} from "./contracts";
import {createWorkbenchCatalog} from "./catalog";
import type {ActivityBarItemImplementation} from "./contracts";
import {EditorAreaSlot, validateEditorAreaContribution} from "./editor-area";
import {recordGridIssues} from "./grid-diagnostics";
import type {WorkbenchGridIssue} from "./grid-diagnostics";
import {createWorkbenchPages} from "./home-page";
import {HomeSlot} from "./home-slot";
import {createNotifications, NOTIFICATIONS_VIEW} from "./notifications";
import {CLEAR_NOTIFICATIONS_COMMAND, NOTIFICATION_COMMAND_DECLARATIONS, notificationCommands, notificationState} from "./commands/notification-commands";
import {viewContribution} from "./view-contribution";
import {ActivityItemRegistry} from "./items/activity-items";
import {ItemRegistry} from "./items/registry";
import {CompanionSlot, createCompanionHost} from "./companions";
import {MarginSheets} from "./margin-sheets";
import {createOverlayHost, OverlaySlot} from "./overlays";
import {TitlebarBookSlot} from "./titlebar/book-slot";
import {WORKBENCH_TITLEBAR_MENU_ITEMS} from "./titlebar/menu-items";
import {createShellChrome} from "./titlebar/titlebar-source";
import {PageTable, validatePageContribution} from "./pages";
import {createLayoutPolicy} from "./state/layout-constraints";
import {createLayoutHost} from "./state/layout-host";
import {layoutDocStoreFor} from "./state/layout-doc-store";
import type {LayoutDocStore} from "./state/layout-doc-store";
import {workbenchState, workbenchStateBindings} from "./state/public-state";
import {auxiliaryHeaderStore} from "./state/auxiliary-header-store";
import {buildSceneCatalog, sceneStoreFor} from "./state/scene-store";
import {zenEditorPanel} from "./state/scene-projection";
import {createSceneTabs} from "./state/scene-tabs";
import {unresolvedContainerRefs} from "./state/containers";
import {viewContainerCatalog, ViewRegistry} from "./views/registry";
import {createLocalServiceStatus} from "./local-service-status";

const CommandHost = defineAsyncComponent(() => import("./commands/WorkbenchCommandHost.vue"));
const Notifications = defineAsyncComponent(() => import("./components/WorkbenchNotifications.vue"));

/**
 * 头像占位（docs/specs/ui/workbench-shell.md 输出 40）：账户插件迁回前不可点，样子同书架右上角的头像位；账户插件迁回时由它
 * 贡献真正的头像，这一条随之删去。
 */
const PROFILE_ITEM = "nbook.workbench.profile";
/** 换主题与明暗，排在“外观”页最上面；两项设置各自一行，所以小标题也由页面画。 */
const THEME_SETTINGS_PAGE_DECLARATION: WrittenSettingsPageDeclaration = {icon: "i-lucide-palette", category: "app", place: "appearance", order: 5, ownHeadings: true, settingRows: true, description: workbenchText("settingsPages.themes.description")};
const PROFILE_DECLARATION: Omit<ActivityBarItemDeclaration, "title"> = {
    icon: "i-lucide-user-round",
    order: 900,
};
const NO_IMPLEMENTATION: ActivityBarItemImplementation = Object.freeze({});

/**
 * “通知”视图（docs/specs/workbench/notifications.md 输出 14）：第一次放在底部面板，排在“后台任务”（order 10）之后；标题与
 * “全部清除”的标题取约定键（`views.notifications…`）。视图自己滚动（`fill`）。不因它让底部面板默认显示：经铃铛打开。
 */
const NOTIFICATIONS_VIEW_CONTRIBUTION = viewContribution({
    id: NOTIFICATIONS_VIEW,
    declaration: {icon: "i-lucide-bell", location: "panel", order: 20, layout: "fill", revealRegion: false, actions: [{command: CLEAR_NOTIFICATIONS_COMMAND, icon: "i-lucide-list-x"}]},
    load: () => import("./components/WorkbenchNotificationsView.vue"),
});

export const workbenchBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [
        themesPoint,
        themeScenesPoint,
        {id: WORKBENCH_PAGES_POINT, implementation: "required", validate: validatePageContribution},
        viewsPoint,
        viewContainersPoint,
        scenesPoint,
        {id: WORKBENCH_EDITOR_AREA_POINT, implementation: "required", validate: validateEditorAreaContribution},
        statusbarItemsPoint,
        titlebarItemsPoint,
        activityBarItemsPoint,
        overlaysPoint,
        titlebarBookPoint,
        companionsPoint,
        marginSheetsPoint,
        {id: WORKBENCH_HOME_POINT, implementation: "required", complete: completeHomeDeclaration, validate: validateHomeContribution},
        titlebarMenuPoint,
        viewTitlePoint,
    ],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        dependencies: [{key: diagnosticsKey}, {key: commandServiceKey}, {key: windowProjectKey}, {key: windowNavigationKey}, {key: settingsKey}, {key: storageKey}, {key: publicStateKey}, {key: windowPluginsKey, required: false}, {key: windowPluginFilesKey, required: false}, {key: windowTextKey, required: false}, {key: windowDesktopKey, required: false}, {key: windowConnectionKey, required: false}, {key: localServiceStateKey, required: false}],
        provides: [workbenchRootKey, quickPickKey, notificationsKey, editorPanelsKey, workbenchCatalogKey, externalQuotaSlotKey],
        receives: [WORKBENCH_THEMES_POINT, WORKBENCH_THEME_SCENES_POINT, WORKBENCH_PAGES_POINT, WORKBENCH_VIEWS_POINT, WORKBENCH_EDITOR_AREA_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_TITLEBAR_ITEMS_POINT, WORKBENCH_ACTIVITYBAR_ITEMS_POINT, WORKBENCH_OVERLAYS_POINT, WORKBENCH_COMPANIONS_POINT, WORKBENCH_MARGIN_SHEETS_POINT, WORKBENCH_HOME_POINT, WORKBENCH_TITLEBAR_BOOK_POINT, WORKBENCH_TITLEBAR_MENU_POINT, WORKBENCH_VIEW_TITLE_POINT],
        contributions: [
            {capability: SETTINGS_CHOICES_POINT, id: THEME_CHOICES_PROVIDER, declaration: {}},
            {capability: WORKBENCH_ACTIVITYBAR_ITEMS_POINT, id: PROFILE_ITEM, declaration: PROFILE_DECLARATION},
            {capability: COMMANDS_POINT, id: OPEN_COMMANDS_ID, declaration: OPEN_COMMANDS_DECLARATION},
            {capability: COMMANDS_POINT, id: SWITCH_THEME_COMMAND, declaration: SWITCH_THEME_DECLARATION},
            {capability: COMMANDS_POINT, id: SWITCH_APPEARANCE_COMMAND, declaration: SWITCH_APPEARANCE_DECLARATION},
            {capability: COMMANDS_POINT, id: OPEN_THEME_EDITOR_COMMAND, declaration: OPEN_THEME_EDITOR_DECLARATION},
            {capability: COMMANDS_POINT, id: OPEN_THEME_EDITOR_FLOATING_COMMAND, declaration: OPEN_THEME_EDITOR_FLOATING_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: THEME_EDITOR_PAGE_ID, declaration: {icon: "i-lucide-palette"}},
            {capability: WORKBENCH_OVERLAYS_POINT, id: THEME_EDITOR_OVERLAY, declaration: {}},
            {capability: SETTINGS_PAGES_POINT, id: THEME_SETTINGS_PAGE, declaration: THEME_SETTINGS_PAGE_DECLARATION},
            ...Object.entries(PANEL_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(PART_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(SCENE_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(PANE_FOCUS_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(APP_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(VIEW_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...Object.entries(NOTIFICATION_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            NOTIFICATIONS_VIEW_CONTRIBUTION.contribution,
            ...workbenchState.contributions,
            ...notificationState.contributions,
            ...WORKBENCH_TITLEBAR_MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const commands = context.services.require(commandServiceKey);
            const palettes = new PaletteSlot();
            const report = (error: Error): void => {
                diagnostics.record({level: "warn", event: "workbench.commands", message: error.message, source: {plugin: descriptor.id}});
            };
            const project = context.services.require(windowProjectKey).project;
            const storage = context.services.require(storageKey);
            const plugins = await context.services.resolve(windowPluginsKey);
            const pluginFiles = await context.services.resolve(windowPluginFilesKey);
            const [desktopResolved, connectionResolved, localServiceStateResolved] = await Promise.all([
                context.services.resolve(windowDesktopKey),
                context.services.resolve(windowConnectionKey),
                context.services.resolve(localServiceStateKey),
            ]);
            const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available ? desktopResolved.instance : null;
            const connection = connectionResolved.status === "resolved" ? connectionResolved.instance : null;
            const localServiceState = localServiceStateResolved.status === "resolved" ? localServiceStateResolved.instance : null;
            const editorArea = new EditorAreaSlot((message) => diagnostics.record({level: "warn", event: "workbench.editor-area", message, source: {plugin: descriptor.id}}));
            const stateService = context.services.require(publicStateKey);
            /** Agent 工作中：有会话在运行或等用户处理（`nbook.agent/active`，状态栏“Agent：1 运行中”的同一个信号）。Agent 插件没启用时读不到，按空闲。 */
            const agentWorking = (): boolean => {
                const read = stateService.read("nbook.agent/active");
                return read.status === "ready" && read.value === true;
            };
            const reportItem = (message: string): void => {
                diagnostics.record({level: "warn", event: "workbench.items", message, source: {plugin: descriptor.id}});
            };
            const statusItems = new ItemRegistry(context.declarations.list<ItemDeclaration>(WORKBENCH_STATUSBAR_ITEMS_POINT), stateService, reportItem, context.signal);
            const titleItems = new ItemRegistry(context.declarations.list<ItemDeclaration>(WORKBENCH_TITLEBAR_ITEMS_POINT), stateService, reportItem, context.signal);
            const activityItems = new ActivityItemRegistry(context.declarations.list<ActivityBarItemDeclaration>(WORKBENCH_ACTIVITYBAR_ITEMS_POINT), stateService, context.signal);
            const titlebarMenu = new MenuItemRegistry(context.declarations.list<TitlebarMenuItemDeclaration>(WORKBENCH_TITLEBAR_MENU_POINT), context.signal);
            const viewTitle = new MenuItemRegistry(context.declarations.list<ViewTitleItemDeclaration>(WORKBENCH_VIEW_TITLE_POINT), context.signal);
            const titlebarBook = new TitlebarBookSlot(context.declarations, reportItem);
            const chrome = createShellChrome({commands, book: titlebarBook, state: stateService, statusItems, titleItems, activityItems, titlebarMenu, viewTitle, platform: currentKeyPlatform(), signal: context.signal});
            const overlays = new OverlaySlot(context.signal);
            const OverlayHost = createOverlayHost(overlays, (message) => diagnostics.record({level: "warn", event: "workbench.overlays", message, source: {plugin: descriptor.id}}));
            const companions = new CompanionSlot(context.signal);
            const CompanionHost = createCompanionHost(companions, (message) => diagnostics.record({level: "warn", event: "workbench.companions", message, source: {plugin: descriptor.id}}));
            const marginSheets = new MarginSheets(context.signal, (message) => diagnostics.record({level: "warn", event: "workbench.margin-sheets", message, source: {plugin: descriptor.id}}));
            const views = new ViewRegistry(context.declarations.list<ViewDeclaration>(WORKBENCH_VIEWS_POINT), plugins.status === "resolved" ? plugins.instance : null, context.signal, (message) => diagnostics.record({level: "warn", event: "workbench.views", message, source: {plugin: descriptor.id}}));
            const viewContainers = viewContainerCatalog(context.declarations.list<ViewContainerDeclaration>(WORKBENCH_VIEW_CONTAINERS_POINT));
            const scenes = sceneStoreFor(project !== null).create(context, {storage, diagnostics});
            const auxiliaryHeader = auxiliaryHeaderStore.create(context, {storage, diagnostics});
            scenes.actions.acceptScenes(buildSceneCatalog(context.declarations.list<SceneDeclaration>(WORKBENCH_SCENES_POINT)));
            // 书架建好作品后带的启动场景：参数一读到就去掉；场景记录读完之后再选（记录读入会把先选的盖回去）。
            {
                const navigation = context.services.require(windowNavigationKey);
                const href = navigation.currentUrl();
                const launch = launchSceneOf(href);
                if (withoutLaunchScene(href) !== href) navigation.replaceUrl(withoutLaunchScene(href));
                if (launch !== null) {
                    let done = false;
                    const stop = watch(() => scenes.state.ready, (ready) => {
                        if (!ready || done) return;
                        done = true;
                        scenes.actions.selectScene(launch);
                        // 同步选：别处（`sceneHasHome`）看到“记录读完了”时，场景已经是要去的那个。
                    }, {immediate: true, flush: "sync"});
                    if (done) stop();
                    else context.signal.addEventListener("abort", () => stop(), {once: true});
                }
            }
            // 两份目录激活之后都不变，所以只在这里记一次（docs/specs/workbench/views.md 输出 16）；布局每次重算时不再记。
            for (const {viewId, container} of unresolvedContainerRefs(views.catalog, viewContainers)) {
                diagnostics.record({level: "warn", event: "workbench.views.container-missing", message: `视图 ${viewId} 声明的容器 ${container} 没有已接受的声明，落回它自己的隐式容器`, data: {viewId, container}, source: {plugin: descriptor.id}});
            }
            let editorSaveGate: EditorSaveGate | null = null;
            const layout = createLayoutHost(() => {
                const store = layoutDocStoreFor(project !== null).create(context, {storage, diagnostics});
                // 先交容器再交视图：没有记录时默认布局跟着两份目录重算，中间不要有“视图到了、容器还没到”的一份。
                store.actions.acceptViewContainers(viewContainers);
                store.actions.acceptViewCatalog(views.catalog);
                store.actions.acceptSaveGate({
                    pass: () => editorSaveGate?.pass() ?? Promise.resolve(true),
                    recover: () => editorSaveGate?.recover() ?? Promise.resolve(true),
                });
                // 记录读不了时回落默认树，原件不覆盖（输出见“失败与恢复”）：同一条只记一次。
                const recorded = new Set<string>();
                const stop = watch(() => store.state.problems.map((problem) => `${problem.kind}:${problem.code}${problem.kind === "unread" && problem.detail !== undefined ? ` (${problem.detail})` : ""}`), (lines) => {
                    for (const line of lines) {
                        if (recorded.has(line)) continue;
                        recorded.add(line);
                        diagnostics.record({level: "warn", event: "workbench.layout", message: line, source: {plugin: descriptor.id}});
                    }
                }, {immediate: true});
                const stopFailure = watch(() => store.state.structureFailure, (detail) => {
                    if (detail !== null) diagnostics.record({level: "warn", event: "workbench.layout.limit", message: detail, source: {plugin: descriptor.id}});
                });
                context.signal.addEventListener("abort", () => {
                    stop();
                    stopFailure();
                }, {once: true});
                return store;
            });
            const editorTabInfo = shallowRef<EditorTabInfo | null>(null);
            const sceneTabs = createSceneTabs({
                scenes,
                document: () => (layout.current.value?.state.ready === true ? layout.current.value.actions.document() : null),
                info: editorTabInfo,
                signal: context.signal,
            });
            // 双维状态（场景 / IDE 与当前场景）实时投影到布局 store，不改写底层布局记录。
            const stopSceneSync = watch(
                [() => layout.current.value, () => scenes.state.mode, () => scenes.state.activeScene, () => scenes.state.ephemeral],
                ([store, mode, activeScene, ephemeral]) => {
                    if (store === null) return;
                    store.actions.acceptSceneProjection(mode === "scene" && activeScene !== null ? {scene: activeScene, ephemeral, tabShown: sceneTabs.shown} : null);
                },
                {immediate: true},
            );
            context.signal.addEventListener("abort", () => stopSceneSync(), {once: true});
            /** 活动编辑组停着的那章正文（Markdown 文件）的地址；停在页面、别的文件上或没有打开东西时为 null。 */
            const activeManuscript = (): string | null => {
                const store = layout.current.value;
                if (store === null || !store.state.ready) return null;
                const doc = store.actions.document();
                const panel = zenEditorPanel(doc);
                const tabId = editorTabIdOf(panel === null ? "" : (doc.panels[panel]?.active ?? ""));
                const address = tabId === null ? null : (editorTabInfo.value?.address(tabId) ?? null);
                return address !== null && /\.(?:md|markdown)$/iu.test(address) ? address : null;
            };
            // 稿纸没了（正文关掉、换成别的东西）就回普通工作台：禅模式里除了它什么都没有。
            // 这里的 watch 是同步的，换一章时标签先换、记录后到：等这一轮改完再看一次。
            const stranded = (): boolean => scenes.state.zen !== null && activeManuscript() === null;
            context.onStop(watch(stranded, (now) => {
                if (now) setTimeout(() => {
                    if (!context.signal.aborted && stranded()) scenes.actions.exitZen();
                }, 0);
            }));
            // 编辑器的结构操作只在 `ready` 之后才来，那时 store 已经建好（外壳挂载时 `acquire`）。
            const editorPanels: EditorPanelsService = {
                ...sceneTabs.wrap(createEditorPanels({
                    document: () => (layout.current.value as LayoutDocStore).actions.document(),
                    rendered: () => (layout.current.value as LayoutDocStore).actions.rendered(),
                    apply: (operation, options) => (layout.current.value as LayoutDocStore).actions.apply(operation, options),
                    policy: createLayoutPolicy(),
                })),
                ready: computed(() => layout.current.value?.state.ready === true),
                acceptSaveGate: (gate) => {
                    editorSaveGate = gate;
                },
                sceneHasHome: computed(() => {
                    if (!scenes.state.ready) return null;
                    const declaration = scenes.state.mode === "scene" ? scenes.state.activeScene?.declaration : undefined;
                    return declaration?.defaultPage !== undefined || declaration?.stageSurface !== undefined;
                }),
                acceptTabInfo: (info) => {
                    editorTabInfo.value = info;
                },
                flush: () => void layout.current.value?.actions.save(),
            };
            const settings = context.services.require(settingsKey);
            // 引导里选的写作偏好是还没有场景记录与搭子记录时的缺省；没装引导插件的窗口（设置项没有被接受）用内置缺省。
            context.onStop(watch(() => ({
                mode: settings.declaration(onboardingSettings.defaultMode) === null ? "scene" as const : settings.get(onboardingSettings.defaultMode),
                assist: settings.declaration(onboardingSettings.aiAssist) === null ? "light" as const : settings.get(onboardingSettings.aiAssist),
            }), (defaults) => scenes.actions.setDefaults(defaults), {immediate: true}));
            const locale = await windowLocale(context.services, () => displayLocale(settings));
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            const navigation = context.services.require(windowNavigationKey);
            const openLocalServiceSettings = (): void => {
                void commands.execute(OPEN_SETTINGS_COMMAND, {section: LOCAL_SERVICE_SECTION, layer: "user"}, {source: "user"});
            };
            const textResolver = resolverFor(() => displayLocale(settings), text);
            const localServiceStatus = createLocalServiceStatus({
                remote: context.remote,
                serviceState: localServiceState,
                desktop,
                connection,
                currentUrl: () => navigation.currentUrl(),
                hasProject: project !== null,
                translate: (key, params) => textResolver.t(workbenchText(key, params)),
                openSettings: openLocalServiceSettings,
                signal: context.signal,
            });
            const externalQuotaSource = shallowRef<ExternalQuotaBrowserState | null>(null);
            const externalQuotaSnapshot = shallowRef<StatusBarExternalQuota | null>(null);
            let unsubscribeExternalQuota: (() => void) | null = null;
            const externalQuotaSlot: ExternalQuotaSlot = {
                attach(source) {
                    unsubscribeExternalQuota?.();
                    externalQuotaSource.value = source;
                    externalQuotaSnapshot.value = source.snapshot();
                    const off = source.subscribe(() => {
                        if (externalQuotaSource.value === source) {
                            externalQuotaSnapshot.value = source.snapshot();
                        }
                    });
                    unsubscribeExternalQuota = off;
                    return () => {
                        if (externalQuotaSource.value !== source) return;
                        off();
                        unsubscribeExternalQuota = null;
                        externalQuotaSource.value = null;
                        externalQuotaSnapshot.value = null;
                    };
                },
            };
            context.onStop(() => {
                unsubscribeExternalQuota?.();
                unsubscribeExternalQuota = null;
            });
            const themes = new ThemeCatalog(context.declarations.list<ThemeDeclaration>(WORKBENCH_THEMES_POINT), (plugin, path) => (plugin === USER_THEME_PLUGIN ? userThemeAssetUrl(path) : pluginFiles.status === "resolved" ? pluginFiles.instance.fileUrl(plugin, path) : null), (id) => diagnostics.record({level: "warn", event: "workbench.theme.unknown", message: `设置里的主题 ${id} 没有已接受的贡献，退回下一层`, data: {id}}), {
                report: (providerId, problem) => diagnostics.record({level: "warn", event: "workbench.theme.scene-provider", message: `场景提供者 ${providerId} 画不出场景图，用后备图：${problem}`, data: {providerId}}),
                ignoredFields: (id, plugin, fields) => diagnostics.record({level: "warn", event: "workbench.theme.unknown-fields", message: `主题 ${id} 里有不认识的字段，已忽略：${fields.join("、")}`, data: {id, fields: [...fields]}, source: {plugin}}),
            });
            // 页面（窗口）结束时取消场景提供者在飞的请求、撤销画出来的对象 URL。
            context.signal.addEventListener("abort", () => themes.dispose(), {once: true});
            // “我的主题”：Storage 用户记录的投影，进同一个主题目录；别的窗口保存的新值在没有本窗口排队的修改时采纳。
            const userThemes = userThemesStore.create(context, {storage, diagnostics});
            const reportedUserThemes = new Set<string>();
            const stopUserThemes = [
                watch(() => userThemes.state.themes.display.themes, (items) => themes.setUserThemes(items, (id, problem) => {
                    if (reportedUserThemes.has(`${id}:${problem}`)) return;
                    reportedUserThemes.add(`${id}:${problem}`);
                    diagnostics.record({level: "warn", event: "workbench.theme.user-invalid", message: `我的主题 ${id} 不合格，不进主题列表：${problem}`, data: {id}});
                }), {immediate: true}),
                // 别的窗口保存了新值（base 变）或本窗口排队的修改写完了（queue 归零）：都可能轮到采纳，只盯 base 会在有排队修改时错过它。
                watch(() => [userThemes.state.themes.base, userThemes.state.themes.queue], () => userThemes.actions.adoptConfirmed()),
            ];
            context.signal.addEventListener("abort", () => { for (const stop of stopUserThemes) stop(); }, {once: true});
            // 当前生效的明暗：`system` 按系统偏好换成亮或暗。
            const resolvedAppearance = (): "light" | "dark" => {
                const setting = settings.get(appearanceSetting);
                const media = (globalThis as {matchMedia?: (query: string) => {readonly matches: boolean}}).matchMedia;
                return setting === "system" ? (media?.("(prefers-color-scheme: dark)").matches === true ? "dark" : "light") : setting;
            };
            // 主题编辑器：页签与浮动窗口共用一份模型（docs/specs/theme/editor.md 输出 1）；入口停止时预览一并清掉。
            const editorSession = new ThemeEditorSession({
                store: userThemes,
                catalog: themes,
                newId: () => crypto.randomUUID(),
                // 打开时取当前生效的明暗，初始预览不改变眼前的明暗。
                currentAppearance: resolvedAppearance,
            });
            context.signal.addEventListener("abort", () => editorSession.dispose(), {once: true});
            const effectiveTheme = (): string => {
                const inspected = settings.inspect(themeSetting);
                return themes.effectiveId([inspected.value as string, inspected.user?.status === "ok" || inspected.user?.status === "invalid" ? inspected.user.value as string | undefined : undefined]);
            };
            // 编辑器开着时预览取它顶部选的明暗与主题（docs/specs/theme/editor.md 输出 4）；关掉后回到设置里选的。
            const appearance = computed(() => themes.preview?.appearance ?? settings.get(appearanceSetting));
            const homeSlot = new HomeSlot(context.declarations, (message) => diagnostics.record({level: "warn", event: "workbench.home", message, source: {plugin: descriptor.id}}));
            // 通知队列与入口同寿：入口停止时清空，计时器不留到下一代。
            const notifications = createNotifications((message) => diagnostics.record({level: "warn", event: "workbench.notifications", message, source: {plugin: descriptor.id}}), text);
            context.signal.addEventListener("abort", () => notifications.dispose(), {once: true});
            const publicState = bindingsOf(workbenchState, workbenchStateBindings(layout.current, scenes));
            const notificationStateBindings = bindingsOf(notificationState, {hasNotifications: computed(() => notifications.center.entries.value.length > 0)});

            // 短名只给页面根的标记与“有没有项目”的判断用；界面上显示书名（窗口的显示名，见 nbook/shared/projects）。
            const projectName = project?.name ?? null;
            const projectTitle = project?.title ?? null;
            let movePaneFocus: PaneFocusMover | null = null;
            /** 收起的写作助手在右下角占的高度（外壳量出来交回），通知整列让到它上面。 */
            const companionCorner = shallowRef(0);
            /** 禅模式顶上那条的“版面”与稿纸两边的把手：改的就是设置，下次打开还是这样。没写成时说一声，按钮照设置里的旧值画。 */
            const setZenPage = (patch: {readonly paper?: ZenPaper; readonly chars?: LineChars | null; readonly focusParagraph?: boolean; readonly centerLine?: boolean}): void => {
                const save = async <T>(setting: SettingDefinition<T>, value: NoInfer<T> | undefined): Promise<void> => {
                    if (value === undefined) return;
                    const written = await settings.update(setting, value, {layer: "user"});
                    if (!written.ok) notifications.notify({tone: "error", title: workbenchText("shell.zen.saveFailed"), message: settingsFailureRef(written.code)});
                };
                void save(zenPaperSetting, patch.paper);
                // 只挑了档位（没带字数）时丢掉拖出来的字数。
                void save(zenLineCharsSetting, patch.chars === undefined && patch.paper === undefined ? undefined : (patch.chars ?? "preset"));
                void save(zenFocusParagraphSetting, patch.focusParagraph);
                void save(zenCenterLineSetting, patch.centerLine);
            };
            const workbenchPages = createWorkbenchPages({
                // 文档根的设置与外壳由页面自己加载，挂上后页面根才标 `data-page-rendered`（home-page.ts）。
                document: {load: async () => (await import("./document/WorkbenchDocument.vue")).default, props: () => ({locale, appearance, resolveTheme: (resolved: "light" | "dark") => themes.resolve(themes.preview?.id ?? effectiveTheme(), resolved, themes.preview?.working ?? agentWorking())})},
                // 布局 store 在要显示外壳时才创建：首页贡献在场的 `/` 页与直接打开 Lab 的窗口都不读产品布局记录。开始加载外壳时就
                // 创建、开始读布局记录，与下载外壳代码并行：等外壳挂上才读的话，每次打开都先按缺省布局画出来（Spec 失败表的“记录
                // 未读完”），记录到了再变过去，侧栏、面板从缺省尺寸动画收起，缺省可见的视图也被加载。
                shell: {load: async () => {
                    layout.acquire();
                    return (await import("./components/WorkbenchShell.vue")).default;
                }, props: () => ({layout: layout.acquire(), scenes, auxiliaryHeader, sceneTabs, commands, views, editorArea, companions, companionHost: CompanionHost, marginSheets, reportCompanionCorner: (reserve: number) => {
                    companionCorner.value = reserve;
                }, chrome, appearance: resolvedAppearance(), project: projectTitle, sceneTransition: settings.get(sceneTransitionSetting), dropSectors: settings.get(dropSectorsSetting), dragFeel: settings.get(dragFeelSetting), dragCardShrink: settings.get(dragCardShrinkSetting), dragCardRefresh: settings.get(dragCardRefreshSetting), dropSplit: settings.get(dropSplitSetting), zenPaper: settings.get(zenPaperSetting), zenLineChars: settings.get(zenLineCharsSetting), zenFocusParagraph: settings.get(zenFocusParagraphSetting), zenCenterLine: settings.get(zenCenterLineSetting), setZenPage, unreadNotifications: notifications.center.unread.value, externalQuota: externalQuotaSnapshot.value, onRefreshExternalQuota: () => void externalQuotaSource.value?.refresh(), onOpenExternalQuotaSettings: () => externalQuotaSource.value?.openSettings(), localService: localServiceStatus.state.value, onAdoptLocalService: () => void localServiceStatus.adopt(), onOpenLocalServiceSettings: openLocalServiceSettings, attachPaneFocus: (move: PaneFocusMover) => {
                    movePaneFocus = move;
                    return () => {
                        // 只清自己：外壳重挂的先后可能反过来，不把新外壳交的清掉。
                        if (movePaneFocus === move) movePaneFocus = null;
                    };
                }, reportGridIssues: (issues: readonly WorkbenchGridIssue[]) => recordGridIssues(diagnostics, issues, descriptor.id)})},
                renderCommandHost: () => h(CommandHost, {commands, report, notify: (input: NotificationInput) => void notifications.notify(input), attach: (host: PaletteHost) => palettes.attach(host)}),
                renderNotifications: () => h(Notifications, {queue: notifications.queue, cornerReserve: companionCorner.value}),
                renderOverlays: () => h(OverlayHost),
                projectName,
                home: homeSlot,
                reportHome: (message) => diagnostics.record({level: "warn", event: "workbench.home", message, source: {plugin: descriptor.id}}),
                // 入口停止后（窗口整页离开、实例停止）外壳还在加载会被正在停止的 store 拒绝：那是页面在离开，不是加载失败。
                reportPart: (message) => diagnostics.record({level: context.signal.aborted ? "debug" : "error", event: "workbench.page", message, source: {plugin: descriptor.id}}),
            });
            const pages = new PageTable([
                {path: "/", title: "NeuroBook", load: async () => workbenchPages.home},
                {path: WORKBENCH_PATH, title: "NeuroBook", load: async () => workbenchPages.workbench},
            ]);
            return {
                services: [
                    provideService(workbenchRootKey, {pages: () => pages.list()}),
                    provideService(quickPickKey, palettes.quickPick),
                    provideService(notificationsKey, {notify: (input) => notifications.notify(input)}),
                    provideService(editorPanelsKey, editorPanels),
                    provideService(externalQuotaSlotKey, externalQuotaSlot),
                    provideService(workbenchCatalogKey, createWorkbenchCatalog({
                        document: () => layout.current.value?.actions.document() ?? null,
                        views: views.catalog,
                        containers: viewContainers,
                        activityItems: context.declarations.list<ActivityBarItemDeclaration>(WORKBENCH_ACTIVITYBAR_ITEMS_POINT),
                        viewTitleItems: context.declarations.list<ViewTitleItemDeclaration>(WORKBENCH_VIEW_TITLE_POINT),
                        text: resolverFor(() => displayLocale(settings), text),
                    })),
                ],
                receivers: {[WORKBENCH_THEMES_POINT]: themes.receiver(), [WORKBENCH_THEME_SCENES_POINT]: themes.sceneReceiver(), [WORKBENCH_PAGES_POINT]: pages.receiver(), [WORKBENCH_VIEWS_POINT]: views.receiver(), [WORKBENCH_EDITOR_AREA_POINT]: editorArea.receiver(), [WORKBENCH_STATUSBAR_ITEMS_POINT]: statusItems.receiver(), [WORKBENCH_TITLEBAR_ITEMS_POINT]: titleItems.receiver(), [WORKBENCH_ACTIVITYBAR_ITEMS_POINT]: activityItems.receiver(), [WORKBENCH_OVERLAYS_POINT]: overlays.receiver(), [WORKBENCH_COMPANIONS_POINT]: companions.receiver(), [WORKBENCH_MARGIN_SHEETS_POINT]: marginSheets.receiver(), [WORKBENCH_HOME_POINT]: homeSlot.receiver(), [WORKBENCH_TITLEBAR_BOOK_POINT]: titlebarBook.receiver(), [WORKBENCH_TITLEBAR_MENU_POINT]: titlebarMenu.receiver(), [WORKBENCH_VIEW_TITLE_POINT]: viewTitle.receiver()},
                contributions: {
                    [SETTINGS_CHOICES_POINT]: {[THEME_CHOICES_PROVIDER]: {source: () => computed(() => ({status: "ready" as const, items: themes.list.map((entry) => ({value: entry.id, label: entry.plugin === USER_THEME_PLUGIN ? `${text.t(entry.declaration.title)} · ${text.t(workbenchText("themes.mine"))}` : text.t(entry.declaration.title)}))}))}},
                    [WORKBENCH_ACTIVITYBAR_ITEMS_POINT]: {[PROFILE_ITEM]: NO_IMPLEMENTATION},
                    [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(WORKBENCH_TITLEBAR_MENU_ITEMS),
                    [EDITOR_PAGES_POINT]: {[THEME_EDITOR_PAGE_ID]: themeEditorPage(editorSession, () => themes.list)},
                    [WORKBENCH_OVERLAYS_POINT]: {[THEME_EDITOR_OVERLAY]: themeEditorOverlay(editorSession, () => themes.list)},
                    [SETTINGS_PAGES_POINT]: {[THEME_SETTINGS_PAGE]: settingsPage(async () => (await import("./components/theme-editor/ThemeSettingsPage.vue")).default, () => ({
                        settings,
                        themes: themes.list,
                        currentId: effectiveTheme(),
                        onOpen: (where: "tab" | "floating") => void (where === "tab" ? openThemeEditorFromSettings(commands, editorSession) : commands.execute(OPEN_THEME_EDITOR_FLOATING_COMMAND, {}, {source: "user"})),
                    }))},
                    [COMMANDS_POINT]: {[OPEN_COMMANDS_ID]: palettes.command, ...themeCommands(settings, palettes.quickPick, text, themes), ...themeEditorCommands(commands, editorSession), ...panelCommands(() => layout.current.value), ...partCommands(() => layout.current.value, palettes.quickPick, scenes), ...sceneCommands(() => layout.current.value, scenes, palettes.quickPick, () => companions.available(), (sheetId) => marginSheets.component(sheetId) !== null, () => activeManuscript() !== null), ...paneFocusCommands(() => movePaneFocus), ...viewCommands(() => layout.current.value, palettes.quickPick, scenes, () => companions.available()), ...appCommands(context.services.require(windowNavigationKey)), ...notificationCommands(notifications.center)},
                    // 计数读中心的未读数，不加载视图（views.md 输出 17）。
                    [WORKBENCH_VIEWS_POINT]: {[NOTIFICATIONS_VIEW]: {...NOTIFICATIONS_VIEW_CONTRIBUTION.implementation(() => ({center: notifications.center})), badge: () => notifications.center.unread.value}},
                    [PUBLIC_STATE_POINT]: Object.fromEntries([...publicState.bindings, ...notificationStateBindings.bindings]),
                },
            };
        },
    })],
};
