/**
 * “Bot 对话”视图的宿主（BotSessionsHost.vue，docs/specs/agent/conversation.md 输出 82）：点 Bot 或它的一场聊天，在消息视图里打开并把它带到前面；
 * “在会话里看”要标出的那一件，先把搜索词清掉、两层都展开，视图不看了就不再标。会话宿主与聊天树是记录调用的替身，
 * 树怎么读、怎么搜在 delegates.test.ts，名单怎么画在 nb-agent-ui。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref, shallowRef} from "vue";

import type {MessagesTreeAction} from "@notnotype/nb-agent-ui";

import {createViewHead} from "nbook/plugins/workbench/web/views/view-head";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {OwnerContact, SessionOwnerProvider} from "../shared/contracts";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import BotSessionsHost from "./BotSessionsHost.vue";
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
        act: () => undefined,
    } as never;
    const opener = createContactOpener({
        host, providers: () => providers.value, activity: () => [], hasModel: () => true, ownerOf: async () => ({plugin: "nbook.bots", id: "lyra"}),
    });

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
        dispose: () => undefined,
    };
    const visible = ref(true);
    const context = {visible} as never;
    const head = createViewHead(context, "end");
    const highlight = shallowRef<{contact: string; sessionId: string; workId: string} | null>(null);
    const wrapper = mount(defineComponent({
        setup() {
            provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}));
            return () => h(BotSessionsHost, {
                context, hostOf: () => ({key: "neurobook", label: "NeuroBook 托管", icon: {kind: "class" as const, name: "x"}}), host, opener, now: 10_000, providers: providers.value, externalUnread: () => false, statusOf: () => null, trees,
                treesHost: {showWork: () => undefined, stopWork: () => undefined, openFile: () => undefined},
                highlight, opening: () => void calls.push("opening"), opened: () => void calls.push("opened"), notify: () => undefined,
            });
        },
    }), {attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, calls, visible, highlight, treeOpen, head};
}

describe("“Bot 对话”视图", () => {
    it("面板头给了右端：搜索收成一枚放大镜，点开才有输入框；头被收回时名单自己画一行", async () => {
        const {wrapper, head} = mountHost();
        const end = document.body.appendChild(document.createElement("div"));
        head.setSlots({start: null, title: null, end, handle: document.createElement("button")});
        await nextTick();
        expect([wrapper.find("[data-bot-sessions] input").exists(), end.querySelector("input")]).toEqual([false, null]);
        end.querySelector<HTMLElement>("[data-list-search-open]")!.click();
        await flushPromises();
        const input = end.querySelector<HTMLInputElement>("input")!;
        expect(document.activeElement).toBe(input);
        input.value = "没有这个";
        input.dispatchEvent(new Event("input"));
        await nextTick();
        expect(wrapper.find(`[data-messages-contact="${KEY}"]`).exists()).toBe(false);

        head.setSlots(null);
        await nextTick();
        expect(wrapper.get<HTMLInputElement>("[data-bot-sessions] input").element.value).toBe("没有这个");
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
        const {wrapper, visible, highlight} = mountHost();
        const search = wrapper.get<HTMLInputElement>("[data-bot-sessions] input");
        await search.setValue("没有这个");
        expect(wrapper.find("[data-tree-work='w1']").exists()).toBe(false);

        highlight.value = {contact: KEY, sessionId: "bot-lyra.c1", workId: "w1"};
        await flushPromises();
        await nextTick();
        expect(search.element.value).toBe("");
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
