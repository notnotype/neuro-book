/**
 * FeedbackDraftCard 与 ReportIssueLine（同名 .md；docs/specs/feedback/messages.md 输出 7、23，issue-reports.md 输出 17）：草稿卡片按编号
 * 查共享的摘要（来源是内存里的 `MemoryMessages`，订阅与事件都是真的接口），四种状态与失败、进行中各画各的，状态随事件变；点击经宿主给的
 * `openFeedbackDraft` 交出编号。高度不随状态变是几何，happy-dom 不排版，由 Lab 的截图看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {openFeedbackDraftKey, setFeedbackDraftOpener} from "../card-context";
import {provideDraftIndexApi} from "../draft-index";
import {createMemoryMessages, draftSummary} from "../lab/memory-messages";
import type {MemoryMessages} from "../lab/memory-messages";
import {feedbackCatalogs} from "../text";
import FeedbackDraftCard from "./FeedbackDraftCard.vue";
import ReportIssueLine from "./ReportIssueLine.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = "";
});

const DRAFT = draftSummary("d-1", {title: "引用失联", excerpt: "移入子目录后引用不再跳转"});

/** 真实 `feedback_draft` 的调用形状：成功时结果的 `details` 带草稿编号（`backend/tools.ts`）。 */
function draftCall(patch: Partial<ToolCallView> = {}): ToolCallView {
    return {
        id: "c1",
        name: "feedback_draft",
        toolId: "nbook.feedback.feedback_draft",
        status: "success",
        args: {title: "调用里写的标题", body: "调用里写的正文"},
        result: {text: "草稿 d-1 已交给用户审阅。", truncated: false, details: {draft: "d-1"}},
        ...patch,
    };
}

