/**
 * 未读与“看到”（docs/specs/bots/main-conversation.md 的未读）。
 *
 * 只存“看到”的 seq（插件存储的 `bots-seen`，应用级，只进不退）。未读在内存里算：每个 bot 留一张“看到之后的计数消息 seq”的升序表，
 * 未读数就是它的长度。计数消息是一次模型回复的最终那一条（`assistant` 事件里不带工具调用的）；在线计数与补数用同一个判定。
 *
 * 持有主对话之后开始跟：先订阅日志帧、攒着，再从“看到”之后按页读日志补数，两边按 seq 去重。补完之前未读为 null。有归属的会话不改写
 * 历史（agent/sessions.md 输出 26），seq 在当前路径上只增不减，所以按 seq 算是稳的。
 *
 * bot 不可用而放掉持有时（main-conversation.md 输出 10）冻结：已数完的那份计数与最后一句话留着给 `item` 用，界面上的未读与 `last` 不因
 * 不可用而变；恢复后重新持有、新一轮数完才换成新的，数完之前（含补数失败）照旧显示冻结的那份。
 *
 * 最后一句话（bots.md 输出 7 的 `last`）同样只在内存：在线收到计数消息就换；补数时“看到”之后那段有计数消息，取最后一条，那段是空的
 * （都看过了）就从日志尾部往前至多 `TAIL` 条里找，找不到为 null。不存进“看到”的记录：存了要和几个窗口的写入合并，旧记录还没有它。
 */

import {Type} from "typebox";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {mainSessionId} from "../shared/contracts";
import type {BotLast} from "../shared/contracts";
import {messageSummary} from "./summary";

/**
 * 键：主聊天是 bot id，副聊天是 `<bot id>/<聊天 id>`（chats.md“副作用与数据”）。只有主对话的版本写的 schema 对别的键不核对、写入时原样
 * 带着，所以加这种键不升版本，装回旧版本也读得了。
 */
const SEEN_KEY = "^[a-z0-9-]{1,40}(/c[1-9][0-9]*)?$";
const SEEN_RECORD = defineRecord({key: "bots-seen", scope: "user", locality: "shared", version: 1, maxBytes: MAX_RECORD_MAX_BYTES, schema: Type.Object({seen: Type.Record(Type.String({pattern: SEEN_KEY}), Type.Integer({minimum: 0}))})});
type Seen = {seen: Record<string, number>};

/** 补数时一页读多少条。 */
const PAGE = 1_000;
/** 找最后一句话时从日志尾部往前至多读多少条：读取有界，再往前的找不到就算没有。 */
const TAIL = 200;

/** 一条计数消息：模型回复的最终那一条（不带工具调用的 `assistant`）。中间调工具的几条在界面上折在这一轮里，不算。 */
export const countsAsMessage = (event: LogEvent): boolean => event.type === "assistant" && ((event.data as {toolCalls?: readonly unknown[]}).toolCalls?.length ?? 0) === 0;

export interface UnreadItem {
    readonly unread: number | null;
    readonly latestSeq: number;
    readonly seenSeq: number;
    readonly last: BotLast | null;
}

/** 一条计数消息的摘要；`seq` 只在内存里比新旧。 */
type LastMessage = BotLast & {readonly seq: number};
const lastOf = (event: LogEvent): LastMessage => ({seq: event.seq, at: event.at, text: messageSummary((event.data as {content?: Parameters<typeof messageSummary>[0]}).content ?? [])});
const newer = (a: LastMessage | null, b: LastMessage | null): LastMessage | null => (a === null ? b : b === null || a.seq >= b.seq ? a : b);

export type SeenResult = {readonly ok: true; readonly seenSeq: number} | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string};

interface Tracked {
    /** “看到”之后的计数消息 seq，升序；补完之前为 null。 */
    seqs: number[] | null;
    /** 补数期间到的帧里的计数消息，补完时并进去。 */
    early: number[];
    /** 最后一条计数消息；补完之前只有补数期间到的。 */
    last: LastMessage | null;
    stop: () => void;
}

export interface UnreadOptions {
    readonly agent: AgentService;
    readonly storage: StorageService;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 某个 bot 的未读或“看到”变了。 */
    readonly changed: () => void;
}

export class UnreadTracker {
    readonly #seen = new Map<string, number>();
    readonly #tracked = new Map<string, Tracked>();
    /** 放掉持有时冻结的计数：没有表项或新一轮没数完时 `item` 用它（`#shown`）；新一轮数完时丢掉。 */
    readonly #frozen = new Map<string, {seqs: number[]; readonly last: LastMessage | null}>();
    /** 删除了的 bot（`forget`）：在途的 `markSeen` 写完后不再记进内存。 */
    readonly #forgotten = new Set<string>();
    #handle: RecordHandle<Seen> | null = null;

