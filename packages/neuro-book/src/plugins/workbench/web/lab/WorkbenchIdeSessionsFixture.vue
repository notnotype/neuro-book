<script setup lang="ts">
/**
 * 完整 IDE 工作台里的右栏（`WorkbenchSurface` · `ide-unified-sessions`）：真实的布局文档、标题栏、资源管理器树、状态栏与两层右栏。右栏停着“对话”
 * “会话”和一份资源管理器，照产品的规则切换；“会话”里是枢纽：Bot 与普通会话两段，右缘一条窄轨。点哪一场都切到“对话”接着聊；换到另一条来路的
 * 模型时先弹浮签。
 * 没有后端：筛选、改名、归档、答复与换模型都由这里改内存里的数据，发出去的话停在“正在思考”，不编回复。
 */
import {
    activateTab,
    applyGestureCommit,
    findTab,
    findTreeNode,
    isSectionCollapsed,
    presentationCollapse,
    projectLayoutDoc,
    rebaseForOperation,
    sectionCollapseBlock,
    setActiveContainer,
    setPanelCollapsed,
    setPanelHidden,
    tabKey,
} from "@notnotype/nb-workbench-layout";
import type {GridExtent, GridSwap} from "@notnotype/nb-layout";
import type {LayoutDoc, LayoutResult, PanelName} from "@notnotype/nb-workbench-layout";
import {createAgentContext, createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {
    AgentConversationContext,
    AgentConversationServices,
    AgentHubScope,
    AgentViewAction,
    ComposerHandoffStep,
    ComposerView,
    MessageView,
    MessagesAddBot,
    MessagesContactSection,
    MessagesLooseChat,
    MessagesTreeAction,
    PendingInputView,
} from "@notnotype/nb-agent-ui";
import {AgentConversationView, AgentMessagesList, AgentSessionHub, AgentSessionPanel, builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {PromptEditor, PromptTextView} from "@notnotype/nb-markdown/prompt";
import {IconButton, Popover} from "@notnotype/nb-ui/components";
import {computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, Teleport, watch} from "vue";

import {agentText} from "nbook/plugins/agent/shared/text";
import {externalModelKey, parseExternalModelKey} from "nbook/plugins/agent/shared/external-chats";
import {AGENT_MODE_NAMES} from "nbook/plugins/agent/shared/permissions";
import {SESSION_GROUPS_VIEW, SESSIONS_VIEW_CONTAINER} from "nbook/plugins/agent/shared/views";
import BotQuickSwitch from "nbook/plugins/agent/web/components/BotQuickSwitch.vue";
import SessionManage from "nbook/plugins/agent/web/components/SessionManage.vue";
import {useShowcaseConversation} from "nbook/plugins/agent/web/components/showcase-conversation";
import {RUNTIME, triggerMenu} from "nbook/plugins/agent/web/components/showcase-samples";
import {EXTERNAL_RUNTIME_META} from "nbook/plugins/agent/web/external-chats";
import {createHostMark} from "nbook/plugins/agent/web/host-marks";
import {externalEffort, externalGroups, externalModels, originIcon} from "nbook/plugins/agent/web/external-models";
import type {ExternalEngine, ExternalTexts} from "nbook/plugins/agent/web/external-models";
import {codexOverviewSample} from "nbook/plugins/agent/web/lab/codex-samples";
import {handoffPage} from "nbook/plugins/agent/web/model-handoff";
import {APPROVAL_OPTIONS} from "nbook/plugins/agent/web/session-settings";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import ExplorerTree from "nbook/plugins/explorer/web/components/ExplorerTree.vue";
import {explorerCatalogs} from "nbook/plugins/explorer/web/text";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {nbookMarkdownHost} from "nbook/plugins/markdown/web/host";
import {workbenchText, type WorkbenchTextKey} from "nbook/plugins/workbench/shared/text";
import type {AuxiliaryHeaderEntry} from "nbook/plugins/workbench/web/auxiliary-header";
import WorkbenchAuxiliaryHeader from "nbook/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue";
import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import type {PanelFrameAction, PanelHeadTab, PanelViewHead} from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import WorkbenchStatusBar from "nbook/plugins/workbench/web/components/WorkbenchStatusBar.vue";
import WorkbenchSurface from "nbook/plugins/workbench/web/components/WorkbenchSurface.vue";
import WorkbenchTitleBar from "nbook/plugins/workbench/web/components/WorkbenchTitleBar.vue";
import WorkbenchToolStrip from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import type {ToolStripEntry} from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import {FLAT_CARDS, type CardSpacing} from "nbook/plugins/workbench/web/shell/adjacency";
import {regionContainers, settleContainers, type ContainerCatalog} from "nbook/plugins/workbench/web/state/containers";
import {defaultLayoutDoc, openNewViewSection, placeContainerMates} from "nbook/plugins/workbench/web/state/default-tree";
import {collapseOrder, layoutProjectionOptions} from "nbook/plugins/workbench/web/state/layout-constraints";
import {effectiveVisibleTabs, regionEntries, regionEntryIntent, regionVisible, titleOnlyPanels} from "nbook/plugins/workbench/web/state/layout-present";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import type {PanelHeadSlots} from "nbook/plugins/workbench/web/views/view-head";
import type {ViewCatalog} from "nbook/plugins/workbench/web/views/registry";
import {providerIcon} from "nbook/ui/provider-icons";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {ASSISTANT, BOTS, CHAPTER, CURRENT_FILE, fileRows, NOW, OPEN_FOLDERS, SESSIONS, switchTrace, talkOf, WRITING} from "./ide-sessions-data";
import type {DemoBotChat, DemoSession} from "./ide-sessions-data";
import {workbenchSceneLocale} from "./workbench-text";

const props = defineProps<LabFixtureProps>();

const engine = createHostTextEngine({locale: workbenchSceneLocale(props.scene)});
engine.register("nbook.workbench", workbenchCatalogs.catalogs, workbenchCatalogs.source);
engine.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
engine.register("nbook.explorer", explorerCatalogs.catalogs, explorerCatalogs.source);
provideHostText(engine.port);
provideMarkdownHost(nbookMarkdownHost({}));
const message = (key: WorkbenchTextKey, params?: Readonly<Record<string, string | number>>): string => engine.port.t(workbenchText(key, params));
type AgentKey = Parameters<typeof agentText>[0];
const say = (key: AgentKey, params?: Parameters<typeof agentText>[1]): string => engine.port.t(agentText(key, params));

// ─── 布局：真实的声明与文档 ───────────────────────────────────────────────

const FILES_VIEW = "nbook.explorer.files";
const CHAT_VIEW = "nbook.agent.conversation";
/** 停在右栏的第二份资源管理器：产品里是从左栏拖过去的，这里另给一个 id，两边同时看得到。 */
const DOCKED_FILES_VIEW = "lab.explorer.docked";
const CATALOG: ViewCatalog = new Map([
    [FILES_VIEW, {title: "资源管理器", icon: "i-lucide-files", location: "sidebar", order: 1, layout: "fill"}],
    [CHAT_VIEW, {title: say("views.conversation.title"), icon: "i-lucide-messages-square", location: "auxiliarybar", order: 1, layout: "fill"}],
    [SESSION_GROUPS_VIEW, {title: say("views.session-groups.title"), icon: "i-lucide-list-tree", location: "auxiliarybar", order: 2, layout: "fill", container: SESSIONS_VIEW_CONTAINER, defaultPlaced: false}],
    [DOCKED_FILES_VIEW, {title: "资源管理器", icon: "i-lucide-files", location: "auxiliarybar", order: 3, layout: "fill", defaultPlaced: false}],
]);
const CONTAINERS: ContainerCatalog = new Map([
    [SESSIONS_VIEW_CONTAINER, {title: say("viewContainers.sessions-hub.title"), icon: "i-lucide-list-tree", location: "auxiliarybar", order: 1}],
]);

const orThrow = (result: LayoutResult): LayoutDoc => {
    if (!result.ok) throw new Error(result.message);
    return result.doc;
};

/** 缺省布局里没有“会话”：打开它，和产品同一条路。 */
function initialDoc(): LayoutDoc {
    const base = defaultLayoutDoc(CATALOG, CONTAINERS);
    const body = base.tree.root.kind === "branch" ? base.tree.root.children[0] : undefined;
    if (body?.kind === "branch") {
        const [, sidebar, , auxiliary] = body.children;
        if (sidebar !== undefined) sidebar.size = {...sidebar.size, width: 248};
        if (auxiliary !== undefined) auxiliary.size = {...auxiliary.size, width: 380};
    }
    const opened = openNewViewSection(base, SESSION_GROUPS_VIEW, "auxiliarybar", SESSIONS_VIEW_CONTAINER, CATALOG);
    if (!opened.ok) throw new Error(opened.message);
    const placed = settleContainers(placeContainerMates(opened.doc, CATALOG, CONTAINERS));
    const docked = openNewViewSection(placed, DOCKED_FILES_VIEW, "auxiliarybar", DOCKED_FILES_VIEW, CATALOG);
    if (!docked.ok) throw new Error(docked.message);
    return orThrow(setPanelHidden(orThrow(setActiveContainer(settleContainers(docked.doc), "auxiliarybar", SESSIONS_VIEW_CONTAINER)), "panel", true));
}

const doc = shallowRef<LayoutDoc>(initialDoc());
const extent = shallowRef<GridExtent | null>(null);
const cardSpacing = shallowRef<CardSpacing>(FLAT_CARDS);
const presented = shallowRef<Readonly<Record<string, GridExtent>>>({});
const preview = shallowRef<Readonly<Record<string, GridExtent>> | null>(null);
const maximized = ref<string | null>(null);
const focusedPanel = ref<string | null>(null);
const pinned = ref<readonly string[]>([]);

const options = computed(() => ({doc: doc.value, catalog: CATALOG, viewportWidth: extent.value?.width ?? 1440, cardSpacing: cardSpacing.value, auxiliaryHeader: true, hideAuxiliaryRail: true}));
const collapse = computed(() => (extent.value === null
    ? {removed: new Set<string>(), squeezed: false}
    : presentationCollapse(doc.value, extent.value, {...layoutProjectionOptions(options.value), order: collapseOrder(doc.value), focused: focusedPanel.value})));
const projection = computed(() => projectLayoutDoc(doc.value, layoutProjectionOptions({...options.value, removed: collapse.value.removed, squeezed: collapse.value.squeezed})));
const titleOnly = computed(() => titleOnlyPanels(doc.value));
/** 与产品一致：对话与“会话”声明了 `VIEW_SURFACE: "paper"`。 */
const PAPER_VIEWS: ReadonlySet<string> = new Set([CHAT_VIEW, SESSION_GROUPS_VIEW]);
const paperPanels = computed<ReadonlySet<string>>(() => new Set(Object.entries(doc.value.panels).filter(([, panel]) => panel.tabs.some((tab) => tab.kind === "view" && PAPER_VIEWS.has(tab.viewId))).map(([id]) => id)));
const visible = computed(() => effectiveVisibleTabs(doc.value, {sizes: presented.value, preview: preview.value, removed: collapse.value.removed, maximized: maximized.value, fillers: projection.value.fillers}));
const showing = (region: PanelName): boolean => regionVisible(doc.value, region, {removed: collapse.value.removed, maximized: maximized.value}, visible.value);

function commit(operation: (current: LayoutDoc) => LayoutResult): void {
    const result = operation(rebaseForOperation(doc.value, projection.value, presented.value));
    if (result.ok) doc.value = settleContainers(result.doc);
}
function onGestureCommit(before: Readonly<Record<string, GridExtent>>, after: Readonly<Record<string, GridExtent>>, collapsed: Readonly<Record<string, boolean>>): void {
    doc.value = applyGestureCommit(doc.value, projection.value, {before, after, collapsed}).doc;
}
/** 切换容器时内容滑过去，同外壳的 `prepareRegionSwap`：右栏的入口横着排，横着滑。 */
const swap = shallowRef<Omit<GridSwap, "gap" | "window"> | null>(null);
function prepareSwap(region: PanelName, next: string): void {
    const entries = regionEntries(doc.value, region, CATALOG, CONTAINERS);
    const order = entries.map((entry) => entry.id);
    const from = entries.find((entry) => entry.current)?.id;
    if (from === undefined || from === next || !showing(region)) return;
    const sectionsOf = (id: string): string[] => [...(regionContainers(doc.value, region).find((container) => container.id === id)?.sections ?? [])];
    swap.value = {token: (swap.value?.token ?? 0) + 1, leaving: sectionsOf(from), entering: sectionsOf(next), axis: "width", direction: order.indexOf(next) > order.indexOf(from) ? 1 : -1};
}
function selectEntry(region: PanelName, container: string): void {
    const intent = regionEntryIntent(doc.value, region, container, {regionVisible: showing(region)});
    if (intent.kind === "none") return;
    maximized.value = null;
    rosterOpen.value = false;
    if (intent.kind === "show") prepareSwap(region, intent.container);
    commit((current) => {
        const shown = setPanelHidden(current, region, intent.kind === "hide");
        return shown.ok && intent.kind === "show" ? setActiveContainer(shown.doc, region, intent.container) : shown;
    });
}
const toggleRegion = (region: PanelName): void => commit((current) => setPanelHidden(current, region, showing(region)));

/** 把一个视图带到前面：它所在的容器成为当前的，收着就展开。 */
function revealView(viewId: string): void {
    commit((current) => {
        const found = findTab(current, tabKey({kind: "view", viewId}));
        const container = found === null ? undefined : current.panels[found.panel]?.container;
        if (container !== undefined) prepareSwap("auxiliarybar", container);
        if (found === null || container === undefined) return setPanelHidden(current, "auxiliarybar", false);
        const active = setActiveContainer(orThrow(setPanelHidden(current, "auxiliarybar", false)), "auxiliarybar", container);
        return active.ok && isSectionCollapsed(active.doc, found.panel) ? setPanelCollapsed(active.doc, found.panel, false) : active;
    });
}

// ─── 面板头 ───────────────────────────────────────────────────────────────

const viewOf = (panelId: string): string | null => {
    const tab = doc.value.panels[panelId]?.tabs[0];
    return tab?.kind === "view" ? tab.viewId : null;
};
const titleOf = (viewId: string): string => String(CATALOG.get(viewId)?.title ?? viewId);

function foldOf(panelId: string): {readonly collapsed: boolean} | null {
    const vertical = findTreeNode(doc.value.tree.root, panelId)?.parent?.orientation === "vertical";
    if (!titleOnly.value.has(panelId) || !vertical || sectionCollapseBlock(doc.value, panelId) !== null || maximized.value === panelId) return null;
    return {collapsed: isSectionCollapsed(doc.value, panelId)};
}
function onHeadActivate(panelId: string, key: string): void {
    if (viewOf(panelId) === CHAT_VIEW) {
        rosterOpen.value = !rosterOpen.value;
        return;
    }
    if (viewOf(panelId) === SESSION_GROUPS_VIEW) return;
    const fold = foldOf(panelId);
    commit((current) => (fold === null ? activateTab(current, key) : setPanelCollapsed(current, panelId, !fold.collapsed)));
}
function headTabs(panelId: string): PanelHeadTab[] {
    return (doc.value.panels[panelId]?.tabs ?? []).map((tab) => (tab.kind === "view"
        ? {id: tabKey(tab), label: tab.viewId === CHAT_VIEW ? current.value.title : titleOf(tab.viewId), icon: String(CATALOG.get(tab.viewId)?.icon ?? "")}
        : {id: tabKey(tab), label: tabKey(tab), icon: ""}));
}
const viewHead = (panelId: string): PanelViewHead | null => {
    const view = viewOf(panelId);
    if (view === CHAT_VIEW) return {key: "conversation", popup: {expanded: rosterOpen.value}, align: "start"};
    return view === SESSION_GROUPS_VIEW ? {key: "sessions", popup: null, align: "start"} : null;
};
const frameActions = (panelId: string): PanelFrameAction[] => [
    {id: "maximize", label: maximized.value === panelId ? "还原" : "最大化", icon: maximized.value === panelId ? "i-lucide-minimize-2" : "i-lucide-maximize-2", disabled: false, pressed: maximized.value === panelId},
];
function onFrameAction(panelId: string, action: string): void {
    if (action === "maximize") maximized.value = maximized.value === panelId ? null : panelId;
}

const auxiliaryLabels = {
    group: message("shell.auxiliaryHeader.label"),
    more: message("shell.auxiliaryHeader.more"),
    moreWaiting: message("shell.auxiliaryHeader.moreWaiting"),
    menu: message("shell.auxiliaryHeader.menu"),
    search: message("shell.auxiliaryHeader.search"),
    clear: message("shell.auxiliaryHeader.clear"),
    builtin: message("shell.auxiliaryHeader.builtin"),
    plugins: message("shell.auxiliaryHeader.plugins"),
    empty: message("shell.auxiliaryHeader.empty"),
    pin: message("shell.auxiliaryHeader.pin"),
    unpin: message("shell.auxiliaryHeader.unpin"),
    moreCurrent: (name: string) => message("shell.auxiliaryHeader.moreCurrent", {name}),
    waiting: (name: string, count: number) => message("shell.auxiliaryHeader.waiting", {name, count}),
    rowMenu: (name: string) => message("shell.auxiliaryHeader.rowMenu", {name}),
};
const auxiliaryEntries = computed<AuxiliaryHeaderEntry[]>(() => regionEntries(doc.value, "auxiliarybar", CATALOG, CONTAINERS).map((entry) => {
    const label = engine.port.t(entry.label.title);
    const chat = entry.views.includes(CHAT_VIEW);
    return {
        id: entry.id, label, tooltip: label, icon: entry.label.icon, viewId: entry.views.length === 1 ? entry.views[0]! : null, current: entry.current, pressed: entry.current && showing("auxiliarybar"),
        role: chat ? "chat" : "tool", detail: null, waiting: 0, external: false, pinned: !chat || pinned.value.includes(entry.id),
    };
}));
const activityEntries = computed<ToolStripEntry[]>(() => regionEntries(doc.value, "sidebar", CATALOG, CONTAINERS).map((entry) => {
    const label = engine.port.t(entry.label.title);
    return {id: entry.id, label, tooltip: label, icon: entry.label.icon, viewId: entry.views[0] ?? null, current: entry.current, pressed: entry.current && showing("sidebar")};
}));
const layoutButtons = computed(() => ({
    sidebar: {pressed: showing("sidebar"), disabled: false},
    panel: {pressed: showing("panel"), disabled: false},
    auxiliarybar: {pressed: showing("auxiliarybar"), disabled: false},
}));
const MENUS = ["文件", "编辑", "视图", "帮助"].map((label) => ({id: label, label, sections: []}));

// ─── 左栏的文件 ───────────────────────────────────────────────────────────

const openFolders = ref<ReadonlySet<string>>(new Set(OPEN_FOLDERS));
const files = computed(() => fileRows(openFolders.value));
const selectedFile = ref(CURRENT_FILE);
function onFilePress(id: string): void {
    selectedFile.value = id;
    const row = files.value.find((item) => item.id === id);
    if (row?.kind !== "entry" || !row.expandable) return;
    const next = new Set(openFolders.value);
    if (!next.delete(id)) next.add(id);
    openFolders.value = next;
}

// ─── 会话的数据：Bot 名下的聊天与普通会话各一份，互不重复 ─────────────────

interface BotState {
    readonly open: boolean;
    readonly chats: readonly (DemoBotChat & {readonly expanded: boolean})[];
}
const bots = ref<Readonly<Record<string, BotState>>>(Object.fromEntries(BOTS.map((bot, index) => [bot.key, {open: index < 2, chats: bot.chats.map((chat) => ({...chat, expanded: false}))}])));
const sessions = ref<readonly DemoSession[]>(SESSIONS);
const currentId = ref("lyra-main");

const ownerOf = (id: string) => BOTS.find((bot) => bots.value[bot.key]!.chats.some((chat) => chat.id === id)) ?? null;
const current = computed(() => {
    const owner = ownerOf(currentId.value);
    if (owner !== null) {
        const chat = bots.value[owner.key]!.chats.find((item) => item.id === currentId.value)!;
        return {id: chat.id, owner, title: chat.main ? owner.name : chat.title, at: chat.at, activity: chat.activity, session: null};
    }
    const session = sessions.value.find((item) => item.id === currentId.value) ?? null;
    return {id: currentId.value, owner: null, title: session?.title || say("tasks.untitled"), at: session?.updatedAt ?? NOW, activity: session?.status ?? "idle", session};
});

const patchChat = (id: string, patch: Partial<DemoBotChat & {expanded: boolean}>): void => {
    const owner = ownerOf(id);
    if (owner !== null) bots.value = {...bots.value, [owner.key]: {...bots.value[owner.key]!, chats: bots.value[owner.key]!.chats.map((chat) => (chat.id === id ? {...chat, ...patch} : chat))}};
};
const patchSession = (id: string, patch: Partial<DemoSession>): void => {
    sessions.value = sessions.value.map((item) => (item.id === id ? {...item, ...patch} : item));
};

/** 打开一场：看过就不再是未读，右栏切到“对话”。 */
function open(id: string): void {
    patchChat(id, {unread: 0});
    patchSession(id, {unread: false});
    currentId.value = id;
    rosterOpen.value = false;
    revealView(CHAT_VIEW);
}

let serial = 0;
function newSession(): void {
    serial += 1;
    const id = `new-${String(serial)}`;
    sessions.value = [...sessions.value, {id, title: "", updatedAt: NOW, status: "idle", kind: ASSISTANT.id, icon: ASSISTANT.icon, iconTitle: ASSISTANT.label}];
    open(id);
}

// ─── Bot 对话 ─────────────────────────────────────────────────────────────

const hostMark = createHostMark((key, params) => say(key as AgentKey, params as never));
const hubScope = shallowRef<AgentHubScope>({kind: "all"});
const botsOpen = ref(true);
const plainOpen = ref(true);
const hubFocus = computed(() => (hubScope.value.kind === "bot" ? hubScope.value.key : null));
const hubPlain = computed(() => ({waiting: sessions.value.some((item) => item.archived !== true && item.status === "waiting"), unread: sessions.value.some((item) => item.unread === true)}));
const presetsOpen = ref(false);
function startAddBot(): void {
    hubScope.value = {kind: "all"};
    botsOpen.value = true;
    setTimeout(() => (presetsOpen.value = true), 0);
}
const addBot = computed<MessagesAddBot>(() => ({open: presetsOpen.value, presets: {kind: "ready", items: [{id: "editor", name: "审稿搭子"}, {id: "lore", name: "考据助手"}]}, creating: null, problem: null}));
const contacts = computed<MessagesContactSection[]>(() => [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: BOTS.map((bot) => {
        const {open: treeOpen, chats} = bots.value[bot.key]!;
        const main = chats.find((chat) => chat.main)!;
        return {
            key: bot.key, name: bot.name, avatar: bot.avatar, host: hostMark(main.runtime ?? null), unread: main.unread, activity: chats.some((chat) => chat.activity === "waiting") ? "waiting" : chats.some((chat) => chat.activity === "running") ? "running" : "idle", last: bot.last, pinnedAt: null,
            status: main.activity === "waiting" ? bot.status : null,
            othersUnread: chats.some((chat) => !chat.main && chat.unread > 0),
            tree: {
                open: treeOpen, state: {kind: "ready"}, creating: false, problem: null, files: null,
                chats: chats.map((chat) => ({sessionId: chat.id, main: chat.main, title: chat.title, at: chat.at, unread: chat.unread, activity: chat.activity, unavailable: null, works: chat.works, open: chat.expanded, host: hostMark(chat.runtime ?? null)})),
            },
        };
    }).sort((a, b) => b.last.at - a.last.at),
}]);
const allContacts = computed(() => contacts.value.flatMap((section) => section.contacts));
const openContact = (key: string): void => open(bots.value[key]!.chats.find((chat) => chat.main)!.id);

function onTree(key: string, action: MessagesTreeAction): void {
    const state = bots.value[key]!;
    switch (action.type) {
        case "tree.toggle":
            bots.value = {...bots.value, [key]: {...state, open: action.open}};
            return;
        case "chat.open":
            open(action.sessionId);
            return;
        case "chat.toggle":
            patchChat(action.sessionId, {expanded: action.open});
            return;
        case "work.show":
            open(action.sessionId);
            return;
        case "work.stop": {
            const chat = state.chats.find((item) => item.id === action.sessionId);
            if (chat !== undefined) patchChat(chat.id, {activity: "idle", works: chat.works.map((work) => (work.id === action.id ? {...work, state: "stop", line: "停掉了"} : work))});
            return;
        }
        case "chat.create": {
            serial += 1;
            const id = `${key}-${String(serial)}`;
            bots.value = {...bots.value, [key]: {open: true, chats: [...state.chats, {id, main: false, title: "新聊天", at: NOW, unread: 0, activity: "idle", works: [], expanded: false}]}};
            open(id);
            return;
        }
        case "chat.rename":
            patchChat(action.sessionId, {title: action.title});
            return;
        case "chat.remove":
            if (currentId.value === action.sessionId) currentId.value = state.chats.find((chat) => chat.main)!.id;
            bots.value = {...bots.value, [key]: {...state, chats: state.chats.filter((chat) => chat.id !== action.sessionId)}};
            action.settled(null);
            return;
        default:
    }
}

// ─── 普通会话 ─────────────────────────────────────────────────────────────

const query = ref("");
const scope = ref<"project" | "all">("project");
const showArchived = ref(false);
const chosen = ref<ReadonlySet<string>>(new Set());
const expandedSessions = ref<Record<string, boolean>>({"s-volume2": true});
const filters = computed(() => [
    WRITING, ASSISTANT,
    ...(["codex", "antigravity"] as const).map((runtime) => ({id: `engine:${runtime}`, label: EXTERNAL_RUNTIME_META[runtime].name, icon: EXTERNAL_RUNTIME_META[runtime].icon})),
].map((filter) => ({...filter, active: chosen.value.has(filter.id)})));
function toggleFilter(id: string): void {
    const next = new Set(chosen.value);
    if (!next.delete(id)) next.add(id);
    chosen.value = next;
}
const shownSessions = computed(() => {
    const needle = query.value.trim().toLocaleLowerCase();
    const matches = (item: DemoSession): boolean => (showArchived.value || item.archived !== true) && (scope.value === "all" || item.elsewhere !== true)
        && (chosen.value.size === 0 || chosen.value.has(item.kind)) && item.title.toLocaleLowerCase().includes(needle);
    const direct = new Set(sessions.value.filter(matches).map((item) => item.id));
    // 只因为子会话符合才留下的父会话淡一档。
    const parents = new Set(sessions.value.filter((item) => item.parentId !== undefined && direct.has(item.id)).map((item) => item.parentId!));
    return sessions.value.filter((item) => direct.has(item.id) || parents.has(item.id)).map((item) => ({...item, host: hostMark(item.runtime ?? null), ...(direct.has(item.id) ? {} : {dimmed: true})}));
});
/** 对话顶上的名单也列得到旧的外部对话：和 Bot 按最近活动混排。 */
const looseChats = computed<MessagesLooseChat[]>(() => sessions.value.filter((item) => item.runtime !== undefined && item.parentId === undefined).map((item) => ({
    id: item.id, title: item.title, icon: item.icon!, source: item.iconTitle!, host: hostMark(item.runtime ?? null), at: item.updatedAt, activity: item.status === "waiting" || item.status === "running" ? item.status : "idle", unread: item.unread === true, deletable: true,
})));

const manage = ref<InstanceType<typeof SessionManage> | null>(null);
const rootRef = ref<HTMLElement | null>(null);
const describe = (id: string) => {
    const item = sessions.value.find((session) => session.id === id);
    return item === undefined ? null : {title: item.title, source: item.iconTitle ?? ""};
};
const rowOf = (id: string): HTMLElement | null => rootRef.value?.querySelector<HTMLElement>(`[data-session="${id}"], [data-messages-chat-row="${id}"]`) ?? null;

/** 问过之后真的改数据的那一步。 */
function applySession(action: AgentViewAction): void {
    if (action.type === "session.rename") patchSession(action.sessionId, {title: action.title});
    else if (action.type === "session.archive") patchSession(action.sessionId, {archived: true});
    else if (action.type === "session.restore") patchSession(action.sessionId, {archived: false});
    else if (action.type === "session.delete") {
        sessions.value = sessions.value.filter((item) => item.id !== action.sessionId && item.parentId !== action.sessionId);
        if (current.value.owner === null && current.value.session === null) currentId.value = "lyra-main";
    }
}
function onSession(action: AgentViewAction): void {
    if (action.type === "session.select") open(action.sessionId);
    else if (action.type === "session.create") newSession();
    else if (manage.value?.handle(action) !== true) applySession(action);
}

// ─── 对话：每一场各自的输入框、模型与发出去的话 ─────────────────────────

const engines = (["codex", "antigravity"] as const).map((runtime): ExternalEngine => {
    const overview = codexOverviewSample(runtime === "codex" ? "ready" : "antigravity-ready");
    return {runtime, name: EXTERNAL_RUNTIME_META[runtime].name, enabled: true, failure: null, catalog: overview.catalog, overview, loading: false, loggingIn: false, installing: false, overrides: {}};
});
const externalTexts: ExternalTexts = {say, formatTime: (at) => new Date(at).toLocaleTimeString("zh-CN", {hour: "2-digit", minute: "2-digit"}), now: () => NOW};
const models = [...RUNTIME.models, ...externalModels(engines, externalTexts)];
const groups = [...(RUNTIME.groups ?? []), ...externalGroups(engines, externalTexts)];

function runtimeFor(key: string): Pick<ComposerView, "modelKey" | "effectiveModel" | "effort"> {
    const picked = parseExternalModelKey(key);
    if (picked === null) return {modelKey: key, effectiveModel: RUNTIME.roles?.find((role) => role.key === key)?.modelLabel ?? models.find((model) => model.key === key)?.label ?? null, effort: RUNTIME.effort};
    const from = engines.find((item) => item.runtime === picked.runtime)!;
    const model = from.catalog!.models.find((item) => item.id === picked.model)!;
    return {modelKey: key, effectiveModel: model.name, effort: externalEffort(from, {model: model.id, effort: model.defaultEffort}, null)};
}
const startKey = (id: string): string => {
    const runtime = sessions.value.find((item) => item.id === id)?.runtime;
    return runtime === undefined ? "role:main" : externalModelKey(runtime, runtime === "codex" ? "gpt-6-luna" : "gemini-4-neon");
};

const talks = effectScope();
const talkById = new Map<string, ReturnType<typeof useShowcaseConversation>>();
/** 换模型的痕迹排在换的那一刻已经发出去的话后面。 */
const traces = shallowRef<Readonly<Record<string, readonly {readonly after: number; readonly view: MessageView}[]>>>({});
function talk(id: string): ReturnType<typeof useShowcaseConversation> {
    const known = talkById.get(id);
    if (known !== undefined) return known;
    const created = talks.run(() => useShowcaseConversation({
        now: () => NOW, phase: "正在思考", held: "你停止了这一轮",
        initial: () => ({
            ...RUNTIME, ...runtimeFor(startKey(id)), models, groups,
            modes: [
                {key: "normal", label: AGENT_MODE_NAMES.normal["zh-CN"], icon: "i-lucide-feather"},
                {key: "discuss", label: AGENT_MODE_NAMES.discuss["zh-CN"], icon: "i-lucide-messages-square"},
                {key: "plan", label: AGENT_MODE_NAMES.plan["zh-CN"], icon: "i-lucide-clipboard-list"},
            ],
            mode: "normal", approval: {value: "ask", options: [...APPROVAL_OPTIONS]}, resume: null, queued: [], attachments: [], recall: [], draft: {text: "", version: 0},
        }),
    }))!;
    talkById.set(id, created);
    return created;
}

/** 换到另一条来路：确认、搬过去、留一道痕迹。 */
const handoff = shallowRef<{readonly id: string; readonly key: string; readonly step: ComposerHandoffStep} | null>(null);
let moving: ReturnType<typeof setTimeout> | null = null;
function leaveHandoff(): void {
    if (moving !== null) clearTimeout(moving);
    moving = null;
    handoff.value = null;
}
watch(currentId, leaveHandoff);
onScopeDispose(() => {
    leaveHandoff();
    talks.stop();
});
const nameOf = (key: string | null): string => RUNTIME.roles?.find((role) => role.key === key)?.modelLabel ?? models.find((model) => model.key === key)?.label ?? "";
const iconOf = (key: string) => RUNTIME.roles?.find((role) => role.key === key)?.modelIcon ?? originIcon(key, models, groups);
const handoffView = computed(() => {
    const pending = handoff.value;
    if (pending === null || pending.id !== currentId.value) return null;
    const icon = iconOf(pending.key);
    return {...handoffPage({key: pending.key, name: nameOf(pending.key), ...(icon === undefined ? {} : {icon})}, current.value.owner), step: pending.step};
});
function land(id: string, key: string): void {
    const live = talk(id);
    const from = live.composer.value.modelKey;
    live.composer.value = {...live.composer.value, ...runtimeFor(key)};
    const icon = iconOf(key);
    const view = {
        model: nameOf(key), ...(icon === undefined ? {} : {icon}),
        ...(parseExternalModelKey(key) === null ? {} : {note: agentText(ownerOf(id) === null ? "externalChats.handoff.traceNote" : "externalChats.handoff.traceNoteBot")}),
        ...(from === null ? {} : {back: {modelKey: from, label: nameOf(from)}}),
    };
    const list = traces.value[id] ?? [];
    traces.value = {...traces.value, [id]: [...list, {after: live.sent.value.length, view: switchTrace(`switch-${id}-${String(list.length)}`, view)}]};
}

/** 等用户的那两场：一处改稿要点头，一个问题要选。答完就不再亮。 */
const pendingInputs = computed<PendingInputView[]>(() => {
    if (current.value.activity !== "waiting") return [];
    if (current.value.id === "ayan-main") {
        const before = "他靠着船舷闭上眼。四日未眠，连霜落在睫上都觉不出冷。";
        return [{
            kind: "approval", id: "ap-ch41", toolCallId: "tc-ch41", tool: "edit", toolId: "nbook.agent.edit", args: {path: "project://正文/第41章_半枚星玦.md"},
            preview: {state: "ready", files: [{address: "project://正文/第41章_半枚星玦.md", kind: "diff", before, after: before.replace("四日", "三日")}]},
        }];
    }
    return [{
        kind: "question", id: "q-place", toolCallId: "tc-place",
        questions: [{question: "纤道一夜走不完，这里怎么处理？", options: [{label: "把出发改到戌时", description: "第 42 章开头往前挪三个时辰。"}, {label: "半途在废窑歇脚", description: "多一场两人独处的戏。"}]}],
    }];
});

const ctx = computed<AgentConversationContext>(() => {
    const {id, owner, title, at, session} = current.value;
    const live = talk(id);
    const traceList = traces.value[id] ?? [];
    const tail = [...live.sent.value.flatMap((item, index) => [...traceList.filter((trace) => trace.after === index).map((trace) => trace.view), item]), ...traceList.filter((trace) => trace.after >= live.sent.value.length).map((trace) => trace.view)];
    const fresh = id.startsWith("new-") || (owner !== null && !owner.chats.some((chat) => chat.id === id));
    const occupied = handoff.value?.step.kind === "moving";
    return createAgentContext({
        session: {
            id, title, summary: owner?.summary ?? "", profileName: owner?.name ?? session?.iconTitle ?? "", profileIcon: session?.icon ?? "i-lucide-sparkles",
            ...(owner === null ? {} : {avatar: owner.avatar, identity: {name: owner.name, avatar: owner.avatar}}), archived: session?.archived === true, summaryState: "idle",
        },
        availability: {status: "ready", message: "", actions: []},
        interaction: {
            placement: "dock", canSend: !occupied, canChangeRuntime: !occupied, canChangeMode: true, canAnswer: true, canSteer: true, canQueue: true, canStop: true, canCreate: false, canMutateHistory: false,
            canManageModels: true, canManageExternal: true, canRegisterAttachments: true, canInspectContext: true, triggers: ["@", "/", "$"], commands: ["compact", "model", "plan", "mode"],
        },
        run: live.run.value,
        messages: [...(fresh ? [] : talkOf(id, title, at, session?.runtime)), ...tail],
        pendingInputs: pendingInputs.value,
        dockState: {collapsed: false, index: 0, wizard: {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}}},
        activeCalls: [],
        composer: {...live.composer.value, handoff: handoffView.value},
        panels: {},
        usage: {contextTokens: 18_400, contextLimit: 200_000, totalTokens: 32_100, input: 24_200, output: 1_800, cacheRead: 11_200, cacheWrite: 0, cacheHitRate: 0.71, cost: 0.02, currency: "USD"},
        now: NOW,
    });
});

