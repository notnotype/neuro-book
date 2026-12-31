/**
 * Button 的缺省变体与触控档（Button.md 的“交互”“布局”）：不写 variant 是次按钮，主按钮要写明。外观在 Lab 里看，这里只比缺省与两种写明的
 * 是否同一套类，不断言具体色值。
 */

import {mount} from "@vue/test-utils";
import {defineComponent, h} from "vue";
import {afterEach, describe, expect, it, vi} from "vitest";

import Button from "./Button.vue";

const surface = (variant?: "primary" | "secondary") => mount(Button, {props: variant === undefined ? {} : {variant}, slots: {default: "保存草稿"}}).get("button").classes();

describe("Button 的缺省变体", () => {
    it("不写 variant 时与写明 secondary 一样", () => {
        expect(surface()).toEqual(surface("secondary"));
        expect(surface()).not.toEqual(surface("primary"));
    });
});

describe("Button 的触控档", () => {
    it("touch 是定值 44px 高，不取主题的控件高度", () => {
        const classes = mount(Button, {props: {size: "touch"}, slots: {default: "开始阅读"}}).get("button").classes();
        expect(classes).toContain("h-[44px]");
        expect(classes.some((name) => name.includes("--control-h"))).toBe(false);
        expect(mount(Button, {props: {size: "lg"}}).get("button").classes()).not.toContain("h-[44px]");
    });
});

describe("Button 的 danger-ghost 变体", () => {
    it("透明底，与 ghost、danger 的外观都不同；禁用时悬停不铺底", () => {
        const classes = (variant: "ghost" | "danger" | "danger-ghost") => mount(Button, {props: {variant}, slots: {default: "删除"}}).get("button").classes();
        expect(classes("danger-ghost")).toContain("bg-transparent");
        expect(classes("danger-ghost")).toContain("disabled:hover:bg-transparent");
        expect(classes("danger-ghost")).not.toEqual(classes("ghost"));
        expect(classes("danger-ghost")).not.toEqual(classes("danger"));
    });
});

describe("Button 的 paper 变体", () => {
    const classes = (props: Record<string, unknown>) => mount(Button, {props: {variant: "paper", ...props}, slots: {default: "上传封面…"}}).get("button").classes();

    it("纸面底、有描边，不是次按钮的灰底；禁用时悬停不变底色", () => {
        expect(classes({})).toContain("bg-[var(--bg-panel)]");
        expect(classes({})).not.toContain("border-transparent");
        expect(classes({})).toContain("disabled:hover:bg-[var(--bg-panel)]");
    });

    it("小号的圆角取中号那一档，别的尺寸照各自的档", () => {
        const radius = (size: string) => classes({size}).filter((name) => name.startsWith("rounded-"));
        expect(radius("sm")).toEqual(["rounded-[var(--radius-button-md)]"]);
        expect(radius("xs")).toEqual(["rounded-[var(--radius-button-sm)]"]);
        expect(radius("lg")).toEqual(["rounded-[var(--radius-button-lg)]"]);
    });
});

describe("Button 禁用的主按钮与危险按钮", () => {
    const classes = (props: Record<string, unknown>) => mount(Button, {props, slots: {default: "保存"}}).classes();
    const usesAccent = (names: string[]) => names.some((name) => name.includes("--accent-main") || name.includes("--status-danger"));

    it.each([["primary"], ["danger"]] as const)("%s 禁用后不再带强调色或危险色，也没有悬停变化；启用时有", (variant) => {
        expect(usesAccent(classes({variant}))).toBe(true);
        const disabled = classes({variant, disabled: true});
        expect(usesAccent(disabled)).toBe(false);
        expect(disabled).toContain("bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)]");
        expect(disabled.some((name) => name.startsWith("hover:"))).toBe(false);
        expect(usesAccent(classes({variant, disabled: true, as: "a"}))).toBe(false);
    });

    it.each([["primary"], ["danger"]] as const)("%s 加载中保持原色（含同时写了 disabled），看得出是哪一颗在进行", (variant) => {
        expect(usesAccent(classes({variant, loading: true}))).toBe(true);
        expect(usesAccent(classes({variant, loading: true, disabled: true}))).toBe(true);
    });

    it("禁用的次按钮、加载中的主按钮与危险按钮悬停不变底色", () => {
        expect(classes({variant: "secondary", disabled: true})).toContain("disabled:hover:bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)]");
        expect(classes({variant: "primary", loading: true})).toContain("disabled:hover:bg-[var(--accent-main)]");
        expect(classes({variant: "danger", loading: true})).toContain("disabled:hover:bg-[var(--status-danger)]");
    });
});

