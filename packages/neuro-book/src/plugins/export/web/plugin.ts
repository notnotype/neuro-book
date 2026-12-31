/**
 * `nbook.export` 浏览器入口（docs/specs/export/export.md 输出 8 到 11）：
 * - 贡献打开导出对话框的命令 `nbook.export.book`（支持 `{projectId?, chapterId?}`）；
 * - 向标题栏菜单“文件”组贡献“导出作品…”入口；章节目录的“更多”由 canon 执行这里的命令；
 * - 向 `projects.book-pages` 贡献书籍信息窗口的“导出作品”一页；
 * - 向 `workbench.overlays` 挂载页面级 `ExportDialog` 浮层，书架页与作品工作台均可用。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {computed} from "@vue/reactivity";
import {Type} from "typebox";
import {defineComponent, h, onBeforeUnmount} from "vue";
import type {PropType} from "vue";

import {BINDER_DIR, chapterOfFile} from "nbook/plugins/canon/shared/contracts";
import {COMMANDS_POINT, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_ACTIVE_DOCUMENT_KEY} from "nbook/plugins/editor/shared/contracts";
import {parseResource} from "nbook/plugins/files/shared/contracts";
import {PROJECTS_BOOK_PAGES_POINT, projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import type {BookPageDeclaration, BookPageHost, BookPageImplementation} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {
    quickPickKey,
    WORKBENCH_OVERLAYS_POINT,
    WORKBENCH_TITLEBAR_MENU_POINT,
} from "nbook/plugins/workbench/shared/contracts";
import type {
    OverlayDeclaration,
    TitlebarMenuItemDeclaration,
} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";

import {descriptor} from "../plugin";
import {EXPORT_BOOK_COMMAND, exportRemoteContract} from "../shared/contracts";
import {exportText} from "../shared/text";
import {browserSaveExportFile, fetchExportDownload} from "./download";
import {createExportController} from "./export-model";
import type {ExportController, ExportControllerHost, ExportSubmitPayload} from "./export-model";
import {exportPreferencesStore} from "./preferences";
import type {ExportPreferences, ExportPreferencesStore} from "./preferences";

export const EXPORT_DIALOG_OVERLAY = "nbook.export.dialog";
export const EXPORT_FILE_MENU_ITEM = "nbook.export.menu.file";

const EXPORT_COMMAND_DECLARATION: WrittenCommandDeclaration = {
    category: exportText("commands.category"),
    description: "Open the book export dialog for the current book or a specified projectId (EPUB 3, Markdown, TXT, and registered plugin formats).",
    args: Type.Object({
        projectId: Type.Optional(Type.String({minLength: 1})),
        chapterId: Type.Optional(Type.String({minLength: 1})),
    }, {additionalProperties: false}),
    effect: "read",
    expose: {agent: "never"},
};

const TITLEBAR_MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    {
        id: EXPORT_FILE_MENU_ITEM,
        declaration: {group: "file", section: "1_open", order: 2, command: EXPORT_BOOK_COMMAND},
    },
];

const OVERLAY_DECLARATION: OverlayDeclaration = {};

/** 书籍信息窗口里的“导出作品”。 */
export const EXPORT_BOOK_PAGE = "nbook.export.book-page";
const BOOK_PAGE_DECLARATION: BookPageDeclaration = {title: exportText("bookPage.title"), icon: "i-lucide-book-down", group: "actions", order: 10};

/** 控制器此刻的状态，对话框与书籍信息窗口里的那一页收同一组属性。 */
const formProps = (controller: ExportController) => ({
    open: controller.open.value,
    openSeq: controller.openSeq.value,
    phase: controller.phase.value,
    book: controller.book.value,
    volumes: controller.volumes.value,
    formats: controller.formats.value,
    error: controller.error.value,
    currentChapterId: controller.currentChapterId.value,
    initialScope: controller.initialScope.value,
    initialFormatId: controller.initialFormatId.value,
    initialAuthor: controller.initialAuthor.value,
    busy: controller.busy.value,
    progressBytes: controller.progressBytes.value,
    status: controller.status.value,
    completed: controller.completed.value,
    onSubmit: (payload: ExportSubmitPayload) => void controller.submit(payload),
    onRetry: () => void controller.retry(),
    "onChange-preferences": (patch: Partial<ExportPreferences>) => controller.rememberPreferences(patch),
});

/** 从编辑器活动文档地址（`project://manuscripts.binder/...`）提取当前章 id；非活页夹章节文件返回 `null`。 */
export function activeChapterIdOfAddress(address: string): string | null {
    const parsed = parseResource(address);
    if (!parsed.ok || parsed.resource.scheme !== "project") return null;
    const prefix = `${BINDER_DIR}/`;
    if (!parsed.resource.path.startsWith(prefix)) return null;
    return chapterOfFile(parsed.resource.path.slice(prefix.length));
}

