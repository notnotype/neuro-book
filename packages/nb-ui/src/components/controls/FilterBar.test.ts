import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import FilterBar from "./FilterBar.vue";
import type {FilterBarOption} from "./FilterBar.vue";

const OPTIONS: FilterBarOption[] = [
    {value: null, label: "全部", iconClass: "i-lucide-layout-grid", count: 49},
    {value: "人物", label: "人物", iconClass: "i-lucide-user-round", count: 18},
    {value: "组织", label: "组织", iconClass: "i-lucide-building-2", count: 9},
    {value: "地点", label: "地点", iconClass: "i-lucide-map-pin", count: 7},
    {value: "物品", label: "物品", iconClass: "i-lucide-package", count: 5},
    {value: "物种", label: "物种", iconClass: "i-lucide-paw-print", count: 0},
];

/** happy-dom 无真实排版，为测量层与根容器注入确定像素宽度以验证溢出收纳与不挪位契约。 */
function withMockWidths(widths: {
    available: number;
    itemWidth: (label: string) => number;
    moreActiveWidth: (label: string) => number;
    moreIdleWidth: number;
}, run: () => Promise<void>): Promise<void> {
    const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const originalGetRect = HTMLElement.prototype.getBoundingClientRect;
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get(this: HTMLElement) {
            if (this.hasAttribute("data-visible-count")) return widths.available;
            return originalClientWidth?.get ? originalClientWidth.get.call(this) : 0;
        },
    });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
        if (this.hasAttribute("data-measure-item")) {
            const label = this.querySelectorAll("span")[1]?.textContent ?? this.textContent ?? "";
            const w = widths.itemWidth(label.trim());
            return new DOMRect(0, 0, w, 28);
        }
        if (this.hasAttribute("data-measure-more-active")) {
            const label = this.querySelectorAll("span")[1]?.textContent ?? this.textContent ?? "";
            const w = widths.moreActiveWidth(label.trim());
            return new DOMRect(0, 0, w, 28);
        }
        if (this.hasAttribute("data-measure-more-idle")) {
            return new DOMRect(0, 0, widths.moreIdleWidth, 28);
        }
        return originalGetRect.call(this);
    };
    return run().finally(() => {
        if (originalClientWidth === undefined) Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
        else Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
        HTMLElement.prototype.getBoundingClientRect = originalGetRect;
    });
}

afterEach(() => {
    document.body.innerHTML = "";
});

