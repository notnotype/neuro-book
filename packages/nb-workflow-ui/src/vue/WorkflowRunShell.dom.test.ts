/** 外壳：两种视图共用一个选中、单步流程缺省收成一行、窄处的底部抽屉、三个插槽；以及时间线、进度链、胶囊与紧凑卡片。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {edge, node, snapshot, twoRoundLoop} from "../testing/graphs";
import WorkflowCompactCard from "./WorkflowCompactCard.vue";
import WorkflowMiniChain from "./WorkflowMiniChain.vue";
import WorkflowRunCapsule from "./WorkflowRunCapsule.vue";
import WorkflowRunShell from "./WorkflowRunShell.vue";
import WorkflowTimeline from "./WorkflowTimeline.vue";

type Props = InstanceType<typeof WorkflowRunShell>["$props"];
const SINGLE = snapshot([node("read"), node("write", {status: "running", kind: "model"})], [edge("read", "write")]);

/** happy-dom 不排版，宽度由这里给：组件自己量的是根元素的 `clientWidth`。 */
let width = 0;
Object.defineProperty(HTMLElement.prototype, "clientWidth", {configurable: true, get: () => width});
async function shell(props: Partial<Props> = {}, slots: Record<string, string> = {}, at = 1200) {
    width = at;
    const wrapper = mount(WorkflowRunShell, {attachTo: document.body, props: {graph: twoRoundLoop(), title: "演示", tone: "running", ...props}, slots});
    await nextTick();
    return wrapper;
}
afterEach(() => {
    document.body.innerHTML = "";
});

describe("WorkflowRunShell", () => {
    it("只有两种视图，换视图不丢选中", async () => {
        const wrapper = await shell();
        const views = wrapper.get("[data-workflow-views]").findAll('[role="radio"]');
        expect(views.map((view) => view.text())).toEqual(["活态拓扑图", "耗时时间线"]);
        await wrapper.get('[data-workflow-node="finish"]').trigger("click");
        expect(wrapper.find('[data-workflow-inspector="finish"]').exists()).toBe(true);
        await views[1]!.trigger("click");
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(false);
        expect(wrapper.get('[data-workflow-timeline-row="finish"]').attributes("aria-pressed")).toBe("true");
        expect(wrapper.find('[data-workflow-inspector="finish"]').exists()).toBe(true);
        expect(wrapper.emitted("update:view")).toEqual([["timeline"]]);
    });

    it("单步流程缺省只有一行胶囊，点进度链展开并打开那个节点；停止发给宿主", async () => {
        const wrapper = await shell({graph: SINGLE, stoppable: true, stopLabel: "提前停"});
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(false);
        expect(wrapper.find("[data-workflow-views]").exists()).toBe(false);
        expect(wrapper.get("[data-workflow-stop]").text()).toBe("提前停");
        await wrapper.get("[data-workflow-stop]").trigger("click");
        expect(wrapper.emitted("stop")).toHaveLength(1);
        await wrapper.get('[data-workflow-chain-node="write"]').trigger("click");
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(true);
        expect(wrapper.find('[data-workflow-inspector="write"]').exists()).toBe(true);
    });

    it("宿主带着节点打开单步流程：图与检视器都在；关掉检视器图不收，收起后再指定一个又展开", async () => {
        const wrapper = await shell({graph: SINGLE, selected: "write"});
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(true);
        expect(wrapper.find('[data-workflow-inspector="write"]').exists()).toBe(true);
        await wrapper.setProps({selected: null});
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(true);
        await wrapper.get("[data-workflow-toggle]").trigger("click");
        expect(wrapper.find("[data-workflow-graph]").exists()).toBe(false);
        await wrapper.setProps({selected: "read"});
        expect(wrapper.find('[data-workflow-inspector="read"]').exists()).toBe(true);
    });

    it("出错的单步流程缺省展开：坏在哪一步要看得到", async () => {
        expect((await shell({graph: SINGLE, tone: "failed"})).find("[data-workflow-graph]").exists()).toBe(true);
    });

    it("有循环的流程缺省展开；宿主给了 expanded 就听宿主的", async () => {
        expect((await shell()).find("[data-workflow-graph]").exists()).toBe(true);
        const held = await shell({expanded: false});
        await held.get("[data-workflow-toggle]").trigger("click");
        expect(held.find("[data-workflow-graph]").exists()).toBe(false);
        expect(held.emitted("update:expanded")).toEqual([[true]]);
    });

    it("600 宽时检视器是底部抽屉，点遮罩或按 Escape 关掉；宽处是右侧浮岛、没有遮罩", async () => {
        const wrapper = await shell({}, {}, 600);
        const open = () => wrapper.get('[data-workflow-node="prepare"]').trigger("click");
        await open();
        expect(wrapper.get("[data-workflow-inspector]").attributes("data-placement")).toBe("sheet");
        await wrapper.get("[data-workflow-scrim]").trigger("click");
        expect(wrapper.find("[data-workflow-inspector]").exists()).toBe(false);
        await open();
        await wrapper.get("[data-workflow-inspector]").trigger("keydown", {key: "Escape"});
        expect(wrapper.find("[data-workflow-inspector]").exists()).toBe(false);
        const wide = await shell({selected: "prepare"});
        expect(wide.get("[data-workflow-inspector]").attributes("data-placement")).toBe("island");
        expect(wide.find("[data-workflow-scrim]").exists()).toBe(false);
    });

    it("三个插槽各在各的位置；收成一行时产物与动作仍在", async () => {
        const slots = {"inline-dock": "<b data-dock>档</b>", "artifact": "<b data-artifact>产物</b>", "actions": "<b data-actions>动作</b>"};
        const wrapper = await shell({graph: SINGLE}, slots);
        for (const name of ["dock", "artifact", "actions"]) expect(wrapper.find(`[data-${name}]`).exists()).toBe(true);
        expect((await shell()).find(".run-shell__actions").exists()).toBe(false);
    });

    it("选中的节点从图里消失时放开选中", async () => {
        const wrapper = await shell();
        await wrapper.get('[data-workflow-node="finish"]').trigger("click");
        await wrapper.setProps({graph: SINGLE, expanded: true});
        expect(wrapper.emitted("update:selected")!.at(-1)).toEqual([null]);
        expect(wrapper.find("[data-workflow-inspector]").exists()).toBe(false);
    });
});

