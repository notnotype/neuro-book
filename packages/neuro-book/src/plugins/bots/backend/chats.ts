/**
 * 一个 bot 的几场聊天（docs/specs/bots/chats.md）：聊天记录 `bot-chats`、副聊天的新开、收起、打开、删除、未读，与一个 bot 的合计。
 * 主聊天不进记录，它的持有与未读在 `main.ts`、`unread.ts`，这里只把它排在第一个交出去。
 *
 * 改记录的方法（`create`、`setFolded`、`remove`、`removeAll`、`recover`）只由 `BotService` 的写入链调，同时至多一个在途，这里不另排队。
 *
 * 副聊天不持有：标题、未读与最后一句取自会话索引，在不在跑取自活动，都经 `agentKey` 的归属口子，不打开会话。索引在内存里留一份
 * （`#entries`），`list()` 的合计要同步算。写在 `bot-chats` 里的每一项都按不可信的数据读：读不懂的原样留着，写入时只改自己那一项。
 */

import {Type} from "typebox";
import {Value} from "typebox/value";

import type {SessionIndexEntry} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {AgentService, OwnedSessionOpened} from "nbook/plugins/agent/shared/contracts";
import {PushThrottle} from "nbook/shared/push-throttle";
import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {BOTS_PLUGIN, CHAT_ID, CHAT_ID_PATTERN, chatSessionId, MAIN_CHAT, mainSessionId} from "../shared/contracts";
import type {BotChatsSummary, BotUnavailable, ChatItem, ChatUnavailableCode, MainState} from "../shared/contracts";
import {HEADER_TAKEN} from "./create";
import type {HealthTracker} from "./health";
import {SLOW_OPEN_MS} from "./main";
import {retireSession, stopBelow} from "./retire";
import type {BotRecord} from "./store";
import {messageSummary} from "./summary";
import type {SeenResult, UnreadTracker} from "./unread";

/** 每个 bot 至多几场副聊天（chats.md 输出 3）。 */
export const MAX_CHATS = 100;
/** 由索引与活动引起的两次 `chatsChanged` 之间至少隔这么久（输出 7）。 */
export const CHATS_PUSH_MS = 1_000;
/** 会话索引留着的运行数（harness/session.md 输出 22）：留满了、又都没看过时，更早的可能还有没看过的。 */
const INDEXED_RUNS = 20;

/** 外层只核对到“每个 bot 一项”，里面逐项核对：一项读不懂不能让整条记录变成 `corrupt`。 */
const CHATS_RECORD = defineRecord({key: "bot-chats", scope: "user", locality: "shared", version: 1, maxBytes: MAX_RECORD_MAX_BYTES, schema: Type.Object({bots: Type.Record(Type.String(), Type.Unknown())})});
type Stored = {bots: Record<string, unknown>};

const BookSchema = Type.Object({nextSeq: Type.Integer({minimum: 1}), chats: Type.Array(Type.Unknown())}, {additionalProperties: true});
/** 多出来的字段不算读不懂：以后的版本加的，原样留着。 */
const ChatSchema = Type.Object({
    chatId: Type.String({pattern: CHAT_ID_PATTERN}),
    sessionId: Type.String(),
    createdAt: Type.Integer(),
    folded: Type.Boolean(),
    project: Type.Union([Type.String(), Type.Null()]),
    phase: Type.Union([Type.Literal("creating"), Type.Literal("active"), Type.Literal("removing")]),
    /** 只在 `creating` 时有：中途退出后补做要用。 */
    title: Type.Optional(Type.String()),
}, {additionalProperties: true});

interface Chat {
    readonly chatId: string;
    readonly sessionId: string;
    readonly createdAt: number;
    readonly folded: boolean;
    readonly project: string | null;
    readonly phase: "creating" | "active" | "removing";
    readonly title?: string;
    /** 这一项不能用的原因（输出 9）；能用为 null。 */
    readonly problem: ChatUnavailableCode | null;
}

interface Book {
    readonly nextSeq: number;
    readonly chats: readonly Chat[];
    /** bot 的这一项整个读不懂：没有副聊天，也不能新开（不知道下一个序号，写入会盖掉它）。 */
    readonly broken: boolean;
}
const EMPTY: Book = {nextSeq: 1, chats: [], broken: false};

/** 停止信号到后放手的（bots.md“时序与寿命”）：记录停在那个 `phase`，下次启动接着做。 */
const STOPPED = {ok: false, code: "unavailable"} as const;
type StorageFailed = {readonly ok: false; readonly code: "storage-failed"; readonly detail: string};

export type CreateChatResult =
    | {readonly ok: true; readonly chatId: string; readonly sessionId: string}
    | {readonly ok: false; readonly code: "too-many-chats" | "unavailable"}
    | {readonly ok: false; readonly code: "bot-unavailable"; readonly reason: BotUnavailable}
    | {readonly ok: false; readonly code: "chat-create-failed"; readonly step: string}
    | StorageFailed;
export type SetFoldedResult =
    | {readonly ok: true; readonly folded: boolean}
    | {readonly ok: false; readonly code: "unknown-chat" | "main-chat"}
    | {readonly ok: false; readonly code: "chat-unavailable"; readonly reason: ChatUnavailableCode}
    | StorageFailed;
