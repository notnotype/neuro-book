/**
 * `nbook.projects` 浏览器入口：向命令系统贡献“打开项目”与“欢迎”，向工作台的 `workbench.home` 贡献书架页、向编辑器的
 * `editor.pages` 贡献欢迎页，向设置窗口贡献“作品”分区（docs/specs/workbench/bookshelf.md）。选择候选用工作台的选择服务
 * （命令面板的选择模式），整页导航与新标签页用宿主能力 `windowNavigationKey`。
 */

import {Type} from "typebox";
import {computed, defineComponent, h} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {COMMANDS_POINT, commandServiceKey, currentKeyPlatform, formatKeybinding, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_PAGES_POINT, SETTINGS_WINDOW_OPEN_KEY, settingsCatalogKey, settingsKey} from "nbook/plugins/settings/shared/contracts";
import type {SettingsPageImplementation} from "nbook/plugins/settings/web/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {notificationsKey, quickPickKey, WORKBENCH_HOME_POINT, WORKBENCH_OVERLAYS_POINT, WORKBENCH_TITLEBAR_BOOK_POINT, WORKBENCH_TITLEBAR_MENU_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {OverlayDeclaration, TitlebarBookDeclaration, TitlebarMenuItemDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {HomeDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {TitlebarBookImplementation, WorkbenchHomeImplementation, WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {clockKey, windowNavigationKey} from "nbook/shared/host";
import {createComponentSlot} from "nbook/web/component-slot";
import {windowProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {BACK_TO_SHELF_COMMAND, BOOK_INFO_COMMAND, projectsRemoteContract} from "../shared/contracts";
import {projectCoverUrl} from "../shared/cover";
import {projectsText} from "../shared/text";
import {projectUrl} from "../shared/project-url";
import {bookPagesPoint, PROJECTS_BOOK_PAGES_POINT} from "../shared/book-pages";
import {accountPoint, PROJECTS_ACCOUNT_POINT} from "../shared/account";
import {openingPoint, PROJECTS_OPENING_POINT} from "../shared/opening";
import {deskPoint, PROJECTS_DESK_POINT} from "../shared/desk";
import {bookshelfKey, PROJECTS_SHELF_ENTRY_POINT, shelfEntryPoint} from "../shared/shelf-entry";
import {createBookshelfHome} from "./bookshelf-home";
import {createBookInfo} from "./book-info";
import {createDeskSlot} from "./desk";
import {browseDirectory} from "./browse";
import {OPEN_PROJECT_COMMAND, OPEN_PROJECT_DECLARATION, openProject} from "./open-project";
import type {OpenProjectHost} from "./open-project";
import {createShelfPage} from "./shelf-page";
import type {CoverTransport, CoverTransportResult, ShelfPage} from "./shelf-page";
import {shelfPreferencesStore} from "./shelf-preferences";
import type {ShelfPreferencesStore} from "./shelf-preferences";
import {createWorksPage, WORKS_SECTION, WORKS_SECTION_DECLARATION} from "./works-section";
import {createWelcomeHost, WELCOME_PAGE_ID} from "./welcome";

const DECLARATION: WrittenCommandDeclaration = {...OPEN_PROJECT_DECLARATION, args: Type.Object({}, {additionalProperties: false})};
/** “回到书架”：只离开当前页面、不改数据（read）；整页导航会打断 Agent 所在的窗口，同“打开项目”不给 Agent。 */
const BACK_TO_SHELF_DECLARATION: WrittenCommandDeclaration = {
    category: projectsText("commands.nbook.project.back-to-shelf.category"),
    description: "Leave the work open in this window and go back to the bookshelf. The page reloads; unsaved changes are guarded by the editor's leave prompt.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "read",
    expose: {agent: "never"},
};

/** 书籍信息窗口：只打开窗口，不改数据；它是给人看的窗口，不给 Agent。 */
const BOOK_INFO_DECLARATION: WrittenCommandDeclaration = {
    category: projectsText("commands.nbook.project.book-info.category"),
    description: "Open the book info window of the work in this window, or ask it to close when it is already open: title, description, color, cover, story time, per-book settings, files and export.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "read",
    expose: {agent: "never"},
};
export const BOOK_INFO_OVERLAY = "nbook.projects.book-info";
const BOOK_INFO_OVERLAY_DECLARATION: OverlayDeclaration = {};
const TITLEBAR_BOOK_DECLARATION: TitlebarBookDeclaration = {command: BOOK_INFO_COMMAND};
/** 设置窗口里“设置文件”那一节。 */
const SETTINGS_FILE_SECTION = "file";

export const BOOKSHELF_HOME_ID = "nbook.projects.bookshelf";
/** 标题省略，登记时补成约定键 `home.bookshelf.title`。 */
const HOME_DECLARATION: Written<HomeDeclaration, "title"> = {};

/** “帮助 > 欢迎”与命令面板打开欢迎页的命令。 */
export const WELCOME_COMMAND = "nbook.help.welcome";

/** 标题栏菜单里归作品插件的条目（docs/specs/ui/workbench-shell.md 外壳四输出 29）：文件组的打开项目、帮助组的欢迎。 */
const TITLEBAR_MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    {id: "nbook.projects.menu.open", declaration: {group: "file", section: "1_open", command: OPEN_PROJECT_COMMAND}},
    // 同节同序时按 id 排，不写 order 会排到“打开项目”前面。
    {id: "nbook.projects.menu.shelf", declaration: {group: "file", section: "1_open", order: 1, command: BACK_TO_SHELF_COMMAND}},
    {id: "nbook.projects.menu.welcome", declaration: {group: "help", section: "1_help", order: 1, command: WELCOME_COMMAND}},
];
const WELCOME_DECLARATION: WrittenCommandDeclaration = {
    category: projectsText("commands.nbook.help.welcome.category"),
    description: "Open the welcome page of the work in this window: overview, new chapter, recent files and getting-started tips.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "read",
    expose: {agent: "never"},
};
/** 作品第一次在本窗口打开时自动打开（docs/specs/workbench/editor.md 输出 33）。 */
const WELCOME_PAGE: Written<EditorPageDeclaration, "title"> = {icon: "i-lucide-book-open", openOnFirstVisit: true, scene: true};

