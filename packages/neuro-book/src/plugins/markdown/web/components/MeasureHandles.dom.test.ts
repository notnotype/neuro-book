// @vitest-environment happy-dom
/**
 * 正文两边的拖宽把手（`MeasureHandles.md`，workbench.editor 输出 52）。happy-dom 没有排版：文字那一列、滚动容器与字宽由用例给，
 * 只看手势算出的字数与事件。真实版心、那一行不动与帧数在浏览器里量。
 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {markdownCatalogs} from "../text";
import MeasureHandles from "./MeasureHandles.vue";

const port = testTextPort("zh-CN", {"nbook.markdown": markdownCatalogs});

/** 中线在 500；字宽 10，34 字的文字列是 330 到 670。编辑区左缘 `leftEdge`（默认 0）、右缘 `edge`（默认 1000），放得下 `fits` 个字。 */
function handles(options: {readonly fits?: number | null; readonly width?: number; readonly leftEdge?: number; readonly edge?: number; readonly quiet?: boolean} = {}) {
    const width = options.width ?? 340;
    const box = document.createElement("div");
    Object.defineProperties(box, {clientHeight: {value: 600}});
    const rect = (left: number, right: number) => () => ({left, right, width: right - left, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({})});
    box.getBoundingClientRect = rect(options.leftEdge ?? 0, options.edge ?? 1000);
    document.body.append(box);
    const wrapper = mount(MeasureHandles, {
        props: {scroller: box, char: 10, fits: options.fits === undefined ? 70 : options.fits, ...(options.quiet === undefined ? {} : {quiet: options.quiet})},
        attachTo: box,
        global: {provide: provideText(port)},
    });
    const anchor = wrapper.element as HTMLElement;
    anchor.getBoundingClientRect = rect(500 - width / 2, 500 + width / 2);
    const side = (name: "left" | "right") => wrapper.get(`[data-measure-handle="${name}"]`).element as HTMLElement;
    const pointer = (name: "left" | "right", type: string, x: number, buttons = 1): void => {
        side(name).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, clientX: x, button: 0, buttons, pointerId: 1}));
    };
    const drag = (name: "left" | "right", from: number, to: number): void => {
        pointer(name, "pointerdown", from);
        pointer(name, "pointermove", to);
        pointer(name, "pointerup", to, 0);
    };
    const ends = () => wrapper.emitted("end")?.map(([value]) => value);
    return {wrapper, box, side, pointer, drag, ends};
}

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe("正文两边的拖宽把手", () => {
    it("拖右边往外、拖左边往里都是两边对称，按整字吸附，拖动中旁边写每行几个字", async () => {
        const {wrapper, pointer, drag, ends} = handles();
        pointer("right", "pointerdown", 682);
        pointer("right", "pointermove", 702);
        await vi.waitFor(() => expect(wrapper.emitted("preview")?.at(-1)?.[0]).toBe(380));
        expect(wrapper.get("[data-measure-label]").text()).toBe("每行 38 字");
        pointer("right", "pointerup", 702, 0);
        drag("left", 318, 368);
        expect(ends()).toEqual([38, 24]);
        await wrapper.vm.$nextTick();
        expect(wrapper.find("[data-measure-label]").exists()).toBe(false);
    });

    it("拖过放得下的字数停在放得下的字数并写“到头了”，拖不出铺满；往里停在 20 字", async () => {
        const {wrapper, pointer, drag, ends} = handles({fits: 40});
        pointer("right", "pointerdown", 682);
        pointer("right", "pointermove", 860);
        await vi.waitFor(() => expect(wrapper.find("[data-measure-label]").text()).toBe("每行 40 字，到头了"));
        pointer("right", "pointerup", 860, 0);
        drag("right", 682, 520);
        const wide = handles({fits: 200});
        wide.drag("right", 682, 900);
        expect([ends(), wide.ends()]).toEqual([[40, 20], [60]]);
    });

    it("设得比放得下的多时从看到的宽度起算：没横着拖过几个像素、或拖回原处、或只往外，都不改", () => {
        // 设 46、只放得下 35：看到的文字列是 35 个字宽。
        const {wrapper, pointer, drag, ends} = handles({fits: 35, width: 350});
        drag("right", 687, 691);
        expect([wrapper.emitted("start"), ends()]).toEqual([undefined, undefined]);
        drag("right", 687, 760);
        drag("left", 313, 240);
        pointer("right", "pointerdown", 687);
        pointer("right", "pointermove", 640);
        pointer("right", "pointermove", 687);
        pointer("right", "pointerup", 687, 0);
        drag("right", 687, 677);
        expect(ends()).toEqual([null, null, null, 33]);
        expect(wrapper.emitted("preview")).toBeUndefined();
    });

    it("焦点不在稿面上时 Esc 也取消，这一下不再传给别的监听；松手后的 Esc 照常", () => {
        const {pointer, ends} = handles();
        const elsewhere = document.createElement("button");
        document.body.append(elsewhere);
        elsewhere.focus();
        const heard = vi.fn();
        window.addEventListener("keydown", heard);
        const escape = () => elsewhere.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        pointer("right", "pointerdown", 682);
        pointer("right", "pointermove", 720);
        escape();
        pointer("right", "pointerup", 720, 0);
        expect([ends(), heard.mock.calls.length]).toEqual([[null], 0]);
        escape();
        expect(heard).toHaveBeenCalledTimes(1);
        window.removeEventListener("keydown", heard);
    });

    it("原地单击交出单击的位置，双击回到缺省", () => {
        const {wrapper, side, drag, ends} = handles();
        drag("right", 682, 682);
        expect([wrapper.emitted("tap")?.map(([name]) => name), wrapper.emitted("start"), ends()]).toEqual([["right"], undefined, undefined]);
        side("left").dispatchEvent(new MouseEvent("dblclick", {bubbles: true, cancelable: true}));
        expect(wrapper.emitted("reset")).toHaveLength(1);
    });

    it("放不下 20 字时不出把手；外侧放不下时标签放到把手上方", async () => {
        expect(handles({fits: 15}).side("right").style.display).toBe("none");
        const {wrapper, pointer} = handles({edge: 720});
        pointer("right", "pointerdown", 682);
        pointer("right", "pointermove", 700);
        await vi.waitFor(() => expect(wrapper.find("[data-measure-label]").attributes("data-above")).toBe(""));
    });

    it("指针停上去才露出，按着鼠标划过（选字拖选）不露，打字时收起", async () => {
        const {wrapper, box, pointer, side} = handles();
        const shown = () => side("right").hasAttribute("data-shown");
        pointer("right", "pointerenter", 682, 1);
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(false);
        pointer("right", "pointerenter", 682, 0);
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(true);
        box.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(false);
    });

    it("两侧有余地时平时就露静止指示，打字不收起；窄窗口、拖不动或静默纸面（禅模式）里不出现，悬停拖动照旧", async () => {
        const wide = handles({fits: 60});
        // 挂载后才替锚点补了模拟矩形：改一次 fits 触发重量，真实浏览器里由 ResizeObserver 触发。
        await wide.wrapper.setProps({fits: 61});
        expect(wide.wrapper.findAll("[data-measure-hint]")).toHaveLength(2);
        expect(wide.wrapper.findAll("[data-measure-handle]").every((node) => node.attributes("aria-hidden") === "true")).toBe(true);
        // 打字只收起悬停高亮，不碰静止指示。
        wide.box.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
        await wide.wrapper.vm.$nextTick();
        expect(wide.wrapper.findAll("[data-measure-hint]")).toHaveLength(2);

        // 贴边窄窗口（两侧仅剩 48px 留白，不足 58px）：不出静止指示。
        const narrow = handles({fits: 34, leftEdge: 282, edge: 718});
        await narrow.wrapper.setProps({fits: 33});
        expect(narrow.wrapper.findAll("[data-measure-hint]")).toHaveLength(0);

        // 最多只放得下 20 字（可拖范围为 0）：不出静止指示。
        const tight = handles({fits: 20});
        await tight.wrapper.setProps({char: 11});
        expect(tight.wrapper.findAll("[data-measure-hint]")).toHaveLength(0);

        // 静默纸面（禅模式）：不出静止指示，但悬停与拖动照旧。
        const zen = handles({fits: 60, quiet: true});
        await zen.wrapper.setProps({fits: 61});
        expect(zen.wrapper.findAll("[data-measure-hint]")).toHaveLength(0);
        zen.pointer("right", "pointerenter", 682, 0);
        await zen.wrapper.vm.$nextTick();
        expect(zen.side("right").hasAttribute("data-shown")).toBe(true);
    });
});
