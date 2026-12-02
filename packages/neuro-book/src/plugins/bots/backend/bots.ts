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
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {BOTS_PLUGIN, DEFAULT_BOT, DEFAULT_PRESET, normalizeBotName} from "../shared/contracts";
import type {BotAvatar, BotItem, BotNameProblem} from "../shared/contracts";
import {avatarState} from "./avatar";
import {createBot, recoverBots} from "./create";
import type {BotFilesOptions} from "./create";
import {BotsStopping} from "./main";
import type {EnsureResult, MainConversations} from "./main";
import type {PresetTable} from "./presets";
import type {BotRecord, BotStore, ReadBots} from "./store";
import type {SeenResult, UnreadTracker} from "./unread";

export interface BotServiceOptions {
    /** 插件存储打不开时为 null：没有 bot，`ensureMain` 得 `unknown-bot`。 */
    readonly store: BotStore | null;
    /** `<状态根>/user/bots`。 */
    readonly root: string;
    readonly presets: PresetTable;
    readonly main: MainConversations;
    readonly unread: UnreadTracker;
    /** Profile 目录的变化（`AgentService.onProfilesChanged`）；交回退订函数。 */
    readonly onProfilesChanged: (listener: () => void) => () => void;
    readonly clock: RuntimeClock;
    readonly signal: AbortSignal;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export type RenameResult =
    | {readonly ok: true; readonly name: string}
    | {readonly ok: false; readonly code: "unknown-bot"}
    | {readonly ok: false; readonly code: "invalid-name"; readonly problem: BotNameProblem; readonly detail: string}
    | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string};

const NO_AVATAR: BotAvatar = {version: null, custom: false};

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
        }).finally(() => this.#markLoaded());
    }

    list(): BotItem[] {
        return this.#bots.map((bot) => ({id: bot.id, name: bot.name, main: this.options.main.state(bot.id), ...this.options.unread.item(bot.id), avatar: this.#avatars.get(bot.id) ?? NO_AVATAR, profile: bot.profile}));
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

    /** 记“看到”（main-conversation.md 的未读）。 */
    async markSeen(botId: string, through: number): Promise<SeenResult | {readonly ok: false; readonly code: "unknown-bot"}> {
        await this.#loaded;
        if (!this.has(botId)) return {ok: false, code: "unknown-bot"};
        return this.options.unread.markSeen(botId, through);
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
        if (read.ok && !signal.aborted) read = await recoverBots(files, read.bots);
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
        this.#markLoaded();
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
