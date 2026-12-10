/**
 * `nbook.feedback` 的 `feedback_draft` 卡片经真实的接收者登记（docs/specs/agent/contributions.md 输出 28）：贡献的声明与加载取自反馈
 * 插件的真入口（`feedback/web/tool-cards.ts`），调用是真实 `feedback_draft` 成功时的形状（`toolId`、`result.details.draft`，
 * `feedback/backend/tools.ts`），摘要来源是内存里的 `MemoryMessages`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {afterEach, describe, expect, it, vi} from "vitest";

import {provideDraftIndexApi} from "nbook/plugins/feedback/web/draft-index";
import {createMemoryMessages, draftSummary} from "nbook/plugins/feedback/web/lab/memory-messages";
import {feedbackCatalogs} from "nbook/plugins/feedback/web/text";
import {DRAFT_CARD, DRAFT_CARD_IMPLEMENTATION, draftCardsEntry} from "nbook/plugins/feedback/web/tool-cards";
import {FEEDBACK_DRAFT_TOOL} from "nbook/plugins/feedback/shared/messages";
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
