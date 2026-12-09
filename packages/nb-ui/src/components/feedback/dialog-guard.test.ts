/**
 * 两种框共有的防错行为（ModalDialog.md、FloatingWindow.md 与 ui-development-spec 的“同类零件的分工”）：
 * 有没保存的改动（`dirty`）时关闭先问一句；默认页脚不给名字就没有确认按钮；窗口只在焦点在里面时响应 Esc；
 * 宿主能把开着的窗口提到最上；框里有输入却没声明 `dirty` 时，开发构建给一次警告。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, ref} from "vue";

import ModalDialog from "./ModalDialog.vue";
import FloatingWindow from "./FloatingWindow.vue";
import {setDevWarningSink} from "../../dev-warn";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    setDevWarningSink(null);
    document.body.innerHTML = "";
});

function track<T extends {unmount(): void}>(wrapper: T): T {
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};

const buttonNamed = (name: string, root: ParentNode = document.body): HTMLButtonElement => {
    const found = [...root.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.getAttribute("aria-label") === name || button.textContent?.trim() === name);
    if (found === undefined) throw new Error(`没有名为 ${name} 的按钮`);
    return found;
};

const pressEscape = (target: Element): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
};

function clickOverlay(): void {
    const overlay = query("[data-dialog-overlay]");
    overlay.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
    overlay.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0}));
}

const discardConfirm = (): HTMLElement | null => document.body.querySelector<HTMLElement>("[role=alertdialog]");

type Kind = "modal" | "window";

/** 一个带输入框的框；按发出的先后记下关闭相关的事件。 */
function mountFrame(kind: Kind, props: Record<string, unknown> = {}) {
    const order: string[] = [];
    const component = kind === "modal" ? ModalDialog : FloatingWindow;
    const wrapper = track(mount(component, {
        props: {
            "open": true,
            "title": "改名",
            "closable": true,
            "showCancel": true,
            "confirmLabel": "存储",
            "teleportTarget": kind === "window" ? false : undefined,
            "initialFocus": "[data-frame-input]",
            "onRequest-close": (reason: string) => order.push(`request-close:${reason}`),
            "onUpdate:open": (value: boolean) => order.push(`update:open:${String(value)}`),
            ...props,
        },
        slots: {default: () => h("input", {"data-frame-input": ""})},
        attachTo: document.body,
    }));
    return {wrapper, order};
}

const WAYS: ReadonlyArray<{kind: Kind; reason: string; act: () => void}> = [
    {kind: "modal", reason: "escape", act: () => pressEscape(query("[data-frame-input]"))},
    {kind: "modal", reason: "outside", act: clickOverlay},
    {kind: "modal", reason: "close-button", act: () => buttonNamed("关闭").click()},
    {kind: "modal", reason: "cancel", act: () => buttonNamed("取消").click()},
    {kind: "window", reason: "escape", act: () => pressEscape(query("[data-frame-input]"))},
    {kind: "window", reason: "close-button", act: () => buttonNamed("关闭").click()},
    {kind: "window", reason: "cancel", act: () => buttonNamed("取消").click()},
];

describe("有没保存的改动（dirty）时关闭先问一句", () => {
    it.each(WAYS)("$kind 的 $reason：发 request-close，不关，弹出放弃确认", async ({kind, reason, act}) => {
        const {order} = mountFrame(kind, {dirty: true});
        await flushPromises();
        await vi.waitFor(() => expect(document.activeElement).toBe(query("[data-frame-input]")));
        act();
        await flushPromises();
        expect(order).toEqual([`request-close:${reason}`]);
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        expect(discardConfirm()?.textContent).toContain("放弃没保存的修改？");
    });

    it.each(["modal", "window"] as const)("%s：选“放弃”才关", async (kind) => {
        const {order} = mountFrame(kind, {dirty: true});
        await flushPromises();
        buttonNamed("取消").click();
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        buttonNamed("放弃", discardConfirm() ?? document.body).click();
        await flushPromises();
        expect(order).toEqual(["request-close:cancel", "update:open:false"]);
    });

    it.each(["modal", "window"] as const)("%s：选“继续编辑”不关，焦点回到原来的输入框", async (kind) => {
        const {order} = mountFrame(kind, {dirty: true});
        await flushPromises();
        const input = query<HTMLInputElement>("[data-frame-input]");
        await vi.waitFor(() => expect(document.activeElement).toBe(input));
        pressEscape(input);
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        buttonNamed("继续编辑", discardConfirm() ?? document.body).click();
        await vi.waitFor(() => expect(discardConfirm()).toBeNull());
        expect(order).toEqual(["request-close:escape"]);
        expect(document.body.querySelector("[data-dialog-surface]")).not.toBeNull();
        await vi.waitFor(() => expect(document.activeElement).toBe(input));
    });

    it.each(["modal", "window"] as const)("%s：closeOnRequest=false 时由宿主决定，不弹放弃确认", async (kind) => {
        const {order} = mountFrame(kind, {dirty: true, closeOnRequest: false});
        await flushPromises();
        buttonNamed("取消").click();
        await flushPromises();
        expect(order).toEqual(["request-close:cancel"]);
        expect(discardConfirm()).toBeNull();
    });

    it.each(["modal", "window"] as const)("%s：dirty=false 时照旧直接关", async (kind) => {
        const {order} = mountFrame(kind, {dirty: false});
        await flushPromises();
        buttonNamed("取消").click();
        expect(order).toEqual(["request-close:cancel", "update:open:false"]);
    });

    it.each(["modal", "window"] as const)("%s：宿主直接把 open 改成 false 时立刻关，不问", async (kind) => {
        const {wrapper} = mountFrame(kind, {dirty: true});
        await flushPromises();
        await wrapper.setProps({open: false});
        await vi.waitFor(() => expect(wrapper.emitted("closed")).toEqual([[]]));
        expect(discardConfirm()).toBeNull();
    });
});

