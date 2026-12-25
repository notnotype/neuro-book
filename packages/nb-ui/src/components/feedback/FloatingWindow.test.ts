/**
 * FloatingWindow 的位置（FloatingWindow.md 的“位置”）：开着时宿主改了数字尺寸，没拖过、没缩放过的窗口按新尺寸重新居中；
 * 用户缩放过的不动。happy-dom 没有布局：面板量不到实际尺寸，按宿主声明的数字尺寸算，容器是浏览器窗口（1024×768）。
 * 拖动与容器变化的真实布局在 Lab 的 e2e 里。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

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

describe("FloatingWindow 的位置：内容变高", () => {
    /** happy-dom 不排版：面板的高度由 `height` 给，变了以后替 ResizeObserver 通知一次。 */
    async function growable() {
        const observers: {readonly callback: ResizeObserverCallback; readonly targets: Element[]}[] = [];
        // test-lint-allow module-mock: happy-dom 的 ResizeObserver 不会回调；替身在高度变了之后回调一次
        vi.stubGlobal("ResizeObserver", class {
            readonly #entry: {readonly callback: ResizeObserverCallback; readonly targets: Element[]};
            constructor(callback: ResizeObserverCallback) {
                this.#entry = {callback, targets: []};
                observers.push(this.#entry);
            }
            observe(target: Element): void { this.#entry.targets.push(target); }
            unobserve(): void { this.#entry.targets.length = 0; }
            disconnect(): void { this.#entry.targets.length = 0; }
        });
        let height = 300;
        const wrapper = mount(FloatingWindow, {props: {open: true, title: "窗口", teleportTarget: false, width: 400, height: 300}, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        Object.defineProperty(surface(), "offsetHeight", {configurable: true, get: () => height});
        return async (next: number): Promise<void> => {
            height = next;
            for (const {callback, targets} of observers) {
                for (const target of targets) {
                    if (target !== surface()) continue;
                    const size = [{inlineSize: 400, blockSize: next}];
                    callback([{target, contentRect: new DOMRect(0, 0, 400, next), borderBoxSize: size, contentBoxSize: size, devicePixelContentBoxSize: size}], {} as ResizeObserver);
                }
            }
            await nextTick();
        };
    }
    afterEach(() => vi.unstubAllGlobals());

    it("底边要伸出容器时往上挪到完整可见；放得下时不动，变矮时不挪回来", async () => {
        const grow = await growable();
        await grow(300);
        expect(position().top).toBe("234px");
        await grow(500);
        expect(position().top).toBe("234px");
        await grow(700);
        expect(position().top).toBe("60px");
        await grow(300);
        expect(position().top).toBe("60px");
    });

    it("比容器还高：贴着顶边，标题与关闭按钮还抓得到", async () => {
        const grow = await growable();
        await grow(300);
        await grow(900);
        expect(position().top).toBe("8px");
    });
});

describe("FloatingWindow 的页脚", () => {
    it("满高时才给的页脚把正文挤矮：页脚上沿画出“下面还有”的线", async () => {
        const observed: {readonly run: () => void; readonly targets: Element[]}[] = [];
        // test-lint-allow module-mock: happy-dom 的 ResizeObserver 不会回调；替身在正文尺寸变了之后回调一次
        vi.stubGlobal("ResizeObserver", class {
            readonly #targets: Element[] = [];
            constructor(callback: ResizeObserverCallback) {
                observed.push({targets: this.#targets, run: () => callback([], {} as ResizeObserver)});
            }
            observe(target: Element): void { this.#targets.push(target); }
            unobserve(): void { this.#targets.length = 0; }
            disconnect(): void { this.#targets.length = 0; }
        });
        try {
            const editing = ref(false);
            const Host = defineComponent(() => () => h(FloatingWindow, {open: true, title: "窗口", teleportTarget: false}, {default: () => "正文", ...(editing.value ? {footer: () => h("button", "保存")} : {})}));
            mounted.push(mount(Host, {attachTo: document.body}));
            await flushPromises();
            const body = surface().querySelector<HTMLElement>("[data-dialog-body]")!;
            Object.defineProperty(body, "scrollHeight", {configurable: true, value: 400});
            Object.defineProperty(body, "clientHeight", {configurable: true, get: () => (surface().querySelector("footer") === null ? 400 : 340)});
            editing.value = true;
            await nextTick();
            // 面板满高、尺寸没变：只有看着正文的观察器会收到。
            for (const {targets, run} of observed) if (targets.includes(body)) run();
            await nextTick();
            expect(surface().querySelector<HTMLElement>("footer")!.style.boxShadow).toContain("var(--divider)");
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("开着时才给的 footer 插槽画得出来，拿掉以后不留空页脚", async () => {
        const editing = ref(false);
        const Host = defineComponent(() => () => h(FloatingWindow, {open: true, title: "窗口", teleportTarget: false}, {default: () => "正文", ...(editing.value ? {footer: () => h("button", {id: "keep"}, "保存")} : {})}));
        mounted.push(mount(Host, {attachTo: document.body}));
        await flushPromises();
        expect(surface().querySelector("footer")).toBeNull();
        editing.value = true;
        await nextTick();
        expect(surface().querySelector("footer #keep")).not.toBeNull();
        editing.value = false;
        await nextTick();
        expect(surface().querySelector("footer")).toBeNull();
    });
});

describe("FloatingWindow 关闭后的焦点", () => {
    async function closeWith(move: () => void): Promise<void> {
        const opener = document.body.appendChild(document.createElement("button"));
        opener.id = "opener";
        document.body.appendChild(document.createElement("button")).id = "elsewhere";
        opener.focus();
        const wrapper = mount(FloatingWindow, {props: {open: true, title: "窗口", teleportTarget: false}, slots: {default: () => h("button", {id: "inside"}, "里面")}, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        document.getElementById("inside")!.focus();
        await wrapper.setProps({open: false});
        move();
        await vi.waitFor(() => expect(wrapper.emitted("closed")).toHaveLength(1));
    }

    it("焦点还在窗口里：还给打开前的元素", async () => {
        await closeWith(() => undefined);
        expect(document.activeElement?.id).toBe("opener");
    });

    it("关的同时焦点已经到了窗口外：留在那里", async () => {
        await closeWith(() => document.getElementById("elsewhere")!.focus());
        expect(document.activeElement?.id).toBe("elsewhere");
    });
});

describe("FloatingWindow 的 Escape：焦点落在 body 上时归最后用过的窗口", () => {
    /** 窗口里用过之后，焦点再经过 `through` 这个元素，按 Escape；`removed` 为真时按之前它已经被移走。 */
    async function escapeAfter(through: HTMLElement, removed = true): Promise<unknown[] | undefined> {
        const wrapper = mount(FloatingWindow, {props: {open: true, title: "窗口", teleportTarget: false}, slots: {default: () => h("button", {id: "inside"}, "里面")}, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        document.getElementById("inside")!.focus();
        through.tabIndex = -1;
        document.body.appendChild(through).focus();
        expect(document.activeElement).toBe(through);
        if (removed) through.remove();
        expect(document.activeElement).toBe(removed ? document.body : through);
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        return wrapper.emitted("request-close");
    }

    it("从窗口里弹出的菜单刚收起、焦点还没回到触发器：照样关窗口", async () => {
        const menu = document.createElement("div");
        menu.setAttribute("data-dismissable-layer", "");
        expect(await escapeAfter(menu)).toEqual([["escape"]]);
    });

    it("菜单正在收起、焦点还在里面：照样关窗口；菜单还开着时不关", async () => {
        const menu = (state: string): HTMLElement => {
            const element = document.createElement("div");
            element.setAttribute("data-dismissable-layer", "");
            element.dataset.state = state;
            return element;
        };
        expect(await escapeAfter(menu("closed"), false)).toEqual([["escape"]]);
        document.body.innerHTML = "";
        expect(await escapeAfter(menu("open"), false)).toBeUndefined();
    });

    it("焦点进过页面别处：窗口不处理", async () => {
        expect(await escapeAfter(document.createElement("div"))).toBeUndefined();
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

describe("FloatingWindow 的对象窗口抬头", () => {
    function mountObjectWindow(kind: string) {
        const wrapper = mount(FloatingWindow, {
            props: {open: true, title: "编辑剧情线", kind, closable: true, flush: true, teleportTarget: false, width: 580, confirmLabel: "保存"},
            slots: {
                heading: () => h("input", {"data-name": "", "aria-label": "剧情线名称", value: "兄妹的心结"}),
                subheading: () => h("textarea", {"data-intent": "", "aria-label": "意图"}),
                "header-extra": () => h("button", {"data-extra": ""}, "日常"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);
        return wrapper;
    }

    it("给了 kind：拖动条写种类、右端是 header-extra 与关闭按钮，下面依次是名字与一句话；窗口名字只给读屏", async () => {
        const wrapper = mountObjectWindow("剧情线");
        await flushPromises();
        const header = surface().querySelector<HTMLElement>("[data-dialog-object-header]");
        expect(header).not.toBeNull();
        expect(header!.querySelector("[data-dialog-kind]")?.textContent).toBe("剧情线");
        const bar = header!.querySelector("[data-dialog-kind]")!.parentElement!;
        expect([...bar.querySelectorAll("button")].map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["日常", "关闭"]);
        expect(header!.querySelector("[data-dialog-heading] [data-name]")).not.toBeNull();
        expect(header!.querySelector("[data-dialog-subheading] [data-intent]")).not.toBeNull();
        // 名字在前、一句话在后，都在拖动条之后
        const order = [...header!.querySelectorAll("[data-dialog-kind], [data-name], [data-intent]")].map((node) => node.getAttribute("data-dialog-kind") !== null ? "kind" : node.hasAttribute("data-name") ? "name" : "intent");
        expect(order).toEqual(["kind", "name", "intent"]);
        const labelledby = surface().getAttribute("aria-labelledby");
        const title = labelledby === null ? null : document.getElementById(labelledby);
        expect(title?.textContent).toBe("编辑剧情线");
        expect(title?.classList.contains("sr-only")).toBe(true);
        bar.querySelector<HTMLButtonElement>("button[aria-label='关闭']")!.click();
        expect(wrapper.emitted("request-close")).toEqual([["close-button"]]);
    });

    it("不给 kind：普通标题区，heading 与 subheading 不画", async () => {
        mountObjectWindow("");
        await flushPromises();
        expect(surface().querySelector("[data-dialog-object-header]")).toBeNull();
        expect(surface().querySelector("[data-name]")).toBeNull();
        expect(surface().querySelector(".nb-dialog__header")?.textContent).toContain("编辑剧情线");
    });
});

describe("FloatingWindow 的页脚排布", () => {
    // 宿主不给 footerFill 时按档位判：sm、default 窄、按钮平分整行，md 起右对齐（DialogSurface 的 footerFill 缺省必须是 undefined）。
    it.each([["sm", "true"], ["default", "true"], ["md", "false"]] as const)("size=%s 时自定义页脚拿到 fillsRow=%s", async (size, expected) => {
        const wrapper = mount(FloatingWindow, {
            props: {open: true, title: "窗口", size, teleportTarget: false},
            slots: {footer: ({fillsRow}: {fillsRow: boolean}) => h("span", {"data-fills-row": String(fillsRow)})},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();
        expect(document.body.querySelector("[data-fills-row]")?.getAttribute("data-fills-row")).toBe(expected);
    });
});
