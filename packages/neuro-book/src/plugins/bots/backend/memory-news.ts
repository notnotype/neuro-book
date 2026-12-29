/**
 * 一场聊天改了记忆，提醒同一个 bot 的别的聊天（docs/specs/bots/memory.md 输出 12）。
 *
 * 开着的聊天立即收到一条不唤起的提醒。还没被取走的那条就在它的日志里，再改时读出来并上新的几行、用同一个 `key` 顶掉它，这里不另记。
 * 没打开的不为它打开：几行记进 `bot-memory-news`，等它实际打开时在回调里同步发出，排在引起打开的那句话之前（agent/sessions.md 输出 37）。
 */

import {Type} from "typebox";

import {relativeInside} from "@notnotype/nb-harness/kit/files";

import type {AgentService, OwnedSessionOpened} from "nbook/plugins/agent/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

const RECORD = defineRecord({key: "bot-memory-news", scope: "user", locality: "shared", version: 1, maxBytes: MAX_RECORD_MAX_BYTES, schema: Type.Object({
    /** 键是会话 id。 */
    chats: Type.Record(Type.String(), Type.Object({id: Type.String(), lines: Type.Array(Type.String())})),
})});
type Stored = {chats: Record<string, Waiting>};

/** 一场没打开的聊天要补发的几行。`id` 每次变都换，补发时当 `commandId`：发过、还没来得及从记录里删掉就退出的，下次再发只得到第一次的结果。 */
interface Waiting {
    readonly id: string;
    readonly lines: readonly string[];
}

/** 至多列几行，与这些行合计的上限（字节）：内核一条提醒至多 32 KiB。 */
export const MAX_LINES = 50;
const MAX_BYTES = 16 * 1024;
const MORE = "另有改动没有列出";
/** 标题至多取几个字符。 */
const MAX_TITLE = 80;

const KEY = "nbook.bots.memory-news";
/** 发出者的说明要一直不变：内核按发出者（含这个说明）加 `key` 认“同一条”。 */
const VIEW = {source: {label: "记忆"}} as const;

/** 两份行并成一份，不重复；超出的不列，末行写明。 */
export function mergeLines(...parts: readonly (readonly string[])[]): string[] {
    const all = new Set(parts.flat());
    let more = all.delete(MORE);
    const lines: string[] = [];
    let bytes = 0;
    for (const line of all) {
        bytes += Buffer.byteLength(line, "utf8") + 1;
        if (lines.length === MAX_LINES || bytes > MAX_BYTES) {
            more = true;
            break;
        }
        lines.push(line);
    }
    return more ? [...lines, MORE] : lines;
}

/** 标题与文件名里可以有换行：一行一个文件要读得回来。 */
const oneLine = (text: string): string => text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
const shortTitle = (title: string): string => {
    const characters = [...oneLine(title)];
    return characters.length > MAX_TITLE ? `${characters.slice(0, MAX_TITLE).join("")}…` : characters.join("");
};

/** 一场在用的聊天。 */
export interface NewsChat {
    readonly sessionId: string;
    readonly main: boolean;
    readonly title: string | null;
}

export interface MemoryNewsOptions {
    readonly agent: Pick<AgentService, "session" | "header" | "isOpen" | "onSessionOpened">;
    readonly files: WorkspaceFiles;
    readonly storage: StorageService;
    /** 这个 bot 在用的聊天，主聊天也在里面（它的主对话可能还没建）。 */
    readonly chats: (botId: string) => Promise<readonly NewsChat[]>;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

const SCHEME = "bots://";
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class MemoryNews {
    #handle: RecordHandle<Stored> | null = null;
    /** 没打开的聊天要补发的；存储里那份跟着它写。 */
    readonly #waiting = new Map<string, Waiting>();
    /** 正在补发的：补发落定之前读不到它那条提醒，再改的要等它。 */
    readonly #delivering = new Map<string, Promise<void>>();
    /** 改动按到的先后处理，永不 reject。 */
    #queue: Promise<void> = Promise.resolve();
    /** 写存储排成一条，永不 reject。 */
    #saving: Promise<void> = Promise.resolve();
    readonly #stop: () => void;

    /** 建的时候就开始跟打开：任何一个会话打开之前就要在听。 */
    constructor(private readonly options: MemoryNewsOptions) {
        this.#stop = options.agent.onSessionOpened((opened) => this.#opened(opened));
    }

    /** 读存着的几行。读不了时当成没有，下一次写入时重写。 */
    async load(): Promise<void> {
        const opened = await this.options.storage.open(RECORD);
        if (!opened.ok) {
            this.#failed("the memory news record can't be opened", {code: opened.code, detail: opened.detail});
            return;
        }
        this.#handle = opened.handle as RecordHandle<Stored>;
        const read = await this.#handle.read();
        if (read.status === "ok") for (const [sessionId, waiting] of Object.entries(read.value.chats)) this.#waiting.set(sessionId, waiting);
        else if (read.status !== "missing") this.#failed("the memory news record can't be read", {code: read.status});
    }

    /** 会话 `writer` 写成了 bot 目录 `root` 里的这几个文件；`label` 是它不在聊天列表里时的叫法。 */
    wrote(writer: string, root: string, addresses: readonly string[], label = ""): void {
        this.#queue = this.#queue.then(() => this.#tell(writer, root, addresses, label)).catch((error: unknown) => this.#failed(`the chats of ${root} were not told about a memory change: ${message(error)}`, {session: writer}));
    }

    /** 已经到的改动都处理完、存好。 */
    async idle(): Promise<void> {
        await this.#queue;
        await Promise.all(this.#delivering.values());
        await this.#saving;
    }

    stop(): void {
        this.#stop();
    }

    async #tell(writer: string, root: string, addresses: readonly string[], label: string): Promise<void> {
        const paths = await this.#memoryPaths(root, addresses);
        if (paths.length === 0) return;
        const chats = await this.options.chats(root.slice(SCHEME.length));
        const from = chats.find((chat) => chat.sessionId === writer);
        const title = from?.main === true ? "主聊天" : shortTitle(from?.title ?? label) || "未命名";
        const lines = paths.map((path) => `聊天「${title}」改了记忆：bot://memory/${oneLine(path)}`);
        for (const chat of chats) {
            if (chat.sessionId === writer) continue;
            // 还没建出的主对话不记：它建出时取的快照就是新的。
            if (chat.main && !this.options.agent.isOpen(chat.sessionId)) {
                const header = await this.options.agent.header(chat.sessionId);
                if (!header.ok && header.code === "session-not-found") continue;
            }
            await this.#add(chat.sessionId, lines);
        }
    }

    /** 真实位置在 `memory/` 下的那些，相对它的路径（经链接改到的是人设时不算，经链接改到别的记忆时是那个记忆）。 */
    async #memoryPaths(root: string, addresses: readonly string[]): Promise<string[]> {
        const memory = `${root}/memory`;
        const base = await this.options.files.readPath(memory);
        const paths = new Set<string>();
        for (const address of addresses) {
            const located = await this.options.files.readPath(address);
            if (base.ok && located.ok) {
                const inside = relativeInside(base.value.path, located.value.path);
                if (inside !== null && inside !== "") paths.add(inside);
            } else if (address.startsWith(`${memory}/`)) paths.add(address.slice(memory.length + 1)); // 写完又被删掉、挪走了：按写时的地址说。
        }
        return [...paths];
    }

