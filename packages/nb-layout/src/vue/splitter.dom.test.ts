import {afterEach, describe, expect, it, vi} from "vitest";
import {mount, type VueWrapper} from "@vue/test-utils";
import {defineComponent, h, nextTick, onMounted, type Component} from "vue";
import Splitter from "./Splitter.vue";
import type {SplitterPanelConfig} from "./grid-splitter";
import {sashPanelsOfConfig} from "./grid-splitter";
import {createSplitterSession, type SplitterGestureSession} from "../splitter-session";
import {SASH_HOVER_DELAY_MS, sashBandBox} from "./sash-feedback";

/**
 * 独立 `Splitter` 的用户可观察行为：默认分配、指针/键盘手势、受控发布与设备像素对齐。
 *
 * happy-dom 没有布局引擎（`getBoundingClientRect` 全是 0），所以只对**分隔线元素**注入矩形：
 * 命中判定、拖动求解、面板命名、分配与渲染仍是组件真实实现。
 * 指针事件派发在 scope 根（`[data-splitter]`）上，与真实用户按下分隔线后事件冒泡到根一致；
 * 真实浏览器的光标、指针捕获与视觉由 e2e/splitter.spec.ts 覆盖。
 * 几何一律 CSS px：`sizesPx` 与 `panels` 同序，合计等于面板空间（不含 sash 占用）。
 */

/** 三栏声明：两侧固定 px，中间按权重吸收余量；未测量时容器事实就是声明合计 700px */
const FREE_PANELS: SplitterPanelConfig[] = [
    {id: "outline", defaultSizePx: 200, sizing: "fixed"},
    {id: "editor", defaultSizePx: 300},
    {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
];
/** 700 − 两条 1px 分隔线 = 698：固定栏各保持 200，editor 吸收 298 */
const FREE_SIZES = [200, 298, 200];

/** 受限三栏：editor 已接近自己的最小尺寸，sash 0 继续向右推要由更远的 inspector 让位 */
const CONSTRAINED_PANELS: SplitterPanelConfig[] = [
    {id: "outline", defaultSizePx: 200, minSizePx: 150, maxSizePx: 400, sizing: "fixed"},
    {id: "editor", defaultSizePx: 300, minSizePx: 250},
    {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
];

/** 可收起三栏：outline 收起后内容不占主轴，记忆展开尺寸 180 与按下时的呈现 200 不同 */
const COLLAPSIBLE_PANELS: SplitterPanelConfig[] = [
    {
        id: "outline",
        defaultSizePx: 200,
        minSizePx: 150,
        sizing: "fixed",
        collapse: {collapsedSize: 0, restoreSize: 180, collapseThreshold: 24, expandThreshold: 24, collapsed: false},
    },
    {id: "editor", defaultSizePx: 300},
    {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
];

const GESTURE_EVENTS = ["gesture-start", "gesture-update", "gesture-end", "gesture-cancel"] as const;
/** 第 i 条分隔线的命中位置：200、400；命中带是 ±5px（fine 指针） */
const SASH_LEFT = (index: number): number => 200 + index * 200;
const SASH_CENTER = (index: number): number => SASH_LEFT(index) + 0.5;

const wrappers: VueWrapper[] = [];
const containers: HTMLElement[] = [];

type RectInit = {left: number; top: number; right: number; bottom: number};

/** 只替代测量：命中判定读的是元素矩形，happy-dom 下必须逐个给出真实盒 */
function stubRect(element: Element, box: RectInit): void {
    (element as HTMLElement).getBoundingClientRect = () => ({
        ...box,
        x: box.left,
        y: box.top,
        width: box.right - box.left,
        height: box.bottom - box.top,
        toJSON: () => box,
    }) as DOMRect;
}

function attachContainer(): HTMLElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    containers.push(container);
    return container;
}

type ExtraProps = {
    disabled?: boolean;
    direction?: "horizontal" | "vertical";
    sashSizes?: readonly number[];
    sizesPx?: readonly number[];
};

function mountSplitter(panels: SplitterPanelConfig[] = FREE_PANELS, extra: ExtraProps = {}): VueWrapper {
    const wrapper = mount(Splitter, {attachTo: attachContainer(), props: {panels, ...extra}});
    wrappers.push(wrapper);
    return wrapper;
}

function mountTemplate(component: Component, props: Record<string, unknown> = {}): VueWrapper {
    const wrapper = mount(component, {attachTo: attachContainer(), props});
    wrappers.push(wrapper);
    return wrapper;
}

function rootElement(wrapper: VueWrapper): HTMLElement {
    return wrapper.find("[data-splitter]").element as HTMLElement;
}

function sashElements(wrapper: VueWrapper): HTMLElement[] {
    return wrapper.findAll("[data-sash]").map((sash) => sash.element as HTMLElement);
}

/** 装饰带：分隔线里那条盖在接缝上的可见线（几何写内联，显隐由 scoped CSS 按状态属性决定）。 */
function lineElement(sash: HTMLElement): HTMLElement {
    return sash.querySelector<HTMLElement>(".sash-line")!;
}

function panelElements(wrapper: VueWrapper): HTMLElement[] {
    return wrapper.findAll("[data-panel-id]").map((panel) => panel.element as HTMLElement);
}

function panelSizes(wrapper: VueWrapper, axis: "width" | "height" = "width"): number[] {
    return panelElements(wrapper).map((panel) => Number.parseFloat(axis === "width" ? panel.style.width : panel.style.height));
}

function lastLayout(wrapper: VueWrapper): number[] {
    return wrapper.emitted("layout")?.at(-1)?.[0] as number[];
}

function stubSashRects(wrapper: VueWrapper): void {
    sashElements(wrapper).forEach((sash, index) => {
        stubRect(sash, {left: SASH_LEFT(index), top: 0, right: SASH_LEFT(index) + 1, bottom: 300});
    });
}

/** 指针事件：happy-dom 的 PointerEvent 字段可写，按真实指针输入构造（单主指针、左键、鼠标）。 */
function pointer(type: string, x: number, y: number, init: {pointerId?: number; pointerType?: string; isPrimary?: boolean} = {}): PointerEvent {
    return new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 0,
        pointerId: init.pointerId ?? 1,
        pointerType: init.pointerType ?? "mouse",
        isPrimary: init.isPrimary ?? true,
    });
}

/** 拖动求解挂在 rAF 上：派发一帧指针移动后要等这一帧跑完才看得到预览。 */
async function nextFrame(): Promise<void> {
    const {promise, resolve} = Promise.withResolvers<void>();
    requestAnimationFrame(() => resolve());
    await promise;
    await nextTick();
}

function press(wrapper: VueWrapper, index: number, x = SASH_CENTER(index)): void {
    rootElement(wrapper).dispatchEvent(pointer("pointerdown", x, 150));
}

function move(wrapper: VueWrapper, index: number, deltaX: number): void {
    rootElement(wrapper).dispatchEvent(pointer("pointermove", SASH_CENTER(index) + deltaX, 150));
}

function release(wrapper: VueWrapper, index: number, deltaX = 0): void {
    rootElement(wrapper).dispatchEvent(pointer("pointerup", SASH_CENTER(index) + deltaX, 150));
}

/** 一次完整指针拖动：按下 → 移动 → 松手（移动后的帧已求解） */
async function dragSash(wrapper: VueWrapper, index: number, deltaX: number): Promise<void> {
    press(wrapper, index);
    move(wrapper, index, deltaX);
    await nextFrame();
    release(wrapper, index, deltaX);
    await nextTick();
}

function pressKey(element: HTMLElement, key: string, init: {type?: "keydown" | "keyup"; shiftKey?: boolean} = {}): void {
    element.dispatchEvent(new KeyboardEvent(init.type ?? "keydown", {key, bubbles: true, cancelable: true, shiftKey: init.shiftKey ?? false}));
}

afterEach(() => {
    for (const wrapper of wrappers.splice(0)) {
        if (wrapper.exists()) wrapper.unmount();
    }
    for (const container of containers.splice(0)) container.remove();
    vi.restoreAllMocks();
    Object.defineProperty(window, "devicePixelRatio", {value: 1, configurable: true});
});

