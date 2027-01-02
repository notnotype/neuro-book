/**
 * `nbook.explorer` 浏览器入口（docs/specs/workbench/files-explorer.md 的“新应用的插件、命令与界面”）：贡献侧栏的四个视图、
 * 资源管理器的命令与公开状态，接收右键菜单项与会话来源。会话在激活时建立，视图第一次挂上时才打开偏好记录、列出文件，所以
 * 直接打开 Lab 的窗口不读产品偏好、不列目录。
 */

import {computed, watch} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {COMMANDS_POINT, commandServiceKey, completeMenuItemDeclaration, MenuItemRegistry} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey} from "nbook/plugins/editor/shared/contracts";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import type {PublicStateRead} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {PROJECT_VIEW_CONTAINER, VIEW_HEAD, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {ViewHeadOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {WrittenViewDeclaration} from "nbook/plugins/workbench/shared/views";
import type {ViewImplementation} from "nbook/plugins/workbench/web/contracts";
import {clockKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf} from "nbook/shared/store/public";

import {descriptor} from "../plugin";
import {conversationSourcePoint, EXPLORER_CONTEXT_POINT, EXPLORER_CONVERSATION_SOURCE_POINT, validateExplorerContextItem} from "../shared/contracts";
import {createConversationSources} from "./conversation-sources";
import {followConversationSetting, hideMarkdownExtensionSetting, indentGuidesSetting} from "../shared/settings";
import type {ExplorerContextItemDeclaration} from "../shared/contracts";
import {COLLAPSE_ALL_COMMAND, EXPLORER_COMMAND_DECLARATIONS, NEW_CONVERSATION_COMMAND, NEW_FILE_COMMAND, NEW_FOLDER_COMMAND, REFRESH_FILES_COMMAND, TOGGLE_MANIFESTS_COMMAND, TOGGLE_SESSION_LOG_COMMAND, explorerCommands} from "./commands";
import {explorerStoreFor} from "./preferences";
import {createFileFind} from "./file-find";
import {createExplorerSession} from "./session";
import {explorerState, explorerStateValues} from "./state";
import {explorerText} from "../shared/text";
import {explorerSettingsEntry} from "./settings-entry";
import {createExplorerViewHost} from "./view-host";
import {EXPLORER_VIEW_IDS, EXPLORER_VIEW_KINDS} from "./tree/views";
import type {ExplorerViewKind} from "./tree/views";

export const EXPLORER_VIEW_ID = EXPLORER_VIEW_IDS.files;

const REFRESH = {command: REFRESH_FILES_COMMAND, icon: "i-lucide-refresh-cw", args: "instance"} as const;
const COLLAPSE = {command: COLLAPSE_ALL_COMMAND, icon: "i-lucide-copy-minus", args: "instance"} as const;
const SHARED = {location: "sidebar", layout: "fill", container: PROJECT_VIEW_CONTAINER} as const;

/**
 * 同一个侧栏容器里的四个视图与它们的标题动作（docs/specs/workbench/files-explorer.md 的“四个视图”）：外壳画按钮、执行命令。
 * 文件与会话按 3 : 2 分高度，另两个缺省收起。
 */
const VIEWS: Readonly<Record<ExplorerViewKind, WrittenViewDeclaration>> = {
    files: {
        ...SHARED,
        icon: "i-lucide-files",
        order: 0,
        weight: 3,
        // 先后就是侧栏窄时留在外面的先后，缺省宽度放不下几个：常用的排在前面，其余先收进“⋯”。会话视图同样。
        actions: [
            {command: NEW_FILE_COMMAND, icon: "i-lucide-file-plus", args: "instance"},
            COLLAPSE,
            {command: NEW_FOLDER_COMMAND, icon: "i-lucide-folder-plus", args: "instance"},
            REFRESH,
            {command: TOGGLE_MANIFESTS_COMMAND, icon: "i-lucide-file-code", toggled: "nbook.explorer/showManifests"},
        ],
    },
    sessions: {
        ...SHARED,
        icon: "i-lucide-messages-square",
        order: 1,
        weight: 2,
        actions: [
            {command: NEW_CONVERSATION_COMMAND, icon: "i-lucide-message-square-plus"},
            COLLAPSE,
            {command: TOGGLE_SESSION_LOG_COMMAND, icon: "i-lucide-file-code", toggled: "nbook.explorer/sessionLog"},
        ],
    },
    agent: {...SHARED, icon: "i-lucide-bot", order: 2, collapsed: true, actions: [REFRESH, COLLAPSE]},
    reference: {...SHARED, icon: "i-lucide-library", order: 3, collapsed: true, actions: [REFRESH, COLLAPSE]},
};

/**
 * 打开作品时揭示一次编辑器恢复出的活动文件（docs/specs/workbench/files-explorer.md）。等资源管理器的控制器与编辑器区都建好，
 * 再等一个微任务：继续写作在编辑器区建好的同一刻打开它的文件，要读这之后的活动标签。那一刻没有活动标签就不揭示；之后切换
 * 标签也不跟着揭示，免得树跟着乱跳。没有装编辑器时 `nbook.editor/ready` 未声明，什么都不做。
 */
function revealOnOpen(state: {read(key: string): PublicStateRead}, controller: () => {reveal(address: string): void} | null, signal: AbortSignal): void {
    const editorReady = (): boolean => {
        const read = state.read("nbook.editor/ready");
        return read.status === "ready" && read.value === true;
    };
    let done = false;
    const stop = watch(() => controller() !== null && editorReady(), (both) => {
        if (!both || done) return;
        done = true;
        queueMicrotask(() => {
            stop();
            const active = state.read("nbook.editor/activeDocument");
            if (signal.aborted || active.status !== "ready" || typeof active.value !== "string" || active.value === "") return;
            controller()?.reveal(active.value);
        });
    }, {immediate: true});
    signal.addEventListener("abort", stop, {once: true});
}

/**
 * 系统剪贴板：只在安全上下文里有（本机服务的 http://127.0.0.1 算）；没有时“复制路径”不可用。这个文件也由不带 DOM 类型的
 * tsc 检查，所以按需要的那一个方法取，不引用 `Navigator` 的完整类型。
 */
function systemClipboard(): {writeText(text: string): Promise<void>} | undefined {
    return (globalThis as {readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}}}).navigator?.clipboard;
}

