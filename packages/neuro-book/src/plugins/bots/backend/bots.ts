/**
 * bot 服务（docs/specs/bots/bots.md 输出 4–7 与“时序与寿命”）：启动的后台任务、`list` 与 `ensureMain`。
 *
 * 后台任务由入口在收到自己的缺省预设声明时开始：读记录、收拾上次没做完的、一个 bot 都没有时等缺省预设的文件核对再建、对每个 bot 持有
 * 已有的主对话。读记录与持有不看缺省预设的文件是否可用。`ensureMain` 与 `rename` 等“读记录与建 bot”做完再查 bot，持有那一步各 bot 自己
 * 排队。
 *
 * Profile 目录每变一次（`onProfilesChanged`），对每个 bot 按 `create: false` 重判一次主对话（main-conversation.md 输出 10）：不可用的放掉，
 * 恢复的重新持有。订阅在交出列表（`#markLoaded`）之前：之后到的目录变化都不漏；之前的不用管，后台任务随后对每个 bot 本来就判一次。
 *
 * 头像版本（bots.md 输出 7）：记录读到、建好之后先算出每个 bot 的，再交出列表，`list()` 不会交出没算过的版本；之后只在头像写入完成时
 * （`avatarWritten`）重算那一个 bot。不经头像路由改了文件的，到下次启动才跟上（已知限制）。
 *
 * 新建、删除、换岗位、置顶排成一条写入链（bots.md 输出 25，`#serial`）：前一个交回之后才开始下一个，所以两处同时新建分到不同的 id，删除之后到的
 * 置顶得 `unknown-bot`、不会把删掉的 bot 写回置顶记录。改名不进这条链，走存储的条件保存；链上的任务只增减自己那一个 bot、不拿读回的整份
 * 记录替换 `#bots`，所以不会盖掉同时完成的改名。
 *
 * 副聊天（chats.md，`BotChats`）的新开、收起、删除也排在这条写入链上：删除 bot 之后到的得 `unknown-bot`，之前到的先做完、跟着 bot 一起删。
 * 聊天记录在交出列表之前读完；上次没做完的新开与删除在交出列表之后排进链里补做，不挡列表与主对话。
 *
 * 置顶记录（`PinnedBots`，输出 24）在交出列表的同时开始读：读完之前 `list()` 的 `pinnedAt` 都是 null、`setPinned` 等它，读到置顶时推一次。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";

import {BOTS_PLUGIN, DEFAULT_BOT, DEFAULT_PRESET, MAIN_CHAT, mainSessionId, normalizeBotName} from "../shared/contracts";
import type {BotAvatar, BotHealth, BotItem, BotNameProblem, BotUnavailable, ChatItem} from "../shared/contracts";
import {avatarState} from "./avatar";
import type {AvatarWrites} from "./avatar";
import type {BotChats, CreateChatResult, OpenChatResult, RemoveChatResult, SetFoldedResult} from "./chats";
import {allocateBotId, createBot, entomb, errnoText, markRemoved, placeBot, recoverBots} from "./create";
import type {BotFilesOptions} from "./create";
import {HEALTHY} from "./health";
import {BotsStopping, stopMainRun} from "./main";
import type {EnsureResult, MainConversations} from "./main";
import {retireSession, stopBelow} from "./retire";
import type {PinnedBots} from "./pinned";
import type {PresetTable} from "./presets";
import type {BotRecord, BotStore, ReadBots} from "./store";
import type {SeenResult, UnreadTracker} from "./unread";

export interface BotServiceOptions {
    /** 插件存储打不开时为 null：没有 bot，`ensureMain` 得 `unknown-bot`。 */
    readonly store: BotStore | null;
    /** `<状态根>/bots`。 */
    readonly root: string;
    readonly presets: PresetTable;
    readonly main: MainConversations;
    readonly unread: UnreadTracker;
    /** 几场聊天（chats.md）：改记录的方法只经写入链调。 */
    readonly chats: Pick<BotChats, "load" | "stop" | "idle" | "touch" | "summary" | "items" | "create" | "open" | "setFolded" | "remove" | "removeAll" | "recover" | "unfinished" | "markSeen" | "sessionIds" | "profileSwitched">;
    /** 人设与记忆的状态（memory.md 输出 11）；不给时都是“没有问题”。 */
    readonly health?: {item(botId: string): BotHealth};
    /** 置顶记录（bots.md 输出 24）：后台任务读完 bot 记录后由这里读一次，之后只经写入链写。 */
    readonly pinned: PinnedBots;
    /** 分配新 bot 的 id 时读主对话的会话头（bots.md 输出 22）；删除时停下主对话在跑的一轮（输出 23 的第 3 步）。 */
    readonly agent: Pick<AgentService, "header" | "running" | "session" | "retire" | "stopDescendants">;
    /** 头像写入队：删除在这个 bot 的队里占一个位，等前面的写入做完（bots.md 输出 23 的第 2 步）。 */
    readonly avatarWrites: AvatarWrites;
    /** Profile 目录的变化（`AgentService.onProfilesChanged`）；交回退订函数。 */
    readonly onProfilesChanged: (listener: () => void) => () => void;
    readonly clock: RuntimeClock;
    readonly signal: AbortSignal;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** info 级的诊断（码不带 `bots.` 前缀）：启动时做完上次没删完的 bot。 */
    readonly inform: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export type RenameResult =
    | {readonly ok: true; readonly name: string}
    | {readonly ok: false; readonly code: "unknown-bot"}
    | {readonly ok: false; readonly code: "invalid-name"; readonly problem: BotNameProblem; readonly detail: string}
    | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string};