export const exportBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [
        defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [
                {key: diagnosticsKey},
                {key: settingsKey},
                {key: storageKey},
                {key: quickPickKey},
                {key: publicStateKey},
                {key: windowProjectKey},
                {key: documentCoordinatorKey, required: false},
                {key: windowTextKey, required: false},
            ],
            contributions: [
                {capability: COMMANDS_POINT, id: EXPORT_BOOK_COMMAND, declaration: EXPORT_COMMAND_DECLARATION},
                ...TITLEBAR_MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
                {capability: WORKBENCH_OVERLAYS_POINT, id: EXPORT_DIALOG_OVERLAY, declaration: OVERLAY_DECLARATION},
                {capability: PROJECTS_BOOK_PAGES_POINT, id: EXPORT_BOOK_PAGE, declaration: BOOK_PAGE_DECLARATION},
            ],
            activate: async (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const settings = context.services.require(settingsKey);
                const storage = context.services.require(storageKey);
                const quickPick = context.services.require(quickPickKey);
                const state = context.services.require(publicStateKey);
                const boundProject = context.services.require(windowProjectKey).project;
                const documentsResolved = await context.services.resolve(documentCoordinatorKey);
                const documents = documentsResolved.status === "resolved" ? documentsResolved.instance : null;
                const text = await windowTextPort(context.services, () => displayLocale(settings));

                const exportRemote = context.remote.use(exportRemoteContract);
                const projectsRemote = context.remote.use(projectsRemoteContract);

                let store: ExportPreferencesStore | null = null;
                const preferences = (): ExportPreferencesStore =>
                    (store ??= exportPreferencesStore.create(context, {storage, diagnostics}));

                const controllerHost: ExportControllerHost = {
                    remote: exportRemote,
                    download: fetchExportDownload,
                    saveFile: browserSaveExportFile,
                    text,
                    preferences: {
                        formatId: computed(() => preferences().state.preferences.display.formatId),
                        author: computed(() => preferences().state.preferences.display.author),
                        remember: (patch) => preferences().actions.remember(patch),
                    },
                    boundProjectId: boundProject?.id ?? null,
                    documents,
                    activeChapterId: () => {
                        const activeDoc = state.read(EDITOR_ACTIVE_DOCUMENT_KEY);
                        if (activeDoc.status !== "ready" || typeof activeDoc.value !== "string" || activeDoc.value === "") {
                            return null;
                        }
                        return activeChapterIdOfAddress(activeDoc.value);
                    },
                    report: (event, message) => {
                        void diagnostics.record({level: "warn", event, message, source: {plugin: descriptor.id}});
                    },
                };
                const createController = (label: string): ExportController => {
                    const created = createExportController(controllerHost);
                    context.scope.register({kind: "export-controller", label: `${descriptor.id} ${label}`, value: created, release: (value) => value.dispose()});
                    return created;
                };
                const controller = createController("dialog");
                // 另一份状态：在那一页里打开目录时，对话框不能跟着打开。
                const pageController = createController("book page");
                const bookPage: BookPageImplementation = {
                    load: async () => {
                        const ExportBookPage = (await import("./components/ExportBookPage.vue")).default;
                        return defineComponent({
                            name: "ExportBookPageHost",
                            props: {host: {type: Object as PropType<BookPageHost>, required: true}},
                            setup: (props) => {
                                // 上一次导出还没下载完就离开又回来：接着显示它，不重新读目录。
                                if (!pageController.busy.value) void pageController.openFor({projectId: props.host.projectId});
                                // 正在导出时 `close` 不生效，文件照样下载完。
                                onBeforeUnmount(() => pageController.close());
                                return () => h(ExportBookPage, {host: props.host, ...formProps(pageController)});
                            },
                        });
                    },
                };

                const runExportCommand = async (rawArgs: unknown): Promise<CommandResult<null>> => {
                    const args = (rawArgs ?? {}) as {readonly projectId?: string; readonly chapterId?: string};
                    if (args.projectId !== undefined) {
                        void controller.openFor({
                            projectId: args.projectId,
                            chapterId: args.chapterId ?? null,
                        });
                        return {ok: true, value: null};
                    }
                    if (boundProject !== null) {
                        void controller.openFor({
                            projectId: boundProject.id,
                            ...(args.chapterId === undefined ? {} : {chapterId: args.chapterId}),
                        });
                        return {ok: true, value: null};
                    }
                    const shelf = await projectsRemote.shelf({});
                    if (!shelf.ok) {
                        return {ok: false, code: "unavailable", reason: exportText("errors.registry-invalid")};
                    }
                    if (shelf.value.length === 0) {
                        return {ok: false, code: "unavailable", reason: exportText("commands.noBooks")};
                    }
                    const picked = await quickPick.pick({
                        title: exportText("commands.pickTitle"),
                        placeholder: exportText("commands.pickPlaceholder"),
                        empty: exportText("commands.pickEmpty"),
                        items: shelf.value.map((item) => ({
                            id: item.id,
                            label: item.title !== null && item.title.trim() !== "" ? item.title : item.name,
                            detail: item.path,
                        })),
                    });
                    if (picked.kind === "unavailable") {
                        return {ok: false, code: "unavailable", reason: picked.reason};
                    }
                    if (picked.kind === "item") {
                        void controller.openFor({projectId: picked.id, chapterId: null});
                    }
                    return {ok: true, value: null};
                };

                const overlay: WorkbenchOverlayImplementation = {
                    // `.vue` 只在 load() 内动态导入，避免 bun test 导入本文件时解析 `.vue`。
                    load: async () => {
                        const ExportDialog = (await import("./components/ExportDialog.vue")).default;
                        return defineComponent({
                            name: "ExportDialogOverlay",
                            setup: () => () =>
                                h(ExportDialog, {...formProps(controller), onCancel: () => controller.close()}),
                        });
                    },
                };

                return {
                    contributions: {
                        [COMMANDS_POINT]: {[EXPORT_BOOK_COMMAND]: {run: runExportCommand}},
                        [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(TITLEBAR_MENU_ITEMS),
                        [WORKBENCH_OVERLAYS_POINT]: {[EXPORT_DIALOG_OVERLAY]: overlay},
                        [PROJECTS_BOOK_PAGES_POINT]: {[EXPORT_BOOK_PAGE]: bookPage},
                    },
                };
            },
        }),
    ],
};
