/** Popover（同名 .md）锚在外部元素上：开关只看 `open`；Escape 或调用方关掉后焦点回到锚点（没给锚点时回到触发器）；在锚点上按下不算点外面；`label` 是对话框的可读名字。 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, ref, shallowRef} from "vue";

import Popover from "./Popover.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

/** 像调用方那样：自己渲染锚点按钮、自己持有 `open`，点锚点切换。 */
function mountAnchored() {
    const open = ref(false);
    const anchor = shallowRef<HTMLElement | null>(null);
    const Host = defineComponent({
        setup() {
            return () => [
                h("button", {ref: anchor, id: "own-id", type: "button", "data-anchor": "", onClick: () => (open.value = !open.value)}, "第三章节奏调整"),
                h(Popover, {open: open.value, anchor: anchor.value, label: "节奏的说明", "onUpdate:open": (value: boolean) => (open.value = value)}, {default: () => h("input", {"data-inside": ""})}),
            ];
        },
    });
    const wrapper = mount(Host, {attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, open, anchor: () => document.querySelector<HTMLButtonElement>("[data-anchor]")!};
}

/** 浮层内容经 reka 的传送与就位要走若干个微任务，个数随版本变；等到微任务队列清空，不数个数。 */
async function settle(): Promise<void> {
    await flushPromises();
}

describe("Popover 锚在外部元素上", () => {
    it("开关只由 open 决定，不改写锚点的 id 与属性", async () => {
        const {open, anchor} = mountAnchored();
        await settle();
        expect(document.querySelector("[data-inside]")).toBeNull();
        open.value = true;
        await settle();
        expect(document.querySelector("[data-inside]")).not.toBeNull();
        expect(anchor().id).toBe("own-id");
        expect(anchor().hasAttribute("aria-haspopup")).toBe(false);
        // 可读名字写在对话框自己身上。
        expect(document.querySelector("[role='dialog']")?.getAttribute("aria-label")).toBe("节奏的说明");
    });

    it("Escape 关掉后焦点回到锚点", async () => {
        const {open, anchor} = mountAnchored();
        open.value = true;
        await settle();
        const inside = document.querySelector<HTMLInputElement>("[data-inside]")!;
        inside.focus();
        inside.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await settle();
        expect(open.value).toBe(false);
        await vi.waitFor(() => expect(document.activeElement).toBe(anchor()));
    });

    it("焦点被外面拿走、调用方没让它关，之后按 Escape 关掉，焦点仍回到锚点", async () => {
        // 从浮层里开一个菜单：菜单拿走焦点算点外面，调用方在菜单开着时不关浮层。
        const open = ref(true);
        const keep = ref(true);
        const anchor = shallowRef<HTMLElement | null>(null);
        let refused = 0;
        const Host = defineComponent({
            setup: () => () => [
                h("button", {"ref": anchor, "type": "button", "data-anchor": ""}, "更多"),
                h("button", {"type": "button", "data-outside": ""}, "菜单项"),
                h(Popover, {"open": open.value, "anchor": anchor.value, "label": "更多视图", "onUpdate:open": (value: boolean) => {
                    if (!value && keep.value) refused += 1;
                    else open.value = value;
                }}, {default: () => h("input", {"data-inside": ""})}),
            ],
        });
        mounted.push(mount(Host, {attachTo: document.body}));
        await settle();
        const inside = document.querySelector<HTMLInputElement>("[data-inside]")!;
        inside.focus();
        document.querySelector<HTMLElement>("[data-outside]")!.focus();
        await vi.waitFor(() => expect(refused).toBeGreaterThan(0));
        keep.value = false;
        inside.focus();
        inside.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-anchor]")));
        expect(open.value).toBe(false);
    });

    it("焦点被外面拿走、调用方没让它关，之后点击浮层内行项由调用方改 open 关掉，焦点仍回到锚点", async () => {
        const open = ref(true);
        const keep = ref(true);
        const anchor = shallowRef<HTMLElement | null>(null);
        let refused = 0;
        const Host = defineComponent({
            setup: () => () => [
                h("button", {"ref": anchor, "type": "button", "data-anchor": ""}, "更多"),
                h("button", {"type": "button", "data-outside": ""}, "子菜单项"),
                h(Popover, {"open": open.value, "anchor": anchor.value, "label": "更多视图", "onUpdate:open": (value: boolean) => {
                    if (!value && keep.value) refused += 1;
                    else open.value = value;
                }}, {default: () => h("button", {"type": "button", "data-pick": "", "onClick": () => (open.value = false)}, "选这一项")}),
            ],
        });
        mounted.push(mount(Host, {attachTo: document.body}));
        await settle();
        const pick = document.querySelector<HTMLButtonElement>("[data-pick]")!;
        pick.focus();
        document.querySelector<HTMLElement>("[data-outside]")!.focus();
        await vi.waitFor(() => expect(refused).toBeGreaterThan(0));
        keep.value = false;
        pick.focus();
        pick.click();
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-anchor]")));
        expect(open.value).toBe(false);
    });

    it("调用方改 open 关掉（例如浮层里提交之后）焦点也回到锚点", async () => {
        const {open, anchor} = mountAnchored();
        open.value = true;
        await settle();
        document.querySelector<HTMLInputElement>("[data-inside]")!.focus();
        open.value = false;
        await vi.waitFor(() => expect(document.activeElement).toBe(anchor()));
    });

    it("调用方关掉时把 anchor 一起清空，焦点仍回到打开时的锚点", async () => {
        // 调用方常这样写：记下点的是哪个按钮，有就开、清空就关（w00039 t54 草稿的“加前因”）。
        const button = shallowRef<HTMLElement | null>(null);
        const openedFrom = shallowRef<HTMLElement | null>(null);
        const Host = defineComponent({
            setup: () => () => [
                h("button", {"ref": button, "type": "button", "data-anchor": "", "onClick": () => (openedFrom.value = button.value)}, "加前因"),
                h(Popover, {"open": openedFrom.value !== null, "anchor": openedFrom.value, "label": "加前因", "onUpdate:open": (value: boolean) => {
                    if (!value) openedFrom.value = null;
                }}, {default: () => h("input", {"data-inside": ""})}),
            ],
        });
        mounted.push(mount(Host, {attachTo: document.body}));
        await settle();
        document.querySelector<HTMLButtonElement>("[data-anchor]")!.click();
        await settle();
        document.querySelector<HTMLInputElement>("[data-inside]")!.focus();
        openedFrom.value = null;
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-anchor]")));
    });

    it("没给锚点时回到触发器", async () => {
        const open = ref(false);
        const Host = defineComponent({
            setup: () => () => h(Popover, {"open": open.value, "label": "添加", "onUpdate:open": (value: boolean) => (open.value = value)}, {
                trigger: () => h("button", {"type": "button", "data-trigger": ""}, "添加"),
                default: () => h("input", {"data-inside": ""}),
            }),
        });
        mounted.push(mount(Host, {attachTo: document.body}));
        open.value = true;
        await settle();
        document.querySelector<HTMLInputElement>("[data-inside]")!.focus();
        open.value = false;
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-trigger]")));
    });

    it("在锚点上按下不关闭，锚点自己的点击照常切换", async () => {
        const {open, anchor} = mountAnchored();
        open.value = true;
        await settle();
        // 浏览器里按下按钮会先发 pointerdown，再把焦点移到按钮上：两样都不该让浮层关掉。
        anchor().dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        anchor().focus();
        await settle();
        expect(open.value).toBe(true);
        anchor().click();
        await settle();
        expect(open.value).toBe(false);
    });

    it("在别处按下时关闭，焦点不回锚点", async () => {
        const {open, anchor} = mountAnchored();
        const elsewhere = document.createElement("button");
        document.body.append(elsewhere);
        open.value = true;
        await settle();
        elsewhere.focus();
        elsewhere.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await settle();
        expect(open.value).toBe(false);
        await settle();
        expect(document.activeElement).not.toBe(anchor());
    });
});

