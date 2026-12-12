/**
 * AlertDialog（同名 .md）：收不回的操作前的确认。角色、焦点、事件先后与点遮罩不关是调用方依赖的合同；
 * 给了 `run` 时在框里等结果，失败留着并把原因写在正文里，进行中关掉或卸载时结果作废；`alternateLabel` 是第三个出口。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, ref} from "vue";

import AlertDialog from "./AlertDialog.vue";
import ModalDialog from "./ModalDialog.vue";
import {setErrorReportSink} from "../../report-error";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    setErrorReportSink(null);
    document.body.innerHTML = "";
});

const dialog = (): HTMLElement | null => document.body.querySelector<HTMLElement>("[role=alertdialog]");

const buttonNamed = (name: string): HTMLButtonElement => {
    const found = [...document.body.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((button) => button.textContent?.trim() === name);
    if (found === undefined) throw new Error(`没有名为 ${name} 的按钮`);
    return found;
};

const pressEscape = (): void => {
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
};

/** 遮罩上的一次完整点击：按下、松开、click。 */
function clickOverlay(): void {
    const overlay = document.body.querySelector(".nb-ui-overlay");
    if (overlay === null) throw new Error("没有遮罩");
    overlay.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
    overlay.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0}));
    overlay.dispatchEvent(new MouseEvent("click", {bubbles: true, button: 0}));
}

