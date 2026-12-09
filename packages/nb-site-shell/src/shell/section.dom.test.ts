/** 分节版式、导航组与导航项、页标题与卡片的可观察合同。版式尺寸与手机形态在这里量不到。 */
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {enableAutoUnmount, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, shallowRef} from "vue";
import {createMemoryHistory, createRouter, RouterView} from "vue-router";

import PageHeader from "./PageHeader.vue";
import SectionCard from "./SectionCard.vue";
import SectionLayout from "./SectionLayout.vue";
import SectionNavGroup from "./SectionNavGroup.vue";
import SectionNavLink from "./SectionNavLink.vue";

enableAutoUnmount(afterEach);

const Blank = defineComponent(() => () => h("div"));

async function mountNav(current: {value: string}, extra: Record<string, unknown> = {}) {
    const router = createRouter({history: createMemoryHistory(), routes: [{path: "/profile", component: Blank}, {path: "/password", component: Blank}]});
    await router.push("/profile");
    const Host = defineComponent(() => () => h(SectionLayout, {navLabel: "账号", "data-probe": "shell"}, {
        brand: () => h("span", "品牌"),
        nav: () => h(SectionNavGroup, {label: "账号设置", showTitle: true}, () => ["profile", "password"].map((id) => h(SectionNavLink, {
            to: `/${id}`,
            icon: "i-lucide-user",
            label: id === "profile" ? "个人资料" : "登录密码",
            current: current.value === id,
            "data-nav": id,
            ...(id === "profile" ? extra : {}),
        }))),
        foot: () => h("span", "账号区"),
        default: () => h("p", "内容"),
    }));
    const wrapper = mount(Host, {attachTo: document.body, global: {plugins: [router]}});
    const link = (id: string) => wrapper.get(`a[data-nav="${id}"]`);
    const dot = () => link("profile").get("[data-nb-site-dot]");
    return {wrapper, router, link, dot};
}

describe("分节版式与导航", () => {
    it("导航地标带名称，品牌、导航、账号区在里面，内容在 main 里；调用方的属性落在版式根上", async () => {
        const {wrapper} = await mountNav(shallowRef("profile"));
        const nav = wrapper.get("nav");
        expect(nav.attributes("aria-label")).toBe("账号");
        for (const text of ["品牌", "个人资料", "账号区"]) expect(nav.text()).toContain(text);
        expect(wrapper.get("main").text()).toBe("内容");
        expect(wrapper.element.getAttribute("data-probe")).toBe("shell");
    });

    it("导航组以组名为名称，要求时画出组名", async () => {
        const {wrapper} = await mountNav(shallowRef("profile"));
        const group = wrapper.get('[role="group"]');
        expect(group.attributes("aria-label")).toBe("账号设置");
        expect(group.get("[data-nb-site-nav-group-title]").text()).toBe("账号设置");

        const bare = mount(SectionNavGroup, {props: {label: "账号设置"}});
        expect(bare.text()).toBe("");
    });

    it("当前项只按调用方给的标，与地址是否匹配无关；点击跳到目标地址", async () => {
        const current = shallowRef("password");
        const {router, link} = await mountNav(current);
        // 地址在 /profile，但当前项标在密码上。
        expect(link("profile").attributes("aria-current")).toBeUndefined();
        expect(link("password").attributes("aria-current")).toBe("page");
        expect(link("password").attributes("href")).toBe("/password");

        await link("password").trigger("click");
        await waitUntil("跳到密码页", () => router.currentRoute.value.path === "/password");
    });

    it("提示点常驻占位；显点时带名称，调用方给点的属性落在点上", async () => {
        const off = await mountNav(shallowRef("profile"), {dotAttrs: {"data-dot": "email"}});
        expect(off.dot().attributes("data-nb-site-dot")).toBe("off");
        expect(off.dot().attributes("role")).toBeUndefined();
        expect(off.dot().attributes("data-dot")).toBe("email");

        const on = await mountNav(shallowRef("profile"), {dot: true, dotLabel: "待补邮箱"});
        expect(on.dot().attributes("data-nb-site-dot")).toBe("on");
        expect(on.dot().attributes("role")).toBe("img");
        expect(on.dot().attributes("aria-label")).toBe("待补邮箱");
    });

    it("scrollToTop 让内容区回到顶部", () => {
        const wrapper = mount(SectionLayout, {props: {navLabel: "账号"}});
        wrapper.get("main").element.scrollTop = 120;
        wrapper.vm.scrollToTop();
        expect(wrapper.get("main").element.scrollTop).toBe(0);
    });

    it("宽档在内容列上标出来", () => {
        const page = (wide: boolean) => mount(SectionLayout, {props: {navLabel: "账号", wide}}).get("[data-nb-site-section-page]");
        expect(page(false).attributes("data-nb-site-wide")).toBeUndefined();
        expect(page(true).attributes("data-nb-site-wide")).toBe("");
    });

    it("页标题是 h1，带调用方给的 id 与属性；有标题的卡片以它为名称", () => {
        const header = mount(PageHeader, {props: {title: "个人资料", titleId: "profile-title", titleAttrs: {"data-probe": "title"}}});
        const title = header.get("h1");
        expect([title.text(), title.attributes("id"), title.attributes("data-probe")]).toEqual(["个人资料", "profile-title", "title"]);

        const withBack = mount(PageHeader, {props: {title: "问卷一"}, slots: {leading: '<a href="/surveys">返回</a>', meta: "草稿", actions: "<button>发布</button>"}});
        expect(withBack.get("header").text()).toBe("返回问卷一草稿发布");

        const card = mount(SectionCard, {attachTo: document.body, props: {title: "邮箱"}, slots: {default: "正文", actions: "<button>保存</button>"}});
        const labelledBy = card.get("section").attributes("aria-labelledby")!;
        expect(card.get(`[id="${labelledBy}"]`).text()).toBe("邮箱");
        expect(card.get("button").text()).toBe("保存");

        expect(mount(SectionCard, {slots: {default: "正文"}}).find("h2").exists()).toBe(false);
    });
});
