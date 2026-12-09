/**
 * 工具栏的行为：隐藏态同步 inert 与 aria-hidden、各入口发出对应动作、听书入口灰显不可点。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import ReaderChrome from "./ReaderChrome.vue";

type Props = InstanceType<typeof ReaderChrome>["$props"];

function chrome(overrides: Partial<Props> = {}) {
    return mount(ReaderChrome, {
        attachTo: document.body,
        props: {
            isMobile: false,
            topVisible: true,
            bottomVisible: true,
            bookTitle: "青灯录",
            chapterTitle: "第三十八章",
            commentCount: 12,
            theme: "follow",
            listenMode: "reserved",
            listenOpen: false,
            ...overrides,
        },
    });
}

const action = (wrapper: ReturnType<typeof chrome>, name: string) => wrapper.get(`[data-reader-action="${name}"]`);

describe("ReaderChrome", () => {
    it("桌面：顶栏的各入口发出对应动作，书名与评论数写在按钮上", async () => {
        const wrapper = chrome();
        expect(action(wrapper, "back").text()).toContain("青灯录");
        expect(action(wrapper, "comments").text()).toContain("12");
        const events: Array<[string, string]> = [
            ["back", "back"],
            ["toc", "toggle-toc"],
            ["progress", "toggle-progress"],
            ["comments", "toggle-comments"],
            ["theme", "cycle-theme"],
            ["settings", "toggle-settings"],
        ];
        for (const [name, event] of events) {
            await action(wrapper, name).trigger("click");
            expect(wrapper.emitted(event), event).toHaveLength(1);
        }
        expect(wrapper.find("[data-reader-bottombar]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("手机：底栏固定五个入口，各发出对应动作；听书入口灰显、点不出事件", async () => {
        const wrapper = chrome({isMobile: true});
        const slots = wrapper.findAll("[data-bottom-slot]").map((slot) => slot.attributes("data-bottom-slot"));
        expect(slots).toEqual(["toc", "progress", "theme", "settings", "listen"]);
        const bottom = wrapper.get("[data-reader-bottombar]");
        const click = async (name: string) => bottom.get(`[data-reader-action="${name}"]`).trigger("click");
        await click("toc");
        await click("progress");
        await click("theme");
        await click("settings");
        expect(wrapper.emitted("toggle-toc")).toHaveLength(1);
        expect(wrapper.emitted("toggle-progress")).toHaveLength(1);
        expect(wrapper.emitted("cycle-theme")).toHaveLength(1);
        expect(wrapper.emitted("toggle-settings")).toHaveLength(1);

        const listen = bottom.get('[data-reader-action="listen"]');
        expect(listen.attributes("disabled")).toBeDefined();
        await listen.trigger("click");
        expect(wrapper.emitted("toggle-listen")).toBeUndefined();
        wrapper.unmount();
    });

    it("宿主没有评论能力时，桌面与手机都不画评论入口", () => {
        for (const isMobile of [false, true]) {
            const wrapper = chrome({isMobile, showComments: false});
            expect(wrapper.find('[data-reader-action="comments"]').exists(), `isMobile=${isMobile}`).toBe(false);
            wrapper.unmount();
        }
    });

    it("演示模式的听书入口可点", async () => {
        const wrapper = chrome({listenMode: "demo"});
        const listen = action(wrapper, "listen");
        expect(listen.attributes("disabled")).toBeUndefined();
        await listen.trigger("click");
        expect(wrapper.emitted("toggle-listen")).toHaveLength(1);
        wrapper.unmount();
    });

    it("栏隐藏时 inert 与 aria-hidden 一起写上，显示时一起去掉；顶栏与底栏各自独立", async () => {
        const wrapper = chrome({isMobile: true, topVisible: false, bottomVisible: true});
        const top = wrapper.get("[data-reader-topbar]");
        const bottom = wrapper.get("[data-reader-bottombar]");
        expect(top.attributes("data-bar-visible")).toBe("false");
        expect(top.attributes("aria-hidden")).toBe("true");
        expect(top.attributes("inert")).toBeDefined();
        expect(bottom.attributes("data-bar-visible")).toBe("true");
        expect(bottom.attributes("aria-hidden")).toBeUndefined();
        expect(bottom.attributes("inert")).toBeUndefined();

        await wrapper.setProps({topVisible: true, bottomVisible: false});
        expect(top.attributes("aria-hidden")).toBeUndefined();
        expect(top.attributes("inert")).toBeUndefined();
        expect(bottom.attributes("aria-hidden")).toBe("true");
        expect(bottom.attributes("inert")).toBeDefined();
        wrapper.unmount();
    });

    it("面板展开状态写进 aria-expanded；桌面滚动进度线只在 showScrollProgress 时出现", async () => {
        const wrapper = chrome({tocOpen: true});
        expect(action(wrapper, "toc").attributes("aria-expanded")).toBe("true");
        expect(action(wrapper, "progress").attributes("aria-expanded")).toBe("false");
        expect(wrapper.find(".nbr-topbar__progress").exists()).toBe(false);
        await wrapper.setProps({showScrollProgress: true, scrollProgress: 40});
        expect(wrapper.find(".nbr-topbar__progress").exists()).toBe(true);
        wrapper.unmount();
    });

    it("外观按钮的读屏名写出当前外观", async () => {
        const wrapper = chrome({theme: "dark"});
        expect(action(wrapper, "theme").attributes("aria-label")).toBe("外观：深色，点击切换");
        wrapper.unmount();
    });
});
