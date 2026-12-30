/** 检视器：元信息与用量、批处理子项的筛选、读取中与失败、关闭。 */
import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import type {WorkflowGraphBatchItem, WorkflowGraphNodeDetail} from "@notnotype/nb-workflow/protocol";

import {node} from "../testing/graphs";
import WorkflowNodeInspector from "./WorkflowNodeInspector.vue";

type Props = InstanceType<typeof WorkflowNodeInspector>["$props"];
const MODEL = node("m", {label: "检查甲", kind: "model", actorTag: "甲尺", round: 2, resolvedModel: "demo/model-1", durationMs: 1240, cacheHit: true});
const detail = (patch: Partial<WorkflowGraphNodeDetail> = {}): WorkflowGraphNodeDetail => ({runId: "run-1", node: MODEL, ...patch});
const inspector = (props: Partial<Props> = {}) => mount(WorkflowNodeInspector, {attachTo: document.body, props: {node: MODEL, ...props}});

describe("WorkflowNodeInspector", () => {
    it("显示角色、轮次、状态、模型、耗时、用量与花费", () => {
        const wrapper = inspector({detail: detail({usage: {inputTokens: 12_400, cachedTokens: 8000, outputTokens: 310, costUsd: 0.011, costComplete: false}, inputPreview: "输入原文", outputPreview: "输出原文"})});
        const text = wrapper.text();
        for (const part of ["检查甲", "甲尺", "第 2 轮", "已完成", "demo/model-1", "1.24s", "12,400 / 310", "含缓存 8,000", "至少 $0.011", "输入原文", "输出原文"]) expect(text).toContain(part);
        wrapper.unmount();
    });

    it("叠卡有待核的子项时先只列作了标记的与失败的，能看全部；换到没有待核的节点就全列", async () => {
        const items: WorkflowGraphBatchItem[] = Array.from({length: 28}, (_, index) => ({index, key: `k${index}`, label: `第 ${index} 项`, status: index === 9 ? "failed" : "completed", ...(index === 3 ? {flagged: true, ioPreview: "两处说法对不上"} : {}), ...(index === 9 ? {error: "读不到来源"} : {})}));
        const batch = node("b", {kind: "batch", label: "逐项核对"});
        const wrapper = inspector({node: batch, detail: {runId: "run-1", node: batch, batchItems: items}});
        const keys = () => wrapper.findAll("[data-workflow-batch-item]").map((item) => item.attributes("data-workflow-batch-item"));
        expect(keys()).toEqual(["k3", "k9"]);
        const [all, flagged] = wrapper.get("[data-workflow-batch-filter]").findAll('[role="radio"]');
        expect(all!.text()).toContain("28");
        expect(flagged!.text()).toContain("2");
        expect(wrapper.text()).toContain("两处说法对不上");
        expect(wrapper.text()).toContain("读不到来源");
        await all!.trigger("click");
        expect(keys()).toHaveLength(28);
        await flagged!.trigger("click");
        expect(keys()).toEqual(["k3", "k9"]);
        const other = node("b2", {kind: "batch"});
        await wrapper.setProps({node: other, detail: {runId: "run-1", node: other, batchItems: items.slice(4, 9)}});
        expect(keys()).toHaveLength(5);
        wrapper.unmount();
    });

    it("换了节点、新详情还没到时不显示旧节点的内容；读取失败能重试", async () => {
        const wrapper = inspector({detail: detail({outputPreview: "旧的输出"})});
        await wrapper.setProps({node: node("n2", {label: "下一个"}), state: "loading"});
        expect(wrapper.text()).not.toContain("旧的输出");
        expect(wrapper.get('[role="status"]').text()).toBe("正在读取详情");
        await wrapper.setProps({state: "failed"});
        await wrapper.get("[data-workflow-detail-failed] button").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
        wrapper.unmount();
    });

    it("正在输出的一截只在节点还在跑时显示", async () => {
        const running = node("m", {status: "running"});
        const wrapper = inspector({node: running, detail: detail({node: running, streamPreview: "写到一半"})});
        expect(wrapper.find('[data-workflow-preview="stream"]').text()).toContain("写到一半");
        await wrapper.setProps({node: node("m")});
        expect(wrapper.find('[data-workflow-preview="stream"]').exists()).toBe(false);
        wrapper.unmount();
    });

    it("按钮与 Escape 都关闭；从底边升起时焦点进来，浮岛不抢焦点", async () => {
        const island = inspector();
        expect(document.activeElement).not.toBe(island.element);
        await island.get("[data-workflow-inspector-close]").trigger("click");
        await island.trigger("keydown", {key: "Escape"});
        expect(island.emitted("close")).toHaveLength(2);
        island.unmount();
        const sheet = inspector({placement: "sheet"});
        expect(document.activeElement).toBe(sheet.element);
        sheet.unmount();
    });
});