describe("默认页脚", () => {
    it.each(["modal", "window"] as const)("%s：没给 confirmLabel 就没有确认按钮；什么都没给时不画页脚", async (kind) => {
        mountFrame(kind, {confirmLabel: undefined});
        await flushPromises();
        const footer = query(".nb-ui-dialog-footer");
        expect([...footer.querySelectorAll("button")].map((button) => button.textContent?.trim())).toEqual(["取消"]);

        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";
        mountFrame(kind, {confirmLabel: undefined, showCancel: false});
        await flushPromises();
        expect(document.body.querySelector(".nb-ui-dialog-footer")).toBeNull();
    });

    it.each(["modal", "window"] as const)("%s：给了 confirmLabel，确认按钮写这个名字", async (kind) => {
        const {wrapper} = mountFrame(kind, {confirmLabel: "存储"});
        await flushPromises();
        buttonNamed("存储").click();
        expect(wrapper.emitted("confirm")).toEqual([[]]);
    });
});

describe("窗口的 Esc 只在焦点在窗口里时生效", () => {
    it("焦点在页面别处时按 Esc，窗口不发关闭请求，也不拦下这次按键", async () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        const {order} = mountFrame("window");
        await flushPromises();
        outside.focus();
        const event = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
        outside.dispatchEvent(event);
        await flushPromises();
        expect(order).toEqual([]);
        expect(event.defaultPrevented).toBe(false);
    });

    it("两个窗口都开着：焦点在先开的那个里按 Esc，关的是它，后开的不动", async () => {
        const order: string[] = [];
        const windowWith = (title: string, marker: string) => h(FloatingWindow, {
            "open": true,
            title,
            "dirty": false,
            "teleportTarget": false,
            "onRequest-close": (reason: string) => order.push(`${title}:${reason}`),
        }, {default: () => h("input", {[marker]: ""})});
        const Host = defineComponent({setup: () => () => [windowWith("甲", "data-first-input"), windowWith("乙", "data-second-input")]});
        track(mount(Host, {attachTo: document.body}));
        await flushPromises();
        const first = query<HTMLInputElement>("[data-first-input]");
        first.focus();
        pressEscape(first);
        await flushPromises();
        expect(order).toEqual(["甲:escape"]);
    });

    it("焦点所在的元素被移走、落到 body 上时，Esc 归最后用过的窗口；指针按过页面别处之后不再归它", async () => {
        const shown = ref(true);
        const order: string[] = [];
        const outside = document.createElement("div");
        document.body.append(outside);
        const Host = defineComponent({
            setup: () => () => h(FloatingWindow, {
                "open": true,
                "title": "排序",
                "dirty": false,
                "teleportTarget": false,
                "onRequest-close": (reason: string) => order.push(reason),
            }, {default: () => (shown.value ? h("button", {"data-moving": ""}, "上移") : h("span", "空"))}),
        });
        track(mount(Host, {attachTo: document.body}));
        await flushPromises();
        query<HTMLButtonElement>("[data-moving]").focus();
        shown.value = false;
        await flushPromises();
        expect(document.activeElement).toBe(document.body);
        pressEscape(document.body);
        await flushPromises();
        expect(order).toEqual(["escape"]);

        outside.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
        const event = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
        document.body.dispatchEvent(event);
        await flushPromises();
        expect(order).toEqual(["escape"]);
        expect(event.defaultPrevented).toBe(false);
    });
});