const originOf = (key: string | null): string => parseExternalModelKey(key ?? "")?.runtime ?? "builtin";
function onConversation(action: AgentViewAction): void {
    const id = currentId.value;
    if (action.type.startsWith("session.")) {
        onSession(action);
        return;
    }
    if (action.type === "model.set" && action.modelKey !== null && originOf(action.modelKey) !== originOf(talk(id).composer.value.modelKey)) {
        handoff.value = {id, key: action.modelKey, step: {kind: "confirm"}};
        return;
    }
    if (action.type === "model.set" && action.modelKey !== null) {
        talk(id).composer.value = {...talk(id).composer.value, ...runtimeFor(action.modelKey)};
        return;
    }
    if (action.type === "model.handoff") {
        const pending = handoff.value;
        if (action.choice !== "confirm" || pending === null) {
            leaveHandoff();
            return;
        }
        handoff.value = {...pending, step: {kind: "moving", text: agentText("externalChats.handoff.stage.digest")}};
        moving = setTimeout(() => {
            leaveHandoff();
            land(pending.id, pending.key);
        }, 1200);
        return;
    }
    if (action.type === "input.submit") {
        patchChat(id, {activity: "idle"});
        patchSession(id, {status: "idle"});
        return;
    }
    talk(id).handle(action);
}