/** 一个受控的宿主：按发出的先后记下事件，`open` 跟着 `update:open` 走。 */
function mountAlert(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
    const order: string[] = [];
    const open = ref(true);
    const Host = defineComponent({
        setup: () => () => h(AlertDialog, {
            "open": open.value,
            "title": "删除「第十七章 雪线」？",
            "description": "文件会移到系统回收站。",
            "confirmLabel": "删除",
            "cancelLabel": "取消",
            "onUpdate:open": (value: boolean) => {
                order.push(`update:open:${String(value)}`);
                open.value = value;
            },
            "onConfirm": () => order.push("confirm"),
            "onCancel": () => order.push("cancel"),
            "onAlternate": () => order.push("alternate"),
            "onClosed": () => order.push("closed"),
            ...props,
        }, slots),
    });
    const wrapper = mount(Host, {attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, order, open};
}

/** 一个由测试决定何时完成的 `run`。 */
function deferredRun() {
    const calls: Array<(value: string | null) => void> = [];
    const rejects: Array<(error: unknown) => void> = [];
    const run = () => new Promise<string | null>((resolve, reject) => {
        calls.push(resolve);
        rejects.push(reject);
    });
    return {run, calls, rejects};
}

describe("角色、焦点与关闭", () => {
    it("是 alertdialog，标题是它的名字、说明是它的描述", async () => {
        mountAlert();
        await flushPromises();
        const panel = dialog();
        expect(panel).not.toBeNull();
        const labelledBy = panel?.getAttribute("aria-labelledby") ?? "";
        expect(document.getElementById(labelledBy)?.textContent?.trim()).toBe("删除「第十七章 雪线」？");
        const describedBy = panel?.getAttribute("aria-describedby") ?? "";
        expect(document.getElementById(describedBy)?.textContent?.trim()).toBe("文件会移到系统回收站。");
    });

    it("打开时焦点在取消上，即使说明里有更靠前的链接", async () => {
        mountAlert({description: undefined}, {description: () => h("p", ["详见", h("a", {href: "#trash"}, "回收站设置")])});
        await flushPromises();
        await vi.waitFor(() => expect(document.activeElement).toBe(buttonNamed("取消")));
    });

    it("点确认：先关，再发 confirm", async () => {
        const {order} = mountAlert();
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        expect(order.slice(0, 2)).toEqual(["update:open:false", "confirm"]);
        await vi.waitFor(() => expect(order).toEqual(["update:open:false", "confirm", "closed"]));
        expect(dialog()).toBeNull();
    });

    it("点取消：先关，再发 cancel", async () => {
        const {order} = mountAlert();
        await flushPromises();
        buttonNamed("取消").click();
        await flushPromises();
        expect(order.slice(0, 2)).toEqual(["update:open:false", "cancel"]);
    });

    it("按 Esc 等于取消：先关，再发 cancel", async () => {
        const {order} = mountAlert();
        await flushPromises();
        await vi.waitFor(() => expect(document.activeElement).toBe(buttonNamed("取消")));
        pressEscape();
        await flushPromises();
        expect(order.slice(0, 2)).toEqual(["update:open:false", "cancel"]);
    });

    it("关完发一次 closed，这时焦点已回到打开之前的元素", async () => {
        const opener = document.createElement("button");
        document.body.append(opener);
        opener.focus();
        const {order} = mountAlert();
        await flushPromises();
        await vi.waitFor(() => expect(document.activeElement).toBe(buttonNamed("取消")));
        buttonNamed("取消").click();
        await vi.waitFor(() => expect(order).toContain("closed"));
        expect(order.filter((event) => event === "closed")).toHaveLength(1);
        expect(dialog()).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it("点遮罩不关", async () => {
        const {order} = mountAlert();
        await flushPromises();
        clickOverlay();
        await flushPromises();
        expect(order).toEqual([]);
        expect(dialog()).not.toBeNull();
    });

    it("#description 插槽可以放几段内容", async () => {
        mountAlert({description: undefined}, {description: () => [h("p", "第一段"), h("p", "第二段")]});
        await flushPromises();
        const describedBy = dialog()?.getAttribute("aria-describedby") ?? "";
        expect(document.getElementById(describedBy)?.querySelectorAll("p")).toHaveLength(2);
    });
});

describe("宽度档", () => {
    // 面板的宽写成 `min(480px, calc(100cqw - 32px))`，DOM 测试环境解析不了，框宽由 dialog-surfaces 的 e2e 量；
    // 这里测宽档下页脚仍按“平分整行”排：没有靠右排列时才有的常驻状态行，按钮行可折行铺满。
    const footer = (): HTMLElement => {
        const found = document.body.querySelector<HTMLElement>("[role=alertdialog] footer");
        if (found === null) throw new Error("没有页脚");
        return found;
    };

    it.each([["default"], ["wide"]] as const)("%s 档：按钮平分整行，没有常驻状态行", async (size) => {
        mountAlert({size});
        await flushPromises();
        expect(footer().classList.contains("flex-wrap")).toBe(true);
        expect(footer().classList.contains("justify-end")).toBe(false);
        expect(document.body.querySelector("[role=alertdialog] .nb-dialog__status")).toBeNull();
    });

    it("wide 档交给 ModalDialog 480px 的宽，默认档不指定宽度", async () => {
        const narrow = mountAlert();
        await flushPromises();
        expect(narrow.wrapper.findComponent(ModalDialog).props("width")).toBeUndefined();
        mounted.splice(0).forEach((entry) => entry.unmount());
        document.body.innerHTML = "";
        const wide = mountAlert({size: "wide"});
        await flushPromises();
        expect(wide.wrapper.findComponent(ModalDialog).props("width")).toBe(480);
    });
});

describe("第三个出口", () => {
    it("alternateLabel 画第三颗按钮，点了先关再发 alternate", async () => {
        const {order} = mountAlert({alternateLabel: "另存一份"});
        await flushPromises();
        buttonNamed("另存一份").click();
        await flushPromises();
        expect(order.slice(0, 2)).toEqual(["update:open:false", "alternate"]);
    });
});

describe("给了 run：在框里等结果", () => {
    it("进行中两颗按钮停用、Esc 与再点确认都不生效；返回 null 才关，不发 confirm", async () => {
        const {run, calls} = deferredRun();
        const {order} = mountAlert({run});
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        expect(calls).toHaveLength(1);
        expect(buttonNamed("删除").disabled).toBe(true);
        expect(buttonNamed("取消").disabled).toBe(true);
        buttonNamed("删除").click();
        pressEscape();
        await flushPromises();
        expect(calls).toHaveLength(1);
        expect(order).toEqual([]);

        calls[0]?.(null);
        await flushPromises();
        expect(order[0]).toBe("update:open:false");
        await vi.waitFor(() => expect(order).toEqual(["update:open:false", "closed"]));
    });

    it("返回字符串：留着，原因写在正文里；再试一次时先清掉", async () => {
        const {run, calls} = deferredRun();
        const {order} = mountAlert({run});
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        calls[0]?.("回收站满了，先清空再删。");
        await flushPromises();
        expect(order).toEqual([]);
        const failure = dialog()?.querySelector("[data-dialog-body] [role=alert]");
        expect(failure?.textContent?.trim()).toBe("回收站满了，先清空再删。");
        expect(buttonNamed("删除").disabled).toBe(false);

        buttonNamed("删除").click();
        await flushPromises();
        expect(dialog()?.querySelector("[role=alert]")).toBeNull();
        calls[1]?.(null);
        await flushPromises();
        expect(order[0]).toBe("update:open:false");
    });

    it("reject：写通用的失败文字，错误交给错误出口，不吞掉", async () => {
        const reported: unknown[] = [];
        setErrorReportSink((error) => reported.push(error));
        const {run, rejects} = deferredRun();
        const {order} = mountAlert({run});
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        const error = new Error("EACCES");
        rejects[0]?.(error);
        await flushPromises();
        expect(order).toEqual([]);
        expect(reported).toEqual([error]);
        expect(dialog()?.querySelector("[role=alert]")?.textContent?.trim()).toBe("没有完成，可以再试一次。");
        expect(buttonNamed("删除").disabled).toBe(false);
    });

    it("进行中宿主关掉它：这次的结果作废，重开时干干净净，晚到的结果不碰新的这次", async () => {
        const reported: unknown[] = [];
        setErrorReportSink((error) => reported.push(error));
        const {run, calls, rejects} = deferredRun();
        const {order, open} = mountAlert({run});
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        open.value = false;
        await vi.waitFor(() => expect(order).toEqual(["closed"]));

        open.value = true;
        await flushPromises();
        await vi.waitFor(() => expect(dialog()).not.toBeNull());
        expect(dialog()?.querySelector("[role=alert]")).toBeNull();
        expect(buttonNamed("删除").disabled).toBe(false);

        // 上一次打开时的 run 现在才完成：既不关掉新的这次，也不把失败写上去
        calls[0]?.(null);
        await flushPromises();
        expect(order).toEqual(["closed"]);
        expect(dialog()).not.toBeNull();

        buttonNamed("删除").click();
        await flushPromises();
        open.value = false;
        await vi.waitFor(() => expect(order).toEqual(["closed", "closed"]));
        open.value = true;
        await vi.waitFor(() => expect(dialog()).not.toBeNull());
        const late = new Error("晚到的失败");
        rejects[1]?.(late);
        await flushPromises();
        expect(dialog()?.querySelector("[role=alert]")).toBeNull();
        // 作废的只是界面上的结果，错误照样上报
        expect(reported).toEqual([late]);
        expect(buttonNamed("删除").disabled).toBe(false);
    });

    it("进行中卸载：晚到的结果不再发事件", async () => {
        const {run, calls} = deferredRun();
        const {wrapper, order} = mountAlert({run});
        await flushPromises();
        buttonNamed("删除").click();
        await flushPromises();
        wrapper.unmount();
        mounted.splice(0);
        calls[0]?.(null);
        await flushPromises();
        expect(order).toEqual([]);
    });
});
