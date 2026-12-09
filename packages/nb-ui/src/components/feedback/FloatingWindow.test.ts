/**
 * FloatingWindow 的位置（FloatingWindow.md 的“位置”）：开着时宿主改了数字尺寸，没拖过、没缩放过的窗口按新尺寸重新居中；
 * 用户缩放过的不动。happy-dom 没有布局：面板量不到实际尺寸，按宿主声明的数字尺寸算，容器是浏览器窗口（1024×768）。
 * 拖动与容器变化的真实布局在 Lab 的 e2e 里。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h, nextTick} from "vue";

import FloatingWindow from "./FloatingWindow.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function surface(): HTMLElement {
    const found = document.body.querySelector<HTMLElement>("[data-dialog-surface]");
    if (found === null) throw new Error("没有面板");
    return found;
}

const position = (): {left: string; top: string} => ({left: surface().style.left, top: surface().style.top});

async function mountWindow(width: number, height: number) {
    const wrapper = mount(FloatingWindow, {
        props: {open: true, title: "窗口", resizable: true, teleportTarget: false, width, height, minWidth: 200, minHeight: 200},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    await flushPromises();
    await nextTick();
    return wrapper;
}

describe("FloatingWindow 的位置：宿主改尺寸", () => {
    it("没拖过、没缩放过：按新尺寸重新居中", async () => {
        const wrapper = await mountWindow(400, 300);
        expect(position()).toEqual({left: "312px", top: "234px"});

        await wrapper.setProps({width: 600, height: 500});
        await nextTick();
        expect(position()).toEqual({left: "212px", top: "134px"});
    });

    it("用户缩放过：宿主改尺寸时位置不动", async () => {
        const wrapper = await mountWindow(400, 300);
        const handle = document.body.querySelector<HTMLElement>("[data-dialog-resize='right']");
        if (handle === null) throw new Error("没有右边的缩放手柄");
        handle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true, cancelable: true}));
        expect(wrapper.emitted("update:width")).toEqual([[410]]);

        await wrapper.setProps({width: 410});
        await nextTick();
        expect(position()).toEqual({left: "312px", top: "234px"});
    });
});

describe("FloatingWindow 的页脚：状态动作与左缘插槽", () => {
    it("status 与 statusAction 经外框画出来、点击发 status-action；footer-leading 插槽原样放进页脚", async () => {
        const wrapper = mount(FloatingWindow, {
            props: {open: true, title: "反馈", teleportTarget: false, width: 560, confirmLabel: "发送", status: "正在发送的已满 20 条", statusAction: "查看正在发送"},
            slots: {"footer-leading": () => h("button", {"data-prev": ""}, "上一步")},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();
        const footer = document.body.querySelector(".nb-ui-dialog-footer")!;
        expect(footer.querySelector("[data-prev]")).not.toBeNull();
        expect(footer.querySelector("[data-dialog-status]")?.textContent).toContain("正在发送的已满 20 条");
        footer.querySelector<HTMLButtonElement>("[data-dialog-status-action]")!.click();
        expect(wrapper.emitted("status-action")).toHaveLength(1);
    });
});
