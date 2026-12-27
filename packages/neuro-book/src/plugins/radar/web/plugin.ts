/**
 * `nbook.radar` 浏览器入口（docs/specs/radar/dashboard-ui.md）：
 * - 绑定 `nbook.radar/radar` 远程客户端并作为 `radarBrowserClientKey` 暴露；
 * - 向工作台贡献主看板编辑页 `nbook.radar.dashboard`、活动栏侧栏视图 `nbook.radar.navigator`（归属顶层容器 `nbook.radar.container`）
 *   以及无作品书架态全屏叠层 `nbook.radar.overlay`（不破坏默认写作景、活动栏底部既有三项与标题栏菜单）；
 * - 实装 `nbook.radar.open` 与 `nbook.radar.open-run-status` 两条命令；
 * - 看板列可见性与副栏宽度偏好经 `nbook.storage` 用户本地记录持久化（零裸 `localStorage` 读写）；
 * - 对接零竞品污染立项建书（`projectsRemoteContract.create` + `nbook.radar.genesis-notes` 双轨便签段）、
 *   星河开书草稿同步（`bookOpeningHandoffKey`，保护手定字段）与带预览 Agent 会话深析（`agentSessionsContract.startTask`）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {ref} from "vue";

import {agentSessionsContract, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import {bookOpeningHandoffKey} from "nbook/plugins/book-opening/shared/contracts";
import {COMMANDS_POINT, commandServiceKey, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {bookshelfKey, PROJECTS_SHELF_ENTRY_POINT, projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {
    notificationsKey,
    WORKBENCH_OVERLAYS_POINT,
    WORKBENCH_TITLEBAR_MENU_POINT,
    WORKBENCH_VIEWS_POINT,
} from "nbook/plugins/workbench/shared/contracts";
import type {ViewDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {ViewImplementation, WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {ComponentSlotImplementation} from "nbook/shared/component-slot";
import type {Written} from "nbook/shared/convention-keys";
import {windowProjectKey} from "nbook/shared/projects";
import {defineRecord} from "nbook/shared/storage";

import {descriptor} from "../plugin";
import {
    RADAR_DASHBOARD_VIEW_ID,
    RADAR_GENESIS_NOTES_SECTION_ID,
    RADAR_OPEN_COMMAND,
    RADAR_OPEN_RUN_STATUS_COMMAND,
    RADAR_OVERLAY_ID,
    RADAR_SETTINGS_SECTION,
    RADAR_SIDEBAR_VIEW_ID,
    RADAR_VIEW_CONTAINER,
    radarBrowserClientKey,
    radarContract,
} from "../shared/contracts";
import {radarText} from "../shared/text";
import {radarMessages} from "./messages";
import {
    createBrowserClientAdapter,
    createRadarDashboardController,
    type RadarUiPreferences,
} from "./dashboard-controller";

const OpenRadarArgsSchema = Type.Object({
    platform: Type.Optional(Type.String({maxLength: 32})),
    watchlistOnly: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

const OpenRunStatusArgsSchema = Type.Object({
    runId: Type.Optional(Type.String({maxLength: 200})),
}, {additionalProperties: false});

const RadarPrefsRecordSchema = Type.Object({
    visibleMetricsByPlatform: Type.Record(Type.String(), Type.Array(Type.String())),
    dossierWidthPx: Type.Integer({minimum: 320, maximum: 640}),
    dossierCollapsed: Type.Boolean(),
}, {additionalProperties: false});

const RADAR_UI_PREFS_RECORD = defineRecord({
    key: "radar.dashboard-prefs",
    scope: "user",
    locality: "local",
    version: 1,
    schema: RadarPrefsRecordSchema,
});

/** 书架顶栏的扫榜入口（docs/specs/radar/dashboard-ui.md 的“入口”）。 */
const SHELF_ENTRY_ID = "nbook.radar.shelf-entry";
/** 作品里的入口放进标题栏菜单的“视图”组：写作场景没有顶栏，作品菜单里能找到。 */
const MENU_ITEMS = [{id: "nbook.radar.menu.open", declaration: {group: "view", section: "5_market", command: RADAR_OPEN_COMMAND}}] as const;

const DASHBOARD_PAGE_DECLARATION: Written<EditorPageDeclaration, "title"> = {
    icon: "i-lucide-radar",
    instances: false,
    restore: true,
};

const SIDEBAR_VIEW_DECLARATION: Written<ViewDeclaration, "title"> = {
    icon: "i-lucide-radar",
    location: "sidebar",
    container: RADAR_VIEW_CONTAINER,
    order: 10,
    layout: "fill",
    revealRegion: false,
    minimumSize: {width: 220, height: 180},
};

