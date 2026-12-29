import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import BotQuickSwitch from "./BotQuickSwitch.vue";
import {pickQuickSwitchContacts, quickSwitchMaxVisible} from "./quick-switch";
import type {QuickSwitchContact} from "./quick-switch";

const CONTACTS: readonly QuickSwitchContact[] = [
    {key: "nbook.bots/lyra", name: "星璃", avatar: "/lyra.webp", activity: "idle", unread: 0},
    {key: "nbook.bots/ayan", name: "阿砚", avatar: "/ayan.webp", activity: "waiting", unread: 1, status: {kind: "waiting", text: "等你确认改稿"}},
    {key: "nbook.bots/xiaoman", name: "小满", avatar: "/xiaoman.webp", activity: "idle", unread: 2},
    {key: "nbook.bots/nova", name: "新星", avatar: "/nova.webp", activity: "running", unread: 0, status: {kind: "running", text: "在做 1 件事"}},
    {key: "nbook.bots/fifth", name: "第五位", avatar: "/fifth.webp", activity: "idle", unread: 0},
];

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    while (mounted.length > 0) mounted.pop()!.unmount();
});

describe("quick-switch 挑选逻辑", () => {
    it("按容器宽度返回 0（≤340）、最多 3 位（341–399）、最多 4 位（≥400）", () => {
        expect(quickSwitchMaxVisible(320)).toBe(0);
        expect(quickSwitchMaxVisible(340)).toBe(0);
        expect(quickSwitchMaxVisible(341)).toBe(3);
        expect(quickSwitchMaxVisible(380)).toBe(3);
        expect(quickSwitchMaxVisible(400)).toBe(4);
        expect(quickSwitchMaxVisible(600)).toBe(4);
    });

    it("保证当前 Bot 在前 N 位内，includeCurrent=false 时只列其余高频搭子不重复当前头像", () => {
        const withCurrent = pickQuickSwitchContacts(CONTACTS, "nbook.bots/fifth", 4, {includeCurrent: true});
        expect(withCurrent.map((item) => item.key)).toEqual([
            "nbook.bots/lyra",
            "nbook.bots/ayan",
            "nbook.bots/xiaoman",
            "nbook.bots/fifth",
        ]);
        const peersOnly = pickQuickSwitchContacts(CONTACTS, "nbook.bots/lyra", 4, {includeCurrent: false});
        expect(peersOnly.map((item) => item.key)).toEqual([
            "nbook.bots/ayan",
            "nbook.bots/xiaoman",
            "nbook.bots/nova",
        ]);
        expect(pickQuickSwitchContacts(CONTACTS.slice(0, 1), "nbook.bots/lyra", 4)).toEqual([]);
    });
});

describe("BotQuickSwitch", () => {
    it("展示最多 4 位高频搭子圆角方小头像，高亮当前 Bot，等你处理亮暖橙点，点击一键切 Bot", async () => {
        const wrapper = mount(BotQuickSwitch, {
            props: {
                contacts: CONTACTS,
                currentKey: "nbook.bots/lyra",
                containerWidth: 460,
                label: "高频搭子快切",
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const buttons = wrapper.findAll("[data-quick-switch-contact]");
        expect(buttons).toHaveLength(4);
        expect(wrapper.get('[data-quick-switch-contact="nbook.bots/lyra"]').attributes("aria-current")).toBe("true");
        expect(wrapper.get('[data-quick-switch-contact="nbook.bots/ayan"]').find("[data-quick-switch-waiting]").exists()).toBe(true);
        expect(wrapper.get('[data-quick-switch-contact="nbook.bots/xiaoman"]').find("[data-quick-switch-unread]").exists()).toBe(true);

        await wrapper.get('[data-quick-switch-contact="nbook.bots/ayan"]').trigger("click");
        expect(wrapper.emitted("select")).toEqual([["nbook.bots/ayan"]]);
    });

    it("窄栏 ≤ 340px 自动收起全部快切头像并发出 update:collapsed(true)，拉宽后恢复", async () => {
        const wrapper = mount(BotQuickSwitch, {
            props: {
                contacts: CONTACTS,
                currentKey: "nbook.bots/lyra",
                containerWidth: 320,
                label: "高频搭子快切",
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        expect(wrapper.find("[data-bot-quick-switch]").exists()).toBe(false);
        expect(wrapper.emitted("update:collapsed")?.at(-1)).toEqual([true]);

        await wrapper.setProps({containerWidth: 380});
        await nextTick();
        expect(wrapper.find("[data-bot-quick-switch]").exists()).toBe(true);
        expect(wrapper.findAll("[data-quick-switch-contact]")).toHaveLength(3);
        expect(wrapper.emitted("update:collapsed")?.at(-1)).toEqual([false]);
    });

    it("支持键盘左右方向键、Home 与 End 在快切头像间移动焦点", async () => {
        const wrapper = mount(BotQuickSwitch, {
            props: {
                contacts: CONTACTS,
                currentKey: "nbook.bots/lyra",
                containerWidth: 480,
                label: "高频搭子快切",
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const firstBtn = wrapper.get<HTMLButtonElement>('[data-quick-switch-contact="nbook.bots/lyra"]');
        const secondBtn = wrapper.get<HTMLButtonElement>('[data-quick-switch-contact="nbook.bots/ayan"]');
        const lastBtn = wrapper.get<HTMLButtonElement>('[data-quick-switch-contact="nbook.bots/nova"]');
        firstBtn.element.focus();
        await firstBtn.trigger("keydown", {key: "ArrowRight"});
        expect(document.activeElement).toBe(secondBtn.element);
        await secondBtn.trigger("keydown", {key: "End"});
        expect(document.activeElement).toBe(lastBtn.element);
        await lastBtn.trigger("keydown", {key: "Home"});
        expect(document.activeElement).toBe(firstBtn.element);
    });
});
