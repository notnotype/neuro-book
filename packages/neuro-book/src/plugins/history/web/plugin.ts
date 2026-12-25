/**
 * `nbook.history` 的浏览器入口（docs/specs/workspace/history.md 输出 14–21）：提供撤回与恢复服务 `historyRevertKey`，先结算编辑器里
 * 开着的文档再请项目实例写；另有版本历史窗口（工作台页的浮层）与打开它的命令，命令挂在编辑区标题的“⋯”、正文工具栏、编辑器标签与资源管理器的右键。
 *
 * 编辑器是可选依赖：没有编辑器的窗口（测试场地、只装了部分插件）里没有要结算的文档，直接撤回。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {defineComponent, h, onBeforeUnmount} from "vue";

import {COMMANDS_POINT, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {MenuItemDeclaration, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_ACTIVE_DOCUMENT_KEY, EDITOR_TAB_CONTEXT_POINT, EDITOR_TITLE_POINT, EDITOR_TOOLBAR_POINT, editorFileTitlesKey} from "nbook/plugins/editor/shared/contracts";
import {EXPLORER_CONTEXT_POINT} from "nbook/plugins/explorer/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {WORKBENCH_OVERLAYS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {windowTextKey} from "nbook/shared/window-text-key";

import {descriptor} from "../plugin";
import {historyProjectContract, historyRevertKey, OPEN_VERSIONS_COMMAND} from "../shared/contracts";
import type {HistoryRevert} from "../shared/contracts";
import {createHistoryRevert} from "./revert";
import {historyText} from "./text";
import {createVersionsSession, documentName} from "./versions";

const PROJECT = "project://";
const VERSIONS_OVERLAY = "nbook.history.versions";

const OPEN_DECLARATION: WrittenCommandDeclaration = {
    category: historyText("commands.category"),
    description: "Open the version history of a file in the work: earlier saved versions, a comparison with the current text, and restore. Without an address the document being edited is used.",
    // 菜单按各自的位置交 `{address}` 或 `{addresses}`。
    args: Type.Object({
        address: Type.Optional(Type.String({minLength: 1})),
        addresses: Type.Optional(Type.Array(Type.String({minLength: 1}))),
    }, {additionalProperties: false}),
    // 打开之前会保存这份文档没保存的字。
    effect: "write",
    expose: {agent: "never"},
};

const item = (declaration: Omit<MenuItemDeclaration, "command" | "label">): MenuItemDeclaration => ({...declaration, command: OPEN_VERSIONS_COMMAND, label: historyText("menu.versions")});
const TOOLBAR_ITEMS = [{id: "nbook.history.toolbar.versions", declaration: item({section: "history", order: 10, icon: "i-lucide-history", context: "resource"})}];
/** 正文工具栏缺省不显示，标题右端的“⋯”一直在：收进菜单，不占标题上有限的按钮位。 */
const TITLE_ITEMS = [{id: "nbook.history.title.versions", declaration: item({section: "history", order: 10, icon: "i-lucide-history", placement: "menu", context: "resource", extensions: [".md"]})}];
const TAB_ITEMS = [{id: "nbook.history.tab.versions", declaration: item({section: "history", order: 10, context: "resource", extensions: [".md"]})}];
const EXPLORER_ITEMS = [{id: "nbook.history.explorer.versions", declaration: item({section: "history", order: 10, context: "selection", extensions: [".md"]})}];

