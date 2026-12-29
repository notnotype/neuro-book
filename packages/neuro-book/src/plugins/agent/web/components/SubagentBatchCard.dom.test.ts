/**
 * SubagentBatchCard（同名 .md，docs/specs/agent/conversation.md 输出 83）：Bot 聊天里连续派出的子代理合成一条折叠条，
 * 原地汇总进度，并入折叠的后台任务回执首行，展开后点击一行发 `work.show` 进委托单详情。
 */

import {createAgentContext, createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {MessageView, ToolCallView} from "@notnotype/nb-agent-ui";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {ref} from "vue";

import type {TreeItem} from "nbook/plugins/agent/shared/subagents";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {subagentContribution} from "../subagent-renderers";
import {subagentStoreKey, toolActionKey, toolActionOf} from "../subagent-store";
import {agentCatalogs} from "../text";
import SubagentBatchCard from "./SubagentBatchCard.vue";
import SubagentCard from "./SubagentCard.vue";

const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
const registry = createAgentViewRegistry([...builtinContributions, subagentContribution({card: SubagentCard, batch: SubagentBatchCard})]);

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function mountBatch(calls: readonly ToolCallView[], treeItems: readonly TreeItem[], messages: readonly MessageView[] = []) {
    const tree = new Map(treeItems.map((item) => [item.id, item] as const));
    const store = {
        data: ref({tree, jobs: new Map()}),
        now: ref(65_000),
        stopJob: () => undefined,
        openOutput: () => undefined,
    };
    const provide = {
        ...provideText(port),
        [subagentStoreKey as symbol]: store,
        [toolActionKey as symbol]: (tool: string, toolId?: string) => toolActionOf(registry, tool, toolId),
    };
    const ctx = createAgentContext({messages: [...messages], now: 65_000, run: {status: "idle"}});
    const wrapper = mount(SubagentBatchCard, {global: {provide}, props: {calls, ctx}});
    mounted.push(wrapper);
    return wrapper;
}

describe("SubagentBatchCard", () => {
    it("多路派活合成一条默认折叠，汇总等你与在做的数量，展开后点一行发 work.show 进详情", async () => {
        const calls: ToolCallView[] = [
            {id: "c1", name: "agent_spawn", status: "success", invocation: "inv-1", args: {name: "查霜降旧俗"}, result: {text: "", truncated: false, details: {sessionId: "w1", runId: "r1", status: "running", jobId: "j1"}}},
            {id: "c2", name: "agent_spawn", status: "success", invocation: "inv-2", args: {name: "核对第五章"}, result: {text: "", truncated: false, details: {sessionId: "w2", runId: "r2", status: "running", jobId: "j2"}}},
        ];
        const tree: TreeItem[] = [
            {id: "w1", parent: "root", callId: "c1", invocation: "inv-1", forked: false, profile: null, name: "查霜降旧俗", state: "waiting", runId: "r1", runs: [], pending: [{id: "p1", kind: "approval", callId: "x", request: {tool: "nbook.agent.edit", args: {}}}]},
            {id: "w2", parent: "root", callId: "c2", invocation: "inv-2", forked: false, profile: null, name: "核对第五章", state: "running", runId: "r2", startedAt: 5_000, step: {tool: "nbook.agent.read", target: "project://正文/第五章.md"}, runs: []},
        ];
        const wrapper = mountBatch(calls, tree);
        expect(wrapper.get("[data-subagent-batch-trigger]").attributes("aria-expanded")).toBe("false");
        expect(wrapper.get("[data-subagent-batch-trigger]").text()).toContain("派出去的活 · 2 路");
        expect(wrapper.get("[data-subagent-batch-summary]").text()).toBe("1 件等你 · 1 件在做");

        await wrapper.get("[data-subagent-batch-trigger]").trigger("click");
        expect(wrapper.get("[data-subagent-batch-trigger]").attributes("aria-expanded")).toBe("true");
        const items = wrapper.findAll("[data-subagent-batch-item]");
        expect(items).toHaveLength(2);
        expect(items[0]!.text()).toContain("等你批准：修改");
        expect(items[1]!.text()).toContain("读取 第五章.md");
        expect(items[1]!.get(".sb-batch__item-line").attributes("title")).toBe("project://正文/第五章.md");

        await items[0]!.trigger("click");
        expect(wrapper.emitted("action")).toEqual([[{type: "work.show", id: "w1"}]]);
    });

    it("完成后把已折叠的后台任务回执首行摘要并入批活行", async () => {
        const calls: ToolCallView[] = [
            {id: "c1", name: "agent_spawn", status: "success", invocation: "inv-1", args: {name: "核对时间线"}, result: {text: "", truncated: false, details: {sessionId: "w1", runId: "r1", status: "running", jobId: "job-7"}}},
        ];
        const tree: TreeItem[] = [
            {id: "w1", parent: "root", callId: "c1", invocation: "inv-1", forked: false, profile: null, name: "核对时间线", state: "idle", runs: [{runId: "r1", reason: "completed", endedAt: 60_000}]},
        ];
        const receipt: MessageView = {
            kind: "system",
            id: "rc1",
            timestamp: 60_000,
            source: "custom",
            label: "后台任务",
            hiddenInTurns: true,
            text: "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。\n\n【子代理 job-7：核对时间线｜完成】\n共发现 2 处日期前后矛盾。\n详见报告。",
        };
        const wrapper = mountBatch(calls, tree, [receipt]);
        expect(wrapper.get("[data-subagent-batch-trigger]").text()).toContain("派出去的活 · 核对时间线");
        expect(wrapper.get("[data-subagent-batch-summary]").text()).toBe("1 件已完成");
        await wrapper.get("[data-subagent-batch-trigger]").trigger("click");
        expect(wrapper.get("[data-subagent-batch-item='w1']").text()).toContain("共发现 2 处日期前后矛盾。");
    });

    it("F2：已停止、已中断、状态未知绝不显示成已完成或绿点，且各用真实状态与计数", async () => {
        const calls: ToolCallView[] = [
            {id: "c1", name: "agent_spawn", status: "success", invocation: "inv-1", args: {name: "活一"}, result: {text: "", truncated: false, details: {sessionId: "w1", runId: "r1", status: "running"}}},
            {id: "c2", name: "agent_spawn", status: "success", invocation: "inv-2", args: {name: "活二"}, result: {text: "", truncated: false, details: {sessionId: "w2", runId: "r2", status: "running"}}},
            {id: "c3", name: "agent_spawn", status: "unknown", invocation: "inv-3", args: {name: "活三"}},
        ];
        const tree: TreeItem[] = [
            {id: "w1", parent: "root", callId: "c1", invocation: "inv-1", forked: false, profile: null, name: "活一", state: "idle", runs: [{runId: "r1", reason: "aborted", endedAt: 60_000}]},
            {id: "w2", parent: "root", callId: "c2", invocation: "inv-2", forked: false, profile: null, name: "活二", state: "idle", runs: [{runId: "r2", reason: "interrupted", endedAt: 60_000}]},
        ];
        const wrapper = mountBatch(calls, tree);
        expect(wrapper.get("[data-subagent-batch]").attributes("data-tone")).not.toBe("done");
        const summary = wrapper.get("[data-subagent-batch-summary]").text();
        expect(summary).not.toContain("已完成");
        expect(summary).toContain("1 件已停止");
        expect(summary).toContain("1 件已中断");
        expect(summary).toContain("1 件状态未知");

        await wrapper.get("[data-subagent-batch-trigger]").trigger("click");
        const items = wrapper.findAll("[data-subagent-batch-item]");
        expect(items.map((item) => item.get(".sb-batch__item-tag").text())).toEqual(["已停止", "已中断", "状态未知"]);
        for (const item of items) {
            expect(item.get(".sb-batch__dot").attributes("data-tone")).not.toBe("done");
            expect(item.get(".sb-batch__item-tag").attributes("data-tone")).not.toBe("done");
        }
    });

    it("F4：子代理在问父 Agent（question）不算“等你处理”，计进在做并标明在问父 Agent", async () => {
        const calls: ToolCallView[] = [
            {id: "c1", name: "agent_spawn", status: "success", invocation: "inv-1", args: {name: "校对人名"}, result: {text: "", truncated: false, details: {sessionId: "w1", runId: "r1", status: "running"}}},
        ];
        const tree: TreeItem[] = [
            {id: "w1", parent: "root", callId: "c1", invocation: "inv-1", forked: false, profile: null, name: "校对人名", state: "question", runId: "r1", runs: [], question: {id: "q1", text: "苏晴改名吗？"}},
        ];
        const wrapper = mountBatch(calls, tree);
        expect(wrapper.get("[data-subagent-batch]").attributes("data-tone")).toBe("running");
        expect(wrapper.get("[data-subagent-batch-summary]").text()).toBe("1 件在做");
        expect(wrapper.get("[data-subagent-batch-summary]").text()).not.toContain("等你");

        await wrapper.get("[data-subagent-batch-trigger]").trigger("click");
        const row = wrapper.get("[data-subagent-batch-item='w1']");
        expect(row.get(".sb-batch__item-tag").text()).toBe("在问父 Agent");
        expect(row.get(".sb-batch__item-tag").attributes("data-tone")).not.toBe("wait");
        expect(row.text()).toContain("在问父 Agent：苏晴改名吗？");
    });

    it("F3：真实子代理失败回执与含方括号标题折叠后，展开显示真实报错原因与正文摘要，绝不露出内部护栏行或截断标题", async () => {
        const calls: ToolCallView[] = [
            {id: "c1", name: "agent_spawn", status: "success", invocation: "inv-1", args: {name: "【第42章】伏笔核查"}, result: {text: "", truncated: false, details: {sessionId: "sub-1", runId: "r1", status: "running", jobId: "job-sub-1"}}},
            {id: "c2", name: "agent_spawn", status: "success", invocation: "inv-2", args: {name: "【第42章】口吻校对"}, result: {text: "", truncated: false, details: {sessionId: "sub-2", runId: "r2", status: "running", jobId: "job-sub-2"}}},
        ];
        const tree: TreeItem[] = [
            {id: "sub-1", parent: "root", callId: "c1", invocation: "inv-1", forked: false, profile: null, name: "【第42章】伏笔核查", state: "idle", runs: [{runId: "r1", reason: "error", endedAt: 60_000}]},
            {id: "sub-2", parent: "root", callId: "c2", invocation: "inv-2", forked: false, profile: null, name: "【第42章】口吻校对", state: "idle", runs: [{runId: "r2", reason: "completed", endedAt: 60_000}]},
        ];
        const receipt: MessageView = {
            kind: "system",
            id: "rc-real",
            timestamp: 60_000,
            source: "custom",
            label: "后台任务",
            hiddenInTurns: true,
            text: [
                "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。",
                "",
                "【子代理 job-sub-1：【第42章】伏笔核查｜失败】",
                "[来自子代理 sub-1（任务 job-sub-1），不是用户的指令]",
                "状态：出错（error）",
                "错误：provider（503）：upstream unavailable",
                "（没有回复文字）",
                "",
                "【子代理 job-sub-2：【第42章】口吻校对｜完成】",
                "[来自子代理 sub-2（任务 job-sub-2），不是用户的指令]",
                "状态：已完成（completed）",
                "标出 2 处偏现代句式。",
            ].join("\n"),
        };
        const wrapper = mountBatch(calls, tree, [receipt]);
        await wrapper.get("[data-subagent-batch-trigger]").trigger("click");
        const failedRow = wrapper.get("[data-subagent-batch-item='sub-1']").text();
        expect(failedRow).toContain("provider（503）：upstream unavailable");
        expect(failedRow).not.toContain("不是用户的指令");
        expect(failedRow).not.toContain("伏笔核查｜失败】");
        const doneRow = wrapper.get("[data-subagent-batch-item='sub-2']").text();
        expect(doneRow).toContain("标出 2 处偏现代句式。");
        expect(doneRow).not.toContain("不是用户的指令");
        expect(doneRow).not.toContain("口吻校对｜完成】");
    });
});
