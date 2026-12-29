import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h, nextTick} from "vue";

import BotFloatShell from "./BotFloatShell.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    while (mounted.length > 0) mounted.pop()!.unmount();
});

describe("BotFloatShell", () => {
    it("宽窗（840px ≥ 640px）呈现 QQ 式双栏（左 236px 常驻名单 + 右完整主区）并支持一键停靠回右栏", async () => {
        const wrapper = mount(BotFloatShell, {
            props: {
                sidebarTitle: "搭子与聊天",
                openRosterLabel: "展开搭子名单",
                closeRosterLabel: "收起搭子名单",
                containerWidth: 840,
                dockable: true,
                dockLabel: "停靠回右栏",
            },
            slots: {
                sidebar: () => h("div", {"data-test-sidebar": ""}, "名单内容"),
                default: () => h("div", {"data-test-chat": ""}, "聊天主区"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        expect(wrapper.get("[data-bot-float-shell]").attributes("data-float-mode")).toBe("wide");
        const sidebar = wrapper.get("[data-float-sidebar]");
        expect((sidebar.element as HTMLElement).style.width).toBe("236px");
        expect(wrapper.find("[data-test-sidebar]").exists()).toBe(true);
        expect(wrapper.find("[data-test-chat]").exists()).toBe(true);
        expect(wrapper.find("[data-float-roster-toggle]").exists()).toBe(false);

        await wrapper.get("[data-float-dock]").trigger("click");
        expect(wrapper.emitted("dock")).toHaveLength(1);
    });

    it("拉窄至 < 640px（如 560px）自动退回单栏，左上角出现带等待点的抽屉按钮，可展开、按 Esc 收起并拉宽自动恢复双栏", async () => {
        const wrapper = mount(BotFloatShell, {
            props: {
                sidebarTitle: "搭子与聊天",
                openRosterLabel: "展开搭子名单",
                closeRosterLabel: "收起搭子名单",
                waitingOthers: true,
                containerWidth: 560,
            },
            slots: {
                sidebar: () => h("div", {"data-test-sidebar": ""}, "名单内容"),
                default: () => h("div", {"data-test-chat": ""}, "聊天主区"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        expect(wrapper.get("[data-bot-float-shell]").attributes("data-float-mode")).toBe("narrow");
        expect(wrapper.find("[data-float-sidebar]").exists()).toBe(false);
        expect(wrapper.find("[data-float-drawer]").exists()).toBe(false);
        expect(wrapper.find("[data-float-waiting-dot]").exists()).toBe(true);

        // 点击抽屉按钮展开左侧名单抽屉
        await wrapper.get("[data-float-roster-toggle]").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-float-drawer]").exists()).toBe(true);
        expect(wrapper.find("[data-test-sidebar]").exists()).toBe(true);

        // 按 Escape 关闭抽屉
        await wrapper.get("[data-bot-float-shell]").trigger("keydown", {key: "Escape"});
        await nextTick();
        expect(wrapper.find("[data-float-drawer]").exists()).toBe(false);

        // 再次打开抽屉后拉宽到 840px：自动收回抽屉并恢复常驻左栏
        await wrapper.get("[data-float-roster-toggle]").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-float-drawer]").exists()).toBe(true);
        await wrapper.setProps({containerWidth: 840});
        await nextTick();
        expect(wrapper.get("[data-bot-float-shell]").attributes("data-float-mode")).toBe("wide");
        expect(wrapper.find("[data-float-sidebar]").exists()).toBe(true);
        expect(wrapper.find("[data-float-drawer]").exists()).toBe(false);
    });

    it("active=false 时透明透传插槽内容，切换到 active=true 不卸载主区内容节点", async () => {
        const wrapper = mount(BotFloatShell, {
            props: {
                active: false,
                sidebarTitle: "搭子与聊天",
                openRosterLabel: "展开搭子名单",
                closeRosterLabel: "收起搭子名单",
                containerWidth: 840,
            },
            slots: {
                sidebar: () => h("div", {"data-test-sidebar": ""}, "名单内容"),
                default: () => h("div", {"data-test-chat": ""}, "聊天主区"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const chatNodeBefore = wrapper.get("[data-test-chat]").element;
        expect(wrapper.find("[data-bot-float-shell]").exists()).toBe(false);
        expect(wrapper.find("[data-float-sidebar]").exists()).toBe(false);

        await wrapper.setProps({active: true});
        await nextTick();
        expect(wrapper.find("[data-bot-float-shell]").exists()).toBe(true);
        expect(wrapper.find("[data-float-sidebar]").exists()).toBe(true);
        expect(wrapper.get("[data-test-chat]").element).toBe(chatNodeBefore);
    });
});
