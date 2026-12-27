/**
 * `nbook.search` 的浏览器入口（docs/specs/search/search.md）：
 * - 提供 `searchClientKey`（`SearchClient`）；
 * - 发布公开状态 `nbook.search/projectBound` 与 `nbook.search/hasSession`；
 * - 注册 `search` 命令域下的 4 条命令（`expose.agent: "never"`，`nbook.search.open` 默认键位 `Mod+Shift+F`，避开 `Mod+Shift+H`）；
 * - 挂载 `workbench.overlays` 居中双栏光学大浮窗（`SearchDialog`）与 `editor.pages` 独立侧边对照检索页（`SearchPage`，`nbook.search.page`），两者共享同一会话控制器；
 * - 向标题栏“编辑”菜单与写作景/IDE“章节”视图标题栏贡献检索入口。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {computed, defineComponent, h} from "vue";

import {CANON_CHAPTERS_VIEW_ID} from "nbook/plugins/canon/shared/contracts";
import {COMMANDS_POINT, commandServiceKey, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {historyRevertKey} from "nbook/plugins/history/shared/contracts";
import {PUBLIC_STATE_POINT} from "nbook/plugins/state/shared/contracts";
import {
    WORKBENCH_OVERLAYS_POINT,
    WORKBENCH_TITLEBAR_MENU_POINT,
    WORKBENCH_VIEW_TITLE_POINT,
} from "nbook/plugins/workbench/shared/contracts";
import type {
    OverlayDeclaration,
    TitlebarMenuItemDeclaration,
    ViewTitleItemDeclaration,
} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";

import {descriptor} from "../plugin";
import {
    SEARCH_NEXT_HIT_COMMAND,
    SEARCH_OPEN_COMMAND,
    SEARCH_OPEN_REPLACE_COMMAND,
    SEARCH_PAGE_ID,
    SEARCH_PREVIOUS_HIT_COMMAND,
    SEARCH_PROJECT_BOUND_KEY,
    searchClientKey,
    searchProjectContract,
} from "../shared/contracts";
import {createBrowserSearchClient} from "./client";
import {createSearchController} from "./search-controller";
import {searchText} from "./text";

export const SEARCH_DIALOG_OVERLAY = "nbook.search.dialog";
export const SEARCH_MENU_FIND_ITEM = "nbook.search.menu.find";
export const SEARCH_MENU_REPLACE_ITEM = "nbook.search.menu.replace";
export const SEARCH_CHAPTERS_VIEW_ITEM = "nbook.search.view.chapters";

const searchPublicState = definePublicState(descriptor.id, {
    projectBound: {type: "boolean", unready: false, reason: searchText("state.unbound")},
    hasSession: {type: "boolean", unready: false, reason: searchText("state.noSession")},
});

const OPEN_DECLARATION: WrittenCommandDeclaration = {
    category: searchText("commands.category"),
    description: "Open book-wide multi-domain search across chapters, canon entries, and plot beats.",
    args: Type.Object({
        query: Type.Optional(Type.String({maxLength: 2000})),
        replace: Type.Optional(Type.Boolean()),
        domain: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    }, {additionalProperties: false}),
    effect: "read",
    when: {requires: [SEARCH_PROJECT_BOUND_KEY]},
    keybinding: "Mod+Shift+F",
    expose: {agent: "never"},
};

const OPEN_REPLACE_DECLARATION: WrittenCommandDeclaration = {
    category: searchText("commands.category"),
    description: "Open book-wide search with safe chapter replacement expanded.",
    args: Type.Object({
        query: Type.Optional(Type.String({maxLength: 2000})),
    }, {additionalProperties: false}),
    effect: "read",
    when: {requires: [SEARCH_PROJECT_BOUND_KEY]},
    expose: {agent: "never"},
};

const STEP_DECLARATION = (description: string): WrittenCommandDeclaration => ({
    category: searchText("commands.category"),
    description,
    args: Type.Object({}, {additionalProperties: false}),
    effect: "read",
    when: {requires: [SEARCH_PROJECT_BOUND_KEY, searchPublicState.key("hasSession")]},
    expose: {agent: "never"},
});

const SEARCH_PAGE_DECLARATION: Written<EditorPageDeclaration, "title"> = {
    icon: "i-lucide-search",
    restore: true,
};

const TITLEBAR_MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    {
        id: SEARCH_MENU_FIND_ITEM,
        declaration: {group: "edit", section: "3_search", order: 1, command: SEARCH_OPEN_COMMAND},
    },
    {
        id: SEARCH_MENU_REPLACE_ITEM,
        declaration: {group: "edit", section: "3_search", order: 2, command: SEARCH_OPEN_REPLACE_COMMAND},
    },
];

const VIEW_TITLE_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: ViewTitleItemDeclaration}> = [
    {
        id: SEARCH_CHAPTERS_VIEW_ITEM,
        declaration: {
            view: CANON_CHAPTERS_VIEW_ID,
            section: "1_search",
            order: 1,
            command: SEARCH_OPEN_COMMAND,
            icon: "i-lucide-search",
            placement: "inline",
        },
    },
];

const OVERLAY_DECLARATION: OverlayDeclaration = {};

export const searchBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [
            {key: windowProjectKey},
            {key: documentCoordinatorKey, required: false},
            {key: filesKey, required: false},
            {key: commandServiceKey, required: false},
            {key: historyRevertKey, required: false},
        ],
        provides: [searchClientKey],
        remoteDelegates: [searchProjectContract],
        contributions: [
            ...searchPublicState.contributions,
            {capability: COMMANDS_POINT, id: SEARCH_OPEN_COMMAND, declaration: OPEN_DECLARATION},
            {capability: COMMANDS_POINT, id: SEARCH_OPEN_REPLACE_COMMAND, declaration: OPEN_REPLACE_DECLARATION},
            {capability: COMMANDS_POINT, id: SEARCH_NEXT_HIT_COMMAND, declaration: STEP_DECLARATION("Jump to the next hit in the active book search session.")},
            {capability: COMMANDS_POINT, id: SEARCH_PREVIOUS_HIT_COMMAND, declaration: STEP_DECLARATION("Jump to the previous hit in the active book search session.")},
            {capability: EDITOR_PAGES_POINT, id: SEARCH_PAGE_ID, declaration: SEARCH_PAGE_DECLARATION},
            ...TITLEBAR_MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
            ...VIEW_TITLE_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_VIEW_TITLE_POINT, id, declaration})),
            {capability: WORKBENCH_OVERLAYS_POINT, id: SEARCH_DIALOG_OVERLAY, declaration: OVERLAY_DECLARATION},
        ],
        activate: async (context) => {
            const bound = context.services.require(windowProjectKey).project !== null;
            const [documentsRes, filesRes, commandsRes, historyRes] = await Promise.all([
                context.services.resolve(documentCoordinatorKey),
                context.services.resolve(filesKey),
                context.services.resolve(commandServiceKey),
                context.services.resolve(historyRevertKey),
            ]);

            const commands = commandsRes.status === "resolved" ? commandsRes.instance : null;

            const created = createBrowserSearchClient({
                remote: context.remote.use(searchProjectContract),
                bound,
                documents: documentsRes.status === "resolved" ? documentsRes.instance : null,
                files: filesRes.status === "resolved" ? filesRes.instance : null,
                commands,
                historyRevert: historyRes.status === "resolved" ? historyRes.instance : null,
            });

            const controller = createSearchController({
                client: created.client,
                openSidePage: async () => {
                    if (commands === null) return;
                    await commands.execute(OPEN_PAGE_COMMAND, {
                        id: SEARCH_PAGE_ID,
                        group: "side",
                    });
                },
            });

            context.scope.register({
                kind: "search-controller",
                label: `${descriptor.id} controller`,
                value: controller,
                release: (value) => value.dispose(),
            });

            const stateBindings = bindingsOf(searchPublicState, {
                projectBound: computed(() => bound),
                hasSession: computed(() => created.hasSession.value || controller.hits.value.length > 0),
            });

            const overlayImpl: WorkbenchOverlayImplementation = {
                // `.vue` 仅在 load() 内动态导入，避免 bun test 导入本文件时解析 `.vue`。
                load: async () => {
                    const SearchDialog = (await import("./components/SearchDialog.vue")).default;
                    return defineComponent({
                        name: "SearchDialogOverlay",
                        setup: () => () => h(SearchDialog, {controller}),
                    });
                },
            };

            const pageImpl: EditorPageImplementation = {
                load: async () => {
                    const SearchPage = (await import("./components/SearchPage.vue")).default;
                    return defineComponent({
                        name: "SearchPageHost",
                        inheritAttrs: false,
                        setup: () => () => h(SearchPage, {controller}),
                    });
                },
            };

            return {
                services: [provideService(searchClientKey, created.client)],
                contributions: {
                    [PUBLIC_STATE_POINT]: Object.fromEntries(stateBindings.bindings),
                    [EDITOR_PAGES_POINT]: {[SEARCH_PAGE_ID]: pageImpl},
                    [WORKBENCH_OVERLAYS_POINT]: {[SEARCH_DIALOG_OVERLAY]: overlayImpl},
                    [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(TITLEBAR_MENU_ITEMS),
                    [WORKBENCH_VIEW_TITLE_POINT]: menuImplementations(VIEW_TITLE_ITEMS),
                    [COMMANDS_POINT]: {
                        [SEARCH_OPEN_COMMAND]: {
                            run: (args: unknown) => {
                                const given = (args ?? {}) as {readonly query?: string; readonly replace?: boolean; readonly domain?: string};
                                created.openSession({query: given.query, replace: given.replace, domain: given.domain});
                                controller.openOverlay({query: given.query, replace: given.replace, domain: given.domain});
                                return {ok: true, value: created.client.session()};
                            },
                        },
                        [SEARCH_OPEN_REPLACE_COMMAND]: {
                            run: (args: unknown) => {
                                const given = (args ?? {}) as {readonly query?: string};
                                created.openSession({query: given.query, replace: true});
                                controller.openOverlay({query: given.query, replace: true});
                                return {ok: true, value: created.client.session()};
                            },
                        },
                        [SEARCH_NEXT_HIT_COMMAND]: {
                            run: async () => {
                                const stepped = await created.client.stepHit(1);
                                if (stepped.ok) {
                                    await controller.selectHit(stepped.value.hitId);
                                    return {ok: true, value: stepped.value};
                                }
                                return {ok: false, code: "unavailable", reason: searchText("errors.noHits")};
                            },
                        },
                        [SEARCH_PREVIOUS_HIT_COMMAND]: {
                            run: async () => {
                                const stepped = await created.client.stepHit(-1);
                                if (stepped.ok) {
                                    await controller.selectHit(stepped.value.hitId);
                                    return {ok: true, value: stepped.value};
                                }
                                return {ok: false, code: "unavailable", reason: searchText("errors.noHits")};
                            },
                        },
                    },
                },
            };
        },
    })],
};