describe("splitter 默认分配与指针手势", () => {
    it("程序挂载按声明 px 分配，约束收紧只发 layout、不产生手势事件", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();

        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        for (const name of GESTURE_EVENTS) expect(wrapper.emitted(name), name).toBeUndefined();

        // 宿主收紧 max 属于程序布局：几何跟着约束走，但没有任何用户提交
        await wrapper.setProps({panels: [FREE_PANELS[0]!, FREE_PANELS[1]!, {...FREE_PANELS[2]!, maxSizePx: 150}]});
        await nextTick();

        expect(lastLayout(wrapper)).toEqual([200, 348, 150]);
        expect(panelSizes(wrapper)).toEqual([200, 348, 150]);
        for (const name of GESTURE_EVENTS) expect(wrapper.emitted(name), name).toBeUndefined();
    });

    it("一次指针拖动只提交一次最终意图，并按主动/补偿划分面板", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        expect(wrapper.emitted("gesture-start")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            active: [],
            compensated: [],
            sizesPx: FREE_SIZES,
            collapsed: {},
        });

        move(wrapper, 0, 50);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")).toHaveLength(1);
        expect(panelSizes(wrapper)).toEqual([250, 248, 200]);

        release(wrapper, 0, 50);
        await nextTick();

        expect(wrapper.emitted("gesture-update")).toHaveLength(1);
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            active: ["outline", "editor"],
            compensated: [],
            sizesPx: [250, 248, 200],
            collapsed: {},
        });
        expect(panelSizes(wrapper)).toEqual([250, 248, 200]);
        expect(wrapper.emitted("gesture-cancel")).toBeUndefined();
    });

    it("相邻面板停在约束上时，吸收空间的更远面板记为兄弟补偿", async () => {
        const wrapper = mountSplitter(CONSTRAINED_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);

        await dragSash(wrapper, 0, 100);

        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            active: ["outline", "editor"],
            compensated: ["inspector"],
            sizesPx: [300, 250, 148],
            collapsed: {},
        });
    });

    it("命中带边缘：带内 4px 可开拖，带外 1px 不开始手势", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const edge = SASH_LEFT(0) + 1;

        press(wrapper, 0, edge + 6);
        rootElement(wrapper).dispatchEvent(pointer("pointerup", edge + 6, 150));
        expect(wrapper.emitted("gesture-start")).toBeUndefined();

        press(wrapper, 0, edge + 4);
        expect(wrapper.emitted("gesture-start")).toHaveLength(1);
    });

    it("pointercancel 取消手势，几何回到按下基线且下一次拖动可用", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, 50);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([250, 248, 200]);

        rootElement(wrapper).dispatchEvent(pointer("pointercancel", SASH_CENTER(0) + 50, 150));
        await nextTick();

        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(wrapper.emitted("gesture-cancel")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            reason: "pointercancel",
        });

        // 取消后的裸移动不再生效，新的拖动可以正常提交
        move(wrapper, 0, 120);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);

        await dragSash(wrapper, 0, 20);
        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
        expect(panelSizes(wrapper)).toEqual([220, 278, 200]);
    });

    it("第二指针不参与已开始的手势", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        rootElement(wrapper).dispatchEvent(pointer("pointerdown", SASH_CENTER(1), 150, {pointerId: 2}));
        rootElement(wrapper).dispatchEvent(pointer("pointermove", SASH_CENTER(1) + 200, 150, {pointerId: 2}));
        await nextFrame();

        // 第二指针的位移不产生预览：仍以第一指针的按下点为基准
        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        move(wrapper, 0, 30);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([230, 268, 200]);
        expect(wrapper.emitted("gesture-start")).toHaveLength(1);
    });

    it("窗口失焦取消指针手势，下一次键盘调整独立提交", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, 40);
        await nextFrame();
        window.dispatchEvent(new Event("blur"));
        await nextTick();

        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        expect(wrapper.emitted("gesture-cancel")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            reason: "blur",
        });

        const sash = sashElements(wrapper)[0]!;
        pressKey(sash, "ArrowRight");
        pressKey(sash, "ArrowRight", {type: "keyup"});
        await nextTick();

        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({
            source: "keyboard",
            sash: "outline~editor",
            sizesPx: [210, 288, 200],
        });
    });

    it("卸载取消进行中的手势", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();

        pressKey(sashElements(wrapper)[0]!, "ArrowRight");
        await nextTick();
        expect(panelSizes(wrapper)).toEqual([210, 288, 200]);
        wrapper.unmount();

        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(wrapper.emitted("gesture-cancel")?.at(-1)?.[0]).toMatchObject({reason: "unmount"});
    });

    it("挂载时只挂根元素监听与全局取消监听，卸载后全部解绑", async () => {
        // 只有监听簿记能观察到这一点：组件不能在卸载后继续持有 window/document 监听
        const windowAdd = vi.spyOn(window, "addEventListener");
        const windowRemove = vi.spyOn(window, "removeEventListener");
        const documentAdd = vi.spyOn(document, "addEventListener");
        const documentRemove = vi.spyOn(document, "removeEventListener");

        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        // 取消监听由组件自己挂上：blur 与捕获阶段的 document keydown
        const blurListener = windowAdd.mock.calls.filter((call) => call[0] === "blur").at(-1)?.[1];
        const keydownCall = documentAdd.mock.calls.filter((call) => call[0] === "keydown").at(-1);
        expect(blurListener).toBeTypeOf("function");
        expect(keydownCall?.[1]).toBeTypeOf("function");
        expect(keydownCall?.[2]).toBe(true);

        wrapper.unmount();

        expect(windowRemove.mock.calls).toContainEqual(["blur", blurListener]);
        expect(documentRemove.mock.calls).toContainEqual(["keydown", keydownCall?.[1], true]);
    });
});

