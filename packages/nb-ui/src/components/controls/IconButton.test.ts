/** IconButton 的触控档与 as（IconButton.md 的“布局”“交互”）。外观在 Lab 里看。 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import IconButton from "./IconButton.vue";

describe("IconButton 的触控档", () => {
    it("touch 是定值 44×44，不取主题的控件高度", () => {
        const classes = mount(IconButton, {props: {size: "touch", title: "返回", iconClass: "i-lucide-arrow-left"}}).get("button").classes();
        expect(classes).toContain("h-[44px]");
        expect(classes).toContain("w-[44px]");
        expect(classes.some((name) => name.includes("--control-h"))).toBe(false);
    });
});

describe("IconButton 渲染成链接（as）", () => {
    it("缺省是 type=button 的按钮；as 为 a 时是带 href 与可访问名称的 <a>，不写 type", () => {
        const native = mount(IconButton, {props: {title: "书架"}}).get("button");
        expect(native.attributes("type")).toBe("button");

        const link = mount(IconButton, {props: {as: "a", title: "书架"}, attrs: {href: "/library"}});
        expect(link.element.tagName).toBe("A");
        expect(link.attributes("href")).toBe("/library");
        expect(link.attributes("type")).toBeUndefined();
        expect(link.attributes("aria-label")).toBe("书架");
    });

    it("禁用的链接：aria-disabled、移出 Tab 顺序、点击不触发", () => {
        let clicks = 0;
        const link = mount(IconButton, {props: {as: "a", title: "书架", disabled: true}, attrs: {href: "/library", onClick: () => { clicks += 1; }}});
        expect(link.attributes("aria-disabled")).toBe("true");
        expect(link.attributes("tabindex")).toBe("-1");
        expect(link.attributes("disabled")).toBeUndefined();
        const event = new MouseEvent("click", {bubbles: true, cancelable: true});
        link.element.dispatchEvent(event);
        expect(clicks).toBe(0);
        expect(event.defaultPrevented).toBe(true);
    });
});

describe("IconButton 刚挂上就被点（脚本、自动化测试）", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    // 停住时钟让点击与挂载落在同一毫秒：根上多挂一个监听时，Vue 会把调用方后挂的那个当成“事件发生时还没挂上”而忽略。
    it("与挂载同一毫秒的点击照样交给调用方", () => {
        vi.useFakeTimers({toFake: ["Date"]});
        let clicks = 0;
        const button = mount(IconButton, {props: {label: "刷新", iconClass: "i-lucide-refresh-cw"}, attrs: {onClick: () => { clicks += 1; }}});
        // 不用 `trigger`：test-utils 造的事件绕开了 Vue 的这道时间戳检查。
        (button.element as HTMLElement).click();
        expect(clicks).toBe(1);
    });

    it("可用的链接同样", () => {
        vi.useFakeTimers({toFake: ["Date"]});
        let clicks = 0;
        const link = mount(IconButton, {props: {as: "a", title: "刷新"}, attrs: {href: "#a", onClick: () => { clicks += 1; }}});
        (link.element as HTMLElement).click();
        expect(clicks).toBe(1);
    });
});
