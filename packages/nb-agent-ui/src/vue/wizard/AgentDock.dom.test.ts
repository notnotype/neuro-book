/**
 * 停靠区（docs/specs/ui/agent-conversation-view.md“输入框与待处理区”）：一次一个、单独提交带会话、没有“全部拒绝”“终止本轮”、
 * 被同步向导压成一条、不移动焦点。
 */
import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {PendingApprovalView, PendingInputView} from "../../types";
import AgentDock from "./AgentDock.vue";

const source = {sessionId: "child-1", name: "核对员", icon: "i-lucide-bot"};
const approval = (id: string): PendingApprovalView => ({kind: "approval", id, toolCallId: `c-${id}`, tool: "write", args: {path: `user://${id}.md`}, preview: {state: "ready", files: []}, source});
const asyncQuestion: PendingInputView = {kind: "question", id: "q1", toolCallId: "c-q1", async: true, questions: [{question: "主角叫什么？", options: [{label: "林舟"}, {label: "陈砚"}]}]};
const twoQuestions = (id: string): PendingInputView => ({kind: "question", id, toolCallId: `c-${id}`, async: true, questions: [{question: `${id} 第一题`, options: [{label: "是"}]}, {question: `${id} 第二题`, options: [{label: "否"}]}]});

function dock(items: readonly PendingInputView[], options: {held?: boolean; state?: never} = {}) {
    return mount(AgentDock, {props: {items, ...(options.held === undefined ? {} : {held: options.held}), ...(options.state === undefined ? {} : {state: options.state})}, attachTo: document.body});
}
const actions = (view: ReturnType<typeof dock>) => (view.emitted("action") ?? []).map(([action]) => action as {type: string; batchKey?: string; sessionId?: string; resolutions?: {kind: string; decision?: string}});

