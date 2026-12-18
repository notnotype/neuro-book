/**
 * FloatingShell（同名 .md）单元测试：
 * 覆盖 float / dock / collapsed 三态切换、右缘呼吸边距与 dockedWidth 让位通知、
 * #header 与 [data-floating-drag-handle] 拖拽及视口边界钳制、cn() class 合并、
 * #collapsed（nb-pet 扩展位）与壳内局部浮层层级注入。
 */
import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {defineComponent, h, inject, nextTick, ref} from "vue";

import {NB_POPOVER_Z_INDEX, NB_Z_INDEX} from "../../theme/z-index";
import FloatingShell from "./FloatingShell.vue";
import type {FloatingShellMode, FloatingShellPosition} from "./FloatingShell.vue";

const mounted: Array<{unmount(): void}> = [];

function setViewport(width: number, height: number): void {
    Object.defineProperty(window, "innerWidth", {configurable: true, writable: true, value: width});
    Object.defineProperty(window, "innerHeight", {configurable: true, writable: true, value: height});
}

function mockRect(el: HTMLElement, rect: {left: number; top: number; width: number; height: number}): void {
    el.getBoundingClientRect = () =>
        ({
            x: rect.left,
            y: rect.top,
            left: rect.left,
            top: rect.top,
            right: rect.left + rect.width,
            bottom: rect.top + rect.height,
            width: rect.width,
            height: rect.height,
            toJSON: () => ({}),
        }) as DOMRect;
}

