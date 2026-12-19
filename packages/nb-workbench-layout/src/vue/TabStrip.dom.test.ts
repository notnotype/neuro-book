import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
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

    it("开着换位动效时关标签也一样：这一次渲染里就离开，不留退场中的标签", async () => {
        const items = ["a", "b", "c"].map((id) => ({id, title: id}));
        const wrapper = mount(TabStrip, {props: {items, active: "b", label: "tabs", animateMoves: true}, global: {stubs: {transition: false, transitionGroup: false}}});
        await wrapper.setProps({items: [items[0]!, items[2]!], active: "c"});
        expect(wrapper.findAll("[data-panel-tab]").map((tab) => tab.attributes("data-panel-tab"))).toEqual(["a", "c"]);
        wrapper.unmount();
    });
});
