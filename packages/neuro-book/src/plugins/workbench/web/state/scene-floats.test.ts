/** 场景浮窗停在哪（docs/specs/ui/workbench-shell.md 输出 46）：按结果断言互不重叠、稿纸剩多宽、有没有出画布，不断言具体坐标。 */

import {describe, expect, it} from "bun:test";

import {layoutSceneFloat, layoutSceneFloats, spotForCompanion} from "./scene-floats";
import type {SceneFloatInput} from "./scene-floats";

const UNTOUCHED = {form: "float", position: null} as const;
const input = (over: Partial<SceneFloatInput>): SceneFloatInput => ({area: {width: 1440, height: 856}, placement: UNTOUCHED, paperStart: 276, corner: 0, companion: false, zen: false, ...over});

interface Box {readonly left: number; readonly top: number; readonly right: number; readonly bottom: number}
/** 搭子的窗在画布里的位置：贴右下角，离右 22、离底 18；没有给大小时宽 400、高 640（矮窗口按窗口减 96，标题栏占 44）。 */
const companionBox = ({area}: SceneFloatInput, size: {readonly width: number; readonly height: number} | null): Box => {
    const {width, height} = size ?? {width: 400, height: Math.min(640, area.height + 44 - 96)};
    return {left: area.width - 22 - width, top: area.height - 18 - height, right: area.width - 22, bottom: area.height - 18};
};
const boxOf = ({x, y, width, height}: {readonly x: number; readonly y: number; readonly width: number; readonly height: number}): Box => ({left: x, top: y, right: x + width, bottom: y + height});
const overlap = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("没动过的浮窗", () => {
    it("单独开着：在画布里、不盖收着的搭子，稿纸让开它", () => {
        const at = input({corner: 70});
        const {rect, reserve} = layoutSceneFloat(at);
        const box = boxOf(rect);
        expect(box.right).toBeLessThanOrEqual(at.area.width);
        expect(box.bottom).toBeLessThanOrEqual(at.area.height - 70);
        expect(at.area.width - reserve).toBeLessThanOrEqual(box.left);
        expect(at.area.width - reserve - at.paperStart).toBeGreaterThanOrEqual(480);
    });

    it("和展开的搭子一起开：各种窗口大小下互不重叠、都在画布里，稿纸不窄于 480", () => {
        for (const width of [1280, 1440, 1600, 1920, 2560]) {
            for (const height of [560, 640, 756, 856, 1036, 1396]) {
                const at = input({area: {width, height}, companion: true});
                const {rect, companionSize, reserve} = layoutSceneFloat(at);
                const box = boxOf(rect);
                const label = `${String(width)}x${String(height)}`;
                expect(overlap(box, companionBox(at, companionSize)), label).toBe(false);
                expect(box.left, label).toBeGreaterThanOrEqual(0);
                expect(box.bottom, label).toBeLessThanOrEqual(height);
                expect(width - reserve - at.paperStart, label).toBeGreaterThanOrEqual(480);
            }
        }
    });

    it("宽窗口并排、搭子照自己的大小；矮窗口上下也放不下时停到左边", () => {
        expect(layoutSceneFloat(input({area: {width: 1920, height: 1036}, companion: true})).companionSize).toBeNull();
        expect(layoutSceneFloat(input({companion: true})).companionSize).not.toBeNull();
        // 1280×720 的窗口：各一半放不下搭子，仍排成一列，不停到左边去。
        const laptop = layoutSceneFloat(input({area: {width: 1280, height: 676}, companion: true}));
        expect(laptop.companionSize!.height).toBeGreaterThanOrEqual(320);
        expect(laptop.rect.x).toBeGreaterThan(640);
        // 左岛 276 宽，稿纸的字从它右边约 48 开始。
        const short = layoutSceneFloat(input({area: {width: 1440, height: 600}, companion: true}));
        expect(short.rect.x + short.rect.width).toBeLessThanOrEqual(276 + 40);
        // 禅模式的稿纸在正中、不让位：再宽也不并排。
        expect(layoutSceneFloat(input({area: {width: 1920, height: 1080}, companion: true, zen: true, paperStart: 0})).companionSize).not.toBeNull();
    });

    it("窄窗口按窗口的宽收窄，两边都在画布里", () => {
        const {rect} = layoutSceneFloat(input({area: {width: 390, height: 800}, paperStart: 0}));
        expect(rect.x).toBeGreaterThan(0);
        expect(rect.x + rect.width).toBeLessThan(390);
    });
});