describe("splitter 键盘手势与可访问性", () => {
    it("方向键每帧 10px、Shift 走 1px，keyup 只提交一次", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "Tab");
        expect(wrapper.emitted("gesture-start")).toBeUndefined();

        pressKey(sash, "ArrowRight");
        pressKey(sash, "ArrowRight");
        pressKey(sash, "ArrowRight", {shiftKey: true});
        pressKey(sash, "ArrowLeft", {shiftKey: true});
        await nextTick();

        expect(wrapper.emitted("gesture-start")).toHaveLength(1);
        expect(wrapper.emitted("gesture-update")).toHaveLength(4);
        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(panelSizes(wrapper)).toEqual([220, 278, 200]);

        pressKey(sash, "ArrowRight", {type: "keyup"});
        await nextTick();

        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toEqual({
            source: "keyboard",
            sash: "outline~editor",
            active: ["outline", "editor"],
            compensated: [],
            sizesPx: [220, 278, 200],
            collapsed: {},
        });
        expect(panelSizes(wrapper)).toEqual([220, 278, 200]);
    });

    it("Home 与 End 把分隔线移到可行两端", async () => {
        const wrapper = mountSplitter(CONSTRAINED_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "End");
        await nextTick();
        // 两端取「先到的一个」：向后拖时 editor 先触到自己的最小 250，停在 248
        expect(panelSizes(wrapper)).toEqual([248, 250, 200]);

        pressKey(sash, "Home");
        await nextTick();
        expect(panelSizes(wrapper)).toEqual([150, 348, 200]);

        pressKey(sash, "Home", {type: "keyup"});
        await nextTick();
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({
            source: "keyboard",
            sash: "outline~editor",
            active: ["outline", "editor"],
            compensated: [],
            sizesPx: [150, 348, 200],
        });
    });

    it("分隔线失焦结束键盘手势", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "ArrowRight");
        sash.dispatchEvent(new FocusEvent("blur"));
        await nextTick();

        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({sizesPx: [210, 288, 200]});
    });

    it("Escape 取消进行中的手势，几何回到基线且不提交", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "ArrowRight");
        await nextTick();
        expect(panelSizes(wrapper)).toEqual([210, 288, 200]);

        document.body.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();

        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(wrapper.emitted("gesture-cancel")?.at(-1)?.[0]).toEqual({
            source: "keyboard",
            sash: "outline~editor",
            reason: "escape",
        });
    });

    it("Enter 折叠一次：重复 keydown 不重复切换，DOM 与提交一致", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "Enter");
        pressKey(sash, "Enter");
        pressKey(sash, "Enter");
        await nextTick();

        expect(wrapper.emitted("gesture-start")).toHaveLength(1);
        expect(wrapper.emitted("gesture-update")).toHaveLength(1);
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);

        pressKey(sash, "Enter", {type: "keyup"});
        await nextTick();

        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toEqual({
            source: "keyboard",
            sash: "outline~editor",
            active: ["outline"],
            compensated: [],
            sizesPx: [0, 498, 200],
            collapsed: {outline: true},
        });
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
    });

    it("拖动在 minimum − 24 处收起，回到 max(minimum, collapsedSize + 24) 后按指针位置展开", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, -150);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({sizesPx: [0, 498, 200], collapsed: {outline: true}});

        // 阈值内不抖动：向外 60px 只到 140（自己的 minimum 是 150），仍是收起
        move(wrapper, 0, -60);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);

        // 到 minimum 的当帧就按指针位置展开：150，不是记忆的 180，也不是按下时的 200
        move(wrapper, 0, -50);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({
            active: ["outline", "editor"],
            sizesPx: [150, 348, 200],
            collapsed: {},
        });
        expect(panelSizes(wrapper)).toEqual([150, 348, 200]);

        // 展开后继续拖动保持绝对跟随：位移始终从按下基线起算
        move(wrapper, 0, -45);
        await nextFrame();
        release(wrapper, 0, -45);
        await nextTick();
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toEqual({
            source: "pointer",
            sash: "outline~editor",
            active: ["outline", "editor"],
            compensated: [],
            sizesPx: [155, 343, 200],
            collapsed: {},
        });
        expect(panelSizes(wrapper)).toEqual([155, 343, 200]);
    });

    it("收起策略只写 collapsedSize 与 collapsed：拖动按缺省 24 的阈值收起，Enter 恢复到面板的 defaultSizePx", async () => {
        const bare: SplitterPanelConfig[] = [
            {id: "outline", defaultSizePx: 200, minSizePx: 150, sizing: "fixed", collapse: {collapsedSize: 0, collapsed: false}},
            {id: "editor", defaultSizePx: 300},
            {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
        ];
        const dragged = mountSplitter(bare);
        await nextTick();
        stubSashRects(dragged);
        press(dragged, 0);
        // 理想尺寸 126 = 最小 150 − 24：还没越过阈值，停在最小尺寸
        move(dragged, 0, -74);
        await nextFrame();
        expect(panelSizes(dragged)).toEqual([150, 348, 200]);
        // 124：越过缺省阈值，收起
        move(dragged, 0, -76);
        await nextFrame();
        expect(dragged.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({sizesPx: [0, 498, 200], collapsed: {outline: true}});

        const collapsedPanels: SplitterPanelConfig[] = [{...bare[0]!, collapse: {collapsedSize: 0, collapsed: true}}, bare[1]!, bare[2]!];
        const restored = mountSplitter(collapsedPanels, {sizesPx: [0, 498, 200]});
        await nextTick();
        const sash = sashElements(restored)[0]!;
        pressKey(sash, "Enter");
        pressKey(sash, "Enter", {type: "keyup"});
        await nextTick();
        expect(restored.emitted("gesture-end")?.[0]?.[0]).toMatchObject({sizesPx: [200, 298, 200], collapsed: {outline: false}});
    });

    it("拖过收起阈值又拖回按下的位置：补发一次开始时的预览，松手不提交", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const baseline = panelSizes(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, -150);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({collapsed: {outline: true}});

        move(wrapper, 0, 0);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toEqual({source: "pointer", sash: "outline~editor", active: [], compensated: [], sizesPx: baseline, collapsed: {}});
        expect(panelSizes(wrapper)).toEqual(baseline);
        const updates = wrapper.emitted("gesture-update")?.length;

        // 停在起点再动一下还是起点：不重复发。
        move(wrapper, 0, 0);
        await nextFrame();
        expect(wrapper.emitted("gesture-update")).toHaveLength(updates!);

        release(wrapper, 0, 0);
        await nextTick();
        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(wrapper.emitted("gesture-cancel")?.at(-1)?.[0]).toMatchObject({reason: "no-change"});
    });

    it("面板配置 overflow 为 visible 时那块面板带不裁切的标记，缺省与 hidden 不带", async () => {
        const wrapper = mountSplitter([{id: "rail", defaultSizePx: 52, overflow: "visible"}, {id: "main", overflow: "hidden"}, {id: "aside"}]);
        await nextTick();
        expect(wrapper.findAll("[data-panel-id]").map((panel) => panel.attributes("data-overflow") ?? null)).toEqual(["visible", null, null]);
    });

    it("离线中心 3px 按下，拖过收起阈值再拖回展开区（Spec ui/nested-grid 输出 19）：线与指针减去抓取偏移的误差不超过 1px", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const grab = 3;
        const down = SASH_CENTER(0) + grab;
        const at = async (x: number): Promise<void> => {
            rootElement(wrapper).dispatchEvent(pointer("pointermove", x, 150));
            await nextFrame();
        };

        press(wrapper, 0, down);
        await at(down - 150);
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        // 回到展开区：累计位移 −40，线该在按下基线 200 往左 40 处。
        await at(down - 40);
        const sizes = wrapper.emitted("gesture-update")?.at(-1)?.[0] as {sizesPx: number[]; collapsed: Record<string, boolean>};
        expect(sizes.collapsed).toEqual({});
        expect(Math.abs(sizes.sizesPx[0]! - (200 - 40))).toBeLessThanOrEqual(1);
        // 线中心（面板终点加半条线）对指针减去抓取偏移。
        expect(Math.abs(panelSizes(wrapper)[0]! + 0.5 - (down - 40 - grab))).toBeLessThanOrEqual(1);
        release(wrapper, 0, down - 40 - SASH_CENTER(0));
        await nextTick();
    });

    it("收起后过冲再回到同一指针位置：DOM 与提交都不留永久偏移", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, -260);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);

        move(wrapper, 0, -50);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([150, 348, 200]);

        release(wrapper, 0, -50);
        await nextTick();
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({sizesPx: [150, 348, 200], collapsed: {}});
        expect(panelSizes(wrapper)).toEqual([150, 348, 200]);
    });

    it("禁用时指针与键盘都不产生事件或改变布局", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS, {disabled: true});
        await nextTick();
        stubSashRects(wrapper);
        const layouts = wrapper.emitted("layout")?.length ?? 0;
        const before = panelSizes(wrapper);

        await dragSash(wrapper, 0, 50);
        pressKey(sashElements(wrapper)[0]!, "ArrowRight");
        pressKey(sashElements(wrapper)[0]!, "Enter");

        for (const name of GESTURE_EVENTS) expect(wrapper.emitted(name), name).toBeUndefined();
        expect(wrapper.emitted("layout")?.length ?? 0).toBe(layouts);
        expect(panelSizes(wrapper)).toEqual(before);
    });

    it("方向与面板身份变化取消进行中的手势", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();

        pressKey(sashElements(wrapper)[0]!, "ArrowRight");
        await wrapper.setProps({direction: "vertical"});
        await nextTick();

        expect(wrapper.emitted("gesture-cancel")?.[0]?.[0]).toEqual({
            source: "keyboard",
            sash: "outline~editor",
            reason: "context-changed",
        });
        expect(wrapper.emitted("gesture-end")).toBeUndefined();

        const next = mountSplitter(FREE_PANELS);
        await nextTick();
        pressKey(sashElements(next)[0]!, "ArrowRight");
        await next.setProps({panels: [{id: "manuscript", defaultSizePx: 200, sizing: "fixed"}, ...FREE_PANELS.slice(1)]});
        await nextTick();

        expect(next.emitted("gesture-end")).toBeUndefined();
        expect(next.emitted("gesture-cancel")?.at(-1)?.[0]).toMatchObject({sash: "outline~editor", reason: "context-changed"});
    });

    it("等值 panels 重建不中断指针手势，真实约束变化取消", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, 20);
        await nextFrame();
        await wrapper.setProps({panels: FREE_PANELS.map((panel) => ({...panel}))});
        await nextTick();
        move(wrapper, 0, 40);
        await nextFrame();
        release(wrapper, 0, 40);
        await nextTick();

        expect(wrapper.emitted("gesture-cancel")).toBeUndefined();
        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({sizesPx: [240, 258, 200]});

        pressKey(sashElements(wrapper)[0]!, "ArrowRight");
        await wrapper.setProps({panels: [FREE_PANELS[0]!, {...FREE_PANELS[1]!, maxSizePx: 250}, FREE_PANELS[2]!]});
        await nextTick();

        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
        expect(wrapper.emitted("gesture-cancel")?.at(-1)?.[0]).toMatchObject({reason: "context-changed"});
        expect(panelSizes(wrapper)).toEqual([200, 250, 200]);
    });

    it("等值 sashSizes 重建不中断手势，真实几何变化取消", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sashSizes: [7, 1]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;

        pressKey(sash, "ArrowRight");
        await wrapper.setProps({sashSizes: [7, 1]});
        await nextTick();
        expect(wrapper.emitted("gesture-cancel")).toBeUndefined();

        await wrapper.setProps({sashSizes: [8, 1]});
        await nextTick();
        expect(wrapper.emitted("gesture-end")).toBeUndefined();
        expect(wrapper.emitted("gesture-cancel")?.[0]?.[0]).toMatchObject({reason: "context-changed"});
    });

    it("按边界应用 sash 像素，零值边界退出交互与命中", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sashSizes: [7, 0]});
        await nextTick();
        const [first, second] = sashElements(wrapper);
        const before = panelSizes(wrapper);

        expect(first?.style.width).toBe("7px");
        expect(first?.style.flexBasis).toBe("7px");
        expect(first?.getAttribute("tabindex")).toBe("0");
        expect(second?.style.width).toBe("0px");
        expect(second?.style.flexBasis).toBe("0px");
        expect(second?.getAttribute("tabindex")).toBe("-1");
        expect(second?.getAttribute("aria-disabled")).toBe("true");
        expect(second?.hasAttribute("data-disabled")).toBe(true);
        expect(second?.classList.contains("nb-splitter__sash--seam")).toBe(true);
        // 零值边界连静止接缝都不渲染：不可见的接缝不该画出一条线
        expect(second?.querySelector(".sash-seam")).toBeNull();
        expect(second?.querySelector(".sash-line")).toBeNull();
        expect(first?.querySelector(".sash-seam")).not.toBeNull();

        // 零值边界既不可 Tab 聚焦，也不参与指针命中
        stubRect(second!, {left: 400, top: 0, right: 400, bottom: 300});
        press(wrapper, 1, 400);
        release(wrapper, 1);
        await nextTick();

        expect(wrapper.emitted("gesture-start")).toBeUndefined();
        expect(panelSizes(wrapper)).toEqual(before);
    });

    it("垂直方向使用高度，非法 sashSizes 明确诊断并回退到 1px", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const wrapper = mountSplitter(FREE_PANELS, {
            direction: "vertical",
            sashSizes: [Number.NaN, -2, 9],
        });
        await nextTick();

        expect(panelSizes(wrapper, "height")).toEqual(FREE_SIZES);
        expect(panelSizes(wrapper, "width")).toEqual([Number.NaN, Number.NaN, Number.NaN]);
        const [first, second] = sashElements(wrapper);
        expect(first?.style.height).toBe("1px");
        expect(second?.style.height).toBe("1px");
        expect(first?.getAttribute("aria-orientation")).toBe("horizontal");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("sashSizes[0]"));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("sashSizes[1]"));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("extra entries are ignored"));
    });

    it("同页实例的 DOM id 与 aria-controls 唯一，手势仍使用宿主语义 id", async () => {
        const Twin = defineComponent({
            render: () => h("div", [h(Splitter, {panels: FREE_PANELS}), h(Splitter, {panels: FREE_PANELS})]),
        });
        const wrapper = mountTemplate(Twin);
        await nextTick();
        const ids = panelElements(wrapper).map((panel) => panel.id);
        expect(new Set(ids).size).toBe(ids.length);
        const controls = wrapper.findAll("[role=separator]").map((sash) => sash.attributes("aria-controls"));
        expect(new Set(controls).size).toBe(controls.length);
        expect(wrapper.findAll("[data-sash]").map((sash) => sash.attributes("data-sash"))).toEqual([
            "panels:0", "panels:1", "panels:0", "panels:1",
        ]);

        const first = wrapper.findAllComponents(Splitter)[0]!;
        const sash = first.findAll("[data-sash]")[0]!.element as HTMLElement;
        pressKey(sash, "ArrowRight");
        pressKey(sash, "ArrowRight", {type: "keyup"});
        await nextTick();

        expect(first.emitted("gesture-end")?.[0]?.[0]).toMatchObject({sash: "outline~editor", sizesPx: [210, 288, 200]});
    });

    it("同页多个与嵌套的 Splitter 互不串手势", async () => {
        const Twin = defineComponent({
            render() {
                return h("div", [
                    h(Splitter, {panels: FREE_PANELS}),
                    h(Splitter, {panels: FREE_PANELS}, {
                        "panel-outline": () => h(Splitter, {panels: FREE_PANELS}),
                    }),
                ]);
            },
        });
        const wrapper = mountTemplate(Twin);
        await nextTick();
        const splitters = wrapper.findAllComponents(Splitter);
        const inner = splitters.at(-1)!;
        const innerSash = inner.findAll("[data-sash]")[0]!.element as HTMLElement;

        pressKey(innerSash, "ArrowRight");
        pressKey(innerSash, "ArrowRight", {type: "keyup"});
        await nextTick();

        expect(inner.emitted("gesture-end")).toHaveLength(1);
        expect(splitters[0]!.emitted("gesture-end")).toBeUndefined();
        expect(splitters[0]!.emitted("gesture-start")).toBeUndefined();
    });
});

