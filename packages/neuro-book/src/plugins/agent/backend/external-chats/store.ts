/**
 * 外部对话的记录（docs/specs/agent/external-sessions.md“副作用与数据”）：每场一个目录，`header.json` 加只追加的 `events.jsonl`。
 *
 * 状态根由一个服务端进程认领，所以没有跨进程的锁；同一场的写入排成一条链，内存里的先后就是盘上的先后。`seq` 按行数出，不另存。
 * 读过或写过的对话把记录留在内存里：一次运行里打开的场数不多，省掉“盘上有一半、内存里有一半”的拼接。
 */

import {appendFile, mkdir, readdir, readFile, rename, rm, truncate, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {CHAT_ID_PATTERN, ExternalRuntimeSchema} from "../../shared/external-chats";
import type {ChatEvent, ChatRecordItem, ExternalRuntime, RuntimePick} from "../../shared/external-chats";

const HeaderSchema = Type.Object({
    schema: Type.Literal(1),
    id: Type.String({pattern: CHAT_ID_PATTERN}),
    runtime: ExternalRuntimeSchema,
    /** 引擎侧的会话 id（Codex 的线程 id 或 Antigravity ACP 的 `sessionId`）；第一次发话成功开会话之后才有。 */
    thread: Type.Union([Type.String(), Type.Null()]),
    project: Type.Union([Type.String(), Type.Null()]),
    /** 承载它的内置会话 id。 */
    caller: Type.Optional(Type.String()),
    /** 以哪个 Bot 的身份说话。加这一项之前建的都没有，照旧是普通对话。 */
    botId: Type.Optional(Type.String()),
    /**
     * 从别的模型换过来接着聊的才有。`digest` 是交给引擎的前情，每次开或续会话都带着它；和会话头一起写下，换模型要么整个成了、要么
     * 什么都没有。`previous` 是前一段外部对话。
     */
    handoff: Type.Optional(Type.Object({
        from: Type.Object({key: Type.String(), name: Type.String()}),
        to: Type.Object({key: Type.String(), name: Type.String()}),
        previous: Type.Optional(Type.String()),
        digest: Type.String(),
    })),
    /** 内容已经迁回承载它的内置会话。`returning` 是正要迁：启动时还看得到它，说明上次停在迁入的前后，要到会话里核对。 */
    returned: Type.Optional(Type.Boolean()),
    returning: Type.Optional(Type.Boolean()),
    /** 这场对话选的模型与思考等级；没有这两项的是还没定下（包括加这两项之前建的）。 */
    model: Type.Optional(Type.String()),
    effort: Type.Optional(Type.String()),
    title: Type.String(),
    createdAt: Type.Number(),
    updatedAt: Type.Number(),
    archived: Type.Boolean(),
    /** 有一轮没完。启动时读到真，说明上次运行在一轮中间没了。 */
    running: Type.Boolean(),
    outcome: Type.Union([Type.Null(), Type.Literal("completed"), Type.Literal("stopped"), Type.Literal("failed"), Type.Literal("interrupted")]),
    /** 引擎回过话、想过或动过工具。加这一项之前的没有：按最近一轮答完没有算。 */
    answered: Type.Optional(Type.Boolean()),
    /** 最近一轮结束那条记录的 `seq`，与用户看到的 `seq`：前者大就是有没看过的。 */
    finished: Type.Integer({minimum: 0}),
    seen: Type.Integer({minimum: 0}),
});
export type ChatHeader = Static<typeof HeaderSchema>;
export type ChatHandoff = NonNullable<ChatHeader["handoff"]>;

type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ChatWriteError extends Error {
    constructor(message: string, readonly cause?: unknown) {
        super(message);
        this.name = "ChatWriteError";
    }
}

export class ChatRecord {
    #events: Promise<ChatRecordItem[]> | null = null;
    #eventsUnreadable = false;
    #wasTruncated = false;
    #chain: Promise<void> = Promise.resolve();
    #removed = false;

    constructor(public readonly directory: string, public header: ChatHeader, private readonly report: Report, fresh: boolean) {
        if (fresh) this.#events = Promise.resolve([]);
    }

    /** 最近一次读取 `events.jsonl` 是否因非 `ENOENT` 的磁盘/权限错误失败。 */
    get eventsUnreadable(): boolean {
        return this.#eventsUnreadable;
    }

    /** 首次读取 `events.jsonl` 时是否在末尾裁掉了写了一半的残行。 */
    get wasTruncated(): boolean {
        return this.#wasTruncated;
    }

    /** 全部记录。第一次读时把末尾没写完整的行从盘上去掉；遇到权限或 I/O 错误时不缓存空数组，避免后续追加覆写旧历史。 */
    events(): Promise<ChatRecordItem[]> {
        if (this.#events !== null) return this.#events;
        const loading = this.#load();
        this.#events = loading.then((items) => {
            if (this.#eventsUnreadable) this.#events = null;
            return items;
        });
        return this.#events;
    }

    /** 追加一条；调用方先等过一次 `events()`，之后的追加是同步编号的。 */
    append(events: ChatRecordItem[], at: number, event: ChatEvent): ChatRecordItem {
        const item: ChatRecordItem = {seq: events.length + 1, at, event};
        events.push(item);
        void this.#enqueue(() => appendFile(this.#file("events.jsonl"), `${JSON.stringify({at, event})}\n`));
        return item;
    }

    update(patch: Partial<ChatHeader>): void {
        this.header = {...this.header, ...patch};
        const text = JSON.stringify(this.header, null, 2);
        void this.#enqueue(() => this.#writeHeaderText(text));
    }

    /** 写入会话头并等待落盘结果；写盘失败时回滚内存里的 `header` 并返回 `false`。 */
    async saveHeader(patch: Partial<ChatHeader>): Promise<boolean> {
        const previous = this.header;
        const next = {...previous, ...patch};
        this.header = next;
        const text = JSON.stringify(next, null, 2);
        const ok = await this.#enqueue(() => this.#writeHeaderText(text));
        if (!ok && this.header === next) this.header = previous;
        return ok;
    }

    /**
     * 原子接纳用户的一轮：先在串行写队列里把用户事件追加进 `events.jsonl` 并写好 `header.json`，都成功后才返回新增记录；
     * 任一步落盘失败都回滚内存状态并返回 `null`，让调用方以 `write-failed` 拒绝而不清空前端草稿。
     */
    async commitUserEvent(events: ChatRecordItem[], at: number, event: ChatEvent, patch: Partial<ChatHeader>): Promise<ChatRecordItem | null> {
        if (this.#eventsUnreadable) return null;
        const previousHeader = this.header;
        const nextHeader = {...previousHeader, ...patch};
        const item: ChatRecordItem = {seq: events.length + 1, at, event};
        this.header = nextHeader;
        events.push(item);
        const line = `${JSON.stringify({at, event})}\n`;
        const headerText = JSON.stringify(nextHeader, null, 2);
        const file = this.#file("events.jsonl");
        const ok = await this.#enqueue(async () => {
            const beforeBytes = await readFile(file).then((buf) => buf.byteLength, (err: NodeJS.ErrnoException) => (err.code === "ENOENT" ? 0 : -1));
            await appendFile(file, line);
            try {
                await this.#writeHeaderText(headerText);
            } catch (headerError) {
                if (beforeBytes >= 0) await truncate(file, beforeBytes).catch(() => undefined);
                throw headerError;
            }
        });
        if (!ok) {
            if (events.at(-1) === item) events.pop();
            if (this.header === nextHeader) this.header = previousHeader;
            return null;
        }
        return item;
    }

    /** 等到此刻为止的写入都落盘（写不成的已经记了诊断）。 */
    flush(): Promise<void> {
        return this.#chain;
    }

    async remove(): Promise<void> {
        this.#removed = true;
        await this.#chain;
        await rm(this.directory, {recursive: true, force: true});
    }

    #file(name: string): string {
        return join(this.directory, name);
    }

    async #writeHeaderText(text: string): Promise<void> {
        const temporary = this.#file(`header.json.${crypto.randomUUID()}.tmp`);
        await writeFile(temporary, text);
        await rename(temporary, this.#file("header.json"));
    }

    #enqueue(write: () => Promise<void>): Promise<boolean> {
        const step = this.#chain.then(async () => {
            if (this.#removed) return true;
            await mkdir(this.directory, {recursive: true});
            await write();
            return true;
        }).catch((error: unknown) => {
            this.report("external-chat-write-failed", "an external chat could not be saved", {chat: this.header.id, message: messageOf(error)});
            return false;
        });
        this.#chain = step.then(() => undefined);
        return step;
    }

    async #load(): Promise<ChatRecordItem[]> {
        const file = this.#file("events.jsonl");
        let unreadable = false;
        const bytes = await readFile(file).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") {
                unreadable = true;
                this.report("external-chat-unreadable", "the events of an external chat could not be read", {chat: this.header.id, message: error.message});
            }
            return Buffer.alloc(0);
        });
        this.#eventsUnreadable = unreadable;
        if (unreadable) return [];
        const items: ChatRecordItem[] = [];
        let start = 0;
        while (start < bytes.length) {
            const end = bytes.indexOf(0x0a, start);
            if (end < 0) break;
            try {
                items.push({seq: items.length + 1, ...(JSON.parse(bytes.toString("utf8", start, end)) as {at: number; event: ChatEvent})});
            } catch {
                // 中间坏了一行：跳过它，后面好的照读；编号按读得懂的行数，每次读都一样。
                this.report("external-chat-unreadable", "a line of an external chat could not be read and was skipped", {chat: this.header.id, offset: start});
            }
            start = end + 1;
        }
        if (start < bytes.length) {
            this.#wasTruncated = true;
            this.report("external-chat-truncated", "the tail of an external chat was incomplete and has been dropped", {chat: this.header.id, bytes: bytes.length - start});
            await truncate(file, start).catch(() => undefined);
        }
        return items;
    }
}

