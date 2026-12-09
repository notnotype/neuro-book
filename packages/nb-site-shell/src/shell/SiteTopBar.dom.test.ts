/** 手机宽的搜索条开合与焦点。happy-dom 不看媒体查询，两种宽度的版式在这里量不到。 */
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {enableAutoUnmount, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import SiteTopBar from "./SiteTopBar.vue";

enableAutoUnmount(afterEach);

function mountBar() {
    const wrapper = mount(SiteTopBar, {
        attachTo: document.body,
        props: {searchLabel: "搜索作品", searchCloseLabel: "取消"},
        slots: {brand: "<a href='/'>首页</a>", search: "<form onsubmit='return false'><input type='search' aria-label='关键词'></form>", actions: "<button>登录</button>"},
    });
    const input = wrapper.get("input").element;
    const toggle = wrapper.get<HTMLButtonElement>("[data-nb-site-search-toggle]").element;
    const isOpen = (): boolean => wrapper.get("[data-nb-site-search]").attributes("data-nb-site-search-open") !== undefined;
    const open = async (): Promise<void> => {
        toggle.click();
        await waitUntil("焦点进输入框", () => document.activeElement === input);
    };
    return {wrapper, input, toggle, isOpen, open};
}

describe("SiteTopBar", () => {
    it("搜索插槽只渲染一份；点搜索图标展开并聚焦输入框", async () => {
        const bar = mountBar();
        expect(bar.wrapper.findAll("input")).toHaveLength(1);
        expect(bar.toggle.getAttribute("aria-label")).toBe("搜索作品");
        expect([bar.isOpen(), bar.toggle.getAttribute("aria-expanded")]).toEqual([false, "false"]);

        await bar.open();
        expect([bar.isOpen(), bar.toggle.getAttribute("aria-expanded")]).toEqual([true, "true"]);
    });

    it("取消与 Escape 收起，焦点回到搜索图标；输入法组字中的 Escape 不收", async () => {
        const bar = mountBar();
        await bar.open();
        await bar.wrapper.get("input").trigger("keydown", {key: "Escape", isComposing: true});
        expect(bar.isOpen()).toBe(true);

        await bar.wrapper.get("input").trigger("keydown", {key: "Escape"});
        expect(bar.isOpen()).toBe(false);
        expect(document.activeElement).toBe(bar.toggle);

        await bar.open();
        await bar.wrapper.get("[data-nb-site-search-close]").trigger("click");
        expect(bar.isOpen()).toBe(false);
        expect(document.activeElement).toBe(bar.toggle);
    });

    it("焦点在搜索条里移动时保持展开，走到被它盖住的控件上就收起", async () => {
        const bar = mountBar();
        await bar.open();
        const close = bar.wrapper.get<HTMLButtonElement>("[data-nb-site-search-close]").element;
        close.focus();
        // 标记要等一次重画才变，先等它再断言“仍然展开”。
        await bar.wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(close);
        expect(bar.isOpen()).toBe(true);

        const covered = bar.wrapper.get("a").element;
        covered.focus();
        await waitUntil("收起", () => !bar.isOpen());
        expect(document.activeElement).toBe(covered);
    });

    it("提交表单后收起", async () => {
        const bar = mountBar();
        await bar.open();
        await bar.wrapper.get("form").trigger("submit");
        expect(bar.isOpen()).toBe(false);
    });

    it("没有搜索插槽时没有搜索图标", () => {
        const wrapper = mount(SiteTopBar, {slots: {actions: "<button>登录</button>"}});
        expect(wrapper.find("[data-nb-site-search-toggle]").exists()).toBe(false);
        expect(wrapper.text()).toContain("登录");
    });
});
