/**
 * bot 的主对话（docs/specs/bots/main-conversation.md）：读会话头、建、持有，持有状态与长会话的指标，bot 能不能用（输出 10）。
 *
 * 同一个 bot 的 `ensure` 与持有中的重判排成一条 Promise 链：并发的调用依次跑，后到的看到已持有就交回同一个结果。停止信号一到就封住：
 * 不再开始新的一步、不再排重试；在途的一步做完后，迟到交回的持有立即放掉（bots.md“时序与寿命”）。
 *
 * 能不能用每次现判、不存结论：每次 `ensure` 先看 Profile 目录；建的结果；每次持有成功之后读一次快照（实际打开、复用、刚建一律）；持有
 * 中订阅主对话的帧，Profile 不能用的诊断帧到了就在链上重读快照再判。判出不可用就放掉持有、退订帧。
 *
 * 岗位以 bot 记录为准（输出 11）：每次持有成功之后读到的快照里 Profile 与记录不同，就先换成记录里的再判。换岗位（bots.md 输出 27）因此
 * 只要写下记录就算数，会话没跟上的下次持有时补上。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {SessionUnavailable} from "@notnotype/nb-harness/kit/sessions";
import type {SessionHold} from "@notnotype/nb-harness/kit/sessions";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";

import {BOTS_PLUGIN, mainSessionId} from "../shared/contracts";
import type {BotUnavailable, MainState} from "../shared/contracts";
import {retireSession, stopBelow} from "./retire";
import type {BotRecord} from "./store";

/** `hold` 得 `session-busy` 时多久再试（main-conversation.md 输出 2）。 */
export const BUSY_RETRY_MS = 5_000;
/** 打开超过这么久写 `bots.main-open-slow`（输出 6）。 */
export const SLOW_OPEN_MS = 2_000;

export type EnsureResult = {readonly ok: true; readonly sessionId: string} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

export interface MainConversationsOptions {
    readonly agent: AgentService;
    readonly clock: RuntimeClock;
    readonly report: (level: "info" | "warn", code: string, message: string, data: Readonly<Record<string, unknown>>) => void;
    /** 某个 bot 的持有状态变了。 */
    readonly changed: () => void;
    /** 持有了某个 bot 的主对话（之后开始数未读）。只在判过能用之后调。 */
    readonly held?: (bot: BotRecord) => void;
    /** 已持有的主对话因 bot 不可用被放掉了（之后不再数未读，输出 10）。 */
    readonly released?: (bot: BotRecord) => void;
}

/** 持有中收到这几种诊断帧时重读快照再判（输出 10 的“持有中”）：Profile 丢了、重新装配失败、运行发现缺必需工具。 */
const RECHECK_DIAGNOSTICS = new Set(["unknown-profile", "dependency-missing", "tools-missing"]);

/** 一份持有：会话表的持有与这份持有期间对帧的订阅，放掉时一起收。 */
interface Held {
    readonly hold: SessionHold;
    readonly unsubscribe: () => void;
}

/** 封住之后到的 `ensure`：`nbook.bots` 正在停止。 */
export class BotsStopping extends Error {
    constructor() {
        super("nbook.bots is stopping");
        this.name = "BotsStopping";
    }
}

/** 删除之后的 bot（bots.md 输出 23 的第 5 步）：`ensure` 得它，重判不再做。 */
const RETIRED: EnsureResult = {ok: false, code: "unknown-bot"};

/**
 * 以用户的身份停下主对话正在跑的一轮（bots.md 输出 23 的第 3 步，agent/sessions.md 输出 21）：门面缺省的发出者是宿主，内核只让宿主停
 * 自己开的运行，主对话的轮次多是用户经远程发话开的。`running()` 里没有它时不调：停一个没打开的会话会冷打开整份日志。
 *
 * 停的是读快照时在跑的那一轮（带 `runId`），缓冲区缺省一并清空；等审批、提问的那一轮由内核随它结算，这里不另发 `resolve`。没停下
 * （`aborted: false`）时：这一轮在读快照之后自己收口了、会话也不再在跑就算停下了；这一轮正在收口就等它收口完再判；又在跑的是别的一轮
 * （别处在这期间发了话）就算停不下。
 * 停不下时交回原因（码或错误的说明），不抛。
 */