    async #add(sessionId: string, lines: readonly string[]): Promise<void> {
        // 看到没有补发在途与判断开没开着之间不能让出：中间恰好打开的话，读不到刚补发的那条，会把它顶掉。
        for (let delivering = this.#delivering.get(sessionId); delivering !== undefined; delivering = this.#delivering.get(sessionId)) await delivering;
        if (this.options.agent.isOpen(sessionId)) {
            const failure = await this.#remind(sessionId, lines).catch(message);
            if (failure === null) return;
            this.#failed(`chat ${sessionId} was not told about a memory change; it will be told the next time it opens`, {session: sessionId, code: failure});
        }
        // 从这里到记下是同一个同步段：这时打开的会话一定看得到。
        this.#waiting.set(sessionId, {id: crypto.randomUUID(), lines: mergeLines(this.#waiting.get(sessionId)?.lines ?? [], lines)});
        await this.#save();
    }

    /** 提醒一场开着的聊天；交回没发成的码，发成了或它已经退役为 null。 */
    async #remind(sessionId: string, lines: readonly string[]): Promise<string | null> {
        const session = this.options.agent.session(sessionId, VIEW);
        // 快照与发出之间那条恰好被取走时，旧的几行会再说一次。
        const pending = (await session.snapshot()).notices.filter((notice) => notice.key === KEY).map((notice) => notice.text.split("\n"));
        const result = await session.notice({commandId: crypto.randomUUID(), key: KEY, wake: false, text: mergeLines(...pending, lines).join("\n")});
        return result.ok || result.code === "session-retired" ? null : result.code;
    }

    /** 会话实际打开了：在这个同步段里发出补发的那条，不能先 await。 */
    #opened({sessionId, notices}: OwnedSessionOpened): void {
        const waiting = this.#waiting.get(sessionId);
        if (waiting === undefined) return;
        const pending = notices.filter((notice) => notice.key === KEY).map((notice) => notice.text.split("\n"));
        const sent = this.options.agent.session(sessionId, VIEW).notice({commandId: waiting.id, key: KEY, wake: false, text: mergeLines(...pending, waiting.lines).join("\n")});
        const delivering = sent.then(async (result) => {
            // `command-id-conflict`：上次已经受理过，只是那时并上的行不同。
            if (!result.ok && result.code !== "session-retired" && result.code !== "command-id-conflict") throw new Error(result.code);
            if (this.#waiting.get(sessionId) === waiting) this.#waiting.delete(sessionId);
            await this.#save();
        }).catch((error: unknown) => this.#failed(`chat ${sessionId} was not told about memory changes; it will be told the next time it opens: ${message(error)}`, {session: sessionId})).finally(() => {
            if (this.#delivering.get(sessionId) === delivering) this.#delivering.delete(sessionId);
        });
        this.#delivering.set(sessionId, delivering);
    }

    /** 把内存里这份写进存储。没存下的内存里还在，这个进程里照样补发。 */
    #save(): Promise<void> {
        this.#saving = this.#saving.then(async () => {
            if (this.#handle === null) return;
            const value: Stored = {chats: Object.fromEntries(this.#waiting)};
            const updated = await this.#handle.update(() => value);
            if (updated.ok) return;
            // 读不懂的记录换成现在这份（`reset` 先把原件存进原件区）。
            const saved = updated.code === "corrupt" || updated.code === "unsupported-version" ? await this.#handle.reset(value, {expect: updated.revision}) : updated;
            if (!saved.ok) this.#failed("the memory news record was not saved", {code: saved.code, detail: saved.detail});
        }).catch((error: unknown) => this.#failed(`the memory news record was not saved: ${message(error)}`, {}));
        return this.#saving;
    }

    #failed(text: string, data: Readonly<Record<string, unknown>>): void {
        this.options.report("memory-news-failed", text, data);
    }
}
