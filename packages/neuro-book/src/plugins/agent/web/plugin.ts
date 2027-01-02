/**
 * `nbook.agent` 浏览器入口（docs/specs/agent/conversation.md）：贡献对话视图、会话面板、编辑区页面、状态栏的活动条目与命令。`onStartup` 激活，只放声明与
 * 活动条目（`activity.ts`）；视图、宿主与 nb-agent-ui 的 Vue 层用到时才加载，打开窗口不多花时间。
 */

import type {PaintRecord} from "./paint-metric";
import {computed, effectScope, markRaw, defineAsyncComponent, defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type {Component, PropType, ShallowRef, VNode} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {COMMANDS_POINT, commandServiceKey, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import {desktopPreferencesKey} from "nbook/plugins/desktop/shared/contracts";
import {EXPLORER_CONTEXT_POINT, EXPLORER_CONVERSATION_SOURCE_POINT} from "nbook/plugins/explorer/shared/contracts";
import type {ExplorerContextItemDeclaration} from "nbook/plugins/explorer/shared/contracts";
import {stickerPickerKey, stickersCatalogContract} from "nbook/plugins/stickers/shared/contracts";
import type {StickerPicker} from "nbook/plugins/stickers/shared/contracts";
import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {EDITOR_PAGES_POINT, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {markdownKey} from "nbook/plugins/markdown/shared/contracts";
import {filesKey, parseResource, schemeTitle} from "nbook/plugins/files/shared/contracts";
import {connectPanelKey, createSelectionData, modelsSettingsContract, PROVIDERS_SECTION, ROLES_SECTION, splitReference} from "nbook/plugins/models/shared/contracts";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import {EDITOR_ACTIVE_DOCUMENT_KEY} from "nbook/plugins/editor/shared/contracts";
import type {ExternalAgentConnect, ModelConfig, ModelRow, ModelsSnapshot, SelectionRemote, SelectionRow} from "nbook/plugins/models/shared/contracts";
import {pluginsRegistryContract} from "nbook/plugins/plugins/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_PAGES_POINT, settingsKey, TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {PUBLIC_STATE_POINT} from "nbook/plugins/state/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {externalQuotaSlotKey, notificationsKey, quickPickKey, VIEW_ENTRY, VIEW_HEAD, VIEW_OWN_HEAD, VIEW_RAIL, VIEW_SURFACE, viewHeadOf, WORKBENCH_COMPANIONS_POINT, WORKBENCH_OVERLAYS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_TITLEBAR_MENU_POINT, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import {WORKBENCH_MODE_STATE} from "nbook/plugins/workbench/shared/scenes";
import type {CompanionAnchor, CompanionMode, CompanionPosition, CompanionSize} from "nbook/plugins/workbench/shared/companions";
import type {TitlebarMenuItemDeclaration, ViewEntryOptIn, ViewHeadOptIn, ViewOwnHeadOptIn, ViewRailOptIn, ViewSurfaceOptIn} from "nbook/plugins/workbench/shared/contracts";
import type {ItemDeclaration} from "nbook/plugins/workbench/shared/items";
import type {WrittenViewDeclaration} from "nbook/plugins/workbench/shared/views";
import type {ItemImplementation, ViewContext, ViewImplementation, WorkbenchCompanionImplementation} from "nbook/plugins/workbench/web/contracts";
import type {InstallFacts} from "nbook/shared/desktop-bridge";
import {clockKey, windowDesktopKey} from "nbook/shared/host";
import {PROJECTS_DESK_POINT} from "nbook/plugins/projects/shared/contracts";
import type {DeskImplementation} from "nbook/plugins/projects/web/desk";
import {windowProjectKey} from "nbook/shared/projects";
import {defineRecord} from "nbook/shared/storage";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {boundText} from "nbook/shared/use-plugin-text";
import {providerIcon} from "nbook/ui/provider-icons";
import {settingsFailureText} from "nbook/ui/settings/setting-text";

import {Type} from "typebox";

import type {AgentConversationServices, AgentViewRegistry, AgentWelcomeView, ComposerGroupView, ComposerIcon, ComposerModelView, RequestTraceAction, RequestTraceQuery} from "@notnotype/nb-agent-ui";

import {descriptor} from "../plugin";
import {approvalModeControlKey, ENABLE_EXTERNAL_CALLS_COMMAND, MAIN_PROFILE, OPEN_REQUESTS_COMMAND, SESSION_OWNERS_POINT, sessionOwnersPoint, shownProfile, stickerAllowlistUsageKey} from "../shared/contracts";
import type {ApprovalModeControl, ProfileEntry, SessionOwnerProvider} from "../shared/contracts";
import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";
import {agentSessionsContract} from "../shared/remote";
import {agentSettings, ANTIGRAVITY_SECTION, ANTIGRAVITY_SECTION_DECLARATION, CODEX_SECTION, CODEX_SECTION_DECLARATION, EXTERNAL_SECTION, EXTERNAL_SECTION_DECLARATION, EXTERNAL_USAGE_SECTION, EXTERNAL_USAGE_SECTION_DECLARATION, PROFILES_SECTION, REQUESTS_SECTION, REQUESTS_SECTION_DECLARATION, SKILLS_SECTION, STATUS_LINE_SECTION} from "../shared/settings";
import {STATUS_ITEMS_POINT, statusItemsPoint} from "../shared/status-item-point";
import {TOOL_CARDS_POINT, toolCardsPoint} from "../shared/tool-card-point";
import {ownerRootsPoint, validOwnerRoots} from "../shared/owner-roots";
import type {SettingWriteResult} from "nbook/shared/settings";
import {MESSAGES_FLOAT_SIZE, MESSAGES_HEAD_BAND, MESSAGES_MINIMUM_WIDTH, MESSAGES_RAIL_BOUNDS} from "./messages-head";
import {createStatusItems} from "./status-items";
import {createToolCards, translatedApproval} from "./tool-cards";
import {createStatusLineWriter} from "./status-line-writes";
import {statusLinePage, statusCatalog} from "./status-line-page";
import {profileAllowlist} from "../shared/profile-allowlist";
import {AGENT_TEXT_NAMESPACE, agentText} from "../shared/text";
import {BOT_SESSIONS_VIEW, SESSION_GROUPS_VIEW, SESSIONS_VIEW_CONTAINER} from "../shared/views";
import type zhCN from "../locales/zh-CN.json";
import {settingsPage} from "nbook/ui/settings/settings-page";
import {createAgentActivity} from "./activity";
import {conversationFace} from "./entry-face";
import {contactStatusOf, createDispatchTrees, worksOf} from "./dispatch";
import {contactStatusText} from "./work-text";
import {createWorkTray} from "./work-tray";
import type {WorkTray} from "./work-tray";
import {collectVisibleBotKeys, createVisibilityTracker, resolveWaitingChatSession, selectWaitingOtherBot} from "./waiting-bot";
import {ChatTreeExpandedSchema, createChatTrees} from "./chat-trees";
import {createDelegates} from "./delegates";
import type {Delegates} from "./delegates";
import {createBotFiles} from "./bot-files";
import type {BotFiles} from "./bot-files";
import {createSubchatBar} from "./subchat-bar";
import type {SubchatBar} from "./subchat-bar";
import {createWorkViews} from "./work-detail";
import {modelErrorText} from "@notnotype/nb-agent-ui";
import {externalApprovalsContract} from "../shared/external-approvals";
import {modelSwitchContract} from "../shared/model-switch";
import {externalChatsContract, externalRuntimes, isChatId} from "../shared/external-chats";
import type {ChatImageAttachment, ExternalRuntime} from "../shared/external-chats";
import {createExternalApprovals, externalApprovalsOverlay} from "./external-approvals";
import {ANTIGRAVITY_GUIDE_URL, createExternalChats, EXTERNAL_RUNTIME_META, GUIDE_URL} from "./external-chats";
import {createExternalConversations, looseChats} from "./external-conversations";
import {createLegReader} from "./external-legs";
import type {ExternalChatsDeps} from "./external-chats";
import {createExternalQuotaBrowserState, maxUsedPercentOf} from "./external-quota-status";
import {createExternalRuntimeCache, EXTERNAL_RUNTIME_CACHE_RECORD} from "./external-runtime-cache";
import type {StandbyCandidate} from "./components/external-usage-types";
import {pickableProfiles} from "./profile-options";
import {createRulesWriter} from "./permission-rules";
import {createProfileWriters, profilesPage} from "./profile-page";
import {ATTACHMENT_LIMIT_BYTES} from "../shared/attachments";
import {createFileMentions, referenceText} from "./mentions";
import {stickerMenu, stickersContribution} from "./sticker-composer";
import {createSkillInit} from "./skill-init";
import type {SkillInit} from "./skill-init";
import {createSkillsClient, OPEN_PROFILE_SETTINGS_ITEM, skillAddress, skillMenu} from "./skills";
import {createStickerPacksClient} from "./sticker-packs";
import {profilesUsingSticker} from "./sticker-usage";
import {draftOf, DraftsSchema, NO_DRAFTS, withDraft} from "./drafts";
import {firstUnreadSession} from "./contact-order";
import {gatedProvider} from "./owner-providers";
import type {OwnerProvider} from "./owner-providers";
import {contactKey, createContactOpener} from "./contact-opener";
import type {ContactOpener} from "./contact-opener";
import {createConversationFocus, openConversations, withoutOwnedTrees} from "./conversation-focus";
import {explorerConversations} from "./explorer-conversations";
import {createSessionHost} from "./session-host";
import {modelGroups, modelOptions, roleOptions} from "./model-options";
import {createModelPicks, MODEL_PICKS_RECORD} from "./model-picks";
import {createModelConnect, hasAnyModel, hasModelOf} from "./model-gate";
import {createCodexStatus} from "./codex-status";
import {engineConnected, externalAgentRow, externalModelKey, externalModels} from "./external-models";
import {createHostMark} from "./host-marks";
import type {ExternalEngine} from "./external-models";
import {createPendingFocus} from "./pending-focus";
import {createUnifiedHost} from "./unified-host";
import type {ExternalSetupAction, UnifiedHost} from "./unified-host";
import type {ConnectOrigin} from "./model-gate";
import {createLesson} from "./lesson";
import type {Lesson} from "./lesson";
import {lessonChapter} from "./lesson-chapter";
import {orderContacts} from "./contact-order";
import type {RoleOption, SessionHost, SessionHostDeps, SessionOwners, UploadedAttachment} from "./session-host";
import {createRecentSessions, createSessionList} from "./session-list";
import {welcomeOf} from "./welcome-of";
import {createRunResults, createSeenErrors} from "./subagents-panel";
import {RequestsPage, useRequests} from "./requests-page";
import {requestEntriesContribution} from "./request-entries";

export const CONVERSATION_VIEW = "nbook.agent.conversation";
export const CONVERSATION_PAGE = "nbook.agent.conversation";
/** 对话位置：右栏的消息视图、编辑区页面、书房的看板娘面板。各有一个宿主，Skill 初始化的确认框与最近的会话按位置分开。 */
type ConversationPosition = "view" | "page" | "desk";

const ACTIVITY_ITEM = "nbook.agent.activity";
/** 外部 Agent 的审批卡（`workbench.overlays`，docs/specs/agent/external.md 输出 20）。 */
const EXTERNAL_APPROVALS_OVERLAY = "nbook.agent.external-approvals";
/** 书房案头看板娘那一格上的入口（`projects.desk`）。 */
const DESK_CONTRIBUTION = "nbook.agent.desk";
/** 场景模式写作景里的 AI 搭子（`workbench.companions`）。 */
const COMPANION_CONTRIBUTION = "nbook.agent.companion";
/** 资源管理器会话视图的来源。 */
const CONVERSATIONS_CONTRIBUTION = "nbook.agent.conversations";
export const OPEN_COMMAND = "nbook.agent.open";
export const NEW_SESSION_COMMAND = "nbook.agent.new-session";
export const FOCUS_SESSION_COMMAND = "nbook.agent.focus-session";
export const FOCUS_WAITING_BOT_COMMAND = "nbook.agent.focus-waiting-bot";
export const SEARCH_SESSIONS_COMMAND = "nbook.agent.search-sessions";
export const OPEN_IN_EDITOR_COMMAND = "nbook.agent.open-in-editor";
/** “模型请求”页与打开它的命令（docs/specs/agent/request-trace.md 输出 13、26）。 */
export const REQUESTS_PAGE = "nbook.agent.requests";
export {OPEN_REQUESTS_COMMAND};
/** 新开一场对话、选好 Codex 或 Antigravity 的模型（external-sessions.md）。 */
export const OPEN_CODEX_COMMAND = "nbook.agent.open-codex";
export const OPEN_ANTIGRAVITY_COMMAND = "nbook.agent.open-antigravity";
/** 把文件作为引用插进当前对话的输入框（conversation.md）；资源管理器的右键“引用到对话”执行它。 */
export const REFERENCE_FILES_COMMAND = "nbook.agent.reference-files";
/** 资源管理器右键菜单（`explorer.context`）里的“引用到对话”：带着这次右键的选择执行上面的命令。 */
const REFERENCE_MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: ExplorerContextItemDeclaration}> = [
    {id: "nbook.agent.reference", declaration: {section: "agent", command: REFERENCE_FILES_COMMAND, label: agentText("reference.menu"), context: "selection"}},
];
/** 帮助菜单的两条（conversation.md 输出 81）：还没有模型时“接上模型”，有了以后、打开了作品时“再学一遍怎么用星璃”。 */
export const CONNECT_MODEL_COMMAND = "nbook.help.connect-model";
export const LEARN_AGENT_COMMAND = "nbook.help.learn-agent";
const NEEDS_MODEL_STATE = "nbook.agent/needsModel";
const CAN_LEARN_STATE = "nbook.agent/canLearn";
const HELP_MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    // 帮助组：欢迎 1、文档 2、反馈 3、新手引导 4，这两条排在后面。
    {id: "nbook.agent.menu.connect-model", declaration: {group: "help", section: "1_help", order: 5, command: CONNECT_MODEL_COMMAND, when: {requires: [NEEDS_MODEL_STATE]}}},
    {id: "nbook.agent.menu.learn-agent", declaration: {group: "help", section: "1_help", order: 6, command: LEARN_AGENT_COMMAND, when: {requires: [CAN_LEARN_STATE]}}},
];
/**
 * 别的插件的命令，公开合同：打开编辑器的文件（docs/specs/workbench/editor.md）、打开视图（docs/specs/workbench/views.md 输出 14）、
 * 在资源管理器里显示（docs/specs/workbench/files-explorer.md）。
 */
const EDITOR_OPEN_COMMAND = "nbook.editor.open";
const FILES_REVEAL_COMMAND = "nbook.files.reveal";
const OPEN_VIEW_COMMAND = "nbook.view.open";
const FLOAT_COMMAND = "nbook.view.float";
const TOGGLE_PANEL_MAXIMIZED_COMMAND = "nbook.view.toggle-panel-maximized";
/** 工作台有没有最大化着的面板（公开状态）。 */
const WORKBENCH_MAXIMIZED_STATE = "nbook.workbench/maximized";

/**
 * “对话”视图（conversation.md 输出 1–3）：沿用对话视图的 id 与位置，已有的布局记录里它就在右栏，不用迁移；取代以前左侧栏的会话面板
 * （`replaces`，workbench/views.md 输出 20）。
 */
// 对话视图只停右栏或单独浮动（workbench/views.md 输出 22 的“位置限制”，conversation.md 输出 57）；首次浮出默认展开为 840×620 QQ 式双栏独立沟通浮窗。
const CONVERSATION_DECLARATION: WrittenViewDeclaration = {icon: "i-lucide-messages-square", location: "auxiliarybar", order: 0, layout: "fill", replaces: ["nbook.agent.sessions"], confinedTo: "auxiliarybar", minimumSize: {width: MESSAGES_MINIMUM_WIDTH}, floatSize: MESSAGES_FLOAT_SIZE};
/**
 * “会话”容器里的两个视图（conversation.md 输出 82）：上面 Bot 对话、下面普通会话，互不重复。默认都不占右栏席位，经搜索会话或打开视图命令按需唤出，
 * 打开一个时另一个一起落位（workbench/views.md 输出 26）。
 */
const SESSIONS_SHARED = {location: "auxiliarybar", layout: "fill", container: SESSIONS_VIEW_CONTAINER, defaultPlaced: false} as const;
const BOT_SESSIONS_DECLARATION: WrittenViewDeclaration = {...SESSIONS_SHARED, icon: "i-lucide-bot", order: 0};
const SESSION_GROUPS_DECLARATION: WrittenViewDeclaration = {...SESSIONS_SHARED, icon: "i-lucide-list-tree", order: 1};
const PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> & {title?: never} = {icon: "i-lucide-message-square"};
const REQUESTS_PAGE_DECLARATION: Omit<EditorPageDeclaration, "title"> & {title?: never} = {icon: "i-lucide-activity"};
const ACTIVITY_DECLARATION: ItemDeclaration = {title: agentText("conversation.activity.title"), alignment: "right", order: 50, priority: 50, command: {id: FOCUS_SESSION_COMMAND}, when: {requires: ["nbook.agent/attention"]}};
const command = (description: string, args: WrittenCommandDeclaration["args"] = Type.Object({}, {additionalProperties: false})): WrittenCommandDeclaration => ({
    category: agentText("commands.category"),
    description,
    args,
    effect: "read",
    expose: {agent: "never"},
});
const COMMANDS: Readonly<Record<string, WrittenCommandDeclaration>> = {
    [OPEN_COMMAND]: command("Bring the Agent conversation to the front."),
    [OPEN_IN_EDITOR_COMMAND]: command("Open the Agent conversation as a page in the editor area."),
    [NEW_SESSION_COMMAND]: command("Start a new Agent session in the conversation."),
    [FOCUS_SESSION_COMMAND]: command("Show an Agent session in the conversation; without an id, the one that needs the user.", Type.Object({sessionId: Type.Optional(Type.String())}, {additionalProperties: false})),
    [FOCUS_WAITING_BOT_COMMAND]: command("Switch to another bot that is waiting for user approval or answer."),
    [SEARCH_SESSIONS_COMMAND]: command("Show the session history in the messages view and focus its search box."),
    [CONNECT_MODEL_COMMAND]: {...command("Bring the messages view to the front and open the panel for connecting an AI model; without an open project, open the model providers settings."), category: agentText("commands.nbook.help.connect-model.category"), when: {requires: [NEEDS_MODEL_STATE]}},
    [LEARN_AGENT_COMMAND]: {...command("Walk through sending, approving and what to try next in the messages view, step by step."), category: agentText("commands.nbook.help.learn-agent.category"), when: {requires: [CAN_LEARN_STATE]}},
    [OPEN_REQUESTS_COMMAND]: command("Open the model requests page; with a session id, only that session, and with a request number, that request selected; with a task id (a workflow run), only the requests of that run.", Type.Object({sessionId: Type.Optional(Type.String({minLength: 1})), request: Type.Optional(Type.Integer({minimum: 1})), task: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false})),
    [OPEN_CODEX_COMMAND]: command("Start a conversation that uses Codex."),
    [OPEN_ANTIGRAVITY_COMMAND]: command("Start a conversation that uses Antigravity."),
    [ENABLE_EXTERNAL_CALLS_COMMAND]: {...command("Enable external Agents to read and write works."), effect: "write", expose: {human: false, agent: "never"}},
    [REFERENCE_FILES_COMMAND]: command("Insert files as references, followed by an optional text, into the current conversation's input box and focus it; nothing is sent.", Type.Object({addresses: Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 100}), text: Type.Optional(Type.String({maxLength: 20_000}))}, {additionalProperties: false})),
};

