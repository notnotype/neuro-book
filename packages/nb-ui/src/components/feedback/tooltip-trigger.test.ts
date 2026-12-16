/**
 * 浮层触发器里直接放 `Tooltip`（同名 `.md`）：`Popover`、`DropdownMenu` 交给触发器的点击、`aria-*` 与焦点归还都落在
 * `Tooltip` 包着的按钮上，调用方不用多包一层元素。浮层贴着按钮定位要真实布局，在 e2e/tooltip-trigger.spec.ts。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h} from "vue";

import DropdownMenu from "../popup/DropdownMenu.vue";
import Popover from "./Popover.vue";
import Tooltip from "./Tooltip.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const tipped = () => h(Tooltip, {text: "颜色"}, {default: () => h("button", {"type": "button", "data-tipped": ""}, "色")});
const button = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>("[data-tipped]")!;

/** 浮层内容经 reka 的传送与就位要走若干个微任务，个数随版本变；等到微任务队列清空，不数个数。 */
async function settle(): Promise<void> {
    await flushPromises();
}

function render(template: () => unknown): void {
    mounted.push(mount(defineComponent({setup: () => template as never}), {attachTo: document.body}));
}

describe("Popover 的触发器里放 Tooltip", () => {
    it("点按钮开合浮层，aria 属性在按钮上，Esc 后焦点回到按钮", async () => {
        render(() => h(Popover, {}, {trigger: tipped, default: () => h("input", {"data-inside": ""})}));
        await settle();
        expect(button().getAttribute("aria-haspopup")).toBe("dialog");
        expect(button().getAttribute("aria-expanded")).toBe("false");
        button().focus();
        button().click();
        await settle();
        const inside = document.querySelector<HTMLInputElement>("[data-inside]")!;
        expect(inside).not.toBeNull();
        expect(button().getAttribute("aria-expanded")).toBe("true");
        inside.focus();
        inside.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await vi.waitFor(() => expect(document.querySelector("[data-inside]")).toBeNull());
        await vi.waitFor(() => expect(document.activeElement).toBe(button()));
    });
});

describe("DropdownMenu 的触发器里放 Tooltip", () => {
    it("菜单禁用时按钮也禁用；没禁用时按钮自己的 disabled 照旧生效", async () => {
        render(() => h(DropdownMenu, {items: [{id: "copy", label: "复制"}], disabled: true}, {default: tipped}));
        await settle();
        expect(button().disabled).toBe(true);
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        document.body.innerHTML = "";
        render(() => h(DropdownMenu, {items: [{id: "copy", label: "复制"}]}, {default: () => h(Tooltip, {text: "颜色"}, {default: () => h("button", {"type": "button", "data-tipped": "", "disabled": true}, "色")})}));
        await settle();
        expect(button().disabled).toBe(true);
    });

    it("键盘打开菜单，选一项后焦点回到按钮", async () => {
        const picked: string[] = [];
        render(() => h(DropdownMenu, {items: [{id: "copy", label: "复制"}], onSelect: (id: string) => picked.push(id)}, {default: tipped}));
        await settle();
        expect(button().getAttribute("aria-haspopup")).toBe("menu");
        button().focus();
        button().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await vi.waitFor(() => expect(document.querySelector("[role='menuitem']")).not.toBeNull());
        expect(button().getAttribute("aria-expanded")).toBe("true");
        const item = document.querySelector<HTMLElement>("[role='menuitem']")!;
        item.focus();
        item.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await vi.waitFor(() => expect(document.querySelector("[role='menuitem']")).toBeNull());
        await vi.waitFor(() => expect(document.activeElement).toBe(button()));
    });
});

describe("单独使用的 Tooltip", () => {
    it("没有人传属性时按钮照常聚焦即显示提示", async () => {
        render(tipped);
        button().focus();
        button().dispatchEvent(new FocusEvent("focus"));
        await vi.waitFor(() => expect(document.querySelector("[role='tooltip']")).not.toBeNull());
    });
});