describe("两扇浮窗一起排", () => {
    const windows = (main: SceneFloatInput["placement"], part: SceneFloatInput["placement"]) => [{viewId: "main", placement: main}, {viewId: "part", placement: part}];
    it("都没动过：各种窗口大小下两扇互不盖住，也不盖展开的搭子，都在画布里，稿纸不窄于 480", () => {
        for (const width of [1280, 1440, 1920]) for (const height of [560, 676, 856, 1036]) for (const companion of [false, true]) {
            const at = input({area: {width, height}, companion, corner: companion ? 0 : 70});
            const {rects, companionSize, reserve} = layoutSceneFloats(windows(UNTOUCHED, UNTOUCHED), at);
            const [main, part] = [boxOf(rects.main!), boxOf(rects.part!)];
            const label = `${String(width)}x${String(height)} ${String(companion)}`;
            expect(overlap(main, part), label).toBe(false);
            if (companion) for (const box of [main, part]) expect(overlap(box, companionBox(at, companionSize)), label).toBe(false);
            for (const box of [main, part]) {
                expect(Math.min(box.left, box.top), label).toBeGreaterThanOrEqual(0);
                expect(box.right, label).toBeLessThanOrEqual(width);
                expect(box.bottom, label).toBeLessThanOrEqual(height);
                expect(box.bottom - box.top, label).toBeGreaterThanOrEqual(180);
            }
            expect(width - reserve - at.paperStart, label).toBeGreaterThanOrEqual(480);
        }
    });

    it("右边放得下时排成一列，主视图在上", () => {
        const {rects} = layoutSceneFloats(windows(UNTOUCHED, UNTOUCHED), input({corner: 70}));
        expect(rects.part!.x).toBe(rects.main!.x);
        expect(rects.main!.y + rects.main!.height).toBeLessThan(rects.part!.y);
    });

    it("分出来的一面自己一扇时比主视图矮", () => {
        const heightOf = (from: string | null) => layoutSceneFloat({...input({}), from}).rect.height;
        expect(heightOf("main")).toBeLessThan(heightOf(null));
    });

    it("动过一扇：它停在记下的地方，没动过的那扇让开它；稿纸按没动过的让", () => {
        const moved = {position: {x: 1040, y: 60}, size: {width: 368, height: 600}};
        for (const [list, at, free] of [[windows(moved, UNTOUCHED), "main", "part"], [windows(UNTOUCHED, moved), "part", "main"]] as const) {
            const {rects} = layoutSceneFloats(list, input({}));
            expect(rects[at]).toEqual({x: 1040, y: 60, width: 368, height: 600});
            expect(overlap(boxOf(rects[at]!), boxOf(rects[free]!))).toBe(false);
        }
    });
});

it("拖动、缩放过的窗停在记下的地方，不挪稿纸，也不改搭子的大小", () => {
    const placement = {form: "float", position: {x: 300, y: 80}, size: {width: 420, height: 500}} as const;
    expect(layoutSceneFloat(input({placement, companion: true}))).toEqual({rect: {x: 300, y: 80, width: 420, height: 500}, companionSize: null, reserve: 0});
});

describe("右岛开着时的搭子（输出 46 的“右侧视图与展开的搭子一起开”）", () => {
    /** 1440×900 的窗口里，右岛占掉 380 之后的画布。 */
    const spot = (over: Partial<Parameters<typeof spotForCompanion>[0]> = {}) => {
        const at = {area: {width: 1060, height: 856}, paperStart: 276, size: null, taken: [], clear: null, ...over};
        const rect = spotForCompanion(at);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(at.area.width);
        expect(rect.y + rect.height).toBeLessThanOrEqual(at.area.height);
        return boxOf(rect);
    };
    const line = (top: number): Box => ({left: 276, top, right: 1060, bottom: top + 30});

    it("没有要让的：在画布右下角、缺省大小", () => {
        const box = spot();
        expect(1060 - box.right).toBeLessThan(40);
        expect(856 - box.bottom).toBeLessThan(40);
        expect([box.right - box.left, box.bottom - box.top]).toEqual([400, 640]);
    });

    it("正在写的那一行在哪都不压住，至少 320 高", () => {
        for (const height of [676, 856, 1036]) for (let top = 40; top < height - 40; top += 20) {
            const box = spot({area: {width: 1060, height}, clear: {top, bottom: top + 30}});
            // 停到左岛上面的只伸进稿纸的页边，碰不到字，和那一行同高也行。
            if (box.right > 276 + 40) expect(overlap(box, line(top)), `${String(height)} ${String(top)}`).toBe(false);
            expect(box.bottom - box.top).toBeGreaterThanOrEqual(320);
        }
    });

    it("让到上面时停在标签条下面；那里不够高才盖住标签条", () => {
        expect(spot({clear: {top: 620, bottom: 650}}).top).toBeGreaterThanOrEqual(48);
        const squeezed = spot({area: {width: 1060, height: 676}, clear: {top: 350, bottom: 380}});
        expect(squeezed.top).toBeLessThan(48);
        expect(squeezed.right).toBeGreaterThan(1000);
    });

    it("不盖已经摆着的窗：右边占满了就到它们左边去", () => {
        const wide = {width: 1500, height: 856};
        const cards = [{x: 1110, y: 56, width: 368, height: 420}, {x: 1080, y: 500, width: 368, height: 300}];
        const box = spot({area: wide, taken: cards});
        for (const card of cards) expect(overlap(box, boxOf(card))).toBe(false);
        expect(box.left).toBeGreaterThan(276);
        // 右下空着一段够高的，就用那一段。
        const low = spot({area: wide, taken: [{x: 1110, y: 56, width: 368, height: 200}]});
        expect(low.top).toBeGreaterThan(256);
        expect(1500 - low.right).toBeLessThan(40);
    });

    it("作者缩放过的不收矮", () => {
        const box = spot({size: {width: 500, height: 600}, clear: {top: 300, bottom: 330}});
        expect([box.right - box.left, box.bottom - box.top]).toEqual([500, 600]);
    });
});