describe("splitter 程序发布尺寸", () => {
    it("发布尺寸立即改变呈现，且不是用户提交", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sizesPx: [300, 300, 100]});
        await nextTick();

        expect(panelSizes(wrapper)).toEqual([300, 300, 100]);
        expect(wrapper.emitted("layout")).toBeUndefined();
        for (const event of GESTURE_EVENTS) expect(wrapper.emitted(event), event).toBeUndefined();
    });

    it("等值发布不重放，也不重挂面板", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sizesPx: FREE_SIZES});
        await nextTick();
        const panels = panelElements(wrapper);

        await wrapper.setProps({sizesPx: [...FREE_SIZES]});
        await nextTick();

        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
        expect(panelElements(wrapper)).toEqual(panels);
        expect(wrapper.emitted("layout")).toBeUndefined();
        for (const event of GESTURE_EVENTS) expect(wrapper.emitted(event), event).toBeUndefined();
    });

    it("受控呈现以发布值为准，组件不自行夹取约束", async () => {
        const wrapper = mountSplitter(CONSTRAINED_PANELS, {sizesPx: [2, 30, 68]});
        await nextTick();

        expect(panelSizes(wrapper)).toEqual([2, 30, 68]);
        const [firstSash] = sashElements(wrapper);
        // 约束只作为可访问性范围发布，单位是 px：min 来自声明，now 来自当前呈现
        expect(firstSash?.getAttribute("aria-valuemin")).toBe("150");
        expect(firstSash?.getAttribute("aria-valuenow")).toBe("2");
        // 没有注入文字：读屏文字用自带的源语言（英文）目录（nested-grid 输出 143）。
        expect(firstSash?.getAttribute("aria-valuetext")).toBe("2 pixels");
    });

    it("发布的收起状态与呈现、可访问性一致", async () => {
        const panels: SplitterPanelConfig[] = [
            {
                id: "outline",
                defaultSizePx: 200,
                minSizePx: 150,
                sizing: "fixed",
                collapse: {collapsedSize: 0, restoreSize: 180, collapseThreshold: 24, expandThreshold: 24, collapsed: true},
            },
            {id: "editor", defaultSizePx: 300},
            {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
        ];
        const wrapper = mountSplitter(panels, {sizesPx: [0, 498, 200]});
        await nextTick();

        const [outline] = panelElements(wrapper);
        expect(outline?.getAttribute("data-state")).toBe("collapsed");
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        const [firstSash] = sashElements(wrapper);
        expect(firstSash?.getAttribute("aria-valuetext")).toBe("Collapsed");
        expect(firstSash?.getAttribute("aria-label")).toBe("Resize width between outline and editor");
        expect(firstSash?.getAttribute("aria-valuenow")).toBe("0");
    });

    it("分隔线的显示名（nested-grid 输出 152）：面板配置的 label 代进读屏名称，没给或空串时用面板 id", async () => {
        const wrapper = mountSplitter([
            {id: "outline", label: "大纲", defaultSizePx: 200},
            {id: "editor", label: "", defaultSizePx: 300},
            {id: "inspector", defaultSizePx: 200},
        ]);
        await nextTick();
        const [first, second] = sashElements(wrapper);
        expect(first?.getAttribute("aria-label")).toBe("Resize width between 大纲 and editor");
        expect(second?.getAttribute("aria-label")).toBe("Resize width between editor and inspector");
    });

    it("面板的 label 挂载后改了，读屏名称跟着变；竖向分栏念高度", async () => {
        const wrapper = mountSplitter([{id: "top", label: "上", defaultSizePx: 200}, {id: "bottom", defaultSizePx: 300}], {direction: "vertical"});
        await nextTick();
        expect(sashElements(wrapper)[0]?.getAttribute("aria-label")).toBe("Resize height between 上 and bottom");
        await wrapper.setProps({panels: [{id: "top", label: "顶部", defaultSizePx: 200}, {id: "bottom", label: "底部", defaultSizePx: 300}]});
        await nextTick();
        expect(sashElements(wrapper)[0]?.getAttribute("aria-label")).toBe("Resize height between 顶部 and 底部");
    });

    it("程序发布尺寸不重挂叶内容", async () => {
        const mounts: string[] = [];
        const Leaf = defineComponent({
            props: {label: {type: String, required: true}},
            setup(props) {
                onMounted(() => mounts.push(props.label));
                return () => h("div", {class: "leaf-marker"}, props.label);
            },
        });
        const Host = defineComponent({
            props: {sizes: {type: Array as () => readonly number[], default: undefined}},
            setup(props) {
                return () => h(Splitter, {panels: FREE_PANELS, sizesPx: props.sizes}, {
                    "panel-outline": () => h(Leaf, {label: "outline"}),
                    "panel-editor": () => h(Leaf, {label: "editor"}),
                    "panel-inspector": () => h(Leaf, {label: "inspector"}),
                });
            },
        });
        const wrapper = mountTemplate(Host, {sizes: FREE_SIZES});
        await nextTick();
        const before = wrapper.findAll(".leaf-marker").map((node) => node.element);

        await wrapper.setProps({sizes: [300, 200, 200]});
        await nextTick();
        await nextTick();

        expect(mounts).toEqual(["outline", "editor", "inspector"]);
        expect(wrapper.findAll(".leaf-marker").map((node) => node.element)).toEqual(before);
        expect(panelSizes(wrapper.findComponent(Splitter))).toEqual([300, 200, 200]);
    });
});

/** 设备像素对齐在渲染后的一帧里结算：改 dpr 后触发一次窗口 resize 即可重算。 */
async function settleSnap(): Promise<void> {
    window.dispatchEvent(new Event("resize"));
    await nextFrame();
}

/**
 * 装饰带的纯几何：厚度固定目标 3px，落位被前后相邻的当前呈现夹住。
 * 「收起边界上被裁细」的旧行为是起点越出了可用范围，这里把可用范围钉成硬边界。
 */
/**
 * 收起与展开的过渡：尺寸会变的面板都带 `data-animating`，各自的尺寸过渡结束才摘掉；容器与手势不过渡。
 * happy-dom 没有布局也没有过渡，这里测的是组件给出的标记与它的生命期；浏览器在过渡走完时发的 `transitionend` 由测试照样发给面板。
 * 每一帧各面板之和等于容器是浏览器里量的（Lab 场景）。
 * 时长读 `--nb-layout-motion-move`（样式用的同一个变量），测试写在根的行内样式上取短值，等标记摘掉而不是等固定时长。
 */