export type SetProfileResult =
    | {readonly ok: true; readonly profile: string}
    /** `busy`：主聊天或某一场副聊天正在回复、等审批。 */
    | {readonly ok: false; readonly code: "unknown-bot" | "busy" | "unavailable"}
    /** 目标岗位不能用，或 bot 记录里的这一项不能用。 */
    | {readonly ok: false; readonly code: "bot-unavailable"; readonly reason: BotUnavailable}
    | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string}
    /** 主对话换不过去；`step` 是内核或打开会话的码。 */
    | {readonly ok: false; readonly code: "switch-failed"; readonly step: string};

export type CreateResult =
    | {readonly ok: true; readonly botId: string}
    | {readonly ok: false; readonly code: "unknown-preset" | "unavailable"}
    | {readonly ok: false; readonly code: "invalid-name"; readonly problem: BotNameProblem; readonly detail: string}
    | {readonly ok: false; readonly code: "storage-failed" | "create-failed"; readonly detail: string};

export type RemoveResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "unknown-bot" | "last-bot" | "unavailable"}
    | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string}
    | {readonly ok: false; readonly code: "remove-failed"; readonly step: "abort" | "mark"; readonly detail: string};

export type SetPinnedResult =
    | {readonly ok: true; readonly pinnedAt: number | null}
    | {readonly ok: false; readonly code: "unknown-bot" | "unavailable"}
    | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string};

/** 可用的预设（bots.md 输出 20）。 */
export interface PresetItem {
    readonly id: string;
    readonly name: string;
    readonly plugin: string;
}

const NO_AVATAR: BotAvatar = {version: null, custom: false};
/** 停止信号到后，写入链上没开始或在提交点之前放手的任务交回它（bots.md“时序与寿命”）。 */
const STOPPED = {ok: false, code: "unavailable"} as const;
const UNKNOWN_BOT = {ok: false, code: "unknown-bot"} as const;
type UnknownBot = typeof UNKNOWN_BOT;

export class BotService {
    #bots: readonly BotRecord[] = [];
    #avatars: ReadonlyMap<string, BotAvatar> = new Map();
    /** 后台任务读不到记录（存储打不开、记录读不懂或读不了）时的原因：这时列表是空的，但不能说没有某个 bot。 */
    #unreadable: string | null = null;
    /** 后台任务已经记下过一份读到的记录：之后再出错，列表仍可信，不算读不到。 */
    #accepted = false;
    #running: Promise<void> | null = null;
    readonly #loaded: Promise<void>;
    #markLoaded!: () => void;
    readonly #listeners = new Set<() => void>();
    readonly #recordListeners = new Set<() => void>();
    #unsubscribeProfiles: (() => void) | null = null;
    /** 写入链的尾：链上最后一个任务 settle 之后 resolve，永不 reject。 */
    #writes: Promise<void> = Promise.resolve();
    /**
     * 置顶记录读完（或不会再读：后台任务没走到交出列表）之后 resolve，永不 reject。在 `#loaded` resolve 之前定下，所以写入链上的任务
     * 拿到的总不是 null。
     */
    #pinsRead: Promise<void> | null = null;

