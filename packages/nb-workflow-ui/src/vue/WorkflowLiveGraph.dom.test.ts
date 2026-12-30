/** 图的行为：选中与因果高亮、换轮次、单步回放、缩放、印章与闪电。坐标由核心的布局测试核对。 */
import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {edge, node, snapshot, twoRoundLoop} from "../testing/graphs";
import WorkflowLiveGraph from "./WorkflowLiveGraph.vue";

type Props = InstanceType<typeof WorkflowLiveGraph>["$props"];
const graphOf = (props: Partial<Props> = {}) => mount(WorkflowLiveGraph, {props: {graph: twoRoundLoop(), ...props}});
const focusOf = (wrapper: ReturnType<typeof graphOf>) => Object.fromEntries(wrapper.findAll("[data-workflow-node]").map((item) => [item.attributes("data-workflow-node")!.split("/").at(-1), item.attributes("data-focus")]));

describe("WorkflowLiveGraph", () => {
    it("点节点发出选中，再点同一个取消；键盘 Enter 与空格同样有效", async () => {
        const wrapper = graphOf();
        const card = wrapper.get('[data-workflow-node="prepare"]');
        await card.trigger("click");
        await card.trigger("keydown", {key: "Enter"});
        await card.trigger("keydown", {key: " "});
        await wrapper.setProps({selected: "prepare"});
        await card.trigger("click");
        expect(wrapper.emitted("select")).toEqual([["prepare"], ["prepare"], ["prepare"], [null]]);
    });

    it("选中后只亮直接相连的上下游，其余退后；没选时都不退", async () => {
        const wrapper = graphOf();
        expect(Object.values(focusOf(wrapper))).toEqual([undefined, undefined, undefined, undefined, undefined]);
        await wrapper.setProps({selected: "finish"});
        expect(focusOf(wrapper)).toEqual({"prepare": "far", "0:check:b0": "far", "0:check:b1": "far", "1:fix": "near", "finish": "self"});
        const lit = wrapper.findAll('[data-workflow-edge][data-focus="near"]');
        expect(lit).toHaveLength(1);
        expect(wrapper.findAll('[data-workflow-edge][data-focus="far"]').length).toBeGreaterThan(3);
    });

    it("循环只画一轮，轮次按钮换看；选中折起来那一轮的节点时自动换过去", async () => {
        const wrapper = graphOf();
        const shown = () => wrapper.findAll("[data-workflow-node]").map((item) => item.attributes("data-workflow-node")!).filter((id) => id.includes("loop")).map((id) => /:r(\d)/u.exec(id)![1]);
        expect(shown()).toEqual(["2", "2", "2"]);
        expect(wrapper.get("[data-workflow-loop]").text()).toContain("第 2 / 2 轮");
        await wrapper.get('[data-workflow-round="1"]').trigger("click");
        expect(shown()).toEqual(["1", "1", "1"]);
        await wrapper.setProps({selected: "run-1/loop[polish]:r2/1:fix"});
        expect(shown()).toEqual(["2", "2", "2"]);
    });

    it("单步回放一列列走，走过的照实、后面的显示没开始，随时能回到实时", async () => {
        const wrapper = graphOf();
        const tones = () => wrapper.findAll("[data-workflow-node]").map((item) => item.attributes("data-tone"));
        await wrapper.get("[data-workflow-step]").trigger("click");
        expect(tones()).toEqual(["running", "pending", "pending", "pending", "pending"]);
        expect(wrapper.get("[data-workflow-replay]").text()).toBe("第 1 / 4 列");
        await wrapper.get("[data-workflow-step]").trigger("click");
        expect(tones()).toEqual(["completed", "running", "running", "pending", "pending"]);
        await wrapper.get("[data-workflow-live]").trigger("click");
        expect(new Set(tones())).toEqual(new Set(["completed"]));
        expect(wrapper.find("[data-workflow-replay]").exists()).toBe(false);
    });

    it("缩放改画布的显示尺寸，坐标不变；适合宽度回到自动", async () => {
        const wrapper = graphOf();
        const canvas = () => wrapper.get("svg.live-graph__canvas");
        const before = {width: Number(canvas().attributes("width")), box: canvas().attributes("viewBox")};
        await wrapper.get('[data-workflow-zoom="in"]').trigger("click");
        expect(Number(canvas().attributes("width"))).toBeCloseTo(before.width * 1.1);
        expect(canvas().attributes("viewBox")).toBe(before.box);
        expect(wrapper.get('[data-workflow-zoom="fit"]').text()).toBe("110%");
        await wrapper.get('[data-workflow-zoom="fit"]').trigger("click");
        expect(Number(canvas().attributes("width"))).toBe(before.width);
    });

    it("画布上滚轮向上放大、向下缩小并拦下页面滚动；捏合（ctrlKey）同样缩放；横向滑动不拦", async () => {
        const wrapper = graphOf();
        const scroller = wrapper.get(".live-graph__scroller").element;
        const width = () => Number(wrapper.get("svg.live-graph__canvas").attributes("width"));
        const wheel = async (init: WheelEventInit): Promise<WheelEvent> => {
            const event = new WheelEvent("wheel", {bubbles: true, cancelable: true, ...init});
            // happy-dom 的 WheelEvent 不从 init 里取修饰键。
            Object.defineProperty(event, "ctrlKey", {value: init.ctrlKey === true});
            scroller.dispatchEvent(event);
            await nextTick();
            return event;
        };
        const initial = width();
        expect((await wheel({deltaY: -100})).defaultPrevented).toBe(true);
        expect(width()).toBeCloseTo(initial * Math.exp(0.15));
        await wheel({deltaY: 100});
        expect(width()).toBeCloseTo(initial);
        await wheel({deltaY: -10, ctrlKey: true});
        expect(width()).toBeCloseTo(initial * Math.exp(0.1));
        const sideways = await wheel({deltaX: 80, deltaY: 5});
        expect(sideways.defaultPrevented).toBe(false);
        expect(width()).toBeCloseTo(initial * Math.exp(0.1));
        wrapper.unmount();
    });

    it("滚轮缩放停在 35% 与 160%：到头后不再变，仍拦下页面滚动", async () => {
        const wrapper = graphOf();
        const scroller = wrapper.get(".live-graph__scroller").element;
        const percent = () => wrapper.get('[data-workflow-zoom="fit"]').text();
        const spin = async (deltaY: number): Promise<boolean> => {
            let prevented = true;
            for (let index = 0; index < 12; index += 1) {
                const event = new WheelEvent("wheel", {bubbles: true, cancelable: true, deltaY});
                scroller.dispatchEvent(event);
                prevented &&= event.defaultPrevented;
            }
            await nextTick();
            return prevented;
        };
        expect(await spin(-400)).toBe(true);
        expect(percent()).toBe("160%");
        expect(wrapper.get('[data-workflow-zoom="in"]').attributes("disabled")).toBeDefined();
        expect(await spin(400)).toBe(true);
        expect(percent()).toBe("35%");
        expect(wrapper.get('[data-workflow-zoom="out"]').attributes("disabled")).toBeDefined();
        wrapper.unmount();
    });

    it("手动缩放后画布区宽度变化（出现滚动条）不把视野拉回节点；换了跟随的节点照样带进视野", async () => {
        const Original = globalThis.ResizeObserver;
        let resize = (): void => undefined;
        globalThis.ResizeObserver = class {
            constructor(callback: ResizeObserverCallback) {
                resize = () => callback([], this);
            }
            observe(): void {}
            unobserve(): void {}
            disconnect(): void {}
        };
        try {
            const wrapper = graphOf({selected: "finish"});
            const element = wrapper.get(".live-graph__scroller").element;
            let width = 200;
            const scrolled: unknown[] = [];
            Object.defineProperty(element, "clientWidth", {configurable: true, get: () => width});
            Object.defineProperty(element, "scrollTo", {configurable: true, value: (to: unknown) => scrolled.push(to)});
            const settle = async (): Promise<void> => {
                await nextTick();
                await nextTick();
            };
            resize();
            await settle();
            expect(scrolled.length).toBeGreaterThan(0);
            scrolled.length = 0;
            await wrapper.get('[data-workflow-zoom="in"]').trigger("click");
            width = 188;
            resize();
            await settle();
            expect(scrolled).toHaveLength(0);
            await wrapper.setProps({selected: "prepare"});
            await wrapper.setProps({selected: "finish"});
            await settle();
            expect(scrolled.length).toBeGreaterThan(0);
            wrapper.unmount();
        } finally {
            globalThis.ResizeObserver = Original;
        }
    });

    it("人工门盖印章、显示等待裁定；命中缓存画闪电；叠卡写总数、进度与待核数", () => {
        const wrapper = graphOf({graph: snapshot(
            [node("a", {cacheHit: true}), node("m", {kind: "batch", batchSummary: {total: 28, completed: 26, running: 0, failed: 0, flagged: 2}}), node("g", {kind: "human_gate", status: "running"})],
            [edge("a", "m"), edge("m", "g")],
        )});
        expect(wrapper.findAll("[data-workflow-seal]")).toHaveLength(1);
        expect(wrapper.get('[data-workflow-node="g"] [data-workflow-seal]').text()).toBe("裁");
        expect(wrapper.get('[data-workflow-node="g"]').attributes("aria-label")).toContain("等待裁定");
        expect(wrapper.findAll("[data-workflow-bolt]")).toHaveLength(1);
        expect(wrapper.get('[data-workflow-node="m"]').attributes("data-flagged")).toBe("");
        const batch = wrapper.get('[data-workflow-node="m"]').text();
        for (const text of ["×28", "26 / 28", "2 项待核"]) expect(batch).toContain(text);
    });

    it("没有节点时说明还没开始，不画空画布", () => {
        const wrapper = graphOf({graph: snapshot([], [])});
        expect(wrapper.find("[data-workflow-graph-empty]").exists()).toBe(true);
        expect(wrapper.find("svg").exists()).toBe(false);
    });
});