describe("WorkflowTimeline", () => {
    it("按循环的轮次分组，点一行发出选中，再点取消", async () => {
        const wrapper = mount(WorkflowTimeline, {props: {graph: twoRoundLoop()}});
        expect(wrapper.findAll("h4").map((item) => item.text())).toEqual(["步骤", "审修循环 · 第 1 轮", "审修循环 · 第 2 轮", "步骤"]);
        const row = wrapper.get('[data-workflow-timeline-row="prepare"]');
        await row.trigger("click");
        await wrapper.setProps({selected: "prepare"});
        await row.trigger("click");
        expect(wrapper.emitted("select")).toEqual([["prepare"], [null]]);
    });
});

describe("WorkflowMiniChain", () => {
    it("并行叠在一格，循环写轮次，批处理与人工门各有形状，点一个发出它的 id", async () => {
        const wrapper = mount(WorkflowMiniChain, {props: {graph: twoRoundLoop()}});
        expect(wrapper.findAll("[data-parallel]")).toHaveLength(1);
        expect(wrapper.get("[data-workflow-chain-loop]").text()).toBe("↺2/2");
        await wrapper.get('[data-workflow-chain-node="finish"]').trigger("click");
        expect(wrapper.emitted("select")).toEqual([["finish"]]);
        const shapes = mount(WorkflowMiniChain, {props: {graph: snapshot([node("b", {kind: "batch"}), node("g", {kind: "human_gate", status: "running"})], [edge("b", "g")])}});
        expect(shapes.findAll("[data-kind]").map((dot) => [dot.attributes("data-kind"), dot.attributes("data-tone")])).toEqual([["batch", "completed"], ["human_gate", "waiting"]]);
    });
});

describe("WorkflowRunCapsule 与 WorkflowCompactCard", () => {
    it("胶囊写状态、缓存次数与耗时；没给停止与展开时没有按钮", () => {
        const graph = snapshot([node("a", {cacheHit: true}), node("b", {cacheHit: true})], [edge("a", "b")]);
        const wrapper = mount(WorkflowRunCapsule, {props: {title: "演示", tone: "waiting", graph, durationMs: 4680}});
        expect(wrapper.get('[role="status"]').text()).toBe("等你处理");
        expect(wrapper.text()).toContain("4.7s");
        expect(wrapper.find('[aria-label="2 次缓存命中"]').exists()).toBe(true);
        expect(wrapper.find("[data-workflow-stop], [data-workflow-toggle]").exists()).toBe(false);
    });

    it("卡片两行纸墨书签笺：第 1 行标题与耗时，第 2 行步骤进度与直达动作；点击发出 open，图未到时写说明", async () => {
        const wrapper = mount(WorkflowCompactCard, {props: {title: "演示", tone: "waiting", graph: twoRoundLoop(), durationMs: 1000}});
        expect(wrapper.element.children).toHaveLength(2);
        expect(wrapper.text()).toContain("演示");
        expect(wrapper.text()).toContain("1.0s");
        expect(wrapper.get("[data-workflow-open]").text()).toContain("去裁定");
        await wrapper.get("[data-workflow-open]").trigger("click");
        await wrapper.trigger("click");
        expect(wrapper.emitted("open")).toEqual([[null], [null]]);
        await wrapper.setProps({tone: "completed"});
        expect(wrapper.get("[data-workflow-open]").text()).toContain("查看");
        await wrapper.setProps({graph: null, note: "正在读取", openable: false});
        expect(wrapper.text()).toContain("正在读取");
        expect(wrapper.find("[data-workflow-open]").exists()).toBe(false);
    });
});
