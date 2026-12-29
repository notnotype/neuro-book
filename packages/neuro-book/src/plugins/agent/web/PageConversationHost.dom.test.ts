/**
 * 编辑区整页对话外壳（PageConversationHost.vue，docs/specs/agent/conversation.md 输出 79）：
 * 没接上模型且没有打开会话时，与右栏、写作浮窗、书房看板娘统一呈现同一套 `ContactCover` + `ModelDoor` 第一屏（单“接上模型”入口，底层对话置为 inert 隐藏），
 * 接通后撤去盖层、聚焦输入框并允许插入暂存引用；已打开的会话保持可读，仅在点“接上模型”时原地覆盖接入面板。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, markRaw, nextTick, ref, shallowRef} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {OwnerContact, SessionOwnerProvider} from "../shared/contracts";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import {createModelConnect} from "./model-gate";
import PageConversationHost from "./PageConversationHost.vue";
import {agentCatalogs} from "./text";

const FakeConversation = markRaw(defineComponent({
    setup(_props, {expose}) {
        const inserted: string[] = [];
        expose({
            focusComposer: () => void (document.body.dataset.pageComposerFocused = "yes"),
            insertIntoComposer: (text: string) => {
                inserted.push(text);
                document.body.dataset.pageInserted = inserted.join("|");
                return true;
            },
        });
        return () => h("div", {"data-fake-page-conversation": ""}, [
            h("button", {type: "button", "data-fake-inner-add": ""}, "底层对话按钮"),
        ]);
    },
}));

const FakeConnectPanel = markRaw(defineComponent({
    emits: ["leave"],
    setup(_props, {emit}) {
        return () => h("div", {"data-fake-connect-panel": ""}, [
            h("button", {type: "button", "data-fake-leave": "", onClick: () => emit("leave")}, "返回"),
        ]);
    },
}));

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
    delete document.body.dataset.pageComposerFocused;
    delete document.body.dataset.pageInserted;
});

function mountPage(options: {contacts?: readonly OwnerContact[]; hasModel?: boolean; sessionId?: string | null} = {}) {
    const hasModel = ref<boolean | null>(options.hasModel ?? false);
    const sessionId = shallowRef<string | null>(options.sessionId ?? null);
    const contacts = shallowRef<readonly OwnerContact[]>(options.contacts ?? [
        {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: null, unavailable: null, pinnedAt: null},
    ]);
    const provider: SessionOwnerProvider = {
        contacts,
        state: shallowRef({kind: "ready" as const}),
        reload: () => undefined,
        open: async () => ({ok: true, sessionId: "s-1"}),
        seen: () => undefined,
    };
    const modelConnect = createModelConnect({
        hasModel,
        service: {load: async () => FakeConnectPanel, reset: () => undefined},
        openSettings: () => undefined,
        report: () => undefined,
    });
    const wrapper = mount(PageConversationHost, {
        attachTo: document.body,
        global: {provide: provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))},
        props: {
            conversation: {} as never,
            conversationView: FakeConversation,
            host: {sessionId} as never,
            providers: [{plugin: "nbook.bots", provider}],
            hasModel: hasModel.value,
            modelConnect,
            connectPosition: "page",
        },
    });
    mounted.push({
        unmount: () => {
            wrapper.unmount();
            modelConnect.dispose();
        },
    });
    return {wrapper, hasModel, sessionId, contacts, modelConnect};
}

describe("PageConversationHost 整页没接模型第一屏", () => {
    it("没接模型且未开会话时覆盖统一第一屏（单一“接上模型”按钮，底层对话 inert 淡出）；点按钮原地打开接入面板，接好后聚焦输入框并允许插入引用", async () => {
        const {wrapper, hasModel} = mountPage({hasModel: false, sessionId: null});
        expect(wrapper.find("[data-model-door]").exists()).toBe(true);
        expect(wrapper.get("[data-model-door]").text()).toContain("现在就能写");
        expect(wrapper.get("[data-model-door]").text()).toContain("星璃就能陪你聊剧情");
        expect(wrapper.findAll("[data-model-door-connect]")).toHaveLength(1);
        expect(wrapper.get(".page-conversation-host__conversation").attributes("inert")).toBeDefined();

        const exposed = wrapper.vm as unknown as {composerReady(): boolean; insertIntoComposer(text: string): boolean};
        expect(exposed.composerReady()).toBe(false);
        expect(exposed.insertIntoComposer("[第一章.md](project://第一章.md) ")).toBe(false);

        await wrapper.get("[data-model-door-connect]").trigger("click");
        await Promise.resolve();
        await nextTick();
        expect(wrapper.find("[data-fake-connect-panel]").exists()).toBe(true);

        hasModel.value = true;
        await wrapper.setProps({hasModel: true});
        await nextTick();
        await nextTick();
        expect(wrapper.find("[data-model-door]").exists()).toBe(false);
        expect(wrapper.find("[data-fake-connect-panel]").exists()).toBe(false);
        expect(document.body.dataset.pageComposerFocused).toBe("yes");
        expect(exposed.composerReady()).toBe(true);
        expect(exposed.insertIntoComposer("[第一章.md](project://第一章.md) ")).toBe(true);
        expect(document.body.dataset.pageInserted).toBe("[第一章.md](project://第一章.md) ");
    });

    it("非星璃 Bot 显示其圆形头像；已打开会话时保持会话可读，点眉区“接上模型”才原地盖接入面板", async () => {
        const other = mountPage({
            hasModel: false,
            sessionId: null,
            contacts: [{id: "vega", name: "织女", avatar: "https://example.test/vega.png", unread: 0, seenSeq: 0, last: null, sessionId: null, unavailable: null, pinnedAt: null}],
        });
        expect(other.wrapper.get("[data-model-door]").text()).toContain("织女就能陪你聊剧情");
        expect(other.wrapper.get("[data-model-door] img").attributes("src")).toBe("https://example.test/vega.png");

        const opened = mountPage({hasModel: false, sessionId: "existing-session"});
        expect(opened.wrapper.find("[data-model-door]").exists()).toBe(false);
        opened.modelConnect.open("page", "notice");
        await Promise.resolve();
        await nextTick();
        expect(opened.wrapper.find("[data-fake-connect-panel]").exists()).toBe(true);
    });
});
