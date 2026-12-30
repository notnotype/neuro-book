/**
 * 资源管理器视图的宿主（docs/specs/workbench/files-explorer.md 的“新应用的插件、命令与界面”）：工作台为视图建的每个
 * 实例经它挂上会话，把控制器的状态折成 `FilesExplorerView` 的 props，把界面事件翻成命令或控制器调用。具名动作（工具栏、
 * 右键菜单）执行命令，组件不知道命令 id；树内的焦点移动、展开收起、选择，内联输入与确认框的提交直接调控制器。用
 * 渲染函数写：`bun test` 不能导入 `.vue`。
 */

import type {Modifiers, TreeKey} from "@notnotype/nb-tree";
import {defineComponent, h, onBeforeUnmount, shallowRef, watch} from "vue";
import type {Component, ComputedRef, PropType} from "vue";

import {arrangeMenu, currentKeyPlatform} from "nbook/plugins/commands/shared/contracts";
import type {CommandService, MenuItemRegistry} from "nbook/plugins/commands/shared/contracts";
import type {PublicStateService} from "nbook/plugins/state/shared/contracts";
import {OPEN_PROJECT_COMMAND} from "nbook/plugins/projects/shared/contracts";
import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {diagnosticText} from "nbook/shared/localized-text";
import type {TextResolver} from "nbook/shared/localized-text";

import type {DropAction, DropOver} from "./actions/drop";
import type {CollisionChoice} from "./actions/paste-plan";
import {NEW_CONVERSATION_COMMAND} from "./commands";
import type {Dialog, ExplorerController, KeyOutcome} from "./controller";
import type {SessionScope} from "./sessions/session-list";
import type {SessionsViewState} from "./sessions/view-state";
import {nameErrorText} from "./feedback-text";
import type {ExplorerContextItemDeclaration} from "../shared/contracts";
import {menuEntries} from "./menu";
import type {MenuEntry} from "./menu";
import type {ExplorerSession} from "./session";
import type {FileFind} from "./file-find";
import {creatingId} from "./tree/rows";
import type {Row} from "./tree/rows";
import {EXPLORER_VIEW_IDS} from "./tree/views";
import type {ExplorerViewKind, ViewScope} from "./tree/views";

export interface ExplorerViewHostOptions {
    readonly session: ExplorerSession;
    /** 画哪个视图；不给时是不分视图的整棵树（官网的演示、Lab）。 */
    readonly view?: ExplorerViewKind;
    /** 树的可访问名称：视图标题。不给时用缺省的。 */
    readonly label?: () => string;
    readonly commands: Pick<CommandService, "execute" | "get" | "isEnabled">;
    /** 读菜单项的 `when` 与 `toggled`。 */
    readonly state: Pick<PublicStateService, "read">;
    /** 别的插件经 `explorer.context` 贡献的菜单项。 */
    readonly contextMenu: MenuItemRegistry<ExplorerContextItemDeclaration>;
    /** 菜单项与重命名错误的文字，以及贡献的菜单项标题（可能是 `TextRef`）经窗口端口解析。 */
    readonly text: TextResolver;
    /** 窗口绑定的作品的显示名，项目根显示它；没有绑定项目时为 null。 */
    readonly projectTitle: string | null;
    /** 资源管理器的两个设置项（`shared/settings.ts`），改了即时生效。 */
    readonly display: ComputedRef<{readonly indentGuides: "none" | "hover" | "always"; readonly hideMarkdownExtension: boolean}>;
    /** 按名称找文件；只有文件视图有。 */
    readonly find?: FileFind;
    /** 命令执行失败（界面已经可用时不该发生）：记诊断。 */
    readonly report: (id: string, reason: string) => void;
}

/** 会话视图在树之外要画的东西：搜索框、底栏、空态与失败。 */
function sessionsState(sessions: NonNullable<ExplorerController["sessions"]>): SessionsViewState {
    const {list} = sessions;
    return {scope: sessions.scope(), available: list.available.value, count: list.items.value.length, status: list.status.value, context: list.context.value, total: list.total.value, hasMore: list.hasMore.value, settled: list.settled.value, query: list.query.value, now: list.now.value};
}