export type OpenChatResult =
    | {readonly ok: true; readonly sessionId: string}
    | {readonly ok: false; readonly code: "unknown-chat"}
    | {readonly ok: false; readonly code: "chat-unavailable"; readonly reason: ChatUnavailableCode}
    | {readonly ok: false; readonly code: "bot-unavailable"; readonly reason: BotUnavailable};
export type RemoveChatResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "unknown-chat" | "main-chat" | "unavailable"}
    | {readonly ok: false; readonly code: "chat-remove-failed"; readonly step: string}
    | StorageFailed;

export interface BotChatsOptions {
    readonly agent: AgentService;
    readonly storage: StorageService;
    readonly clock: RuntimeClock;
    readonly signal: AbortSignal;
    readonly report: (level: "info" | "warn", code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    readonly unread: Pick<UnreadTracker, "item" | "seenOf" | "saveSeen" | "forgetSeen">;
    readonly main: {state(botId: string): MainState; availability(bot: BotRecord): BotUnavailable | null};
    /** 一场聊天的人设与记忆状态（memory.md 输出 11）；关着的副聊天没有问题。 */
    readonly health: Pick<HealthTracker, "item">;
    /** 某个 bot 的合计（`list()` 项的 `chats`）变了。 */
    readonly summaryChanged: () => void;
}

/** 一个会话树的活动：根自己的，与它各级后代的个数。 */
interface TreeActivity {
    readonly own: "idle" | "running" | "waiting";
    readonly running: number;
    readonly waiting: number;
}
const IDLE: TreeActivity = {own: "idle", running: 0, waiting: 0};

/** 一场副聊天的计数（输出 6），由索引与“看到”算出。 */
interface Counted {
    readonly unread: number | null;
    readonly unreadMore: boolean;
    readonly latestSeq: number;
    readonly last: {readonly text: string; readonly at: number} | null;
}

export function countRuns(entry: Pick<SessionIndexEntry, "runs"> | null, seen: number): Counted {
    if (entry === null) return {unread: null, unreadMore: false, latestSeq: seen, last: null};
    const runs = entry.runs ?? [];
    const replies = runs.flatMap((run) => (run.reason === "completed" && run.line !== undefined && run.seq !== undefined ? [{seq: run.seq, line: run.line, at: run.endedAt}] : []));
    const unread = replies.filter((run) => run.seq > seen).length;
    const latest = replies.at(-1);
    return {
        unread,
        unreadMore: runs.length >= INDEXED_RUNS && replies.length > 0 && unread === replies.length,
        latestSeq: latest?.seq ?? seen,
        last: latest === undefined ? null : {text: messageSummary([{kind: "text", text: latest.line}]), at: latest.at},
    };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const seenKey = (botId: string, chatId: string): string => `${botId}/${chatId}`;

export class BotChats {
    #handle: RecordHandle<Stored> | null = null;
    /** 聊天记录读不了、读不懂的原因；读到了为 null。 */
    #unreadable: string | null = "the chat records are not loaded yet";
    #books: ReadonlyMap<string, Book> = new Map();
    /** 副聊天的会话索引；值为 null 是读不到。 */
    readonly #entries = new Map<string, SessionIndexEntry | null>();
    #activity: ReadonlyMap<string, TreeActivity> = new Map();
    /** 重读索引排成一条，永不 reject：先发的读取晚回来不会盖掉新的。 */
    #refreshing: Promise<void> = Promise.resolve();
    #bots: () => readonly BotRecord[] = () => [];
    readonly #listeners = new Set<(botId: string) => void>();
    readonly #throttles = new Map<string, PushThrottle<void>>();
    /** 上一次推送时（或开始有人听时）每个 bot 的 `chats` 内容：没变不推。 */
    readonly #pushed = new Map<string, string>();
    #summaries = "";
    #stops: (() => void)[] = [];

    constructor(private readonly options: BotChatsOptions) {}

    /**
     * 后台任务收拾删到一半的 bot 之前调一次：读聊天记录、开始跟会话的变化。索引在后台读，`items` 等它。`bots` 交回此刻的 bot。
     */
    async load(bots: () => readonly BotRecord[]): Promise<void> {
        this.#bots = bots;
        const opened = await this.options.storage.open(CHATS_RECORD);
        if (opened.ok) {
            this.#handle = opened.handle;
            await this.#read();
        } else this.#unreadable = `${opened.code}: ${opened.detail}`;
        if (this.#unreadable !== null) this.options.report("warn", "chats-unreadable", `the chat records can't be read; only main chats are available: ${this.#unreadable}`, {detail: this.#unreadable});
        const {agent, signal} = this.options;
        if (signal.aborted) return;
        // 先订阅再取：取之后的变化都收得到。
        this.#stops = [
            agent.onSessionsChanged((ids) => void this.#refresh(ids.filter((id) => this.#locate(id) !== null))),
            agent.onActivityChanged(() => {
                this.#readActivity();
                this.#checkSummaries();
                for (const bot of this.#bots()) this.#trigger(bot.id);
            }),
            agent.onSessionOpened((session) => this.#opened(session)),
        ];
        this.#readActivity();
        this.#summaries = this.#summaryText();
        void this.#refresh([...this.#books.values()].flatMap((book) => book.chats.map((chat) => chat.sessionId)));
    }

    stop(): void {
        for (const stop of this.#stops.splice(0)) stop();
        for (const throttle of this.#throttles.values()) throttle.close();
        this.#throttles.clear();
    }

    /** 重读索引在途的那些做完。 */
    idle(): Promise<void> {
        return this.#refreshing;
    }

    /** 这个会话是不是这个 bot 在用的副聊天（写授权用，memory.md 输出 2）：只认记录，不看会话 id 的样子，也不看会话头。同步。 */
    isActive(botId: string, sessionId: string): boolean {
        return this.#book(botId).chats.some((chat) => chat.sessionId === sessionId && this.#active(chat) && chat.problem === null);
    }

    /**
     * 这个 bot 在用的聊天与标题（memory.md 输出 12），主聊天在第一个。正在新开的也算：它可能已经取过快照，漏了它就没有下一次了。
     */
    async inUse(botId: string): Promise<{readonly sessionId: string; readonly main: boolean; readonly title: string | null}[]> {
        await this.#refreshing;
        const others = this.#book(botId).chats.filter((chat) => chat.phase !== "removing" && !this.#retired(chat) && chat.problem === null);
        return [{sessionId: mainSessionId(botId), main: true, title: null}, ...others.map((chat) => ({sessionId: chat.sessionId, main: false, title: this.#entries.get(chat.sessionId)?.title ?? null}))];
    }

    /** `list()` 项的 `chats`（输出 8）。 */
    summary(botId: string): BotChatsSummary {
        const chats = this.#listed(botId);
        let unreadOthers = 0;
        let waiting = 0;
        let running = 0;
        let waitingBelow = 0;
        for (const chat of chats) if ((this.#counted(botId, chat).unread ?? 0) > 0) unreadOthers += 1;
        for (const sessionId of [mainSessionId(botId), ...chats.map((chat) => chat.sessionId)]) {
            const activity = this.#activity.get(sessionId) ?? IDLE;
            if (activity.own === "waiting") waiting += 1;
            running += activity.running;
            waitingBelow += activity.waiting;
        }
        return {count: chats.length, unreadOthers, waiting, dispatched: {running, waiting: waitingBelow}};
    }

    /** 列出（输出 2）：主聊天在第一个。 */
    async items(bot: BotRecord): Promise<ChatItem[]> {
        await this.#refreshing;
        return this.#items(bot);
    }

    #items(bot: BotRecord): ChatItem[] {
        const state = this.options.main.state(bot.id);
        const main = this.options.unread.item(bot.id);
        const activityOf = (sessionId: string): Pick<ChatItem, "activity" | "dispatched"> => {
            const {own, running, waiting} = this.#activity.get(sessionId) ?? IDLE;
            return {activity: own, dispatched: {running, waiting}};
        };
        const unusable = this.options.main.availability(bot);
        const others = this.#listed(bot.id).map((chat): ChatItem => {
            const reason = chat.problem ?? unusable?.code ?? null;
            return {
                chatId: chat.chatId, sessionId: chat.sessionId, title: this.#entries.get(chat.sessionId)?.title ?? null, folded: chat.folded, project: chat.project, createdAt: chat.createdAt,
                seenSeq: this.options.unread.seenOf(seenKey(bot.id, chat.chatId)), ...this.#counted(bot.id, chat), ...activityOf(chat.sessionId),
                main: null, unavailable: reason === null ? null : {code: reason}, health: this.options.health.item(bot.id, chat.sessionId),
            };
        });
        const at = (item: ChatItem): number => item.last?.at ?? item.createdAt ?? 0;
        return [
            {
                chatId: MAIN_CHAT, sessionId: mainSessionId(bot.id), title: null, folded: false, project: null, createdAt: null, ...main, unreadMore: false, ...activityOf(mainSessionId(bot.id)),
                main: state, unavailable: state.state === "unavailable" ? {code: state.code} : null, health: this.options.health.item(bot.id),
            },
            // 同一时刻的后建的在前：记录里的次序就是建的先后，先倒过来再稳定排序。
            ...others.reverse().sort((a, b) => at(b) - at(a)),
        ];
    }

    /** 新开（输出 3）。调用方已核对 bot 在。 */
    async create(bot: BotRecord, title: string | null): Promise<CreateChatResult> {
        const unreadable = await this.#ready();
        if (unreadable !== null) return unreadable;
        const reason = this.options.main.availability(bot);
        if (reason !== null) return {ok: false, code: "bot-unavailable", reason};
        const book = this.#book(bot.id);
        if (book.broken) return {ok: false, code: "storage-failed", detail: "这个 bot 的聊天记录读不懂"};
        if (book.chats.length >= MAX_CHATS) return {ok: false, code: "too-many-chats"};
        let seq = book.nextSeq;
        for (; ; seq += 1) {
            if (this.options.signal.aborted) return STOPPED;
            if (book.chats.some((chat) => chat.chatId === `c${String(seq)}`)) continue;
            const header = await this.options.agent.header(chatSessionId(bot.id, seq));
            // 用过的 id 跳过，不认回以前删掉的聊天；日志读不懂、只建了一半的也算用过。
            if (header.ok || HEADER_TAKEN.has(header.code)) continue;
            if (header.code === "session-not-found") break;
            if (this.options.signal.aborted) return STOPPED;
            return this.#createFailed(bot, `c${String(seq)}`, header.code);
        }
        const chat: Chat = {chatId: `c${String(seq)}`, sessionId: chatSessionId(bot.id, seq), createdAt: this.options.clock.now(), folded: false, project: null, phase: "creating", ...(title === null ? {} : {title}), problem: null};
        const {problem: _problem, ...stored} = chat;
        const written = await this.#change(bot.id, (current) => ({...current, nextSeq: seq + 1, chats: [...current.chats, stored]}), () => this.#find(bot.id, chat.chatId) !== null);
        if (!written.ok) return written;
        return this.#finishCreate(bot, chat);
    }

    /**
     * 新开里占下序号之后的几步，启动时的补做也从这里接着走，所以每一步都能重来：建会话由内核按会话头认，标题与设置的 `commandId` 固定，
     * 重发只交回第一次的结果。失败就把这一项从记录里拿掉（序号不再用）；停止信号到了就放手，留着 `creating`。
     */
    async #finishCreate(bot: BotRecord, chat: Chat): Promise<CreateChatResult> {
        const {signal} = this.options;
        let failure: string | null;
        try {
            failure = await this.#build(bot, chat);
        } catch (error) {
            failure = "error";
            if (!signal.aborted) this.options.report("warn", "chat-create-error", `creating chat ${chat.chatId} of bot ${bot.id} threw: ${message(error)}`, {bot: bot.id, chat: chat.chatId});
        }
        // 先看停止信号再判失败：服务端停止时 `nbook.agent` 也在停，因此失败的是放手。
        if (signal.aborted) return STOPPED;
        if (failure !== null) {
            await this.#drop(bot.id, chat.chatId);
            return this.#createFailed(bot, chat.chatId, failure);
        }
        const activated = await this.#patch(bot.id, chat.chatId, ({title: _title, ...item}) => ({...item, phase: "active"}), () => this.#find(bot.id, chat.chatId)?.phase === "active");
        // 没写下的留在 `creating`：会话已经建好，下次启动补上这一步。
        if (!activated.ok) return activated;
        await this.#refresh([chat.sessionId]);
        this.#pushNow(bot.id);
        return {ok: true, chatId: chat.chatId, sessionId: chat.sessionId};
    }

    /** 建会话、写标题、抄设置；交回断在哪一步的码，做完为 null。 */
    async #build(bot: BotRecord, chat: Chat): Promise<string | null> {
        const {agent, signal} = this.options;
        const created = await agent.create({profile: bot.profile, id: chat.sessionId, owner: {id: bot.id}});
        if (!created.ok) {
            if (created.code !== "session-exists") return created.code;
            // 上次已经建好的；或者 id 被别的会话占着，那就不动它。
            const header = await agent.header(chat.sessionId);
            if (!header.ok) return header.code;
            // 会话头里的 Profile 是建它那时的岗位，之后可能换过；打开时按记录换（`#opened`）。
            const {owner, caller} = header.value;
            if (owner?.plugin !== BOTS_PLUGIN || owner.id !== bot.id || caller !== undefined) return "owner-mismatch";
        }
        if (signal.aborted) return "unavailable";
        const session = agent.session(chat.sessionId, {asUser: true});
        if (chat.title !== undefined) {
            const titled = await session.setTitle({commandId: `bot-chat-title-${chat.sessionId}`, title: chat.title});
            if (!titled.ok) return titled.code;
        }
        if (signal.aborted) return "unavailable";
        const mainId = mainSessionId(bot.id);
        const main = await agent.header(mainId);
        if (!main.ok) return main.code === "session-not-found" ? null : main.code;
        const source = await agent.session(mainId).snapshot();
        const {model, effort, approvalMode, readOnly} = source.settings;
        const mode = source.extensionSettings[AGENT_MODES]?.mode;
        // 新会话的 Profile 可能已换成不装模式扩展的一版：抄一组它没有的设置会整份被拒。看装配清单，没设过模式的会话快照里没有这组设置。
        const hasModes = (await session.snapshot()).extensions.some((extension) => extension.id === AGENT_MODES && extension.status === "active");
        const patch = {core: {model, effort, approvalMode, readOnly}, ...(mode === undefined || !hasModes ? {} : {[AGENT_MODES]: {mode}})};
        const changed = await session.changeSettings({commandId: `bot-chat-settings-${chat.sessionId}`, patch});
        // 补做时主聊天的设置可能已经不同：同一个 `commandId` 参数不同说明上次已经抄过，以那次为准。
        return changed.ok || changed.code === "command-id-conflict" ? null : changed.code;
    }

    #createFailed(bot: BotRecord, chatId: string, step: string): CreateChatResult {
        this.options.report("warn", "chat-create-failed", `chat ${chatId} of bot ${bot.id} was not created: ${step}`, {bot: bot.id, chat: chatId, code: step});
        return {ok: false, code: "chat-create-failed", step};
    }

    /** 收起与展开（输出 4）。 */
    async setFolded(botId: string, chatId: string, folded: boolean): Promise<SetFoldedResult> {
        if (chatId === MAIN_CHAT) return {ok: false, code: "main-chat"};
        const unreadable = await this.#ready();
        if (unreadable !== null) return unreadable;
        const chat = this.#listed(botId).find((item) => item.chatId === chatId);
        if (chat === undefined) return {ok: false, code: "unknown-chat"};
        if (chat.problem !== null) return {ok: false, code: "chat-unavailable", reason: chat.problem};
        if (chat.folded === folded) return {ok: true, folded};
        const written = await this.#patch(botId, chatId, (item) => ({...item, folded}), () => this.#find(botId, chatId)?.folded === folded);
        if (!written.ok) return written;
        this.#pushNow(botId);
        return {ok: true, folded};
    }

    /** 打开一场副聊天（输出 5）：只核对，不打开会话。 */
    open(bot: BotRecord, chatId: string): OpenChatResult {
        const chat = this.#listed(bot.id).find((item) => item.chatId === chatId);
        if (chat === undefined) return {ok: false, code: "unknown-chat"};
        if (chat.problem !== null) return {ok: false, code: "chat-unavailable", reason: chat.problem};
        const reason = this.options.main.availability(bot);
        return reason === null ? {ok: true, sessionId: chat.sessionId} : {ok: false, code: "bot-unavailable", reason};
    }

    /** 记一场副聊天的“看到”（输出 6）：现读索引再截，界面可能比这里的一份先看到新的回复。 */
    async markSeen(botId: string, chatId: string, through: number): Promise<SeenResult | {readonly ok: false; readonly code: "unknown-chat"}> {
        const chat = this.#listed(botId).find((item) => item.chatId === chatId);
        if (chat === undefined) return {ok: false, code: "unknown-chat"};
        await this.#refresh([chat.sessionId]);
        const key = seenKey(botId, chatId);
        const current = this.options.unread.seenOf(key);
        const next = Math.max(current, Math.min(through, this.#counted(botId, chat).latestSeq));
        if (next === current) return {ok: true, seenSeq: current};
        const saved = await this.options.unread.saveSeen(key, next);
        if (saved.ok) this.#pushNow(botId);
        return saved;
    }

    /**
     * 删除一场副聊天（输出 11）。让会话退役是提交点：没做成时什么都没变；做成之后不再回头，剩下的出错只写诊断，下次启动接着做。记录这时
     * 还是 `active` 也不会再列出来，索引里写着它退役了（`#active`）。
     */
    async remove(botId: string, chatId: string): Promise<RemoveChatResult> {
        if (chatId === MAIN_CHAT) return {ok: false, code: "main-chat"};
        const unreadable = await this.#ready();
        if (unreadable !== null) return unreadable;
        const chat = this.#listed(botId).find((item) => item.chatId === chatId);
        if (chat === undefined) return {ok: false, code: "unknown-chat"};
        const failed = await this.#retire(botId, chat);
        if (failed !== null) return this.options.signal.aborted ? STOPPED : {ok: false, code: "chat-remove-failed", step: failed};
        const marked = await this.#patch(botId, chatId, (item) => ({...item, phase: "removing"}), () => this.#find(botId, chatId)?.phase === "removing");
        if (!marked.ok) {
            await this.#refresh([chat.sessionId]);
            // 没有会话可退役的（打不开、不是本插件的）索引里看不出来：记录没改成就是什么都没变。
            if (this.#listed(botId).some((item) => item.chatId === chatId)) return marked;
            this.#reportLeft(botId, chat, marked.detail);
        }
        this.#pushNow(botId);
        await this.#finishRemove(botId, chat);
        return {ok: true};
    }

    /** 退役之后：停下它派出去的，再从记录里拿掉。 */
    async #finishRemove(botId: string, chat: Chat): Promise<void> {
        const {signal, agent} = this.options;
        if (signal.aborted) return;
        if (ownSession(botId, chat)) await stopBelow(agent, chat.sessionId, signal, this.#warn);
        if (signal.aborted) return;
        const dropped = await this.#drop(botId, chat.chatId);
        if (!dropped.ok) this.#reportLeft(botId, chat, dropped.detail);
    }

    #reportLeft(botId: string, chat: Chat, detail: string): void {
        this.#warn("chat-remove-failed", `chat ${chat.chatId} of bot ${botId} was removed, but its record stays: ${detail}`, {bot: botId, chat: chat.chatId, detail});
    }

    /** 让这一场的会话退役；没做成交回码。读不懂的一项可能写着别的会话的 id：只从记录里拿掉，不去动那个会话。 */
    async #retire(botId: string, chat: Chat): Promise<string | null> {
        if (!ownSession(botId, chat)) return null;
        const failed = await retireSession(this.options.agent, chat.sessionId, this.#warn);
        if (failed !== null && !this.options.signal.aborted) this.#warn("chat-retire-failed", `retiring chat ${chat.chatId} of bot ${botId} failed: ${failed}`, {bot: botId, chat: chat.chatId, code: failed});
        return failed;
    }

    readonly #warn = (code: string, text: string, data: Readonly<Record<string, unknown>>): void => this.options.report("warn", code, text, data);

    /**
     * 删除 bot 时（bots.md 输出 23，提交点之后）与启动时收拾 bot 不在的那些：让它全部副聊天退役、停下派出去的，再把这个 bot 的一项整个拿掉
     * （bot id 不再分配，下一个序号不用留）。bot 已经不在列表里，不推 `chatsChanged`。交回做没做完：有一场退役不了、记录读不了时没做完，
     * 记录原样留着，下次启动再来。
     */
    async removeAll(botId: string): Promise<boolean> {
        const {chats} = this.#book(botId);
        this.#throttles.get(botId)?.close();
        this.#throttles.delete(botId);
        this.#pushed.delete(botId);
        if (this.#unreadable !== null) return false;
        if (!this.#books.has(botId)) return true;
        // 先同步记成删除中：写授权立刻收回，不等下面的写入。
        this.#books = new Map([...this.#books, [botId, {...this.#book(botId), chats: chats.map((chat) => ({...chat, phase: "removing" as const}))}]]);
        let done = true;
        for (const chat of chats) {
            if (this.options.signal.aborted) return false;
            if (await this.#retire(botId, chat) !== null) done = false;
            else if (ownSession(botId, chat)) await stopBelow(this.options.agent, chat.sessionId, this.options.signal, this.#warn);
        }
        if (!done || this.options.signal.aborted) return false;
        const dropped = await this.#write(({[botId]: _dropped, ...rest}) => rest, () => !this.#books.has(botId));
        if (!dropped.ok) this.#warn("chat-remove-failed", `bot ${botId} was removed, but its chat records stay: ${dropped.detail}`, {bot: botId, detail: dropped.detail});
        for (const chat of chats) {
            this.#entries.delete(chat.sessionId);
            this.options.unread.forgetSeen(seenKey(botId, chat.chatId));
        }
        return dropped.ok;
    }

    /** 还有没做完的新开（bot 不能用时留着）：Profile 目录变了再补做。 */
    unfinished(): boolean {
        return [...this.#books.values()].some((book) => book.chats.some((chat) => chat.phase === "creating" && chat.problem === null));
    }

    /**
     * 接着做上次没做完的（“状态与转换”）：`creating` 的接着新开，`removing` 的与已经退役、还没写下 `removing` 的接着删除。`orphans` 为真时一并收拾 bot 不在的那些；bot 记录
     * 里有读不出 id 的项时不给，免得把读不出的那个 bot 的聊天当成没主的。
     */
    async recover(options: {readonly orphans: boolean}): Promise<void> {
        if (this.#unreadable !== null) return;
        // 退役了没有要看索引。
        await this.#refreshing;
        const bots = new Map(this.#bots().map((bot) => [bot.id, bot]));
        for (const [botId, book] of this.#books) {
            const bot = bots.get(botId);
            if (bot === undefined) {
                if (options.orphans) await this.removeAll(botId);
                continue;
            }
            for (const chat of book.chats) {
                if (this.options.signal.aborted) return;
                if (chat.phase === "removing" || this.#retired(chat)) {
                    if (await this.#retire(botId, chat) === null) await this.#finishRemove(botId, chat);
                } else if (chat.phase === "creating" && chat.problem === null && this.options.main.availability(bot) === null) await this.#finishCreate(bot, chat);
            }
        }
    }

    /** `chatsChanged`（输出 7）。没有人听时不算内容，有人开始听时以那一刻的为准。 */
    onChanged(listener: (botId: string) => void): () => void {
        if (this.#listeners.size === 0) for (const bot of this.#bots()) this.#pushed.set(bot.id, JSON.stringify(this.#items(bot)));
        this.#listeners.add(listener);
        return () => void this.#listeners.delete(listener);
    }

    /** `botsChanged` 正要推出（主聊天的状态、未读变了也走这里）：合计以这一次推的为准，不再另推；`chatsChanged` 按间隔推。 */
    touch(): void {
        this.#summaries = this.#summaryText();
        for (const bot of this.#bots()) this.#trigger(bot.id);
    }

    /** 一场副聊天的状态变了：`chatsChanged` 按间隔推。 */
    healthChanged(botId: string): void {
        this.#trigger(botId);
    }

    #trigger(botId: string): void {
        if (this.#listeners.size === 0 || this.options.signal.aborted) return;
        let throttle = this.#throttles.get(botId);
        if (throttle === undefined) {
            throttle = new PushThrottle<void>({clock: this.options.clock, intervalMs: CHATS_PUSH_MS, compute: () => undefined, push: () => this.#emit(botId), failed: (error) => this.options.report("warn", "chats-push-failed", `notifying the chats of bot ${botId} failed: ${message(error)}`, {bot: botId})});
            this.#throttles.set(botId, throttle);
        }
        throttle.trigger();
    }

    /** 新开、收起、删除、看到：交回之前就推，不等间隔。 */
    #pushNow(botId: string): void {
        this.#checkSummaries();
        this.#emit(botId);
    }

    #emit(botId: string): void {
        const bot = this.#bots().find((item) => item.id === botId);
        if (bot === undefined || this.#listeners.size === 0) return;
        const content = JSON.stringify(this.#items(bot));
        if (this.#pushed.get(botId) === content) return;
        this.#pushed.set(botId, content);
        for (const listener of [...this.#listeners]) listener(botId);
    }

    #checkSummaries(): void {
        // `summaryChanged` 引起的 `touch` 会记下新的合计。
        if (this.#summaryText() !== this.#summaries) this.options.summaryChanged();
    }

    #summaryText(): string {
        return JSON.stringify(this.#bots().map((bot) => [bot.id, this.summary(bot.id)]));
    }

    #counted(botId: string, chat: Chat): Counted {
        return countRuns(this.#entries.get(chat.sessionId) ?? null, this.options.unread.seenOf(seenKey(botId, chat.chatId)));
    }

    #book(botId: string): Book {
        return this.#books.get(botId) ?? EMPTY;
    }

    /** 列得出来的：正在新开的与删除了的不列。 */
    #listed(botId: string): Chat[] {
        return this.#book(botId).chats.filter((chat) => this.#active(chat));
    }

    /** 会话已经退役：删到一半，记录还没跟上。 */
    #retired(chat: Chat): boolean {
        return this.#entries.get(chat.sessionId)?.retired === true;
    }

    #active(chat: Chat): boolean {
        return chat.phase === "active" && !this.#retired(chat);
    }

    #find(botId: string, chatId: string): Chat | null {
        return this.#book(botId).chats.find((chat) => chat.chatId === chatId) ?? null;
    }

    #locate(sessionId: string): {readonly botId: string; readonly chat: Chat} | null {
        for (const [botId, book] of this.#books) {
            const chat = book.chats.find((item) => item.sessionId === sessionId);
            if (chat !== undefined) return {botId, chat};
        }
        return null;
    }

    /** 重读几个会话的索引，读完看要不要推。 */
    #refresh(sessionIds: readonly string[]): Promise<void> {
        if (sessionIds.length === 0) return this.#refreshing;
        this.#refreshing = this.#refreshing.then(async () => {
            const read = await Promise.all(sessionIds.map(async (id) => [id, await this.options.agent.entry(id).catch(() => null)] as const));
            for (const [id, entry] of read) if (this.#locate(id) !== null) this.#entries.set(id, entry?.ok === true ? entry.value : null);
            this.#checkSummaries();
            for (const botId of new Set(sessionIds.map((id) => this.#locate(id)?.botId))) if (botId !== undefined) this.#trigger(botId);
        });
        return this.#refreshing;
    }

    #readActivity(): void {
        const next = new Map<string, {own: TreeActivity["own"]; running: number; waiting: number}>();
        for (const {id, state, root} of this.options.agent.activity()) {
            const tree = next.get(root) ?? {...IDLE};
            next.set(root, tree);
            // 留着的话只有用户能放行，对用户说来同样是在等他。
            const waiting = state !== "running";
            if (id === root) tree.own = waiting ? "waiting" : "running";
            else if (waiting) tree.waiting += 1;
            else tree.running += 1;
        }
        this.#activity = next;
    }

    /** 这个 bot 的副聊天的会话：删除中的、读不懂的不算。 */
    sessionIds(botId: string): string[] {
        return this.#book(botId).chats.filter((chat) => chat.phase !== "removing" && !this.#retired(chat) && chat.problem === null).map((chat) => chat.sessionId);
    }

    /** bot 换了岗位（bots.md 输出 27）：开着的几场当场换；关着的到下次打开时换（`#opened`）。 */
    async profileSwitched(bot: BotRecord): Promise<void> {
        await Promise.all(this.sessionIds(bot.id).filter((id) => this.options.agent.isOpen(id)).map((id) => this.#align(bot, id)));
    }

    /** 让一场副聊天用 bot 记录里的 Profile。没换成只写诊断，下次打开再换。 */
    async #align(bot: BotRecord, sessionId: string): Promise<void> {
        let failed: string | null;
        try {
            const changed = await this.options.agent.changeProfile(sessionId, bot.profile);
            failed = changed.ok ? null : changed.code;
        } catch (error) {
            failed = message(error);
        }
        if (failed !== null && !this.options.signal.aborted) this.#warn("chat-profile-not-switched", `session ${sessionId} of bot ${bot.id} does not use ${bot.profile} yet: ${failed}`, {bot: bot.id, session: sessionId, code: failed});
    }

    /** 副聊天每次实际打开（输出 5）；主聊天的在 `main.ts` 记。 */
    #opened({sessionId, openMs, events, profile}: OwnedSessionOpened): void {
        const found = this.#locate(sessionId);
        if (found === null) return;
        // 关着时 bot 换过岗位：在这个回调里同步发，排在引起这次打开的那条指令之前，它看到的已是新岗位。
        const bot = this.#bots().find((item) => item.id === found.botId);
        if (bot !== undefined && bot.profile !== profile && found.chat.phase !== "removing" && !this.#retired(found.chat) && this.options.main.availability(bot) === null) void this.#align(bot, sessionId);
        const data = {bot: found.botId, chat: found.chat.chatId, session: sessionId, events, ms: openMs};
        this.options.report("info", "chat-opened", `opened chat ${found.chat.chatId} of bot ${found.botId}: ${String(events)} events, ${String(openMs)} ms`, data);
        if (openMs > SLOW_OPEN_MS) this.options.report("warn", "chat-open-slow", `opening chat ${found.chat.chatId} of bot ${found.botId} took ${String(openMs)} ms, more than ${String(SLOW_OPEN_MS)}`, data);
    }

    // ---- 记录的读写 ----

    /** 记录能不能用：上次读不到的再读一次（磁盘可能好了），仍读不到交回失败、不改写它。 */
    async #ready(): Promise<StorageFailed | null> {
        if (this.#unreadable !== null && this.#handle !== null) {
            await this.#read();
            if (this.#unreadable === null) await this.#refresh([...this.#books.values()].flatMap((book) => book.chats.map((chat) => chat.sessionId)));
        }
        return this.#unreadable === null ? null : {ok: false, code: "storage-failed", detail: this.#unreadable};
    }

    async #read(): Promise<void> {
        const read = await this.#handle!.read();
        switch (read.status) {
            case "ok":
                this.#adopt(read.value, true);
                return;
            case "missing":
                this.#adopt({bots: {}}, true);
                return;
            case "error":
                this.#unreadable = `${read.code}: ${read.detail}`;
                return;
            default:
                this.#unreadable = `${read.status}: ${read.detail}`;
        }
    }

    /** 内存换成存着的那份。`diagnose`：逐项的坏处只在读记录时报，不在每次写入后重报。 */
    #adopt(stored: Stored, diagnose = false): void {
        const invalid = (botId: string, detail: string): void => {
            if (diagnose) this.options.report("warn", "chat-record-invalid", `a chat record of bot ${botId} can't be used: ${detail}`, {bot: botId, detail});
        };
        this.#books = new Map(Object.entries(stored.bots).map(([botId, raw]) => [botId, parseBook(botId, raw, (detail) => invalid(botId, detail))]));
        this.#unreadable = null;
    }

    /** 改一个 bot 的那一项；`change` 收到的是原样的数据，没认的字段与别的聊天都在里面。 */
    #change(botId: string, change: (current: {nextSeq: number; chats: unknown[]}) => Record<string, unknown>, done: () => boolean): Promise<{readonly ok: true} | StorageFailed> {
        return this.#write((bots) => {
            const raw = bots[botId];
            return {...bots, [botId]: change(raw === undefined ? {nextSeq: 1, chats: []} : raw as {nextSeq: number; chats: unknown[]})};
        }, done);
    }

    #patch(botId: string, chatId: string, change: (item: Record<string, unknown>) => Record<string, unknown>, done: () => boolean): Promise<{readonly ok: true} | StorageFailed> {
        return this.#change(botId, (current) => ({...current, chats: current.chats.map((item) => (rawChatId(item) === chatId ? change(item as Record<string, unknown>) : item))}), done);
    }

    async #drop(botId: string, chatId: string): Promise<{readonly ok: true} | StorageFailed> {
        const chat = this.#find(botId, chatId);
        const dropped = await this.#change(botId, (current) => ({...current, chats: current.chats.filter((item) => rawChatId(item) !== chatId)}), () => this.#find(botId, chatId) === null);
        if (dropped.ok && chat !== null) {
            this.#entries.delete(chat.sessionId);
            this.options.unread.forgetSeen(seenKey(botId, chatId));
        }
        return dropped;
    }

    /** 条件保存，成功后内存换成写下的那份。写入结果不确定时重读，以 `done` 判写没写下。 */
    async #write(change: (bots: Record<string, unknown>) => Record<string, unknown>, done: () => boolean): Promise<{readonly ok: true} | StorageFailed> {
        const updated = await this.#handle!.update((current) => ({bots: change(current?.bots ?? {})}));
        if (updated.ok) {
            this.#adopt(updated.value);
            return {ok: true};
        }
        const failed: StorageFailed = {ok: false, code: "storage-failed", detail: `${updated.code}: ${updated.detail}`};
        if (updated.code !== "unknown-outcome") return failed;
        const read = await this.#handle!.read();
        if (read.status !== "ok" && read.status !== "missing") return failed;
        this.#adopt(read.status === "ok" ? read.value : {bots: {}});
        return done() ? {ok: true} : failed;
    }
}

/** 模式扩展的 id（agent/modes.md）：插件之间只能 `import type`，这里照它写一份；写错了抄不到模式，`chats.test.ts` 看着。 */
const AGENT_MODES = "nbook.agent.modes";

/** 会话 id 是不是这个 bot 这个聊天 id 该有的那一个。 */
const ownSession = (botId: string, chat: Pick<Chat, "chatId" | "sessionId">): boolean => chat.sessionId === chatSessionId(botId, Number(chat.chatId.slice(1)));

const rawChatId = (item: unknown): unknown => (typeof item === "object" && item !== null ? (item as {chatId?: unknown}).chatId : undefined);

function parseBook(botId: string, raw: unknown, invalid: (detail: string) => void): Book {
    if (!Value.Check(BookSchema, raw)) {
        invalid("the entry of this bot is malformed");
        return {nextSeq: 1, chats: [], broken: true};
    }
    const chats: Chat[] = [];
    for (const item of raw.chats) {
        const chat = parseChat(botId, item);
        if (chat === null || chats.some((other) => other.chatId === chat.chatId)) {
            invalid(chat === null ? "an item without a readable chat id and session id" : `${chat.chatId} appears twice`);
            continue;
        }
        if (chat.problem !== null) invalid(`${chat.chatId}: ${chat.problem}`);
        chats.push(chat);
    }
    return {nextSeq: raw.nextSeq, chats, broken: false};
}

/**
 * 一项聊天（输出 9）。聊天 id 与会话 id 读不出的交回 null。会话 id 必须是这个 bot 这个聊天 id 的那一个：记录被改成指向别的会话时，写授权
 * 不能跟着给出去。读不懂的一项仍认 `removing`：能删除，删到一半也接得上。
 */
function parseChat(botId: string, raw: unknown): Chat | null {
    const chatId = rawChatId(raw);
    if (typeof chatId !== "string" || !CHAT_ID.test(chatId)) return null;
    const item = raw as Readonly<Record<string, unknown>>;
    if (typeof item.sessionId !== "string") return null;
    const valid = Value.Check(ChatSchema, raw) && ownSession(botId, raw);
    if (valid && item.backend === undefined) return {...(raw as unknown as Omit<Chat, "problem">), problem: null};
    return {
        chatId, sessionId: item.sessionId, createdAt: Number.isSafeInteger(item.createdAt) ? item.createdAt as number : 0, folded: item.folded === true, project: typeof item.project === "string" ? item.project : null,
        phase: item.phase === "removing" ? "removing" : "active", problem: valid ? "unsupported-backend" : "record-invalid",
    };
}
