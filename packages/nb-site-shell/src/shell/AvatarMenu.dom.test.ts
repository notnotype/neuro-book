import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {enableAutoUnmount, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import AvatarMenu from "./AvatarMenu.vue";

// 卸载连传送出去的菜单一起收掉。
enableAutoUnmount(afterEach);

const ITEMS = [{id: "account", label: "账号设置"}, {id: "sign-out", label: "退出登录"}];

function mountMenu(props: Partial<{placement: "top-bar" | "sidebar"; loading: boolean; avatarName: string}> = {}) {
    const wrapper = mount(AvatarMenu, {
        attachTo: document.body,
        props: {name: "linxi", label: "账号菜单：linxi", items: ITEMS, placement: "sidebar", ...props},
        attrs: {"data-probe": "me"},
    });
    return {wrapper, trigger: document.body.querySelector<HTMLButtonElement>("button")!};
}

/** happy-dom 里菜单经键盘打开（见 docs/testing/browser-tests.md）。 */
async function open(trigger: HTMLElement): Promise<HTMLElement[]> {
    trigger.focus();
    return waitUntil("菜单打开", () => {
        if (trigger.getAttribute("aria-expanded") !== "true") trigger.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        return items.length > 0 && items;
    });
}

describe("AvatarMenu", () => {
    it("触发按钮有名称、显示头像首字与名字，调用方的属性落在按钮上", () => {
        const {trigger} = mountMenu();
        expect(trigger.getAttribute("aria-label")).toBe("账号菜单：linxi");
        expect(trigger.textContent?.replace(/\s+/gu, "")).toBe("llinxi");
        expect(trigger.getAttribute("data-probe")).toBe("me");
        expect(document.body.querySelectorAll("[data-probe]")).toHaveLength(1);
    });

    it("给了 avatarName 时头像首字取它，按钮上的名字仍是 name", () => {
        const {trigger} = mountMenu({avatarName: "林汐"});
        expect(trigger.textContent?.replace(/\s+/gu, "")).toBe("林linxi");
    });

    it("选一项发出它的 id", async () => {
        const {wrapper, trigger} = mountMenu();
        const items = await open(trigger);
        expect(items.map((item) => item.textContent?.trim())).toEqual(["账号设置", "退出登录"]);

        items[1]!.click();
        await waitUntil("发出 select", () => wrapper.emitted("select") !== undefined);
        expect(wrapper.emitted("select")).toEqual([["sign-out"]]);
    });

    it.each([["top-bar", "bottom"], ["sidebar", "top"]] as const)("放在 %s 时菜单向 %s 开", async (placement, side) => {
        const {trigger} = mountMenu({placement});
        await open(trigger);
        expect(document.body.querySelector('[role="menu"]')?.getAttribute("data-side")).toBe(side);
    });

    it("进行中时按钮停用", () => {
        expect(mountMenu({loading: true}).trigger.disabled).toBe(true);
    });
});