/** 确认框的对象在哪：用来决定它画在哪个视图里。 */
function dialogAddress(dialog: Dialog): string | undefined {
    if (dialog.kind === "delete") return dialog.items[0]?.address;
    if (dialog.kind === "display") return dialog.address;
    return dialog.kind === "dirty-copy" ? dialog.documents[0] : dialog.source;
}

const EDITOR_OPEN_COMMAND = "nbook.editor.open";

/** 贡献项的 key 前缀：与固定动作的命令 id 分开，点了以后按贡献 id 找回菜单项、带上选择执行。 */
const CONTRIBUTED = "menu:";

const SELECTION_CONTEXT: ReadonlySet<string> = new Set(["selection"]);

/** 一次右键作用的对象：被右键的选择里的资源，按树里的顺序；文件夹没有可匹配后缀的名字（`name` 为 null）。 */
type MenuTarget = {readonly address: string; readonly name: string | null};

/**
 * 别的插件贡献的右键菜单项（docs/specs/workbench/files-explorer.md 的“右键菜单”）：排在固定动作之后，每节前一条分隔线；
 * 根行没有贡献项。
 */
function contributedEntries(row: Row, targets: ReadonlyArray<MenuTarget>, options: ExplorerViewHostOptions): MenuEntry[] {
    if (row.kind !== "entry" || targets.length === 0) return [];
    const sections = arrangeMenu(options.contextMenu.items(), {
        command: (id) => {
            const command = options.commands.get(id);
            return command.ok ? command.value : null;
        },
        isEnabled: (id) => options.commands.isEnabled(id),
        isOn: (key) => {
            const read = options.state.read(key);
            return read.status === "ready" && read.value === true;
        },
        text: options.text,
        platform: currentKeyPlatform(),
        current: targets.map((target) => target.name),
        contexts: SELECTION_CONTEXT,
    });
    return sections.flatMap((section): MenuEntry[] => [
        {kind: "separator"},
        ...section.map((entry): MenuEntry => ({kind: "item", key: `${CONTRIBUTED}${entry.id}`, label: entry.label, disabled: !entry.enabled, reason: entry.enabled ? null : (entry.reason ?? entry.label), checked: entry.checked, danger: false, shortcut: entry.shortcut})),
    ]);
}