async function stopRun(agent: Pick<AgentService, "running" | "session">, sessionId: string, commandId: string): Promise<{readonly ok: true} | {readonly ok: false; readonly detail: string}> {
    if (!agent.running().includes(sessionId)) return {ok: true};
    try {
        const session = agent.session(sessionId, {asUser: true});
        const {status} = await session.snapshot();
        if (status.state === "idle") return {ok: true};
        if (status.state === "broken") return {ok: false, detail: status.code};
        const aborted = await session.abort({commandId, runId: status.runId});
        if (!aborted.ok) return {ok: false, detail: aborted.code};
        if (aborted.value.aborted || !agent.running().includes(sessionId)) return {ok: true};
        // 这一轮正在写收口批时内核同样交回 `aborted: false`（不再受理停止），而会话还算在跑：快照里仍是它就等它收口再判。
        // 收口批可能紧接着开下一轮（收口期间受理的话），所以等完仍在跑就是别的一轮。
        const again = (await session.snapshot()).status;
        if (again.state === "idle") return {ok: true};
        if (again.state === "broken") return {ok: false, detail: again.code};
        if (again.runId === status.runId) {
            await session.waitRun(status.runId);
            if (!agent.running().includes(sessionId)) return {ok: true};
        }
        return {ok: false, detail: "主对话在停的时候又开了一轮"};
    } catch (error) {
        return {ok: false, detail: error instanceof Error ? error.message : String(error)};
    }
}

/** 删除 bot 时停下主对话在跑的一轮。 */
export const stopMainRun = (agent: Pick<AgentService, "running" | "session">, botId: string): ReturnType<typeof stopRun> => stopRun(agent, mainSessionId(botId), `bot-remove-${botId}-${randomUUID()}`);

export class MainConversations {
    readonly #states = new Map<string, MainState>();
    /** 删除了的 bot：之后到的 `ensure` 得 `unknown-bot`，链上排着的重判不再做。 */
    readonly #retired = new Set<string>();
    readonly #holds = new Map<string, Held>();
    readonly #chains = new Map<string, Promise<unknown>>();
    readonly #retries = new Map<string, () => void>();
    /**
     * 这次启动以来换过岗位的 bot 此刻的 Profile。链上排着的步骤、忙碌重试与帧的监听拿着排队那一刻的 bot 记录，轮到时换成这里的，
     * 免得按旧岗位把会话换回去。
     */
    readonly #profiles = new Map<string, string>();
    readonly #stopping = new AbortController();

    constructor(private readonly options: MainConversationsOptions) {}

