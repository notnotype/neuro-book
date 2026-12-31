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

/** 中线在 500；字宽 10，34 字的文字列是 330 到 670；编辑区放得下 `room` 像素的字。 */
function handles(room = 700) {
    const box = document.createElement("div");
    const prose = document.createElement("div");
    prose.style.fontSize = "10px";
    Object.defineProperties(box, {clientWidth: {value: room}, clientHeight: {value: 600}});
    document.body.append(box, prose);
    const wrapper = mount(MeasureHandles, {
        props: {chars: 34, scroller: box, prose: () => prose},
        attachTo: box,
        global: {provide: provideText(port)},
    });
    const anchor = wrapper.element as HTMLElement;
    anchor.getBoundingClientRect = () => ({left: 330, right: 670, width: 340, top: 0, bottom: 0, height: 0, x: 330, y: 0, toJSON: () => ({})});
    const side = (name: "left" | "right") => wrapper.get(`[data-measure-handle="${name}"]`).element as HTMLElement;
    const pointer = (name: "left" | "right", type: string, x: number, buttons = 1): void => {
        side(name).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, clientX: x, button: 0, buttons, pointerId: 1}));
    };
    const ends = () => wrapper.emitted("end")?.map(([value]) => value);
    return {wrapper, box, side, pointer, ends};
}

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe("正文两边的拖宽把手", () => {
    it("拖右边往外、拖左边往外都是两边对称变宽，按整字吸附，拖动中旁边写每行几个字", async () => {
        const {wrapper, pointer, ends} = handles();
        pointer("right", "pointerdown", 678);
        pointer("right", "pointermove", 698);
        await vi.waitFor(() => expect(wrapper.emitted("preview")?.at(-1)?.[0]).toBe(38));
        await wrapper.setProps({chars: 38});
        expect(wrapper.get("[data-measure-label]").text()).toBe("每行 38 字");
        pointer("right", "pointerup", 698, 0);
        pointer("left", "pointerdown", 322);
        pointer("left", "pointermove", 372);
        pointer("left", "pointerup", 372, 0);
        expect(ends()).toEqual([38, 24]);
        await wrapper.vm.$nextTick();
        expect(wrapper.find("[data-measure-label]").exists()).toBe(false);
    });

    it("拖过编辑区放得下的字数或 60 字是铺满，往里拖到头停在 20 字", () => {
        const narrow = handles(400);
        narrow.pointer("right", "pointerdown", 678);
        narrow.pointer("right", "pointermove", 720);
        narrow.pointer("right", "pointerup", 720, 0);
        const wide = handles(2000);
        wide.pointer("right", "pointerdown", 678);
        wide.pointer("right", "pointermove", 860);
        wide.pointer("right", "pointerup", 860, 0);
        wide.pointer("right", "pointerdown", 678);
        wide.pointer("right", "pointermove", 520);
        wide.pointer("right", "pointerup", 520, 0);
        expect([narrow.ends(), wide.ends()]).toEqual([["full"], ["full", 20]]);
    });

    it("单击不改字数，Esc 取消，双击回到标准", () => {
        const {wrapper, box, side, pointer, ends} = handles();
        pointer("right", "pointerdown", 678);
        pointer("right", "pointermove", 679);
        pointer("right", "pointerup", 679, 0);
        expect([wrapper.emitted("start"), ends()]).toEqual([undefined, undefined]);
        pointer("right", "pointerdown", 678);
        pointer("right", "pointermove", 720);
        box.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        expect(ends()).toEqual([null]);
        side("left").dispatchEvent(new MouseEvent("dblclick", {bubbles: true, cancelable: true}));
        expect(wrapper.emitted("reset")).toHaveLength(1);
    });

    it("指针停上去才露出，按着鼠标划过（选字拖选）不露，打字时收起", async () => {
        const {wrapper, box, pointer, side} = handles();
        const shown = () => side("right").hasAttribute("data-shown");
        pointer("right", "pointerenter", 678, 1);
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(false);
        pointer("right", "pointerenter", 678, 0);
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(true);
        box.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
        await wrapper.vm.$nextTick();
        expect(shown()).toBe(false);
    });
});
