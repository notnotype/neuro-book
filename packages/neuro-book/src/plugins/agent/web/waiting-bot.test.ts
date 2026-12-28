/**
 * 顶栏 Bot 等待状态点选择（F9）：别的 Bot 的主聊天、副聊天或其派出的活等你处理时，即使尚未展开过它的聊天清单（`chats.of` 还在 loading），
 * 也应依据联系人汇总 `chats.waiting` 点亮顶栏状态点。
 */

import {describe, expect, test} from "bun:test";
import {shallowRef} from "vue";

import type {OwnerChat, OwnerContact, OwnerContactsState, SessionOwnerProvider} from "../shared/contracts";
import {gatedProvider} from "./owner-providers";
import {collectVisibleBotKeys, createVisibilityTracker, resolveWaitingChatSession, selectWaitingOtherBot} from "./waiting-bot";

function makeProvider(contacts: readonly OwnerContact[], chatsById: Readonly<Record<string, {readonly state: OwnerContactsState; readonly items: readonly OwnerChat[]}>> = {}) {
    const provider: SessionOwnerProvider = {
        contacts: shallowRef(contacts),
        state: shallowRef({kind: "ready" as const}),
        reload: () => undefined,
        open: async () => ({ok: true, sessionId: "bot-lyra"}),
        seen: () => undefined,
        chats: {
            follow: () => () => undefined,
            of: (id) => chatsById[id] ?? {state: {kind: "loading"}, items: []},
            reload: () => undefined,
            create: async () => ({ok: false, code: "unsupported", message: ""}),
            remove: async () => ({ok: false, code: "unsupported", message: ""}),
        },
    };
    return gatedProvider({published: true, implementation: () => provider});
}