const agentState = definePublicState(descriptor.id, {
    active: {type: "boolean", unready: false, reason: agentText("state.active.reason")},
    /**
     * 状态栏的 Agent 活动条目要不要出现：有会话在跑或等你处理，或者归属插件的联系人有未读（右栏收起时入口角标看不到，这里补上）。
     * 不并进 `active`：主题按 `active` 换“工作中”场景（theme/skins.md 输出 17），有未读不算在工作。
     */
    attention: {type: "boolean", unready: false, reason: agentText("state.attention.reason")},
    /**
     * 当前对话的会话 id 与它的 Profile（docs/specs/workbench/files-explorer.md 的当前会话）：最近获得焦点的那个对话位置开着的会话；
     * 没有画着的对话、没开会话时为空串，Profile 在会话头的快照到之前也为空串。公开状态只有布尔、字符串与数字，所以分成两个键。
     */
    focusedSession: {type: "string", unready: ""},
    focusedProfile: {type: "string", unready: ""},
    /** 还没有模型（conversation.md 输出 81、model-gate.ts）：帮助菜单的“接上模型”。没读到模型快照时为假。 */
    needsModel: {type: "boolean", unready: false, reason: agentText("state.needsModel.reason")},
    /** 打开了作品、而且有模型：帮助菜单的“再学一遍”。 */
    canLearn: {type: "boolean", unready: false, reason: agentText("state.canLearn.reason")},
    /** 是否有除当前正在看的 Bot 之外的其它 Bot 在等你处理：工作台顶栏只亮一枚安静的状态点（conversation.md 边界与兼容）。 */
    otherBotWaiting: {type: "boolean", unready: false, reason: agentText("state.otherBotWaiting.reason")},
});

const RecentSchema = Type.Object({id: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false});
/** 按位置（视图、页面）分键；作品范围按作品分区，没有打开作品时放用户层（输出：当前会话）。 */
const DRAFTS_RECORD = defineRecord({key: "agent.drafts", scope: "user", locality: "local", version: 1, keyed: true, schema: DraftsSchema});
/** Bot 名单的展开状态（默认全部收起，展开后刷新记住）。 */
const CHAT_TREE_EXPANDED_RECORD = defineRecord({key: "agent.chat-tree-expanded", scope: "user", locality: "local", version: 1, schema: ChatTreeExpandedSchema});
const recentRecord = (project: boolean) => defineRecord({key: "agent.recent-session", scope: project ? "project" : "user", locality: "local", version: 1, keyed: true, schema: RecentSchema});

/** 附件地址换成读取路由（内置会话 `sessions://` 与外部对话 `extchat-media://`）。不是附件的不显示。 */
function attachmentUrl(locator: string): string | null {
    const match = /^sessions:\/\/([^/]+)\/home\/attachments\/([^/]+)$/u.exec(locator);
    if (match !== null) return `/api/${descriptor.id}/sessions/${encodeURIComponent(match[1]!)}/attachments/${encodeURIComponent(match[2]!)}`;
    const external = /^extchat-media:\/\/([^/]+)\/([^/]+)$/u.exec(locator);
    if (external !== null) return `/api/${descriptor.id}/external-chats/media/${encodeURIComponent(external[1]!)}/${encodeURIComponent(external[2]!)}`;
    return null;
}

/** 这个文件也由不带 DOM 类型的 tsc 检查，所以按需要的那几个取。 */
const browser = globalThis as {readonly location?: {readonly pathname: string}; readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}}; readonly open?: (url: string, target: string, features: string) => unknown};

const PROFILES_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-user-round-cog", category: "ai", place: "bots", order: 20, layers: ["user"], ownHeadings: true, description: agentText("settingsPages.profiles.description"), keywords: [agentText("settingsPages.profiles.keywords.profile"), agentText("settingsPages.profiles.keywords.tools")]};
const STATUS_LINE_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-panel-bottom", category: "ai", place: "bots", order: 40, layers: ["user"], ownHeadings: true, description: agentText("settingsPages.status-line.description"), keywords: [agentText("settingsPages.status-line.keywords.bar")]};
const SKILLS_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-sparkles", category: "ai", place: "skills", order: 10, layers: ["user"], ownHeadings: true, description: agentText("settingsPages.skills.description"), keywords: [agentText("settingsPages.skills.keywords.skill")]};