    get #sealed(): boolean {
        return this.#stopping.signal.aborted;
    }

    state(botId: string): MainState {
        return this.#states.get(botId) ?? {state: "none"};
    }

    /**
     * 确保主对话在、已持有（输出 1）。`create: false` 是启动时的后台任务（输出 2）：还没有主对话的不建，留给 `ensureMain`。封住之后抛
     * `BotsStopping`。
     */
    ensure(bot: BotRecord, options: {readonly create: boolean} = {create: true}): Promise<EnsureResult> {
        if (this.#sealed) return Promise.reject(new BotsStopping());
        if (this.#retired.has(bot.id)) return Promise.resolve(RETIRED);
        return this.#enqueue(bot.id, () => this.#ensure(this.#latest(bot), options.create));
    }

    #latest(bot: BotRecord): BotRecord {
        const profile = this.#profiles.get(bot.id);
        return profile === undefined || profile === bot.profile ? bot : {...bot, profile};
    }

    /**
     * 换岗位的第一步（bots.md 输出 27），在写记录之前：主对话已持有就当场换，没换成交回码、什么都没变。没持有的交回 null：打开它时
     * 按记录换。
     */
    switchHeld(botId: string, profile: string): Promise<string | null> {
        if (this.#sealed) return Promise.reject(new BotsStopping());
        return this.#enqueue(botId, async () => {
            if (this.#sealed) throw new BotsStopping();
            if (!this.#holds.has(botId)) return null;
            const changed = await this.options.agent.changeProfile(mainSessionId(botId), profile);
            return changed.ok ? null : changed.code;
        });
    }

    /** 新岗位写进记录之后：重判能不能用。已持有的重读快照，不可用的重新持有。还没有主对话的不建。 */
    async profileSwitched(bot: BotRecord): Promise<void> {
        this.#profiles.set(bot.id, bot.profile);
        if (this.#sealed) return;
        await this.#enqueue(bot.id, async () => {
            if (this.#sealed || this.#retired.has(bot.id)) return;
            const held = this.#holds.get(bot.id);
            if (held !== undefined) await this.#recheck(this.#latest(bot), held.hold);
            else if (this.state(bot.id).state === "unavailable") await this.#ensure(this.#latest(bot), false);
        });
    }

    #enqueue<T>(botId: string, step: () => Promise<T>): Promise<T> {
        const previous = this.#chains.get(botId) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(step);
        this.#chains.set(botId, next);
        return next;
    }

    /** 停止信号：同步封住，取消排着的重试。 */
    seal(): void {
        this.#stopping.abort();
        for (const cancel of this.#retries.values()) cancel();
        this.#retries.clear();
    }

    /**
     * bot 删除了（bots.md 输出 23 的第 5 步，main-conversation.md“时序与寿命”）：同步封住这个 bot、取消它的忙碌重试，再排在它的链上让主对话
     * 退役、停下它派出去的，放掉持有、清掉状态。已经排在链上的 `ensure` 先做完，所以它拿到的持有也在这一步放掉。先退役后放掉持有：会话
     * 开着，不用再打开一遍。交回退役做没做成；封住之后不做（`nbook.agent` 也在停），留给下次启动。
     */
    retire(bot: BotRecord): Promise<boolean> {
        this.#retired.add(bot.id);
        this.#retries.get(bot.id)?.();
        this.#retries.delete(bot.id);
        return this.#enqueue(bot.id, async () => {
            const {agent, report} = this.options;
            const sessionId = mainSessionId(bot.id);
            const warn = (code: string, text: string, data: Readonly<Record<string, unknown>>): void => report("warn", code, text, data);
            const failed = this.#sealed ? "stopping" : await retireSession(agent, sessionId, warn);
            // 中途才封住的失败是放手，不是退役不了。
            if (failed === null) await stopBelow(agent, sessionId, this.#stopping.signal, warn);
            else if (!this.#sealed) warn("main-retire-failed", `retiring the main chat of bot ${bot.id} failed: ${failed}`, {bot: bot.id, code: failed});
            this.#drop(bot);
            this.#states.delete(bot.id);
            return failed === null;
        });
    }

    /** 停止：等在途的一步做完，再放掉全部持有。 */
    async stop(): Promise<void> {
        this.seal();
        await Promise.allSettled([...this.#chains.values()]);
        for (const held of this.#holds.values()) {
            held.unsubscribe();
            held.hold.release();
        }
        this.#holds.clear();
    }

    /**
     * 目录变化后的重判（输出 10 的“重判”）：排在这个 bot 的链上，轮到时只重判不可用的与已持有的。`none`、`opening`、`failed` 不因目录
     * 变化重试，等下一次 `ensureMain`：目录通知也来自工具与扩展的发布、撤回，`failed` 的主对话每次重试都要整份回放日志。轮到时才看状态，
     * 在它之前排着的 `ensure` 已经做完，看到的是那一步的结果。没有重判时交回 null。封住之后抛 `BotsStopping`。
     */
    recheck(bot: BotRecord): Promise<EnsureResult | null> {
        if (this.#sealed) return Promise.reject(new BotsStopping());
        return this.#enqueue(bot.id, async () => {
            if (this.#retired.has(bot.id)) return null;
            if (!this.#holds.has(bot.id) && this.state(bot.id).state !== "unavailable") return null;
            return this.#ensure(this.#latest(bot), false);
        });
    }

    async #ensure(bot: BotRecord, create: boolean): Promise<EnsureResult> {
        const sessionId = mainSessionId(bot.id);
        // 删除之后才轮到的（例如忙碌重试排上的）：不再持有。
        if (this.#retired.has(bot.id)) return RETIRED;
        // 封住之后轮到的一步不再开始新的工作（bots.md“时序与寿命”），连目录也不查：服务端停止时 `nbook.agent` 同时在停，查目录可能抛它
        // 停止中的错误；目录恰好变了还会放掉持有、推变化。已持有的照旧交回（停止随后放掉）。
        if (this.#sealed) {
            if (this.#holds.has(bot.id)) return {ok: true, sessionId};
            throw new BotsStopping();
        }
        // 目录这一步每次都判，已持有的也判（目录变化的重判正是经这里放掉持有）；快照只在持有成功之后读，已持有的快照变化由帧触发。
        const unavailable = this.availability(bot);
        if (unavailable !== null) return this.#unavailable(bot, unavailable);
        if (this.#holds.has(bot.id)) return {ok: true, sessionId};
        this.#retries.get(bot.id)?.();
        this.#retries.delete(bot.id);
        // 从 unavailable 重判时不推 opening（输出 10、“状态与转换”）：外面看到的离开 unavailable 都是判过的结果，界面据此自动重开不会
        // 自己引起下一轮。
        const recheck = this.state(bot.id).state === "unavailable";
        // 后台任务只把已有主对话的 bot 带到 opening（main-conversation.md“状态与转换”）：读到会话头之前不改状态。
        if (create && !recheck) this.#set(bot.id, {state: "opening"});
        for (;;) {
            const header = await this.options.agent.header(sessionId);
            if (header.ok) {
                const owner = header.value.owner;
                if (owner?.plugin !== BOTS_PLUGIN || owner.id !== bot.id) return this.#fail(bot, {ok: false, code: "owner-mismatch"});
                if (!recheck) this.#set(bot.id, {state: "opening"});
                // 补只有会话头的日志要按会话头里的 Profile 建：换过岗位之后它与记录不同，内核比对不上。
                return this.#hold(bot, create ? header.value.profile : null);
            }
            if (header.code !== "session-not-found") return this.#fail(bot, failure(header));
            if (!create) {
                // 能用了、但还没有主对话：回到 none，等 ensureMain 建。
                if (recheck) this.#set(bot.id, {state: "none"});
                return {ok: false, code: "session-not-found"};
            }
            if (this.#sealed) throw new BotsStopping();
            const created = await this.options.agent.create({profile: bot.profile, id: sessionId, owner: {id: bot.id}});
            // 别处刚建了：回去读会话头，按归属判断。
            if (!created.ok && created.code === "session-exists") continue;
            if (!created.ok) return this.#createFailed(bot, created);
            return this.#hold(bot, null);
        }
    }

    /**
     * 不打开会话就判得出的不可用（副聊天也按它判）：bot 记录里这一项不能用（bots.md 输出 6），或目录这一步（输出 10 的判定表“目录里”的
     * 几行）。能用为 null。Profile 状态是 `error` 的继续用上一次的包，算能用。
     */
    availability(bot: BotRecord): BotUnavailable | null {
        if (bot.problem !== undefined) return {code: bot.problem, profile: bot.profile};
        const entry = this.options.agent.profiles().find((profile) => profile.key === bot.profile);
        if (entry === undefined) return {code: "unknown-profile", profile: bot.profile};
        if (entry.status === "unavailable") return {code: "profile-unavailable", profile: bot.profile, ...(entry.problem === undefined ? {} : {problem: entry.problem})};
        return null;
    }

    /** 判出不可用：已持有就放掉，记 unavailable，交回 `bot-unavailable`。 */
    #unavailable(bot: BotRecord, reason: BotUnavailable): EnsureResult {
        this.#drop(bot);
        this.#set(bot.id, {state: "unavailable", ...reason});
        return {ok: false, code: "bot-unavailable", detail: reason};
    }

    /** 放掉已持有的主对话：先从表里摘掉（之后到的帧与重判都认不出它），再退订、放掉持有，最后通知停止数未读。 */
    #drop(bot: BotRecord): void {
        const held = this.#holds.get(bot.id);
        if (held === undefined) return;
        this.#holds.delete(bot.id);
        held.unsubscribe();
        held.hold.release();
        this.options.released?.(bot);
    }

    /**
     * `repair`：持有得 `session-incomplete`（日志只有会话头）时可以按这个 Profile 建一次去补（main-conversation.md 输出 9）。只有
     * `ensureMain` 给；后台任务与补过一次之后都不给，所以至多建一次，补不上就交回那个码。
     */
    async #hold(bot: BotRecord, repair: string | null): Promise<EnsureResult> {
        const sessionId = mainSessionId(bot.id);
        if (this.#sealed) throw new BotsStopping();
        const held = await this.options.agent.hold(sessionId);
        if (!held.ok && held.code === "session-incomplete" && repair !== null) {
            // 内核比对会话头：对上就补成完整的会话，对不上得 session-incomplete、文件不动。
            const created = await this.options.agent.create({profile: repair, id: sessionId, owner: {id: bot.id}});
            // 会话头里是换掉之前的岗位、它又已经没有了：现在的岗位没问题，说不得它不能用，照旧报补不上。
            if (!created.ok) return repair === bot.profile ? this.#createFailed(bot, created) : this.#fail(bot, failure(held));
            return this.#hold(bot, null);
        }
        if (!held.ok) {
            if (held.code === "session-busy" && !this.#sealed) {
                this.#retries.set(bot.id, this.options.clock.schedule(() => {
                    this.#retries.delete(bot.id);
                    // 停止信号会取消这次重试；ensure 自己也拒绝封住之后的调用。
                    void this.ensure(bot, {create: false}).catch(() => undefined);
                }, BUSY_RETRY_MS));
            }
            return this.#fail(bot, failure(held));
        }
        if (this.#sealed) {
            held.value.release();
            throw new BotsStopping();
        }
        // 持有后先判、判过才算持有（输出 10）：先订阅帧、再读快照。反过来的话，读快照与订阅之间到的诊断帧（例如 Profile 恰在这时
        // 被撤回）谁都收不到，会话已只读而 bot 记成 held。订阅期间到的帧只把重判排在链上，等这一步走完才跑，所以早到的也不会漏。
        // 判过之前不进 `#holds`、不推 held、不调 `held()`（开始数未读）、不写 main-opened：不可用的这次持有对外从没发生过。
        //
        // “先订阅”靠的是会话表里两条链的先后，不是调用先后本身：同进程视图的 `subscribe` 立即交回，真正挂到内核上要等会话表取到会话
        // （kit/sessions/table.ts 的 `#subscribe` 里 `#acquire` 之后）；`snapshot()` 同样先 `#acquire` 再读。两边等的层数相同，按调用
        // 先后排队，所以订阅先挂上、读快照在后。会话表若在挂接之前多等一步，这个先后就不成立了。门面上没有“挂上之后才交回”的订阅入口
        // （会话表的 `subscribeOpened` 只给远程层），所以改动会话表的订阅时要守住它；bots.test.ts 用真实会话表测读快照途中到的帧不漏。
        const session = this.options.agent.session(sessionId);
        const unsubscribe = session.subscribe((frame) => {
            if (frame.type !== "diagnostic" || !RECHECK_DIAGNOSTICS.has(frame.diagnostic.code)) return;
            void this.#enqueue(bot.id, () => this.#recheck(this.#latest(bot), held.value)).catch((error: unknown) => {
                this.options.report("warn", "main-recheck-failed", `重判 bot ${bot.id} 能不能用时出错：${error instanceof Error ? error.message : String(error)}`, {bot: bot.id});
            });
        });
        const {read, refused} = await this.#aligned(bot, session);
        if (this.#sealed) {
            unsubscribe();
            held.value.release();
            throw new BotsStopping();
        }
        const snapshot = this.#readable(bot, read);
        const reason = refused ?? readOnlyReason(bot, snapshot?.readOnly ?? null);
        if (reason !== null) {
            unsubscribe();
            held.value.release();
            return this.#unavailable(bot, reason);
        }
        this.#holds.set(bot.id, {hold: held.value, unsubscribe});
        this.#set(bot.id, {state: "held"});
        this.options.held?.(bot);
        if (held.value.opened !== null) this.#measured(bot, held.value.opened, snapshot?.head ?? null);
        return {ok: true, sessionId};
    }

    /** 持有中收到诊断帧之后（排在链上）：还是同一份持有才重读快照再判；读不到快照时不动（写诊断）。 */
    async #recheck(bot: BotRecord, hold: SessionHold): Promise<void> {
        if (this.#sealed || this.#holds.get(bot.id)?.hold !== hold) return;
        const {read, refused} = await this.#aligned(bot, this.options.agent.session(mainSessionId(bot.id)));
        if (this.#sealed || this.#holds.get(bot.id)?.hold !== hold) return;
        const reason = refused ?? readOnlyReason(bot, this.#readable(bot, read)?.readOnly ?? null);
        if (reason !== null) this.#unavailable(bot, reason);
    }

    /**
     * 读快照；会话用的 Profile 与 bot 记录不同（换岗位之后没跟上、以前的版本换过）时先换成记录里的，再读一次（输出 11）。记录里的
     * Profile 解析不到或装不起来时 `refused` 是不可用的原因。别的失败（正在跑、日志写不进去）写诊断、照会话现在的样子判，下次持有再换。
     */
    async #aligned(bot: BotRecord, session: MainSession): Promise<{readonly read: SnapshotRead; readonly refused: BotUnavailable | null}> {
        const read = await readSnapshot(session);
        if (this.#sealed || !read.ok || read.value.profile.id === bot.profile) return {read, refused: null};
        const changed = await this.options.agent.changeProfile(mainSessionId(bot.id), bot.profile);
        if (this.#sealed) return {read, refused: null};
        if (changed.ok) return {read: await readSnapshot(session), refused: null};
        if (changed.code === "unknown-profile") return {read, refused: {code: "unknown-profile", profile: bot.profile}};
        if (changed.code === "profile-invalid" || changed.code === "dependency-missing" || changed.code === "dependency-cycle") return {read, refused: {code: "profile-invalid", profile: bot.profile}};
        this.options.report("warn", "main-profile-not-switched", `the main chat of bot ${bot.id} still uses ${read.value.profile.id} instead of ${bot.profile}: ${changed.code}`, {bot: bot.id, code: changed.code});
        return {read, refused: null};
    }

    /**
     * 读快照的结果：读到交回快照；读不到时这一次按能用算（只少这一次检查，输出 10），写 `bots.main-snapshot-unreadable` 后交回 null。
     * 封住之后不调它：停止中读不到是预期的，不写诊断。
     */
    #readable(bot: BotRecord, read: SnapshotRead): Snapshot | null {
        if (read.ok) return read.value;
        const {error} = read;
        const code = error instanceof SessionUnavailable ? error.code : "error";
        const message = error instanceof Error ? error.message : String(error);
        this.options.report("warn", "main-snapshot-unreadable", `读 bot ${bot.id} 的主对话快照失败，这一次按能用算：${message}`, {bot: bot.id, code});
        return null;
    }

    /** 实际打开了会话（不是复用已开的）才记（输出 6）。事件数取持有后判定时读的那份快照，读不到为 null。 */
    #measured(bot: BotRecord, ms: number, head: number | null): void {
        const sessionId = mainSessionId(bot.id);
        const data = {bot: bot.id, session: sessionId, events: head, ms};
        this.options.report("info", "main-opened", `打开了 bot ${bot.id} 的主对话：${String(head)} 个事件，${String(ms)} 毫秒`, data);
        if (ms > SLOW_OPEN_MS) this.options.report("warn", "main-open-slow", `打开 bot ${bot.id} 的主对话用了 ${String(ms)} 毫秒，超过 ${String(SLOW_OPEN_MS)}`, data);
    }

    /** 建失败：目录里有、却解析不到（提供方入口激活失败）或装配不了时按同名的码记不可用（输出 10），别的码记 failed。 */
    #createFailed(bot: BotRecord, created: {readonly ok: false; readonly code: string; readonly detail?: unknown}): EnsureResult {
        if (created.code === "unknown-profile" || created.code === "profile-invalid") return this.#unavailable(bot, {code: created.code, profile: bot.profile});
        return this.#fail(bot, failure(created));
    }

    #fail(bot: BotRecord, result: {readonly ok: false; readonly code: string; readonly detail?: unknown}): EnsureResult {
        this.#set(bot.id, {state: "failed", code: result.code});
        return result;
    }

    /** 没变就不推：按整个状态比，`failed` 的码、`unavailable` 的原因变了也推。 */
    #set(botId: string, state: MainState): void {
        const before = this.#states.get(botId);
        if (before !== undefined && JSON.stringify(before) === JSON.stringify(state)) return;
        this.#states.set(botId, state);
        this.options.changed();
    }
}