    constructor(private readonly options: UnreadOptions) {}

    /** 读一次存下的“看到”。读不了或读不懂时当成都没看过，写诊断；读不懂的记录在下一次 `markSeen` 时重写。 */
    async load(): Promise<void> {
        const opened = await this.options.storage.open(SEEN_RECORD);
        if (!opened.ok) {
            this.options.report("seen-failed", `打不开“看到”的记录：${opened.code}`, {detail: opened.detail});
            return;
        }
        this.#handle = opened.handle as RecordHandle<Seen>;
        const read = await this.#handle.read();
        if (read.status === "ok") for (const [bot, seq] of Object.entries(read.value.seen)) this.#seen.set(bot, seq);
        else if (read.status !== "missing") this.options.report("seen-unreadable", `“看到”的记录读不了：${read.status}`, {status: read.status});
    }

    item(botId: string): UnreadItem {
        const seenSeq = this.#seen.get(botId) ?? 0;
        const shown = this.#shown(botId);
        const seqs = shown?.seqs ?? null;
        const last = shown === undefined || shown.last === null ? null : {text: shown.last.text, at: shown.last.at};
        return {unread: seqs?.length ?? null, latestSeq: seqs?.at(-1) ?? seenSeq, seenSeq, last};
    }

    /**
     * 交给界面的那份：表项数完了用它；没有表项、或恢复持有后新一轮还没数完（补数失败的也一直没数完）时用冻结的（输出 10），没有冻结的
     * 才用没数完的表项（未读为 null，同第一次持有）。
     */
    #shown(botId: string): {readonly seqs: number[] | null; readonly last: LastMessage | null} | undefined {
        const tracked = this.#tracked.get(botId);
        if (tracked?.seqs != null) return tracked;
        return this.#frozen.get(botId) ?? tracked;
    }

    /** 主对话持有了：订阅它的日志帧，再补数。已经在跟的不重来。 */
    track(botId: string): void {
        if (this.#tracked.has(botId)) return;
        const session = this.options.agent.session(mainSessionId(botId));
        const tracked: Tracked = {seqs: null, early: [], last: null, stop: () => undefined};
        this.#tracked.set(botId, tracked);
        tracked.stop = session.subscribe((frame) => {
            if (frame.type !== "log" || !countsAsMessage(frame.event)) return;
            tracked.last = newer(tracked.last, lastOf(frame.event));
            if (tracked.seqs === null) tracked.early.push(frame.event.seq);
            else this.#add(botId, tracked, frame.event.seq);
        });
        void this.#catchUp(botId, tracked).catch((error: unknown) => {
            this.options.report("unread-failed", `数 bot ${botId} 的未读失败：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
        });
    }

    /**
     * 放掉持有时停止跟。缺省未读回到 null；`freeze`（bot 不可用）时这份已数完就冻结它。没数完的不冻结，也不覆盖上一次冻结的：没数完的
     * 那份不是可信的计数，留着上一次的，界面上的数不跳。
     */
    untrack(botId: string, options: {readonly freeze?: boolean} = {}): void {
        const tracked = this.#tracked.get(botId);
        if (options.freeze === true && tracked?.seqs != null) this.#frozen.set(botId, {seqs: [...tracked.seqs], last: tracked.last});
        tracked?.stop();
        this.#tracked.delete(botId);
    }

    /**
     * bot 删除之后（bots.md 输出 23 的第 5 步，在 `untrack` 之后）：丢掉冻结的计数与内存里的“看到”，之后不再为它记任何一项。删除之前已经
     * 接纳、还在写存储的 `markSeen` 写完时不再把它放回内存（见 `markSeen`）；存储里那一项留着（bot id 不再分配，不会被新 bot 读到）。
     */
    forget(botId: string): void {
        this.#forgotten.add(botId);
        this.#frozen.delete(botId);
        this.#seen.delete(botId);
    }

    stop(): void {
        for (const botId of [...this.#tracked.keys()]) this.untrack(botId);
    }

    /**
     * 记“看到”：`through` 截到最新的计数消息（没有未读时什么都不动），小于已存的不动。只进不退的合并用存储的 `update`，几个窗口同时
     * 交也不会退回去。
     */
    async markSeen(botId: string, through: number): Promise<SeenResult> {
        const current = this.#seen.get(botId) ?? 0;
        const latest = this.item(botId).latestSeq;
        const next = Math.max(current, Math.min(through, latest));
        if (next === current) return {ok: true, seenSeq: current};
        const saved = await this.#save(botId, next);
        if (!saved.ok) return saved;
        // 写存储期间 bot 被删除了：存储里写下了就写下了，内存里不再有它的项。
        if (this.#forgotten.has(botId)) return {ok: true, seenSeq: saved.seenSeq};
        this.#seen.set(botId, Math.max(this.#seen.get(botId) ?? 0, saved.seenSeq));
        // 表项与冻结的都截：新一轮没数完时界面显示的是冻结的那份（`#shown`），看到之后它的未读也要跟着少。
        for (const counted of [this.#tracked.get(botId), this.#frozen.get(botId)]) if (counted?.seqs) counted.seqs = counted.seqs.filter((seq) => seq > saved.seenSeq);
        this.options.changed();
        return {ok: true, seenSeq: saved.seenSeq};
    }

    /** 一场副聊天的“看到”（chats.md 输出 6），键是 `<bot id>/<聊天 id>`；没看过为 0。它的未读由 `chats.ts` 按会话索引算。 */
    seenOf(key: string): number {
        return this.#seen.get(key) ?? 0;
    }

    /** 存一场副聊天的“看到”，只进不退；截到最新一条由调用方做。 */
    async saveSeen(key: string, seq: number): Promise<SeenResult> {
        const saved = await this.#save(key, seq);
        if (!saved.ok) return saved;
        const seenSeq = Math.max(this.seenOf(key), saved.seenSeq);
        this.#seen.set(key, seenSeq);
        return {ok: true, seenSeq};
    }

    /** 副聊天删除了：丢掉内存里的“看到”。存储里那一项留着，聊天 id 不再用。 */
    forgetSeen(key: string): void {
        this.#seen.delete(key);
    }

    async #save(key: string, seq: number): Promise<SeenResult> {
        if (this.#handle === null) return {ok: false, code: "storage-failed", detail: "“看到”的记录打不开"};
        const merge = (value: Seen | null): Seen => ({seen: {...value?.seen, [key]: Math.max(value?.seen[key] ?? 0, seq)}});
        const updated = await this.#handle.update(merge);
        if (updated.ok) return {ok: true, seenSeq: updated.value.seen[key]!};
        if (updated.code === "corrupt" || updated.code === "unsupported-version") {
            // 读不懂的记录不当成要保护的数据：换成只有内存里那份的新值（`reset` 先把原件存进原件区）。
            const fresh = merge({seen: Object.fromEntries(this.#seen)});
            const reset = await this.#handle.reset(fresh, {expect: updated.revision});
            if (reset.ok) return {ok: true, seenSeq: fresh.seen[key]!};
            return {ok: false, code: "storage-failed", detail: `${reset.code}: ${reset.detail}`};
        }
        return {ok: false, code: "storage-failed", detail: `${updated.code}: ${updated.detail}`};
    }

    async #catchUp(botId: string, tracked: Tracked): Promise<void> {
        const session = this.options.agent.session(mainSessionId(botId));
        const from = this.#seen.get(botId) ?? 0;
        const found: number[] = [];
        // 只给最后留下的那一条生成摘要：补数可能扫过很多条计数消息。
        let lastEvent: LogEvent | null = null;
        let after = from;
        let head = 0;
        // 每读一页之前与之后都核对还是不是这一份：补数在途时 bot 变不可用（放掉持有、停止跟）或换了新一轮，这一份就不再读、不再写。
        const current = (): boolean => this.#tracked.get(botId) === tracked;
        for (;;) {
            if (!current()) return;
            const page = await session.log({afterSeq: after, limit: PAGE});
            if (!current()) return;
            head = page.head;
            for (const event of page.events) {
                if (!countsAsMessage(event)) continue;
                found.push(event.seq);
                if (lastEvent === null || event.seq > lastEvent.seq) lastEvent = event;
            }
            if (!page.more || page.through <= after) break;
            after = page.through;
        }
        // “看到”之后没有计数消息：最后一句话在“看到”之前，从尾部往前有界地找（至多 `TAIL` 条；内核按 seq 定位起点是线性的，已知限制）。
        if (lastEvent === null && head > 0) {
            const tail = await session.log({afterSeq: Math.max(0, head - TAIL), limit: TAIL + 1});
            for (const event of tail.events) if (countsAsMessage(event) && (lastEvent === null || event.seq > lastEvent.seq)) lastEvent = event;
        }
        if (!current()) return;
        tracked.last = newer(tracked.last, lastEvent === null ? null : lastOf(lastEvent));
        const seen = this.#seen.get(botId) ?? 0;
        tracked.seqs = [...new Set([...found, ...tracked.early])].filter((seq) => seq > seen).sort((a, b) => a - b);
        tracked.early = [];
        // 新一轮数完：冻结的那份作废。
        this.#frozen.delete(botId);
        this.options.changed();
    }

    #add(botId: string, tracked: Tracked, seq: number): void {
        if (tracked.seqs === null || seq <= (this.#seen.get(botId) ?? 0) || tracked.seqs.includes(seq)) return;
        tracked.seqs.push(seq);
        this.options.changed();
    }
}
