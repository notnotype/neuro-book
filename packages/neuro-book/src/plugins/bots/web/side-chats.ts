/**
 * 副聊天在窗口里的数据（docs/specs/bots/chats.md 输出 2、5、6、7）：按会话 id 打开一场、它的“看到”、报“看到”。只跟打开过的 bot：第一次
 * 打开某个 bot 的副聊天时才订阅 `chatsChanged`（先订阅再取 `chats`，`onResync` 重取），没开过副聊天的窗口不多取一份。
 */

import {shallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {BotHealth, botsContract, BotUnavailable, ChatItem, ChatUnavailableCode} from "../shared/contracts";

export type OpenSideResult =
    | {readonly ok: true; readonly sessionId: string}
    | {readonly ok: false; readonly code: string; readonly bot?: BotUnavailable; readonly chat?: ChatUnavailableCode};

export interface SideChats {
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
    readonly bots: Pick<RemoteClient<typeof botsContract>, "chats" | "openChat" | "markSeen" | "events">;
    readonly report: (code: string, message: string) => void;
    readonly signal: AbortSignal;
}

export function createSideChats(options: SideChatsOptions): SideChats {
    /** 打开过的 bot 的聊天；读到之前没有它的项。 */
    const chats = shallowRef<ReadonlyMap<string, readonly ChatItem[]>>(new Map());
    const followed = new Set<string>();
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

    return {
        open: async (botId, sessionId) => {
            followed.add(botId);
            subscribed ??= subscribe();
            // 没订上的不留着：下次打开再订。这一次照样取一份，聊天打得开，只是计数不跟着变。
            if (!(await subscribed)) subscribed = null;
            await refresh(botId);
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