export const explorerBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    // 右键菜单的贡献点：菜单项只有声明，同工作台的菜单位置交空实现（docs/specs/workbench/menus.md）。
    contributionPoints: [{id: EXPLORER_CONTEXT_POINT, implementation: "required", complete: completeMenuItemDeclaration, validate: validateExplorerContextItem, idPrefix: "plugin"}, conversationSourcePoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        // 编辑器的文档协调是可选的：编辑器没有加载时复制、移动、删除直接放行。
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: commandServiceKey}, {key: storageKey}, {key: windowProjectKey}, {key: settingsKey}, {key: publicStateKey}, {key: clockKey}, {key: documentCoordinatorKey, required: false}, {key: windowTextKey, required: false}],
        receives: [EXPLORER_CONTEXT_POINT, EXPLORER_CONVERSATION_SOURCE_POINT],
        contributions: [
            ...EXPLORER_VIEW_KINDS.map((kind) => ({capability: WORKBENCH_VIEWS_POINT, id: EXPLORER_VIEW_IDS[kind], declaration: VIEWS[kind]})),
            ...Object.entries(EXPLORER_COMMAND_DECLARATIONS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...explorerState.contributions,
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const commands = context.services.require(commandServiceKey);
            const storage = context.services.require(storageKey);
            const settings = context.services.require(settingsKey);
            const bound = context.services.require(windowProjectKey).project !== null;
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            const report = (error: unknown): void => {
                diagnostics.record({level: "error", event: "explorer.error", message: error instanceof Error ? error.message : String(error), error, source: {plugin: descriptor.id}});
            };
            const documents = await context.services.resolve(documentCoordinatorKey);
            const state = context.services.require(publicStateKey);
            /** Agent 的公开状态里的字符串键；Agent 没加载、没有当前对话时为 null。 */
            const agentString = (name: string): string | null => {
                const read = state.read(`nbook.agent/${name}`);
                return read.status === "ready" && typeof read.value === "string" && read.value !== "" ? read.value : null;
            };
            const conversations = createConversationSources();
            const session = createExplorerSession({
                conversations: {source: () => conversations.current.value, clock: context.services.require(clockKey)},
                files: context.services.require(filesKey),
                ...(documents.status === "resolved" ? {documents: documents.instance} : {}),
                ...(systemClipboard() === undefined ? {} : {clipboard: systemClipboard()}),
                commands,
                bound,
                current: () => ({session: agentString("focusedSession"), profile: agentString("focusedProfile")}),
                follow: () => settings.get(followConversationSetting),
                createStore: () => explorerStoreFor(bound).create(context, {storage, diagnostics}),
                report,
                recordFailure: (message) => diagnostics.record({level: "info", event: "explorer.operation-failed", message, source: {plugin: descriptor.id}}),
            });
            context.signal.addEventListener("abort", () => session.dispose(), {once: true});
            // 偏好记录的首读与视图代码的下载都在激活时开始，与工作台外壳的挂载同时进行；控制器仍等视图第一次挂上
            // （打开项目到可操作的文件树，files-explorer 的性能标准，w00017 t72 的测量）。
            session.prepare();
            if (bound) revealOnOpen(state, () => session.controller.value, context.signal);
            const importView = (): Promise<typeof import("./components/FilesExplorerView.vue")> => import("./components/FilesExplorerView.vue");
            let viewModule: ReturnType<typeof importView> | null = importView();
            // 预取失败只丢掉这次的结果，`load` 再 import 一次，失败照常由视图宿主原位显示。Chrome 把同一地址的模块下载失败记在
            // 页面的模块表里，再 import 仍然失败，原位重试救不回下载失败，要重新载入页面（所有按需加载的视图都一样，见 w00017
            // 待确认清单）。
            viewModule.catch(() => {
                viewModule = null;
            });
            const find = createFileFind(context.services.require(filesKey));
            context.signal.addEventListener("abort", () => find.dispose(), {once: true});
            const contextMenu = new MenuItemRegistry(context.declarations.list<ExplorerContextItemDeclaration>(EXPLORER_CONTEXT_POINT), context.signal);
            // 文件视图把查找的按钮放进头的右端；会话视图接管标题区，标题后面跟“已打开 / 全部”。另两个是普通的头。
            const heads: Partial<Record<ExplorerViewKind, ViewHeadOptIn>> = {files: {[VIEW_HEAD]: "end"}, sessions: {[VIEW_HEAD]: "start"}};
            const views = Object.fromEntries(EXPLORER_VIEW_KINDS.map((kind): [string, ViewImplementation] => [EXPLORER_VIEW_IDS[kind], {
                ...heads[kind],
                load: async () => createExplorerViewHost((await (viewModule ?? importView())).default, {
                    session,
                    view: kind,
                    ...(kind === "files" ? {find} : {}),
                    label: () => text.t(explorerText(kind === "files" ? "views.nbook.explorer.title" : `views.${kind}.title`)),
                    commands,
                    state: context.services.require(publicStateKey),
                    contextMenu,
                    text,
                    projectTitle: context.services.require(windowProjectKey).project?.title ?? null,
                    display: computed(() => ({indentGuides: settings.get(indentGuidesSetting), hideMarkdownExtension: settings.get(hideMarkdownExtensionSetting)})),
                    report: (id, reason) => diagnostics.record({level: "warn", event: "explorer.command", message: `${id} 执行失败：${reason}`, source: {plugin: descriptor.id}}),
                }),
            }]));
            const published = bindingsOf(explorerState, explorerStateValues(session.controller));
            return {
                receivers: {[EXPLORER_CONTEXT_POINT]: contextMenu.receiver(), [EXPLORER_CONVERSATION_SOURCE_POINT]: conversations.receiver()},
                contributions: {
                    [WORKBENCH_VIEWS_POINT]: views,
                    [COMMANDS_POINT]: explorerCommands(session, text, commands),
                    [PUBLIC_STATE_POINT]: Object.fromEntries(published.bindings),
                },
            };
        },
    }), explorerSettingsEntry],
};