describe("AgentDock", () => {
    it("宿主给了标题时，收起的一条写标题；没有写中文动作与对象名，不露英文工具名", async () => {
        const view = dock([{...approval("a"), title: "修改设定"}], {state: {collapsed: true, index: 0, wizard: {step: 0, answers: {}, approvals: {}, notes: {}}} as never});
        expect(view.get("[data-dock-collapsed]").text()).toContain("修改设定");
        view.unmount();
        const plain = dock([approval("a")], {state: {collapsed: true, index: 0, wizard: {step: 0, answers: {}, approvals: {}, notes: {}}} as never});
        expect(plain.get("[data-dock-collapsed]").text()).toContain("写入《a》");
        expect(plain.get("[data-dock-collapsed]").text()).not.toContain("write");
        plain.unmount();
    });

    it("带来源的标题写子代理与它在等什么、图标换成子代理的；批准单独提交并带事项所在的会话；没有全部拒绝", async () => {
        const view = dock([approval("a")]);
        expect(view.get("[data-agent-dock]").text()).toContain("子代理「核对员」");
        expect(view.find(".acv-wizard-frame__icon.i-lucide-bot").exists()).toBe(true);
        expect(view.find("[data-approval-deny-all]").exists()).toBe(false);
        await view.get("[data-approval-decision='allow']").trigger("click");
        expect(actions(view).filter((action) => action.type === "input.submit")).toEqual([{type: "input.submit", batchKey: "a", sessionId: "child-1", resolutions: {kind: "approval", decision: "allow"}}]);
        view.unmount();
    });

    it("外部 Agent 的事项：标题写客户端与作品、没有打开子会话、会话档的按钮写到重启为止；没有作品时只写客户端", async () => {
        const external = {sessionId: "external-1", name: "codex", icon: "i-lucide-plug", kind: "external" as const};
        const view = dock([{...approval("a"), source: {...external, place: "星瑕"}}]);
        expect(view.get(".acv-wizard-frame__title").text()).toBe("「codex」在《星瑕》：修改文件");
        expect(view.find("[data-dock-open]").exists()).toBe(false);
        expect(view.get("[data-approval-decision='allow-session']").text()).toBe("本次运行期间都批准");
        await view.get("[data-wizard-collapse]").trigger("click");
        expect(view.get("[data-dock-collapsed]").text()).toContain("「codex」在《星瑕》：写入《a》");
        view.unmount();
        const bare = dock([{...approval("a"), source: external, remember: {label: "git diff *"}}]);
        expect(bare.get(".acv-wizard-frame__title").text()).toBe("「codex」：修改文件");
        expect(bare.get("[data-approval-decision='allow-session']").text()).toBe("本次运行期间都批准 git diff *");
        bare.unmount();
    });

    it("代码里调的工具的事项（带 within）：收起的小条也写明是哪个工具里的调用", () => {
        const view = dock([{...approval("a"), within: {tool: "eval"}}], {held: true});
        expect(view.get("[data-dock-collapsed]").text()).toContain("子代理「核对员」：运行脚本里的调用：写入《a》");
        view.unmount();
    });

    it("几个事项一次一个：第 n / m 个、上一个与下一个；打开子会话发 session.select", async () => {
        const view = dock([approval("a"), approval("b")]);
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 2 个");
        expect(view.get("[data-dock-step='previous']").attributes("disabled")).toBeDefined();
        await view.get("[data-dock-step='next']").trigger("click");
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        await view.get("[data-dock-open]").trigger("click");
        expect(actions(view)).toContainEqual({type: "session.select", sessionId: "child-1"});
        view.unmount();
    });

    it("同向导：第一行是为什么问，always 为 false 只少“以后都允许”，remember 为 false 两个都没有（ui/agent-conversation-view.md 验收 45）", async () => {
        const view = dock([{...approval("a"), reason: "审批模式是“每次询问”"}, {...approval("b"), reason: "你的规则要求询问", always: false}, {...approval("c"), reason: "改用户设置总要问", remember: false}]);
        const decisions = () => view.findAll("[data-approval-decision]").map((node) => node.attributes("data-approval-decision"));
        expect(view.get("[data-approval-reason]").text()).toBe("审批模式是“每次询问”");
        expect(decisions()).toEqual(["allow", "allow-session", "allow-always", "deny"]);
        await view.get("[data-dock-step='next']").trigger("click");
        expect(view.get("[data-approval-reason]").text()).toBe("你的规则要求询问");
        expect(decisions()).toEqual(["allow", "allow-session", "deny"]);
        await view.get("[data-dock-step='next']").trigger("click");
        expect(view.get("[data-approval-reason]").text()).toBe("改用户设置总要问");
        expect(decisions()).toEqual(["allow", "deny"]);
        view.unmount();
    });

    it("看到的那个答完消失后，停在原来的位置；前面的消失时还是它", async () => {
        const view = dock([approval("a"), approval("b"), approval("c")]);
        await view.get("[data-dock-step='next']").trigger("click");
        await view.setProps({items: [approval("b"), approval("c")]});
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 2 个");
        expect(view.get("[data-agent-dock]").text()).toContain("b.md");
        view.unmount();
    });

    it("提问事项的题号按事项算：在前一个翻到第二题，换到下一个从第一题开始；标题行写第几个与第几题", async () => {
        const view = dock([twoQuestions("x"), twoQuestions("y")]);
        await view.get("[data-question-step='next']").trigger("click");
        // 受控：宿主经 state 放回，组件里也已记下。
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 2 个 · 第 2 / 2 题");
        await view.get("[data-dock-step='next']").trigger("click");
        expect(view.get("[data-agent-dock]").text()).toContain("y 第一题");
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个 · 第 1 / 2 题");
        // 前一个答完消失：留在原来的位置，接着的这个也从第一题开始。
        await view.get("[data-question-step='next']").trigger("click");
        await view.setProps({items: [twoQuestions("y"), twoQuestions("z")]});
        expect(view.get("[data-agent-dock]").text()).toContain("y 第二题");
        await view.setProps({items: [twoQuestions("z")]});
        expect(view.get("[data-agent-dock]").text()).toContain("z 第一题");
        view.unmount();
    });

    it("焦点在停靠区里时，翻到下一个、收起、展开之后焦点还在停靠区里", async () => {
        const view = dock([approval("a"), approval("b")]);
        const next = view.get<HTMLElement>("[data-dock-step='next']");
        next.element.focus();
        await next.trigger("click");
        await nextTick();
        // 到了最后一个，“下一个”不可用：焦点换到“上一个”。
        expect(document.activeElement?.getAttribute("data-dock-step")).toBe("previous");
        view.get<HTMLElement>("[data-wizard-collapse]").element.focus();
        await view.get("[data-wizard-collapse]").trigger("click");
        await nextTick();
        expect(document.activeElement?.hasAttribute("data-dock-expand")).toBe(true);
        await view.get("[data-dock-expand]").trigger("click");
        await nextTick();
        expect(document.activeElement?.hasAttribute("data-wizard-collapse")).toBe(true);
        view.unmount();
    });

    it("恢复的状态按位置给出看到的那个；之后前面的事项出现、消失，看到的还是它", async () => {
        const view = dock([approval("a"), approval("b"), approval("c")], {state: {collapsed: false, index: 1, wizard: {step: 0, answers: {}, approvals: {}, notes: {}}} as never});
        expect(view.get("[data-agent-dock]").text()).toContain("b.md");
        await view.setProps({items: [approval("new"), approval("a"), approval("b"), approval("c")]});
        expect(view.get("[data-agent-dock]").text()).toContain("b.md");
        expect(view.get("[data-wizard-count]").text()).toBe("第 3 / 4 个");
        view.unmount();
    });

    it("异步提问没有来源与终止本轮，提交不带会话", async () => {
        const view = dock([asyncQuestion]);
        expect(view.get("[data-agent-dock]").text()).not.toContain("子代理");
        expect(view.find("[data-question-stop]").exists()).toBe(false);
        view.unmount();
    });

    it("同步向导在时收成一条、不能展开；能收起、展开，经 dock.state 交出；出现时不抢焦点", async () => {
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
        const view = dock([approval("a"), asyncQuestion]);
        expect(document.activeElement).toBe(input);
        await view.get("[data-wizard-collapse]").trigger("click");
        expect(view.get("[data-dock-collapsed]").text()).toContain("2 个待处理");
        expect(view.get("[data-dock-collapsed]").text()).toContain("子代理「核对员」");
        expect(actions(view).filter((action) => action.type === "dock.state").at(-1)).toMatchObject({type: "dock.state"});
        await view.get("[data-dock-expand]").trigger("click");
        expect(view.find("[data-dock-collapsed]").exists()).toBe(false);

        await view.setProps({held: true});
        expect(view.find("[data-dock-collapsed]").exists()).toBe(true);
        expect(view.find("[data-dock-expand]").exists()).toBe(false);
        await view.setProps({held: false});
        expect(view.find("[data-dock-collapsed]").exists()).toBe(false);
        view.unmount();
        input.remove();
    });
});
