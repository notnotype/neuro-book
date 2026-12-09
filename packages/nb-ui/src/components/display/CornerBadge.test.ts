/**
 * 叠在控件右上角的计数或圆点（同名 .md）：有没有角标、数字几位，外层都只包着那个控件；计数超过上限写“上限+”，角标对读屏隐藏。
 * 叠放的位置、移出去的那一截与过渡在 Lab 的场景里看（happy-dom 没有排版）。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {h} from "vue";
import {describe, expect, it} from "vitest";

import CornerBadge from "./CornerBadge.vue";

function mountBadge(props: Record<string, unknown>) {
    return mount(CornerBadge, {props, slots: {default: () => h("button", {type: "button", "aria-label": "通知 3"}, "通知")}});
}

const mark = (wrapper: ReturnType<typeof mountBadge>) => wrapper.find("[data-nb-corner-badge-mark]");

describe("CornerBadge", () => {
    it("有计数时在控件旁叠一个角标，对读屏隐藏；控件原样留在里面", () => {
        const wrapper = mountBadge({count: 3});
        expect(wrapper.find("button").attributes("aria-label")).toBe("通知 3");
        expect(mark(wrapper).text()).toBe("3");
        expect(mark(wrapper).attributes("aria-hidden")).toBe("true");
    });

    it("超过上限写“上限+”；0 也画；null 不画", async () => {
        const wrapper = mountBadge({count: 128});
        expect(mark(wrapper).text()).toBe("99+");
        await wrapper.setProps({count: 7, max: 5});
        expect(mark(wrapper).text()).toBe("5+");
        await wrapper.setProps({count: 0});
        expect(mark(wrapper).text()).toBe("0");
        await wrapper.setProps({count: null});
        await flushPromises();
        expect(mark(wrapper).exists()).toBe(false);
        expect(wrapper.find("button").exists()).toBe(true);
    });

    it("圆点只画点、不写数字，与计数同给时圆点优先", () => {
        const wrapper = mountBadge({dot: true, count: 12});
        expect(mark(wrapper).exists()).toBe(true);
        expect(mark(wrapper).text()).toBe("");
    });
});