describe("splitter 收起与展开的过渡", () => {
    const MOTION_MS = 40;

    function sidebarPanels(collapsed: boolean): SplitterPanelConfig[] {
        return [
            {id: "canvas", defaultSizePx: 700},
            {
                id: "sidebar",
                defaultSizePx: 320,
                minSizePx: 200,
                sizing: "fixed",
                collapse: {collapsedSize: 0, restoreSize: 320, collapseThreshold: 24, expandThreshold: 24, collapsed},
            },
        ];
    }

    /** 三栏：只有 outline 收起，inspector 的尺寸不变。 */
    function threePanels(collapsed: boolean): SplitterPanelConfig[] {
        return [
            {id: "outline", defaultSizePx: 200, minSizePx: 150, sizing: "fixed", collapse: {collapsedSize: 0, restoreSize: 200, collapseThreshold: 24, expandThreshold: 24, collapsed}},
            {id: "editor", defaultSizePx: 300},
            {id: "inspector", defaultSizePx: 200, sizing: "fixed"},
        ];
    }

    /** 每块面板放一个能聚焦的按钮当内容，停放读的是它外面那一层。 */
    function leafSlots(panels: readonly SplitterPanelConfig[]): Record<string, () => unknown> {
        return Object.fromEntries(panels.map((panel) => [`panel-${panel.id}`, () => h("button", {"data-leaf": panel.id}, panel.id)]));
    }

    function mountMotion(panels: SplitterPanelConfig[], extra: ExtraProps & Record<string, unknown> = {}, motionMs = MOTION_MS): VueWrapper {
        const wrapper = mount(Splitter, {
            attachTo: attachContainer(),
            props: {panels, ...extra},
            attrs: {style: `--nb-layout-motion-move: ${motionMs}ms`},
            slots: leafSlots(panels),
        });
        wrappers.push(wrapper);
        return wrapper;
    }

    function animatingIds(wrapper: VueWrapper): string[] {
        return panelElements(wrapper).filter((panel) => panel.hasAttribute("data-animating")).map((panel) => panel.dataset.panelId!);
    }

    /** 浏览器在一项过渡走完时发给那个元素的事件；happy-dom 没有 `TransitionEvent`，补上 `propertyName`。 */
    function transitionEnd(target: Element, propertyName = "flex-basis"): void {
        target.dispatchEvent(Object.assign(new Event("transitionend", {bubbles: true}), {propertyName}));
    }

    function panelById(wrapper: VueWrapper, id: string): HTMLElement {
        return panelElements(wrapper).find((panel) => panel.dataset.panelId === id)!;
    }

    /** 面板内容的外层（插槽内容的父元素）：停放、尺寸锁住时读它。 */
    function contentOf(wrapper: VueWrapper, id: string): HTMLElement {
        return wrapper.find(`[data-leaf="${id}"]`).element.parentElement!;
    }

    /** 用户看得到的停放：不可交互（在 inert 的子树里）、隐藏、内容的主轴尺寸，以及没写死尺寸的那一头。 */
    function contentState(wrapper: VueWrapper, id: string): {inert: boolean; hidden: boolean; width: string; free: string} {
        const content = contentOf(wrapper, id);
        return {
            inert: wrapper.find(`[data-leaf="${id}"]`).element.closest("[inert]") !== null,
            hidden: content.style.visibility === "hidden",
            width: content.style.width,
            free: content.style.left === "auto" ? "left" : content.style.right === "auto" ? "right" : "",
        };
    }

    /** 带标记的面板各自走完过渡（同浏览器）之后，标记都摘掉。 */
    async function settled(wrapper: VueWrapper): Promise<void> {
        for (const id of animatingIds(wrapper)) transitionEnd(panelById(wrapper, id));
        await vi.waitFor(() => expect(animatingIds(wrapper)).toEqual([]));
    }

    it("独立模式：收起时让出空间的面板与吸收空间的相邻面板都带标记，时长到了一起摘掉", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();
        expect(panelSizes(wrapper)).toEqual([699, 320]);
        expect(animatingIds(wrapper)).toEqual([]);

        await wrapper.setProps({panels: sidebarPanels(true)});

        expect(panelSizes(wrapper)).toEqual([1019, 0]);
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);
        await settled(wrapper);
    });

    it("独立模式：展开时同样两块一起带标记", async () => {
        const wrapper = mountMotion(sidebarPanels(true));
        await nextTick();
        expect(panelSizes(wrapper)).toEqual([1019, 0]);

        await wrapper.setProps({panels: sidebarPanels(false)});

        expect(panelSizes(wrapper)).toEqual([699, 320]);
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);
        await settled(wrapper);
    });

    it("尺寸没变的面板不带标记：三栏收起 outline，inspector 不在其中", async () => {
        const wrapper = mountMotion(threePanels(false));
        await nextTick();

        await wrapper.setProps({panels: threePanels(true)});

        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        expect(animatingIds(wrapper)).toEqual(["outline", "editor"]);
        await settled(wrapper);
    });

    it("受控模式：宿主同一轮翻收起并发布新尺寸，变了的面板带标记", async () => {
        const wrapper = mountMotion(sidebarPanels(false), {sizesPx: [699, 320]});
        await nextTick();

        await wrapper.setProps({panels: sidebarPanels(true), sizesPx: [1019, 0]});

        expect(panelSizes(wrapper)).toEqual([1019, 0]);
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);
        await settled(wrapper);
    });

    it("受控模式：宿主只改尺寸、没翻收起时不过渡（容器尺寸变化走的就是这条）", async () => {
        const wrapper = mountMotion(sidebarPanels(false), {sizesPx: [699, 320]});
        await nextTick();

        await wrapper.setProps({sizesPx: [899, 320]});

        expect(panelSizes(wrapper)).toEqual([899, 320]);
        expect(animatingIds(wrapper)).toEqual([]);
    });

    it("摘掉标记之后尺寸再变不过渡：独立模式改声明尺寸，受控模式改发布尺寸", async () => {
        const independent = mountMotion(sidebarPanels(false));
        await nextTick();
        await independent.setProps({panels: sidebarPanels(true)});
        await settled(independent);
        const resized = sidebarPanels(true);
        resized[0]!.defaultSizePx = 900;
        resized[1]!.defaultSizePx = 100;
        await independent.setProps({panels: resized});
        expect(panelSizes(independent)).toEqual([999, 0]);
        expect(animatingIds(independent)).toEqual([]);

        const controlled = mountMotion(sidebarPanels(false), {sizesPx: [699, 320]});
        await nextTick();
        await controlled.setProps({panels: sidebarPanels(true), sizesPx: [1019, 0]});
        await settled(controlled);
        await controlled.setProps({sizesPx: [1219, 0]});
        expect(animatingIds(controlled)).toEqual([]);
    });

    it("手势进行中宿主跟着预览翻收起并发布尺寸：不过渡", async () => {
        const wrapper = mountMotion(COLLAPSIBLE_PANELS, {sizesPx: FREE_SIZES});
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, -150);
        await nextFrame();
        await wrapper.setProps({panels: threePanels(true), sizesPx: [0, 498, 200]});

        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        expect(animatingIds(wrapper)).toEqual([]);
        release(wrapper, 0, -150);
        await nextTick();
        expect(animatingIds(wrapper)).toEqual([]);
    });

    it("手势落账时宿主在 gesture-end 里才翻收起并发布尺寸：不过渡", async () => {
        let host: VueWrapper | null = null;
        const wrapper = mountMotion(threePanels(false), {
            sizesPx: FREE_SIZES,
            onGestureEnd: () => {
                void host!.setProps({panels: threePanels(true), sizesPx: [0, 498, 200]});
            },
        });
        host = wrapper;
        await nextTick();
        stubSashRects(wrapper);

        await dragSash(wrapper, 0, -150);

        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        expect(animatingIds(wrapper)).toEqual([]);
    });

    it("过了时长也等每块面板自己的尺寸过渡结束才摘：主线程忙、过渡晚起步时不在终点前跳过去", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();
        await wrapper.setProps({panels: sidebarPanels(true)});
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);

        // 这里要证明的就是“时长过去了标记还在”，只能真的等过时长；兜底在两倍时长加 200 毫秒之后，不会先到。
        await new Promise((resolve) => setTimeout(resolve, MOTION_MS * 2));
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);

        // 面板里的内容冒上来的、面板上别的属性的过渡结束，都不算 canvas 尺寸到位：sidebar 走完后 canvas 仍在等。
        const inner = document.createElement("div");
        panelById(wrapper, "canvas").append(inner);
        transitionEnd(inner);
        transitionEnd(panelById(wrapper, "canvas"), "opacity");
        transitionEnd(panelById(wrapper, "sidebar"), "width");
        await nextTick();
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);

        transitionEnd(panelById(wrapper, "canvas"));
        await nextTick();
        expect(animatingIds(wrapper)).toEqual([]);
    });

    it("过渡没跑起来、等不到 transitionend 时，兜底计时到了也摘掉", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();
        await wrapper.setProps({panels: sidebarPanels(true)});
        expect(animatingIds(wrapper)).toEqual(["canvas", "sidebar"]);

        await vi.waitFor(() => expect(animatingIds(wrapper)).toEqual([]), {timeout: 2000});
        expect(wrapper.emitted("motion-end")).toEqual([[["canvas", "sidebar"]]]);
    });

    it("减少动效（时长为 0）时不过渡，不发开始、渲染之后发一次结束；收到零的面板当场停放", async () => {
        const wrapper = mountMotion(sidebarPanels(false), {}, 0);
        await nextTick();

        await wrapper.setProps({panels: sidebarPanels(true)});

        expect(panelSizes(wrapper)).toEqual([1019, 0]);
        expect(animatingIds(wrapper)).toEqual([]);
        // 不过渡也是一次落定：没有开始，新尺寸渲染之后发一次结束；只改尺寸（容器变化走的那条）不发。
        expect(wrapper.emitted("motion-start")).toBeUndefined();
        await nextTick();
        expect(wrapper.emitted("motion-end")).toEqual([[["canvas", "sidebar"]]]);
        expect(contentState(wrapper, "sidebar")).toEqual({inert: true, hidden: true, width: "320px", free: "right"});
        const resized = sidebarPanels(true);
        resized[0]!.defaultSizePx = 900;
        await wrapper.setProps({panels: resized});
        await nextTick();
        expect(wrapper.emitted("motion-end")).toHaveLength(1);
    });

    it("过渡开始与结束各通知一次，带上动的面板；过渡中又翻回去并进同一次", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();

        await wrapper.setProps({panels: sidebarPanels(true)});
        expect(wrapper.emitted("motion-start")).toEqual([[["canvas", "sidebar"]]]);
        expect(wrapper.emitted("motion-end")).toBeUndefined();

        await wrapper.setProps({panels: sidebarPanels(false)});
        expect(wrapper.emitted("motion-start")).toHaveLength(1);
        expect(wrapper.emitted("motion-end")).toBeUndefined();

        await settled(wrapper);
        expect(wrapper.emitted("motion-end")).toEqual([[["canvas", "sidebar"]]]);
    });

    it("收到零的面板停放：过渡里内容保持原尺寸、贴着在动的那条边，不可交互，走完才隐藏；吸收空间的邻居照常铺满", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();
        expect(contentState(wrapper, "sidebar")).toEqual({inert: false, hidden: false, width: "", free: ""});

        await wrapper.setProps({panels: sidebarPanels(true)});

        // 侧栏在右：动的是它的起点那条边，内容贴着起点（右边放开），整块滑出去。
        expect(contentState(wrapper, "sidebar")).toEqual({inert: true, hidden: false, width: "320px", free: "right"});
        expect(contentState(wrapper, "canvas")).toEqual({inert: false, hidden: false, width: "", free: ""});
        await settled(wrapper);
        expect(contentState(wrapper, "sidebar")).toEqual({inert: true, hidden: true, width: "320px", free: "right"});
    });

    it("从零展开：过渡里内容直接取终点尺寸，当场解除停放；走完回到铺满", async () => {
        const wrapper = mountMotion(sidebarPanels(false));
        await nextTick();
        await wrapper.setProps({panels: sidebarPanels(true)});
        await settled(wrapper);

        await wrapper.setProps({panels: sidebarPanels(false)});

        expect(contentState(wrapper, "sidebar")).toEqual({inert: false, hidden: false, width: "320px", free: "right"});
        await settled(wrapper);
        expect(contentState(wrapper, "sidebar")).toEqual({inert: false, hidden: false, width: "", free: ""});
    });

    it("在左边的面板收到零：动的是终点那条边，内容贴着它（左边放开）", async () => {
        const wrapper = mountMotion(threePanels(false));
        await nextTick();

        await wrapper.setProps({panels: threePanels(true)});

        expect(contentState(wrapper, "outline")).toEqual({inert: true, hidden: false, width: "200px", free: "left"});
        await settled(wrapper);
        expect(contentState(wrapper, "outline").hidden).toBe(true);
    });

    it("挂载时就声明收起到零的面板停放（没有过尺寸，内容不写死尺寸）", async () => {
        const wrapper = mountMotion(sidebarPanels(true));
        await nextTick();

        expect(panelSizes(wrapper)).toEqual([1019, 0]);
        expect(contentState(wrapper, "sidebar")).toEqual({inert: true, hidden: true, width: "", free: ""});
        expect(contentState(wrapper, "canvas").inert).toBe(false);
    });

    it("拖动预览收到零不停放，落账才停放；预览里内容保持最后的尺寸", async () => {
        const wrapper = mountMotion(COLLAPSIBLE_PANELS);
        await nextTick();
        stubSashRects(wrapper);

        press(wrapper, 0);
        move(wrapper, 0, -150);
        await nextFrame();
        expect(panelSizes(wrapper)).toEqual([0, 498, 200]);
        expect(contentState(wrapper, "outline")).toEqual({inert: false, hidden: false, width: "200px", free: "right"});

        release(wrapper, 0, -150);
        await nextTick();
        expect(contentState(wrapper, "outline")).toEqual({inert: true, hidden: true, width: "200px", free: "right"});
    });

    it("收起过渡进行中又开始拖动：标记立即去掉，跟手不过渡", async () => {
        const wrapper = mountMotion(threePanels(false), {}, 60_000);
        await nextTick();
        stubSashRects(wrapper);
        await wrapper.setProps({panels: threePanels(true)});
        expect(animatingIds(wrapper)).toEqual(["outline", "editor"]);

        press(wrapper, 1);
        move(wrapper, 1, 20);
        await nextFrame();

        expect(animatingIds(wrapper)).toEqual([]);
        // 过渡被手势打断也算结束：等着它的宿主（例如暂停了重算）照样收到。
        expect(wrapper.emitted("motion-end")).toEqual([[["outline", "editor"]]]);
        release(wrapper, 1, 20);
        await nextTick();
        expect(animatingIds(wrapper)).toEqual([]);
    });
});

