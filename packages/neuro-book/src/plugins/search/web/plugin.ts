/**
 * `nbook.search` 的浏览器入口（docs/specs/search/search.md）：
 * - 提供 `searchClientKey`（`SearchClient`）；
 * - 发布公开状态 `nbook.search/projectBound` 与 `nbook.search/hasSession`；
 * - 注册 `search` 命令域下的 4 条命令（`expose.agent: "never"`，`nbook.search.open` 默认键位 `Mod+Shift+F`，避开 `Mod+Shift+H`）；
 * - 登记常驻检索页面 `nbook.search.page`（Phase 1 底座占位，Phase 2 3 席盲评定调后挂载完整双栏与侧栏视图）。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {useText} from "@notnotype/nb-ui/text-port";
import {Type} from "typebox";
import {computed, defineComponent, h} from "vue";

import {COMMANDS_POINT, commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_PAGES_POINT} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {historyRevertKey} from "nbook/plugins/history/shared/contracts";
import {PUBLIC_STATE_POINT} from "nbook/plugins/state/shared/contracts";
import type {Written} from "nbook/shared/convention-keys";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";

import {descriptor} from "../plugin";
import {
    SEARCH_HAS_SESSION_KEY,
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
import {searchText} from "./text";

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
    when: {requires: [SEARCH_PROJECT_BOUND_KEY, SEARCH_HAS_SESSION_KEY]},
    expose: {agent: "never"},
});

const SEARCH_PAGE_DECLARATION: Written<EditorPageDeclaration, "title"> = {
    icon: "i-lucide-search",
    restore: true,
};

const SearchPagePlaceholder = defineComponent({
    name: "SearchPagePlaceholder",
    inheritAttrs: false,
    setup: () => {
        const text = useText();
        return () =>
            h(
                "section",
                {
                    "class": "flex h-full flex-col gap-2 p-6 text-[var(--text-secondary)]",
                    "data-search-page": "",
                    "data-page-rendered": "",
                },
                [
                    h("h1", {class: "text-[length:var(--text-base)] font-medium text-[var(--text-primary)]"}, text.t(searchText("page.heading"))),
                    h("p", {class: "text-[length:var(--text-sm)]"}, text.t(searchText("page.empty"))),
                ],
            );
    },
});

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
        ],
        activate: async (context) => {
            const bound = context.services.require(windowProjectKey).project !== null;
            const [documentsRes, filesRes, commandsRes, historyRes] = await Promise.all([
                context.services.resolve(documentCoordinatorKey),
                context.services.resolve(filesKey),
                context.services.resolve(commandServiceKey),
                context.services.resolve(historyRevertKey),
            ]);

            const created = createBrowserSearchClient({
                remote: context.remote.use(searchProjectContract),
                bound,
                documents: documentsRes.status === "resolved" ? documentsRes.instance : null,
                files: filesRes.status === "resolved" ? filesRes.instance : null,
                commands: commandsRes.status === "resolved" ? commandsRes.instance : null,
                historyRevert: historyRes.status === "resolved" ? historyRes.instance : null,
            });

            const stateBindings = bindingsOf(searchPublicState, {
                projectBound: computed(() => bound),
                hasSession: created.hasSession,
            });

            const pageImpl: EditorPageImplementation = {
                load: async () => SearchPagePlaceholder,
            };

            return {
                services: [provideService(searchClientKey, created.client)],
                contributions: {
                    [PUBLIC_STATE_POINT]: Object.fromEntries(stateBindings.bindings),
                    [EDITOR_PAGES_POINT]: {[SEARCH_PAGE_ID]: pageImpl},
                    [COMMANDS_POINT]: {
                        [SEARCH_OPEN_COMMAND]: {
                            run: (args: unknown) => {
                                const given = (args ?? {}) as {readonly query?: string; readonly replace?: boolean; readonly domain?: string};
                                created.openSession({query: given.query, replace: given.replace, domain: given.domain});
                                return {ok: true, value: created.client.session()};
                            },
                        },
                        [SEARCH_OPEN_REPLACE_COMMAND]: {
                            run: (args: unknown) => {
                                const given = (args ?? {}) as {readonly query?: string};
                                created.openSession({query: given.query, replace: true});
                                return {ok: true, value: created.client.session()};
                            },
                        },
                        [SEARCH_NEXT_HIT_COMMAND]: {
                            run: async () => {
                                const stepped = await created.client.stepHit(1);
                                return stepped.ok
                                    ? {ok: true, value: stepped.value}
                                    : {ok: false, code: "unavailable", reason: searchText("errors.noHits")};
                            },
                        },
                        [SEARCH_PREVIOUS_HIT_COMMAND]: {
                            run: async () => {
                                const stepped = await created.client.stepHit(-1);
                                return stepped.ok
                                    ? {ok: true, value: stepped.value}
                                    : {ok: false, code: "unavailable", reason: searchText("errors.noHits")};
                            },
                        },
                    },
                },
            };
        },
    })],
};