beforeEach(() => {
    setViewport(1280, 760);
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

describe("FloatingShell", () => {
    it("三态切换（float → dock → collapsed → float）与 dockedWidth 0 遮挡让位通知", async () => {
        const mode = ref<FloatingShellMode>("float");
        const dockedWidths: number[] = [];
        const shellRef = ref<InstanceType<typeof FloatingShell> | null>(null);

        const Host = defineComponent({
            setup() {
                return () =>
                    h(
                        FloatingShell,
                        {
                            ref: shellRef,
                            mode: mode.value,
                            dockWidth: 372,
                            dockInset: 14,
                            topInset: 44,
                            label: "伴写浮窗",
                            "onUpdate:mode": (next: FloatingShellMode) => {
                                mode.value = next;
                            },
                            "onUpdate:dockedWidth": (width: number) => {
                                dockedWidths.push(width);
                            },
                        },
                        {
                            header: () => h("span", "星璃"),
                            default: () => h("div", "伴写正文"),
                        },
                    );
            },
        });

        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);

        const shell = wrapper.get("[data-floating-shell]").element as HTMLElement;
        expect(shell.getAttribute("data-mode")).toBe("float");
        expect(shell.classList).toContain("nb-surface-glass-elevated");
        expect(shell.style.zIndex).toBe(String(NB_Z_INDEX.sidePanel));
        expect(dockedWidths).toEqual([0]);
        expect(shellRef.value?.dockedWidth).toBe(0);
        expect(wrapper.find("[data-floating-shell-collapsed]").exists()).toBe(false);

        // 切至 dock：14px 呼吸留白 + topInset 44px，上报 372 + 14 * 2 = 400
        mode.value = "dock";
        await nextTick();
        expect(shell.getAttribute("data-mode")).toBe("dock");
        expect(shell.style.right).toBe("14px");
        expect(shell.style.bottom).toBe("14px");
        expect(shell.style.top).toBe("58px");
        expect(dockedWidths.at(-1)).toBe(400);
        expect(shellRef.value?.dockedWidth).toBe(400);

        // 切至 collapsed：主壳体隐藏且 inert，收起区锚定右下角，dockedWidth 归 0
        mode.value = "collapsed";
        await nextTick();
        expect(shell.getAttribute("data-mode")).toBe("collapsed");
        expect(shell.getAttribute("aria-hidden")).toBe("true");
        expect(dockedWidths.at(-1)).toBe(0);
        const collapsed = wrapper.get("[data-floating-shell-collapsed]");
        expect(collapsed.attributes("data-corner")).toBe("bottom-right");

        // 点击默认展开胶囊恢复为 float
        await wrapper.get("[data-floating-shell-expand]").trigger("click");
        await nextTick();
        expect(mode.value).toBe("float");
        expect(wrapper.find("[data-floating-shell-collapsed]").exists()).toBe(false);
    });

    it("collapsed 插槽支持自定义 nb-pet 精灵挂载点并可配置停靠角", async () => {
        const mode = ref<FloatingShellMode>("collapsed");
        const wrapper = mount(FloatingShell, {
            props: {
                mode: mode.value,
                collapsedCorner: "bottom-left",
                collapsedOffset: 24,
                "onUpdate:mode": (next: FloatingShellMode) => {
                    mode.value = next;
                },
            },
            slots: {
                collapsed: ({expand}: {expand: (target?: "float" | "dock") => void}) =>
                    h("button", {"data-pet-trigger": "", onClick: () => expand("dock")}, "星璃光灵"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const collapsed = wrapper.get("[data-floating-shell-collapsed]").element as HTMLElement;
        expect(collapsed.style.left).toBe("24px");
        expect(collapsed.style.bottom).toBe("24px");
        expect(wrapper.find("[data-floating-shell-expand]").exists()).toBe(false);

        await wrapper.get("[data-pet-trigger]").trigger("click");
        expect(mode.value).toBe("dock");
    });

    it("float 模式支持 #header 拖拽、视口边界钳制，拖拽中切换 data-dragging，且忽略把手内按钮点击", async () => {
        const positions: FloatingShellPosition[] = [];
        const wrapper = mount(FloatingShell, {
            props: {
                mode: "float",
                width: 360,
                height: 400,
                topInset: 44,
                viewportMargin: 12,
                "onUpdate:position": (pos: FloatingShellPosition) => positions.push(pos),
            },
            slots: {
                header: () => [
                    h("span", {"data-title": ""}, "拖动标题"),
                    h("button", {type: "button", "data-header-btn": ""}, "切换"),
                ],
                default: () => h("div", "内容"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const shell = wrapper.get("[data-floating-shell]").element as HTMLElement;
        mockRect(shell, {left: 880, top: 320, width: 360, height: 400});

        // 按下 #header 里的按钮不触发拖拽
        const headerBtn = wrapper.get("[data-header-btn]").element as HTMLElement;
        headerBtn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerId: 1, clientX: 900, clientY: 330}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("false");
        expect(positions).toHaveLength(0);

        // 按下 #header 标题区并拖拽：正常位移与超界钳制
        const title = wrapper.get("[data-title]").element as HTMLElement;
        title.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerId: 2, clientX: 920, clientY: 340}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("true");

        // 正常拖拽 dx=-100, dy=-50 → (780, 270)
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 2, clientX: 820, clientY: 290}));
        await nextTick();
        expect(positions.at(-1)).toEqual({x: 780, y: 270});
        expect(shell.style.left).toBe("780px");
        expect(shell.style.top).toBe("270px");

        // 拖到视口左上角之外 → 钳制到 x=12, y=topInset+margin=56
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 2, clientX: -500, clientY: -200}));
        await nextTick();
        expect(positions.at(-1)).toEqual({x: 12, y: 56});

        // 拖到视口右下角之外 → 钳制到 x=1280-360-12=908, y=760-400-12=348
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 2, clientX: 2500, clientY: 2000}));
        await nextTick();
        expect(positions.at(-1)).toEqual({x: 908, y: 348});

        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerId: 2, clientX: 2500, clientY: 2000}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("false");
        expect(wrapper.emitted("drag-start")).toHaveLength(1);
        expect(wrapper.emitted("drag-end")?.[0]).toEqual([{x: 908, y: 348}]);

        // 视口缩小后 resize 自动重新钳制
        setViewport(800, 600);
        window.dispatchEvent(new Event("resize"));
        await nextTick();
        expect(positions.at(-1)).toEqual({x: 428, y: 188});
    });

    it("挂上时与宿主换位置时，视口外的位置收回视口里", async () => {
        const position = ref<FloatingShellPosition>({x: 3000, y: 2000});
        const updates: FloatingShellPosition[] = [];
        const Host = defineComponent({
            setup: () => () => h(FloatingShell, {
                mode: "float",
                width: 372,
                height: 420,
                position: position.value,
                "onUpdate:position": (next: FloatingShellPosition) => {
                    updates.push(next);
                    position.value = next;
                },
            }),
        });
        mounted.push(mount(Host, {attachTo: document.body}));
        await nextTick();
        expect(position.value.x).toBeLessThanOrEqual(1280 - 372);
        expect(position.value.y).toBeLessThanOrEqual(760 - 420);

        position.value = {x: -500, y: 9000};
        await nextTick();
        await nextTick();
        expect(position.value.x).toBeGreaterThanOrEqual(0);
        expect(position.value.y).toBeLessThanOrEqual(760 - 420);
        expect(updates.length).toBe(2);
    });

    it("支持正文内自定义 [data-floating-drag-handle] 拖拽，且在 dock 模式下停用拖拽", async () => {
        const wrapper = mount(FloatingShell, {
            props: {mode: "float", width: 320, height: 300},
            slots: {
                default: () => h("div", {"data-floating-drag-handle": "", "data-custom-handle": ""}, "自定义把手"),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const shell = wrapper.get("[data-floating-shell]").element as HTMLElement;
        mockRect(shell, {left: 500, top: 200, width: 320, height: 300});

        const handle = wrapper.get("[data-custom-handle]").element as HTMLElement;
        handle.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerId: 3, clientX: 520, clientY: 220}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("true");
        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerId: 3}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("false");

        // dock 模式下不可拖拽
        await wrapper.setProps({mode: "dock"});
        handle.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerId: 4, clientX: 520, clientY: 220}));
        await nextTick();
        expect(shell.getAttribute("data-dragging")).toBe("false");
    });

    it("通过 cn() 安全合并外部 class 并向内容树注入局部浮层层级", () => {
        const Probe = defineComponent({
            setup() {
                const layer = inject(NB_POPOVER_Z_INDEX, -1);
                return () => h("span", {"data-probe": String(layer)});
            },
        });
        const wrapper = mount(FloatingShell, {
            props: {
                mode: "float",
                headerClass: "px-4 py-2",
            },
            attrs: {
                class: "rounded-3xl bg-[var(--bg-panel)] p-4",
                "data-test-shell": "ok",
            },
            slots: {
                header: () => "标题",
                default: () => h(Probe),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const shell = wrapper.get("[data-floating-shell]");
        // tailwind-merge 应覆盖默认 rounded-[var(--radius-window)]
        expect(shell.classes()).toContain("rounded-3xl");
        expect(shell.classes()).not.toContain("rounded-[var(--radius-window)]");
        expect(shell.classes()).toContain("p-4");
        expect(shell.attributes("data-test-shell")).toBe("ok");
        expect(wrapper.get("[data-floating-shell-header]").classes()).toEqual(expect.arrayContaining(["px-4", "py-2"]));
        expect(Number(wrapper.get("[data-probe]").attributes("data-probe"))).toBeGreaterThanOrEqual(NB_Z_INDEX.popover);
    });
});