const services: AgentConversationServices = {
    resolveTriggerMenu: triggerMenu,
    resolveAttachmentUrl: (target) => [...talkById.values()].map((live) => live.attachmentUrl(target)).find((url) => url !== null) ?? null,
};
const registry = createAgentViewRegistry([...builtinContributions]);
const renderers: AgentViewRenderers = {
    icons: (icon) => (icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null),
    markdown: MarkdownDisplay,
    promptEditor: PromptEditor,
    promptTextView: PromptTextView,
};

// ─── “对话”的头与它展开的名单 ─────────────────────────────────────────────

const rosterOpen = ref(false);
const rosterQuery = ref("");
const headSlots = shallowRef<PanelHeadSlots | null>(null);
const hubSlots = shallowRef<PanelHeadSlots | null>(null);
function onHeadSlots(panelId: string, slots: PanelHeadSlots | null): void {
    const view = viewOf(panelId);
    if (view === CHAT_VIEW) headSlots.value = slots;
    else if (view === SESSION_GROUPS_VIEW) hubSlots.value = slots;
}
const hubHead = computed(() => (hubSlots.value === null ? null : {title: hubSlots.value.title, end: hubSlots.value.end}));
const slot = (name: "title" | "afterTitle" | "end" | "handle" | "start") => computed(() => {
    const element = headSlots.value?.[name];
    return element instanceof HTMLElement ? element : null;
});
const [startSlot, titleSlot, afterSlot, endSlot, anchorSlot] = [slot("start"), slot("title"), slot("afterTitle"), slot("end"), slot("handle")];
const headTargets = computed(() => (startSlot.value === null || titleSlot.value === null || endSlot.value === null || anchorSlot.value === null
    ? null
    : {start: startSlot.value, title: titleSlot.value, ...(afterSlot.value === null ? {} : {afterTitle: afterSlot.value}), end: endSlot.value, anchor: anchorSlot.value}));

