/** 没有副聊天的替身：只测 bot 记录、主对话与写入链的用例交给 `BotService`。副聊天的行为在 `chats.test.ts` 用真实的测。 */

import type {BotServiceOptions} from "../bots";

export const NO_CHATS: BotServiceOptions["chats"] = {
    load: async () => undefined,
    stop: () => undefined,
    idle: async () => undefined,
    touch: () => undefined,
    summary: () => ({count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}),
    items: async () => [],
    create: async () => ({ok: false, code: "unavailable"}),
    open: () => ({ok: false, code: "unknown-chat"}),
    setFolded: async () => ({ok: false, code: "unknown-chat"}),
    remove: async () => ({ok: false, code: "unknown-chat"}),
    removeAll: async () => true,
    recover: async () => undefined,
    unfinished: () => false,
    sessionIds: () => [],
    profileSwitched: async () => undefined,
    markSeen: async () => ({ok: false, code: "unknown-chat"}),
};