export const historyBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: documentCoordinatorKey, required: false}, {key: inlineAiKey, required: false}, {key: editorFileTitlesKey, required: false}, {key: publicStateKey, required: false}, {key: windowTextKey, required: false}],
        provides: [historyRevertKey],
        remoteDelegates: [historyProjectContract],
        contributions: [
            {capability: COMMANDS_POINT, id: OPEN_VERSIONS_COMMAND, declaration: OPEN_DECLARATION},
            ...TOOLBAR_ITEMS.map(({id, declaration}) => ({capability: EDITOR_TOOLBAR_POINT, id, declaration})),
            ...TITLE_ITEMS.map(({id, declaration}) => ({capability: EDITOR_TITLE_POINT, id, declaration})),
            ...TAB_ITEMS.map(({id, declaration}) => ({capability: EDITOR_TAB_CONTEXT_POINT, id, declaration})),
            ...EXPLORER_ITEMS.map(({id, declaration}) => ({capability: EXPLORER_CONTEXT_POINT, id, declaration})),
            {capability: WORKBENCH_OVERLAYS_POINT, id: VERSIONS_OVERLAY, declaration: {}},
        ],
        activate: async (context) => {
            const client = context.remote.use(historyProjectContract);
            const [documentsResolved, titlesResolved, stateResolved, textResolved] = await Promise.all([
                context.services.resolve(documentCoordinatorKey), context.services.resolve(editorFileTitlesKey), context.services.resolve(publicStateKey), context.services.resolve(windowTextKey),
            ]);
            const documents = documentsResolved.status === "resolved" ? documentsResolved.instance : null;
            const revert: HistoryRevert = createHistoryRevert({client, documents});
            // 稿纸的撤回标记经它用到撤回：编辑器依赖 markdown、这里依赖编辑器，markdown 直接依赖这里会成环。
            const inlineAi = await context.services.resolve(inlineAiKey);
            if (inlineAi.status === "resolved" && !context.signal.aborted) context.signal.addEventListener("abort", inlineAi.instance.registerHistory(revert), {once: true});

            const session = createVersionsSession({
                save: async (address) => {
                    await documents?.save([address]);
                },
                versions: async (address) => {
                    const found = await client.versions({path: address.slice(PROJECT.length)});
                    return found.ok ? found.value : null;
                },
                text: async (address, ref) => {
                    const found = await client.version({path: address.slice(PROJECT.length), ref});
                    return found.ok ? found.value.text : null;
                },
                restore: revert.restore,
            });
            /** 标题用编辑器标签上的名字（作品的章是章名），都不认得时用文件名。 */
            const nameOf = (address: string): string => {
                const title = titlesResolved.status === "resolved" ? titlesResolved.instance.of(address)?.title : undefined;
                if (title === undefined) return documentName(address);
                return typeof title === "string" ? title : textResolved.status === "resolved" ? textResolved.instance.port.t(title) : documentName(address);
            };
            const activeDocument = (): string => {
                const value = stateResolved.status === "resolved" ? stateResolved.instance.read(EDITOR_ACTIVE_DOCUMENT_KEY) : null;
                return value?.status === "ready" && typeof value.value === "string" ? value.value : "";
            };
            // 浮层没挂着的窗口（设置窗口、没装工作台的页）里打开什么也看不到，命令直接说明。
            let mounts = 0;
            const overlay: WorkbenchOverlayImplementation = {load: async () => {
                const component = (await import("./components/VersionWindow.vue")).default;
                return defineComponent({name: "VersionWindowOverlay", setup: () => {
                    mounts += 1;
                    onBeforeUnmount(() => {
                        mounts -= 1;
                    });
                    return () => h(component, {session});
                }});
            }};
            return {
                services: [provideService(historyRevertKey, revert)],
                contributions: {
                    [COMMANDS_POINT]: {[OPEN_VERSIONS_COMMAND]: {run: (args: unknown) => {
                        if (mounts === 0) return {ok: false, code: "unavailable", reason: historyText("commands.open-versions.unmounted")};
                        const given = args as {readonly address?: string; readonly addresses?: readonly string[]};
                        const address = given.address ?? given.addresses?.[0] ?? activeDocument();
                        if (!address.startsWith(PROJECT)) return {ok: false, code: "unavailable", reason: historyText("commands.open-versions.noDocument")};
                        void session.show(address, nameOf(address));
                        return {ok: true, value: null};
                    }}},
                    [EDITOR_TOOLBAR_POINT]: menuImplementations(TOOLBAR_ITEMS),
                    [EDITOR_TITLE_POINT]: menuImplementations(TITLE_ITEMS),
                    [EDITOR_TAB_CONTEXT_POINT]: menuImplementations(TAB_ITEMS),
                    [EXPLORER_CONTEXT_POINT]: menuImplementations(EXPLORER_ITEMS),
                    [WORKBENCH_OVERLAYS_POINT]: {[VERSIONS_OVERLAY]: overlay},
                },
            };
        },
    })],
};