describe("Button 渲染成链接（as）", () => {
    it("缺省是 button 且写 type；as 为 a 时是带 href 的 <a>，不写 type 与 disabled", () => {
        const native = mount(Button, {slots: {default: "保存"}}).get("button");
        expect(native.attributes("type")).toBe("button");

        const link = mount(Button, {props: {as: "a"}, attrs: {href: "/works/1"}, slots: {default: "开始阅读"}});
        expect(link.element.tagName).toBe("A");
        expect(link.attributes("href")).toBe("/works/1");
        expect(link.attributes("type")).toBeUndefined();
        expect(link.attributes("disabled")).toBeUndefined();
        expect(link.attributes("aria-disabled")).toBeUndefined();
        expect(link.text()).toBe("开始阅读");
    });

    it("可用的链接响应点击", async () => {
        let clicks = 0;
        const link = mount(Button, {props: {as: "a"}, attrs: {href: "#a", onClick: () => { clicks += 1; }}});
        await link.trigger("click");
        expect(clicks).toBe(1);
    });

    it.each([["disabled"], ["loading"]] as const)("%s 的链接：aria-disabled、移出 Tab 顺序、点击不触发", async (flag) => {
        let clicks = 0;
        const link = mount(Button, {props: {as: "a", [flag]: true}, attrs: {href: "#a", onClick: () => { clicks += 1; }}});
        expect(link.attributes("aria-disabled")).toBe("true");
        expect(link.attributes("tabindex")).toBe("-1");
        expect(link.attributes("disabled")).toBeUndefined();
        const event = new MouseEvent("click", {bubbles: true, cancelable: true});
        link.element.dispatchEvent(event);
        expect(clicks).toBe(0);
        expect(event.defaultPrevented).toBe(true);
    });

    it("as 是组件时属性与监听都落到它渲染的 <a> 上，禁用时它自己的导航监听也不执行", async () => {
        // 模仿 RouterLink：根是 <a>，自己的导航监听挂在同一个元素上，`to` 是它的 prop。
        let navigations = 0;
        const LinkLike = defineComponent({
            props: {to: {type: String, required: true}},
            setup(props, {slots}) {
                return () => h("a", {href: props.to, onClick: () => { navigations += 1; }}, slots.default?.());
            },
        });
        const enabled = mount(Button, {props: {as: LinkLike}, attrs: {to: "/me"}, slots: {default: "我的"}});
        expect(enabled.attributes("href")).toBe("/me");
        await enabled.trigger("click");
        expect(navigations).toBe(1);

        const disabled = mount(Button, {props: {as: LinkLike, disabled: true}, attrs: {to: "/me"}, slots: {default: "我的"}});
        expect(disabled.attributes("aria-disabled")).toBe("true");
        await disabled.trigger("click");
        expect(navigations).toBe(1);
    });
});

describe("Button 刚挂上就被点（脚本、自动化测试）", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    // 停住时钟让点击与挂载落在同一毫秒：根上多挂一个监听时，Vue 会把调用方后挂的那个当成“事件发生时还没挂上”而忽略。
    it("与挂载同一毫秒的点击照样交给调用方", () => {
        vi.useFakeTimers({toFake: ["Date"]});
        let clicks = 0;
        const button = mount(Button, {attrs: {onClick: () => { clicks += 1; }}});
        // 不用 `trigger`：test-utils 造的事件绕开了 Vue 的这道时间戳检查。
        (button.element as HTMLElement).click();
        expect(clicks).toBe(1);
    });

    it("可用的链接同样", () => {
        vi.useFakeTimers({toFake: ["Date"]});
        let clicks = 0;
        const link = mount(Button, {props: {as: "a"}, attrs: {href: "#a", onClick: () => { clicks += 1; }}});
        (link.element as HTMLElement).click();
        expect(clicks).toBe(1);
    });
});

describe("Button 的按键提示", () => {
    it("kbd 画成跟着按钮字色的键帽，放进 aria-hidden，按钮的可访问名仍是文字", () => {
        const wrapper = mount(Button, {props: {variant: "primary", kbd: "↵"}, slots: {default: "合成"}});
        const hint = wrapper.get("[data-button-kbd]");
        expect(hint.attributes("aria-hidden")).toBe("true");
        const key = hint.get("kbd");
        expect(key.text()).toBe("↵");
        // 跟字色的键帽（`.nb-ui-kbd--inherit`：字色的淡底、无描边无阴影），不是一块亮白。
        expect(key.classes()).toEqual(expect.arrayContaining(["nb-ui-kbd", "nb-ui-kbd--inherit"]));
        expect(wrapper.attributes("aria-label")).toBeUndefined();
    });

    it("没给 kbd 时不画", () => {
        const wrapper = mount(Button, {slots: {default: "合成"}});
        expect(wrapper.find("[data-button-kbd]").exists()).toBe(false);
    });
});