/**
 * 持有后快照只读的原因换成不可用的原因（输出 10 的判定表“持有后”的几行）。`reassembly-failed`（宿主重新装配时出错）不算 Profile
 * 不能用：照旧 held，会话自己显示只读。
 */
function readOnlyReason(bot: BotRecord, readOnly: {readonly code: string} | null): BotUnavailable | null {
    switch (readOnly?.code) {
        case "unknown-profile":
            return {code: "unknown-profile", profile: bot.profile};
        case "tools-missing":
            return {code: "profile-unavailable", profile: bot.profile, problem: {code: "tools-missing"}};
        case "dependency-missing":
            return {code: "profile-invalid", profile: bot.profile};
        default:
            return null;
    }
}

type MainSession = ReturnType<AgentService["session"]>;
type Snapshot = Awaited<ReturnType<MainSession["snapshot"]>>;
type SnapshotRead = {readonly ok: true; readonly value: Snapshot} | {readonly ok: false; readonly error: unknown};

/** 读一次快照，读失败也 resolve（交给 `#readable` 判封住之后再写诊断）。 */
const readSnapshot = (session: MainSession): Promise<SnapshotRead> => session.snapshot().then((value): SnapshotRead => ({ok: true, value}), (error: unknown): SnapshotRead => ({ok: false, error}));

const failure = (result: {readonly code: string; readonly detail?: unknown}): {readonly ok: false; readonly code: string; readonly detail?: unknown} => ({ok: false, code: result.code, ...(result.detail === undefined ? {} : {detail: result.detail})});
