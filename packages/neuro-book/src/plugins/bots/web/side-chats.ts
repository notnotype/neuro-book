/**
 * 几场聊天在窗口里的数据（docs/specs/bots/chats.md 输出 2、3、5、6、7、11）：按会话 id 打开一场、它的“看到”、报“看到”。只跟打开过的 bot：第一次
 * 打开某个 bot 的副聊天时才订阅 `chatsChanged`（先订阅再取 `chats`，`onResync` 重取），没开过副聊天的窗口不多取一份。名单里展开的 bot 也经这里跟着它的聊天（`list`），新开与删除同样。
 */

import {ref, shallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {BotHealth, botsContract, BotUnavailable, ChatItem, ChatUnavailableCode} from "../shared/contracts";

export type OpenSideResult =
    | {readonly ok: true; readonly sessionId: string}
    | {readonly ok: false; readonly code: string; readonly bot?: BotUnavailable; readonly chat?: ChatUnavailableCode};

/** 一个 bot 的几场聊天读到没有；读失败时 `items` 留着上一次读到的。 */
export type ChatList = {readonly state: {readonly kind: "loading"} | {readonly kind: "ready"} | {readonly kind: "failed"; readonly code: string}; readonly items: readonly ChatItem[]};

export interface SideChats {
    /** 名单里展开了这个 bot：开始跟着它的聊天。一直跟到入口停止（同打开过副聊天的 bot），收起再展开时手上就有。 */
    follow(botId: string): void;
    /** 响应式；没跟着的 bot 是 `loading`。 */
    list(botId: string): ChatList;
    reload(botId: string): void;
    /** 新开一场（chats.md 输出 3）；成了以后 `list` 里已经有它。 */
    create(botId: string): Promise<{readonly ok: true; readonly sessionId: string} | {readonly ok: false; readonly code: string; readonly bot?: BotUnavailable}>;
    /** 删除一场（输出 11）；成了以后 `list` 里已经没有它。 */
    remove(botId: string, chatId: string): Promise<{readonly ok: true} | {readonly ok: false; readonly code: string}>;
    /** 打开这个 bot 的一场副聊天；这个 bot 没有这一场时得 `unknown-chat`。 */
    open(botId: string, sessionId: string): Promise<OpenSideResult>;
    /** 这一场“看到”的位置，响应式；还没读到、或未读数不出时为 null。 */
    seenOf(botId: string, sessionId: string): number | null;
    /** 这一场的人设与记忆状态，响应式；还没读到时为 null。 */
    healthOf(botId: string, sessionId: string): BotHealth | null;
    /** 看到了 `through`（组件已经画出来的日志 seq）。 */
    markSeen(botId: string, sessionId: string, through: number): void;
}

export interface SideChatsOptions {
    readonly bots: Pick<RemoteClient<typeof botsContract>, "chats" | "openChat" | "createChat" | "removeChat" | "markSeen" | "events">;
    readonly report: (code: string, message: string) => void;
    readonly signal: AbortSignal;
}

export function createSideChats(options: SideChatsOptions): SideChats {
    /** 打开过的 bot 的聊天；读到之前没有它的项。 */
    const chats = shallowRef<ReadonlyMap<string, readonly ChatItem[]>>(new Map());
    const followed = new Set<string>();
    /** 最近一次读失败的码；读到了就拿掉。 */
    const failures = ref<ReadonlyMap<string, string>>(new Map());
    /** 从失败状态重新拉取中的 bot；重试期间 `list` 同步回到 `loading`，避免调用方按旧失败或过期列表提前放弃。 */
    const retrying = ref<ReadonlySet<string>>(new Set());
    const setFailure = (botId: string, code: string | null): void => {
        if ((failures.value.get(botId) ?? null) === code) return;
        const next = new Map(failures.value);
        if (code === null) next.delete(botId);
        else next.set(botId, code);
        failures.value = next;
    };
    const setRetrying = (botId: string, active: boolean): void => {
        if (retrying.value.has(botId) === active) return;
        const next = new Set(retrying.value);
        if (active) next.add(botId);
        else next.delete(botId);
        retrying.value = next;
    };
    const find = (botId: string, sessionId: string): ChatItem | undefined => chats.value.get(botId)?.find((item) => item.sessionId === sessionId && item.chatId !== "main");

    /**
     * 看到：`shown` 记每一场组件报来的最大 seq。发不发由当前的清单项决定，每次清单更新都重判：回复刚收口时服务端的索引可能还没跟上，这时
     * 交的位置会被截短，等下一次清单更新补上（同主聊天的 `store.ts`）。
     */
    const shown = new Map<string, {readonly botId: string; readonly through: number}>();
    const inflight = new Set<string>();
    const flushSeen = (sessionId: string): void => {
        const report = shown.get(sessionId);
        if (report === undefined || inflight.has(sessionId)) return;
        const item = find(report.botId, sessionId);
        if (item === undefined || item.unread === null || item.unread === 0 || report.through <= item.seenSeq) return;
        inflight.add(sessionId);
        void options.bots.markSeen({botId: report.botId, chatId: item.chatId, through: report.through}).then((seen) => {
            inflight.delete(sessionId);
            if (!seen.ok) options.report("seen-failed", seen.code);
            // 发的时候又看到了更后面的：接着发。
            else if ((shown.get(sessionId)?.through ?? 0) > report.through) flushSeen(sessionId);
        });
    };

    /** 每个 bot 只收最后一次发出的读取：先发的晚回来不盖掉新的。 */
    const reads = new Map<string, number>();
    const refresh = async (botId: string): Promise<void> => {
        const round = (reads.get(botId) ?? 0) + 1;
        reads.set(botId, round);
        const listed = await options.bots.chats({botId});
        if (reads.get(botId) !== round) return;
        setFailure(botId, listed.ok ? null : listed.code);
        if (!listed.ok) {
            if (listed.code !== "unknown-bot") options.report("chats-failed", listed.code);
            return;
        }
        chats.value = new Map([...chats.value, [botId, listed.value]]);
        for (const [sessionId, report] of shown) if (report.botId === botId) flushSeen(sessionId);
    };

    let subscribed: Promise<boolean> | null = null;
    const subscribe = async (): Promise<boolean> => {
        const result = await options.bots.events.chatsChanged.subscribe({}, ({botId}) => {
            if (followed.has(botId)) void refresh(botId);
        }, {onResync: () => {
            for (const botId of followed) void refresh(botId);
        }});
        if (!result.ok) {
            options.report("chats-subscribe-failed", result.code);
            return false;
        }
        if (options.signal.aborted) result.value.release();
        else options.signal.addEventListener("abort", () => result.value.release(), {once: true});
        return true;
    };

    /** 跟着这个 bot 并取一份。没订上的不留着：下次再订。这一次照样取，聊天打得开，只是不跟着变。 */
    const track = async (botId: string): Promise<void> => {
        const wasFailed = failures.value.has(botId);
        if (wasFailed) {
            setFailure(botId, null);
            setRetrying(botId, true);
        }
        followed.add(botId);
        try {
            subscribed ??= subscribe();
            if (!(await subscribed)) subscribed = null;
            await refresh(botId);
        } finally {
            if (wasFailed) setRetrying(botId, false);
        }
    };

    return {
        follow: (botId) => {
            if (!followed.has(botId) || failures.value.has(botId)) void track(botId);
        },
        list: (botId) => {
            const items = chats.value.get(botId);
            const failure = failures.value.get(botId);
            return {
                state: failure !== undefined
                    ? {kind: "failed", code: failure}
                    : (items === undefined || retrying.value.has(botId)) ? {kind: "loading"} : {kind: "ready"},
                items: items ?? [],
            };
        },
        reload: (botId) => void track(botId),
        create: async (botId) => {
            const created = await options.bots.createChat({botId});
            if (!created.ok) return {ok: false, code: created.code, ...(created.code === "bot-unavailable" ? {bot: created.detail} : {})};
            await refresh(botId);
            return {ok: true, sessionId: created.value.sessionId};
        },
        remove: async (botId, chatId) => {
            const removed = await options.bots.removeChat({botId, chatId});
            // 别的窗口先删了：这一场确实不在了，同删成。
            if (!removed.ok && removed.code !== "unknown-chat") return {ok: false, code: removed.code};
            await refresh(botId);
            return {ok: true};
        },
        open: async (botId, sessionId) => {
            await track(botId);
            const item = find(botId, sessionId);
            if (item === undefined) return {ok: false, code: "unknown-chat"};
            const opened = await options.bots.openChat({botId, chatId: item.chatId});
            if (opened.ok) return {ok: true, sessionId: opened.value.sessionId};
            if (opened.code === "chat-unavailable") return {ok: false, code: opened.code, chat: opened.detail.code};
            if (opened.code === "bot-unavailable") return {ok: false, code: opened.code, bot: opened.detail};
            return {ok: false, code: opened.code};
        },
        seenOf: (botId, sessionId) => {
            const item = find(botId, sessionId);
            return item === undefined || item.unread === null ? null : item.seenSeq;
        },
        healthOf: (botId, sessionId) => find(botId, sessionId)?.health ?? null,
        markSeen: (botId, sessionId, through) => {
            shown.set(sessionId, {botId, through: Math.max(through, shown.get(sessionId)?.through ?? 0)});
            flushSeen(sessionId);
        },
    };
}
