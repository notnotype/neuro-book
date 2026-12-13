/**
 * 等重发的一行（同名 .md；ui/agent-conversation-view.md 的“分轮视图”）。组件自己测显示、倒计时与淡出；
 * 画不画由 AgentConversationTurn 按“最新一轮在跑”定，用整个对话视图测。
 */

import {describe, expect, it} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import {defineComponent, h, shallowRef} from "vue";

import {createAgentContext} from "../../context";
import {createAgentViewRegistry} from "../../registry";
import type {AgentConversationContext, MessageView, RunView} from "../../types";
import {builtinRolesContribution} from "../builtin-roles";
import {builtinToolsContribution} from "../builtin-tools";
import AgentConversationView from "../AgentConversationView.vue";
import {provideAgentView} from "../host";
import AgentRetryNotice from "./AgentRetryNotice.vue";

type Retry = NonNullable<RunView["retry"]>;

function running(retry: Retry | null | undefined, now: number): AgentConversationContext {
    return createAgentContext({now, run: {status: "running", phase: "请求中", ...(retry === undefined ? {} : {retry})}});
}

/** 可以换 ctx 的宿主：宿主每秒整体换 ctx，这里手动换。 */
function mountNotice(initial: AgentConversationContext, locale: "zh-CN" | "en-US" = "zh-CN") {
    const current = shallowRef(initial);
    const Host = defineComponent({
        setup() {
            provideAgentView({locale: () => locale});
            return () => h(AgentRetryNotice, {ctx: current.value});
        },
    });
    const wrapper = mount(Host, {attachTo: document.body});
    return {wrapper, set: async (next: AgentConversationContext) => { current.value = next; await flushPromises(); }};
}

const busy: Retry = {attempt: 2, max: 5, resumeAt: 13_000, cause: {kind: "network", status: 503}};