export function createExplorerViewHost(view: Component, options: ExplorerViewHostOptions): Component {
    const {session} = options;
    const scope: ViewScope = options.view ?? "all";
    const execute = (id: string, args: Record<string, unknown> = {}): void => {
        void options.commands.execute(id, args).then((result) => {
            if (!result.ok) options.report(id, `${result.code}：${diagnosticText(result.reason)}`);
        });
    };
    return defineComponent({
        name: "ExplorerViewHost",
        props: {context: {type: Object as PropType<ViewContext>, required: true}},
        setup: (props) => {
            onBeforeUnmount(session.attach({id: props.context.id, generation: props.context.generation, visible: props.context.visible}));
            /**
             * 打开着的右键菜单：属于这个视图实例，视图卸载即消失。`targets` 是打开那一刻被右键的选择（贡献项执行时收到的就是它，
             * 不是点下去时的选择）。
             */
            const menu = shallowRef<{readonly x: number; readonly y: number; readonly row: string; readonly targets: ReadonlyArray<MenuTarget>} | null>(null);
            const head = viewHeadOf(props.context);
            /** 菜单原语先执行选中的项、再报关闭；这里留着最近一次打开时的对象，执行贡献项时不受关闭的先后影响。 */
            let lastTargets: ReadonlyArray<MenuTarget> = [];
            const runContributed = (id: string): void => {
                const item = options.contextMenu.items().find((candidate) => candidate.id === id);
                if (item === undefined) return;
                const {declaration} = item;
                execute(declaration.command, declaration.context === "selection" ? {addresses: lastTargets.map((target) => target.address)} : {...(declaration.args ?? {})});
            };
            // 切换显示清单文件：投影变了，未提交的菜单随之关闭（拖动由控制器取消）。
            onBeforeUnmount(watch(() => session.controller.value?.showManifests.value, () => {
                menu.value = null;
            }));
            /** 这个对象是不是画在本视图里：输入框、确认框、结果与提示按它们的地址分到一个视图，同一时刻只画一份。 */
            const mine = (address: string | undefined): boolean => scope === "all" || (address !== undefined && session.controller.value?.viewOf(address) === scope);
            /** 结果区画在发起它的视图里；那个视图收着时画到文件视图：它挡着四个视图的操作，出口要看得见。 */
            const shows = (address: string | undefined): boolean => {
                if (scope === "all") return true;
                const owner = address === undefined ? undefined : session.controller.value?.viewOf(address);
                if (owner === undefined) return false;
                return scope === (session.view(EXPLORER_VIEW_IDS[owner])?.visible.value === true ? owner : "files");
            };
            // 视图卸载：这个实例上的拖动手势随之消失，控制器里的拖动也取消。
            onBeforeUnmount(() => {
                if (mine(session.controller.value?.drag.value?.sources[0])) session.controller.value?.cancelDrag();
            });
            return () => {
                const controller = session.controller.value;
                const selection = controller?.selectionIn(scope);
                const editingNow = controller?.editing.value ?? null;
                const editing = editingNow !== null && mine(editingNow.mode === "create" ? editingNow.creating.parent : editingNow.address) ? editingNow : null;
                const dialogNow = controller?.dialog.value ?? null;
                const dialog = dialogNow !== null && mine(dialogAddress(dialogNow)) ? dialogNow : null;
                const notice = controller?.notice.value ?? null;
                const report = controller?.report.value ?? null;
                const running = controller?.running.value ?? null;
                const unknown = controller?.unknown.value ?? null;
                const drag = controller?.drag.value ?? null;
                const scroll = controller?.scrollRequest.value ?? null;
                const rows = controller?.rowsOf(scope) ?? [];
                const opened = menu.value;
                const menuRow = opened === null ? undefined : rows.find((row) => row.id === opened.row);
                const menuItems = opened === null || menuRow === undefined || controller === null ? [] : [...menuEntries(menuRow, controller.available.value, options.text), ...contributedEntries(menuRow, opened.targets, options)];
                return h(view, {
                    view: options.view ?? null,
                    sessions: scope === "sessions" && controller?.sessions !== undefined ? sessionsState(controller.sessions) : null,
                    headSlots: head?.slots.value ?? null,
                    find: options.find?.state.value ?? null,
                    onFindToggle: (open: boolean) => options.find?.setOpen(open),
                    onFindQuery: (query: string) => options.find?.setQuery(query),
                    onFindOpen: (address: string, keep: boolean) => execute(EDITOR_OPEN_COMMAND, {address, mode: keep ? "permanent" : "preview"}),
                    onSessionScope: (next: SessionScope) => session.setSessionsView({scope: next}),
                    onSessionSearch: (query: string) => controller?.sessions?.list.setQuery(query),
                    onSessionRetry: () => controller?.sessions?.list.retry(),
                    // 别的视图的树也发离底距离，只有会话视图的算数。
                    onSessionEnd: (distance: number) => {
                        if (scope === "sessions") controller?.sessions?.list.reachEnd(distance);
                    },
                    onNewConversation: () => execute(NEW_CONVERSATION_COMMAND),
                    onViewAll: () => session.setSessionsView({scope: "all"}),
                    ...(options.label === undefined ? {} : {label: options.label()}),
                    rows,
                    selected: selection?.selected ?? [],
                    focus: selection?.focus ?? null,
                    ready: controller !== null,
                    projectTitle: options.projectTitle,
                    indentGuides: options.display.value.indentGuides,
                    hideMarkdownExtension: options.display.value.hideMarkdownExtension,
                    notice: notice !== null && mine(notice.address) ? notice : null,
                    // 偏好记录的问题只在文件视图说一次。
                    problem: scope === "all" || scope === "files" ? session.problem.value : null,
                    editing: editing === null ? null : {
                        id: editing.mode === "create" ? creatingId(editing.creating.parent) : editing.address,
                        name: editing.name,
                        error: editing.error === null ? null : nameErrorText(options.text, editing.error),
                        busy: editing.busy,
                    },
                    // 没有一项可做（挂载方案的虚拟根）时不出菜单，不画一个空面板。
                    menu: opened === null || menuItems.length === 0 ? null : {x: opened.x, y: opened.y, entries: menuItems},
                    dialog,
                    report: report !== null && shows(report.items[0]?.address) ? report : null,
                    running: running !== null && shows(running.address) ? running : null,
                    unknown: unknown !== null && shows(unknown.items[0]?.address) ? unknown : null,
                    drag: drag !== null && mine(drag.sources[0]) ? drag : null,
                    motion: controller?.motion.value ?? null,
                    startDrag: (id: string): boolean => controller?.startDrag(id, scope) ?? false,
                    previewDrop: (over: DropOver | null): DropAction => controller?.previewDrop(over) ?? {kind: "none"},
                    focusRequest: controller?.focusRequestOf(scope) ?? 0,
                    scrollRequest: scroll !== null && mine(scroll.id) ? scroll : null,
                    handleKey: (key: TreeKey, page: number): KeyOutcome => controller?.key(key, page, scope) ?? "none",
                    onRowPress: (id: string, modifiers: Modifiers, part: "twisty" | "row") => controller?.click(id, modifiers, part, scope),
                    onRowActivate: (id: string) => controller?.activate(id),
                    onRowContext: (id: string, x: number, y: number) => {
                        if (controller === null) return;
                        controller.contextSelect(id, scope);
                        const chosen = new Set(controller.selection.value.selected);
                        lastTargets = controller.rows.value.flatMap((row): MenuTarget[] => (row.kind === "entry" && chosen.has(row.id) ? [{address: row.address, name: row.type === "directory" ? null : row.name}] : []));
                        menu.value = {x, y, row: id, targets: lastTargets};
                    },
                    onMenuCommand: (key: string) => (key.startsWith(CONTRIBUTED) ? runContributed(key.slice(CONTRIBUTED.length)) : execute(key)),
                    onMenuClose: () => {
                        menu.value = null;
                    },
                    onRetry: (address: string) => controller?.retry(address),
                    onReconnect: (scheme: string) => controller?.model.reconnect(scheme),
                    onOpenProject: () => execute(OPEN_PROJECT_COMMAND),
                    onDismissNotice: () => controller?.dismissNotice(),
                    onDismissReport: () => controller?.dismissReport(),
                    onCancelRunning: () => controller?.running.value?.cancel(),
                    onPrefsRetry: () => void session.retryPreferences(),
                    onPrefsDiscard: () => session.discardPreferences(),
                    onEditInput: (name: string) => controller?.editName(name),
                    onEditCommit: () => void controller?.commitEdit(),
                    onEditCancel: () => controller?.cancelEdit(),
                    onDeleteConfirm: () => void controller?.confirmDelete(),
                    onDisplayCommit: (title: string, icon: string) => void controller?.commitDisplay(title, icon),
                    onDialogClose: () => controller?.closeDialog(),
                    onCollision: (choice: CollisionChoice, all: boolean) => controller?.resolveCollision(choice, all),
                    onDirtyCopy: (choice: "save" | "disk" | "cancel") => controller?.answerDirtyCopy(choice),
                    onRecheck: () => controller?.recheck(),
                    onAbandon: () => controller?.abandon(),
                    onDragHover: (over: DropOver | null) => controller?.hoverDrag(over),
                    onDragDrop: (over: DropOver | null) => void controller?.dropDrag(over),
                    onDragExpand: (id: string) => controller?.model.expand(id),
                    onDragCancel: () => controller?.cancelDrag(),
                });
            };
        },
    });
}
