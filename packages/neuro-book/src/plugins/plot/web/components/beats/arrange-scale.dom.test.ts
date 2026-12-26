/**
 * 长书下的编排页（docs/specs/plot/chapter-arrange.md 输出 27、28）：500 章、180 条伏笔。跨章伏笔只画看得见的行与视野附近的刻度，横滚
 * 不重画、不重算位置，行两端的“第 N 章”照样跟着变；章号条换视野时不读布局。happy-dom 没有布局，真实的滚动、对齐在
 * `plot-chapter-arrange` 的 e2e 里。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {markRaw, nextTick, shallowRef} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ArrangeAxis, AxisChapter} from "../../beats/arrange-axis";
import type {BeatChapter} from "../../beats/story-beat-model";
import type {LaneBead, TimelineLane} from "../../foreshadow-timeline";
import {plotCatalogs} from "../../text";
import ArrangeRhythm from "./ArrangeRhythm.vue";
import ArrangeStrands from "./ArrangeStrands.vue";
import StoryBeatArrangeRuler from "./StoryBeatArrangeRuler.vue";

const port = testTextPort("zh-CN", {"nbook.plot": plotCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const CHAPTERS = 500;
const LANES = 180;
const COLUMN = 318;
const VIEW = 1280;
const ROW = 38;
const columns: AxisChapter[] = Array.from({length: CHAPTERS}, (_, at) => ({id: `c${String(at + 1)}`, order: at + 1, title: "", volumeId: "v", x: 16 + at * COLUMN, w: 304}));
const index = new Map(columns.map((chapter) => [chapter.id, chapter.order]));
const center = (chapter: number): number => 16 + (chapter - 1) * COLUMN + 152;

const bead = (lane: number, at: number): LaneBead => ({key: `${String(lane)}-${String(at)}`, index: at, chapter: `c${String(at)}`, role: "plant", written: true, derived: false, nodes: [{}]}) as unknown as LaneBead;
/** 第 n 条埋在第 n 章，之后每 100 章一处。 */
const lanes: TimelineLane[] = Array.from({length: LANES}, (_, at) => {
    const beads = [at + 1, at + 101, at + 201, at + 301].map((chapter) => bead(at, chapter));
    return {id: `lane-${String(at)}`, beads, solid: {from: at + 1, to: at + 301}, tail: null, future: null, tone: "open", attention: false} as unknown as TimelineLane;
});

/** 同画布给的一样：身份不变、各项现读。 */
function liveAxis() {
    const scrollX = shallowRef(0);
    const horizontal = shallowRef(true);
    const chapters = shallowRef<readonly AxisChapter[]>(columns);
    const axis: ArrangeAxis = {
        get chapters() { return chapters.value; },
        get scrollX() { return scrollX.value; },
        viewW: VIEW,
        coveredLeft: 0,
        get horizontal() { return horizontal.value; },
    };
    return {axis, scrollX, horizontal, chapters};
}