const appearance = ref<"light" | "dark">(document.documentElement.dataset.nbAppearance === "dark" ? "dark" : "light");
function setAppearance(next: "light" | "dark"): void {
    appearance.value = next;
    document.documentElement.dataset.nbAppearance = next;
}
</script>

<template>
    <div ref="rootRef" class="ide-sessions" data-lab-subject data-ide-sessions :data-current-session="currentId">
        <div class="ide-sessions__titlebar">
            <WorkbenchTitleBar
                project="星瑕"
                :menus="MENUS"
                search-shortcut="Ctrl+Shift+P"
                :layout="layoutButtons"
                :items="[]"
                mode="ide"
                :scenes="[]"
                active-scene-id=""
                :scene-actions="[]"
                :appearance="appearance"
                @toggle-part="toggleRegion"
                @set-appearance="setAppearance"
            />
        </div>
        <WorkbenchSurface
            class="ide-sessions__surface"
            :doc="doc"
            :projection="projection"
            :maximized="maximized"
            :title-only-panels="titleOnly"
            :paper-panels="paperPanels"
            :swap="swap"
            context-key="lab:ide-sessions"
            @extent="(next) => (extent = next)"
            @card-spacing="(spacing) => (cardSpacing = spacing)"
            @presented="(sizes) => (presented = sizes)"
            @preview="(sizes) => (preview = sizes)"
            @gesture-commit="onGestureCommit"
            @focus-panel="(panel) => (focusedPanel = panel)"
        >
            <template #activitybar="{joined}">
                <WorkbenchToolStrip
                    :label="message('shell.activityBar')"
                    :more-label="message('common.more')"
                    :joined="joined"
                    :entries="activityEntries"
                    :items="[{id: 'settings', title: message('titlebar.settings'), icon: 'i-lucide-settings', interactive: true, pressed: false, disabledReason: null}]"
                    @select="(id) => selectEntry('sidebar', id)"
                />
            </template>
            <template #statusbar>
                <WorkbenchStatusBar project="星瑕" :panel-hidden="!showing('panel')" :unread-notifications="0" :popover-boundary="rootRef" @toggle-panel="toggleRegion('panel')" />
            </template>
            <template #strip="{region}">
                <WorkbenchAuxiliaryHeader
                    v-if="region === 'auxiliarybar'"
                    :entries="auxiliaryEntries"
                    :labels="auxiliaryLabels"
                    @select="(id: string) => selectEntry('auxiliarybar', id)"
                    @pin="(id: string, on: boolean) => (pinned = on ? [...pinned, id] : pinned.filter((item) => item !== id))"
                />
            </template>
            <template #head="{panelId, idPrefix}">
                <div v-if="doc.panels[panelId]?.role === 'editor'" class="ide-sessions__tabs" role="tablist">
                    <button type="button" role="tab" aria-selected="true" class="ide-sessions__tab is-active nb-ui-focus-ring-inset"><span class="i-lucide-file-text size-3.5 shrink-0" aria-hidden="true" />第42章_残炉.md</button>
                    <button type="button" role="tab" aria-selected="false" class="ide-sessions__tab nb-ui-focus-ring-inset"><span class="i-lucide-file-text size-3.5 shrink-0" aria-hidden="true" />断霜津.md</button>
                </div>
                <WorkbenchPanelHead
                    v-else
                    :panel-id="panelId"
                    :label="headTabs(panelId)[0]?.label ?? panelId"
                    :tabs="headTabs(panelId)"
                    :active="doc.panels[panelId]?.active ?? null"
                    :more-label="message('common.more')"
                    :id-prefix="idPrefix"
                    :title-only="titleOnly.has(panelId)"
                    :view-head="viewHead(panelId)"
                    :fold="foldOf(panelId)"
                    :frame-actions="frameActions(panelId)"
                    @activate="(key: string) => onHeadActivate(panelId, key)"
                    @action="(action: string) => onFrameAction(panelId, action)"
                    @head-slots="(slots: PanelHeadSlots | null) => onHeadSlots(panelId, slots)"
                />
            </template>
            <template #content="{contentKey, panelId}">
                <article v-if="doc.panels[panelId]?.role === 'editor'" class="ide-sessions__sheet">
                    <div class="ide-sessions__page">
                        <h1>{{ CHAPTER.title }}</h1>
                        <p v-for="(paragraph, index) in CHAPTER.paragraphs" :key="index">{{ paragraph }}</p>
                    </div>
                </article>
                <ExplorerTree v-else-if="contentKey === `view:${FILES_VIEW}`" class="h-full w-full" :rows="files" :selected="[selectedFile]" :focus="selectedFile" label="资源管理器" project-title="星瑕" :handle-key="() => 'none'" @row-press="onFilePress" />
                <ExplorerTree v-else-if="contentKey === `view:${DOCKED_FILES_VIEW}`" class="h-full w-full" :rows="files" :selected="[selectedFile]" :focus="selectedFile" label="资源管理器" project-title="星瑕" :handle-key="() => 'none'" data-docked-explorer @row-press="onFilePress" />
                <div v-else-if="contentKey === `view:${SESSION_GROUPS_VIEW}`" class="h-full w-full" data-session-groups>
                    <AgentSessionHub v-model:scope="hubScope" v-model:query="query" :contacts="allContacts" :plain="hubPlain" :head="hubHead" can-add-bot @new-session="newSession" @new-chat="(key: string) => onTree(key, {type: 'chat.create'})" @add-bot="startAddBot">
                        <template #default="{scope: shown, tools}">
                            <div v-if="shown.kind !== 'plain'" data-bot-sessions>
                                <AgentMessagesList
                                    v-model:section-open="botsOpen"
                                    embedded
                                    :bot-query="query"
                                    :focus="hubFocus"
                                    :tools-target="tools"
                                    :sections="contacts"
                                    :selected-contact="current.owner?.key ?? null"
                                    :selected-session="currentId"
                                    :now="NOW"
                                    :add-bot="addBot"
                                    @open-contact="openContact"
                                    @tree="onTree"
                                    @add-bot-open="(value: boolean) => (presetsOpen = value)"
                                    @add-bot="presetsOpen = false"
                                />
                            </div>
                            <AgentSessionPanel
                                v-if="shown.kind !== 'bot'"
                                v-model:query="query"
                                v-model:show-archived="showArchived"
                                v-model:expanded="expandedSessions"
                                v-model:section-open="plainOpen"
                                embedded
                                :solo="shown.kind === 'plain'"
                                :tools-target="tools"
                                :items="shownSessions"
                                :scope="{value: scope}"
                                :selected-id="currentId"
                                :now="NOW"
                                :profiles="filters"
                                @action="onSession"
                                @toggle-profile="toggleFilter"
                                @update:scope="(value: 'project' | 'all') => (scope = value)"
                            />
                        </template>
                    </AgentSessionHub>
                </div>
                <div v-else-if="contentKey === `view:${CHAT_VIEW}`" class="h-full w-full" data-ide-conversation>
                    <AgentConversationView :key="currentId" class="h-full w-full" :ctx="ctx" :services="services" :registry="registry" :renderers="renderers" head-align="start" :head-targets="headTargets" @action="onConversation" />
                    <Teleport v-if="titleSlot !== null" :to="titleSlot">
                        <span class="ide-sessions__chevron i-lucide-chevron-down" :class="{'is-open': rosterOpen}" aria-hidden="true" />
                    </Teleport>
                    <Teleport v-if="afterSlot !== null" :to="afterSlot">
                        <BotQuickSwitch :contacts="allContacts" :current-key="current.owner?.key ?? null" :include-current="false" :host-el="afterSlot" :label="say('conversation.messages.quickSwitch')" @select="openContact" />
                    </Teleport>
                    <Teleport v-if="endSlot !== null" :to="endSlot">
                        <IconButton class="ide-sessions__new" size="xs" icon-class="i-lucide-plus" :title="say('conversation.messages.newChat')" :aria-label="say('conversation.messages.newChat')" @click="current.owner === null ? newSession() : onTree(current.owner.key, {type: 'chat.create'})" />
                    </Teleport>
                </div>
            </template>
        </WorkbenchSurface>
        <Popover :open="rosterOpen && anchorSlot !== null" :anchor="anchorSlot" side="bottom" align="start" :side-offset="6" :label="say('conversation.messages.floatSidebarTitle')" content-class="ide-sessions-roster" @update:open="(value: boolean) => (rosterOpen = value)">
            <AgentMessagesList
                v-model:bot-query="rosterQuery"
                data-ide-roster
                :sections="contacts"
                :chats="looseChats"
                :selected-contact="current.owner?.key ?? null"
                :selected-session="currentId"
                :now="NOW"
                @open-contact="openContact"
                @tree="onTree"
                @chat="onSession"
            />
        </Popover>
        <SessionManage ref="manage" :host="{act: applySession}" :row-of="rowOf" :describe="describe" :renamed="() => nextTick()" />
    </div>