async function mountCard(call: ToolCallView, api: MemoryMessages, options: {readonly locale?: "zh-CN" | "en-US"} = {}) {
    const opened: string[] = [];
    cleanup.push(provideDraftIndexApi(api));
    const port = testTextPort(options.locale ?? "zh-CN", {"nbook.feedback": feedbackCatalogs});
    const wrapper = mount(FeedbackDraftCard, {
        props: {call, sessionId: "s-1"},
        global: {provide: {...provideText(port), [openFeedbackDraftKey as symbol]: (id: string) => opened.push(id)}},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, opened};
}

const state = (wrapper: ReturnType<typeof mount>): string | undefined => wrapper.get("[data-feedback-card='draft']").attributes("data-state");

describe("FeedbackDraftCard", () => {
    it("草稿还在：写标题与正文摘要，点“审阅”交出草稿编号", async () => {
        const {wrapper, opened} = await mountCard(draftCall(), createMemoryMessages({drafts: [DRAFT]}));
        expect(state(wrapper)).toBe("draft");
        expect(wrapper.text()).toContain("引用失联");
        expect(wrapper.text()).toContain("移入子目录后引用不再跳转");
        expect(wrapper.get("[data-feedback-card='draft']").attributes("data-draft-id")).toBe("d-1");
        await wrapper.get("[data-feedback-card-review]").trigger("click");
        expect(opened).toEqual(["d-1"]);
    });

    it("摘要读到之前不写“草稿已不在”：没有动作，标题与正文取调用参数", async () => {
        const api = createMemoryMessages({drafts: [DRAFT]});
        const held = api.holdNextIndex();
        const {wrapper} = await mountCard(draftCall(), api);
        expect(state(wrapper)).toBe("loading");
        expect(wrapper.text()).toContain("调用里写的标题");
        expect(wrapper.find("[data-feedback-card-review]").exists()).toBe(false);
        expect(wrapper.text()).not.toContain("草稿已不在");
        held.release();
        await flushPromises();
        expect(state(wrapper)).toBe("draft");
    });

    it("正在发送、已发送：按钮可点，点了交出同一个编号", async () => {
        const api = createMemoryMessages({drafts: [DRAFT]});
        const {wrapper, opened} = await mountCard(draftCall(), api);

        api.setOutbox({pending: [{draftId: "d-1", title: "引用失联", category: "problem", storedAt: 1, sentEver: false, cancellable: true}], sent: []});
        api.removeDraft("d-1");
        await flushPromises();
        expect(state(wrapper)).toBe("pending");
        expect(wrapper.get("[data-feedback-card-open]").text()).toBe("正在发送");
        // 待发的摘要没有正文：沿用见过的草稿摘要。
        expect(wrapper.text()).toContain("移入子目录后引用不再跳转");
        await wrapper.get("[data-feedback-card-open]").trigger("click");

        api.setOutbox({pending: [], sent: [{draftId: "d-1", messageId: "m-1", title: "引用失联", category: "problem", excerpt: "发出去的正文", sentAt: 2}]});
        await flushPromises();
        expect(state(wrapper)).toBe("sent");
        expect(wrapper.get("[data-feedback-card-open]").text()).toBe("已发送");
        expect(wrapper.text()).toContain("发出去的正文");
        await wrapper.get("[data-feedback-card-open]").trigger("click");
        expect(opened).toEqual(["d-1", "d-1"]);
    });

    it("草稿已不在：徽标不可点，标题与正文取调用参数", async () => {
        const {wrapper, opened} = await mountCard(draftCall(), createMemoryMessages());
        expect(state(wrapper)).toBe("missing");
        expect(wrapper.text()).toContain("草稿已不在");
        expect(wrapper.text()).toContain("调用里写的标题");
        expect(wrapper.text()).toContain("调用里写的正文");
        expect(wrapper.find("button").exists()).toBe(false);
        expect(opened).toEqual([]);
    });

    it("调用成功却没有草稿编号：按“草稿已不在”画", async () => {
        const {wrapper} = await mountCard(draftCall({result: {text: "草稿已交给用户审阅。", truncated: false}}), createMemoryMessages({drafts: [DRAFT]}));
        expect(state(wrapper)).toBe("missing");
    });

    it("工具失败：画失败的样子，写失败原因，没有“审阅”", async () => {
        const call = draftCall({status: "error", error: "草稿放不下了：这次对话已经写了 3 份。", result: undefined});
        const {wrapper} = await mountCard(call, createMemoryMessages({drafts: [DRAFT]}));
        expect(state(wrapper)).toBe("error");
        expect(wrapper.text()).toContain("失败");
        expect(wrapper.text()).toContain("草稿放不下了");
        expect(wrapper.find("[data-feedback-card-review]").exists()).toBe(false);
    });

    it("调用还在生成：画进行中，标题取已经有的参数，没有标题时写“正在写草稿”", async () => {
        const api = createMemoryMessages();
        const generating = await mountCard(draftCall({status: "streaming", args: {title: "只写了一半"}, result: undefined}), api);
        expect(state(generating.wrapper)).toBe("running");
        expect(generating.wrapper.text()).toContain("只写了一半");
        expect(generating.wrapper.find("button").exists()).toBe(false);

        const empty = await mountCard(draftCall({status: "running", args: {}, result: undefined}), api);
        expect(empty.wrapper.text()).toContain("正在写草稿");
    });

    it("草稿的标题与归属事件让卡片跟着变，卸载后订阅退掉", async () => {
        const api = createMemoryMessages({drafts: [DRAFT]});
        const {wrapper} = await mountCard(draftCall(), api);
        api.setDraft({...DRAFT, title: "改过的标题", version: 2});
        await flushPromises();
        expect(wrapper.text()).toContain("改过的标题");
        expect(api.stats.active).toBe(1);
        wrapper.unmount();
        expect(api.stats.active).toBe(0);
    });

    it("英文界面", async () => {
        const {wrapper} = await mountCard(draftCall(), createMemoryMessages({drafts: [DRAFT]}), {locale: "en-US"});
        expect(wrapper.get("[data-feedback-card-review]").text()).toBe("Review");
    });

    it("宿主没有 provide 打开函数时，窗口接上来的那一个收到编号；收回之后点了也不出错", async () => {
        const api = createMemoryMessages({drafts: [DRAFT]});
        cleanup.push(provideDraftIndexApi(api));
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
        const wrapper = mount(FeedbackDraftCard, {props: {call: draftCall(), sessionId: null}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await flushPromises();

        const opened: string[] = [];
        const withdraw = setFeedbackDraftOpener((id) => opened.push(id));
        await wrapper.get("[data-feedback-card-review]").trigger("click");
        expect(opened).toEqual(["d-1"]);
        withdraw();
        await wrapper.get("[data-feedback-card-review]").trigger("click");
        expect(opened).toEqual(["d-1"]);
    });
});

describe("ReportIssueLine", () => {
    const issueCall = (patch: Partial<ToolCallView> = {}): ToolCallView => ({
        id: "c2",
        name: "report_issue",
        toolId: "nbook.feedback.report_issue",
        status: "success",
        args: {tool: "edit", issue: "调用里写的简述"},
        result: {text: "已记下。", truncated: false, details: {tool: "edit", issue: "记下的简述 <path>"}},
        ...patch,
    });
    const mountLine = (call: ToolCallView) => {
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
        const wrapper = mount(ReportIssueLine, {props: {call, sessionId: "s-1"}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        return wrapper;
    };

    it("默认收起一行；展开看到记下的工具与简述（取结果里的那一份）", async () => {
        const wrapper = mountLine(issueCall());
        expect(wrapper.get("[data-feedback-card='issue']").attributes("data-state")).toBe("done");
        expect(wrapper.text()).toContain("向开发者报告了一个问题");
        expect(wrapper.text()).not.toContain("记下的简述");
        await wrapper.get("button").trigger("click");
        await flushPromises();
        expect(wrapper.text()).toContain("记下的简述 <path>");
        expect(wrapper.get("code").text()).toBe("edit");
    });

    it("还没有结果时展开取调用参数", async () => {
        const wrapper = mountLine(issueCall({status: "running", result: undefined}));
        expect(wrapper.get("[data-feedback-card='issue']").attributes("data-state")).toBe("running");
        await wrapper.get("button").trigger("click");
        await flushPromises();
        expect(wrapper.text()).toContain("调用里写的简述");
    });

    it("失败：整行写失败原因，展开只有原因没有工具与简述", async () => {
        const wrapper = mountLine(issueCall({status: "error", error: "这个会话已经记了 10 份。", result: undefined}));
        expect(wrapper.get("[data-feedback-card='issue']").attributes("data-state")).toBe("error");
        expect(wrapper.text()).toContain("这个会话已经记了 10 份。");
        await wrapper.get("button").trigger("click");
        await flushPromises();
        expect(wrapper.find("dl").exists()).toBe(false);
    });
});