const OPEN_COMMAND_DECLARATION: WrittenCommandDeclaration = {
    category: radarText("commands.category"),
    description: "Open Rank Radar market research dashboard",
    args: OpenRadarArgsSchema,
    effect: "read",
};

const OPEN_STATUS_COMMAND_DECLARATION: WrittenCommandDeclaration = {
    category: radarText("commands.category"),
    description: "Inspect Rank Radar collection run status and verification channel",
    args: OpenRunStatusArgsSchema,
    effect: "read",
};

const GENRE_TO_PROJECT_TEMPLATE_ID: Readonly<Record<string, string>> = {
    eastern_cultivation: "nbook.projects.xianxia",
    western_fantasy: "nbook.projects.fantasy",
    urban_modern: "nbook.projects.urban",
    game_sports: "nbook.projects.fantasy",
};
const FALLBACK_BLANK_TEMPLATE_ID = "nbook.projects.blank";

const browserGlobals = globalThis as {
    readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}};
    readonly document?: {
        createElement(tag: string): {href: string; download: string; click(): void};
    };
    readonly URL?: {
        createObjectURL(blob: Blob): string;
        revokeObjectURL(url: string): void;
    };
};

export const radarBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        provides: [radarBrowserClientKey],
        dependencies: [
            {key: diagnosticsKey, required: false},
            {key: commandServiceKey, required: false},
            {key: settingsKey, required: false},
            {key: notificationsKey, required: false},
            {key: storageKey, required: false},
            {key: windowProjectKey, required: false},
            {key: bookOpeningHandoffKey, required: false},
            {key: bookshelfKey, required: false},
        ],
        contributions: [
            {capability: PROJECTS_SHELF_ENTRY_POINT, id: SHELF_ENTRY_ID, declaration: {}},
            ...MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
            {
                capability: EDITOR_PAGES_POINT,
                id: RADAR_DASHBOARD_VIEW_ID,
                declaration: DASHBOARD_PAGE_DECLARATION,
            },
            {
                capability: WORKBENCH_VIEWS_POINT,
                id: RADAR_SIDEBAR_VIEW_ID,
                declaration: SIDEBAR_VIEW_DECLARATION,
            },
            {
                capability: WORKBENCH_OVERLAYS_POINT,
                id: RADAR_OVERLAY_ID,
                declaration: {},
            },
            {
                capability: COMMANDS_POINT,
                id: RADAR_OPEN_COMMAND,
                declaration: OPEN_COMMAND_DECLARATION,
            },
            {
                capability: COMMANDS_POINT,
                id: RADAR_OPEN_RUN_STATUS_COMMAND,
                declaration: OPEN_STATUS_COMMAND_DECLARATION,
            },
        ],
        activate: async (context) => {
            const client = context.remote.use(radarContract);
            const projectsRemote = context.remote.use(projectsRemoteContract);
            const agentSessionsRemote = context.remote.use(agentSessionsContract);

            const [
                resolvedDiag,
                resolvedCommands,
                resolvedSettings,
                resolvedNotifications,
                resolvedStorage,
                resolvedProject,
                resolvedBookOpening,
                resolvedBookshelf,
            ] = await Promise.all([
                context.services.resolve(diagnosticsKey),
                context.services.resolve(commandServiceKey),
                context.services.resolve(settingsKey),
                context.services.resolve(notificationsKey),
                context.services.resolve(storageKey),
                context.services.resolve(windowProjectKey),
                context.services.resolve(bookOpeningHandoffKey),
                context.services.resolve(bookshelfKey),
            ]);

            const diagnostics = resolvedDiag.status === "resolved" ? resolvedDiag.instance : null;
            const commands = resolvedCommands.status === "resolved" ? resolvedCommands.instance : null;
            const settings = resolvedSettings.status === "resolved" ? resolvedSettings.instance : null;
            const notifications = resolvedNotifications.status === "resolved" ? resolvedNotifications.instance : null;
            const storage = resolvedStorage.status === "resolved" ? resolvedStorage.instance : null;
            const boundProject = resolvedProject.status === "resolved" ? resolvedProject.instance.project : null;
            const bookOpeningHandoff = resolvedBookOpening.status === "resolved" ? resolvedBookOpening.instance : null;

            const bookshelf = resolvedBookshelf.status === "resolved" ? resolvedBookshelf.instance : null;

            const locale = (): string => (settings !== null ? displayLocale(settings) : "zh-CN");
            const message = radarMessages(locale);

            const overlayOpen = ref(false);
            let cachedPrefs: RadarUiPreferences = {
                visibleMetricsByPlatform: {},
                dossierWidthPx: 432,
                dossierCollapsed: false,
            };
            let prefsHandle: {
                read: () => Promise<{readonly status: string; readonly value?: RadarUiPreferences}>;
                update: (change: () => {
                    visibleMetricsByPlatform: Record<string, string[]>;
                    dossierWidthPx: number;
                    dossierCollapsed: boolean;
                }) => Promise<unknown>;
            } | null = null;

            if (storage !== null) {
                void storage.open(RADAR_UI_PREFS_RECORD).then(async (opened) => {
                    if (!opened.ok) return;
                    const snap = await opened.handle.read();
                    // 读完才放开写盘：读回之前的缺省值写下去会盖掉作者存的列配置。
                    prefsHandle = opened.handle;
                    if (snap.status === "ok") controller.applyPreferences(snap.value);
                }).catch(() => {});
            }

            const controller = createRadarDashboardController(createBrowserClientAdapter(client), {
                getLocale: locale,
                openSettingsSection: commands === null
                    ? undefined
                    : () => {
                        void commands.execute(OPEN_SETTINGS_COMMAND, {
                            section: RADAR_SETTINGS_SECTION,
                            layer: "user",
                        });
                    },
                openModelSettings: commands === null
                    ? undefined
                    : () => {
                        void commands.execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, layer: "user"});
                    },
                backToShelf: () => {
                    overlayOpen.value = false;
                },
                copyText: async (text) => {
                    try {
                        if (!browserGlobals.navigator?.clipboard) return false;
                        await browserGlobals.navigator.clipboard.writeText(text);
                        return true;
                    } catch {
                        return false;
                    }
                },
                downloadTextFile: (filename, content, mime) => {
                    try {
                        if (!browserGlobals.document || !browserGlobals.URL) return;
                        const blob = new Blob([content], {type: mime});
                        const url = browserGlobals.URL.createObjectURL(blob);
                        const anchor = browserGlobals.document.createElement("a");
                        anchor.href = url;
                        anchor.download = filename;
                        anchor.click();
                        browserGlobals.URL.revokeObjectURL(url);
                    } catch (err) {
                        diagnostics?.record({
                            level: "warn",
                            event: "radar.export-download-failed",
                            message: String(err),
                            source: {plugin: descriptor.id},
                        });
                    }
                },
                createProjectWithGenesisNotes: async (input) => {
                    const payloadJson = JSON.stringify({
                        privateNotes: input.privateNotes,
                        aiNotes: input.aiNotes,
                        forbiddenCompetitorTitles: [...input.forbiddenCompetitorTitles],
                    });
                    let chosenTemplateId: string | null = null;
                    if (input.mainGenre !== null) {
                        const desired = GENRE_TO_PROJECT_TEMPLATE_ID[input.mainGenre] ?? FALLBACK_BLANK_TEMPLATE_ID;
                        const tplRes = await projectsRemote.templates({});
                        if (tplRes.ok) {
                            const ids = new Set(tplRes.value.map((t) => t.id));
                            if (ids.has(desired)) chosenTemplateId = desired;
                            else if (ids.has(FALLBACK_BLANK_TEMPLATE_ID)) chosenTemplateId = FALLBACK_BLANK_TEMPLATE_ID;
                        }
                    }
                    const res = await projectsRemote.create({
                        title: input.title,
                        ...(input.description !== "" ? {description: input.description} : {}),
                        ...(chosenTemplateId !== null ? {template: {id: chosenTemplateId}} : {}),
                        sections: [
                            {
                                id: RADAR_GENESIS_NOTES_SECTION_ID,
                                options: {payloadJson},
                            },
                        ],
                    });
                    if (!res.ok) {
                        return {ok: false, message: message("dialogs.genesisCreateFailed", {reason: res.code})};
                    }
                    const id = res.value.id;
                    bookshelf?.refresh();
                    // 不自动打开：整页导航会丢掉看板里还没用完的筛选与对照，由作者决定什么时候过去。
                    void notifications?.notify({
                        tone: "success",
                        message: radarText("dialogs.genesisCreated", {title: input.title}),
                        ...(bookshelf === null ? {} : {action: {label: radarText("dialogs.genesisOpenCreated"), run: () => bookshelf.open(id)}}),
                    });
                    return {ok: true, projectId: id};
                },
                syncOpeningDraft: async (input) => {
                    if (bookOpeningHandoff === null) {
                        return {
                            ok: false,
                            unavailable: true,
                            message: "handoff-target-unavailable",
                        };
                    }
                    return await bookOpeningHandoff.applyDraftHandoff(input);
                },
                sendToAgentSession: async (promptText) => {
                    const taskId = crypto.randomUUID();
                    const started = await agentSessionsRemote.startTask({
                        taskId,
                        profile: MAIN_PROFILE,
                        input: {text: promptText},
                        ...(boundProject !== null ? {project: boundProject.id} : {}),
                    });
                    if (!started.ok) {
                        return {ok: false, message: started.code};
                    }
                    overlayOpen.value = false;
                    if (commands !== null) {
                        await commands.execute("nbook.agent.focus-session", {
                            sessionId: started.value.sessionId,
                        });
                    }
                    return {ok: true};
                },
                notify: (message, tone) => {
                    if (notifications !== null) {
                        void notifications.notify({
                            message,
                            ...(tone !== undefined ? {tone} : {}),
                        });
                    }
                },
                readPreferences: () => cachedPrefs,
                writePreferences: (prefs) => {
                    cachedPrefs = prefs;
                    if (prefsHandle !== null) {
                        void prefsHandle.update(() => ({
                            visibleMetricsByPlatform: Object.fromEntries(
                                Object.entries(prefs.visibleMetricsByPlatform).map(([k, v]) => [k, [...v]]),
                            ),
                            dossierWidthPx: prefs.dossierWidthPx,
                            dossierCollapsed: prefs.dossierCollapsed,
                        })).catch(() => {});
                    }
                },
            });

            context.onStop(() => controller.dispose());

            // 惰性取数：仅当用户打开主看板、侧栏面板或执行扫榜命令时才发起第一次本地只读查询
            let bootstrapped = false;
            const ensureBootstrapped = (initialPlatform?: string): Promise<void> => {
                if (!bootstrapped) {
                    bootstrapped = true;
                    return controller.bootstrap(initialPlatform);
                }
                if (initialPlatform && initialPlatform !== controller.selectedPlatform.value) {
                    return controller.switchPlatform(initialPlatform);
                }
                return Promise.resolve();
            };

            const revealDashboardSurface = async (args?: {readonly platform?: string; readonly watchlistOnly?: boolean}): Promise<void> => {
                await ensureBootstrapped(args?.platform);
                if (args?.watchlistOnly !== undefined && args.watchlistOnly !== controller.filter.watchlistOnly) {
                    await controller.updateFilter({watchlistOnly: args.watchlistOnly});
                }
                if (commands !== null) {
                    const openedPage = await commands.execute(OPEN_PAGE_COMMAND, {id: RADAR_DASHBOARD_VIEW_ID});
                    if (openedPage.ok) {
                        overlayOpen.value = false;
                        return;
                    }
                }
                // 无编辑区宿主的书架态（`/`）：展开铺满视口的全屏叠层看板
                overlayOpen.value = true;
            };

            const loadHosts = () => import("./hosts");

            const pageImpl: EditorPageImplementation = {
                load: async () => (await loadHosts()).dashboardPageHost(controller, () => void ensureBootstrapped()),
            };

            const sidebarImpl: ViewImplementation = {
                load: async () => (await loadHosts()).sidebarViewHost(
                    controller,
                    () => void ensureBootstrapped(),
                    {
                        onOpenDashboard: (payload) => {
                            void revealDashboardSurface(payload);
                        },
                        onOpenChannelStatus: () => {
                            void revealDashboardSurface().then(() => controller.openChannelPopover());
                        },
                    },
                ),
            };

            const shelfEntryImpl: ComponentSlotImplementation = {
                load: async () => (await loadHosts()).shelfEntryHost(() => void revealDashboardSurface()),
            };

            const overlayImpl: WorkbenchOverlayImplementation = {
                load: async () => (await loadHosts()).overlayHost(
                    controller,
                    overlayOpen,
                    () => void ensureBootstrapped(),
                ),
            };

            const openImpl: CommandImplementation = {
                run: async (rawArgs) => {
                    const args = (rawArgs ?? {}) as {readonly platform?: string; readonly watchlistOnly?: boolean};
                    await revealDashboardSurface(args);
                    return {ok: true, value: args};
                },
            };

            const openStatusImpl: CommandImplementation = {
                run: async (rawArgs) => {
                    await revealDashboardSurface();
                    await controller.openChannelPopover();
                    return {ok: true, value: rawArgs ?? null};
                },
            };

            return {
                services: [provideService(radarBrowserClientKey, client)],
                contributions: {
                    [PROJECTS_SHELF_ENTRY_POINT]: {[SHELF_ENTRY_ID]: shelfEntryImpl},
                    [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(MENU_ITEMS),
                    [EDITOR_PAGES_POINT]: {[RADAR_DASHBOARD_VIEW_ID]: pageImpl},
                    [WORKBENCH_VIEWS_POINT]: {[RADAR_SIDEBAR_VIEW_ID]: sidebarImpl},
                    [WORKBENCH_OVERLAYS_POINT]: {[RADAR_OVERLAY_ID]: overlayImpl},
                    [COMMANDS_POINT]: {
                        [RADAR_OPEN_COMMAND]: openImpl,
                        [RADAR_OPEN_RUN_STATUS_COMMAND]: openStatusImpl,
                    },
                },
            };
        },
    })],
};
