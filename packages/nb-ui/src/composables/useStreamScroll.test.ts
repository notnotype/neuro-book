/**
 * 消息流的滚动（useStreamScroll）：往上翻到顶、随即插入更早的内容时，正在读的那一行在视口里不动。
 * happy-dom 不排版：行的位置由这里按行高与 scrollTop 算，尺寸变化由测试触发。真实浏览器里的样子在应用的 e2e/agent-history.e2e.ts 看。
 */
import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

import {useStreamScroll} from "./useStreamScroll";

const ROW_PX = 100;
const VIEW_PX = 300;

let resize: Array<() => void> = [];
class ResizeObserverProbe {
    constructor(callback: ResizeObserverCallback) {
        resize.push(() => callback([], this as unknown as ResizeObserver));
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}

beforeEach(() => {
    resize = [];
    vi.stubGlobal("ResizeObserver", ResizeObserverProbe);
});
afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
});

/** 一列等高的行；`rows` 是行名，从上到下。 */
function mountStream(initial: readonly string[]) {
    const rows = ref([...initial]);
    const wrapper = mount(defineComponent({
        setup() {
            const scroller = ref<HTMLElement | null>(null);
            const content = ref<HTMLElement | null>(null);
            useStreamScroll({scroller, content, onNearTop: () => undefined});
            return () => h("div", {ref: scroller, class: "scroller"}, [h("div", {ref: content, class: "content"}, rows.value.map((row) => h("p", {key: row, id: row})))]);
        },
    }), {attachTo: document.body});
    const scroller = wrapper.get<HTMLElement>(".scroller").element;
    const box = (top: number, height: number): DOMRect => new DOMRect(0, top, 100, height);
    /** 给现有的行装上位置；插入新行之后要再调一次。 */
    const place = (): void => {
        scroller.getBoundingClientRect = () => box(0, VIEW_PX);
        scroller.querySelector(".content")!.getBoundingClientRect = () => box(-scroller.scrollTop, scroller.scrollHeight);
        for (const row of scroller.querySelectorAll("p")) {
            row.getBoundingClientRect = () => box([...scroller.querySelectorAll("p")].indexOf(row) * ROW_PX - scroller.scrollTop, ROW_PX);
            row.getClientRects = () => [row.getBoundingClientRect()] as unknown as DOMRectList;
        }
    };
    Object.defineProperty(scroller, "scrollHeight", {get: () => scroller.querySelectorAll("p").length * ROW_PX});
    Object.defineProperty(scroller, "clientHeight", {value: VIEW_PX});
    place();
    return {
        rows,
        place,
        /** 浏览器发现尺寸变了，通知观察者。 */
        settle: () => {
            for (const notify of resize) notify();
        },
        scrollTo: (top: number) => {
            scroller.scrollTop = top;
            scroller.dispatchEvent(new Event("scroll"));
        },
        topOf: (row: string) => document.getElementById(row)!.getBoundingClientRect().top,
        unmount: () => wrapper.unmount(),
    };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe("往上翻时插入更早的内容", () => {
    it("滚动之后同一帧里就插入：正在读的那一行不动", async () => {
        const stream = mountStream(Array.from({length: 20}, (_, index) => `row-${String(index)}`));
        stream.settle();
        stream.scrollTo(130);
        const before = stream.topOf("row-1");
        expect(before).toBe(-30);

        // 滚动排下的“重记锚点”还没执行，更早的十行先插进来。
        stream.rows.value = [...Array.from({length: 10}, (_, index) => `older-${String(index)}`), ...stream.rows.value];
        await nextTick();
        stream.place();
        await frame();
        stream.settle();

        expect(stream.topOf("row-1")).toBe(before);
        stream.unmount();
    });
});
