/**
 * `nbook.roleplay` 的浏览器入口（docs/specs/roleplay/trial.md）：“扮演”场景的舞台、卡库、右侧岛、弹窗层与“收拢入书”命令。
 * 写进作品的两件事（建章、新建设定）由窗口以作者身份做，服务端不碰作品。
 */

import {Type} from "typebox";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {notificationsKey, OPEN_VIEW_COMMAND, SCENE_AUX_VIEW_STATE, TOGGLE_SCENE_VIEW_COMMAND, VIEW_HEAD, WORKBENCH_ACTIVE_SCENE_STATE, WORKBENCH_MODE_STATE, WORKBENCH_OVERLAYS_POINT, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ViewDeclaration, ViewHeadOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {ViewImplementation, WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {windowProjectKey} from "nbook/shared/projects";
import {boundText} from "nbook/shared/use-plugin-text";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";

import type zhCN from "../locales/zh-CN.json";
import {descriptor} from "../plugin";
import {roleplayContract} from "../shared/contracts";
import {ROLEPLAY_WIDGETS_POINT, widgetsPoint} from "../shared/points";
import {CREATE_COMMAND, HARVEST_COMMAND, IMPORT_COMMAND, LIBRARY_VIEW, RADAR_VIEW, ROLEPLAY_SCENE_ID, STAGE_PAGE} from "../shared/scenes";
import {ROLEPLAY_TEXT_NAMESPACE, roleplayText} from "../shared/text";
import {createBook} from "./book";
import {createDesk, errorText} from "./desk";
import {readCardFile, readCardFrontend} from "./http";
import {createRoleplayStore} from "./store";
import {createStageWidgets} from "./widgets";

const DIALOGS_OVERLAY = "nbook.roleplay.dialogs";

const PAGE: Written<EditorPageDeclaration, "title"> = {icon: "i-lucide-drama", restore: true};
const LIBRARY: Written<ViewDeclaration, "title"> = {icon: "i-lucide-library", location: "sidebar", order: 60, layout: "fill", minimumSize: {width: 220, height: 160}};
const RADAR: Written<ViewDeclaration, "title"> = {icon: "i-lucide-book-marked", location: "auxiliarybar", order: 60, layout: "fill", revealRegion: false, defaultPlaced: false, minimumSize: {width: 240, height: 160}};
const HARVEST: WrittenCommandDeclaration = {
    category: roleplayText("commands.category"),
    description: "Open the dialog that turns picked roleplay passages into a new chapter and lore entries. Nothing is written before the author confirms.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "write",
    expose: {agent: "never"},
};
const cardCommand = (description: string): WrittenCommandDeclaration => ({category: roleplayText("commands.category"), description, args: Type.Object({}, {additionalProperties: false}), effect: "write", expose: {agent: "never"}});

/** 用到的浏览器全局：入口也在没有 DOM 类型的范围里检查。 */
const browser = globalThis as {readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}}};