export const agentBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [statusItemsPoint, toolCardsPoint, sessionOwnersPoint, ownerRootsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        receives: [STATUS_ITEMS_POINT, TOOL_CARDS_POINT, SESSION_OWNERS_POINT],
        provides: [stickerAllowlistUsageKey, approvalModeControlKey],
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: commandServiceKey}, {key: windowProjectKey}, {key: settingsKey}, {key: storageKey}, {key: clockKey}, {key: quickPickKey}, {key: notificationsKey}, {key: markdownKey}, {key: windowTextKey, required: false}, {key: stickerPickerKey, required: false}, {key: connectPanelKey, required: false}, {key: publicStateKey, required: false}, {key: windowDesktopKey, required: false}, {key: desktopPreferencesKey, required: false}, {key: externalQuotaSlotKey, required: false}],
        contributions: [
            {capability: WORKBENCH_VIEWS_POINT, id: CONVERSATION_VIEW, declaration: CONVERSATION_DECLARATION},
            {capability: WORKBENCH_VIEWS_POINT, id: BOT_SESSIONS_VIEW, declaration: BOT_SESSIONS_DECLARATION},
            {capability: WORKBENCH_VIEWS_POINT, id: SESSION_GROUPS_VIEW, declaration: SESSION_GROUPS_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: CONVERSATION_PAGE, declaration: PAGE_DECLARATION},
            {capability: EDITOR_PAGES_POINT, id: REQUESTS_PAGE, declaration: REQUESTS_PAGE_DECLARATION},
            {capability: WORKBENCH_STATUSBAR_ITEMS_POINT, id: ACTIVITY_ITEM, declaration: ACTIVITY_DECLARATION},
            {capability: WORKBENCH_OVERLAYS_POINT, id: EXTERNAL_APPROVALS_OVERLAY, declaration: {}},
            {capability: PROJECTS_DESK_POINT, id: DESK_CONTRIBUTION, declaration: {}},
            {capability: WORKBENCH_COMPANIONS_POINT, id: COMPANION_CONTRIBUTION, declaration: {order: 0}},
            {capability: EXPLORER_CONVERSATION_SOURCE_POINT, id: CONVERSATIONS_CONTRIBUTION, declaration: {}},
            ...Object.entries(COMMANDS).map(([id, declaration]) => ({capability: COMMANDS_POINT, id, declaration})),
            ...REFERENCE_MENU_ITEMS.map(({id, declaration}) => ({capability: EXPLORER_CONTEXT_POINT, id, declaration})),
            ...HELP_MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
            {capability: SETTINGS_PAGES_POINT, id: PROFILES_SECTION, declaration: PROFILES_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: SKILLS_SECTION, declaration: SKILLS_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: STATUS_LINE_SECTION, declaration: STATUS_LINE_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: REQUESTS_SECTION, declaration: REQUESTS_SECTION_DECLARATION},
            {capability: SETTINGS_PAGES_POINT, id: EXTERNAL_USAGE_SECTION, declaration: EXTERNAL_USAGE_SECTION_DECLARATION},
            {capability: SETTINGS_PAGES_POINT, id: CODEX_SECTION, declaration: CODEX_SECTION_DECLARATION},
            {capability: SETTINGS_PAGES_POINT, id: ANTIGRAVITY_SECTION, declaration: ANTIGRAVITY_SECTION_DECLARATION},
            {capability: SETTINGS_PAGES_POINT, id: EXTERNAL_SECTION, declaration: EXTERNAL_SECTION_DECLARATION},
            ...agentState.contributions,
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const commands = context.services.require(commandServiceKey);
            const files = context.services.require(filesKey);
            const windowProject = context.services.require(windowProjectKey);
            const settings = context.services.require(settingsKey);
            const storage = context.services.require(storageKey);
            const clock = context.services.require(clockKey);
            const quickPick = context.services.require(quickPickKey);
            const notifications = context.services.require(notificationsKey);
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            // 表情选择器（docs/specs/agent/stickers.md 输出 39 到 45）：没装表情包插件时没有 `:` 补全、表情按钮，用户消息照常画气泡。
            const pickerService = await context.services.resolve(stickerPickerKey);
            const picker: StickerPicker | null = pickerService.status === "resolved" ? pickerService.instance : null;
            // 接上模型面板（connect.md）：没装 `nbook.models` 的浏览器入口时没有，第一屏的按钮回落到设置。
            const connectService = await context.services.resolve(connectPanelKey);
            const connectPanel = connectService.status === "resolved" ? connectService.instance : null;
            // 公开状态：教学的第一句取活动标签里的章节（conversation.md 输出 80）。没有时当作没有活动标签。
            const stateService = await context.services.resolve(publicStateKey);
            const [desktopResolved, desktopPrefsResolved, quotaSlotResolved] = await Promise.all([
                context.services.resolve(windowDesktopKey),
                context.services.resolve(desktopPreferencesKey),
                context.services.resolve(externalQuotaSlotKey),
            ]);
            const quotaSlot = quotaSlotResolved.status === "resolved" ? quotaSlotResolved.instance : null;
            const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available ? desktopResolved.instance : null;
            const desktopSettings = desktop !== null && desktopPrefsResolved.status === "resolved" ? desktopPrefsResolved.instance : null;
            const desktopFacts = shallowRef<InstallFacts | null>(desktop?.facts() ?? null);
            if (desktop !== null) {
                const stopFacts = desktop.onFacts((facts) => {
                    desktopFacts.value = facts;
                });
                context.onStop(stopFacts);
            }
            const activeDocument = (): string => {
                if (stateService.status !== "resolved") return "";
                const read = stateService.instance.read(EDITOR_ACTIVE_DOCUMENT_KEY);
                return read.status === "ready" && typeof read.value === "string" ? read.value : "";
            };
            const remote = context.remote.use(agentSessionsContract);
            const rulesWriter = createRulesWriter(settings);
            const profileWriters = createProfileWriters(settings);
            const report = (code: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                diagnostics.record({level: "warn", event: `agent.${code}`, message, data, source: {plugin: descriptor.id}});
            };
            /** 首屏指标（conversation.md 输出 56）：量在 `ConversationHost.vue` 里（碰 DOM），这里只给诊断出口。 */
            const recordPaint = (level: "info" | "warning", record: PaintRecord): void => {
                const slow = level === "warning";
                diagnostics.record({
                    level: slow ? "warn" : "info",
                    event: slow ? "agent.conversation-paint-slow" : "agent.conversation-painted",
                    message: `${record.position} 打开 ${record.sessionId} 到画出 ${String(record.ms)} 毫秒（${String(record.events)} 个事件、${String(record.messages)} 条消息）`,
                    data: {...record},
                    source: {plugin: descriptor.id},
                });
            };
            /** 菜单里勾选没写成功：与设置页同样交给通知（页面里走窗口的通知，这里没有窗口，直接发）。 */
            const reportStatusLineFailure = (result: SettingWriteResult): void => {
                if (result.ok) return;
                void notifications.notify({tone: "warning", title: agentText("statusLine.notSaved"), message: settingsFailureText(result.code, text), detail: result.detail});
            };
            const openSettings = (target?: {readonly section: string; readonly layer?: "user" | "project"}): void => {
                void (target === undefined ? commands.execute(OPEN_SETTINGS_COMMAND) : commands.execute(OPEN_SETTINGS_COMMAND, target)).then((result) => {
                    if (!result.ok) report("open-settings-failed", `opening settings ${target?.section ?? ""} failed: ${result.code}`);
                });
            };
            /** 状态栏里插件加的项（conversation.md 输出 45）：目录与登记项；写入走同一个队列，菜单与设置页共用。 */
            const statusItems = createStatusItems((message) => report("status-item-failed", message));
            const toolCards = createToolCards((code, message) => report(code, message));
            const statusLineWriter = createStatusLineWriter(settings, () => statusCatalog(statusItems));

            const activity = createAgentActivity(remote, (message) => report("activity-failed", message));
            // Lab 窗口不看活动（Component Lab 只在开发模式，直接开它不该多一个订阅）。
            if (browser.location?.pathname.startsWith("/lab") !== true) void activity.start(context.signal);

            const project = windowProject.project?.id ?? null;
            const projectName = windowProject.project?.name ?? null;
            /** 服务端交来的原文；界面用下面按语言换过的 `profiles`。 */
            const listedProfiles = shallowRef<readonly ProfileEntry[]>([]);
            const profiles = computed(() => listedProfiles.value.map((entry) => shownProfile(entry, text.t)));
            const skills = createSkillsClient(remote, context.signal, (message) => report("skills-failed", message));
            // 表情包列表只给 Profile 设置页（stickers.md 输出 19）：没装 `nbook.stickers` 时取不到，那一节不画。
            const stickerPacks = createStickerPacksClient(context.remote.use(stickersCatalogContract), context.signal, (message) => report("sticker-packs-failed", message));
            /** 一个 Profile 的 Skill 白名单（skills.md 的“输入与前置条件”），与服务端认标签用的同一个换算。 */
            const allowedSkills = (profile: string): readonly string[] => profileAllowlist(
                profiles.value.find((entry) => entry.key === profile)?.skills,
                settings.get(agentSettings.settings.profileSettings)[profile]?.skills,
                (skills.entries.value ?? []).map((entry) => entry.id),
            );
            /** 对话位置的确认框（输出 27）：每个位置一份，右栏与编辑区页面同时开着时只在选了 Skill 的那个位置弹出。 */
            const inits = new Map<string, SkillInit>();
            const initAt = (position: ConversationPosition): SkillInit => {
                let init = inits.get(position);
                if (init === undefined) {
                    init = createSkillInit(remote, (message) => report("skill-init-failed", message));
                    inits.set(position, init);
                }
                return init;
            };
            const loadProfiles = async (): Promise<void> => {
                const result = await remote.profiles({});
                if (result.ok) listedProfiles.value = result.value;
                else report("profiles-failed", result.code);
            };
            const models = shallowRef<readonly ComposerModelView[] | null>(null);
            const roles = shallowRef<readonly RoleOption[] | null>(null);
            const groups = shallowRef<readonly ComposerGroupView[]>([]);
            /** 没过滤的快照：Profile 设置页要看已绑定但用不了的模型。 */
            const modelsSnapshot = shallowRef<ModelsSnapshot | null>(null);
            const modelsFailed = shallowRef(false);
            /** 两个外部引擎的状态，整个窗口一份：选模型浮层、额度胶囊、设置页、有没有模型都看它。 */
            const externalRuntimeCache = createExternalRuntimeCache(async () => {
                const opened = await storage.open(EXTERNAL_RUNTIME_CACHE_RECORD);
                return opened.ok ? opened.handle : null;
            }, (message) => report("external-runtime-cache-failed", message));
            const externalChatsRemote = context.remote.use(externalChatsContract);
            const statusOf = (engine: ExternalRuntime) => createCodexStatus(externalChatsRemote, (code, message) => report(code, message), engine, {cache: externalRuntimeCache, now: () => clock.now()});
            const externalStatuses = {codex: statusOf("codex"), antigravity: statusOf("antigravity")};
            const installing = shallowRef<ReadonlySet<ExternalRuntime>>(new Set());
            const externalEngines = computed((): readonly ExternalEngine[] => externalRuntimes.map((engine) => {
                const status = externalStatuses[engine];
                const agy = engine === "antigravity";
                return {
                    runtime: engine,
                    name: EXTERNAL_RUNTIME_META[engine].name,
                    enabled: settings.get(agy ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled),
                    failure: status.failure.value,
                    catalog: status.catalog.value,
                    overview: status.overview.value,
                    loading: status.loading.value,
                    loggingIn: status.loggingIn.value,
                    installing: installing.value.has(engine),
                    overrides: settings.get(agy ? agentSettings.settings.antigravityModels : agentSettings.settings.codexModels),
                };
            }));
            /** 内置那一边有没有模型（“还没有模型”的判断见 `model-gate.ts`）：读不到当成有，还没读到为 null。 */
            const hasBuiltinModel = computed(() => hasModelOf({
                snapshot: modelsSnapshot.value,
                failed: modelsFailed.value,
                profileModels: Object.values(settings.get(agentSettings.settings.profileSettings)).flatMap((entry) => (entry?.model === undefined ? [] : [entry.model])),
            }));
            /** 有没有模型可以聊（点 bot 联系人之前、第一屏看它）：接了服务商，或外部 Agent 装好并登录着。 */
            const openModelSettings = (): void => {
                void commands.execute(OPEN_SETTINGS_COMMAND, {section: PROVIDERS_SECTION, focus: "add", layer: "user"}).then((result) => {
                    if (!result.ok) report("open-settings-failed", `opening the model providers failed: ${result.code}`);
                });
            };
            const modelConnect = createModelConnect({
                hasModel: hasBuiltinModel,
                service: connectPanel === null ? null : {
                    load: async () => {
                        const panel = await connectPanel.load() as Component;
                        return defineComponent({
                            name: "AgentConnectPanel",
                            inheritAttrs: false,
                            setup: (_, {attrs}) => () => h(panel, {...attrs, external: externalConnect}),
                        });
                    },
                    reset: () => connectPanel.reset(),
                },
                openSettings: openModelSettings,
                report: (message) => report("connect-panel-failed", message),
                // 由第一屏接好（conversation.md 输出 79）：消息视图里没开着会话、也没点过联系人时打开第一个联系人；打开了作品时接着学一遍。
                // 从提示卡进来的留在原来的会话，不开始教学。函数在下面定义，这里接好时才调。
                onConnected: (position: string, origin: ConnectOrigin) => {
                    if (origin !== "door" || position !== "view") return;
                    openFirstContact();
                    // 教学要助手改一处稿子，走的是内置工具的批准卡：只接了外部 Agent 时不开始。
                    if (hasBuiltinModel.value !== true) return;
                    // 是带着一段话来接模型的：把那段话放进输入框，不用教学的句子盖掉它。
                    if (project !== null && waitingForModel.value === null) void startLesson();
                },
            });
            context.onStop(() => modelConnect.dispose());
            /**
             * 对话能不能开始。面板开着时外部 Agent 先不算：检测一就绪就算的话，对话会在面板底下打开、把“开始聊”那一步顶掉。
             */
            const hasModel = computed(() => hasAnyModel(hasBuiltinModel.value, {
                connected: modelConnect.position() === null && externalEngines.value.some(engineConnected),
                settled: externalEngines.value.every((engine) => !engine.enabled || externalStatuses[engine.runtime].hydrated.value),
            }));
            /** 外部 Agent 的一步动作（浮层的组头、故障纸签、接上模型面板共用）。都由用户点出来，这时才起外部进程。 */
            const externalSetup = (engine: ExternalRuntime, action: ExternalSetupAction): void => {
                const status = externalStatuses[engine];
                const agy = engine === "antigravity";
                switch (action) {
                    case "install":
                        installing.value = new Set([...installing.value, engine]);
                        void browser.open?.(EXTERNAL_RUNTIME_META[engine].guideUrl, "_blank", "noopener");
                        return;
                    case "retry":
                        installing.value = new Set([...installing.value].filter((item) => item !== engine));
                        void status.load({reconnect: true}).then(() => {
                            if (status.unreachable.value !== null) void notifications.notify({tone: "warning", message: agentText("externalChats.actionFailed", {code: status.unreachable.value})});
                        });
                        return;
                    case "login":
                        void status.login().then((result) => {
                            if (result.ok || result.code === "busy") return;
                            const agent = EXTERNAL_RUNTIME_META[engine].name;
                            void notifications.notify({tone: "warning", message: result.failure === undefined ? agentText("externalChats.actionFailed", {code: result.code ?? ""}) : agentText(`externalChats.failure.${result.failure.code}.title`, {agent})});
                        });
                        return;
                    case "usage": openSettings({section: EXTERNAL_USAGE_SECTION, layer: "user"}); return;
                    case "manage": openSettings({section: agy ? ANTIGRAVITY_SECTION : CODEX_SECTION, layer: "user"}); return;
                }
            };
            /** 接上模型面板“别的接法”里的外部 Agent 一组。 */
            const externalConnect: ExternalAgentConnect = {
                rows: () => externalEngines.value.map((engine) => externalAgentRow(engine, text)),
                detect: (id) => externalSetup(id as ExternalRuntime, "retry"),
                install: (id) => externalSetup(id as ExternalRuntime, "install"),
                signIn: (id) => externalSetup(id as ExternalRuntime, "login"),
                start: (id) => {
                    const engine = id as ExternalRuntime;
                    const position = modelConnect.position() ?? "view";
                    const key = externalModelKey(engine, null);
                    void (async () => {
                        const enabled = engine === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled;
                        if (!settings.get(enabled)) {
                            const written = await settings.update(enabled, true);
                            if (!written.ok) {
                                void notifications.notify({tone: "warning", message: settingsFailureText(written.code, text)});
                                return;
                            }
                        }
                        // 由第一屏进来的会接着打开联系人的对话，那里没有内置模型时按最近用过的落到这一家。
                        const usable = externalModels(externalEngines.value.filter((item) => item.runtime === engine), {say: (name, params) => text.t(agentText(name, params)), formatTime: formatMoment, now: () => clock.now()});
                        const usual = externalStatuses[engine].catalog.value?.models.find((model) => model.isDefault)?.id ?? null;
                        const used = (usable.find((model) => model.key === externalModelKey(engine, usual)) ?? usable[0])?.key;
                        if (used !== undefined) modelPicks.used(used);
                        modelConnect.finish();
                        if (position === "view" && messagesOpener().pending.value !== null) return;
                        await hostAt(position as ConversationPosition).chooseOrStart(key);
                    })().catch((error: unknown) => report("external-start-failed", String(error)));
                },
            };
            /** 选用数据（接了的每一家里启用的模型，用不了的也在）：选择器列全部并写原因；Profile 页只给用得了的。 */
            const selection = shallowRef<ReturnType<typeof createSelectionData> | null>(null);
            /** Profile 设置页读的两份：能选的模型、按引用取到的行（角色绑着的与各 Profile 指名的）。 */
            const profileRows = shallowRef<readonly SelectionRow[]>([]);
            const profileLookup = shallowRef<ReadonlyMap<string, ModelRow | null>>(new Map());
            let roleReferences: readonly string[] = [];
            let pageReferences: readonly string[] = [];
            const hostReferences = new Map<ConversationPosition, string>();
            const wantReferences = (): void => selection.value?.want([...roleReferences, ...pageReferences, ...hostReferences.values()]);
            /**
             * 选用数据换了（行读完、引用取到）或来了新快照：重算角色的模型名与模型列表。角色先于模型换：宿主看着 `models` 重读会话的模型，
             * 这时角色应当已经是新的。`models` 只在它的两样输入（快照、行）真的换了时才重算：宿主每见一次新值就重取一次会话快照。
             */
            let profileRowsFrom: readonly SelectionRow[] | null = null;
            let modelsBuiltFrom: {readonly snapshot: ModelsSnapshot; readonly rows: readonly SelectionRow[]} | null = null;
            const rebuild = (options: {readonly models: boolean} = {models: true}): void => {
                const snapshot = modelsSnapshot.value;
                const data = selection.value;
                if (snapshot === null || data === null) return;
                if (profileRowsFrom !== data.rows.value) {
                    profileRowsFrom = data.rows.value;
                    profileRows.value = data.rows.value.filter((row) => row.usable);
                }
                profileLookup.value = data.lookup.value;
                roles.value = roleOptions(snapshot, data.lookup.value);
                if (!options.models || !data.ready.value) return;
                if (modelsBuiltFrom?.snapshot === snapshot && modelsBuiltFrom.rows === data.rows.value) return;
                modelsBuiltFrom = {snapshot, rows: data.rows.value};
                models.value = modelOptions(snapshot, data.rows.value, text.t);
            };
            const takeModels = (snapshot: ModelsSnapshot): void => {
                modelsSnapshot.value = snapshot;
                groups.value = modelGroups(snapshot, text.t);
                modelsFailed.value = false;
                roleReferences = snapshot.roles.flatMap((role) => (role.model === null ? [] : [role.model]));
                wantReferences();
                // 要重读行时先不重算模型列表：等行到齐的那次通知一起算，不交出新快照配旧行的中间状态。
                const rereads = selection.value?.attach(snapshot) ?? false;
                rebuild({models: !rereads});
            };
            /** 标星与最近用过：几个对话位置共用一份。 */
            const modelPicks = createModelPicks(async () => {
                const opened = await storage.open(MODEL_PICKS_RECORD);
                return opened.ok ? opened.handle : null;
            }, (message) => report("model-picks-failed", message));
            const modelsRemote = context.remote.use(modelsSettingsContract);
            const configOfModelRow = (model: ModelRow, enabled: boolean): ModelConfig => ({
                id: model.id,
                enabled,
                origin: model.origin,
                name: model.name,
                group: model.group,
                ...(model.contextWindow === null ? {} : {contextWindow: model.contextWindow}),
                ...(model.maxOutput === null ? {} : {maxOutput: model.maxOutput}),
                vision: model.vision,
                reasoning: model.reasoning,
                efforts: [...model.efforts],
                ...(model.compaction === null ? {} : {compaction: model.compaction}),
                price: model.price,
                headers: {...model.headers},
            });
            const enableModelByReference = async (reference: string): Promise<boolean> => {
                const split = splitReference(reference);
                if (split === null) return false;
                let row = profileLookup.value.get(reference) ?? null;
                if (row === null) {
                    const fetched = await modelsRemote.modelsByReference({references: [reference]});
                    if (!fetched.ok) {
                        report("enable-model-failed", fetched.code);
                        return false;
                    }
                    row = fetched.value[0]?.row ?? null;
                }
                if (row === null) return false;
                const updated = await modelsRemote.upsertModel({provider: split.provider, model: configOfModelRow(row, true)});
                if (!updated.ok) {
                    report("enable-model-failed", updated.code);
                    return false;
                }
                return true;
            };
            let modelsStarted = false;
            /** 第一次有对话位置或打开 Profile 页时才取：两个都没打开的窗口不多发请求。 */
            const ensureModels = (): void => {
                if (modelsStarted) return;
                modelsStarted = true;
                void (async () => {
                    const data = createSelectionData({remote: modelsRemote as unknown as SelectionRemote, ref: (initial) => shallowRef(initial), usable: false, onFailure: (code) => report("models-failed", code)});
                    data.subscribe(() => rebuild());
                    selection.value = data;
                    wantReferences();
                    context.signal.addEventListener("abort", () => data.dispose(), {once: true});
                    const subscription = await modelsRemote.events.changed.subscribe({}, takeModels);
                    if (!subscription.ok) {
                        // 模型服务不在是正常情况（下拉隐藏），别的失败下一个对话位置再试。
                        report("models-failed", subscription.code);
                        modelsFailed.value = true;
                        modelsStarted = false;
                        // 下一个对话位置会再建一份：这一份放掉。
                        data.dispose();
                        selection.value = null;
                        return;
                    }
                    context.signal.addEventListener("abort", () => subscription.value.release(), {once: true});
                    const snapshot = await modelsRemote.snapshot({});
                    if (snapshot.ok) takeModels(snapshot.value);
                    else {
                        report("models-failed", snapshot.code);
                        modelsFailed.value = true;
                    }
                })().catch((error: unknown) => {
                    report("models-failed", String(error));
                    modelsFailed.value = true;
                });
            };
            // 帮助菜单的“接上模型”看有没有模型（conversation.md 输出 81）：入口激活就读，不等对话位置挂上；Lab 的窗口不读。
            if (browser.location?.pathname.startsWith("/lab") !== true) ensureModels();
            let started = false;
            const ensureStarted = (): void => {
                if (!started) void loadProfiles();
                started = true;
                skills.ensure();
                ensureModels();
            };

            const openRecent = async (position: ConversationPosition) => {
                const opened = await storage.open(recentRecord(project !== null), position);
                return opened.ok ? opened.handle : null;
            };
            /** 在编辑区打开文件，交回打开了没有。打不开要留诊断：命令参数不对时这里是唯一的线索。 */
            const openFile = async (address: string): Promise<boolean> => {
                const opened = await commands.execute(EDITOR_OPEN_COMMAND, {address, mode: "permanent"});
                if (opened.ok) return true;
                report("open-address-failed", `opening ${address} failed: ${opened.code}`);
                // 编辑器认不出的地址（Agent 写的 profile://、session:// 等）与没有编辑区的窗口（书房）什么都没打开，也没有别处提示：把原因
                // 告诉用户。别的失败（目标组有没处理完的输入等）编辑区自己已经提示过，这里不再弹第二条。
                if (!parseResource(address).ok || opened.code === "unknown-command" || project === null) void notifications.notify({tone: "warning", message: opened.reason});
                return false;
            };
            const openAddress = (address: string): void => void openFile(address);
            /**
             * 子代理管理（conversation.md 输出 43）：出错看过没有、收口结果的缓存，几个对话位置（右栏、编辑区页面、书房的面板）共用。激活之前收口的出错算看过；
             * 切到哪个会话，它此前的出错就算看过（不论从卡片、停靠区还是浮层切过去）。
             */
            const seenErrors = createSeenErrors(clock.now());
            const runResults = createRunResults((message) => report("run-result-failed", message));
            const hosts = new Map<string, UnifiedHost>();
            /** 最近用过的位置：命令优先用它。 */
            let lastPosition = "view";
            /** 当前对话的位置（`conversation-focus.ts`）。宿主是按位置懒建的，`hostsChanged` 让读它的 computed 在宿主建出来时重算。 */
            const conversationFocus = createConversationFocus<ConversationPosition>();
            const hostsChanged = shallowRef(0);
            /** 在组件的 `setup` 里调用：这个位置画出来了，卸载时撤回。 */
            const showPosition = (position: ConversationPosition): void => {
                onBeforeUnmount(conversationFocus.show(position));
            };
            /**
             * 包住一个位置的对话：焦点进来或在里面按下指针时它成为当前对话。包一层 `display: contents` 的元素接事件，不靠组件透传
             * （`ConversationHost` 是多根的片段，透传不到）。
             */
            const focusable = (position: ConversationPosition, content: VNode): VNode => h("div", {
                style: {display: "contents"},
                "data-agent-position": position,
                onFocusin: () => conversationFocus.focus(position),
                onPointerdown: () => conversationFocus.focus(position),
            }, [content]);
            /**
             * 各位置画着的对话（宿主组件实例），“引用到对话”经它插进输入框。同一位置可能同时画着新旧两个实例（视图浮出、页面换组时
             * 交接，先挂新的、后卸旧的或反过来）：每个实例在自己的 `setup` 里取一个函数 ref，各记各的，卸掉哪个删哪个，用最后挂上的。
             * 没有画着的对话时命令先揭示消息视图，要插的文字留在 `pendingReference`，消息视图的对话挂上时取走。
             */
            /** `revealAndFocus` 只有消息视图（MessagesHost）与写作搭子有：页面与书房里的对话没有揭示通道。 */
            /** `composerReady`：输入框没被盖住（响应式），只有消息视图与搭子有。 */
            type ComposerHandle = {insertIntoComposer(text: string): boolean; composerReady?(): boolean; revealAndFocus?(settled?: Promise<unknown>): void};
            const composers = new Map<ConversationPosition, readonly ComposerHandle[]>();
            const composersChanged = shallowRef(0);
            /** 画着的写作搭子个数。搭子与消息视图都是 `view` 位置：搭子在场时停放着的消息视图不画对话，引用、草稿与弹框才只有一份。 */
            const companionMounted = shallowRef(0);
            /** 各位置是否正在屏幕上可见，用于判断哪位 Bot 正在用户眼前（`nbook.agent/otherBotWaiting`）。 */
            const viewVisibility = createVisibilityTracker();
            const companionVisibility = createVisibilityTracker();
            const pageVisibility = createVisibilityTracker();
            const deskVisibility = createVisibilityTracker();
            const composerAt = (position: ConversationPosition): ComposerHandle | undefined => composers.get(position)?.at(-1);
            const viewFocus = createPendingFocus({current: () => composerAt("view"), expire: (run) => clock.schedule(run, FOCUS_WORK_WITHIN_MS)});
            let pendingReference: string | null = null;
            /** 插不进时（输入框只读、被盖住或藏着）告诉用户：资源管理器的右键只把命令的失败记进诊断。 */
            const notInserted = (): CommandResult<null> => {
                void notifications.notify({tone: "warning", message: agentText("reference.readonly")});
                return {ok: false, code: "execution-error", reason: agentText("reference.readonly")};
            };
            /**
             * 还没有模型时插不进（第一屏盖着输入框）的文字：打开当前位置的“接上模型”，接好、输入框露出来之后再插（conversation.md 输出 61）。
             * 等的途中又来一段就接在后面。
             */
            const waitingForModel = shallowRef<{readonly position: "view" | "page"; readonly text: string} | null>(null);
            const insertAt = (handle: ComposerHandle | undefined, position: ConversationPosition, pending: string): CommandResult<null> => {
                if (handle?.insertIntoComposer(pending) === true) return {ok: true, value: null};
                if (hasModel.value !== false || (position !== "view" && position !== "page")) return notInserted();
                const previous = waitingForModel.value;
                waitingForModel.value = {
                    position,
                    text: previous === null ? pending : `${previous.text.trimEnd()}\n${pending}`,
                };
                modelConnect.open(position);
                void notifications.notify({tone: "info", message: agentText("reference.modelFirst")});
                return {ok: true, value: null};
            };
            watch(() => {
                void composersChanged.value;
                const waiting = waitingForModel.value;
                return waiting !== null && hasModel.value === true && composerAt(waiting.position)?.composerReady?.() === true;
            }, (ready) => {
                const waiting = waitingForModel.value;
                if (!ready || waiting === null) return;
                waitingForModel.value = null;
                if (composerAt(waiting.position)?.insertIntoComposer(waiting.text) !== true) notInserted();
            }, {flush: "post"});
            const insertPending = (handle: ComposerHandle): void => {
                if (pendingReference === null) return;
                const pending = pendingReference;
                pendingReference = null;
                insertAt(handle, "view", pending);
            };
            /** 在组件的 `setup` 里调用：交回这个实例的函数 ref（渲染时每次给同一个，Vue 只在挂上与卸掉时调它）。 */
            const composerRef = (position: ConversationPosition): ((instance: unknown) => void) => {
                let mine: ComposerHandle | null = null;
                return (instance) => {
                    if (mine !== null) {
                        const rest = (composers.get(position) ?? []).filter((handle) => handle !== mine);
                        if (rest.length === 0) composers.delete(position);
                        else composers.set(position, rest);
                        composersChanged.value += 1;
                    }
                    mine = instance === null ? null : (instance as ComposerHandle);
                    if (mine === null) return;
                    composers.set(position, [...(composers.get(position) ?? []), mine]);
                    composersChanged.value += 1;
                    if (position !== "view") return;
                    insertPending(mine);
                    viewFocus.mounted(mine);
                };
            };
            const focusedHost = computed((): UnifiedHost | null => {
                void hostsChanged.value;
                const position = conversationFocus.current.value;
                return position === null ? null : (hosts.get(position) ?? null);
            });
            /** 画着的位置里开着的对话：公开状态 `focusedSession` 读它，当前对话是有归属的主对话时也在里面。 */
            const openSessions = computed(() => {
                void hostsChanged.value;
                return openConversations(conversationFocus.positions.value, conversationFocus.current.value, (position) => {
                    // 没有承载会话的外部对话不是会话：没有 `sessions://`，也不在资源管理器里。
                    const id = hosts.get(position)?.sessionId.value ?? null;
                    return id === null || isChatId(id) ? null : id;
                });
            });
            /** 资源管理器的会话视图读这一份：同上，去掉有归属的会话树（conversation.md 输出 72）。与 `focusedSession` 是两份，主对话不进列表不影响当前对话。 */
            const explorerOpenSessions = computed(() => {
                void hostsChanged.value;
                return withoutOwnedTrees(openSessions.value, (sessionId) => [...hosts.values()].find((host) => host.sessionId.value === sessionId)?.ownedTree.value);
            });
            /**
             * 归属插件（conversation.md 输出 53）：每个插件至多一条贡献，第二条不接、记诊断。发布与撤回换整个列表：消息视图的 bot 一页、
             * 视图计数、顶栏的身份都在计算里读它，晚激活或被停用的归属插件也跟着变。按插件 id 排。
             */
            const providers = shallowRef<readonly {readonly plugin: string; readonly id: string; readonly provider: OwnerProvider}[]>([]);
            const ownersReceiver: ContributionReceiver<unknown, SessionOwnerProvider> = {
                published: (handle) => {
                    if (providers.value.some((entry) => entry.plugin === handle.plugin)) {
                        report("owner-duplicate", `${handle.plugin} 的第二条 ${SESSION_OWNERS_POINT} 贡献 ${handle.id} 不接：每个插件至多一条`);
                        return;
                    }
                    providers.value = [...providers.value, {plugin: handle.plugin, id: handle.id, provider: gatedProvider(handle)}].sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0));
                },
                revoke: (handle) => {
                    providers.value = providers.value.filter((entry) => entry.id !== handle.id);
                },
            };
            const providerOf = (plugin: string): OwnerProvider | null => providers.value.find((entry) => entry.plugin === plugin)?.provider ?? null;
            /** 会话头读不到、打开前就能确定打不开的码：`focus-session` 交回失败（conversation.md 输出 53）。 */
            const UNOPENABLE: ReadonlySet<string> = new Set(["session-not-found", "log-corrupt", "needs-migration"]);
            /** 会话的归属表：插件级一份，几个宿主与 `focus-session` 共用。会话头里的归属建会话时定下、不会变，读到就记住。 */
            const ownerTable = new Map<string, SessionOwner | null>();
            /** 已知是子会话的会话 id：开会话时祖先链读到之前判不出归属，资源管理器先不列它（`SessionOwners.child`）。只增不减，会话不会换爹。 */
            const childIds = new Set<string>();
            const sessionOwners: SessionOwners = {
                known: (id) => (isChatId(id) ? null : ownerTable.get(id)),
                ownerOf: async (id) => {
                    const known = ownerTable.get(id);
                    if (known !== undefined) return known;
                    if (isChatId(id)) return null;
                    const read = await remote.header({sessionId: id});
                    if (!read.ok) return read.code === "session-not-found" ? "missing" : "unreadable";
                    const owner = read.value.owner ?? null;
                    ownerTable.set(id, owner);
                    if (read.value.caller !== undefined) childIds.add(id);
                    return owner;
                },
                child: (id) => childIds.has(id),
                noteChildren: (ids) => ids.forEach((id) => childIds.add(id)),
                identity: (owner) => {
                    const contact = providerOf(owner.plugin)?.contacts.value.find((candidate) => candidate.id === owner.id);
                    return contact === undefined ? null : {name: contact.name, ...(contact.avatar === undefined ? {} : {avatar: contact.avatar})};
                },
                seenOf: (owner, sessionId) => providerOf(owner.plugin)?.seenOf({ownerId: owner.id, sessionId}) ?? null,
                reminders: (owner, sessionId) => providerOf(owner.plugin)?.reminders({ownerId: owner.id, sessionId}) ?? [],
            };
            /** 会话树的根有没有归属（这个会话本身，或它的祖先链里的根）：`focus-session` 据此决定打开到消息视图。读不到时当成没有，照旧。 */
            const ownedTree = async (id: string): Promise<boolean> => {
                const owner = await sessionOwners.ownerOf(id);
                if (owner === "missing") return false;
                if (owner !== null && owner !== "unreadable") return true;
                // 没有归属，或这个会话的头读不出来（祖先关系还在）：看祖先链的根。读不出来不代替它自己的档位，只决定打开到哪里。
                const ancestors = await remote.ancestors({sessionId: id});
                return ancestors.ok && ancestors.value.at(-1)?.owner !== undefined;
            };
            /** 第一个有未读、已经有主对话的联系人的会话：状态栏“N 条新消息”点进去打开它（按显示次序，`firstUnreadSession`）。 */
            const unreadSession = (): string | null => firstUnreadSession(providers.value)
                ?? providers.value.flatMap(({provider}) => provider.contacts.value).find((contact) => contact.sessionId !== null && conversations.sessionUnread(contact.sessionId))?.sessionId
                ?? looseUnread.value[0]?.id ?? null;
            /**
             * 消息视图的揭示通道（conversation.md 输出 57 的“打开”）：视图段与列表里打开、新建对话时把消息视图带到前面：区域隐藏或拖到零时显示，
             * 盖着它的最大化退出（`nbook.view.open`）。只认消息视图，不经上次的对话位置。
             */
            async function revealMessages(): Promise<boolean> {
                ensureStarted();
                return (await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW})).ok;
            }
            /** 要消息视图展开名单：视图挂着时马上取走，没挂上的话挂上时取。 */
            const listRequest = shallowRef(false);

            /**
             * 派出去的活（conversation.md 输出 83）的树，按根借用；聊天、“会话”视图与名单第二行共用一份。名单上主对话有后代在动的联系人借一份，
             * 第二行才写得出活的标题（bots/view.md 输出 2）。
             */
            const dispatchTrees = createDispatchTrees({remote, report: (code, message) => report(code, message)});
            context.signal.addEventListener("abort", () => dispatchTrees.dispose(), {once: true});
            const agentT = boundText<typeof zhCN>(text, AGENT_TEXT_NAMESPACE);
            const busyRoots = computed(() => {
                const contacts = new Set(providers.value.flatMap((entry) => entry.provider.contacts.value.flatMap((contact) => (contact.sessionId === null ? [] : [contact.sessionId]))));
                return [...new Set(activity.items.value.filter((item) => item.id !== item.root && contacts.has(item.root)).map((item) => item.root))].sort();
            });
            const busyBorrows = new Map<string, () => void>();
            watch(busyRoots, (roots) => {
                for (const [root, release] of [...busyBorrows]) {
                    if (roots.includes(root)) continue;
                    release();
                    busyBorrows.delete(root);
                }
                for (const root of roots) if (!busyBorrows.has(root)) busyBorrows.set(root, dispatchTrees.borrow(root));
            }, {immediate: true});
            const contactStatus = (sessionId: string | null): {readonly kind: "waiting" | "running"; readonly text: string} | null => {
                if (sessionId === null) return null;
                const items = activity.items.value.filter((item) => item.root === sessionId);
                const own = items.find((item) => item.id === sessionId)?.state;
                const self = own === "running" || own === "waiting" ? own : "idle";
                const below = items.filter((item) => item.id !== sessionId);
                const branchBusy = below.some((item) => item.state === "waiting") ? "waiting" : below.some((item) => item.state === "running") ? "running" : "idle";
                const tree = dispatchTrees.trees.value.get(sessionId)?.items ?? null;
                return contactStatusText(contactStatusOf(self, tree === null ? null : worksOf(sessionId, tree), branchBusy), agentT);
            };

            /** “Bot 对话”里要标出来的那一件（“在会话里看”）与要“普通会话”打开搜索框的请求（命令“搜索会话”），视图挂上时取。 */
            const botWorkHighlight = shallowRef<{readonly contact: string; readonly sessionId: string; readonly workId: string} | null>(null);
            const groupsSearch = shallowRef(0);
            /** 从“看一件”点“在会话里看”：揭示“Bot 对话”，展开到那一行并标出来（conversation.md 输出 82）。 */
            async function revealBotWork(target: {readonly contact: string; readonly sessionId: string; readonly workId: string}): Promise<void> {
                ensureStarted();
                botWorkHighlight.value = target;
                const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: BOT_SESSIONS_VIEW});
                if (!shown.ok) report("bot-sessions-reveal-failed", text.t(shown.reason));
            }
            /** 主对话的宿主切到 `root` 等多久：联系人的打开要取主对话，慢的时候也不该无限等。 */
            const FOCUS_WORK_WITHIN_MS = 10_000;
            /** 等一个条件成立，最多 `FOCUS_WORK_WITHIN_MS`；交回等到没有。 */
            const arrives = (reached: () => boolean): Promise<boolean> => new Promise((resolve) => {
                const cancel = clock.schedule(() => {
                    stop();
                    resolve(false);
                }, FOCUS_WORK_WITHIN_MS);
                const stop = watch(reached, (yes) => {
                    if (!yes) return;
                    cancel();
                    queueMicrotask(() => stop());
                    resolve(true);
                }, {immediate: true});
            });
            /**
             * “会话”的两个视图里选了、新建了会话（conversation.md 输出 57 的“打开”、82）：消息视图走它自己的揭示通道，揭示完焦点交给输入框。
             * 新建时等消息视图的宿主换下 `created.from`（最多 `FOCUS_WORK_WITHIN_MS`）再给：换之前给的焦点会跟着旧的输入框丢掉。
             * `settled` 是还要等它落定再给焦点的那一件（打开 Bot 要取主对话）。消息视图还没画出来时没有通道，只揭示。
             */
            function openedFromGroups(created: {readonly from: string | null} | null, settled?: Promise<unknown>): void {
                const messages = composerAt("view");
                if (messages?.revealAndFocus === undefined) {
                    void revealMessages();
                    return;
                }
                if (created === null) {
                    messages.revealAndFocus(settled);
                    return;
                }
                const host = hostAt("view");
                messages.revealAndFocus(new Promise<void>((resolve) => {
                    const cancel = clock.schedule(() => {
                        stop();
                        resolve();
                    }, FOCUS_WORK_WITHIN_MS);
                    const stop = watch(host.sessionId, (id) => {
                        if (id === created.from) return;
                        cancel();
                        queueMicrotask(() => stop());
                        resolve();
                    }, {immediate: true});
                }));
            }
            /** 名单里一件活的“停掉”：这件活与它的后代此刻在跑的运行各停一次（同“看一件”的停掉，conversation.md 输出 83）。 */
            async function stopWork(root: string, workId: string): Promise<void> {
                const items = dispatchTrees.trees.value.get(root)?.items ?? null;
                const work = items === null ? undefined : worksOf(root, items).find((entry) => entry.id === workId);
                for (const run of work?.running ?? []) {
                    const stopped = await remote.abort({sessionId: run.sessionId, commandId: crypto.randomUUID(), runId: run.runId, keepQueue: true});
                    if (!stopped.ok) void notifications.notify({tone: "warning", message: text.t(agentText("conversation.dispatch.stopFailed", {code: stopped.code}))});
                }
            }

            // 归属插件的单数地址（resources.md 输出 21、22）：与服务端按同一批顶层声明挑一次，诊断只由服务端写。
            const ownerRoots = validOwnerRoots(context.declarations);
            const approvalCard = translatedApproval(toolCards, (value) => text.t(value), (code, message) => report(code, message));
            /** 这个会话存着的草稿：对话位置读回草稿、教学记下原草稿共用。 */
            const readDraft = async (session: string): Promise<string | null> => {
                const opened = await storage.open(DRAFTS_RECORD, "drafts");
                if (!opened.ok) return null;
                const snapshot = await opened.handle.read();
                return snapshot.status === "ok" ? draftOf(snapshot.value, session, clock.now()) : null;
            };
            const writeDraft = (session: string, value: string): void => {
                void storage.open(DRAFTS_RECORD, "drafts").then(async (opened) => {
                    if (opened.ok) await opened.handle.update((current) => withDraft(current ?? NO_DRAFTS, session, value, clock.now()));
                }).catch((error: unknown) => report("draft-save-failed", String(error)));
            };
            const externalApprovals = createExternalApprovals({
                remote: context.remote.use(externalApprovalsContract),
                sessions: remote,
                card: approvalCard,
                translate: (ref) => text.t(ref),
                notify: (message) => void notifications.notify({tone: "warning", message}),
                report: (message) => report("external-approvals-failed", message),
                isShown: (chat) => {
                    void hostsChanged.value;
                    return [...hosts.values()].some((host) => host.external.shownChat.value === chat);
                },
            });
            const formatMoment = (at: number): string => new Intl.DateTimeFormat(displayLocale(settings), {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}).format(at);
            const openLink = (href: string): void => void browser.open?.(href, "_blank", "noopener");
            const externalDeps: ExternalChatsDeps = {
                remote: externalChatsRemote,
                runtimes: externalStatuses,
                approvals: externalApprovals,
                project,
                now: () => clock.now(),
                schedule: (run, delay) => clock.schedule(run, delay),
                newId: () => crypto.randomUUID(),
                text,
                formatTime: formatMoment,
                drafts: {read: readDraft, write: writeDraft},
                attachments: {
                    upload: async (scope, file) => {
                        if (file.size > ATTACHMENT_LIMIT_BYTES) return {ok: false, code: "too-large"};
                        try {
                            const response = await fetch(`/api/${descriptor.id}/external-chats/attachments/${encodeURIComponent(scope)}`, {
                                method: "POST",
                                body: file,
                                headers: {
                                    "Content-Type": file.type === "" ? "application/octet-stream" : file.type,
                                    "X-Attachment-Name": encodeURIComponent(file.name),
                                },
                            });
                            if (response.ok) return {ok: true, value: await response.json() as ChatImageAttachment};
                            const body = await response.json().catch(() => null) as {error?: {code?: string}} | null;
                            return {ok: false, code: body?.error?.code ?? `http-${String(response.status)}`};
                        } catch (error) {
                            report("external-attachment-upload-failed", String(error));
                            return {ok: false, code: "network"};
                        }
                    },
                    removeDraft: async (scope, file) => {
                        await fetch(`/api/${descriptor.id}/external-chats/attachments/${encodeURIComponent(scope)}/${encodeURIComponent(file)}`, {
                            method: "DELETE",
                        }).catch(() => undefined);
                    },
                },
                copy: (value) => void browser.navigator?.clipboard?.writeText(value),
                openLink,
                openAddress,
                openManager: () => openSettings({section: CODEX_SECTION, layer: "user"}),
                openManagerFor: (engine) => openSettings({section: engine === "antigravity" ? ANTIGRAVITY_SECTION : CODEX_SECTION, layer: "user"}),
                executable: () => settings.get(agentSettings.settings.codexPath),
                executableFor: (engine) => settings.get(engine === "antigravity" ? agentSettings.settings.antigravityPath : agentSettings.settings.codexPath),
                defaults: () => ({model: settings.get(agentSettings.settings.codexModel) || null, effort: settings.get(agentSettings.settings.codexEffort) || null}),
                defaultsFor: (engine) => (engine === "antigravity"
                    ? {model: settings.get(agentSettings.settings.antigravityModel) || null, effort: settings.get(agentSettings.settings.antigravityEffort) || null}
                    : {model: settings.get(agentSettings.settings.codexModel) || null, effort: settings.get(agentSettings.settings.codexEffort) || null}),
                modelOverridesFor: (engine) => settings.get(engine === "antigravity" ? agentSettings.settings.antigravityModels : agentSettings.settings.codexModels),
                runtimeCache: externalRuntimeCache,
                notify: (message) => void notifications.notify({tone: "warning", message}),
                report: (code, message) => report(code, message),
            };
            /** 不画在页面上的一份：全部外部对话的列表、各引擎的状态，与说完一轮后重取额度。 */
            const externalChats = createExternalChats(externalDeps);
            const conversations = createExternalConversations({
                items: () => externalChats.items.value,
                shown: () => {
                    void hostsChanged.value;
                    return [...hosts.values()].map((host) => host.external.shownChat.value);
                },
            });
            /** 会话由谁托管：看它此刻接着哪一场外部对话，只读列表里现成的。 */
            const hostMark = createHostMark(agentT);
            const hostedBy = (sessionId: string | null) => hostMark(sessionId === null ? null : conversations.tailOf(sessionId)?.runtime ?? null);
            const externalLegs = createLegReader({
                remote: externalChatsRemote,
                failureText: (failure, chat) => `${externalChats.failureTitle(failure, chat.runtime)}。${externalChats.failureMessage(failure, chat.runtime)}`,
                report: (code, message) => report(code, message),
            });
            /** 换边时把草稿里的图片读回来重新上传。 */
            const readImage = async (uri: string): Promise<File | null> => {
                const url = attachmentUrl(uri);
                if (url === null) return null;
                try {
                    const response = await fetch(url);
                    if (!response.ok) return null;
                    const blob = await response.blob();
                    return new File([blob], uri.slice(uri.lastIndexOf("/") + 1), {type: blob.type});
                } catch (error) {
                    report("read-attachment-failed", String(error));
                    return null;
                }
            };
            const browserPage = globalThis as unknown as {readonly document?: {readonly visibilityState: string; addEventListener(type: string, listener: () => void): void; removeEventListener(type: string, listener: () => void): void}};
            const pageVisible = shallowRef(browserPage.document?.visibilityState !== "hidden");
            const onVisibility = (): void => {
                pageVisible.value = browserPage.document?.visibilityState !== "hidden";
            };
            browserPage.document?.addEventListener("visibilitychange", onVisibility);
            context.onStop(() => browserPage.document?.removeEventListener("visibilitychange", onVisibility));
            if (browser.location?.pathname.startsWith("/lab") !== true) {
                void externalApprovals.start(context.signal);
                void externalChats.start(context.signal);
            }
            /** 对话位置（右栏的消息视图、编辑区页面、书房的面板）共用的依赖；`position` 分开最近用过的记录与 Skill 初始化的确认框。 */
            const hostDeps = (position: ConversationPosition): SessionHostDeps => ({
                    remote,
                    ownerRoots,
                    project,
                    projectName,
                    now: () => clock.now(),
                    schedule: (run, delay) => clock.schedule(run, delay),
                    text,
                    approvalCard,
                    newId: () => crypto.randomUUID(),
                    recent: {
                        read: async () => {
                            const handle = await openRecent(position);
                            const snapshot = await handle?.read();
                            return snapshot?.status === "ok" ? snapshot.value.id : null;
                        },
                        write: (id) => {
                            void openRecent(position).then((handle) => handle?.update(() => ({id}))).catch((error: unknown) => report("recent-save-failed", String(error)));
                        },
                    },
                    attachments: {
                        upload: async (session, file) => {
                            // 服务端读到超限会断开，浏览器只看到网络错误：大小先在这里说清楚。
                            if (file.size > ATTACHMENT_LIMIT_BYTES) return {ok: false, code: "too-large"};
                            try {
                                const response = await fetch(`/api/${descriptor.id}/sessions/${encodeURIComponent(session)}/attachments`, {
                                    method: "POST",
                                    body: file,
                                    headers: {"Content-Type": file.type === "" ? "application/octet-stream" : file.type, "X-Attachment-Name": encodeURIComponent(file.name)},
                                });
                                if (response.ok) return {ok: true, value: await response.json() as UploadedAttachment};
                                const body = await response.json().catch(() => null) as {error?: {code?: string}} | null;
                                return {ok: false, code: body?.error?.code ?? `http-${String(response.status)}`};
                            } catch (error) {
                                report("attachment-upload-failed", String(error));
                                return {ok: false, code: "network"};
                            }
                        },
                    },
                    drafts: {
                        read: readDraft,
                        write: writeDraft,
                    },
                    warnCost: () => settings.get(agentSettings.settings.warnCost),
                    resumeMode: () => settings.get(agentSettings.settings.resumeMode),
                    rememberRules: (rules) => rulesWriter.append(rules),
                    models: () => models.value,
                    roles: () => roles.value,
                    groups: () => groups.value,
                    picks: modelPicks,
                    thinkingStyle: () => settings.get(agentSettings.settings.thinkingStyle),
                    thinkingLush: () => settings.get(agentSettings.settings.thinkingAuraLush),
                    providers: () => modelsSnapshot.value?.providers.map((provider) => ({
                        id: provider.id,
                        name: provider.name,
                        signIn: provider.key.kind === "login",
                        ...(provider.key.kind === "login" ? {loginState: provider.key.state} : {}),
                        connection: provider.connection,
                    })) ?? null,
                    roleModel: (roleId) => modelsSnapshot.value?.roles.find((role) => role.id === roleId)?.model ?? null,
                    profileModel: (profile) => {
                        const all = settings.get(agentSettings.settings.profileSettings);
                        if (profile === "") return null;
                        const entry = all[profile];
                        if (entry === undefined) return null;
                        return {
                            ...(entry.model === undefined ? {} : {model: entry.model}),
                            ...(entry.role === undefined ? {} : {role: entry.role}),
                        };
                    },
                    lookupModel: (reference) => profileLookup.value.get(reference),
                    wantModelReference: (reference) => {
                        if (reference === null) {
                            if (!hostReferences.delete(position)) return;
                        } else {
                            if (hostReferences.get(position) === reference) return;
                            hostReferences.set(position, reference);
                        }
                        wantReferences();
                    },
                    enableModel: enableModelByReference,
                    profiles: () => profiles.value,
                    copy: (value) => void browser.navigator?.clipboard?.writeText(value),
                    openSettings,
                    // 故障眉区的“接上模型”：在当前对话位置原地打开面板，返回或接好仍在原会话（右栏同时揭示消息视图，conversation.md 输出 79）。
                    connectModel: () => {
                        modelConnect.open(position, "notice");
                        if (position === "view") void revealMessages();
                    },
                    openRequests: (target) => void commands.execute(OPEN_REQUESTS_COMMAND, target),
                    openAddress,
                    openLink: (href) => void browser.open?.(href, "_blank", "noopener"),
                    ...(picker === null ? {} : {
                        triggers: [":"],
                        stickerSelected: (raw: string) => {
                            const item = picker.groups().flatMap((group) => group.items).find((candidate) => candidate.raw === raw);
                            if (item !== undefined) picker.used(item);
                        },
                    }),
                    skills: {
                        selected: (id, profile) => {
                            if (id === OPEN_PROFILE_SETTINGS_ITEM) {
                                void commands.execute(OPEN_SETTINGS_COMMAND, {section: PROFILES_SECTION});
                                return;
                            }
                            skills.touch(id);
                            // 选了未初始化的照常插入了标签，再问要不要初始化（输出 27）；白名单之外的菜单里不会有。
                            const entry = skills.entries.value?.find((candidate) => candidate.id === id);
                            if (entry?.status === "needs-init" && allowedSkills(profile).includes(id)) void initAt(position).ask(entry);
                        },
                        address: (name, profile) => skillAddress(name, skills.entries.value ?? [], allowedSkills(profile)),
                    },
                    report,
            });
            /** 各位置的宿主随插件活着：插件关闭时停掉监视。 */
            const watchSeen = (host: SessionHost): void => {
                const stopSeen = watch(host.sessionId, (id) => {
                    if (id !== null) seenErrors.markSession(id, clock.now());
                }, {immediate: true});
                context.signal.addEventListener("abort", stopSeen, {once: true});
            };
            const hostAt = (position: ConversationPosition): UnifiedHost => {
                let host = hosts.get(position);
                if (host !== undefined) return host;
                // 编辑区页面不开有归属的会话：交给消息视图（页面没有联系人列表，也不记“看到”）。
                // 编辑区页面把有归属的会话转给消息视图，等它的结果：打不开时写一条提示，不当作已经打开（conversation.md 输出 53）。
                const owners: SessionOwners = position === "page" ? {...sessionOwners, elsewhere: async (id) => {
                    const focused = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: id});
                    if (!focused.ok) void notifications.notify({tone: "warning", message: focused.reason});
                }} : sessionOwners;
                // 书房的面板只开点看板娘打开的那个主对话：不恢复、不记最近的会话。消息视图恢复最近的会话时经联系人的打开流程：主对话的
                // 联系人不能用时盖原因、不订阅（conversation.md 输出 53 的“按会话 id 进主对话的入口”）。
                const recent = position === "desk" ? {read: async () => null, write: () => undefined} : hostDeps(position).recent;
                const deps = position === "desk" ? {...hostDeps(position), recent}
                    : position === "view" ? {...hostDeps(position), route: (id: string, wanted: () => boolean) => messagesOpener().openSession(id, wanted)}
                    : hostDeps(position);
                host = createUnifiedHost({
                    native: createSessionHost({...deps, owners}),
                    createLane: (lane) => createExternalChats({...externalDeps, lane}),
                    switches: context.remote.use(modelSwitchContract),
                    recent,
                    legs: externalLegs,
                    schedule: externalDeps.schedule,
                    copy: externalDeps.copy,
                    draftKey: `external-new-${position}`,
                    engines: () => externalEngines.value,
                    builtinModel: () => hasBuiltinModel.value,
                    picks: modelPicks,
                    text,
                    formatTime: formatMoment,
                    now: () => clock.now(),
                    newId: () => crypto.randomUUID(),
                    readImage,
                    setup: externalSetup,
                    openExternalSettings: () => openSettings({section: EXTERNAL_SECTION, layer: "user"}),
                    notify: (message) => void notifications.notify({tone: "warning", message}),
                    report: (code, message) => report(code, message),
                    // 写作搭子与消息视图是同一个位置的两种画法，哪个露着都算。
                    viewVisible: position === "view" ? computed(() => viewVisibility.visible.value || companionVisibility.visible.value)
                        : position === "page" ? pageVisibility.visible : deskVisibility.visible,
                    pageVisible,
                });
                if (browser.location?.pathname.startsWith("/lab") !== true) {
                    void host.start(context.signal).catch((error: unknown) => report("external-lane-failed", String(error)));
                }
                hosts.set(position, host);
                hostsChanged.value += 1;
                watchSeen(host);
                return host;
            };
            context.signal.addEventListener("abort", () => {
                for (const host of hosts.values()) host.dispose();
            }, {once: true});
            /**
             * 消息视图的联系人打开流程（`contact-opener.ts`）：随插件建一份，视图组件、`focus-session` 与宿主的恢复共用，盖层与在途的打开
             * 不随视图挂卸丢掉。书房的面板自己建一份（`DeskCompanion.vue`）。它的监视随插件停。
             */
            const openerScope = effectScope(true);
            context.signal.addEventListener("abort", () => openerScope.stop(), {once: true});
            let viewOpener: ContactOpener | null = null;
            const messagesOpener = (): ContactOpener => (viewOpener ??= openerScope.run(() => createContactOpener({
                host: hostAt("view"),
                providers: () => providers.value,
                activity: () => activity.items.value,
                hasModel: () => hasModel.value,
                // 按会话 id 进的主对话的联系人已不在（bot 被删除）时盖“找不到这个 bot”、不打开（conversation.md 输出 53）：经插件级的归属表认。
                ownerOf: sessionOwners.ownerOf,
            }))!);

            /** 消息视图里打开第一个联系人（按联系人列表的次序）：已经开着会话、或点过联系人正在打开时不动。 */
            const openFirstContact = (): void => {
                const opener = messagesOpener();
                if (hostAt("view").sessionId.value !== null || opener.pending.value !== null) return;
                const first = providers.value.flatMap(({plugin, provider}) => orderContacts(provider.contacts.value).map((contact) => contactKey({plugin, id: contact.id})))[0];
                if (first !== undefined) void opener.openContact(first);
            };
            /** 学一遍（conversation.md 输出 80）：只在消息视图的宿主上，随插件停。撤回还没有（w00048），传 null。 */
            let lessonInstance: Lesson | null = null;
            const lesson = (): Lesson => (lessonInstance ??= openerScope.run(() => createLesson({host: hostAt("view"), undo: null, readDraft}))!);
            const startLesson = async (): Promise<void> => {
                const chapter = await lessonChapter({active: activeDocument(), files});
                const sentence = chapter === null ? text.t(agentText("conversation.lesson.sample")) : `${referenceText([chapter])}${text.t(agentText("conversation.lesson.sentence"))}`;
                lesson().start({sentence, chapter: chapter !== null});
            };
            context.signal.addEventListener("abort", () => lessonInstance?.dispose(), {once: true});

            const list = createSessionList({
                remote,
                project,
                profileEntries: () => profiles.value,
                activity: () => activity.items.value,
                failed: (code) => text.t(agentText("conversation.listFailed", {code})),
                now: () => clock.now(),
                external: conversations,
                hostMark,
            });

            /** 第一屏与名单的最近对话（conversation.md 输出 41）：各对话位置共用一份，与会话面板那份分开。 */
            const recentSessions = createRecentSessions({remote, project});
            // 名单里要接过外部对话的会话的标题与归档：外部对话一变就重取。全是没有承载会话的就不用。
            watch(externalChats.items, (items) => {
                if (items.some((chat) => chat.caller !== undefined && chat.botId === undefined)) void recentSessions.refresh();
            }, {immediate: true});
            const rosterChats = computed(() => looseChats({
                external: conversations,
                project,
                sessions: recentSessions.sessions.value,
                activity: activity.items.value,
                profile: (key) => {
                    const found = profiles.value.find((entry) => entry.key === key);
                    return {name: found?.name ?? key, ...(found?.icon === undefined ? {} : {icon: found.icon})};
                },
                hostMark,
            }));
            const looseUnread = computed(() => rosterChats.value.filter((chat) => chat.unread));
            /** 第一屏只显示 3 张卡片；最近对话里不列当前会话。 */
            const WELCOME_RECENT = 3;
            /** 第一屏的数据（两档的来源见 `welcome-of.ts`）。 */
            const welcomeData = (host: SessionHost): AgentWelcomeView => welcomeOf({
                title: text.t(agentText("conversation.welcomeTitle")),
                // 归属没读到（undefined）时这里按会话档取数（owned 为假）；这时 availability 是 loading，第一屏不画，用不上这份数据。
                owned: host.owner.value !== null && host.owner.value !== undefined,
                sessionId: host.sessionId.value,
                profileKey: host.profileKey(),
                sessionProfile: host.sessionProfile(),
                profiles: profiles.value,
                recent: [...recentSessions.sessions.value, ...conversations.standalone.value.filter((chat) => !chat.archived && (project === null || chat.project?.id === project)).map((chat) => ({id: chat.id, title: chat.title, at: chat.updatedAt}))].toSorted((a, b) => b.at - a.at),
                recentLimit: WELCOME_RECENT,
            });
            /** 没选会话时头上的图标：新会话会用的 Profile。 */
            const draftProfileOf = (host: SessionHost): {name: string; icon: string} | null => {
                const engine = host.external?.runtime.value ?? null;
                if (engine !== null) return {name: EXTERNAL_RUNTIME_META[engine].name, icon: EXTERNAL_RUNTIME_META[engine].icon};
                const profile = profiles.value.find((entry) => entry.key === host.profileKey());
                return profile === undefined ? null : {name: profile.name, icon: profile.icon ?? "i-lucide-bot"};
            };

            /** 新建时选 Profile：目录里不隐藏、可用的多于一个才问；交回 null 是取消，undefined 是用缺省。 */
            const pickProfile = async (): Promise<string | null | undefined> => {
                await loadProfiles();
                const options = pickableProfiles(profiles.value);
                if (options.length <= 1) return undefined;
                const picked = await quickPick.pick({title: agentText("conversation.pickProfile"), placeholder: agentText("conversation.pickProfile"), items: options.map((profile) => ({id: profile.key, label: profile.name, detail: profile.description}))});
                return picked.kind === "item" ? picked.id : null;
            };

            // 组件与渲染组件用到时才加载（nb-agent-ui 的 Vue 层不小）。
            const loadVue = async () => {
                const [{builtinContributions}, {createAgentViewRegistry}, {default: ConversationHost}, {default: MessagesHost}, {default: PageConversationHost}, {default: AgentFormRenderer}, {default: SubagentCard}, {default: SubagentBatchCard}, {default: BackgroundCommandCard}, {subagentContribution}, {default: EvalDetail}, {evalContribution}] = await Promise.all([
                    import("@notnotype/nb-agent-ui/vue"),
                    import("@notnotype/nb-agent-ui"),
                    import("./ConversationHost.vue"),
                    import("./MessagesHost.vue"),
                    import("./PageConversationHost.vue"),
                    import("./form-renderer.vue"),
                    import("./components/SubagentCard.vue"),
                    import("./components/SubagentBatchCard.vue"),
                    import("./components/BackgroundCommandCard.vue"),
                    import("./subagent-renderers"),
                    import("./components/EvalDetail.vue"),
                    import("./eval-renderer"),
                ]);
                return {builtinContributions, createAgentViewRegistry, ConversationHost, MessagesHost, PageConversationHost, AgentFormRenderer, SubagentCard, SubagentBatchCard, BackgroundCommandCard, subagentContribution, EvalDetail, evalContribution};
            };
            let vue: ReturnType<typeof loadVue> | null = null;
            const vueOnce = () => (vue ??= loadVue());

            /**
             * 对话位置共用的部分：注册表的登记项、渲染组件，与按会话的 Profile 取白名单的菜单服务（`servicesFor` 每个对话一份，交回取消
             * 监听的函数）。各对话位置都用它。
             */
            const conversationParts = async () => {
                ensureStarted();
                const {builtinContributions, createAgentViewRegistry, AgentFormRenderer, SubagentCard, SubagentBatchCard, BackgroundCommandCard, subagentContribution, EvalDetail, evalContribution} = await vueOnce();
                const markdown = await context.services.resolve(markdownKey);
                const components = markdown.status === "resolved" ? markdown.instance.components : null;
                const stickers = picker === null ? null : await stickersContribution(picker, (message, error) => report("sticker-picker-failed", `${message}: ${String(error)}`));
                const baseContributions = [...builtinContributions, subagentContribution({card: SubagentCard, batch: SubagentBatchCard}), evalContribution({detail: EvalDetail}), requestEntriesContribution, ...(stickers === null ? [] : [stickers.contribution])];
                const renderers = {
                    // 图标解析端口：在渲染里调，`providerIcon` 读的表是响应式的，表晚到时用到图标的地方自动重画。
                    icons: (icon: ComposerIcon) => {
                        if (icon.kind !== "key" || icon.set !== "provider") return null;
                        return providerIcon(icon.key);
                    },
                    form: markRaw(AgentFormRenderer),
                    backgroundCommand: markRaw(BackgroundCommandCard),
                    ...(components === null ? {} : {markdown: markRaw(components.MarkdownDisplay), promptEditor: markRaw(components.PromptEditor), promptTextView: markRaw(components.PromptTextView)}),
                    ...(stickers === null ? {} : {promptBareness: stickers.bareness}),
                };
                /**
                 * `hostOf` 是这个对话位置的宿主：`$` 菜单按它的 Profile 取白名单，`@` 菜单按它开着的会话与 Profile 决定在哪几处找
                 * （docs/specs/agent/conversation.md 输出 28）。
                 */
                const servicesFor = (hostOf: () => SessionHost): {readonly services: ShallowRef<AgentConversationServices>; stop(): void} => {
                    const profileOf = (): string => hostOf().profileKey();
                    // 编辑器按函数身份重取菜单：查到新结果时换一个新函数（nb-agent-ui 的 `resolveTriggerMenu` 约定）。
                    const services = shallowRef<AgentConversationServices>({});
                    const mentions = createFileMentions({
                        find: (directory, query, limit) => files.find(directory, query, {limit}),
                        sources: () => {
                            const host = hostOf();
                            const opened = host.sessionId.value;
                            const session = opened === null || isChatId(opened) ? null : opened;
                            const profile = host.sessionProfile();
                            const label = (scheme: string): string => text.t(schemeTitle(scheme));
                            return [
                                ...(project === null ? [] : [{directory: "project://", label: null, limit: 20}]),
                                ...(session === null ? [] : [{directory: `sessions://${session}/home`, label: label("sessions"), limit: 8}]),
                                ...(profile === null ? [] : [{directory: `profiles://${profile}`, label: label("profiles"), limit: 8}]),
                                ...(session === null ? [] : [{directory: `temps://${session}`, label: label("temps"), limit: 8}]),
                            ];
                        },
                        texts: () => ({
                            title: text.t(agentText("conversation.mentions.title")),
                            empty: text.t(agentText("conversation.mentions.empty")),
                            noProject: text.t(agentText("conversation.mentions.noProject")),
                            failed: text.t(agentText("conversation.mentions.failed")),
                        }),
                        onChange: () => refreshServices(),
                        now: () => clock.now(),
                    });
                    const skillTexts = () => ({
                        title: text.t(agentText("skills.menu.title")),
                        recentGroup: text.t(agentText("skills.menu.recent")),
                        allGroup: text.t(agentText("skills.menu.all")),
                        noMatch: text.t(agentText("skills.menu.noMatch")),
                        openSettings: text.t(agentText("skills.menu.openSettings")),
                        noSkills: text.t(agentText("skills.menu.noSkills")),
                        needsInit: text.t(agentText("skills.menu.needsInit")),
                        initializing: text.t(agentText("skills.menu.initializing")),
                    });
                    /** `$` 菜单按这个位置当前会话的 Profile 取白名单（skills.md 输出 26）。 */
                    const refreshServices = (): void => {
                        services.value = {
                            resolveAttachmentUrl: attachmentUrl,
                            resolveTriggerMenu: (context) => (context.trigger === ":" && picker !== null
                                ? stickerMenu(picker, context.query)
                                : context.trigger === "$"
                                ? skillMenu(context.query, {entries: skills.entries.value, allowed: allowedSkills(profileOf()), recent: skills.recent.value, texts: skillTexts()})
                                : mentions.resolve(context)),
                        };
                    };
                    refreshServices();
                    // 目录、最近用过的或 Profile（白名单由它求出，启动时可能比目录晚到）变了：换一个新函数，开着的菜单按当前查询重取。
                    const stopWatching = watch([skills.entries, skills.recent, profiles], refreshServices);
                    context.signal.addEventListener("abort", stopWatching, {once: true});
                    return {services, stop: () => {
                        stopWatching();
                        context.signal.removeEventListener("abort", stopWatching);
                    }};
                };
                return {createAgentViewRegistry, baseContributions, renderers, servicesFor};
            };

            type ConversationParts = Awaited<ReturnType<typeof conversationParts>>;
            /** 状态栏里插件加的项随贡献的发布与撤回变：登记项变了重建注册表（注册表是只读的合并结果）。每个对话位置一份。 */
            const positionRegistry = (create: ConversationParts["createAgentViewRegistry"], base: ConversationParts["baseContributions"]) =>
                computed(() => create([...base, {source: "agent.statusItems", statusItems: statusItems.entries.value}, {source: "agent.toolCards", tools: toolCards.entries.value}]));

            /** 派出去的活写成一行：名单的树、各位置的委托单共用（`work-detail.ts`）。 */
            const workViews = createWorkViews({
                remote,
                results: runResults,
                errorText: (result) => (result.error === null ? null : text.t(modelErrorText(result.error.kind))),
                t: agentT,
                locale: () => (displayLocale(settings) === "en-US" ? "en-US" : "zh-CN"),
                now: () => clock.now(),
            });
            /** 名单里联系人下面的一层（bots/delegates.md“名单的三层”）：插件级一份，视图重挂时展开着的照旧。 */
            const chatTrees = createChatTrees({
                providers: () => providers.value,
                trees: dispatchTrees,
                remote,
                views: workViews,
                files,
                t: agentT,
                newId: () => crypto.randomUUID(),
                storage: {
                    read: async () => {
                        const opened = await storage.open(CHAT_TREE_EXPANDED_RECORD);
                        if (!opened.ok) return null;
                        const snapshot = await opened.handle.read();
                        return snapshot.status === "ok" ? snapshot.value : null;
                    },
                    write: (value) => {
                        void storage.open(CHAT_TREE_EXPANDED_RECORD)
                            .then((opened) => (opened.ok ? opened.handle.update(() => value) : undefined))
                            .catch((error: unknown) => report("chat-tree-expanded-save-failed", String(error)));
                    },
                },
            });
            context.signal.addEventListener("abort", () => chatTrees.dispose(), {once: true});
            /** 各对话位置的委托单（bots/delegates.md）：随宿主建一份、随插件停。 */
            const delegatesByPosition = new Map<ConversationPosition, Delegates>();
            const delegatesAt = (position: ConversationPosition, host: SessionHost): Delegates => {
                let delegates = delegatesByPosition.get(position);
                if (delegates !== undefined) return delegates;
                delegates = createDelegates({
                    host,
                    providerOf,
                    trees: dispatchTrees,
                    remote,
                    views: workViews,
                    activity: () => activity.items.value,
                    profiles: () => profiles.value,
                    card: approvalCard,
                    translate: (value) => text.t(value),
                    rememberRules: (rules) => rulesWriter.append(rules),
                    t: agentT,
                    now: () => clock.now(),
                    newId: () => crypto.randomUUID(),
                    openChat: (sessionId) => void (position === "view" ? messagesOpener().openSession(sessionId) : host.open(sessionId)),
                    ...(position === "desk" ? {} : {viewInSessions: (sessionId: string, workId: string) => {
                        const owner = host.owner.value;
                        if (owner != null) void revealBotWork({contact: contactKey(owner), sessionId, workId});
                    }}),
                    report: (code, message) => report(code, message),
                });
                delegatesByPosition.set(position, delegates);
                return delegates;
            };
            context.signal.addEventListener("abort", () => {
                for (const delegates of delegatesByPosition.values()) delegates.dispose();
            }, {once: true});
            const botFilesByPosition = new Map<ConversationPosition, BotFiles>();
            const botFilesAt = (position: ConversationPosition, host: SessionHost): BotFiles | null => {
                if (position === "desk") return null;
                let entry = botFilesByPosition.get(position);
                if (entry !== undefined) return entry;
                entry = createBotFiles({
                    host,
                    providerOf,
                    files,
                    t: agentT,
                    locale: () => (displayLocale(settings) === "en-US" ? "en-US" : "zh-CN"),
                    now: () => clock.now(),
                    later: (run) => clock.schedule(run, 2400),
                    openFile: chatTreesHost.openFile,
                });
                botFilesByPosition.set(position, entry);
                return entry;
            };
            context.signal.addEventListener("abort", () => {
                for (const entry of botFilesByPosition.values()) entry.dispose();
            }, {once: true});
            const subchatByPosition = new Map<ConversationPosition, SubchatBar>();
            const subchatAt = (position: ConversationPosition, host: SessionHost): SubchatBar | null => {
                if (position === "desk") return null;
                let entry = subchatByPosition.get(position);
                if (entry !== undefined) return entry;
                entry = createSubchatBar({
                    host,
                    providerOf,
                    remote,
                    openMainChat: (sessionId) => void (position === "view" ? messagesOpener().openSession(sessionId) : host.open(sessionId)),
                    t: agentT,
                    newId: () => crypto.randomUUID(),
                });
                subchatByPosition.set(position, entry);
                return entry;
            };
            context.signal.addEventListener("abort", () => {
                for (const entry of subchatByPosition.values()) entry.dispose();
            }, {once: true});
            /** 名单里点了一件活：消息视图换到那位 bot（已经是它就不动开着的聊天），委托单盖上、摊开这一件。 */
            async function showDelegate(contact: string, sessionId: string, workId: string): Promise<void> {
                const host = hostAt("view");
                const delegates = delegatesAt("view", host);
                const owner = host.owner.value;
                if (owner == null || contactKey(owner) !== contact) {
                    void messagesOpener().openSession(sessionId);
                    // 归属比会话 id 晚读到，换 bot 时委托单会收起：等两样都到了再盖。
                    const arrived = await arrives(() => host.sessionId.value === sessionId && host.owner.value != null && delegates.view.value !== null);
                    if (!arrived) return;
                }
                delegates.showWork(workId);
                await revealMessages();
            }
            const chatTreesHost = {
                showWork: (contact: string, sessionId: string, workId: string) => void showDelegate(contact, sessionId, workId),
                stopWork: (sessionId: string, workId: string) => void stopWork(sessionId, workId),
                openFile: (file: "persona" | "memory" | "memory-file", address: string) => {
                    const run = file === "memory" ? commands.execute(FILES_REVEAL_COMMAND, {address, expand: true}) : commands.execute(EDITOR_OPEN_COMMAND, {address, mode: "permanent"});
                    void run.then((opened) => {
                        if (opened.ok) return;
                        report("owner-file-failed", `opening ${address} failed: ${opened.code}`);
                        void notifications.notify({tone: "warning", message: opened.reason});
                    });
                },
            };

            /**
             * 各对话位置的“派出去的活”一行汇总（conversation.md 输出 83，`work-tray.ts`）：随宿主建一份、随插件停。
             */
            const workTrays = new Map<ConversationPosition, WorkTray>();
            const workTrayAt = (position: ConversationPosition, host: SessionHost): WorkTray => {
                let tray = workTrays.get(position);
                if (tray !== undefined) return tray;
                tray = createWorkTray({
                    host,
                    trees: dispatchTrees,
                    remote,
                    results: runResults,
                    errorText: (result) => (result.error === null ? null : text.t(modelErrorText(result.error.kind))),
                    t: agentT,
                    locale: () => (displayLocale(settings) === "en-US" ? "en-US" : "zh-CN"),
                    now: () => clock.now(),
                    report: (code, message) => report(code, message),
                });
                workTrays.set(position, tray);
                return tray;
            };
            context.signal.addEventListener("abort", () => {
                for (const tray of workTrays.values()) tray.dispose();
            }, {once: true});

            /** 交给 `ConversationHost` 的那一大组属性：右栏、编辑区页面与书房的面板各按自己的宿主取一份。 */
            const conversationProps = (position: ConversationPosition, host: SessionHost, registry: AgentViewRegistry, services: AgentConversationServices, renderers: ConversationParts["renderers"]) => ({
                host,
                list,
                recent: recentSessions,
                welcome: welcomeData(host),
                draftProfile: draftProfileOf(host),
                registry,
                renderers,
                services,
                pickProfile,
                skillInit: initAt(position),
                subagents: {profiles: profiles.value, seen: seenErrors, results: runResults},
                statusLine: {setting: settings.get(agentSettings.settings.statusLine), toggle: (id: string) => void statusLineWriter.toggle(id).then(reportStatusLineFailure), openSettings: () => openSettings({section: STATUS_LINE_SECTION, layer: "user"})},
                // 与宿主同一个时钟：起点是宿主按它记的。
                paint: {position, now: () => clock.now(), record: recordPaint},
                referenceLabel: text.t(agentText("reference.drop")),
                lesson: position === "view" ? lesson() : null,
                workTray: workTrayAt(position, host),
                delegates: delegatesAt(position, host),
                botFiles: botFilesAt(position, host),
                subchat: subchatAt(position, host),
            });

            /** 消息视图“⋯”里的浮出窗口与最大化（MessagesHost 的 `frame`）。读公开状态：在渲染里调，模式或最大化变了自动重算。 */
            const messagesFrame = (): {readonly maximized: boolean; float(): void; toggleMaximized(panelId: string | null): void} | null => {
                const readValue = (key: string): unknown => {
                    if (stateService.status !== "resolved") return undefined;
                    const entry = stateService.instance.read(key);
                    return entry.status === "ready" ? entry.value : undefined;
                };
                if (readValue(WORKBENCH_MODE_STATE) === "scene") return null;
                return {
                    maximized: readValue(WORKBENCH_MAXIMIZED_STATE) === true,
                    float: () => runOrWarn(FLOAT_COMMAND, {tab: `view:${CONVERSATION_VIEW}`}),
                    toggleMaximized: (panelId) => runOrWarn(TOGGLE_PANEL_MAXIMIZED_COMMAND, panelId === null ? {} : {panelId}),
                };
            };

            const conversationComponent = async (position: "view" | "page"): Promise<Component> => {
                const {createAgentViewRegistry, baseContributions, renderers, servicesFor} = await conversationParts();
                const {MessagesHost, PageConversationHost} = await vueOnce();
                const {services} = servicesFor(() => hostAt(position));
                return defineComponent({
                    name: "AgentConversationPosition",
                    inheritAttrs: false,
                    // 右栏的视图拿到工作台给的上下文，经它取标题区（views.md 输出 19）；编辑区页面没有，头照旧画在内容里。
                    props: {context: {type: Object, default: null}},
                    setup(props) {
                        const head = position === "view" && props.context !== null ? viewHeadOf(props.context) : null;
                        const registry = positionRegistry(createAgentViewRegistry, baseContributions);
                        lastPosition = position;
                        showPosition(position);
                        const handleRef = composerRef(position);
                        const viewHandle = position === "view" && props.context !== null ? viewVisibility.attach((props.context as ViewContext).visible.value) : null;
                        const pageHandle = position === "page" ? pageVisibility.attach(true) : null;
                        const stopViewVisible = viewHandle !== null
                            ? watch(() => (props.context as ViewContext).visible.value, (visible) => {
                                viewHandle.set(visible);
                            }, {immediate: true})
                            : null;
                        // 页面标签关了或切走了：命令回到右栏，不再把它开回来。
                        onBeforeUnmount(() => {
                            stopViewVisible?.();
                            viewHandle?.detach();
                            pageHandle?.detach();
                            if (lastPosition === position) lastPosition = "view";
                        });
                        return () => {
                            const host = hostAt(position);
                            const conversation = conversationProps(position, host, registry.value, services.value, renderers);
                            // 右栏是消息视图（聊天区加借给右轨的视图段）；编辑区页面同样在还没有模型时覆盖统一第一屏，有模型后只画对话。
                            if (position === "page" || props.context === null) {
                                return focusable(position, h(PageConversationHost, {
                                    conversation,
                                    head,
                                    host,
                                    providers: providers.value,
                                    hasModel: hasModel.value,
                                    modelConnect,
                                    connectPosition: position,
                                    ref: handleRef,
                                }));
                            }
                            if (companionMounted.value > 0 && !(props.context as ViewContext).visible.value) return focusable(position, h("div"));
                            return focusable(position, h(MessagesHost, {context: props.context as ViewContext, conversation, host, opener: messagesOpener(), list, chats: rosterChats.value, refreshChats: recentSessions.refresh, externalUnread: conversations.sessionUnread, providers: providers.value, hasModel: hasModel.value, modelConnect, connectPosition: position, reveal: revealMessages, listRequest, statusOf: contactStatus, hostOf: hostedBy, trees: chatTrees, treesHost: chatTreesHost, frame: messagesFrame(), report, notify: (message: string) => void notifications.notify({tone: "warning", message}), ref: handleRef}));
                        };
                    },
                });
            };

            /**
             * 消息视图：停靠时聊天的头接管面板头的标题区，列表在借给右轨的视图段里（conversation.md 输出 44、57）。计数是各归属插件联系人的未读
             * 与外部对话没看过的回复合计，写在面板头标题后与入口角标上（views.md 输出 17）；视图没打开时照样读。
             */
            const unreadTotal = computed(() => providers.value.reduce((sum, {provider}) => sum + provider.contacts.value.reduce((inner, contact) => inner + (contact.unread ?? 0) + (contact.sessionId !== null && conversations.sessionUnread(contact.sessionId) ? 1 : 0), 0), looseUnread.value.length));
            /**
             * 书房案头的看板娘入口与滑出聊天（conversation.md 输出 54）：只在书房画（`projects.desk`），书架画出来时才加载；面板里的对话第一次
             * 打开时才加载，宿主是 `desk` 位置的那一个。
             */
            const deskConversation = async (): Promise<Component> => {
                const {createAgentViewRegistry, baseContributions, renderers, servicesFor} = await conversationParts();
                const {ConversationHost} = await vueOnce();
                const {services} = servicesFor(() => hostAt("desk"));
                return defineComponent({
                    name: "AgentDeskConversation",
                    props: {close: {type: Function, required: true}},
                    setup(props, {expose}) {
                        const registry = positionRegistry(createAgentViewRegistry, baseContributions);
                        const inner = ref<{focusComposer(): void} | null>(null);
                        const handle = composerRef("desk");
                        const setInner = (instance: unknown): void => {
                            inner.value = instance as {focusComposer(): void} | null;
                            handle(instance);
                        };
                        expose({focusComposer: () => inner.value?.focusComposer()});
                        showPosition("desk");
                        return () => focusable("desk", h(ConversationHost, {
                            ...conversationProps("desk", hostAt("desk"), registry.value, services.value, renderers),
                            head: null,
                            close: props.close as () => void,
                            noSessionList: true,
                            ref: setInner,
                        }));
                    },
                });
            };
            const desk: DeskImplementation = {
                load: async () => {
                    const {default: DeskCompanion} = await import("./components/DeskCompanion.vue");
                    const conversation = defineAsyncComponent(deskConversation);
                    return defineComponent({
                        name: "AgentDeskCompanion",
                        emits: ["update:mood"],
                        setup(_, {emit}) {
                            const host = hostAt("desk");
                            const deskHandle = deskVisibility.attach(false);
                            onBeforeUnmount(() => deskHandle.detach());
                            return () => h(DeskCompanion, {
                                providers: providers.value,
                                externalUnread: (id: string) => conversations.sessionUnread(id),
                                activity: activity.items.value,
                                hasModel: hasModel.value,
                                host,
                                conversation,
                                modelConnect,
                                ensureStarted,
                                "onUpdate:mood": (mood: string) => emit("update:mood", mood),
                                "onUpdate:open": (open: boolean) => {
                                    deskHandle.set(open);
                                },
                            });
                        },
                    });
                },
            };

            /**
             * 写作搭子（`workbench.companions`，场景模式写作景的角落浮层）：`view` 位置对话的第三种画法，与消息视图用同一个宿主与联系人打开流程，
             * `focus-session`、引用到对话、“打开消息视图”这些经 `OPEN_VIEW_COMMAND` 选 `view` 位置会话的流程才落在看得见的对话里。写作景里右栏
             * 是隐藏的，所以不会与停靠的消息视图同时可见；`reveal` 在写作景里由工作台处理成展开搭子。
             */
            const companion: WorkbenchCompanionImplementation = {
                load: async () => {
                    const {createAgentViewRegistry, baseContributions, renderers, servicesFor} = await conversationParts();
                    const {default: WritingCompanion} = await import("./components/WritingCompanion.vue");
                    const {services} = servicesFor(() => hostAt("view"));
                    return defineComponent({
                        name: "AgentWritingCompanion",
                        props: {
                            mode: {type: String as PropType<CompanionMode>, required: true},
                            position: {type: Object as PropType<CompanionPosition | null>, default: null},
                            size: {type: Object as PropType<CompanionSize | null>, default: null},
                            anchor: {type: Object as PropType<CompanionAnchor | null>, default: null},
                            dockable: {type: Boolean, default: true},
                            topInset: {type: Number, default: 0},
                            bottomInset: {type: Number, default: 0},
                            orbLeftInset: {type: Number, default: 0},
                            orbRightInset: {type: Number, default: 0},
                            orbTopInset: {type: Number, default: undefined},
                            active: {type: Boolean, default: true},
                        },
                        emits: ["expand", "update:mode", "update:position", "update:size", "update:dockedWidth"],
                        setup(props, {emit}) {
                            const registry = positionRegistry(createAgentViewRegistry, baseContributions);
                            showPosition("view");
                            const handleRef = composerRef("view");
                            // 外壳切景后用 v-show 停放搭子不销毁实例：停放时撤回 companionMounted 与可见态，避免与消息视图同时挂两份 view 对话或压死顶栏等待点。
                            let counted = false;
                            const syncMounted = (active: boolean): void => {
                                if (active === counted) return;
                                counted = active;
                                companionMounted.value += active ? 1 : -1;
                            };
                            const stopCompanionActive = watch(() => props.active, syncMounted, {immediate: true});
                            const companionHandle = companionVisibility.attach(props.active && props.mode !== "collapsed");
                            const stopCompanionVisible = watch(() => props.active && props.mode !== "collapsed", (open) => {
                                companionHandle.set(open);
                            }, {immediate: true});
                            onBeforeUnmount(() => {
                                stopCompanionActive();
                                stopCompanionVisible();
                                companionHandle.detach();
                                syncMounted(false);
                            });
                            return () => {
                                if (!props.active) return h("div");
                                const host = hostAt("view");
                                // 写作景浮窗保持已通过的“聊天 | 委托单”单层合并头，不追加第三格挤占 400px 窄头。
                                return focusable("view", h(WritingCompanion, {
                                    conversation: {...conversationProps("view", host, registry.value, services.value, renderers), botFiles: null, subchat: null},
                                    host,
                                    opener: messagesOpener(),
                                    providers: providers.value,
                                    externalUnread: (id: string) => conversations.sessionUnread(id),
                                    hasModel: hasModel.value,
                                    modelConnect,
                                    reveal: revealMessages,
                                    report,
                                    notify: (message: string) => void notifications.notify({tone: "warning", message}),
                                    mode: props.mode,
                                    position: props.position,
                                    size: props.size,
                                    anchor: props.anchor,
                                    dockable: props.dockable,
                                    topInset: props.topInset,
                                    bottomInset: props.bottomInset,
                                    orbLeftInset: props.orbLeftInset,
                                    orbRightInset: props.orbRightInset,
                                    orbTopInset: props.orbTopInset,
                                    onExpand: () => emit("expand"),
                                    "onUpdate:mode": (mode: CompanionMode) => emit("update:mode", mode),
                                    "onUpdate:position": (position: CompanionPosition) => emit("update:position", position),
                                    "onUpdate:size": (size: CompanionSize) => emit("update:size", size),
                                    "onUpdate:dockedWidth": (width: number) => emit("update:dockedWidth", width),
                                    ref: handleRef,
                                }));
                            };
                        },
                    });
                },
            };

            /** 右栏顶头里这一格写谁。标题单独一层：正文流式输出时 `ctx` 每帧换，名字不变就不带着顶头重算。 */
            const viewSessionTitle = computed((): string | null => {
                void hostsChanged.value;
                return hosts.get("view")?.ctx.value.session?.title ?? null;
            });
            const face = computed(() => {
                void hostsChanged.value;
                return conversationFace(providers.value, hosts.get("view")?.rootOwner.value ?? null, viewSessionTitle.value, activity.items.value);
            });
            // 浮成只有它一个标签的窗时自绘整个头（workbench/views.md 输出 19 的“自绘头”）；把 bot、最近会话与完整列表借给右轨（输出 21，conversation.md 输出 57）。
            const view: ViewImplementation & ViewEntryOptIn & ViewHeadOptIn & ViewOwnHeadOptIn & ViewRailOptIn & ViewSurfaceOptIn = {
                load: () => conversationComponent("view"),
                [VIEW_HEAD]: "start",
                [VIEW_SURFACE]: "paper",
                [VIEW_OWN_HEAD]: {band: MESSAGES_HEAD_BAND},
                [VIEW_RAIL]: MESSAGES_RAIL_BOUNDS,
                [VIEW_ENTRY]: () => face.value ?? {},
                badge: () => (unreadTotal.value > 0 ? unreadTotal.value : null),
            };
            const page: EditorPageImplementation = {load: () => conversationComponent("page")};

            // “会话”容器的两个视图（conversation.md 输出 82）：画的都是消息视图那个宿主，选哪一场都回到消息视图。
            const botSessionsView: ViewImplementation & ViewHeadOptIn & ViewSurfaceOptIn = {[VIEW_HEAD]: "end", [VIEW_SURFACE]: "paper", load: async () => {
                const {default: BotSessionsHost} = await import("./BotSessionsHost.vue");
                return defineComponent({
                    name: "AgentBotSessionsPosition",
                    inheritAttrs: false,
                    props: {context: {type: Object, required: true}},
                    setup(props) {
                        onMounted(ensureStarted);
                        return () => h(BotSessionsHost, {
                            context: props.context as ViewContext,
                            host: hostAt("view"),
                            opener: messagesOpener(),
                            now: list.now.value,
                            providers: providers.value,
                            externalUnread: conversations.sessionUnread,
                            hostOf: hostedBy,
                            statusOf: contactStatus,
                            trees: chatTrees,
                            treesHost: chatTreesHost,
                            highlight: botWorkHighlight,
                            opening: () => {
                                const host = hostAt("view");
                                delegatesAt("view", host).hide();
                                botFilesAt("view", host)?.hide();
                            },
                            opened: (settled: Promise<unknown>) => openedFromGroups(null, settled),
                            notify: (message: string) => void notifications.notify({tone: "warning", message}),
                        });
                    },
                });
            }};
            const sessionGroupsView: ViewImplementation & ViewHeadOptIn & ViewSurfaceOptIn = {[VIEW_HEAD]: "end", [VIEW_SURFACE]: "paper", load: async () => {
                const {default: SessionGroupsHost} = await import("./SessionGroupsHost.vue");
                return defineComponent({
                    name: "AgentSessionGroupsPosition",
                    inheritAttrs: false,
                    props: {context: {type: Object, required: true}},
                    setup(props) {
                        return () => h(SessionGroupsHost, {context: props.context as ViewContext, host: hostAt("view"), list, pickProfile, searchRequest: groupsSearch, opened: (created: {readonly from: string | null} | null) => openedFromGroups(created)});
                    },
                });
            }};

            // “模型请求”页：状态在插件作用域里一份（命令先写它、再打开页面），页面挂载时借用。
            let requestsStore: RequestsPage | null = null;
            const requestsOf = (): RequestsPage => (requestsStore ??= new RequestsPage(useRequests(context), report));
            const copy = (text: string): void => {
                void browser.navigator?.clipboard?.writeText(text).catch((error: unknown) => report("copy-failed", `could not copy to the clipboard: ${error instanceof Error ? error.message : String(error)}`));
            };
            const requestsPage: EditorPageImplementation = {
                load: async () => {
                    const {AgentRequestTrace} = await import("@notnotype/nb-agent-ui/vue");
                    const store = requestsOf();
                    const onAction = (action: RequestTraceAction): void => {
                        switch (action.type) {
                            case "request.select": store.select(action.id); return;
                            case "request.more": void store.more(); return;
                            case "request.refresh": void store.refresh(); return;
                            case "request.retry-detail": store.reload(); return;
                            case "request.load-content": void store.loadContent(action.hash); return;
                            case "request.load-payload": void store.loadPayload(action.id); return;
                            case "request.compare-base": void store.compareWith(action.id); return;
                            case "request.search-more": void store.searchMore(); return;
                            case "request.clear": void store.clear(action.scope); return;
                            case "request.list-at-top": store.setAtTop(action.atTop); return;
                            case "request.open-session": void commands.execute(FOCUS_SESSION_COMMAND, {sessionId: action.session}); return;
                            case "request.open-settings": void commands.execute(OPEN_SETTINGS_COMMAND, {section: REQUESTS_SECTION}); return;
                            case "request.copy": {
                                const detail = store.detail.value;
                                const payload = store.payload.value;
                                if (action.what === "payload" && payload.state === "ready") copy(payload.text);
                                else if (action.what === "request" && detail.state === "ready" && detail.value.id === action.id) copy(JSON.stringify(detail.value, null, 2));
                                return;
                            }
                        }
                    };
                    return defineComponent({
                        name: "AgentRequestsPage",
                        inheritAttrs: false,
                        setup() {
                            const now = shallowRef(clock.now());
                            const enabled = shallowRef(settings.get(agentSettings.settings.requestTrace));
                            let cancelTick = (): void => undefined;
                            let stopSettings = (): void => undefined;
                            let giveBack = (): void => undefined;
                            // 进行中的请求写已经等了多久：有进行中的（列表里的或选中的详情）才每秒重画一次。没有时也每 30 秒走一次，
                            // 时间筛选（最近一小时、今天）按它算起点，页面开着很久之后选也不会差太多。
                            const tick = (): void => {
                                const detail = store.detail.value;
                                const running = store.rows.value.some((row) => row.status === "running") || (detail.state === "ready" && detail.value.status === "running");
                                const time = clock.now();
                                if (running || time - now.value >= 30_000) now.value = time;
                                cancelTick = clock.schedule(tick, 1000);
                            };
                            onMounted(() => {
                                giveBack = store.borrow();
                                tick();
                                stopSettings = settings.onDidChange(() => {
                                    enabled.value = settings.get(agentSettings.settings.requestTrace);
                                });
                            });
                            onBeforeUnmount(() => {
                                giveBack();
                                cancelTick();
                                stopSettings();
                            });
                            return () => h(AgentRequestTrace, {
                                rows: store.rows.value,
                                list: store.list.value,
                                totals: store.totals.value,
                                facets: store.facets.value,
                                query: store.query.value,
                                pending: store.pending.value,
                                selected: store.selected.value,
                                detail: store.detail.value,
                                contents: store.contents.value,
                                payload: store.payload.value,
                                compare: store.compare.value,
                                search: store.search.value,
                                searchState: store.searchState.value,
                                hits: store.hits.value,
                                usage: store.usage.value,
                                "onUpdate:search": (text: string) => store.setSearch(text),
                                enabled: enabled.value,
                                now: now.value,
                                locale: displayLocale(settings) === "en-US" ? "en-US" : "zh-CN",
                                "onUpdate:query": (query: RequestTraceQuery) => store.setQuery(query),
                                onAction,
                            });
                        },
                    });
                },
            };
            /** 把活的对话位置带到前面：优先最近用过的，其次打开默认右栏。 */
            /** 揭示上次用的位置；视图或页面揭示不了时交回那次命令的失败（conversation.md 输出 53）。 */
            const reveal = async (): Promise<CommandResult<SessionHost>> => {
                ensureStarted();
                const shown = lastPosition === "page" ? await commands.execute(OPEN_PAGE_COMMAND, {id: CONVERSATION_PAGE}) : await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                return shown.ok ? {ok: true, value: hostAt(lastPosition === "page" ? "page" : "view")} : shown;
            };
            const done = {ok: true, value: null} as const;
            /** 在消息视图里新开一场、选好这家的模型。这家用不了、在设置里关着时照样开好，下一步写在输入框上方的纸签里。 */
            const talkWith = async (engine: ExternalRuntime): Promise<CommandResult<null>> => {
                ensureStarted();
                messagesOpener().cancel();
                const started = await hostAt("view").startWith(externalModelKey(engine, null));
                const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                if (!shown.ok) return shown;
                if (!started) return {ok: false, code: "execution-error", reason: agentText("externalChats.noSession")};
                viewFocus.request();
                // 关着的不去问它：问就会启动它的进程。
                if (settings.get(engine === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled)) externalStatuses[engine].ensure();
                return done;
            };
            const commandImplementations: Record<string, CommandImplementation> = {
                [OPEN_CODEX_COMMAND]: {run: () => talkWith("codex")},
                [OPEN_ANTIGRAVITY_COMMAND]: {run: () => talkWith("antigravity")},
                [ENABLE_EXTERNAL_CALLS_COMMAND]: {run: async () => {
                    const written = await settings.update(agentSettings.settings.externalCalls, true);
                    return written.ok ? done : {ok: false, code: "execution-error", reason: settingsFailureText(written.code, text), detail: written.detail};
                }},
                // 没有打开作品时去设置的服务商页（conversation.md 输出 79）；消息视图里没开着会话时与第一屏的按钮相同，接好后接着开对话与教学。
                [CONNECT_MODEL_COMMAND]: {run: async () => {
                    if (project === null) {
                        openModelSettings();
                        return done;
                    }
                    const origin: ConnectOrigin = hostAt("view").sessionId.value === null ? "door" : "notice";
                    modelConnect.open("view", origin);
                    ensureStarted();
                    const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                    return shown.ok ? done : shown;
                }},
                [LEARN_AGENT_COMMAND]: {run: async () => {
                    ensureStarted();
                    const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                    if (!shown.ok) return shown;
                    openFirstContact();
                    await startLesson();
                    return done;
                }},
                [OPEN_COMMAND]: {run: async () => {
                    const revealed = await reveal();
                    return revealed.ok ? done : revealed;
                }},
                // 揭示“会话”容器，打开“普通会话”的搜索框（conversation.md 输出 57、82）。
                [SEARCH_SESSIONS_COMMAND]: {run: async () => {
                    ensureStarted();
                    const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: SESSION_GROUPS_VIEW});
                    if (!shown.ok) return shown;
                    groupsSearch.value += 1;
                    return done;
                }},
                [OPEN_IN_EDITOR_COMMAND]: {run: async () => {
                    ensureStarted();
                    lastPosition = "page";
                    await commands.execute(OPEN_PAGE_COMMAND, {id: CONVERSATION_PAGE});
                    return done;
                }},
                [NEW_SESSION_COMMAND]: {run: async () => {
                    const revealed = await reveal();
                    if (!revealed.ok) return revealed;
                    const profile = await pickProfile();
                    if (profile !== null) await revealed.value.create(profile ?? MAIN_PROFILE);
                    return done;
                }},
                [OPEN_REQUESTS_COMMAND]: {run: async (args) => {
                    await requestsOf().open((args as {sessionId?: string; request?: number; task?: string} | undefined) ?? {});
                    await commands.execute(OPEN_PAGE_COMMAND, {id: REQUESTS_PAGE});
                    return done;
                }},
                // 插进当前对话的输入框并给它焦点；没有画着的对话时先揭示消息视图，挂上后插（conversation.md）。
                [REFERENCE_FILES_COMMAND]: {run: async (args) => {
                    const {addresses, text: message} = args as {readonly addresses: ReadonlyArray<string>; readonly text?: string};
                    const text = `${referenceText(addresses)}${message ?? ""}`;
                    const position = conversationFocus.current.value;
                    if (position === null || composerAt(position) === undefined) {
                        pendingReference = text;
                        if (!(await revealMessages())) {
                            pendingReference = null;
                            void notifications.notify({tone: "warning", message: agentText("reference.unavailable")});
                            return {ok: false, code: "execution-error", reason: agentText("reference.unavailable")};
                        }
                        const shown = composerAt("view");
                        if (shown !== undefined) insertPending(shown);
                        return done;
                    }
                    // 当前对话可能在收起的右栏或后面的标签里：先带到前面。带到前面时可能换了实例，之后再取。
                    if (position === "view") await revealMessages();
                    else if (position === "page") await commands.execute(OPEN_PAGE_COMMAND, {id: CONVERSATION_PAGE});
                    return insertAt(composerAt(position), position, text);
                }},
                [FOCUS_WAITING_BOT_COMMAND]: {run: async () => {
                    const target = waitingOtherBot.value;
                    if (target === null) return commands.execute(FOCUS_SESSION_COMMAND, {});
                    ensureStarted();
                    const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                    if (!shown.ok) return shown;
                    let sessionId = target.sessionId;
                    if (sessionId === null) {
                        const provider = providers.value.find((entry) => entry.plugin === target.plugin)?.provider;
                        if (provider !== undefined) sessionId = await resolveWaitingChatSession(provider, target.contactId, () => activity.items.value);
                    }
                    if (sessionId !== null) await messagesOpener().openSession(sessionId);
                    else await messagesOpener().openContact(target.key);
                    return done;
                }},
                [FOCUS_SESSION_COMMAND]: {run: async (args) => {
                    const sessionId = (args as {sessionId?: string} | undefined)?.sessionId ?? activity.target.value ?? unreadSession();
                    if (sessionId !== null && isChatId(sessionId)) {
                        // 只是读一次列表，不启动引擎。
                        if (!externalChats.items.value.some((chat) => chat.id === sessionId)) await externalChats.refresh();
                        const chat = externalChats.items.value.find((item) => item.id === sessionId);
                        if (chat === undefined) return {ok: false, code: "execution-error", reason: agentText("conversation.openFailed", {code: "not-found"})};
                        if (chat.caller !== undefined) return commands.execute(FOCUS_SESSION_COMMAND, {sessionId: chat.caller});
                        ensureStarted();
                        const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                        if (!shown.ok) return shown;
                        await messagesOpener().openSession(sessionId);
                        return done;
                    }
                    // 打开之前就能确定打不开的，交回失败（后台任务清单的“打开”据此提示）。每次都读：归属记过了不等于会话头此刻还读得出来。
                    // 读到的会话头顺手记进归属表，下面判归属不再读一次；别的读失败（例如暂时打不开）照常去打开，读快照的失败画在视图里
                    // （conversation.md 输出 53）。
                    if (sessionId !== null) {
                        const header = await remote.header({sessionId});
                        if (!header.ok && UNOPENABLE.has(header.code)) return {ok: false, code: "execution-error", reason: agentText("conversation.openFailed", {code: header.code})};
                        if (header.ok) ownerTable.set(sessionId, header.value.owner ?? null);
                    }
                    // 会话树的根有归属（bot 的主对话本身或它的子会话）：打开到消息视图，不去编辑区页面（conversation.md 输出 53）。
                    if (sessionId !== null && await ownedTree(sessionId)) {
                        ensureStarted();
                        const shown = await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                        if (!shown.ok) return shown;
                        // 经联系人的打开流程：是主对话、联系人不能用时盖原因，不订阅（输出 53 的“按会话 id 进主对话的入口”）；子会话照常打开。
                        await messagesOpener().openSession(sessionId);
                        return done;
                    }
                    const revealed = await reveal();
                    if (!revealed.ok) return revealed;
                    if (sessionId !== null) await revealed.value.open(sessionId);
                    return done;
                }},
            };

            /**
             * 状态栏的 Agent 活动条目：在跑、等你处理，没有这两样时写 bot 的新消息（t15 决定 7：右栏收起时角标看不到，这里补上），点了打开那个
             * bot。等你处理优先。
             */
            const item: ItemImplementation = {
                text: () => {
                    const running = activity.running.value;
                    const waiting = activity.waiting.value;
                    if (running > 0 && waiting > 0) return agentText("conversation.activity.both", {running, waiting});
                    if (waiting > 0) return agentText("conversation.activity.waiting", {waiting});
                    if (running === 0 && unreadTotal.value > 0) return agentText("conversation.activity.unread", {count: unreadTotal.value});
                    return agentText("conversation.activity.running", {running});
                },
                state: () => (activity.waiting.value > 0 ? "warning" : "normal"),
            };
            /** 别处嵌的审批模式控件（conversation.md 输出 67）：第一次要时才加载组件，之后交回同一个。 */
            let approvalControl: Component | null = null;
            const approvalModeControl: ApprovalModeControl = {
                async load() {
                    if (approvalControl !== null) return approvalControl;
                    const [{approvalModeControlHost}, {default: component}] = await Promise.all([import("./approval-mode-control"), import("./components/ApprovalModeControl.vue")]);
                    approvalControl = approvalModeControlHost(component, {remote, text, newId: () => crypto.randomUUID(), diagnose: (code, message) => report(code, message)});
                    return approvalControl;
                },
            };
            /** 跑一条命令，失败时提示用户：给拿不到命令结果的地方用（资源管理器的会话视图、消息视图的“⋯”）。 */
            const runOrWarn = (command: string, args: object): void => {
                void commands.execute(command, args).then((result) => {
                    if (!result.ok) void notifications.notify({tone: "warning", message: result.reason});
                });
            };
            /** 此刻在屏幕上可见的 Bot 联系人键集合；用于区分“当前正在看的 Bot”与“别的 Bot”（conversation.md 边界与兼容）。 */
            const visibleBotKeys = computed<ReadonlySet<string>>(() => {
                void hostsChanged.value;
                return collectVisibleBotKeys({
                    viewVisible: viewVisibility.visible.value,
                    companionMounted: companionMounted.value,
                    companionVisible: companionVisibility.visible.value,
                    viewRootOwner: hosts.get("view")?.rootOwner.value,
                    pageVisible: pageVisibility.visible.value,
                    pageRootOwner: hosts.get("page")?.rootOwner.value,
                    deskVisible: deskVisibility.visible.value,
                    deskRootOwner: hosts.get("desk")?.rootOwner.value,
                });
            });

            /** 第一个正在等你处理、且此刻不在屏幕上的 Bot（按联系人顺序），顶栏状态点据此点亮并点击切换。 */
            const waitingOtherBot = computed(() => selectWaitingOtherBot(providers.value, activity.items.value, visibleBotKeys.value));

            const externalQuotaState = createExternalQuotaBrowserState({
                runtimes: externalChats.runtimes,
                isEnabled: (engine) => settings.get(engine === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled),
                preferredRuntime: () => {
                    void hostsChanged.value;
                    return focusedHost.value?.external.runtime.value ?? null;
                },
                now: () => clock.now(),
                formatTime: formatMoment,
                text,
                onSettingsChanged: (listener) => settings.onDidChange(listener),
                openSettings: () => openSettings({section: EXTERNAL_USAGE_SECTION, layer: "user"}),
                signal: context.signal,
            });
            if (quotaSlot !== null) {
                context.onStop(quotaSlot.attach(externalQuotaState));
            }
            /** 用量页“能换谁”：关掉设置，回到消息视图，开着的对话就地换用选的那个模型。 */
            const useModelNow = (key: string): void => {
                void (async () => {
                    const closed = await commands.execute(TOGGLE_SETTINGS_COMMAND, {});
                    if (!closed.ok) return;
                    ensureStarted();
                    await commands.execute(OPEN_VIEW_COMMAND, {viewId: CONVERSATION_VIEW});
                    const host = hostAt("view");
                    // 还没恢复上次的会话就换，会当成新对话换掉、随后又被恢复的那一场盖过去。
                    if (host.sessionId.value === null) await host.restore();
                    await host.chooseOrStart(key);
                })().catch((error: unknown) => report("use-model-now-failed", String(error)));
            };
            const buildStandbyCandidates = (): readonly StandbyCandidate[] => {
                const items: StandbyCandidate[] = [];
                const snapshot = modelsSnapshot.value;
                if (snapshot !== null) {
                    const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider] as const));
                    for (const row of profileRows.value) {
                        if (items.length >= 3) break;
                        const provider = providersById.get(row.provider);
                        const iconId = provider === undefined
                            ? null
                            : provider.icon === null
                                ? provider.template
                                : provider.icon.kind === "builtin"
                                    ? provider.icon.key
                                    : null;
                        items.push({
                            key: `${row.provider}/${row.id}`,
                            iconId,
                            name: row.name,
                            originText: text.t(agentText("externalUsage.standby.builtinOrigin", {provider: provider?.name ?? row.provider})),
                            actionLabel: text.t(agentText("externalUsage.standby.useNow")),
                            onPick: () => useModelNow(`${row.provider}/${row.id}`),
                        });
                    }
                }
                for (const engine of ["codex", "antigravity"] as const) {
                    const enabled = settings.get(engine === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled);
                    const overview = externalChats.runtimes[engine].overview.value;
                    const maxPct = maxUsedPercentOf(overview);
                    if (!enabled || overview === null || overview.failure !== null || overview.account === null) continue;
                    if (maxPct !== null && maxPct >= 80) continue;
                    items.push({
                        key: `external:${engine}`,
                        iconId: engine === "antigravity" ? "google-antigravity" : "openai-codex",
                        name: EXTERNAL_RUNTIME_META[engine].name,
                        originText: text.t(agentText("externalUsage.standby.externalOrigin")),
                        actionLabel: text.t(agentText("externalUsage.standby.useNow")),
                        onPick: () => useModelNow(externalModelKey(engine, null)),
                    });
                }
                return items.slice(0, 4);
            };

            const published = bindingsOf(agentState, {
                active: activity.active,
                attention: computed(() => activity.active.value || unreadTotal.value > 0),
                focusedSession: computed(() => openSessions.value.find((session) => session.current)?.sessionId ?? ""),
                focusedProfile: computed(() => (focusedHost.value?.sessionId.value == null ? "" : (focusedHost.value.sessionProfile() ?? ""))),
                needsModel: computed(() => hasModel.value === false),
                canLearn: computed(() => project !== null && hasBuiltinModel.value === true),
                otherBotWaiting: computed(() => waitingOtherBot.value !== null),
            });
            return {
                services: [provideService(stickerAllowlistUsageKey, {
                    profilesUsing: async (packId) => {
                        const listed = await remote.profiles({});
                        return listed.ok ? profilesUsingSticker(listed.value.map((entry) => shownProfile(entry, text.t)), settings.get(agentSettings.settings.profileSettings), packId) : null;
                    },
                }), provideService(approvalModeControlKey, approvalModeControl)],
                receivers: {[STATUS_ITEMS_POINT]: statusItems.receiver(), [TOOL_CARDS_POINT]: toolCards.receiver(), [SESSION_OWNERS_POINT]: ownersReceiver},
                contributions: {
                    [WORKBENCH_VIEWS_POINT]: {[CONVERSATION_VIEW]: view, [BOT_SESSIONS_VIEW]: botSessionsView, [SESSION_GROUPS_VIEW]: sessionGroupsView},
                    [EDITOR_PAGES_POINT]: {[CONVERSATION_PAGE]: page, [REQUESTS_PAGE]: requestsPage},
                    [PROJECTS_DESK_POINT]: {[DESK_CONTRIBUTION]: desk},
                    [WORKBENCH_COMPANIONS_POINT]: {[COMPANION_CONTRIBUTION]: companion},
                    [EXPLORER_CONVERSATION_SOURCE_POINT]: {[CONVERSATIONS_CONTRIBUTION]: explorerConversations({
                        remote,
                        project,
                        open: () => explorerOpenSessions.value,
                        focus: (sessionId) => runOrWarn(FOCUS_SESSION_COMMAND, {sessionId}),
                        create: () => runOrWarn(NEW_SESSION_COMMAND, {}),
                        report,
                    })},
                    [WORKBENCH_STATUSBAR_ITEMS_POINT]: {[ACTIVITY_ITEM]: item},
                    [WORKBENCH_OVERLAYS_POINT]: {[EXTERNAL_APPROVALS_OVERLAY]: externalApprovalsOverlay(externalApprovals, (message) => report("external-approvals-failed", message))},
                    [COMMANDS_POINT]: commandImplementations,
                    [EXPLORER_CONTEXT_POINT]: menuImplementations(REFERENCE_MENU_ITEMS),
                    [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(HELP_MENU_ITEMS),
                    [PUBLIC_STATE_POINT]: Object.fromEntries(published.bindings),
                    [SETTINGS_PAGES_POINT]: {[PROFILES_SECTION]: settingsPage(async () => profilesPage((await import("./components/ProfileSettingsPage.vue")).default, {
                        settings,
                        remote,
                        pluginNames: async () => {
                            const listed = await context.remote.use(pluginsRegistryContract).list({});
                            if (!listed.ok) {
                                report("plugin-names-failed", listed.code);
                                return new Map();
                            }
                            // 内置插件与没写显示名的第三方插件是 null（不是 undefined）：不进表，按内置名或 id 显示（`profile-page.ts` 的 `pluginName`）。
                            return new Map(listed.value.plugins.flatMap((plugin) => (plugin.displayName === null ? [] : [[plugin.id, plugin.displayName] as const])));
                        },
                        models: {snapshot: modelsSnapshot, failed: modelsFailed, ensure: ensureModels, rows: profileRows, lookup: profileLookup, want: (references) => {
                            pageReferences = references;
                            wantReferences();
                        }},
                        writers: profileWriters,
                        text,
                        openFile,
                        report,
                        skills,
                        stickerPacks,
                    })), [STATUS_LINE_SECTION]: settingsPage(async () => statusLinePage((await import("./components/StatusLinePage.vue")).default, {settings, items: statusItems, writer: statusLineWriter, text})), [SKILLS_SECTION]: settingsPage(async () => {
                        const [{skillsPage}, {default: page}] = await Promise.all([import("./skills-page"), import("./components/SkillsSettingsPage.vue")]);
                        return skillsPage(page, {skills, remote, openFile, notify: (input) => void notifications.notify(input), report});
                    }), [EXTERNAL_USAGE_SECTION]: settingsPage(() => {
                        ensureModels();
                        return import("./components/ExternalUsagePage.vue");
                    }, () => ({settings, codex: externalChats.codex, antigravity: externalChats.antigravity, formatTime: formatMoment, now: () => clock.now(), standbyCandidates: buildStandbyCandidates()})), [CODEX_SECTION]: settingsPage(() => import("./components/CodexPage.vue"), () => ({runtime: "codex", settings, codex: externalChats.codex, picks: modelPicks, formatTime: formatMoment, onGuide: () => openLink(GUIDE_URL)})), [ANTIGRAVITY_SECTION]: settingsPage(() => import("./components/CodexPage.vue"), () => ({runtime: "antigravity", settings, codex: externalChats.antigravity, picks: modelPicks, formatTime: formatMoment, onGuide: () => openLink(ANTIGRAVITY_GUIDE_URL)})), [EXTERNAL_SECTION]: settingsPage(() => import("./components/ExternalAccessPage.vue"), () => ({settings, desktopSettings, showTerminalCommand: desktopFacts.value?.terminalCommand === true})), [REQUESTS_SECTION]: settingsPage(() => import("./components/RequestTracePage.vue"), () => ({
                        settings,
                        // 设置窗口盖着编辑区，先关掉它，再打开那一页。
                        onOpen: () => void commands.execute(TOGGLE_SETTINGS_COMMAND, {}).then((closed) => (closed.ok ? commands.execute(OPEN_REQUESTS_COMMAND, {}) : closed)),
                    }))},
                },
            };
        },
    })],
};
