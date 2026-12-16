/**
 * 可移除的芯片（同名 .md）：整枚是一个按钮，点击与键盘激活都发出 remove，读屏名称取 removeLabel；
 * 不可移除时是静态的 span。外观（圆角、颜色、悬停）在 Lab 的场景里看，happy-dom 没有计算样式。
 */
import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import Chip from "./Chip.vue";

describe("Chip", () => {
    it("可移除：整枚是一个 button，点击发出 remove，× 对读屏隐藏，名称取 removeLabel", async () => {
        const wrapper = mount(Chip, {
            props: {removable: true, removeLabel: "移除 玄幻"},
            slots: {default: "玄幻"},
            attrs: {"data-discover-chip": "genre-xuanhuan"},
        });

        expect(wrapper.element.tagName).toBe("BUTTON");
        expect(wrapper.attributes("type")).toBe("button");
        expect(wrapper.attributes("aria-label")).toBe("移除 玄幻");
        expect(wrapper.attributes("data-discover-chip")).toBe("genre-xuanhuan");
        expect(wrapper.text()).toBe("玄幻");
        // 整枚里只有这一个交互元素，× 不是第二个按钮。
        expect(wrapper.element.querySelectorAll("button, [role='button']")).toHaveLength(0);
        expect(wrapper.get(".nb-ui-chip__close").attributes("aria-hidden")).toBe("true");

        await wrapper.trigger("click");
        await wrapper.get(".nb-ui-chip__close").trigger("click");
        expect(wrapper.emitted("remove")).toHaveLength(2);
        wrapper.unmount();
    });

    it("可移除但没给 removeLabel：名称退回可见文字，不写空的 aria-label", () => {
        const wrapper = mount(Chip, {props: {removable: true}, slots: {default: "玄幻"}});

        expect(wrapper.attributes("aria-label")).toBeUndefined();
        wrapper.unmount();
    });

    it("不可移除：静态 span，没有 ×、不是按钮、点击不发 remove", async () => {
        const wrapper = mount(Chip, {props: {removeLabel: "移除 玄幻"}, slots: {default: "已完结"}});

        expect(wrapper.element.tagName).toBe("SPAN");
        expect(wrapper.find(".nb-ui-chip__close").exists()).toBe(false);
        expect(wrapper.attributes("aria-label")).toBeUndefined();
        expect(wrapper.attributes("type")).toBeUndefined();

        await wrapper.trigger("click");
        expect(wrapper.emitted("remove")).toBeUndefined();
        wrapper.unmount();
    });

    it("size 与 tone 选类：xs 是 24px 高，sm 取 --control-h-sm；tone 写进类名", () => {
        const xs = mount(Chip, {props: {removable: true, size: "xs", tone: "accent"}, slots: {default: "x"}});
        expect(xs.classes()).toContain("h-6");
        expect(xs.classes()).toContain("nb-ui-chip--accent");
        expect(xs.get(".nb-ui-chip__close").classes()).toContain("h-3");
        xs.unmount();

        const sm = mount(Chip, {props: {removable: true}, slots: {default: "x"}});
        expect(sm.classes()).toContain("h-[var(--control-h-sm)]");
        expect(sm.classes()).toContain("nb-ui-chip--neutral");
        expect(sm.classes()).toContain("rounded-[var(--radius-inline)]");
        sm.unmount();
    });
});

describe("Chip 的分类色与形状", () => {
    it("color 写进芯片的颜色变量，盖过 tone", () => {
        const wrapper = mount(Chip, {props: {color: "#9f6202", tone: "accent"}, slots: {default: "官方"}});
        const style = wrapper.attributes("style") ?? "";
        expect(style).toContain("--nb-ui-chip-fg");
        expect(style).toContain("#9f6202");
    });

    it("没给 color 时不写内联样式；shape=pill 换成全圆", () => {
        const plain = mount(Chip, {slots: {default: "官方"}});
        expect(plain.attributes("style")).toBeUndefined();
        expect(plain.classes()).toContain("rounded-[var(--radius-inline)]");
        const pill = mount(Chip, {props: {shape: "pill"}, slots: {default: "官方"}});
        expect(pill.classes()).toContain("rounded-full");
        expect(pill.classes()).not.toContain("rounded-[var(--radius-inline)]");
    });
});