</template>

<style scoped>
.ide-sessions {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: min(calc(100dvh - 32px), 900px);
    min-height: 700px;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: var(--shell-ground, var(--bg-main));
    box-shadow: 0 0 0 1px var(--divider);
    color: var(--text-main);
    font-family: var(--font-ui);
}

.ide-sessions__titlebar {
    flex: none;
    height: 44px;
    min-width: 0;
}

.ide-sessions__surface {
    flex: 1 1 auto;
    min-height: 0;
}

.ide-sessions__tabs {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 40px;
    min-width: 0;
    padding-inline: 8px;
}

.ide-sessions__tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    min-width: 0;
    padding-inline: 12px;
    border: 0;
    border-radius: var(--radius-button-md) var(--radius-button-md) 0 0;
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    white-space: nowrap;
}

.ide-sessions__tab.is-active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.ide-sessions__sheet {
    display: flex;
    justify-content: center;
    height: 100%;
    overflow-y: auto;
    padding: 40px 32px;
    background: var(--panel-surface);
}

.ide-sessions__page {
    width: 100%;
    max-width: 620px;
}

.ide-sessions__page h1 {
    margin: 0 0 28px;
    font-family: var(--font-display, var(--font-prose, serif));
    font-size: 22px;
    font-weight: 600;
    line-height: 1.4;
}

.ide-sessions__page p {
    margin: 0 0 16px;
    font-family: var(--font-prose, serif);
    font-size: 16px;
    line-height: 1.95;
    text-indent: 2em;
}

.ide-sessions__chevron {
    order: 11;
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.ide-sessions__chevron.is-open {
    transform: rotate(180deg);
}

.ide-sessions__new {
    order: -1;
}
</style>

<style>
/* 浮层挂在页面根上，尺寸同外壳的名单浮层（WorkbenchShell 的 `workbench-auxiliary-roster`）。 */
.ide-sessions-roster {
    width: min(340px, calc(100vw - 24px));
    height: min(560px, calc(100dvh - 120px));
    padding: 0;
    overflow: hidden;
}
</style>
