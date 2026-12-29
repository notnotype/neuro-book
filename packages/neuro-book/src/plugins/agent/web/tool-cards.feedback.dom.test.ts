/**
 * `nbook.feedback` 的 `feedback_draft` 卡片经真实的接收者登记（docs/specs/agent/contributions.md 输出 28）：贡献的声明与加载取自反馈
 * 插件的真入口（`feedback/web/tool-cards.ts`），调用是真实 `feedback_draft` 成功时的形状（`toolId`、`result.details.draft`，
 * `feedback/backend/tools.ts`），摘要来源是内存里的 `MemoryMessages`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {MessageView, ToolCallView} from "@notnotype/nb-agent-ui";
import {AgentConversationTurn, provideAgentView} from "@notnotype/nb-agent-ui/lab";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h} from "vue";

import {provideDraftIndexApi} from "nbook/plugins/feedback/web/draft-index";
import {createMemoryMessages, draftSummary} from "nbook/plugins/feedback/web/lab/memory-messages";
import {feedbackCatalogs} from "nbook/plugins/feedback/web/text";
import {DRAFT_CARD, DRAFT_CARD_IMPLEMENTATION, draftCardsEntry, ISSUE_LINE, ISSUE_LINE_IMPLEMENTATION} from "nbook/plugins/feedback/web/tool-cards";
import {FEEDBACK_REPORT_TOOL} from "nbook/plugins/feedback/shared/issues";
import {FEEDBACK_DRAFT_TOOL} from "nbook/plugins/feedback/shared/messages";
import {conversationContext} from "nbook/plugins/lab/web/fixtures/nb-agent-ui/data";
import {labAgentRenderers, labAgentServices, provideLabMarkdown} from "nbook/plugins/lab/web/fixtures/nb-agent-ui/host";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {TOOL_CARDS_POINT} from "../shared/tool-card-point";
import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "../shared/tool-card-point";
import {createToolCards} from "./tool-cards";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = "";
});

describe("feedback_draft 卡片经 agent.toolCards 登记", () => {
    // 超时放宽：第一次动态导入卡片组件要现转换整棵 nb-ui，冷启动时要几秒。
    it("接收者收下反馈插件的贡献，按工具 id 登记成 node，用真实调用画出卡片", async () => {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}: ${message}`));
        const contribution = draftCardsEntry.contributions?.[0];
        expect(contribution?.id).toBe(DRAFT_CARD);
        expect(contribution?.capability).toBe(TOOL_CARDS_POINT);
        const handle = {
            capability: TOOL_CARDS_POINT,
            id: DRAFT_CARD,
            plugin: "nbook.feedback",
            entry: "draft-cards",
            generation: 1,
            kind: "entry",
            declaration: contribution?.declaration as AgentToolCardDeclaration,
            published: true,
            implementation: (): AgentToolCardImplementation => DRAFT_CARD_IMPLEMENTATION,
        } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>;
        cards.receiver().published?.(handle, undefined as never);

        expect(reports).toEqual([]);
        const [entry] = cards.entries.value;
        expect(entry?.toolIds).toEqual([FEEDBACK_DRAFT_TOOL]);
        expect(entry?.presentation).toBe("node");

        const api = createMemoryMessages({drafts: [draftSummary("d-1", {title: "引用失联", excerpt: "移入子目录后引用不再跳转"})]});
        cleanup.push(provideDraftIndexApi(api));
        const call = {
            id: "c1",
            name: "feedback_draft",
            toolId: FEEDBACK_DRAFT_TOOL,
            status: "success",
            args: {title: "引用失联", body: "移入子目录后引用不再跳转"},
            result: {text: "草稿 d-1 已交给用户审阅。", truncated: false, details: {draft: "d-1"}},
        } satisfies ToolCallView;
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
        const wrapper = mount(entry!.node!, {props: {call, ctx: {session: {id: "s-1"}}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        // 组件按需加载：等卡片出现。
        await vi.waitFor(() => expect(wrapper.find("[data-feedback-card='draft']").exists()).toBe(true), {timeout: 15_000});
        await flushPromises();

        const card = wrapper.get("[data-feedback-card='draft']");
        expect(card.attributes("data-state")).toBe("draft");
        expect(card.attributes("data-draft-id")).toBe("d-1");
        expect(card.text()).toContain("引用失联");
        expect(wrapper.find("[data-tool-card-failed]").exists()).toBe(false);
    }, 30_000);
});

describe("report_issue 的一行经 agent.toolCards 登记", () => {
    /** 把反馈插件真入口里的声明与加载发布给真实的接收者，交回它登记的项。 */
    function published() {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}: ${message}`));
        const contribution = draftCardsEntry.contributions?.find((candidate) => candidate.id === ISSUE_LINE);
        expect(contribution?.capability).toBe(TOOL_CARDS_POINT);
        cards.receiver().published?.({
            capability: TOOL_CARDS_POINT,
            id: ISSUE_LINE,
            plugin: "nbook.feedback",
            entry: "draft-cards",
            generation: 1,
            kind: "entry",
            declaration: contribution?.declaration as AgentToolCardDeclaration,
            published: true,
            implementation: (): AgentToolCardImplementation => ISSUE_LINE_IMPLEMENTATION,
        } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
        return {cards, reports};
    }

    const issueCall = (patch: Partial<ToolCallView> = {}): ToolCallView => ({
        id: "c2",
        name: "report_issue",
        toolId: FEEDBACK_REPORT_TOOL,
        status: "success",
        args: {tool: "edit", issue: "调用里写的简述"},
        result: {text: "已记下。", truncated: false, details: {tool: "edit", issue: "记下的简述 <path>"}},
        ...patch,
    });

    /** 用登记项建注册表，摆一轮对话（同 Lab 场景）；行在运行中的一轮里才露出来，所以这一轮是 streaming。 */
    async function mountTurn(call: ToolCallView) {
        const {cards, reports} = published();
        const registry = createAgentViewRegistry([...builtinContributions, {source: "agent.toolCards", tools: cards.entries.value}]);
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs});
        const messages: MessageView[] = [
            {kind: "user", id: "u1", timestamp: 1_000, intent: "normal", blocks: [{kind: "text", text: "修一下转场。"}], contentOmitted: false},
            {kind: "assistant", id: "a1", timestamp: 2_000, status: "streaming", text: "", thinking: "", model: "deepseek-chat", toolCalls: [call], contentOmitted: false},
        ];
        // 对话视图要的两项注入（Markdown 与渲染器）只能在 setup 里给，所以包一层。
        const turnProps = {messages, ctx: conversationContext({messages, run: {status: "running", phase: ""}, now: 4_000}), services: labAgentServices(), registry, latest: true, first: true, processDisclosure: "live"} as const;
        const Host = defineComponent({
            setup: () => {
                provideLabMarkdown();
                provideAgentView({renderers: () => labAgentRenderers});
                return () => h(AgentConversationTurn, turnProps);
            },
        });
        const wrapper = mount(Host, {global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        return {wrapper, cards, reports};
    }

    const toggle = (wrapper: ReturnType<typeof mount>) => wrapper.get(".nb-collapsible-row button");

    it("接收者按 line 登记；标题来自声明，行上不写工具名", async () => {
        const {cards, reports} = published();
        expect(reports).toEqual([]);
        const [entry] = cards.entries.value;
        expect(entry?.toolIds).toEqual([FEEDBACK_REPORT_TOOL]);
        expect(entry?.presentation).toBe("line");
        expect(entry?.detail).toBeDefined();
        expect(entry?.node).toBeUndefined();
        expect(entry?.summary(issueCall())).toBe("");
        expect(entry?.summary(issueCall({status: "error", error: "这个会话已经记了 10 份。", result: undefined}))).toBe("这个会话已经记了 10 份。");
    });

    it("一行写“向开发者报告了一个问题”；展开是记下的工具与简述", async () => {
        const {wrapper, reports} = await mountTurn(issueCall());
        await vi.waitFor(() => expect(wrapper.text()).toContain("向开发者报告了一个问题"), {timeout: 15_000});
        expect(wrapper.text()).not.toContain("记下的简述");
        await toggle(wrapper).trigger("click");
        await vi.waitFor(() => expect(wrapper.find("[data-feedback-card='issue']").exists()).toBe(true), {timeout: 15_000});
        expect(wrapper.get("[data-feedback-card='issue'] code").text()).toBe("edit");
        expect(wrapper.text()).toContain("记下的简述 <path>");
        expect(reports).toEqual([]);
    }, 30_000);

    it("失败的调用：行尾写原因，展开不画工具与简述", async () => {
        const {wrapper} = await mountTurn(issueCall({status: "error", error: "这个会话已经记了 10 份。", result: undefined}));
        await vi.waitFor(() => expect(wrapper.text()).toContain("向开发者报告了一个问题"), {timeout: 15_000});
        expect(wrapper.text()).toContain("这个会话已经记了 10 份。");
        await toggle(wrapper).trigger("click");
        await flushPromises();
        expect(wrapper.find("[data-feedback-card='issue']").exists()).toBe(false);
    }, 30_000);

    it("脱敏失败或去重：details 存在时严禁逐字段回退到未脱敏的 call.args", async () => {
        const redactedFail = issueCall({
            args: {
                tool: "edit",
                category: "canon",
                errorCode: "SECRET_ERR",
                issue: "包含未脱敏路径 /Users/alice/novel/ch1.md",
                expected: "未脱敏预期原文",
                steps: "未脱敏步骤原文",
            },
            result: {
                text: "已记下。",
                truncated: false,
                details: {tool: "edit", category: "canon", issue: ""},
            },
        });
        const {wrapper} = await mountTurn(redactedFail);
        await vi.waitFor(() => expect(wrapper.text()).toContain("向开发者报告了一个问题"), {timeout: 15_000});
        await toggle(wrapper).trigger("click");
        await vi.waitFor(() => expect(wrapper.find("[data-feedback-card='issue']").exists()).toBe(true), {timeout: 15_000});
        const card = wrapper.get("[data-feedback-card='issue']");
        expect(card.find("[data-feedback-card-redact-failed]").text()).toBe("脱敏失败，未保存原文");
        expect(card.text()).not.toContain("/Users/alice/novel/ch1.md");
        expect(card.text()).not.toContain("未脱敏预期原文");
        expect(card.text()).not.toContain("未脱敏步骤原文");
        expect(card.text()).not.toContain("SECRET_ERR");
    }, 30_000);

    it("format: 2 记下的结构化字段（分类、错误码、预期、步骤）从 details 完整呈现，缺项不回退 args", async () => {
        const v2Call = issueCall({
            args: {
                tool: "canon_chapters",
                category: "canon",
                errorCode: "ARG_ONLY",
                issue: "原始参数",
                expected: "参数里的预期",
                steps: "参数里的步骤",
            },
            result: {
                text: "已记下。",
                truncated: false,
                details: {
                    tool: "canon.chapters",
                    category: "canon",
                    errorCode: "ENOENT",
                    issue: "脱敏后简述",
                    expected: "脱敏后预期",
                    // 故意省略 steps（模拟去重命中的旧记录无 steps）：不得回退到 args.steps
                },
            },
        });
        const {wrapper} = await mountTurn(v2Call);
        await vi.waitFor(() => expect(wrapper.text()).toContain("向开发者报告了一个问题"), {timeout: 15_000});
        await toggle(wrapper).trigger("click");
        await vi.waitFor(() => expect(wrapper.find("[data-feedback-card='issue']").exists()).toBe(true), {timeout: 15_000});
        const card = wrapper.get("[data-feedback-card='issue']");
        expect(card.text()).toContain("canon.chapters");
        expect(card.text()).toContain("设定");
        expect(card.text()).toContain("ENOENT");
        expect(card.text()).toContain("脱敏后简述");
        expect(card.text()).toContain("脱敏后预期");
        expect(card.text()).not.toContain("参数里的步骤");
        expect(card.text()).not.toContain("ARG_ONLY");
    }, 30_000);
});