/** 上下叠放、各自收到只剩标题行的分区：收着的分区 `locked`，宿主经标题按钮翻 `collapsed`。 */
describe("splitter 叠放分区的分隔线", () => {
    const HEADER = 28;

    function sections(state: readonly boolean[]): SplitterPanelConfig[] {
        return state.map((collapsed, index) => ({
            id: `s${index}`,
            defaultSizePx: 100,
            minSizePx: 60,
            collapse: {collapsedSize: HEADER, restoreSize: 100, collapseThreshold: 24, expandThreshold: 24, collapsed, locked: collapsed},
        }));
    }

    function sectionSizes(state: readonly boolean[]): number[] {
        const total = 400 - state.length + 1;
        const open = state.filter((collapsed) => !collapsed).length;
        const rest = total - state.filter(Boolean).length * HEADER;
        return state.map((collapsed) => collapsed ? HEADER : rest / open);
    }

    function stubVerticalSashRects(wrapper: VueWrapper): void {
        sashElements(wrapper).forEach((sash, index) => {
            stubRect(sash, {left: 0, top: 100 + index * 100, right: 300, bottom: 101 + index * 100});
        });
    }

    async function hover(wrapper: VueWrapper, index: number): Promise<void> {
        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 100 + index * 100 + 0.5));
        await nextTick();
    }

    it("两侧都收着且锁住：分隔线不可交互，悬停不亮也不换光标，拖动不开手势", async () => {
        const state = [true, true, false, false];
        const wrapper = mountSplitter(sections(state), {direction: "vertical", sizesPx: sectionSizes(state)});
        await nextTick();
        stubVerticalSashRects(wrapper);
        const sash = sashElements(wrapper)[0]!;

        await hover(wrapper, 0);
        rootElement(wrapper).dispatchEvent(pointer("pointerdown", 150, 100.5));
        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 140.5));
        await nextFrame();

        expect(sash.getAttribute("aria-disabled")).toBe("true");
        expect(sash.getAttribute("data-sash-hover")).toBeNull();
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBeNull();
        for (const name of GESTURE_EVENTS) expect(wrapper.emitted(name), name).toBeUndefined();
    });

    it("一侧还有能变的分区：分隔线照常悬停与开手势；只有锁着的分区挨着展开的那条线也不接手势", async () => {
        // s0 收着锁住、s1 s2 展开、s3 收着锁住：s1~s2 两侧都有展开的分区，能拖；s0~s1 前面只有 s0（锁住）、s2~s3 后面只有 s3（锁住），边界挪不动
        const state = [true, false, false, true];
        const wrapper = mountSplitter(sections(state), {direction: "vertical", sizesPx: sectionSizes(state)});
        await nextTick();
        stubVerticalSashRects(wrapper);
        const [first, middle, last] = sashElements(wrapper);

        expect(first?.getAttribute("aria-disabled")).toBe("true");
        expect(middle?.getAttribute("aria-disabled")).toBeNull();
        expect(last?.getAttribute("aria-disabled")).toBe("true");

        await hover(wrapper, 1);
        expect(middle?.getAttribute("data-sash-hover")).toBe("true");
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBe("ns-resize");
        rootElement(wrapper).dispatchEvent(pointer("pointerdown", 150, 200.5));
        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 220.5));
        await nextFrame();
        expect(wrapper.emitted("gesture-start")).toHaveLength(1);
    });

    it("线一侧紧挨着锁住的收起分区：位移穿过它传给更远的展开分区，两个方向都拖得动", async () => {
        // s0 展开、s1 收着锁住、s2 展开、s3 收着锁住：s0~s1 下面紧挨着锁住的 s1，往下拖要由 s2 让位，往上拖由 s2 吸收。
        const state = [false, true, false, true];
        const sizes = sectionSizes(state);
        const wrapper = mountSplitter(sections(state), {direction: "vertical", sizesPx: sizes});
        await nextTick();
        stubVerticalSashRects(wrapper);
        expect(sashElements(wrapper)[0]?.getAttribute("aria-disabled")).toBeNull();

        rootElement(wrapper).dispatchEvent(pointer("pointerdown", 150, 100.5));
        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 140.5));
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({sizesPx: [sizes[0]! + 40, HEADER, sizes[2]! - 40, HEADER]});

        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 70.5));
        await nextFrame();
        expect(wrapper.emitted("gesture-update")?.at(-1)?.[0]).toMatchObject({sizesPx: [sizes[0]! - 30, HEADER, sizes[2]! + 30, HEADER]});
        rootElement(wrapper).dispatchEvent(pointer("pointerup", 150, 70.5));
        await nextTick();
        expect(wrapper.emitted("gesture-end")).toHaveLength(1);
    });

    it("独立模式、按权重分配（侧栏分区的用法）：最上面那条线往下拖到底，锁住的分区下面那块展开的也收起，所有分区只剩标题行", async () => {
        const state = [false, true, false, true];
        const panels = sections(state).map((panel) => ({...panel, sizing: "weight" as const}));
        const wrapper = mountSplitter(panels, {direction: "vertical"});
        await nextTick();
        stubVerticalSashRects(wrapper);
        const total = panelSizes(wrapper, "height").reduce((sum, size) => sum + size, 0);

        rootElement(wrapper).dispatchEvent(pointer("pointerdown", 150, 100.5));
        rootElement(wrapper).dispatchEvent(pointer("pointermove", 150, 400.5));
        await nextFrame();
        expect(panelSizes(wrapper, "height")).toEqual([total - 3 * HEADER, HEADER, HEADER, HEADER]);
        rootElement(wrapper).dispatchEvent(pointer("pointerup", 150, 400.5));
        await nextTick();
        expect(wrapper.emitted("gesture-end")?.[0]?.[0]).toMatchObject({collapsed: {s2: true}});
    });

    it("宿主翻开一个分区后，挨着它的分隔线重新接手势", async () => {
        const wrapper = mountSplitter(sections([true, true, true, true]), {direction: "vertical", sizesPx: sectionSizes([true, true, true, true])});
        await nextTick();
        expect(sashElements(wrapper).map((sash) => sash.getAttribute("aria-disabled"))).toEqual(["true", "true", "true"]);

        const next = [true, true, false, false];
        await wrapper.setProps({panels: sections(next), sizesPx: sectionSizes(next)});

        expect(sashElements(wrapper).map((sash) => sash.getAttribute("aria-disabled"))).toEqual(["true", "true", null]);
    });
});

describe("装饰带的可用范围与对齐位移", () => {
    it("1px 接缝两侧有空间时居中且厚度 3px，7px 接缝也不会把装饰一起变粗", () => {
        expect(sashBandBox({sashPx: 1, beforePx: 200, afterPx: 298})).toEqual({startPx: -1, thicknessPx: 3});
        expect(sashBandBox({sashPx: 7, beforePx: 200, afterPx: 298})).toEqual({startPx: 2, thicknessPx: 3});
    });

    it("收起边界（前邻 0px）向内贴边，厚度仍是完整 3px", () => {
        // 旧行为到这里仍是 start=-1：那 1px 落在分隔盒之外，被祖先的 overflow-hidden 裁成 2px
        expect(sashBandBox({sashPx: 1, beforePx: 0, afterPx: 498})).toEqual({startPx: 0, thicknessPx: 3});
    });

    it("后邻 0px 时同样贴边，起点不再越过已收起的一侧", () => {
        expect(sashBandBox({sashPx: 1, beforePx: 200, afterPx: 0})).toEqual({startPx: -2, thicknessPx: 3});
    });

    it("两侧都没有空间时厚度退回可用空间，最多是接缝本身", () => {
        expect(sashBandBox({sashPx: 1, beforePx: 0, afterPx: 0})).toEqual({startPx: 0, thicknessPx: 1});
        expect(sashBandBox({sashPx: 1, beforePx: 0, afterPx: 1})).toEqual({startPx: 0, thicknessPx: 2});
        expect(sashBandBox({sashPx: 7, beforePx: 0, afterPx: 0})).toEqual({startPx: 2, thicknessPx: 3});
    });

    it("先对齐、再夹：可用范围优先于设备像素网格", () => {
        expect(sashBandBox({sashPx: 1, beforePx: 200, afterPx: 298, alignStart: (start) => start + 0.25}))
            .toEqual({startPx: -0.75, thicknessPx: 3});
        expect(sashBandBox({sashPx: 1, beforePx: 0, afterPx: 498, alignStart: (start) => start - 0.4}))
            .toEqual({startPx: 0, thicknessPx: 3});
    });

    it("非法输入不画线", () => {
        expect(sashBandBox({sashPx: 0, beforePx: 200, afterPx: 200})).toBeNull();
        expect(sashBandBox({sashPx: Number.NaN, beforePx: 200, afterPx: 200})).toBeNull();
        expect(sashBandBox({sashPx: 1, beforePx: -1, afterPx: 200})).toBeNull();
        expect(sashBandBox({sashPx: 1, beforePx: 200, afterPx: Number.POSITIVE_INFINITY})).toBeNull();
        expect(sashBandBox({sashPx: 1, beforePx: 200, afterPx: 200, alignStart: () => Number.NaN})).toBeNull();
    });
});

describe("分界线像素对齐", () => {
    it("半像素上的接缝只移动装饰带，不移动命中盒", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const line = lineElement(sash);

        stubRect(sash, {left: 400.4, top: 0, right: 401.4, bottom: 300});
        await settleSnap();

        // 居中时近端边在 399.4，吸到整像素 399：起点 -1.4，厚度仍是 3
        expect(line.style.width).toBe("3px");
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1.4);
        // 交叉轴不写内联：两端由样式按 data-axis 贴满分隔盒（不再靠负 inset 外扩）
        expect(line.dataset.axis).toBe("width");
        expect(line.style.top).toBe("");
        expect(line.style.bottom).toBe("");
        // 接缝自己不动：模型里仍是 1px，命中盒也仍在 400.4
        expect(sash.style.transform).toBe("");
        expect(sash.style.width).toBe("1px");
        expect(sash.getBoundingClientRect().left).toBe(400.4);

        // 再次结算不回跳
        await settleSnap();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1.4);
    });

    it.each([1, 2, 3])("设备像素比 %d、接缝在整像素上：装饰带在接缝两侧各多 1px，两边都在设备像素上", async (dpr) => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        Object.defineProperty(window, "devicePixelRatio", {value: dpr, configurable: true});
        stubRect(sash, {left: 400, top: 0, right: 401, bottom: 300});
        await settleSnap();

        expect(lineElement(sash).style.left).toBe("-1px");
        expect(lineElement(sash).style.width).toBe("3px");
        expect(sash.querySelector<HTMLElement>(".sash-seam")!.style.left).toBe("0px");
    });

    it("dpr 1.25 上装饰带吸到设备像素网格，命中仍按逻辑盒", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[1]!;
        const line = lineElement(sash);

        Object.defineProperty(window, "devicePixelRatio", {value: 1.25, configurable: true});
        stubRect(sash, {left: 600, top: 0, right: 601, bottom: 300});
        await settleSnap();

        // 居中时近端边 599 × 1.25 = 748.75 → 749 → 599.2：起点 -1 + 0.2
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-0.8);
        expect(line.style.width).toBe("3px");
        expect(sash.style.transform).toBe("");
        expect(sash.style.width).toBe("1px");

        // 装饰带的位移没有把命中带一起挪走：逻辑盒内的按下仍命中同一条分隔线
        press(wrapper, 1, 600.5);
        expect(wrapper.emitted("gesture-start")?.[0]?.[0]).toMatchObject({sash: "editor~inspector"});
    });

    it("7px 接缝的装饰仍是 3px 并留在接缝内，接缝自身不动", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sashSizes: [7, 1]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const line = lineElement(sash);

        stubRect(sash, {left: 200, top: 0, right: 207, bottom: 300});
        await settleSnap();

        // 旧行为是线盒 + 两侧各 1px 外扩 = 9px：装饰厚度不该跟着 sashSize 变
        expect(line.style.width).toBe("3px");
        const start = Number.parseFloat(line.style.left);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(start + 3).toBeLessThanOrEqual(7);
        expect(sash.style.width).toBe("7px");
    });

    it("收起边界上装饰带向内贴边，不落在分隔盒之外被裁细", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS, {sizesPx: [0, 498, 200]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const line = lineElement(sash);

        // 近端边想吸到分隔盒左边的整像素，但前邻是 0px：起点只能从分隔盒起点开始
        stubRect(sash, {left: 320.4, top: 0, right: 321.4, bottom: 300});
        await settleSnap();

        expect(Number.parseFloat(line.style.left)).toBe(0);
        expect(line.style.width).toBe("3px");
        // 完整落在盒内：起点 + 厚度不超出接缝与后邻组成的可用范围
        expect(Number.parseFloat(line.style.left) + Number.parseFloat(line.style.width)).toBeLessThanOrEqual(1 + 498);
    });

    it("呈现尺寸变化后自己重排：前邻展开，装饰带回到居中位置", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS, {sizesPx: [0, 498, 200]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const line = lineElement(sash);

        stubRect(sash, {left: 320.4, top: 0, right: 321.4, bottom: 300});
        await settleSnap();
        expect(Number.parseFloat(line.style.left)).toBe(0);

        // 不派发 resize：只发布新尺寸，可用范围变化本身就要触发重排
        await wrapper.setProps({sizesPx: [180, 318, 200]});
        await nextTick();
        await nextFrame();

        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1.4);
        expect(line.style.width).toBe("3px");
    });

    it("垂直方向装饰带写 top/height，交叉轴仍铺满分隔盒", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {direction: "vertical"});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const line = lineElement(sash);

        stubRect(sash, {left: 0, top: 100.4, right: 700, bottom: 101.4});
        await settleSnap();

        expect(line.style.height).toBe("3px");
        expect(Number.parseFloat(line.style.top)).toBeCloseTo(-1.4);
        expect(line.dataset.axis).toBe("height");
        expect(line.style.left).toBe("");
        expect(line.style.right).toBe("");
        expect(line.style.width).toBe("");
    });
});