function strands(extra: Record<string, unknown> = {}) {
    const live = liveAxis();
    let statuses = 0;
    let lookups = 0;
    class CountedIndex extends Map<string, number> {
        override get(id: string): number | undefined {
            lookups += 1;
            return super.get(id);
        }
    }
    const counted = markRaw(new CountedIndex(index));
    const wrapper = mount(ArrangeStrands, {
        props: {
            axis: live.axis, lanes, chapters: counted, now: 250, scale: "coaxial", open: true,
            nameOf: (id: string) => `伏笔 ${id}`,
            status: () => {
                statuses += 1;
                return {text: "在途", warning: false, success: false};
            },
            ...extra,
        },
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    const ids = () => wrapper.findAll("[data-fs-lane]").map((row) => Number(row.attributes("data-fs-lane-id")!.slice(5)));
    const row = (at: number) => wrapper.get(`[data-fs-lane-id="lane-${String(at)}"]`);
    const scroller = wrapper.get(".ast-scroll");
    const scrollTo = async (at: number): Promise<void> => {
        scroller.element.scrollTop = at * ROW;
        await scroller.trigger("scroll");
    };
    const focused = () => document.activeElement?.closest("[data-fs-lane]")?.getAttribute("data-fs-lane-id");
    return {...live, wrapper, ids, row, scrollTo, focused, statuses: () => statuses, lookups: () => lookups};
}
const transforms = (wrapper: ReturnType<typeof mount>, selector: string): string[] => [...new Set(wrapper.findAll<HTMLElement>(selector).map((plane) => plane.element.style.transform))];

describe("跨章伏笔：500 章、180 条", () => {
    it("只画看得见的几行，总高照全部的行算；刻度只有视野附近的", () => {
        const {wrapper, ids, statuses} = strands();
        expect(wrapper.get("[data-ba-strands-count]").text()).toBe("180");
        expect(ids()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
        expect(statuses()).toBeLessThan(20);
        expect(wrapper.get<HTMLElement>(".ast-rows").element.style.height).toBe(`${String(LANES * ROW)}px`);
        expect(wrapper.findAll(".ast-tick").length).toBeLessThan(20);
        expect(wrapper.findAll("*").length).toBeLessThan(500);
    });

    it("竖着滚换上那里的行，位置是它在全部里的位置；滚到底是最后几行", async () => {
        const {ids, row, scrollTo} = strands();
        await scrollTo(90);
        expect(ids()).toEqual([87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98]);
        expect((row(90).element as HTMLElement).style.top).toBe(`${String(90 * ROW)}px`);
        await scrollTo(LANES);
        expect(ids().at(-1)).toBe(LANES - 1);
        expect(ids().length).toBeGreaterThanOrEqual(6);
    });

    it("横滚当场平移每一层，不重算位置；两端的“第 N 章”、朱砂章签与刻度跟着变", async () => {
        const {wrapper, scrollX, row, lookups} = strands();
        expect(row(0).find("[data-ba-strand-before]").exists()).toBe(false);
        expect(row(0).get("[data-ba-strand-after]").text()).toBe("第 101 章");
        expect(wrapper.get("[data-ba-strands-now-edge]").classes()).toContain("is-after");
        const beads = wrapper.findAll<HTMLElement>("[data-fs-bead]").map((item) => item.element.style.left);
        expect(beads[1]).toBe(`${String(center(101))}px`);

        // 一屏以内：同步写好平移，章的位置一次都不再查。
        const before = lookups();
        scrollX.value = 400;
        expect(transforms(wrapper, ".ast-plane")).toEqual(["translate3d(-400px, 0, 0)"]);
        await nextTick();
        expect(lookups()).toBe(before);
        expect(row(0).get("[data-ba-strand-before]").text()).toBe("第 1 章");

        scrollX.value = center(250) - VIEW / 2;
        await nextTick();
        expect(row(0).get("[data-ba-strand-before]").text()).toBe("第 201 章");
        expect(row(0).get("[data-ba-strand-after]").text()).toBe("第 301 章");
        expect(wrapper.find("[data-ba-strands-now-edge]").exists()).toBe(false);
        // 换刻度的窗口只查了附近的章，没有把五百章重摆一遍。
        expect(lookups() - before).toBeLessThan(50);
        const ticks = wrapper.findAll<HTMLElement>(".ast-line").map((line) => Number.parseFloat(line.element.style.left));
        expect(ticks.length).toBeLessThan(20);
        expect(Math.min(...ticks)).toBeLessThan(scrollX.value - VIEW + COLUMN);
        expect(Math.max(...ticks)).toBeGreaterThan(scrollX.value + 2 * VIEW - COLUMN);
        expect(wrapper.findAll<HTMLElement>("[data-fs-bead]").map((item) => item.element.style.left)).toEqual(beads);
        // 竖着滚出来的新行也在同一个平移上。
        const scroller = wrapper.get(".ast-scroll");
        scroller.element.scrollTop = 60 * ROW;
        await scroller.trigger("scroll");
        expect(transforms(wrapper, ".ast-plane")).toEqual([`translate3d(${String(-scrollX.value)}px, 0, 0)`]);
    });

    it("章列挪了（多视角里一章变宽）：珠子跟到新的位置", async () => {
        const {wrapper, chapters} = strands();
        chapters.value = columns.map((chapter) => (chapter.order === 1 ? {...chapter, w: 604} : {...chapter, x: chapter.x + 300}));
        await nextTick();
        expect(wrapper.findAll<HTMLElement>("[data-fs-bead]").slice(0, 2).map((item) => item.element.style.left)).toEqual([`${String(16 + 302)}px`, `${String(center(101) + 300)}px`]);
    });

    it("全书压缩与纵排：全书铺进可见宽、不跟着横滚，没有两端的提示", async () => {
        const {wrapper, scrollX, horizontal} = strands();
        await wrapper.setProps({scale: "book"});
        scrollX.value = 5000;
        await nextTick();
        expect(transforms(wrapper, ".ast-plane")).toEqual([""]);
        const xs = wrapper.findAll<HTMLElement>("[data-fs-bead]").map((item) => Number.parseFloat(item.element.style.left));
        expect(Math.max(...xs)).toBeLessThan(VIEW);
        expect(wrapper.find("[data-ba-strand-before], [data-ba-strand-after]").exists()).toBe(false);
        expect(wrapper.findAll(".ast-tick").length).toBeLessThan(40);
        await wrapper.setProps({scale: "coaxial"});
        expect(transforms(wrapper, ".ast-plane")).toEqual(["translate3d(-5000px, 0, 0)"]);
        horizontal.value = false;
        await nextTick();
        expect(wrapper.attributes("data-ba-strands-scale")).toBe("book");
        expect(transforms(wrapper, ".ast-plane")).toEqual([""]);
    });

    it("键盘：上下键按次序走过窗口的边，滚走了焦点也不丢；右键进珠子、左键回到名字", async () => {
        const {wrapper, row, scrollTo, focused, ids} = strands();
        (row(0).get("[data-fs-lane-name]").element as HTMLElement).focus();
        for (let step = 1; step <= 30; step += 1) {
            document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
            await nextTick();
        }
        expect(focused()).toBe("lane-30");
        await scrollTo(150);
        expect(focused()).toBe("lane-30");
        expect(ids().slice(0, 3)).toEqual([29, 30, 31]);
        const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
        press("ArrowRight");
        expect(document.activeElement?.getAttribute("data-fs-bead-key")).toBe("30-31");
        press("ArrowLeft");
        expect(document.activeElement?.hasAttribute("data-fs-lane-name")).toBe(true);
        press("ArrowUp");
        expect(focused()).toBe("lane-29");
        expect(wrapper.emitted("jump")?.length ?? 0).toBeLessThanOrEqual(1);
    });

    it("选中的那一行滚走、取消选中以后还在：抽屉收起时焦点回得来", async () => {
        const {wrapper, row, scrollTo} = strands({selected: "lane-2"});
        expect(row(2).classes()).toContain("is-selected");
        await scrollTo(100);
        await wrapper.setProps({selected: null});
        expect(row(2).classes()).not.toContain("is-selected");
        expect(row(2).find("[data-fs-lane-name]").exists()).toBe(true);
    });
});

describe("节奏带：500 章", () => {
    it("横滚当场平移，一步以内不重算；画着的章总盖住视野两侧各 360 像素", async () => {
        const {axis, scrollX} = liveAxis();
        let read = 0;
        const words = (): number => {
            read += 1;
            return 1000;
        };
        const wrapper = mount(ArrangeRhythm, {props: {axis, words, beats: () => 2, nodes: () => 0, now: null}, global: {provide: provideText(port)}, attachTo: document.body});
        mounted.push(wrapper);
        expect(read).toBe(CHAPTERS);
        for (const x of [100, 359, 361, 50_000, 50_359]) {
            scrollX.value = x;
            expect(transforms(wrapper, ".arh-plane")).toEqual([`translate3d(-${String(x)}px, 0, 0)`]);
            await nextTick();
            const shown = new Set(wrapper.findAll("[data-ba-rhythm-chapter]").map((column) => column.attributes("data-ba-rhythm-chapter")));
            const needed = columns.filter((chapter) => chapter.x + chapter.w >= x - 360 && chapter.x <= x + VIEW + 360);
            expect(needed.every((chapter) => shown.has(chapter.id))).toBe(true);
            expect(shown.size).toBeLessThan(15);
        }
        expect(read).toBe(CHAPTERS);
    });
});

describe("章号条", () => {
    const book = (count: number): BeatChapter[] => Array.from({length: count}, (_, at) => ({id: `c${String(at + 1)}`, volumeId: "v", order: at + 1, label: `第 ${String(at + 1)} 章`, shortLabel: String(at + 1), title: ""}));
    const CELL = 20;
    const PANE = 400;

    /** 给章格、轨道与滚动层假的尺寸，数它们被量了几次。 */
    async function ruler(count: number) {
        let reads = 0;
        const chapters = book(count);
        const wrapper = mount(StoryBeatArrangeRuler, {props: {chapters, groups: [{volume: null, chapters}], chapterCounts: new Map(), viewportFirst: 0, viewportLast: 2, viewportStartRatio: 0, viewportSpanRatio: 0.1, selectedBeatChapters: new Set<string>()}, attachTo: document.body});
        mounted.push(wrapper);
        const measured = <T>(value: T) => ({configurable: true, get: () => {
            reads += 1;
            return value;
        }});
        const rectOf = (left: number, width: number) => () => {
            reads += 1;
            return new DOMRect(left, 0, width, 20);
        };
        const pane = wrapper.get(".sbar-scroll").element;
        Object.defineProperties(pane, {clientWidth: measured(PANE), scrollWidth: measured(count * CELL)});
        const track = wrapper.get("[data-ba-ruler-track]").element;
        Object.defineProperties(track, {clientWidth: measured(count * CELL), getBoundingClientRect: {configurable: true, value: rectOf(14, count * CELL)}});
        wrapper.findAll("[data-sbar-ch]").forEach((cell, at) => {
            Object.defineProperty(cell.element, "getBoundingClientRect", {configurable: true, value: rectOf(14 + at * CELL, CELL)});
        });
        // 换一份内容相同的分卷：按上面的尺寸重新量。
        await wrapper.setProps({groups: [{volume: null, chapters}]});
        // 量到的宽会改章格的尺寸，跟着再量一次：等到不再量为止。
        for (let seen = -1; seen !== reads;) {
            seen = reads;
            await nextTick();
            await nextTick();
        }
        return {wrapper, pane, reads: () => reads, frame: () => (wrapper.get("[data-sbar-viewport]").element as HTMLElement).style};
    }

    it("60 章以内：换视野只挪框、跟着滚进可见区，不再量；章变了才重新量", async () => {
        const {wrapper, pane, reads, frame} = await ruler(50);
        const before = reads();
        expect(before).toBeGreaterThan(0);
        expect([frame().transform, frame().width]).toEqual(["translateX(0px)", "60px"]);
        for (let at = 0; at <= 47; at += 1) await wrapper.setProps({viewportFirst: at, viewportLast: at + 2, viewportStartRatio: at / 50});
        expect(reads()).toBe(before);
        expect([frame().transform, frame().width]).toEqual(["translateX(940px)", "60px"]);
        expect(pane.scrollLeft).toBe(50 * CELL - PANE);
        await wrapper.setProps({viewportFirst: 5, viewportLast: 6});
        expect(pane.scrollLeft).toBe(5 * CELL - 24);
        const fewer = book(49);
        await wrapper.setProps({chapters: fewer, groups: [{volume: null, chapters: fewer}]});
        await nextTick();
        expect(reads()).toBeGreaterThan(before);
    });

    it("比例尺（500 章）：换视野不量，框按比例走", async () => {
        const {wrapper, reads, frame} = await ruler(500);
        const before = reads();
        await wrapper.setProps({viewportFirst: 250, viewportLast: 253, viewportStartRatio: 0.5, viewportSpanRatio: 0.01});
        expect(reads()).toBe(before);
        expect(frame().transform).toBe(`translateX(${String(500 * CELL * 0.5)}px)`);
        expect(wrapper.get(".sbar-here").text()).toBe("第 251–254 章");
    });
});