/** 命令面板的命令（与工作台的命令搜索同一条）：欢迎页的入门提示显示它的快捷键。 */
const OPEN_COMMANDS_ID = "nbook.quick-open.open-commands";

export const projectsBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [deskPoint, accountPoint, openingPoint, shelfEntryPoint, bookPagesPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        // 命令随贡献方入口激活才进命令表（还没有按命令触发的激活事件）：启动即激活，面板里才列得出“打开项目”。
        activationEvents: ["onStartup"],
        receives: [PROJECTS_DESK_POINT, PROJECTS_ACCOUNT_POINT, PROJECTS_OPENING_POINT, PROJECTS_SHELF_ENTRY_POINT, PROJECTS_BOOK_PAGES_POINT],
        provides: [bookshelfKey],
        dependencies: [{key: diagnosticsKey}, {key: quickPickKey}, {key: windowNavigationKey}, {key: settingsKey}, {key: storageKey}, {key: clockKey}, {key: notificationsKey}, {key: commandServiceKey}, {key: publicStateKey}, {key: windowProjectKey}, {key: filesKey, required: false}, {key: settingsCatalogKey, required: false}, {key: windowTextKey, required: false}],
        contributions: [
            {capability: COMMANDS_POINT, id: OPEN_PROJECT_COMMAND, declaration: DECLARATION},
            {capability: COMMANDS_POINT, id: BACK_TO_SHELF_COMMAND, declaration: BACK_TO_SHELF_DECLARATION},
            {capability: COMMANDS_POINT, id: WELCOME_COMMAND, declaration: WELCOME_DECLARATION},
            {capability: COMMANDS_POINT, id: BOOK_INFO_COMMAND, declaration: BOOK_INFO_DECLARATION},
            {capability: WORKBENCH_OVERLAYS_POINT, id: BOOK_INFO_OVERLAY, declaration: BOOK_INFO_OVERLAY_DECLARATION},
            {capability: WORKBENCH_TITLEBAR_BOOK_POINT, id: BOOK_INFO_OVERLAY, declaration: TITLEBAR_BOOK_DECLARATION},
            ...TITLEBAR_MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
            {capability: WORKBENCH_HOME_POINT, id: BOOKSHELF_HOME_ID, declaration: HOME_DECLARATION},
            {capability: SETTINGS_PAGES_POINT, id: WORKS_SECTION, declaration: WORKS_SECTION_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: WELCOME_PAGE_ID, declaration: WELCOME_PAGE},
        ],
        activate: async (context) => {
            const quickPick = context.services.require(quickPickKey);
            const navigation = context.services.require(windowNavigationKey);
            const remote = context.remote.use(projectsRemoteContract);
            const settings = context.services.require(settingsKey);
            const diagnostics = context.services.require(diagnosticsKey);
            const storage = context.services.require(storageKey);
            const clock = context.services.require(clockKey);
            const notifications = context.services.require(notificationsKey);
            const commands = context.services.require(commandServiceKey);
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            const state = context.services.require(publicStateKey);
            // 书架右上角的齿轮按下与否：读设置插件的公开键，与工作台标题栏的齿轮同一个来源。
            const settingsOpen = computed(() => {
                const read = state.read(SETTINGS_WINDOW_OPEN_KEY);
                return read.status === "ready" && read.value === true;
            });
            const host: OpenProjectHost = {
                remote,
                quickPick,
                navigateDocument: (href) => navigation.navigateDocument(href),
                text,
                recordFailure: (reason, detail) => diagnostics.record({level: "info", event: "projects.register-failed", message: "Registering the project failed", data: {reason, detail}, source: {plugin: descriptor.id}}),
            };
            // 偏好记录在书架第一次渲染时才打开：绑定了项目的窗口不读它。
            let store: ShelfPreferencesStore | null = null;
            const preferences = (): ShelfPreferencesStore => (store ??= shelfPreferencesStore.create(context, {storage, diagnostics}));
            // 案头看板娘那一格的贡献（bookshelf.md 输出 22）：书架画出来时才加载贡献方的组件。
            const desk = createDeskSlot((event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}));
            // 右上角头像位的贡献（bookshelf.md 输出 1）：同样书架画出来时才加载贡献方的组件。
            const account = createComponentSlot(PROJECTS_ACCOUNT_POINT, (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}));
            // “一起开书”的贡献（bookshelf.md 输出 29）。
            const opening = createComponentSlot(PROJECTS_OPENING_POINT, (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}));
            const shelfEntry = createComponentSlot(PROJECTS_SHELF_ENTRY_POINT, (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}));
            /** 画着的书架页；别的插件建了作品后经 `bookshelfKey` 让它们重取。 */
            const shelfPages = new Set<ShelfPage>();
            const home: WorkbenchHomeImplementation = {
                load: async () => createBookshelfHome({
                    component: (await import("./components/BookshelfHost.vue")).default,
                    settingsOpen,
                    desk,
                    account,
                    opening,
                    shelfEntry,
                    mounted: (page) => {
                        shelfPages.add(page);
                        return () => shelfPages.delete(page);
                    },
                    createPage: () => createShelfPage({
                        remote,
                        clock,
                        text,
                        preferences: {
                            view: computed(() => preferences().state.preferences.display.view),
                            sort: computed(() => preferences().state.preferences.display.sort),
                            setView: (view) => preferences().actions.setView(view),
                            setSort: (sort) => preferences().actions.setSort(sort),
                        },
                        settings,
                        navigation,
                        notifications,
                        cover: coverTransport(),
                        commands: {execute: async (id, args) => {
                            const result = await commands.execute(id, args, {source: "user"});
                            return result.ok ? {ok: true} : {ok: false, reason: text.t(result.reason)};
                        }},
                        report: (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}),
                    }),
                }),
            };
            const works: SettingsPageImplementation = {
                // 设置窗口第一次显示“作品”分区时才调用。
                load: async () => createWorksPage({
                    component: (await import("./components/WorksSettingsPage.vue")).default,
                    settings,
                    source: {list: (path) => browseDirectory(remote, path, text)},
                    // 取不到时页面原位写一句淡色的说明，不发通知（bookshelf.md 输出 21），这里只记诊断。
                    library: async () => {
                        const result = await remote.library({});
                        if (result.ok) return result.value;
                        diagnostics.record({level: "warn", event: "projects.library-failed", message: `Reading the library folder failed: ${result.code}`, source: {plugin: descriptor.id}});
                        return null;
                    },
                    notifications,
                    text,
                    report: (setting, message) => diagnostics.record({level: "warn", event: setting === "library" ? "projects.library-not-saved" : "projects.startup-open-not-saved", message, source: {plugin: descriptor.id}}),
                }),
            };
            const project = context.services.require(windowProjectKey).project;
            // 记成“上次的作品”，给启动时的 `resume` 路由用（docs/specs/runtime/projects.md 的“最近打开”）。不等它：没记上只少一个
            // 启动时的提示，窗口照常。
            if (project !== null) {
                void remote.opened({id: project.id}).then((result) => {
                    if (!result.ok) diagnostics.record({level: "warn", event: "projects.opened-not-recorded", message: "没记上上次的作品", data: {code: result.code}, source: {plugin: descriptor.id}});
                });
            }
            // 没有绑定作品的窗口（书架）没有书可说：命令说明原因，标题栏不画书，浮层不画东西，交来的分区收下但没人画。
            const bookInfo = createBookInfo({
                project: project ?? {id: "", title: ""},
                remote,
                cover: coverTransport(),
                text,
                report: (event, message) => diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}}),
            });
            // 标题栏的小书一画出来就要颜色。
            if (project !== null) void bookInfo.refresh();
            const run = (id: string, args: unknown = {}): void => {
                void commands.execute(id, args, {source: "user"}).then((result) => {
                    if (!result.ok) notifications.notify({tone: "warning", message: result.reason});
                });
            };
            const catalog = await context.services.resolve(settingsCatalogKey);
            const bookInfoOverlay: WorkbenchOverlayImplementation = {
                load: async () => {
                    const BookInfoDialog = (await import("./components/BookInfoDialog.vue")).default;
                    return defineComponent({name: "BookInfoOverlay", setup: () => () => (project === null ? null : h(BookInfoDialog, {
                        model: bookInfo,
                        openSettingsFile: () => run(OPEN_SETTINGS_COMMAND, {layer: "project", section: SETTINGS_FILE_SECTION}),
                        openProject: () => run(OPEN_PROJECT_COMMAND),
                        backToShelf: () => run(BACK_TO_SHELF_COMMAND),
                        readSettings: async () => (catalog.status === "resolved" ? catalog.instance.projectFile() : null),
                    }))});
                },
            };
            const titlebarBook: TitlebarBookImplementation = {
                book: () => (project === null ? null : {title: bookInfo.title.value, color: bookInfo.color.value, open: bookInfo.open.value, out: bookInfo.out.value}),
            };
            // 欢迎页的快捷入口与“新建章节”要文件服务；书架不要，没有装文件插件的窗口照样有书架。
            const files = await context.services.resolve(filesKey);
            const welcome: EditorPageImplementation = {
                load: async () => createWelcomeHost({
                    component: (await import("./components/WelcomePage.vue")).default,
                    project: project === null ? null : {id: project.id, title: project.title},
                    current: () => (bookInfo.item.value === null ? null : {title: bookInfo.title.value, description: bookInfo.item.value.description}),
                    remote,
                    files: files.status === "resolved" ? files.instance : null,
                    commands,
                    text,
                    now: () => clock.now(),
                    shortcut: () => {
                        const command = commands.get(OPEN_COMMANDS_ID);
                        return command.ok && command.value.keybinding !== undefined ? formatKeybinding(command.value.keybinding, currentKeyPlatform()) : null;
                    },
                    report: (message) => diagnostics.record({level: "warn", event: "projects.welcome", message, source: {plugin: descriptor.id}}),
                }),
            };
            return {receivers: {[PROJECTS_DESK_POINT]: desk.receiver, [PROJECTS_ACCOUNT_POINT]: account.receiver, [PROJECTS_OPENING_POINT]: opening.receiver, [PROJECTS_SHELF_ENTRY_POINT]: shelfEntry.receiver, [PROJECTS_BOOK_PAGES_POINT]: bookInfo.receiver(context.declarations)}, services: [provideService(bookshelfKey, {
                refresh: () => {
                    for (const page of shelfPages) void page.refresh(true);
                },
                open: (id) => navigation.navigateDocument(projectUrl(id)),
            })], contributions: {
                [COMMANDS_POINT]: {
                    [OPEN_PROJECT_COMMAND]: {run: () => openProject(host)},
                    // 与欢迎页原来的“回到书架”同一个动作；离开时的未保存保护是编辑器的 beforeunload（shared/host.ts 的 WindowNavigation）。
                    [BACK_TO_SHELF_COMMAND]: {run: () => {
                        navigation.navigateDocument("/");
                        return {ok: true, value: null};
                    }},
                    [BOOK_INFO_COMMAND]: {run: () => {
                        if (project === null) return {ok: false, code: "unavailable", reason: projectsText("bookInfo.noBook")};
                        bookInfo.toggle();
                        return {ok: true, value: null};
                    }},
                    [WELCOME_COMMAND]: {run: () => commands.execute(OPEN_PAGE_COMMAND, {id: WELCOME_PAGE_ID}, {source: "user"})},
                },
                [WORKBENCH_OVERLAYS_POINT]: {[BOOK_INFO_OVERLAY]: bookInfoOverlay},
                [WORKBENCH_TITLEBAR_BOOK_POINT]: {[BOOK_INFO_OVERLAY]: titlebarBook},
                [WORKBENCH_HOME_POINT]: {[BOOKSHELF_HOME_ID]: home},
                [EDITOR_PAGES_POINT]: {[WELCOME_PAGE_ID]: welcome},
                [SETTINGS_PAGES_POINT]: {[WORKS_SECTION]: works},
                [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(TITLEBAR_MENU_ITEMS),
            }};
        },
    })],
};

/** 封面经服务端入口的 HTTP 路由（docs/specs/runtime/projects.md 输出第 21 条）：同源，浏览器直接 fetch。 */
function coverTransport(): CoverTransport {
    const failure = async (response: Response): Promise<CoverTransportResult> => {
        const body = await response.json().catch(() => null) as {readonly code?: string; readonly detail?: string} | null;
        return {ok: false, code: body?.code ?? String(response.status), detail: body?.detail ?? response.statusText};
    };
    const url = (id: string): string => projectCoverUrl(id, "").split("?")[0] ?? "";
    return {
        upload: async (id, file) => {
            const form = new FormData();
            form.set("file", file, file.name);
            try {
                const response = await fetch(url(id), {method: "PUT", body: form});
                return response.ok ? {ok: true} : failure(response);
            } catch (error) {
                return {ok: false, code: "network", detail: error instanceof Error ? error.message : String(error)};
            }
        },
        remove: async (id) => {
            try {
                const response = await fetch(url(id), {method: "DELETE"});
                return response.ok ? {ok: true} : failure(response);
            } catch (error) {
                return {ok: false, code: "network", detail: error instanceof Error ? error.message : String(error)};
            }
        },
    };
}