describe("静止接缝（常驻的 1px 分界线）", () => {
    it("接缝画在自己的盒上，不改命中盒、面板分配与自己的布局", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;

        stubRect(sash, {left: 400, top: 0, right: 401, bottom: 300});
        await settleSnap();

        // 线盒 [400, 401] 本来就落在整像素边界上：接缝原地不动，厚度 1px
        expect(seam.style.left).toBe("0px");
        expect(seam.style.width).toBe("1px");
        // 交叉轴不写内联：两端由样式按 data-axis 取 `--nb-layout-splitter-seam-inset`（缺省 0，铺满；开放式分割线时缩进）
        expect(seam.dataset.axis).toBe("width");
        expect(seam.style.top).toBe("");
        expect(seam.style.bottom).toBe("");
        // 装饰层是绝对定位的裸元素：接缝自身的布局盒、命中盒与面板分配都不受影响
        expect(sash.style.width).toBe("1px");
        expect(sash.style.transform).toBe("");
        expect(panelSizes(wrapper)).toEqual(FREE_SIZES);
    });

    it("不在整像素上的接缝吸到近端边的设备像素，装饰带跟着它、两侧各多 1px", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;
        const line = lineElement(sash);

        stubRect(sash, {left: 400.4, top: 0, right: 401.4, bottom: 300});
        await settleSnap();

        // 中心 400.9 上的 1px 线要边缘落在整像素上才是实的：400.9 − 0.5 取整 = 400
        expect(Number.parseFloat(seam.style.left)).toBeCloseTo(-0.4);
        expect(400.4 + Number.parseFloat(seam.style.left)).toBeCloseTo(400);
        expect(seam.style.width).toBe("1px");
        // 装饰带 [399, 402] 包着接缝 [400, 401]
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1.4);
        expect(line.style.width).toBe("3px");
    });

    it("缩放容器的静止接缝仍以本地 1px 厚度对齐近端边", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;
        stubRect(sash, {left: 400.2, top: 0, right: 402.2, bottom: 600});
        await settleSnap();
        // 视口近端边吸到整像素：400.2 + (-0.1 × 2) = 400；缺 /scale 会得到 -0.2。
        expect(Number.parseFloat(seam.style.left)).toBeCloseTo(-0.1);
        expect(400.2 + Number.parseFloat(seam.style.left) * 2).toBeCloseTo(400);
        expect(seam.style.width).toBe("1px");
    });

    it("滚动包着分隔线的元素才重新对齐：网格里面的滚动不挪分隔线，不重量", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[1]!;
        const line = lineElement(sash);
        Object.defineProperty(window, "devicePixelRatio", {value: 1.25, configurable: true});
        stubRect(sash, {left: 600.2, top: 0, right: 601.2, bottom: 300});
        await settleSnap();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1);

        // 分隔线换了位置（近端边 599 → 599.2，起点 −0.8）：面板里滚动挪不动它，不重新对齐；包着网格的元素滚动挪得动，重新对齐。
        stubRect(sash, {left: 600, top: 0, right: 601, bottom: 300});
        panelElements(wrapper)[0]!.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1);
        rootElement(wrapper).parentElement!.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-0.8);
    });

    it("网格在 Shadow DOM 里：文档滚动、包着宿主的元素滚动照样重新对齐", async () => {
        const outer = attachContainer();
        const host = document.createElement("div");
        outer.append(host);
        const mountPoint = document.createElement("div");
        host.attachShadow({mode: "open"}).append(mountPoint);
        const wrapper = mount(Splitter, {attachTo: mountPoint, props: {panels: FREE_PANELS}});
        wrappers.push(wrapper);
        await nextTick();
        const sash = sashElements(wrapper)[1]!;
        const line = lineElement(sash);
        Object.defineProperty(window, "devicePixelRatio", {value: 1.25, configurable: true});
        stubRect(sash, {left: 600.2, top: 0, right: 601.2, bottom: 300});
        await settleSnap();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1);

        stubRect(sash, {left: 600, top: 0, right: 601, bottom: 300});
        document.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-0.8);
        stubRect(sash, {left: 600.2, top: 0, right: 601.2, bottom: 300});
        outer.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(Number.parseFloat(line.style.left)).toBeCloseTo(-1);
    });

    it("dpr 1.25 上近端边落在设备像素边界上，厚度仍是 CSS px 的 1", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        const sash = sashElements(wrapper)[1]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;

        Object.defineProperty(window, "devicePixelRatio", {value: 1.25, configurable: true});
        stubRect(sash, {left: 600.2, top: 0, right: 601.2, bottom: 300});
        await settleSnap();

        // 中心 600.7 × 1.25 = 750.875，减半个设备像素后取整 = 750 → 视口 600
        expect(Number.parseFloat(seam.style.left)).toBeCloseTo(-0.2);
        expect((600.2 + Number.parseFloat(seam.style.left)) * 1.25).toBeCloseTo(750);
        // 主题里每条边框都是 1 CSS px：接缝不按设备像素换厚度（1.25 上不会缩成 0.8）
        expect(seam.style.width).toBe("1px");
    });

    it("7px 接缝里接缝居中且仍是 1px，不跟着接缝一起变粗", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {sashSizes: [7, 1]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;

        stubRect(sash, {left: 200, top: 0, right: 207, bottom: 300});
        await settleSnap();

        expect(seam.style.width).toBe("1px");
        expect(Number.parseFloat(seam.style.left)).toBeCloseTo(3);
        // 完整落在接缝盒内，两侧各留 3px：它标记的是中心边界，不填满整个接缝
        expect(Number.parseFloat(seam.style.left) + Number.parseFloat(seam.style.width)).toBeLessThanOrEqual(7);
        expect(Number.parseFloat(seam.style.left)).toBeGreaterThan(0);
    });

    it("相邻面板收起时接缝仍标在边界上，贴边的是装饰带不是接缝", async () => {
        const wrapper = mountSplitter(COLLAPSIBLE_PANELS, {sizesPx: [0, 498, 200]});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;
        const line = lineElement(sash);

        stubRect(sash, {left: 320.4, top: 0, right: 321.4, bottom: 300});
        await settleSnap();

        // 接缝只认自己的盒：前邻 0px 也不把它推离边界（近端边仍吸到 320）
        expect(Number.parseFloat(seam.style.left)).toBeCloseTo(-0.4);
        // 装饰带被可用范围夹到盒起点，才不会越出分隔盒被祖先裁细
        expect(Number.parseFloat(line.style.left)).toBe(0);
    });

    it("垂直方向写 top/height，交叉轴铺满分隔盒", async () => {
        const wrapper = mountSplitter(FREE_PANELS, {direction: "vertical"});
        await nextTick();
        const sash = sashElements(wrapper)[0]!;
        const seam = sash.querySelector<HTMLElement>(".sash-seam")!;

        stubRect(sash, {left: 0, top: 100.4, right: 700, bottom: 101.4});
        await settleSnap();

        expect(seam.style.height).toBe("1px");
        expect(Number.parseFloat(seam.style.top)).toBeCloseTo(-0.4);
        expect(seam.dataset.axis).toBe("height");
        expect(seam.style.left).toBe("");
        expect(seam.style.right).toBe("");
        expect(seam.style.width).toBe("");
    });
});

