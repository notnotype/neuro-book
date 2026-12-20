import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {h, nextTick} from "vue";

import {measureTabStrip, tabStripInsertionIn} from "./tab-strip-geometry";
import TabStack from "./TabStack.vue";

/** 叠页标签（同名 .md）：标记、事件与收进摞的标签。摆法在 `tab-stack.test.ts`，画出来的样子与动效在 e2e。 */

let resize: (() => void) | null = null;
class FakeResizeObserver {
    constructor(callback: () => void) {
        resize = callback;
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}
vi.stubGlobal("ResizeObserver", FakeResizeObserver);

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const tabsOf = (count: number) => Array.from({length: count}, (_, at) => ({id: `t${String(at)}`, title: `第${String(at)}章`, partition: "normal"}));
function stack(count: number, active: string) {
    const wrapper = mount(TabStack, {
        props: {items: tabsOf(count), active, label: "打开的文件", pileLabel: (side: string, left: number) => `${side} ${String(left)}`},
        slots: {tab: ({item}: {item: {title: string}}) => item.title},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return wrapper;
}
/** 假装这一行有多宽：happy-dom 不排版。 */
async function widthTo(wrapper: ReturnType<typeof stack>, width: number): Promise<void> {
    Object.defineProperty(wrapper.get("[role=tablist]").element, "clientWidth", {value: width, configurable: true});
    resize?.();
    await nextTick();
}
const ids = (wrapper: ReturnType<typeof stack>, selector: string) => wrapper.findAll(selector).map((frame) => frame.get("[data-panel-tab]").attributes("data-panel-tab"));
const visible = (wrapper: ReturnType<typeof stack>) => ids(wrapper, ".nb-tab-frame:not([data-tab-tucked])");

describe("TabStack", () => {
    it("放不下时收进两摞：张数加露面的等于总数，选中的露面，全部标签仍按顺序在标签条里", async () => {
        const wrapper = stack(15, "t7");
        expect(wrapper.findAll("[data-tab-pile]")).toHaveLength(0);
        await widthTo(wrapper, 620);
        const counts = wrapper.findAll("[data-tab-pile]").map((pile) => Number(pile.text()));
        expect(counts).toHaveLength(2);
        expect(visible(wrapper)).toContain("t7");
        expect(visible(wrapper).length + counts.reduce((sum, count) => sum + count, 0)).toBe(15);
        expect(ids(wrapper, ".nb-tab-frame")).toEqual(tabsOf(15).map((tab) => tab.id));
        // 摞在标签条里：从它起不了拖动，拖着标签停在它上面照样能放下（宿主认这两个标记）。
        for (const pile of wrapper.findAll("[data-tab-pile]")) {
            expect(pile.attributes("data-no-drag-start")).toBeDefined();
            expect(pile.attributes("data-no-drag")).toBeUndefined();
        }
        expect(wrapper.get("[data-tab-pile=before]").attributes("aria-label")).toBe(`before ${String(counts[0])}`);
        await widthTo(wrapper, 160);
        expect(visible(wrapper)).toEqual(["t7"]);
        expect(wrapper.get("[data-tab-pile=after]").attributes("aria-label")).toBe("rest 14");
    });

    it("收进摞里的重名标签，名单里连同名提示一起写", async () => {
        const wrapper = stack(15, "t7");
        await wrapper.setProps({items: tabsOf(15).map((tab) => ({...tab, title: "雨", hint: `第 ${tab.id.slice(1)} 章`, tooltip: `/书/${tab.id}`}))});
        await widthTo(wrapper, 160);
        await wrapper.get("[data-tab-pile=after]").trigger("keydown", {key: "Enter"});
        await vi.waitFor(() => expect(document.querySelectorAll("[role=menuitem]").length).toBe(14));
        const first = document.querySelector<HTMLElement>("[role=menuitem]")!;
        expect(first.textContent?.trim()).toBe("雨 · 第 0 章");
        expect(first.title).toBe("/书/t0");
    });

    it("方向键、Home、End 激活并跟焦点：换到收着的那张时它露面之后拿到焦点", async () => {
        const wrapper = stack(15, "t7");
        await widthTo(wrapper, 620);
        await wrapper.get('[data-panel-tab="t7"]').trigger("keydown", {key: "End"});
        expect(wrapper.emitted("activate")).toEqual([["t14"]]);
        expect(document.activeElement?.getAttribute("data-panel-tab")).not.toBe("t14");
        await wrapper.setProps({active: "t14"});
        expect(visible(wrapper)).toContain("t14");
        expect(document.activeElement?.getAttribute("data-panel-tab")).toBe("t14");
    });

    it("报出全部标签按全名摆要多宽：跟着标签增减；用指针关掉、宽度冻着时不变小，指针离开后才报新的", async () => {
        const wrapper = mount(TabStack, {
            props: {items: tabsOf(3), active: "t2", label: "打开的文件", pileLabel: (side: string, left: number) => `${side} ${String(left)}`},
            slots: {
                tab: ({item}: {item: {title: string}}) => item.title,
                action: ({close}: {close: () => void}) => h("button", {"data-close": "", onClick: close}),
            },
            attachTo: document.body,
        });
        mounted.push(wrapper);
        const latest = (): number => (wrapper.emitted("wants")?.at(-1) as [number])[0];
        // 挂上之后才读得到真实字体，等它重新量过。
        await nextTick();
        const three = latest();
        await wrapper.setProps({items: tabsOf(4)});
        const four = latest();
        expect(four).toBeGreaterThan(three);
        await wrapper.findAll("[data-close]").at(2)?.trigger("click");
        await wrapper.setProps({items: tabsOf(4).filter((tab) => tab.id !== "t2"), active: "t3"});
        expect(wrapper.attributes("data-tab-stack-held")).toBe("");
        expect(latest()).toBe(four);
        await wrapper.trigger("pointerleave");
        expect(latest()).toBe(three);
    });

    it("关掉的标签在这一次渲染里就离开标签条", async () => {
        const wrapper = stack(3, "t0");
        await wrapper.setProps({items: tabsOf(3).slice(0, 2)});
        expect(wrapper.findAll("[data-panel-tab]")).toHaveLength(2);
    });

    it("插入位：收着的标签量不到落点，插到最后一张露面的之后就是插到它后面那张收着的之前", async () => {
        const wrapper = stack(15, "t7");
        await widthTo(wrapper, 620);
        const shown = visible(wrapper);
        wrapper.findAll(".nb-tab-frame").forEach((frame) => {
            const at = shown.indexOf(frame.get("[data-panel-tab]").attributes("data-panel-tab"));
            frame.element.getBoundingClientRect = () => new DOMRect(at < 0 ? 600 : at * 100, 0, at < 0 ? 44 : 100, 33);
        });
        for (const element of [wrapper.element, wrapper.get("[data-tab-row]").element]) element.getBoundingClientRect = () => new DOMRect(0, 0, 800, 40);
        const snapshot = measureTabStrip(wrapper.element);
        expect(snapshot.lines.flatMap((line) => line.members.map((member) => member.id))).toEqual(shown);
        const last = Number(shown.at(-1)?.slice(1));
        expect(tabStripInsertionIn(snapshot, {x: 700, y: 16})?.before).toBe(`t${String(last + 1)}`);
    });
});