describe("Popover 头、身、脚", () => {
    function mountOpen(props: Record<string, unknown>, slots: Record<string, () => unknown>) {
        const wrapper = mount(Popover, {props: {open: true, ...props}, slots, attachTo: document.body});
        mounted.push(wrapper);
        return wrapper;
    }

    it("四者都没给时仍是 p-3 的纯盒子，没有头身脚", async () => {
        mountOpen({}, {default: () => h("input", {"data-inside": ""})});
        await settle();
        const surface = document.querySelector<HTMLElement>(".nb-ui-popover-surface")!;
        expect(surface.classList).toContain("p-3");
        expect(surface.querySelector("[data-popover-head], [data-popover-body], [data-popover-foot]")).toBeNull();
    });

    it("给了标题与脚：面板自己不留内边距，三段各有各的，脚左是次要入口、右是按钮", async () => {
        mountOpen({title: "合成一场"}, {
            "header-extra": () => "2 拍",
            default: () => h("input", {"data-inside": ""}),
            "footer-leading": () => h("button", {"data-leading": ""}, "不再提示"),
            footer: () => h("button", {"data-action": ""}, "合成"),
        });
        await settle();
        const surface = document.querySelector<HTMLElement>(".nb-ui-popover-surface")!;
        expect(surface.classList).not.toContain("p-3");
        expect(surface.querySelector("[data-popover-head]")?.textContent).toContain("合成一场");
        expect(surface.querySelector("[data-popover-head]")?.textContent).toContain("2 拍");
        expect(surface.querySelector("[data-popover-body] [data-inside]")).not.toBeNull();
        expect(surface.querySelector("[data-popover-foot] [data-leading]")).not.toBeNull();
        expect(surface.querySelector("[data-popover-foot] [data-action]")).not.toBeNull();
    });

    it("只给 footer 没给标题时没有头", async () => {
        mountOpen({}, {default: () => "正文", footer: () => h("button", "好")});
        await settle();
        expect(document.querySelector("[data-popover-head]")).toBeNull();
        expect(document.querySelector("[data-popover-foot]")).not.toBeNull();
    });

    /** 读屏拿到的名字：`aria-labelledby` 压过 `aria-label`。 */
    function accessibleName(): string | null | undefined {
        const panel = document.querySelector<HTMLElement>("[role='dialog']")!;
        const labelledby = panel.getAttribute("aria-labelledby");
        return labelledby ? document.getElementById(labelledby)?.textContent?.trim() : panel.getAttribute("aria-label");
    }

    it("有触发器时，没给 label 由标题给面板命名，不是触发器的字", async () => {
        mountOpen({title: "合成一场"}, {trigger: () => h("button", "添加"), default: () => "正文"});
        await settle();
        expect(accessibleName()).toBe("合成一场");
    });

    it("有触发器时，label 与标题同给以 label 为准", async () => {
        mountOpen({title: "合成一场", label: "合成"}, {trigger: () => h("button", "添加"), default: () => "正文"});
        await settle();
        expect(accessibleName()).toBe("合成");
    });

    it("打开以后才给 footer 插槽：脚照样出现，撤掉后回到纯盒子", async () => {
        const dirty = ref(false);
        const Host = defineComponent({
            setup: () => () => h(Popover, {open: true}, {
                trigger: () => h("button", "添加"),
                default: () => "正文",
                ...(dirty.value ? {footer: () => h("button", {"data-action": ""}, "保存")} : {}),
            }),
        });
        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);
        await settle();
        expect(document.querySelector("[data-popover-foot]")).toBeNull();
        dirty.value = true;
        await settle();
        expect(document.querySelector("[data-popover-foot] [data-action]")).not.toBeNull();
        dirty.value = false;
        await settle();
        expect(document.querySelector("[data-popover-foot]")).toBeNull();
        expect(document.querySelector(".nb-ui-popover-surface")!.classList).toContain("p-3");
    });

    it("身里退出 Tab 顺序的按钮不接初始焦点", async () => {
        mountOpen({title: "合成一场"}, {default: () => [h("button", {tabindex: "-1"}, "左"), h("input", {"data-inside": ""})]});
        await settle();
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-inside]")));
    });

    it("头右侧放按钮时，初始焦点仍落在身里的字段", async () => {
        mountOpen({title: "合成一场"}, {
            "header-extra": () => h("button", {"data-extra": ""}, "全部"),
            default: () => h("input", {"data-inside": ""}),
        });
        await settle();
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-inside]")));
    });
});
