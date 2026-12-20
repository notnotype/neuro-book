import {mount} from "@vue/test-utils";
import {describe, expect, it, vi} from "vitest";
import {nextTick} from "vue";

import TabStrip from "./TabStrip.vue";

/** 标签条的进出（同名 .md）：行是 `TransitionGroup`，只为拖动中的位移；进出不等帧。 */

describe("TabStrip", () => {
    it("关掉的标签在这一次渲染里就从 DOM 消失：下一步量标签条不会把它算进去", async () => {
        const items = ["a", "b", "c"].map((id) => ({id, title: id}));
        const wrapper = mount(TabStrip, {props: {items, active: "a", label: "tabs"}});
        expect(wrapper.findAll("[data-panel-tab]")).toHaveLength(3);
        await wrapper.setProps({items: items.slice(0, 2)});
        await nextTick();
        expect(wrapper.findAll("[data-panel-tab]").map((tab) => tab.attributes("data-panel-tab"))).toEqual(["a", "b"]);
        wrapper.unmount();
    });

    it("选中块只画在活动标签里，不进读屏；没有活动标签时没有", async () => {
        const items = ["a", "b"].map((id) => ({id, title: id}));
        const wrapper = mount(TabStrip, {props: {items, active: "a", label: "tabs"}});
        const marked = () => wrapper.findAll(".nb-tab-marker").map((marker) => marker.element.parentElement?.querySelector("[data-panel-tab]")?.getAttribute("data-panel-tab"));
        expect(marked()).toEqual(["a"]);
        expect(wrapper.get(".nb-tab-marker").attributes("aria-hidden")).toBe("true");
        await wrapper.setProps({active: "b"});
        expect(marked()).toEqual(["b"]);
        await wrapper.setProps({active: null});
        expect(marked()).toEqual([]);
        wrapper.unmount();
    });

    it("标签区变窄、活动标签折到看不见的行里：滚到完整可见；大小没变时不动用户滚到的位置", async () => {
        const observed: {callback: () => void; target: Element}[] = [];
        vi.stubGlobal("ResizeObserver", class {
            constructor(private readonly callback: () => void) {}
            observe(target: Element): void { observed.push({callback: this.callback, target}); }
            unobserve(): void {}
            disconnect(): void {}
        });
        const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const items = ["a", "b"].map((id) => ({id, title: id}));
        const wrapper = mount(TabStrip, {props: {items, active: "b", label: "tabs", overflow: "wrap"}, attachTo: document.body});
        try {
            const list = wrapper.get<HTMLElement>(".nb-tab-strip__list").element;
            let row = 0;
            list.getBoundingClientRect = () => new DOMRect(0, 0, 200, 33);
            wrapper.get('[data-panel-tab="b"]').element.parentElement!.getBoundingClientRect = () => new DOMRect(0, row * 33 - list.scrollTop, 100, 33);
            await nextTick();
            await frame();
            expect(list.scrollTop).toBe(0);

            row = 2;
            for (const {callback, target} of observed) if (target === list) callback();
            await nextTick();
            await frame();
            expect(list.scrollTop).toBe(66);

            list.scrollTop = 0;
            await wrapper.setProps({items: items.map((item) => ({...item, title: `${item.title}!`}))});
            await frame();
            expect(list.scrollTop).toBe(0);
        } finally {
            wrapper.unmount();
            vi.unstubAllGlobals();
        }
    });

    it("一行横滚：竖着的滚轮横着滚，滚到头就放给外面；两侧还有没露出来的各有标记；并排的几段里指着不滚的那段也滚", async () => {
        const items = ["p", "a", "b"].map((id) => ({id, title: id, partition: id === "p" ? "pinned" : "normal"}));
        const wrapper = mount(TabStrip, {props: {items, active: "a", label: "tabs", partitions: [{id: "pinned", layout: "scroll"}, {id: "normal", layout: "scroll"}]}, attachTo: document.body});
        const row = wrapper.get<HTMLElement>('[data-tab-row="normal"]').element;
        let left = 0;
        Object.defineProperties(row, {scrollWidth: {get: () => 300}, clientWidth: {get: () => 100}, scrollLeft: {get: () => left, set: (value: number) => { left = Math.min(200, Math.max(0, value)); }}});
        const wheel = (deltaY: number): boolean => {
            const event = new WheelEvent("wheel", {deltaY, bubbles: true, cancelable: true});
            wrapper.get('[data-panel-tab="p"]').element.dispatchEvent(event);
            row.dispatchEvent(new Event("scroll"));
            return event.defaultPrevented;
        };
        const edges = () => [row.hasAttribute("data-scroll-start"), row.hasAttribute("data-scroll-end")];
        expect(wheel(80)).toBe(true);
        expect([left, ...edges()]).toEqual([80, true, true]);
        expect(wheel(500)).toBe(true);
        expect([left, ...edges()]).toEqual([200, true, false]);
        expect(wheel(80)).toBe(false);
        wheel(-900);
        expect([left, ...edges()]).toEqual([0, false, true]);
        wrapper.unmount();
    });

    it("开着换位动效时关标签也一样：这一次渲染里就离开，不留退场中的标签", async () => {
        const items = ["a", "b", "c"].map((id) => ({id, title: id}));
        const wrapper = mount(TabStrip, {props: {items, active: "b", label: "tabs", animateMoves: true}, global: {stubs: {transition: false, transitionGroup: false}}});
        await wrapper.setProps({items: [items[0]!, items[2]!], active: "c"});
        expect(wrapper.findAll("[data-panel-tab]").map((tab) => tab.attributes("data-panel-tab"))).toEqual(["a", "c"]);
        wrapper.unmount();
    });
});
