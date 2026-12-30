/**
 * “会话”视图的宿主（SessionHubHost.vue，docs/specs/agent/conversation.md 输出 82）：点 Bot 或它的一场聊天，在消息视图里打开并把它带到前面；
 * “在会话里看”要标出的那一件，先把搜索词清掉、两层都展开，视图不看了就不再标。会话宿主与聊天树是记录调用的替身，
 * 树怎么读、怎么搜在 delegates.test.ts，名单怎么画在 nb-agent-ui。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref, shallowRef} from "vue";

import type {MessagesTreeAction} from "@notnotype/nb-agent-ui";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {OwnerContact, SessionOwnerProvider} from "../shared/contracts";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import SessionHubHost from "./SessionHubHost.vue";
import {createHubState} from "./hub-state";
import type {ChatTrees, ChatTreesHost} from "./chat-trees";
import {createContactOpener} from "./contact-opener";
import {gatedProvider} from "./owner-providers";
import {agentCatalogs} from "./text";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const KEY = "nbook.bots/lyra";

function mountHost() {
    const calls: string[] = [];
    const contacts = shallowRef<readonly OwnerContact[]>([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null}]);
    const provider: SessionOwnerProvider = {
        contacts,
        state: shallowRef({kind: "ready" as const}),
        reload: () => undefined,
        open: async (_id, sessionId) => ({ok: true, sessionId: sessionId ?? "bot-lyra"}),
        seen: () => undefined,
    };
    const providers = shallowRef([{plugin: "nbook.bots", provider: gatedProvider({published: true, implementation: () => provider})}]);
    const sessionId = ref<string | null>(null);
    const host = {
        sessionId, owner: ref(null), shownSeq: ref(0), opened: ref(0),
        open: async (id: string) => {
            calls.push(`open ${id}`);
            sessionId.value = id;
        },
        detach: () => undefined,
        act: (action: {type: string}) => void calls.push(action.type),
    } as never;
    const opener = createContactOpener({
        host, providers: () => providers.value, activity: () => [], hasModel: () => true, ownerOf: async () => ({plugin: "nbook.bots", id: "lyra"}),
    });

    const focused: (string | null)[] = [];
    const treeOpen = ref(false);
    const chatOpen = ref(false);
    const trees: ChatTrees = {
        treeOf: () => ({
            open: treeOpen.value, state: {kind: "ready"}, creating: false, problem: null, files: null,
            chats: [
                {sessionId: "bot-lyra", main: true, title: "主聊天", at: 1, unread: 0, activity: "idle", unavailable: null, works: [], open: false},
                {sessionId: "bot-lyra.c1", main: false, title: "第二卷大纲", at: 1, unread: 0, activity: "idle", unavailable: null, works: [{id: "w1", title: "查时间线", state: "run", line: "", time: ""}], open: chatOpen.value},
            ],
        }),
        handle: (_key: string, action: MessagesTreeAction, treeHost: ChatTreesHost) => {
            if (action.type === "tree.toggle") treeOpen.value = action.open;
            else if (action.type === "chat.toggle") chatOpen.value = action.open;
            else if (action.type === "chat.open") treeHost.openChat(action.sessionId);
        },
        setSearchQuery: () => undefined,
        setFocus: (contact: string | null) => void focused.push(contact),
        dispose: () => undefined,
    };
    const list = {
        items: shallowRef([{id: "s1", title: "第二卷转折梳理", updatedAt: 1, status: "idle" as const}]), roots: shallowRef([]), query: ref(""), scope: ref("all"), canScope: false, profiles: shallowRef([]),
        showArchived: ref(false), loading: ref(false), error: ref(null), now: ref(10_000), expanded: ref({}), toggleProfile: () => undefined, setScope: () => undefined, setShowArchived: () => undefined, refresh: async () => undefined,
    } as never;
    const state = createHubState();
    const searchRequest = shallowRef(0);
    const visible = ref(true);
    const highlight = shallowRef<{contact: string; sessionId: string; workId: string} | null>(null);
    const wrapper = mount(defineComponent({
        setup() {
            provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}));
            return () => h(SessionHubHost, {
                context: {visible} as never, host, opener, list, state, searchRequest, pickProfile: async () => undefined, hostOf: () => ({key: "neurobook", label: "NeuroBook 托管", icon: {kind: "class", name: "x"}}), providers: providers.value, externalUnread: () => false, statusOf: () => null, trees,
                treesHost: {showWork: () => undefined, stopWork: () => undefined, openFile: () => undefined},
                highlight, opening: () => void calls.push("opening"), opened: () => void calls.push("opened"), notify: () => undefined,
            });
        },
    }), {attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, calls, visible, highlight, treeOpen, state, searchRequest, focused};
}

describe("“会话”视图", () => {
    it("两份名单在一起，窄轨换成只看一位时跟着她的聊天，离开就不跟", async () => {
        const {wrapper, focused, calls} = mountHost();
        expect([wrapper.find("[data-messages-contact]").exists(), wrapper.find("[data-session='s1']").exists()]).toEqual([true, true]);
        await wrapper.get("[data-session='s1']").trigger("click");
        expect(calls).toEqual(["session.select", "opened"]);
        await wrapper.get(`[data-hub-stop="bot:${KEY}"]`).trigger("click");
        expect([wrapper.find("[data-messages-contact]").exists(), wrapper.find("[data-session='s1']").exists()]).toEqual([true, false]);
        expect(focused.at(-1)).toBe(KEY);
        mounted.splice(0)[0]!.unmount();
        expect(focused.at(-1)).toBeNull();
    });

    it("命令“搜索会话”来一次，打开搜索框并聚焦", async () => {
        const {wrapper, searchRequest} = mountHost();
        expect(wrapper.find("[data-hub-search]").exists()).toBe(false);
        searchRequest.value += 1;
        await flushPromises();
        expect(document.activeElement).toBe(wrapper.get("[data-hub-search] input").element);
    });

    it("点 Bot 打开它的主对话，点一场聊天打开那一场；盖着聊天的先让开，再把消息视图带到前面", async () => {
        const {wrapper, calls, treeOpen} = mountHost();
        await wrapper.get(`[data-messages-contact="${KEY}"]`).trigger("click");
        await flushPromises();
        expect(calls[0]).toBe("opening");
        expect([...calls].sort()).toEqual(["open bot-lyra", "opened", "opening"]);

        calls.length = 0;
        treeOpen.value = true;
        await flushPromises();
        await wrapper.get("[data-chat='bot-lyra.c1']").trigger("click");
        await flushPromises();
        expect(calls[0]).toBe("opening");
        expect([...calls].sort()).toEqual(["open bot-lyra.c1", "opened", "opening"]);
    });

    it("要标出的一件藏在收着的两层里、又被搜索词筛着：清掉词、展开到它；点了别的或视图不看了就不再标", async () => {
        const {wrapper, visible, highlight, state} = mountHost();
        state.query.value = "没有这个";
        await flushPromises();
        expect(wrapper.find("[data-tree-work='w1']").exists()).toBe(false);

        highlight.value = {contact: KEY, sessionId: "bot-lyra.c1", workId: "w1"};
        await flushPromises();
        await nextTick();
        expect(state.query.value).toBe("");
        expect(wrapper.find("[data-tree-work='w1']").exists()).toBe(true);
        expect(wrapper.find("[data-work-highlight]").exists()).toBe(true);

        await wrapper.get(`[data-messages-contact="${KEY}"]`).trigger("click");
        expect(highlight.value).toBeNull();

        highlight.value = {contact: KEY, sessionId: "bot-lyra.c1", workId: "w1"};
        await flushPromises();
        visible.value = false;
        await nextTick();
        expect(highlight.value).toBeNull();
    });
});
