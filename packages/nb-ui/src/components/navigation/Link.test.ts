/**
 * 行内文字链接（同名 `.md`）：渲染成什么元素、路由链接照常跳转、按钮形态不提交表单，调用方的 class 与作用域样式落在链接本身上。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {defineComponent, h} from "vue";
import {createMemoryHistory, createRouter, RouterLink} from "vue-router";

import Link from "./Link.vue";

describe("Link", () => {
    it("缺省是 a，href、target、rel 透传", () => {
        const wrapper = mount(Link, {attrs: {href: "https://example.com", target: "_blank", rel: "noopener"}, slots: {default: "帮助"}});
        const anchor = wrapper.element as HTMLAnchorElement;
        expect(anchor.tagName).toBe("A");
        expect(anchor.getAttribute("href")).toBe("https://example.com");
        expect(anchor.getAttribute("target")).toBe("_blank");
        expect(anchor.getAttribute("rel")).toBe("noopener");
        expect(anchor.textContent).toBe("帮助");
        wrapper.unmount();
    });

    it("传 RouterLink：画成带地址的 a，点击走路由；调用方的 class 与作用域标记落在这个 a 上", async () => {
        const router = createRouter({history: createMemoryHistory(), routes: [{path: "/", component: {render: () => null}}, {path: "/terms", component: {render: () => null}}]});
        await router.push("/");
        const host = defineComponent({
            __scopeId: "data-v-host",
            setup: () => () => h(Link, {as: RouterLink, to: "/terms", class: "caller"}, () => "用户协议"),
        });
        const wrapper = mount(host, {attachTo: document.body, global: {plugins: [router]}});
        const anchor = document.querySelector<HTMLAnchorElement>("a")!;
        expect(anchor.getAttribute("href")).toBe("/terms");
        expect(anchor.classList.contains("caller")).toBe(true);
        expect(anchor.hasAttribute("data-v-host")).toBe(true);
        anchor.click();
        await flushPromises();
        expect(router.currentRoute.value.path).toBe("/terms");
        wrapper.unmount();
    });

    it("按钮形态放在表单里点击不提交；disabled 时点击不触发", async () => {
        const events: string[] = [];
        const form = defineComponent({
            props: {disabled: Boolean},
            setup: (props) => () => h("form", {onSubmit: (event: Event) => { event.preventDefault(); events.push("submit"); }}, [
                h(Link, {as: "button", disabled: props.disabled, onClick: () => events.push("click")}, () => "换个账号"),
            ]),
        });
        const wrapper = mount(form, {attachTo: document.body});
        const button = wrapper.get("button");
        (button.element as HTMLButtonElement).click();
        expect(events).toEqual(["click"]);
        await wrapper.setProps({disabled: true});
        (button.element as HTMLButtonElement).click();
        expect(events).toEqual(["click"]);
        wrapper.unmount();
    });
});