/** 列出盘上的全部对话；读不懂的会话头跳过、不改写。 */
export async function loadChats(root: string, report: Report): Promise<ChatRecord[]> {
    const names = await readdir(root).catch(() => [] as string[]);
    const chats = await Promise.all(names.filter((name) => new RegExp(CHAT_ID_PATTERN, "u").test(name)).map(async (name) => {
        const directory = join(root, name);
        try {
            const header: unknown = JSON.parse(await readFile(join(directory, "header.json"), "utf8"));
            if (Value.Check(HeaderSchema, header) && header.id === name) return new ChatRecord(directory, header, report, false);
            report("external-chat-unreadable", "the header of an external chat is not recognised", {chat: name});
        } catch (error) {
            report("external-chat-unreadable", "the header of an external chat could not be read", {chat: name, message: messageOf(error)});
        }
        return null;
    }));
    return chats.filter((chat) => chat !== null);
}

/** 会话头里没有选的写成没有这个键。 */
export const pickPatch = ({model, effort}: RuntimePick): Pick<ChatHeader, "model" | "effort"> => ({model: model ?? undefined, effort: effort ?? undefined});

export async function createChat(root: string, options: {readonly project: string | null; readonly runtime?: ExternalRuntime; readonly pick: RuntimePick; readonly caller?: string; readonly botId?: string; readonly handoff?: ChatHandoff; readonly now: number}, report: Report): Promise<ChatRecord> {
    const id = `chat-${crypto.randomUUID()}`;
    const chat = new ChatRecord(join(root, id), {schema: 1, id, runtime: options.runtime ?? "codex", thread: null, project: options.project, ...(options.caller === undefined ? {} : {caller: options.caller}), ...(options.botId === undefined ? {} : {botId: options.botId}), ...(options.handoff === undefined ? {} : {handoff: options.handoff}), ...pickPatch(options.pick), title: "", createdAt: options.now, updatedAt: options.now, archived: false, running: false, outcome: null, finished: 0, seen: 0}, report, true);
    const saved = await chat.saveHeader({});
    if (!saved) {
        await rm(chat.directory, {recursive: true, force: true}).catch(() => undefined);
        throw new ChatWriteError(`could not persist external chat header for ${id}`);
    }
    return chat;
}