describe("selectWaitingOtherBot", () => {
    test("当前屏幕上的 Bot 等时不亮，别的 Bot 主聊天等时指向该主聊天", () => {
        const provider = makeProvider([
            {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null},
            {id: "nova", name: "诺娃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null},
        ]);
        const items = [{id: "bot-lyra", root: "bot-lyra", state: "waiting" as const}];
        expect(selectWaitingOtherBot([{plugin: "nbook.bots", provider}], items, new Set(["nbook.bots/lyra"]))).toBeNull();
        expect(selectWaitingOtherBot([{plugin: "nbook.bots", provider}], [...items, {id: "bot-nova", root: "bot-nova", state: "waiting" as const}], new Set(["nbook.bots/lyra"]))).toEqual({
            plugin: "nbook.bots",
            contactId: "nova",
            key: "nbook.bots/nova",
            sessionId: "bot-nova",
        });
    });

    test("F9：刷新后未展开过另一位 Bot 的聊天清单时，其副聊天或副聊天派出的活在等（contact.chats.waiting > 0）也要点亮顶栏状态点", () => {
        const provider = makeProvider([
            {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null},
            {id: "nova", name: "诺娃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null, chats: {unreadOthers: 0, waiting: 1, running: 0}},
        ]);
        // chats.of("nova") 保持未 follow 的 loading/空数组，activity 只有副聊天子会话（或尚未跟到主会话）
        const found = selectWaitingOtherBot([{plugin: "nbook.bots", provider}], [], new Set(["nbook.bots/lyra"]));
        expect(found).toEqual({
            plugin: "nbook.bots",
            contactId: "nova",
            key: "nbook.bots/nova",
            sessionId: null,
        });
    });

    test("F9：点顶栏状态点遇到未展开过的 Bot 时临时 follow 清单定位到具体在等的副聊天，并在完成后放开订阅", async () => {
        const state = shallowRef<OwnerContactsState>({kind: "loading"});
        const items = shallowRef<readonly OwnerChat[]>([]);
        const log: string[] = [];
        const raw: SessionOwnerProvider = {
            contacts: shallowRef([]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: true, sessionId: "bot-nova"}),
            seen: () => undefined,
            chats: {
                follow: (id) => {
                    log.push(`follow:${id}`);
                    queueMicrotask(() => {
                        items.value = [
                            {id: "main", sessionId: "bot-nova", main: true, title: null, unread: 0, at: 1, activity: "idle", unavailable: null},
                            {id: "c2", sessionId: "bot-nova.c2", main: false, title: "二稿", unread: 0, at: 2, activity: "waiting", unavailable: null},
                        ];
                        state.value = {kind: "ready"};
                    });
                    return () => void log.push(`leave:${id}`);
                },
                of: () => ({state: state.value, items: items.value}),
                reload: () => undefined,
                create: async () => ({ok: false, code: "unsupported", message: ""}),
                remove: async () => ({ok: false, code: "unsupported", message: ""}),
            },
        };
        const provider = gatedProvider({published: true, implementation: () => raw});
        expect(await resolveWaitingChatSession(provider, "nova", () => [])).toBe("bot-nova.c2");
        expect(log).toEqual(["follow:nova", "leave:nova"]);
    });

    test("F9：聊天清单曾加载失败（state: failed）时，点顶栏点触发 follow 重试应等待新结果而不是同步放弃返回 null", async () => {
        const state = shallowRef<OwnerContactsState>({kind: "failed", code: "disconnected"});
        const items = shallowRef<readonly OwnerChat[]>([]);
        const log: string[] = [];
        const raw: SessionOwnerProvider = {
            contacts: shallowRef([]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: true, sessionId: "bot-nova"}),
            seen: () => undefined,
            chats: {
                follow: (id) => {
                    log.push(`follow:${id}`);
                    queueMicrotask(() => {
                        state.value = {kind: "loading"};
                        queueMicrotask(() => {
                            items.value = [
                                {id: "main", sessionId: "bot-nova", main: true, title: null, unread: 0, at: 1, activity: "idle", unavailable: null},
                                {id: "c2", sessionId: "bot-nova.c2", main: false, title: "二稿", unread: 0, at: 2, activity: "waiting", unavailable: null},
                            ];
                            state.value = {kind: "ready"};
                        });
                    });
                    return () => void log.push(`leave:${id}`);
                },
                of: () => ({state: state.value, items: items.value}),
                reload: () => undefined,
                create: async () => ({ok: false, code: "unsupported", message: ""}),
                remove: async () => ({ok: false, code: "unsupported", message: ""}),
            },
        };
        const provider = gatedProvider({published: true, implementation: () => raw});
        expect(await resolveWaitingChatSession(provider, "nova", () => [])).toBe("bot-nova.c2");
        expect(log).toEqual(["follow:nova", "leave:nova"]);
    });

    test("F9：视图浮出或停靠切换时新实例先挂载、旧实例后卸载，可见性跟踪器保持可见，顶栏不会错亮", () => {
        const tracker = createVisibilityTracker();
        const oldInstance = tracker.attach(true);
        expect(tracker.visible.value).toBe(true);
        // 浮出或换组：新实例先挂上并标记可见，随后旧实例卸载。
        const newInstance = tracker.attach(true);
        oldInstance.detach();
        expect(tracker.visible.value).toBe(true);
        // 新实例被折叠隐藏才真正不可见。
        newInstance.set(false);
        expect(tracker.visible.value).toBe(false);
        newInstance.detach();
        expect(tracker.visible.value).toBe(false);
    });

    test("F9：查看 Bot 的子会话（按树根归属）或在编辑区标签页打开 Bot 时，计入当前屏幕可见 Bot，不触发顶栏错亮", () => {
        const provider = makeProvider([
            {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null},
            {id: "nova", name: "诺娃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null},
        ]);
        const lyraOwner = {plugin: "nbook.bots", id: "lyra"};
        const novaOwner = {plugin: "nbook.bots", id: "nova"};
        // 打开星璃子会话时 rootOwner 仍为星璃，顶栏点不为星璃亮，只在诺娃等时亮。
        const visibleSubsession = collectVisibleBotKeys({
            viewVisible: true,
            companionMounted: 0,
            companionVisible: false,
            viewRootOwner: lyraOwner,
            pageVisible: false,
            pageRootOwner: null,
            deskVisible: false,
            deskRootOwner: null,
        });
        expect(selectWaitingOtherBot(
            [{plugin: "nbook.bots", provider}],
            [{id: "sub-1", root: "bot-lyra", state: "waiting"}],
            visibleSubsession,
        )).toBeNull();

        // 在编辑区标签页打开诺娃且右栏隐藏时，诺娃也计入可见。
        const visiblePage = collectVisibleBotKeys({
            viewVisible: false,
            companionMounted: 0,
            companionVisible: false,
            viewRootOwner: null,
            pageVisible: true,
            pageRootOwner: novaOwner,
            deskVisible: false,
            deskRootOwner: null,
        });
        expect(selectWaitingOtherBot(
            [{plugin: "nbook.bots", provider}],
            [{id: "bot-nova", root: "bot-nova", state: "waiting"}],
            visiblePage,
        )).toBeNull();
    });

    test("F10：书房看板娘打开状态下组件卸载（未先发 update:open(false)）后，可见性归零，不再挡住主 Bot 的顶栏提醒点", () => {
        const deskVisibility = createVisibilityTracker();
        const deskHandle = deskVisibility.attach(false);
        deskHandle.set(true);
        expect(deskVisibility.visible.value).toBe(true);
        // 卸载仅调 detach，没有额外 set(false)
        deskHandle.detach();
        expect(deskVisibility.visible.value).toBe(false);
    });
});