describe("FilterBar", () => {
    it("每项带线条图标、零跳动标签与等宽计数；hideEmpty 隐藏 0 条项但保留当前正选中的 0 条项", async () => {
        const wrapper = mount(FilterBar, {
            props: {modelValue: null, options: OPTIONS, ariaLabel: "按种类筛选", hideEmpty: true},
        });
        expect(wrapper.get("[role='group']").attributes("aria-label")).toBe("按种类筛选");
        const buttons = wrapper.findAll("button[data-filter-value]");
        expect(buttons.map((b) => b.attributes("aria-label"))).toEqual(["全部", "人物", "组织", "地点", "物品"]);
        expect(buttons[0]!.attributes("aria-pressed")).toBe("true");
        expect(buttons[0]!.classes()).toContain("nb-ui-plate");
        expect(buttons[0]!.find(".i-lucide-layout-grid").exists()).toBe(true);
        expect(buttons[0]!.find(".nb-ui-bold-stable").attributes("data-label")).toBe("全部");
        expect(buttons[1]!.find(".tabular-nums").attributes("style")).toContain("min-width: 2ch");

        await buttons[2]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["组织"]]);

        // 正停在 count === 0 的“物种”上时，hideEmpty 仍保留该项不脚下踏空。
        await wrapper.setProps({modelValue: "物种"});
        expect(wrapper.findAll("button[data-filter-value]").map((b) => b.attributes("aria-label"))).toContain("物种");
    });

    it("超出宽度时收进末端“更多”，“更多”和菜单项都带图标；选中收起项后原地显影且前排不变", async () => {
        await withMockWidths(
            {
                available: 270,
                // 每项宽 80px，更多显影宽 98px，闲置宽 86px：
                // 5 项全放 408 > 270；k=2：160 + 4 + 98 = 262 <= 270；k=3：240 + 6 + 98 = 344 > 270。
                itemWidth: () => 80,
                moreActiveWidth: () => 98,
                moreIdleWidth: 86,
            },
            async () => {
                const wrapper = mount(FilterBar, {
                    props: {modelValue: null, options: OPTIONS, ariaLabel: "按种类筛选", hideEmpty: true},
                    attachTo: document.body,
                });
                await nextTick();
                const frontBefore = wrapper.findAll("button[data-filter-value]").map((b) => b.attributes("aria-label"));
                expect(frontBefore).toEqual(["全部", "人物"]);
                const moreBtn = wrapper.get("button[data-filter-more]");
                expect(moreBtn.find(".i-lucide-ellipsis").exists()).toBe(true);
                expect(moreBtn.text()).toContain("更多");
                expect(moreBtn.text()).toContain("3");
                expect(moreBtn.classes()).not.toContain("nb-ui-plate");

                // 点开“更多”菜单：每项为 menuitemradio 且带图标；选“地点”后前排项数与顺序严格不变。
                await moreBtn.trigger("pointerdown");
                await moreBtn.trigger("click");
                await nextTick();
                await nextTick();
                const menu = document.body.querySelector("[data-filter-more-menu]");
                expect(menu).not.toBeNull();
                const menuItems = Array.from(menu!.querySelectorAll<HTMLElement>("[role='menuitemradio']"));
                expect(menuItems.map((el) => el.dataset.filterMenuValue)).toEqual(["组织", "地点", "物品"]);
                expect(menuItems[1]!.querySelector(".i-lucide-map-pin")).not.toBeNull();

                await wrapper.setProps({modelValue: "地点"});
                await nextTick();
                const frontAfter = wrapper.findAll("button[data-filter-value]").map((b) => b.attributes("aria-label"));
                expect(frontAfter).toEqual(frontBefore);
                // 末端“更多”原地浮起并显影“地点”的图标、名称与计数。
                expect(moreBtn.classes()).toContain("nb-ui-plate");
                expect(moreBtn.attributes("data-has-active")).toBe("true");
                expect(moreBtn.find(".i-lucide-map-pin").exists()).toBe(true);
                expect(moreBtn.text()).toContain("地点");
                expect(moreBtn.text()).toContain("7");
                expect(moreBtn.attributes("aria-label")).toBe("地点（更多）");
                // 菜单里选中项同时保留左图标与右侧勾选。
                const checkedItem = document.body.querySelector("[data-filter-menu-value='地点']");
                expect(checkedItem?.getAttribute("aria-checked")).toBe("true");
                expect(checkedItem?.querySelector(".i-lucide-map-pin")).not.toBeNull();
                expect(checkedItem?.querySelector(".i-lucide-check")).not.toBeNull();
                wrapper.unmount();
            },
        );
    });

    it("键盘左右键、Home、End 在前排项与“更多”之间漫游，ArrowDown 在“更多”上打开菜单", async () => {
        await withMockWidths(
            {
                available: 270,
                itemWidth: () => 80,
                moreActiveWidth: () => 98,
                moreIdleWidth: 86,
            },
            async () => {
                const wrapper = mount(FilterBar, {
                    props: {modelValue: null, options: OPTIONS, ariaLabel: "按种类筛选", hideEmpty: true},
                    attachTo: document.body,
                });
                await nextTick();
                const controls = wrapper.findAll("button[data-filter-roving]");
                expect(controls).toHaveLength(3); // 全部、人物、更多
                expect(controls.map((c) => c.attributes("tabindex"))).toEqual(["0", "-1", "-1"]);

                (controls[0]!.element as HTMLElement).focus();
                await controls[0]!.trigger("keydown", {key: "ArrowRight"});
                expect(document.activeElement).toBe(controls[1]!.element);

                await controls[1]!.trigger("keydown", {key: "End"});
                expect(document.activeElement).toBe(controls[2]!.element);

                await controls[2]!.trigger("keydown", {key: "Home"});
                expect(document.activeElement).toBe(controls[0]!.element);

                await controls[0]!.trigger("keydown", {key: "ArrowLeft"});
                expect(document.activeElement).toBe(controls[2]!.element);

                // 在“更多”按钮上按 ArrowDown 打开菜单。
                await controls[2]!.trigger("keydown", {key: "ArrowDown"});
                await nextTick();
                await nextTick();
                expect(document.body.querySelector("[data-filter-more-menu]")).not.toBeNull();
                wrapper.unmount();
            },
        );
    });

    it("只读与禁用时不改值、不展开菜单", async () => {
        await withMockWidths(
            {available: 270, itemWidth: () => 80, moreActiveWidth: () => 98, moreIdleWidth: 86},
            async () => {
                const wrapper = mount(FilterBar, {
                    props: {modelValue: null, options: OPTIONS, hideEmpty: true, readonly: true},
                    attachTo: document.body,
                });
                await nextTick();
                await wrapper.findAll("button[data-filter-value]")[1]!.trigger("click");
                expect(wrapper.emitted("update:modelValue")).toBeUndefined();
                await wrapper.get("button[data-filter-more]").trigger("keydown", {key: "ArrowDown"});
                await nextTick();
                expect(document.body.querySelector("[data-filter-more-menu]")).toBeNull();

                await wrapper.setProps({readonly: false, disabled: true});
                expect(wrapper.findAll("button[data-filter-roving]").every((btn) => btn.attributes("disabled") !== undefined)).toBe(true);
                wrapper.unmount();
            },
        );
    });
});
