/**
 * 外部对话在统一名单里怎么列（docs/specs/agent/external-sessions.md“旧的外部对话”）：没有承载会话的自成一行；有承载会话的归那个会话，
 * 只补它的图标、动静、未读与最近时间，不另外列。只读列表里现成的内容，不问引擎、不起进程。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import type {AgentSessionListItem, MessagesLooseChat} from "@notnotype/nb-agent-ui";

import {activeChain} from "../shared/external-chats";
import type {ChatItem} from "../shared/external-chats";
import type {ActivityItem} from "../shared/remote";
import {EXTERNAL_RUNTIME_META} from "./external-chats";
import type {HostMark} from "./host-marks";
import type {RecentSession} from "./session-list";

export interface ExternalConversations {
    /** 没有承载会话的，含归档的。 */
    readonly standalone: ComputedRef<readonly ChatItem[]>;
    /** 会话此刻正接着的那一场；已经换回内置模型、没接过的为 null。 */
    tailOf(session: string): ChatItem | null;
    /** 这个会话接过外部对话，不论现在还接不接着。 */
    carries(session: string): boolean;
    /** 有没看过的回复，而且此刻没有画在哪个对话位置上。 */
    unread(chat: ChatItem): boolean;
    /** 会话接着的那一场有没有没看过的回复。 */
    sessionUnread(session: string): boolean;
}

export function createExternalConversations(options: {
    readonly items: () => readonly ChatItem[];
    /** 正画着的几场。 */
    readonly shown: () => readonly (string | null)[];
}): ExternalConversations {
    const carriers = computed(() => new Map([...new Set(options.items().flatMap((chat) => (chat.caller === undefined ? [] : [chat.caller])))].map((caller) => [caller, activeChain(options.items(), caller).at(-1) ?? null])));
    const unread = (chat: ChatItem): boolean => chat.unread && !options.shown().includes(chat.id);
    const tailOf = (session: string): ChatItem | null => carriers.value.get(session) ?? null;
    return {
        standalone: computed(() => options.items().filter((chat) => chat.caller === undefined)),
        tailOf,
        carries: (session) => carriers.value.has(session),
        unread,
        sessionUnread: (session) => {
            const tail = tailOf(session);
            return tail !== null && unread(tail);
        },
    };
}

/** 没有承载会话的外部对话的行首图标：是哪一家由托管标说，这里只说它是一场对话。 */
export const EXTERNAL_CHAT_ICON = "i-lucide-message-circle";

export const externalStatus = (chat: ChatItem): NonNullable<AgentSessionListItem["status"]> => (chat.waiting ? "waiting" : chat.running ? "running" : chat.outcome === "failed" ? "error" : chat.outcome === "interrupted" ? "interrupted" : "idle");

/**
 * Bot 名单里的几行：没有承载会话的外部对话，与接过外部对话、又不归哪个 Bot 的会话。后一种换回内置模型后仍留在名单里，换一次模型不会让
 * 对话从眼前消失；标题、归档都以会话为准。
 */
export function looseChats({external, project, sessions, activity, profile, hostMark}: {
    readonly external: ExternalConversations;
    readonly project: string | null;
    /** 本作品范围里顶层、未归档的会话；有归属的（Bot 的聊天）不在其中。 */
    readonly sessions: readonly RecentSession[];
    readonly activity: readonly ActivityItem[];
    readonly profile: (key: string) => {readonly name: string; readonly icon?: string};
    /** 由谁托管的小标；不给时没有。 */
    readonly hostMark?: HostMark;
}): readonly MessagesLooseChat[] {
    const hosted = (tail: ChatItem | null) => (hostMark === undefined ? {} : {host: hostMark(tail?.runtime ?? null)});
    const busy = (...states: readonly (string | undefined)[]): MessagesLooseChat["activity"] => (states.some((state) => state === "waiting" || state === "held") ? "waiting" : states.includes("running") ? "running" : "idle");
    return [
        ...external.standalone.value
            .filter((chat) => !chat.archived && (project === null || chat.project?.id === project))
            .map((chat): MessagesLooseChat => ({id: chat.id, title: chat.title, icon: EXTERNAL_CHAT_ICON, source: EXTERNAL_RUNTIME_META[chat.runtime].name, ...hosted(chat), at: chat.updatedAt, activity: busy(externalStatus(chat)), unread: external.unread(chat), deletable: true})),
        ...sessions
            .filter((session) => external.carries(session.id))
            .map((session): MessagesLooseChat => {
                const tail = external.tailOf(session.id);
                const native = profile(session.profile);
                const states = activity.filter((item) => item.root === session.id).map((item) => item.state);
                return {
                    id: session.id,
                    title: session.title,
                    icon: native.icon ?? "i-lucide-bot",
                    source: tail === null ? native.name : EXTERNAL_RUNTIME_META[tail.runtime].name,
                    ...hosted(tail),
                    at: Math.max(session.at, tail?.updatedAt ?? 0),
                    activity: busy(...states, tail === null ? undefined : externalStatus(tail)),
                    unread: external.sessionUnread(session.id),
                };
            }),
    ].toSorted((a, b) => b.at - a.at);
}
