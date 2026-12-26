/**
 * `nbook.bots` 的浏览器入口（docs/specs/bots/view.md）：给 `nbook.agent` 的消息视图当归属插件（`agent.sessionOwners`，agent/conversation.md
 * 输出 53）。bot 一页的联系人、打开主对话、记“看到”都经这里；聊天本身是消息视图里的同一个聊天区，档位按会话的归属定。
 *
 * 浏览器入口不接收预设：预设只在服务端核对与使用。缺省预设是描述的顶层贡献，每个运行位置都登记，所以这里同样声明贡献点。
 */

import {computed} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {agentSessionsContract, approvalModeControlKey, PROFILES_SECTION, SESSION_OWNERS_POINT, shownProfile} from "nbook/plugins/agent/shared/contracts";
import type {OwnerChat, OwnerContactsState, SessionOwnerProvider} from "nbook/plugins/agent/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND, SETTINGS_PAGES_POINT} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationInput} from "nbook/plugins/workbench/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {settingsPage} from "nbook/ui/settings/settings-page";
import {boundText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {windowProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {avatarUrl, botsContract, MAIN_CHAT, mainSessionId, presetsPoint} from "../shared/contracts";
import type {ChatItem} from "../shared/contracts";
import type zhCN from "../locales/zh-CN.json";
import {BOTS_TEXT_NAMESPACE, botsText} from "../shared/text";
import {botReminders} from "./reminders";
import {createAvatarHttp} from "./avatar-http";
import {botFolderAddress, createBotMemoryActions, memoriesAddress, personaAddress} from "./memory-actions";
import type {BotMemoryActions} from "./memory-actions";
import type {CreateResult, PresetsResult, ProfileOption, RemoveResult, RenameOutcome, SetProfileOutcome} from "./settings-page";
import {createBotsStore} from "./store";
import type {BotsStore} from "./store";
import {createSideChats} from "./side-chats";
import type {SideChats} from "./side-chats";
import {chatFailureText, chatUnavailableText, unavailableText} from "./unavailable-text";

const OWNER_CONTRIBUTION = "nbook.bots.main";

/** 设置窗口“Bot”页的第一个分区（bots.md 输出 14），只有用户层。 */
export const BOTS_SECTION = "nbook.bots";
export const BOTS_PAGE: WrittenSettingsPageDeclaration = {
    title: botsText("settingsPages.bots.title"),
    icon: "i-lucide-bot",
    category: "ai",
    place: "bots",
    order: 10,
    layers: ["user"],
    ownHeadings: true,
    description: botsText("settingsPages.bots.description"),
    keywords: [botsText("keywords.avatar"), botsText("keywords.name"), botsText("keywords.persona"), botsText("keywords.memory"), botsText("keywords.role"), botsText("keywords.approval")],
};

/** 名单里的一场聊天。整个 bot 不能用的原因写在联系人上，这里只写这一场自己的（chats.md 输出 9）。 */
const ownerChat = (item: ChatItem, t: BoundText<typeof zhCN>): OwnerChat => ({
    id: item.chatId,
    sessionId: item.sessionId,
    main: item.chatId === MAIN_CHAT,
    title: item.title,
    unread: item.unread,
    at: item.last?.at ?? item.createdAt,
    activity: item.activity !== "idle" ? item.activity : item.dispatched.waiting > 0 ? "waiting" : item.dispatched.running > 0 ? "running" : "idle",
    unavailable: item.unavailable?.code === "record-invalid" || item.unavailable?.code === "unsupported-backend" ? chatUnavailableText(item.unavailable.code, t) : null,
});

/**
 * 交给消息视图的归属插件实现（view.md 输出 2–7）。联系人是 bot 列表的计算值：`botsChanged` 推来新名字或新的头像版本时，读联系人的各处
 * （联系人行、窄版头像列、bot 档的面板头、书房的看板娘）都从这一份取，跟着换，不用重开主对话。头像地址带头像版本，换了头像地址就变。
 * 主对话的持有状态是 `unavailable` 时联系人带原因文字（`t` 按当前语言写，换语言跟着换）；`ensureMain` 得 `bot-unavailable` 时 `open`
 * 的失败同样带原因，聊天区据此按“不能用”处理。
 *
 * 置顶（view.md 输出 8）直接调远程、不经 `store`：不先改本地，`pinnedAt` 等 `botsChanged` 推来再变。
 *
 * 联系人说的都是主聊天；会话 id 不是主聊天的那几个口子走副聊天的一份（`side`，chats.md 输出 5、6）。
 *
 * 名单的加号（view.md 输出 10）：`presets` 列此刻的预设，`create` 用预设的显示名建 bot（取最近一次列出的名字；没列过时先列一次）。
 * 建好后远程已推出新列表，联系人随 `store` 到，调用方等它出现再打开。
 */
export function createOwnerProvider(store: BotsStore, side: SideChats, t: BoundText<typeof zhCN>, bots: Pick<RemoteClient<typeof botsContract>, "setPinned" | "presets" | "create">): SessionOwnerProvider {
    let listed = new Map<string, string>();
    const listPresets = async (): Promise<{ok: true; items: {id: string; name: string}[]} | {ok: false; code: string}> => {
        const result = await bots.presets({});
        if (!result.ok) return {ok: false, code: result.code};
        listed = new Map(result.value.map((preset) => [preset.id, preset.name]));
        return {ok: true, items: result.value.map(({id, name}) => ({id, name}))};
    };
    return {
        contacts: computed(() => store.items.value.map((item) => ({
            id: item.id,
            name: item.name,
            avatar: avatarUrl(item.id, item.avatar.version),
            unread: item.unread,
            seenSeq: item.unread === null ? null : item.seenSeq,
            last: item.last,
            // 主对话的 id 是定的；还没建（`none`）时没有会话可开、没有活动可对。
            sessionId: item.main.state === "none" ? null : mainSessionId(item.id),
            unavailable: item.main.state === "unavailable" ? unavailableText(item.main, t) : null,
            pinnedAt: item.pinnedAt,
            chats: {unreadOthers: item.chats.unreadOthers, waiting: item.chats.waiting + item.chats.dispatched.waiting, running: item.chats.dispatched.running},
        }))),
        state: computed((): OwnerContactsState => store.listState.value),
        // 每场聊天按自己取快照时的人设比：列表项里的是主对话的，副聊天的在它自己那一项里。
        reminders: ({ownerId, sessionId}) => {
            const health = sessionId === mainSessionId(ownerId) ? store.items.value.find((candidate) => candidate.id === ownerId)?.health : side.healthOf(ownerId, sessionId);
            return health === undefined || health === null ? [] : botReminders(health, t);
        },
        reload: () => store.reload(),
        open: async (id, sessionId) => {
            if (sessionId !== undefined && sessionId !== mainSessionId(id)) {
                const chat = await side.open(id, sessionId);
                if (chat.ok) return chat;
                const reason = chat.bot !== undefined ? unavailableText(chat.bot, t) : chat.chat !== undefined ? chatUnavailableText(chat.chat, t) : undefined;
                return reason === undefined ? {ok: false, code: chat.code} : {ok: false, code: chat.code, unavailable: reason};
            }
            const opened = await store.ensureMain(id);
            if (opened.ok) return opened;
            return opened.unavailable === undefined ? {ok: false, code: opened.code} : {ok: false, code: opened.code, unavailable: unavailableText(opened.unavailable, t)};
        },
        seen: ({ownerId, sessionId}, seq) => {
            if (sessionId === mainSessionId(ownerId)) store.markSeen(ownerId, seq);
            else side.markSeen(ownerId, sessionId, seq);
        },
        seenOf: ({ownerId, sessionId}) => {
            if (sessionId !== mainSessionId(ownerId)) return side.seenOf(ownerId, sessionId);
            const item = store.items.value.find((candidate) => candidate.id === ownerId);
            return item === undefined || item.unread === null ? null : item.seenSeq;
        },
        setPinned: async (id, pinned) => {
            const result = await bots.setPinned({botId: id, pinned});
            return result.ok ? {ok: true} : {ok: false, code: result.code};
        },
        chats: {
            // 跟着的不停：聊天的清单很小，收起再展开时不用重读。
            follow: (ownerId) => {
                side.follow(ownerId);
                return () => undefined;
            },
            of: (ownerId) => {
                const {state, items} = side.list(ownerId);
                return {state, items: items.map((item) => ownerChat(item, t))};
            },
            reload: (ownerId) => side.reload(ownerId),
            create: async (ownerId) => {
                const created = await side.create(ownerId);
                if (created.ok) return created;
                return {ok: false, code: created.code, message: created.bot !== undefined ? unavailableText(created.bot, t) : chatFailureText("create", created.code, t)};
            },
            remove: async (ownerId, chatId) => {
                const removed = await side.remove(ownerId, chatId);
                return removed.ok ? removed : {ok: false, code: removed.code, message: chatFailureText("remove", removed.code, t)};
            },
        },
        files: (ownerId) => ({persona: personaAddress(ownerId), memory: botFolderAddress(ownerId), memories: memoriesAddress(ownerId)}),
        presets: listPresets,
        create: async (presetId) => {
            if (!listed.has(presetId)) {
                const again = await listPresets();
                if (!again.ok) return again;
            }
            const name = listed.get(presetId);
            if (name === undefined) return {ok: false, code: "unknown-preset"};
            const created = await bots.create({preset: presetId, name});
            return created.ok ? {ok: true, id: created.value.botId} : {ok: false, code: created.code};
        },
    };
}

export const botsBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [presetsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: windowTextKey, required: false}],
        contributions: [
            {capability: SESSION_OWNERS_POINT, id: OWNER_CONTRIBUTION, declaration: {}},
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const report = (code: string, message: string): void => {
                diagnostics.record({level: "warn", event: `bots.${code}`, message, source: {plugin: descriptor.id}});
            };
            // 入口启动即订阅：消息视图没打开时，入口角标与状态栏的未读照样更新。
            const bots = context.remote.use(botsContract);
            const store = createBotsStore({bots, report, signal: context.signal});
            // 不能用的原因按窗口的界面语言写。没有窗口翻译引擎的测试场地里文字引用只显示键名，退回哪种语言都一样，写源语言。
            const port = await windowTextPort(context.services, () => "zh-CN");
            return {contributions: {[SESSION_OWNERS_POINT]: {[OWNER_CONTRIBUTION]: createOwnerProvider(store, createSideChats({bots, report, signal: context.signal}), boundText<typeof zhCN>(port, BOTS_TEXT_NAMESPACE), bots)}}};
        },
    }), defineEntry({
        // 只给设置页用的入口：对 `nbook.agent` 提供的审批模式控件做可选依赖。服务依赖按入口算，上面的入口给 `nbook.agent` 当归属插件，
        // 放在一起会让两个插件的入口互相等。同表情包页的 `page` 入口。
        // 窗口的作品绑定与通知可选：只用来定人设与记忆一组摆不摆、命令失败与删别的 bot 失败时发不发通知，取不到时页面的另两组照常。
        id: "page",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: approvalModeControlKey, required: false}, {key: commandServiceKey, required: false}, {key: windowProjectKey, required: false}, {key: notificationsKey, required: false}, {key: windowTextKey, required: false}],
        contributions: [{capability: SETTINGS_PAGES_POINT, id: BOTS_SECTION, declaration: BOTS_PAGE}],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const report = (code: string, message: string): void => {
                diagnostics.record({level: "warn", event: `bots.${code}`, message, source: {plugin: descriptor.id}});
            };
            const bots = context.remote.use(botsContract);
            const sessions = context.remote.use(agentSessionsContract);
            // 第一次打开页面时才订阅 bot 列表，之后这个入口里共用一份（上面入口的那份属于消息视图，跨入口不共享）。
            let store: BotsStore | null = null;
            const pageStore = (): BotsStore => (store ??= createBotsStore({bots, report, signal: context.signal}));
            const nameProblem = (code: string, detail: unknown) => (code === "invalid-name" ? (detail as {readonly problem?: "empty" | "too-long" | "control"} | undefined)?.problem : undefined);
            const rename = async (botId: string, name: string): Promise<RenameOutcome> => {
                const renamed = await bots.rename({botId, name});
                if (renamed.ok) return {ok: true, name: renamed.value.name};
                const problem = nameProblem(renamed.code, renamed.detail);
                return {ok: false, failure: problem === undefined ? {code: renamed.code} : {code: renamed.code, problem}};
            };
            const presets = async (): Promise<PresetsResult> => {
                const listed = await bots.presets({});
                return listed.ok ? {ok: true, presets: listed.value} : {ok: false, code: listed.code};
            };
            const create = async (preset: string, name: string): Promise<CreateResult> => {
                const created = await bots.create({preset, name});
                if (created.ok) return {ok: true, botId: created.value.botId};
                const problem = nameProblem(created.code, created.detail);
                return {ok: false, failure: problem === undefined ? {code: created.code} : {code: created.code, problem}};
            };
            const remove = async (botId: string): Promise<RemoveResult> => {
                const removed = await bots.remove({botId});
                if (removed.ok) return {ok: true};
                const step = removed.code === "remove-failed" ? (removed.detail as {readonly step?: "abort" | "mark"} | undefined)?.step : undefined;
                return {ok: false, failure: step === undefined ? {code: removed.code} : {code: removed.code, step}};
            };
            // 通知在入口激活时就开始解析，不放在人设与记忆一组的分支里：书房与没绑作品的窗口那里提前交回 null，删别的 bot 失败照样要发通知。
            const notifications = context.services.resolve(notificationsKey).then((resolved) => (resolved.status === "resolved" ? (input: NotificationInput) => void resolved.instance.notify(input) : null));
            const profiles = async (): Promise<readonly ProfileOption[]> => {
                const port = await windowTextPort(context.services, () => "zh-CN");
                const listed = await sessions.profiles({});
                if (!listed.ok) {
                    report("profile-names-failed", `取不到 Profile 列表：${listed.code}`);
                    return [];
                }
                return listed.value.map((profile) => {
                    const {name, description} = shownProfile(profile, port.t);
                    return {key: profile.key, name, description, selectable: profile.hidden !== true && profile.status !== "unavailable"};
                });
            };
            // 入口里共用一份订阅，第一次打开页面时才订阅；断线重连后也当作变了。
            const profileListeners = new Set<() => void>();
            let followingProfiles = false;
            const onProfilesChanged = (listener: () => void): (() => void) => {
                profileListeners.add(listener);
                if (!followingProfiles) {
                    followingProfiles = true;
                    const changed = (): void => {
                        for (const notify of [...profileListeners]) notify();
                    };
                    void sessions.events.profileCatalogChanged.subscribe({}, changed, {onResync: changed}).then((subscribed) => {
                        if (subscribed.ok) return;
                        followingProfiles = false;
                        report("profile-catalog-failed", `订阅岗位目录失败：${subscribed.code}`);
                    });
                }
                return () => void profileListeners.delete(listener);
            };
            const setProfile = async (botId: string, profile: string): Promise<SetProfileOutcome> => {
                const switched = await bots.setProfile({botId, profile});
                return switched.ok ? {ok: true} : {ok: false, failure: {code: switched.code}};
            };
            // 第一次要时才解析：设置页分区不等 `nbook.agent` 的入口激活；解析不到（那个入口起不来）交回 null，页面写“审批模式现在用不了”。
            // `load()` 是按需加载，取不到新块时 reject，同样落到“审批模式现在用不了”（页面模型接住并写诊断）。
            const approvalControl = async () => {
                const control = await context.services.resolve(approvalModeControlKey);
                return control.status === "resolved" ? control.instance.load() : null;
            };
            const openProfile = async (key: string): Promise<void> => {
                const commands = await context.services.resolve(commandServiceKey);
                if (commands.status !== "resolved") {
                    report("open-profile-failed", "命令服务不可用，没有打开 Profile 页");
                    return;
                }
                const opened = await commands.instance.execute(OPEN_SETTINGS_COMMAND, {section: PROFILES_SECTION, focus: key});
                if (!opened.ok) report("open-profile-failed", `打开 Profile 页失败：${opened.code}`);
            };
            // 人设与记忆一组（bots.md 输出 18）只在绑定作品的窗口里有：那里才有编辑器与资源管理器。书房窗口与取不到绑定的窗口交 null。
            const memoryActions = async (): Promise<BotMemoryActions | null> => {
                const project = await context.services.resolve(windowProjectKey);
                if (project.status !== "resolved" || project.instance.project === null) return null;
                const commands = await context.services.resolve(commandServiceKey);
                if (commands.status !== "resolved") {
                    report("memory-unavailable", "命令服务不可用，人设与记忆一组不显示");
                    return null;
                }
                return createBotMemoryActions({
                    execute: (id, args) => commands.instance.execute(id, args, {source: "user"}),
                    notify: await notifications,
                    report,
                });
            };
            return {
                contributions: {
                    [SETTINGS_PAGES_POINT]: {[BOTS_SECTION]: settingsPage(async () => {
                        const [{botsPage}, {default: page}, memory, notify] = await Promise.all([import("./page-host"), import("./components/BotSettingsPage.vue"), memoryActions(), notifications]);
                        return botsPage(page, {store: pageStore(), rename, http: createAvatarHttp((url, init) => fetch(url, init), report), profiles, onProfilesChanged, setProfile, approvalControl, openProfile: (key) => void openProfile(key), report, memory, presets, create, remove, notify});
                    })},
                },
            };
        },
    })],
};
