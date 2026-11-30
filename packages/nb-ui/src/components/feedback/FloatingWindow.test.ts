/**
 * FloatingWindow 的位置（FloatingWindow.md 的“位置”）：开着时宿主改了数字尺寸，没拖过、没缩放过的窗口按新尺寸重新居中；
 * 用户缩放过的不动。happy-dom 没有布局：面板量不到实际尺寸，按宿主声明的数字尺寸算，容器是浏览器窗口（1024×768）。
 * 拖动与容器变化的真实布局在 Lab 的 e2e 里。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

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