export const roleplayBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [widgetsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        receives: [ROLEPLAY_WIDGETS_POINT],
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: canonReadsKey}, {key: windowProjectKey}, {key: notificationsKey}, {key: settingsKey}, {key: windowTextKey, required: false}, {key: commandServiceKey, required: false}, {key: publicStateKey, required: false}],
        contributions: [
            {capability: EDITOR_PAGES_POINT, id: STAGE_PAGE, declaration: PAGE},
            {capability: WORKBENCH_VIEWS_POINT, id: LIBRARY_VIEW, declaration: LIBRARY},
            {capability: WORKBENCH_VIEWS_POINT, id: RADAR_VIEW, declaration: RADAR},
            {capability: WORKBENCH_OVERLAYS_POINT, id: DIALOGS_OVERLAY, declaration: {}},
            {capability: COMMANDS_POINT, id: HARVEST_COMMAND, declaration: HARVEST},
            {capability: COMMANDS_POINT, id: IMPORT_COMMAND, declaration: cardCommand("Open the dialog that checks a SillyTavern card file and imports it after the author confirms.")},
            {capability: COMMANDS_POINT, id: CREATE_COMMAND, declaration: cardCommand("Open an empty form for writing a roleplay card by hand.")},
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const notifications = context.services.require(notificationsKey);
            const settings = context.services.require(settingsKey);
            const bound = context.services.require(windowProjectKey).project;
            const commands = await context.services.resolve(commandServiceKey);
            const state = await context.services.resolve(publicStateKey);
            const text = boundText<typeof zhCN>(await windowTextPort(context.services, () => displayLocale(settings)), ROLEPLAY_TEXT_NAMESPACE);
            const report = (message: string): void => {
                diagnostics.record({level: "warn", event: "roleplay.window", message, source: {plugin: descriptor.id}});
            };
            const execute = (id: string, args: unknown): void => {
                if (commands.status !== "resolved") return;
                void commands.instance.execute(id, args).then((result) => {
                    if (!result.ok) report(`${id} failed: ${result.code}`);
                });
            };
            const stateText = (key: string): string => {
                if (state.status !== "resolved") return "";
                const read = state.instance.read(key);
                return read.status === "ready" && typeof read.value === "string" ? read.value : "";
            };
            const inScene = (): boolean => stateText(WORKBENCH_MODE_STATE) === "scene" && stateText(WORKBENCH_ACTIVE_SCENE_STATE) === ROLEPLAY_SCENE_ID;
            const project = bound === null ? null : {id: bound.id, title: bound.title};
            const store = createRoleplayStore({
                remote: context.remote.use(roleplayContract),
                readFile: readCardFile,
                book: project === null ? null : createBook(project, {remote: context.remote, files: context.services.require(filesKey), canon: context.services.require(canonReadsKey)}),
                failed: (code) => void notifications.notify({tone: "error", message: errorText(text, code)}),
                report,
                newId: () => crypto.randomUUID(),
            });
            const widgets = createStageWidgets(report);
            const desk = createDesk(store, project, {
                showLore: () => {
                    if (!inScene()) execute(OPEN_VIEW_COMMAND, {viewId: RADAR_VIEW});
                    else if (stateText(SCENE_AUX_VIEW_STATE) !== RADAR_VIEW) execute(TOGGLE_SCENE_VIEW_COMMAND, {viewId: RADAR_VIEW});
                },
                openModels: () => execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, layer: "user"}),
                showStage: () => {
                    if (!inScene()) execute(OPEN_PAGE_COMMAND, {id: STAGE_PAGE});
                },
                copy: async (value) => {
                    try {
                        await browser.navigator!.clipboard!.writeText(value);
                        return true;
                    } catch {
                        return false;
                    }
                },
                readPage: readCardFrontend,
                notify: (message, tone) => void notifications.notify({...(tone === undefined ? {} : {tone}), message}),
            }, widgets.widgets);
            void store.start(context.signal).catch((error: unknown) => report(`starting failed: ${String(error)}`));

            const hosts = () => import("./hosts");
            const page: EditorPageImplementation = {load: async () => (await hosts()).stageHost(desk)};
            const library: ViewImplementation & ViewHeadOptIn = {load: async () => (await hosts()).libraryHost(desk), [VIEW_HEAD]: "start"};
            const radar: ViewImplementation & ViewHeadOptIn = {load: async () => (await hosts()).radarHost(desk), [VIEW_HEAD]: "start"};
            const dialogs: WorkbenchOverlayImplementation = {load: async () => (await hosts()).dialogsHost(desk)};
            const harvest: CommandImplementation = {run: async () => {
                await store.openHarvest();
                return {ok: true, value: {}};
            }};
            const opening = (open: () => void): CommandImplementation => ({run: async () => {
                open();
                return {ok: true, value: {}};
            }});
            return {
                receivers: {[ROLEPLAY_WIDGETS_POINT]: widgets.receiver as ContributionReceiver},
                contributions: {
                    [EDITOR_PAGES_POINT]: {[STAGE_PAGE]: page},
                    [WORKBENCH_VIEWS_POINT]: {[LIBRARY_VIEW]: library, [RADAR_VIEW]: radar},
                    [WORKBENCH_OVERLAYS_POINT]: {[DIALOGS_OVERLAY]: dialogs},
                    [COMMANDS_POINT]: {[HARVEST_COMMAND]: harvest, [IMPORT_COMMAND]: opening(store.openImport), [CREATE_COMMAND]: opening(store.openCreate)},
                },
            };
        },
    })],
};