describe("宿主把开着的窗口提到最上", () => {
    it("raise 之后它的层级高于后开的窗口", async () => {
        const first = ref<InstanceType<typeof FloatingWindow> | null>(null);
        const Host = defineComponent({
            setup: () => () => [
                h(FloatingWindow, {ref: first, "open": true, "title": "甲", "teleportTarget": false, "data-first": ""}),
                h(FloatingWindow, {"open": true, "title": "乙", "teleportTarget": false, "data-second": ""}),
            ],
        });
        track(mount(Host, {attachTo: document.body}));
        await flushPromises();
        const zOf = (selector: string): number => Number(query<HTMLElement>(selector).style.zIndex);
        expect(zOf("[data-first]")).toBeLessThan(zOf("[data-second]"));
        first.value?.raise();
        await flushPromises();
        expect(zOf("[data-first]")).toBeGreaterThan(zOf("[data-second]"));
    });
});

describe("宿主换对象之前先问一句（confirmDiscard）", () => {
    /** 一个可以拿到实例的窗口：`confirmDiscard` 是外露的方法。换 `subject` 等于宿主换了要编辑的对象（输入框重建）。 */
    function mountWindow(dirty: boolean, busy = false) {
        const frame = ref<InstanceType<typeof FloatingWindow> | null>(null);
        const order: string[] = [];
        const open = ref(true);
        const subject = ref("甲");
        const Host = defineComponent({
            setup: () => () => h(FloatingWindow, {
                "ref": frame,
                "open": open.value,
                "title": "改名",
                "dirty": dirty,
                "busy": busy,
                "teleportTarget": false,
                "onUpdate:open": (value: boolean) => order.push(`update:open:${String(value)}`),
            }, {default: () => h("input", {"key": subject.value, "data-frame-input": ""})}),
        });
        track(mount(Host, {attachTo: document.body}));
        return {frame, order, open, subject};
    }

    it("没有改动时直接答“可以换”，不弹确认", async () => {
        const {frame, order} = mountWindow(false);
        await flushPromises();
        await expect(frame.value?.confirmDiscard()).resolves.toBe(true);
        expect(discardConfirm()).toBeNull();
        expect(order).toEqual([]);
    });

    it("有改动时弹放弃确认：选“放弃”答“可以换”，窗口不关；宿主换了内容后焦点回到窗口里", async () => {
        const {frame, order, subject} = mountWindow(true);
        await flushPromises();
        query<HTMLInputElement>("[data-frame-input]").focus();
        const answer = frame.value?.confirmDiscard();
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        buttonNamed("放弃", discardConfirm() ?? document.body).click();
        await expect(answer).resolves.toBe(true);
        subject.value = "乙";
        expect(order).toEqual([]);
        const panel = query<HTMLElement>("[data-dialog-surface][data-dialog-window]");
        await vi.waitFor(() => expect(discardConfirm()).toBeNull());
        await vi.waitFor(() => expect(panel.contains(document.activeElement)).toBe(true));
    });

    it.each([true, false])("进行中（busy）答“不换”，不弹确认（有改动：%s）", async (dirty) => {
        const {frame, order} = mountWindow(dirty, true);
        await flushPromises();
        await expect(frame.value?.confirmDiscard()).resolves.toBe(false);
        expect(discardConfirm()).toBeNull();
        expect(order).toEqual([]);
    });

    it("选“继续编辑”答“不换”；问着的时候宿主关了窗口也答“不换”", async () => {
        const {frame, order, open} = mountWindow(true);
        await flushPromises();
        const kept = frame.value?.confirmDiscard();
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        buttonNamed("继续编辑", discardConfirm() ?? document.body).click();
        await expect(kept).resolves.toBe(false);
        expect(order).toEqual([]);
        await vi.waitFor(() => expect(discardConfirm()).toBeNull());

        const dropped = frame.value?.confirmDiscard();
        await vi.waitFor(() => expect(discardConfirm()).not.toBeNull());
        open.value = false;
        await expect(dropped).resolves.toBe(false);
    });
});

describe("框里有输入却没声明 dirty", () => {
    it.each(["modal", "window"] as const)("%s：开发构建警告一次；显式传 false 不警告", async (kind) => {
        const warnings: string[] = [];
        setDevWarningSink((message) => warnings.push(message));
        mountFrame(kind, {dirty: undefined});
        await flushPromises();
        await vi.waitFor(() => expect(warnings).toHaveLength(1));
        expect(warnings[0]).toContain("dirty");

        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";
        warnings.length = 0;
        mountFrame(kind, {dirty: false});
        await flushPromises();
        mountFrame(kind === "modal" ? "window" : "modal", {dirty: false});
        await flushPromises();
        expect(warnings).toEqual([]);
    });
});