describe("AgentRetryNotice", () => {
    it("等待：原因、几秒后重发、第几次；秒数随 ctx.now 减，向上取整，到点后停在 0", async () => {
        const view = mountNotice(running(busy, 10_000));
        const root = view.wrapper.get("[data-retry-notice]");
        expect(root.attributes()).toMatchObject({"data-attempt": "2", "data-max": "5", "data-phase": "waiting"});
        expect(root.element.closest("[role=status]")).not.toBeNull();
        expect(root.get(".acv-retry__line").text()).toBe("模型服务繁忙（503），3 秒后重发（第 2/5 次）");
        await view.set(running(busy, 11_200));
        expect(view.wrapper.get(".acv-retry__line").text()).toBe("模型服务繁忙（503），2 秒后重发（第 2/5 次）");
        await view.set(running(busy, 14_000));
        expect(view.wrapper.get(".acv-retry__line").text()).toBe("模型服务繁忙（503），0 秒后重发（第 2/5 次）");
        view.wrapper.unmount();
    });

    it("在途：resumeAt 为 null 时写“正在重发”，是同一个根节点，不卸载；读屏只有原因，整句 aria-hidden", async () => {
        const view = mountNotice(running(busy, 10_000));
        const before = view.wrapper.get("[data-retry-notice]").element;
        await view.set(running({...busy, resumeAt: null}, 10_500));
        const root = view.wrapper.get("[data-retry-notice]");
        expect(root.element).toBe(before);
        expect(root.attributes("data-phase")).toBe("sending");
        expect(root.get(".acv-retry__line").text()).toBe("模型服务繁忙（503），正在重发（第 2/5 次）");
        expect(root.get(".acv-retry__line").attributes("aria-hidden")).toBe("true");
        expect(root.get(".acv-retry__cause").text()).toBe("模型服务繁忙（503）");
        // 下一次重发：次数变了，节点仍是同一个。
        await view.set(running({...busy, attempt: 3, resumeAt: 20_000}, 10_500));
        expect(view.wrapper.get("[data-retry-notice]").element).toBe(before);
        expect(view.wrapper.get("[data-retry-notice]").attributes("data-attempt")).toBe("3");
        view.wrapper.unmount();
    });

    it("原因为 null（压缩、审批的请求在重发，或原因还没到）与没有重发时不画；原因到了才出现", async () => {
        const view = mountNotice(running({...busy, cause: null}, 10_000));
        expect(view.wrapper.find("[data-retry-notice]").exists()).toBe(false);
        await view.set(running(undefined, 10_000));
        expect(view.wrapper.find("[data-retry-notice]").exists()).toBe(false);
        await view.set(running(busy, 10_000));
        expect(view.wrapper.find("[data-retry-notice]").exists()).toBe(true);
        view.wrapper.unmount();
    });

    it("播报区常驻：没有那一行时区已经在、是空的；那一行出现、消失都在同一个区里，区的节点不换", async () => {
        const view = mountNotice(running(undefined, 10_000));
        const region = view.wrapper.get("[role=status]");
        expect(region.find("[data-retry-notice]").exists()).toBe(false);
        expect(region.text()).toBe("");
        await view.set(running(busy, 10_000));
        expect(view.wrapper.get("[role=status]").element).toBe(region.element);
        expect(region.find("[data-retry-notice]").exists()).toBe(true);
        await view.set(running(null, 10_000));
        await flushPromises();
        expect(view.wrapper.get("[role=status]").element).toBe(region.element);
        expect(region.find("[data-retry-notice]").exists()).toBe(false);
        view.wrapper.unmount();
    });

    it("消失：重发清掉（有结果、收口、停止）后这一行不在页面上；重连后按快照恢复", async () => {
        const view = mountNotice(running(busy, 10_000));
        await view.set(running(null, 10_000));
        await flushPromises();
        expect(view.wrapper.find("[data-retry-notice]").exists()).toBe(false);
        await view.set(running(busy, 10_000));
        expect(view.wrapper.get("[data-retry-notice]").attributes("data-attempt")).toBe("2");
        view.wrapper.unmount();
    });

    it("英文界面：原因与整句都换成英文", () => {
        const view = mountNotice(running(busy, 10_000), "en-US");
        expect(view.wrapper.get(".acv-retry__line").text()).toBe("The model service is busy (503), retrying in 3 s (attempt 2/5)");
        view.wrapper.unmount();
    });
});

describe("AgentConversationTurn 里的重发行：只在最新一轮在跑时画", () => {
    const registry = createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution]);
    const messages: MessageView[] = [
        {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "写"}], contentOmitted: false},
        {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "好", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        {kind: "user", id: "u2", timestamp: 3, intent: "normal", blocks: [{kind: "text", text: "再写"}], contentOmitted: false},
    ];

    function mountView(ctx: AgentConversationContext) {
        return mount(AgentConversationView, {
            props: {ctx, registry, locale: "zh-CN", renderers: {}, services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}},
            attachTo: document.body,
        });
    }

    it("最新一轮在跑且有原因时只画一行；不在跑（残留的 retry）或不是最新一轮时不画", async () => {
        const live = mountView(createAgentContext({now: 10_000, messages, run: {status: "running", phase: "", retry: busy}}));
        await flushPromises();
        expect(live.findAll("[data-retry-notice]")).toHaveLength(1);
        // 画在最新一轮（第二条用户消息所在的那一组）里。
        const turns = live.findAll("[data-turn-status]");
        expect(turns.at(-1)!.find("[data-retry-notice]").exists()).toBe(true);
        expect(turns[0]!.find("[data-retry-notice]").exists()).toBe(false);
        live.unmount();

        const idle = mountView(createAgentContext({now: 10_000, messages, run: {status: "idle", phase: "", retry: busy}}));
        await flushPromises();
        expect(idle.find("[data-retry-notice]").exists()).toBe(false);
        idle.unmount();
    });
});