describe("悬停显现与光标所有权", () => {
    it("命中先给光标，停留满 250ms 才显示线，离开即淡出并放开光标", async () => {
        // test-lint-allow fake-timer: 停留计时用窗口的 setTimeout，没有注入时钟的入口；finally 里换回真计时器
        vi.useFakeTimers();
        try {
            const wrapper = mountSplitter(FREE_PANELS);
            await nextTick();
            stubSashRects(wrapper);
            const sash = sashElements(wrapper)[0]!;

            rootElement(wrapper).dispatchEvent(pointer("pointermove", SASH_CENTER(0), 150));
            await nextTick();

            expect(sash.getAttribute("data-sash-hover")).toBe("true");
            expect(sash.getAttribute("data-sash-revealed")).toBeNull();
            // 装饰带常驻且状态不写进 DOM 样式：显隐由 scoped CSS 按上面这些状态属性选择
            expect(lineElement(sash).style.opacity).toBe("");
            expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBe("ew-resize");

            await vi.advanceTimersByTimeAsync(SASH_HOVER_DELAY_MS);
            await nextTick();
            expect(sash.getAttribute("data-sash-revealed")).toBe("true");

            sash.dispatchEvent(pointer("pointerleave", SASH_CENTER(0), 150));
            await nextTick();
            expect(sash.getAttribute("data-sash-hover")).toBeNull();
            expect(sash.getAttribute("data-sash-revealed")).toBeNull();
            expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("未满停留时长就按下：立即全亮成 active，松手后仍悬停则保持显示", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const sash = sashElements(wrapper)[0]!;

        press(wrapper, 0);
        await nextTick();
        expect(sash.getAttribute("data-sash-active")).toBe("true");
        expect(sash.getAttribute("data-sash-revealed")).toBe("true");

        release(wrapper, 0);
        await nextTick();
        expect(sash.getAttribute("data-sash-active")).toBeNull();
        // 松手时指针仍在线盒上：不重新等待停留时长
        expect(sash.getAttribute("data-sash-revealed")).toBe("true");
    });

    it("按住拖出线盒（Spec ui/nested-grid 输出 14）：active 与全亮都保持，不跟着悬停淡出", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const sash = sashElements(wrapper)[0]!;

        press(wrapper, 0);
        await nextTick();
        // 离命中带 100px：没按着时这一下就淡出、放开光标。
        move(wrapper, 0, 100);
        await nextFrame();
        expect(sash.getAttribute("data-sash-active")).toBe("true");
        expect(sash.getAttribute("data-sash-revealed")).toBe("true");
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBe("ew-resize");
        release(wrapper, 0, 100);
        await nextTick();
        expect(sash.getAttribute("data-sash-active")).toBeNull();
        expect(sash.getAttribute("data-sash-revealed")).toBeNull();
    });

    it.each([
        ["窗口失焦", async (): Promise<void> => void window.dispatchEvent(new Event("blur")), async (): Promise<void> => undefined],
        ["禁用", async (wrapper: VueWrapper): Promise<void> => void await wrapper.setProps({disabled: true}), async (wrapper: VueWrapper): Promise<void> => void await wrapper.setProps({disabled: false})],
    ] as const)("悬停未满停留时长就%s（Spec ui/nested-grid 输出 16）：页面级光标当即拿掉，停留计时也清掉：再悬停要从头停满，旧计时到点不显现", async (_label, interrupt, resume) => {
        // test-lint-allow fake-timer: 停留计时用窗口的 setTimeout，没有注入时钟的入口；finally 里换回真计时器
        vi.useFakeTimers();
        try {
            const wrapper = mountSplitter(FREE_PANELS);
            await nextTick();
            stubSashRects(wrapper);
            const sash = sashElements(wrapper)[0]!;
            const hover = async (): Promise<void> => {
                rootElement(wrapper).dispatchEvent(pointer("pointermove", SASH_CENTER(0), 150));
                await nextTick();
            };
            await hover();
            expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBe("ew-resize");

            // 停了 150ms（旧计时还差 100ms）时打断。
            await vi.advanceTimersByTimeAsync(SASH_HOVER_DELAY_MS - 100);
            await interrupt(wrapper);
            await nextTick();
            expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBeNull();
            expect(sash.getAttribute("data-sash-hover")).toBeNull();

            // 回来马上再悬停：过了旧计时的到点时刻还没显现，从这一次悬停起停满才显现。
            await resume(wrapper);
            await hover();
            await vi.advanceTimersByTimeAsync(SASH_HOVER_DELAY_MS - 100);
            await nextTick();
            expect(sash.getAttribute("data-sash-revealed")).toBeNull();
            await vi.advanceTimersByTimeAsync(100);
            await nextTick();
            expect(sash.getAttribute("data-sash-revealed")).toBe("true");
        } finally {
            vi.useRealTimers();
        }
    });

    it("拖动中窗口失焦（Spec ui/nested-grid 输出 16）：手势取消，指针还在线上也不重新占光标、不留全亮", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const sash = sashElements(wrapper)[0]!;
        press(wrapper, 0);
        await nextTick();
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBe("ew-resize");

        window.dispatchEvent(new Event("blur"));
        await nextTick();
        expect(wrapper.emitted("gesture-cancel")?.[0]?.[0]).toMatchObject({reason: "blur"});
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBeNull();
        expect(sash.getAttribute("data-sash-revealed")).toBeNull();
    });

    it("别的按下手势（拖 View / 选文本）经过热区不点灯、不改光标", async () => {
        const wrapper = mountSplitter(FREE_PANELS);
        await nextTick();
        stubSashRects(wrapper);
        const sash = sashElements(wrapper)[0]!;

        rootElement(wrapper).dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true,
            cancelable: true,
            clientX: SASH_CENTER(0),
            clientY: 150,
            button: -1,
            buttons: 1,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
        }));
        await nextTick();

        expect(sash.getAttribute("data-sash-hover")).toBeNull();
        expect(sash.getAttribute("data-sash-revealed")).toBeNull();
        expect(document.documentElement.getAttribute("data-nb-sash-cursor")).toBeNull();
    });
});

/** 会话层：显式折叠/恢复、Home/End 与 finish 的收口规则（不经过 DOM）。 */
describe("Splitter 会话的显式折叠与提交", () => {
    function collapsibleSession(): SplitterGestureSession {
        const baseline = [200, 298, 200];
        const panels = sashPanelsOfConfig(COLLAPSIBLE_PANELS, baseline);
        return createSplitterSession({
            sessionId: "session-1",
            contextKey: "outline",
            source: "pointer",
            revision: 3,
            branchId: "outline",
            axis: "width",
            ids: panels.map((panel) => panel.id),
            panels,
            baselinePx: baseline,
            sashIndex: 0,
            extent: {width: 700, height: 0},
        });
    }

    it("显式恢复用记忆尺寸，finish 提交恢复结果而不是最后一次指针位移", () => {
        const session = collapsibleSession();
        expect(session.update({x: -150, y: 0})).toMatchObject({sizesPx: [0, 498, 200], collapsed: {outline: true}});

        // Enter 显式恢复：记忆尺寸 180，而不是指针位置 50
        expect(session.toggleCollapsed()).toMatchObject({sizesPx: [180, 318, 200], collapsed: {outline: false}});

        const commit = session.finish();
        // 若按最后一次位移重解，outline 会再次收起到 0
        expect(commit?.changes[0]).toMatchObject({target: {outline: 180, editor: 318}, collapsed: {outline: false}});
    });

    it("标了只经拖动（toggleable: false）的面板：拖过阈值照样收起，Enter 不切换它", () => {
        const panels = sashPanelsOfConfig([{...COLLAPSIBLE_PANELS[0]!, collapse: {...COLLAPSIBLE_PANELS[0]!.collapse!, toggleable: false}}, ...COLLAPSIBLE_PANELS.slice(1)], [200, 298, 200]);
        const open = (): SplitterGestureSession => createSplitterSession({
            sessionId: "session-2",
            contextKey: "outline",
            source: "keyboard",
            revision: 3,
            branchId: "outline",
            axis: "width",
            ids: panels.map((panel) => panel.id),
            panels,
            baselinePx: [200, 298, 200],
            sashIndex: 0,
            extent: {width: 700, height: 0},
        });
        // 分隔条另一侧的 editor 没有收起意图：显式切换没有对象
        expect(open().toggleCollapsed()).toBeNull();
        expect(open().update({x: -150, y: 0})).toMatchObject({sizesPx: [0, 498, 200], collapsed: {outline: true}});
    });

    it("Home / End 从线的当前位置换算绝对位移，不落在最后一段位移上重解", () => {
        const session = collapsibleSession();
        session.update({x: 40, y: 0});
        // 线现在在 +40，到可行起点的相对位移是 −90：绝对位移 −50 落在自己的 minimum 150 上。
        expect(session.jump("start")).toMatchObject({sizesPx: [150, 348, 200]});
        expect(session.finish()?.changes[0]).toMatchObject({target: {outline: 150, editor: 348}});
    });

    it("没有真实变化的手势 finish 返回 null，不产生收起写入", () => {
        const session = collapsibleSession();
        expect(session.update({x: -50, y: 0})).toMatchObject({sizesPx: [150, 348, 200]});
        // 回到按下基线：净变化为零，会话按合同不再发布预览（宿主据此回到基线几何）
        expect(session.update({x: 0, y: 0})).toBeNull();
        expect(session.finish()).toBeNull();
        // 收起覆盖没有因为这次往返留下任何写入
        expect(session.state).toBeNull();
    });

    /** 两栏：a 带收起策略，b 的上限给定，决定 a 收起时另一侧吸收得了多少。 */
    function pairSession(a: SplitterPanelConfig, b: SplitterPanelConfig, baseline: readonly number[]): SplitterGestureSession {
        const panels = sashPanelsOfConfig([a, b], baseline);
        return createSplitterSession({
            sessionId: "session-pair",
            contextKey: "pair",
            source: "keyboard",
            revision: 1,
            branchId: "pair",
            axis: "width",
            ids: panels.map((panel) => panel.id),
            panels,
            baselinePx: baseline,
            sashIndex: 0,
            extent: {width: baseline.reduce((sum, size) => sum + size, 0), height: 0},
        });
    }
    const POLICY = {collapsedSize: 0, restoreSize: 250, collapseThreshold: 24, expandThreshold: 24};
    const issueFacts = (session: SplitterGestureSession): {code: string; id: unknown}[] =>
        session.issues.map((issue) => ({code: issue.code, id: (issue.params as {id?: unknown}).id}));

    it("Enter 恢复空间不够：不改状态、不发布预览，会话诊断里有 no-room-to-restore", () => {
        // a 收起中，恢复最少要 200，b 最多只能让出 150
        const session = pairSession(
            {id: "a", defaultSizePx: 250, minSizePx: 200, collapse: {...POLICY, collapsed: true}},
            {id: "b", defaultSizePx: 300, minSizePx: 150},
            [0, 300],
        );
        expect(session.toggleCollapsed()).toBeNull();
        expect(issueFacts(session)).toEqual([{code: "no-room-to-restore", id: "a"}]);
        expect(session.state).toBeNull();
        expect(session.changed).toBe(false);
        expect(session.finish()).toBeNull();
    });

    it("先拖再折叠没有变化：前面的位移与已发布的预览照常保留，诊断记下折叠被拒", () => {
        // b 最多 250：a 收起要把 200 全部让给它，装不下
        const session = pairSession(
            {id: "a", defaultSizePx: 200, minSizePx: 50, collapse: {...POLICY, restoreSize: 200, collapsed: false}},
            {id: "b", defaultSizePx: 200, maxSizePx: 250},
            [200, 200],
        );
        const dragged = session.update({x: -30, y: 0});
        expect(dragged).toMatchObject({sizesPx: [170, 230], active: ["a", "b"]});
        expect(session.toggleCollapsed()).toBeNull();
        expect(issueFacts(session)).toEqual([{code: "no-room-to-collapse", id: "a"}]);
        expect(session.state).toBe(dragged);
        expect(session.changed).toBe(true);
        expect(session.finish()?.changes[0]).toMatchObject({target: {a: 170, b: 230}, collapsed: {}});
    });

    it("Enter 跳过锁住收起状态的面板（ui/nested-grid 输出 168）：作用于另一侧可收起的；两侧都只有锁住的时不切换、不提交", () => {
        const session = pairSession(
            {id: "a", defaultSizePx: 250, minSizePx: 50, collapse: {...POLICY, collapsed: false, locked: true}},
            {id: "b", defaultSizePx: 250, minSizePx: 50, collapse: {...POLICY, collapsed: false}},
            [250, 250],
        );
        expect(session.toggleCollapsed()).toMatchObject({sizesPx: [500, 0]});
        expect(session.finish()?.changes[0]).toMatchObject({collapsed: {b: true}});

        const only = pairSession(
            {id: "a", defaultSizePx: 250, minSizePx: 50, collapse: {...POLICY, collapsed: false, locked: true}},
            {id: "b", defaultSizePx: 250, minSizePx: 50},
            [250, 250],
        );
        expect(only.toggleCollapsed()).toBeNull();
        expect(only.finish()).toBeNull();
    });

    it("取消之后会话不再接受输入，也不提交", () => {
        const session = collapsibleSession();
        session.update({x: -150, y: 0});
        session.cancel("escape");
        expect(session.reason).toBe("escape");
        expect(session.update({x: -150, y: 0})).toBeNull();
        expect(session.finish()).toBeNull();
    });
});