    constructor(private readonly options: BotServiceOptions) {
        this.#loaded = new Promise<void>((resolve) => {
            this.#markLoaded = resolve;
        });
    }

    /**
     * 开始后台任务；重复调只开始一次。还没记下记录就出错时同“读不到记录”：列表是空的，但不能说没有某个 bot（改名得 `storage-failed`、
     * 头像写入得 `write-failed`，bots.md“失败与恢复”）。
     */
    start(): void {
        this.#running ??= this.#run().catch((error: unknown) => {
            const detail = error instanceof Error ? error.message : String(error);
            this.options.report("start-failed", `bot 的后台任务出错：${detail}`);
            if (!this.#accepted) this.#unreadable ??= `bot 的后台任务出错：${detail}`;
        }).finally(() => {
            // 后台任务没走到交出列表（出错、停止、记录读不到）：置顶不会再读，等它的不再等。
            this.#pinsRead ??= Promise.resolve();
            this.#markLoaded();
        });
    }

    list(): BotItem[] {
        return this.#bots.map((bot) => ({id: bot.id, name: bot.name, main: this.options.main.state(bot.id), ...this.options.unread.item(bot.id), avatar: this.#avatars.get(bot.id) ?? NO_AVATAR, profile: bot.profile, pinnedAt: this.options.pinned.get(bot.id), health: this.options.health?.item(bot.id) ?? HEALTHY, chats: this.options.chats.summary(bot.id)}));
    }

    /** 后台任务读完记录、建完 bot（或停止、出错）之后 resolve。 */
    loaded(): Promise<void> {
        return this.#loaded;
    }

    /**
     * 改名（bots.md 输出 10）：等后台任务读完记录；交回时 `list()` 已是新名字、`botsChanged` 已推出。几处同时改时后写下的赢（输出 13）：
     * 存储按写入的先后交回，每次交回都在同一轮里改列表并推送，所以最后推出的是最后写下的。
     *
     * 列表以存储为准，不以“这次写没写”为准：写入结果不确定（`unknown-outcome`）而重读又失败时，存储可能已是新名字、列表还是旧的；之后
     * 再改成同一个名字时存储说“没变”，这里照样把列表跟上。重读到别的名字时同样当场跟上。
     */
    async rename(botId: string, raw: string): Promise<RenameResult> {
        await this.#loaded;
        const {store} = this.options;
        if (store === null || !this.has(botId)) {
            if (this.#unreadable !== null) return {ok: false, code: "storage-failed", detail: this.#unreadable};
            return {ok: false, code: "unknown-bot"};
        }
        const checked = normalizeBotName(raw);
        if (!checked.ok) return {ok: false, code: "invalid-name", problem: checked.problem, detail: checked.detail};
        const stored = await store.rename(botId, checked.name);
        if (!stored.ok) {
            if (stored.code === "unknown-bot") return stored;
            if (stored.current !== undefined) this.#named(botId, stored.current);
            return {ok: false, code: "storage-failed", detail: stored.detail};
        }
        this.#named(botId, checked.name);
        return {ok: true, name: checked.name};
    }

    /** 列表里这个 bot 的名字跟上存储里的：不同时改并推一次。 */
    #named(botId: string, name: string): void {
        if (this.#bots.find((bot) => bot.id === botId)?.name === name) return;
        this.#bots = this.#bots.map((bot) => (bot.id === botId ? {...bot, name} : bot));
        this.changed();
        this.#recordsChanged();
    }

    /**
     * 换岗位（bots.md 输出 27）：排进写入链。先换开着的主对话，换不了就什么都没变；再写记录，记录是提交点；之后开着的副聊天跟着换。
     * 关着的会话下次打开时按记录换，所以在哪一步崩溃都不用收拾。
     */
    setProfile(botId: string, profile: string): Promise<SetProfileResult> {
        return this.#serial<SetProfileResult>(async () => {
            const {store, main, chats, agent, signal} = this.options;
            if (store === null || this.#unreadable !== null) return {ok: false, code: "storage-failed", detail: this.#unreadable ?? "打不开 bot 记录"};
            const bot = this.#bot(botId);
            if (bot === undefined) return UNKNOWN_BOT;
            if (bot.profile === profile && bot.problem === undefined) return {ok: true, profile};
            const reason = main.availability({...bot, profile});
            if (reason !== null) return {ok: false, code: "bot-unavailable", reason};
            const running = new Set(agent.running());
            if ([mainSessionId(botId), ...chats.sessionIds(botId)].some((id) => running.has(id))) return {ok: false, code: "busy"};
            const failed = await main.switchHeld(botId, profile);
            if (signal.aborted) return STOPPED;
            if (failed === "running") return {ok: false, code: "busy"};
            if (failed !== null) return {ok: false, code: "switch-failed", step: failed};
            const stored = await store.setProfile(botId, profile);
            if (!stored.ok) {
                // 主对话已经换了、记录没写下：换回记录里的。换不回的，下次打开时按记录换。
                const kept = stored.code === "storage-failed" ? stored.current ?? bot.profile : bot.profile;
                await main.switchHeld(botId, kept).catch(() => undefined);
                return stored.code === "unknown-bot" ? UNKNOWN_BOT : {ok: false, code: "storage-failed", detail: stored.detail};
            }
            this.#bots = this.#bots.map((item) => (item.id === botId ? {...item, profile} : item));
            const switched = {...bot, profile};
            await main.profileSwitched(switched);
            await chats.profileSwitched(switched);
            this.changed();
            // 旧岗位不能用时留着的新开，换到能用的岗位之后补做。
            if (chats.unfinished()) this.#recoverChats(false);
            return {ok: true, profile};
        });
    }

    /** 此刻可用的预设（bots.md 输出 20）：现取，不等后台任务。 */
    presets(): PresetItem[] {
        // 缺省预设（本插件的 DEFAULT_PRESET，与 plugin.ts 的 start 判断一致）第一，其余内置预设（本插件交出的）次之，第三方最后；各组内保持 `list()` 的次序（插件 id、预设 id）。
        const rank = (preset: {readonly id: string; readonly plugin: string}): number => (preset.plugin === BOTS_PLUGIN && preset.id === DEFAULT_PRESET ? 0 : preset.plugin === BOTS_PLUGIN ? 1 : 2);
        return this.options.presets.list()
            .map((preset, index) => ({preset, index}))
            .sort((a, b) => rank(a.preset) - rank(b.preset) || a.index - b.index)
            .map(({preset}) => ({id: preset.id, name: preset.declaration.name, plugin: preset.plugin}));
    }

    /**
     * 从预设新建 bot（bots.md 输出 21）：排进写入链，等后台任务读完记录。目录就位与写记录分开交回失败码：就位出错是 `create-failed`，
     * 记录没写下是 `storage-failed`；后者目录已经在了，下次启动照输出 5 补写记录。交回时 `list()` 的末尾已有它、`botsChanged` 已推出。
     */
    create(presetId: string, raw: string): Promise<CreateResult> {
        return this.#serial<CreateResult>(async () => {
            const {store, signal} = this.options;
            const checked = normalizeBotName(raw);
            if (!checked.ok) return {ok: false, code: "invalid-name", problem: checked.problem, detail: checked.detail};
            const preset = this.options.presets.get(presetId);
            if (preset === undefined) return {ok: false, code: "unknown-preset"};
            if (store === null || this.#unreadable !== null) return {ok: false, code: "storage-failed", detail: this.#unreadable ?? "打不开 bot 记录"};
            const allocated = await allocateBotId({root: this.options.root, presetId: preset.id, listed: (botId) => this.has(botId), header: (sessionId) => this.options.agent.header(sessionId), signal});
            if (!allocated.ok) return allocated.code === "unavailable" ? STOPPED : {ok: false, code: "create-failed", detail: allocated.detail};
            if (signal.aborted) return STOPPED;
            const {botId} = allocated;
            let placed;
            try {
                placed = await placeBot({root: this.options.root}, preset, botId, this.options.clock.now(), checked.name);
            } catch (error) {
                // 完整路径与原文只进诊断；回给页面的不带服务端路径（bots.md 输出 21）。
                this.options.report("create-failed", `从预设 ${preset.id} 建 bot ${botId} 时复制或就位出错：${error instanceof Error ? error.message : String(error)}`, {bot: botId, preset: preset.id});
                return {ok: false, code: "create-failed", detail: `复制预设的文件或改名就位出错（${errnoText(error)}）`};
            }
            if (!placed.ok) {
                this.options.report("create-failed", `从预设 ${preset.id} 建 bot ${botId} 没做成：${placed.detail}`, {bot: botId, preset: preset.id});
                return {ok: false, code: "create-failed", detail: `bot 目录 ${botId} 已经在了，不覆盖`};
            }
            const added = await store.add(placed.record);
            if (!added.ok) {
                this.options.report(added.unreadable ? "record-unreadable" : "create-failed", `bot ${botId} 的记录没写下：${added.detail}`, {bot: botId, detail: added.detail, plugin: BOTS_PLUGIN});
                return {ok: false, code: "storage-failed", detail: added.detail};
            }
            // 头像先算完再读 `#bots`：算的期间完成的改名留在列表里（bots.md 输出 25）。
            const avatar = await avatarState(this.options.root, botId, this.options.report);
            this.#bots = [...this.#bots, placed.record];
            this.#avatars = new Map([...this.#avatars, [botId, avatar]]);
            this.changed();
            this.#recordsChanged();
            return {ok: true, botId};
        });
    }

    /**
     * 删除 bot（bots.md 输出 23）：排进写入链。提交点是写下删除标记（第 4 步）：之前只做可放弃的事，出错或看到停止信号时 bot 原样、交回
     * 失败；之后不再回头，磁盘上的步骤出错只写 `bots.remove-failed`、照样交回成功，没做完的由下次启动收拾（`recoverBots`）。
     *
     * 头像写入队的位从第 2 步占到交回：之前排着的写入做完再删，之后到的等删除做完，轮到时 bot 已不在列表里，得 404（头像路由）。
     */
    remove(botId: string): Promise<RemoveResult> {
        return this.#serial<RemoveResult>(async () => {
            const {store, signal, root} = this.options;
            if (store === null || this.#unreadable !== null) return {ok: false, code: "storage-failed", detail: this.#unreadable ?? "打不开 bot 记录"};
            const bot = this.#bots.find((item) => item.id === botId);
            if (bot === undefined) return {ok: false, code: "unknown-bot"};
            if (this.#bots.length === 1) return {ok: false, code: "last-bot"};
            const slot = this.options.avatarWrites.reserve(botId, signal);
            try {
                if (!(await slot.begin())) return STOPPED;
                const stopped = await stopMainRun(this.options.agent, botId);
                // 先看停止信号再判失败：服务端停止时 `nbook.agent` 也在停，停运行因此失败的是放手（bots.md“时序与寿命”），不是停不下。
                if (signal.aborted) return STOPPED;
                if (!stopped.ok) return {ok: false, code: "remove-failed", step: "abort", detail: stopped.detail};
                try {
                    await markRemoved(root, botId);
                } catch (error) {
                    // 完整路径与原文只进诊断；回给页面的不带服务端路径，同新建。
                    this.options.report("remove-mark-failed", `bot ${botId} 的删除标记写不下：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
                    return {ok: false, code: "remove-failed", step: "mark", detail: `删除标记写不下（${errnoText(error)}）`};
                }
                // 提交点之后。第 5 步：先从列表里拿掉（之后的 ensureMain、rename、markSeen 与头像写入都认不出它），再放掉主对话。
                this.#bots = this.#bots.filter((item) => item.id !== botId);
                this.#avatars = new Map([...this.#avatars].filter(([id]) => id !== botId));
                this.changed();
                this.#recordsChanged();
                const mainRetired = await this.options.main.retire(bot);
                this.options.unread.untrack(botId);
                this.options.unread.forget(botId);
                const chatsRetired = await this.options.chats.removeAll(botId);
                if (signal.aborted) return {ok: true};
                const dropped = await store.remove(botId);
                if (!dropped.ok) {
                    // 记录还在、目录不改成墓碑：下次启动看到删除标记接着删记录。
                    this.options.report("remove-failed", `bot ${botId} 已删除，记录删不掉：${dropped.detail}`, {bot: botId, step: "record", detail: dropped.detail});
                    return {ok: true};
                }
                // 第 7 步：删不掉只写诊断，留下的那一项读时忽略、下一次写置顶时滤掉。置顶记录还在读时等它（读完才知道要不要写）。
                // 启动时置顶记录没读到的，这里重读到的值换进了内存，剩下的 bot 的置顶变了就再推一次（第 5 步推的是旧的）。
                await this.#pinsRead;
                const unpinned = await this.options.pinned.forget(botId, this.#liveIds());
                if (unpinned.ok && unpinned.changed) this.changed();
                if (!unpinned.ok) this.options.report("remove-failed", `bot ${botId} 已删除，置顶记录里的项删不掉：${unpinned.detail}`, {bot: botId, step: "pinned", detail: unpinned.detail});
                if (signal.aborted) return {ok: true};
                if (!mainRetired || !chatsRetired) {
                    // 还有会话没退役：删除标记留着，下次启动从 `recoverBots` 再来一遍。
                    this.options.report("remove-failed", `bot ${botId} was removed, but some of its sessions are not retired`, {bot: botId, step: "retire"});
                    return {ok: true};
                }
                try {
                    await entomb(root, botId);
                } catch (error) {
                    this.options.report("remove-failed", `bot ${botId} 已删除，目录改不成墓碑：${error instanceof Error ? error.message : String(error)}`, {bot: botId, step: "tombstone", detail: errnoText(error)});
                }
                return {ok: true};
            } finally {
                slot.release();
            }
        });
    }

    /**
     * 置顶或取消（bots.md 输出 24）：排进写入链，等置顶记录读完。交回时 `list()` 已是新值，值变了的话 `botsChanged` 已推出。
     */
    setPinned(botId: string, pinned: boolean): Promise<SetPinnedResult> {
        return this.#serial<SetPinnedResult>(async () => {
            if (this.options.store === null || this.#unreadable !== null) return {ok: false, code: "storage-failed", detail: this.#unreadable ?? "打不开 bot 记录"};
            await this.#pinsRead;
            if (this.options.signal.aborted) return STOPPED;
            if (!this.has(botId)) return {ok: false, code: "unknown-bot"};
            const result = await this.options.pinned.set(botId, pinned, this.#liveIds());
            if (result.changed) this.changed();
            if (!result.ok) return {ok: false, code: "storage-failed", detail: result.detail};
            return {ok: true, pinnedAt: result.pinnedAt};
        });
    }

    /** 一个 bot 的几场聊天（chats.md 输出 2）；没有这个 bot 为 null。 */
    async chats(botId: string): Promise<ChatItem[] | null> {
        await this.#loaded;
        const bot = this.#bot(botId);
        return bot === undefined ? null : this.options.chats.items(bot);
    }

    /** 新开一场副聊天（chats.md 输出 3）。`title` 去掉首尾空白，空的当作没有给。 */
    createChat(botId: string, title: string | undefined): Promise<CreateChatResult | UnknownBot> {
        const trimmed = title?.trim() ?? "";
        return this.#serial<CreateChatResult | UnknownBot>(async () => {
            const bot = this.#bot(botId);
            return bot === undefined ? UNKNOWN_BOT : this.options.chats.create(bot, trimmed === "" ? null : trimmed);
        });
    }

    /** 收起或展开一场副聊天（chats.md 输出 4）。 */
    setFolded(botId: string, chatId: string, folded: boolean): Promise<SetFoldedResult | UnknownBot | typeof STOPPED> {
        return this.#serial<SetFoldedResult | UnknownBot>(async () => (this.has(botId) ? this.options.chats.setFolded(botId, chatId, folded) : UNKNOWN_BOT));
    }

    /** 删除一场副聊天（chats.md 输出 11）。 */
    removeChat(botId: string, chatId: string): Promise<RemoveChatResult | UnknownBot | typeof STOPPED> {
        return this.#serial<RemoveChatResult | UnknownBot>(async () => (this.has(botId) ? this.options.chats.remove(botId, chatId) : UNKNOWN_BOT));
    }

    /** 打开一场聊天（chats.md 输出 5）：主聊天同 `ensureMain`。 */
    async openChat(botId: string, chatId: string): Promise<EnsureResult | OpenChatResult> {
        if (chatId === MAIN_CHAT) return this.ensureMain(botId);
        await this.#loaded;
        const bot = this.#bot(botId);
        return bot === undefined ? UNKNOWN_BOT : this.options.chats.open(bot, chatId);
    }

    #bot(botId: string): BotRecord | undefined {
        return this.#bots.find((bot) => bot.id === botId);
    }

    /**
     * 补做上次没做完的新开与删除（chats.md“状态与转换”），排进写入链。`orphans`：bot 记录读全了，可以收拾 bot 不在的那些聊天。
     */
    #recoverChats(orphans: boolean): void {
        this.#serial(() => this.options.chats.recover({orphans})).catch((error: unknown) => {
            if (this.options.signal.aborted) return;
            this.options.report("chat-recover-failed", `finishing the chats left over from the last run failed: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    /** 启动时收拾删到一半的 bot（bots.md 输出 23）：它的几场聊天都退役、派出去的停下。交回做没做完。 */
    async #retireSessions(botId: string): Promise<boolean> {
        const {agent, signal, report} = this.options;
        const sessionId = mainSessionId(botId);
        const failed = await retireSession(agent, sessionId, report);
        if (failed === null) await stopBelow(agent, sessionId, signal, report);
        else if (!signal.aborted) report("main-retire-failed", `retiring the main chat of bot ${botId} failed: ${failed}`, {bot: botId, code: failed});
        return await this.options.chats.removeAll(botId) && failed === null;
    }

    #liveIds(): ReadonlySet<string> {
        return new Set(this.#bots.map((bot) => bot.id));
    }

    /**
     * 排进写入链（bots.md 输出 25）：前一个 settle 之后才开始，先等后台任务读完记录。停止信号到后不再开始，交回 `unavailable`；在途的
     * 由任务自己在每一步之前看信号。任务抛错时这次调用以同一个错误失败，链照样往下走。
     */
    #serial<T>(task: () => Promise<T>): Promise<T | typeof STOPPED> {
        const run = this.#writes.then(async () => {
            await this.#loadedOrStopped();
            return this.options.signal.aborted ? STOPPED : task();
        });
        this.#writes = run.then(() => undefined, () => undefined);
        return run;
    }

    /**
     * 等后台任务读完记录，停止信号先到时不等：后台任务没开始过（没收到缺省预设）时 `#loaded` 要到 `stop()` 才 resolve，而服务端的停止先等
     * 写入链（`idleWrites`）、后调 `stop()`。
     */
    #loadedOrStopped(): Promise<void> {
        const {signal} = this.options;
        if (signal.aborted) return Promise.resolve();
        return new Promise<void>((resolve) => {
            const done = (): void => {
                signal.removeEventListener("abort", done);
                resolve();
            };
            signal.addEventListener("abort", done, {once: true});
            void this.#loaded.then(done);
        });
    }

    /** 写入链在途的那一步做完（停止时调：停止信号已封住后面的，bots.md“时序与寿命”）。 */
    idleWrites(): Promise<void> {
        return this.#writes;
    }

    /** 头像写入（换、恢复）做完之后：重算这个 bot 的头像，变了就推一次；交回此刻的头像（bots.md 输出 11、12）。 */
    async avatarWritten(botId: string): Promise<BotAvatar> {
        const next = await avatarState(this.options.root, botId, this.options.report);
        const previous = this.#avatars.get(botId);
        if (previous?.version !== next.version || previous.custom !== next.custom) {
            this.#avatars = new Map([...this.#avatars, [botId, next]]);
            this.changed();
        }
        return next;
    }

    /** 后台任务读不到记录时的原因，读到了（或还没读完）为 null（头像路由按它判断不在列表里的 bot）。 */
    unreadable(): string | null {
        return this.#unreadable;
    }

    /** bot 记录里有这个 bot（头像路由按它判断）。 */
    has(botId: string): boolean {
        return this.#bots.some((bot) => bot.id === botId);
    }

    /** 记“看到”（main-conversation.md 的未读，chats.md 输出 6）；缺省是主聊天。 */
    async markSeen(botId: string, through: number, chatId: string = MAIN_CHAT): Promise<SeenResult | {readonly ok: false; readonly code: "unknown-bot" | "unknown-chat"}> {
        await this.#loaded;
        if (!this.has(botId)) return UNKNOWN_BOT;
        return chatId === MAIN_CHAT ? this.options.unread.markSeen(botId, through) : this.options.chats.markSeen(botId, chatId, through);
    }

    /** 主对话（main-conversation.md 输出 1）：后台任务读完记录、建完 bot 之前到的等它。 */
    async ensureMain(botId: string): Promise<EnsureResult> {
        await this.#loaded;
        const bot = this.#bots.find((item) => item.id === botId);
        if (bot === undefined) return {ok: false, code: "unknown-bot"};
        return this.options.main.ensure(bot);
    }

    onChanged(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    changed(): void {
        this.options.chats.touch();
        for (const listener of this.#listeners) listener();
    }

    /**
     * bot 集合或名字可能变了：后台任务记下读到的记录（含读不到记录的那一次）、建出 bot、改名之后（memory.md 输出 1，`bots://` 的根跟着它推
     * `changed`）。未读、主对话状态、头像的变化只经 `onChanged`：根不列它们，订阅根的不必为它们重列。
     */
    onRecordsChanged(listener: () => void): () => void {
        this.#recordListeners.add(listener);
        return () => this.#recordListeners.delete(listener);
    }

    #recordsChanged(): void {
        for (const listener of this.#recordListeners) listener();
    }

    /** 停止：等后台任务在途的一步做完（停止信号已经封住了后面的步骤）。 */
    async stop(): Promise<void> {
        // 先退订：停止期间的目录变化不再开始重判（MainConversations 封住之后也会拒绝）。
        this.#unsubscribeProfiles?.();
        this.#unsubscribeProfiles = null;
        this.#markLoaded();
        await this.#running;
        await this.#pinsRead;
        this.options.chats.stop();
        await this.options.chats.idle();
    }

    async #run(): Promise<void> {
        const {store, signal} = this.options;
        if (store === null) {
            this.#unreadable = "打不开 bot 记录";
            return;
        }
        if (signal.aborted) return;
        const files: BotFilesOptions = {root: this.options.root, store, report: (code, message, data) => this.options.report(code, message, data)};
        let read = await store.read();
        const invalid = read.ok ? read.invalid ?? [] : [];
        for (const {id, detail} of invalid) this.options.report("record-item-invalid", `one bot record can't be used and is left as it is: ${detail}`, {bot: id, detail});
        if (signal.aborted) return;
        // 先于收拾删到一半的 bot（它们的聊天也要退役），也先于交出列表（写授权从一开始就按记录判）。读不到时只有主聊天，不影响 bot。
        await this.options.chats.load(() => this.#bots);
        if (read.ok && !signal.aborted) read = await recoverBots(files, read.bots, this.options.inform, (botId) => this.#retireSessions(botId));
        if (!read.ok) this.#unreadable = read.detail;
        if (!(await this.#accept(read))) return;
        if (this.#bots.length === 0 && !signal.aborted) {
            // 只有这个分支等缺省预设的文件核对：已有的 bot 不受它影响。
            const preset = await this.options.presets.settled(DEFAULT_PRESET);
            if (preset === null) this.options.report("default-preset-missing", `缺省预设 ${DEFAULT_PRESET} 不可用，没有建 bot`, {preset: DEFAULT_PRESET});
            else if (!signal.aborted && !(await this.#accept(await createBot(files, preset, DEFAULT_BOT, this.options.clock.now()), "create-failed"))) return;
        }
        if (signal.aborted) return;
        this.#unsubscribeProfiles = this.options.onProfilesChanged(() => this.#recheckAll());
        // 置顶记录不挡交出列表与持有主对话：读到时推一次。读的过程不抛错（读不到的写诊断、当成没有置顶）。
        this.#pinsRead = this.options.pinned.load().then(() => {
            if (this.#bots.some((bot) => this.options.pinned.get(bot.id) !== null)) this.changed();
        });
        this.#markLoaded();
        this.#recoverChats(!invalid.some((item) => item.id === null));
        for (const bot of this.#bots) {
            if (signal.aborted) return;
            await this.options.main.ensure(bot, {create: false}).catch((error: unknown) => {
                if (!(error instanceof BotsStopping)) throw error;
            });
        }
    }

    /** 目录变了：每个 bot 排一次重判，各自排在自己的链上，互不等；重判哪些状态由 `MainConversations.recheck` 定。 */
    #recheckAll(): void {
        if (this.options.signal.aborted) return;
        // 副聊天能不能用按目录现判：没有主对话状态变化时也要推。bot 不能用时留着的新开，恢复之后补做。
        this.options.chats.touch();
        if (this.options.chats.unfinished()) this.#recoverChats(false);
        for (const bot of this.#bots) {
            this.options.main.recheck(bot).catch((error: unknown) => {
                if (error instanceof BotsStopping) return;
                this.options.report("profile-recheck-failed", `Profile 目录变化后重判 bot ${bot.id} 的主对话出错：${error instanceof Error ? error.message : String(error)}`, {bot: bot.id});
            });
        }
    }

    /** 读到的记录连同算出的头像记下来；读不懂时写诊断（不当成没有 bot，不建新的）。`failed`：别的失败用的诊断码。 */
    async #accept(read: ReadBots, failed = "record-failed"): Promise<boolean> {
        if (!read.ok) {
            const code = read.unreadable ? "record-unreadable" : failed;
            this.options.report(code, `bot 记录${read.unreadable ? "读不懂" : "没写成"}：${read.detail}`, {detail: read.detail, plugin: BOTS_PLUGIN});
            // 读不到时列表照旧是空的；根照样推一次，订阅者重列时看到的是此刻的（空的）记录。
            this.#recordsChanged();
            return false;
        }
        const avatars = new Map<string, BotAvatar>();
        for (const bot of read.bots) avatars.set(bot.id, await avatarState(this.options.root, bot.id, this.options.report));
        this.#avatars = avatars;
        this.#bots = read.bots;
        this.#accepted = true;
        this.changed();
        this.#recordsChanged();
        return true;
    }
}
