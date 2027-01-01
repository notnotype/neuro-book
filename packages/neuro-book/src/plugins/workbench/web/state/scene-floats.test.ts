/** 场景浮窗停在哪（docs/specs/ui/workbench-shell.md 输出 46）：按结果断言互不重叠、稿纸剩多宽、有没有出画布，不断言具体坐标。 */

import {describe, expect, it} from "bun:test";

import {layoutSceneFloat, layoutSceneFloats, spotForCompanion, spotForPart} from "./scene-floats";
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
        // 底部面板开着（avoidSidebar）时，不往左侧目录上跳，留在右侧保持可用高度
        const avoidDir = layoutSceneFloat(input({area: {width: 1180, height: 500}, companion: true, avoidSidebar: true}));
        expect(avoidDir.rect.x).toBeGreaterThan(276);
        expect(avoidDir.companionSize!.height).toBeGreaterThanOrEqual(320);
        const spotAvoidDir = spotForCompanion({area: {width: 780, height: 440}, paperStart: 276, size: null, taken: [], clear: {top: 180, bottom: 220}, avoidSidebar: true});
        expect(spotAvoidDir.x).toBeGreaterThanOrEqual(276);
        // 禅模式的稿纸在正中、不让位：再宽也不并排。
        expect(layoutSceneFloat(input({area: {width: 1920, height: 1080}, companion: true, zen: true, paperStart: 0})).companionSize).not.toBeNull();
    });

    it("窄窗口按窗口的宽收窄，两边都在画布里", () => {
        const {rect} = layoutSceneFloat(input({area: {width: 390, height: 800}, paperStart: 0}));
        expect(rect.x).toBeGreaterThan(0);
        expect(rect.x + rect.width).toBeLessThan(390);
    });
});

describe("从主视图里分出来的几面（输出 46 的“拆出来的卡”）", () => {
    const part = (viewId: string, placement: SceneFloatInput["placement"], fit: number | null = 260) => ({viewId, from: "main", placement, fit});
    const main = {viewId: "main", from: null, placement: UNTOUCHED} as const;
    const at = (x: number, y: number, size?: {width: number; height: number}) => ({position: {x, y}, ...(size === undefined ? {} : {size})});

    it("只有主视图让稿纸让位：再浮出几面，稿纸不挪", () => {
        const room = input({corner: 70});
        expect(layoutSceneFloats([part("a", at(700, 80)), part("b", at(600, 80))], room).reserve).toBe(0);
        expect(layoutSceneFloats([main, part("a", at(700, 80))], room).reserve).toBe(layoutSceneFloats([main], room).reserve);
    });

    it("主视图也浮着：没定过地方的停到它左边，不压着它", () => {
        const {rects} = layoutSceneFloats([main, part("a", UNTOUCHED)], input({}));
        expect(rects.a!.x + rects.a!.width).toBeLessThanOrEqual(rects.main!.x);
    });

    it("没缩放过的跟着内容长、有上限；缩放过的照记下的", () => {
        const {rects} = layoutSceneFloats([part("short", at(100, 60), 180), part("tall", at(500, 60), 2000), part("sized", at(900, 60, {width: 300, height: 520}), 180)], input({}));
        expect(rects.short!.height).toBe(180);
        expect(rects.tall!.height).toBeLessThan(500);
        expect(rects.sized).toMatchObject({width: 300, height: 520});
    });

    it("窗口变小：整扇挪回画布里；变大又回到记着的地方", () => {
        const card = part("a", at(1300, 700, {width: 400, height: 500}));
        const small = layoutSceneFloats([card], input({area: {width: 900, height: 420}})).rects.a!;
        expect(Math.min(small.x, small.y)).toBeGreaterThanOrEqual(0);
        expect(small.x + small.width).toBeLessThanOrEqual(900);
        expect(small.y + small.height).toBeLessThanOrEqual(420);
        expect(layoutSceneFloats([card], input({area: {width: 2400, height: 1400}})).rects.a).toEqual({x: 1300, y: 700, width: 400, height: 500});
    });

    it("用手拿出来的照那张卡的大小：跟着内容长、至少能长到卡那么高；画布放不下才矮，变大又回去", () => {
        const held = (card: {width: number; height: number}, fit: number | null, height = 856) =>
            layoutSceneFloats([{...part("a", {position: {x: 100, y: 300}, card}), fit}], input({area: {width: 1060, height}})).rects.a!;
        expect(held({width: 340, height: 520}, 520)).toEqual({x: 100, y: 300, width: 340, height: 520});
        // 内容还没量到时先照卡的高，不先画成别的高再跳。
        expect(held({width: 340, height: 520}, null).height).toBe(520);
        // 小卡不撑到最小高；里面展开了照样能长。
        expect([held({width: 340, height: 70}, 70).height, held({width: 340, height: 70}, 300).height]).toEqual([70, 300]);
        const [short, tall] = [held({width: 340, height: 520}, 520, 400), held({width: 340, height: 520}, 520)];
        expect(short.y + short.height).toBeLessThan(400);
        expect([short.height < 400, tall.height]).toEqual([true, 520]);
    });

    it("没拉过宽的都和叠着时一样宽：几张同时浮着也同宽，旧记录里各自的卡宽不算；作者拉过的以他的为准，只拉过高的宽仍跟着栏", () => {
        const card = (viewId: string, placement: SceneFloatInput["placement"]) => ({...part(viewId, placement), inset: 10});
        const windows = [
            card("menu", at(20, 20)),
            card("old-wide", {...at(60, 80), card: {width: 420, height: 300}}),
            card("old-narrow", {...at(100, 140), card: {width: 348, height: 300}}),
            card("tall", {...at(140, 200), size: {height: 500}}),
            card("pulled", at(180, 260, {width: 440, height: 300})),
        ];
        const widths = (room: Partial<SceneFloatInput>, main: ReadonlyArray<Parameters<typeof layoutSceneFloats>[0][number]> = []) => {
            const {rects} = layoutSceneFloats([...main, ...windows], input(room));
            return windows.map(({viewId}) => rects[viewId]!.width);
        };
        expect(widths({column: 385})).toEqual([365, 365, 365, 365, 440]);
        // 栏拉宽了跟着变。
        expect(widths({column: 500})).toEqual([480, 480, 480, 480, 440]);
        // 主视图自己浮着：那一栏就是它那扇窗。
        expect(widths({column: 385}, [{...main, placement: at(700, 56, {width: 400, height: 600})}])).toEqual([380, 380, 380, 380, 440]);
        expect(layoutSceneFloats(windows, input({column: 385})).rects.tall!.height).toBe(500);
    });

    it("右岛开着时也能拖到岛上面", () => {
        const room = input({area: {width: 1060, height: 856}});
        expect(layoutSceneFloats([part("a", at(1080, 100))], room, {width: 1440, height: 856}).rects.a).toMatchObject({x: 1072, y: 100});
    });
});

describe("从菜单里浮出来的一面停在哪", () => {
    const area = {width: 1060, height: 856};
    /** 一扇接一扇浮出来。 */
    const cascade = (count: number, over: Partial<Parameters<typeof spotForPart>[0]> = {}) => {
        const boxes: Array<{readonly x: number; readonly y: number; readonly width: number; readonly height: number}> = [];
        for (let i = 0; i < count; i++) {
            const {position, size} = spotForPart({area, fit: 260, taken: boxes, avoid: [], clear: null, ...over});
            boxes.push({...position!, width: size?.width ?? 368, height: size?.height ?? Math.min(over.fit === undefined ? 260 : (over.fit ?? 420), 420)});
        }
        return boxes;
    };

    it("九扇依次错开：都在画布里，每一扇的头都露得出来", () => {
        const boxes = cascade(9);
        for (const [i, a] of boxes.entries()) {
            expect(Math.min(a.x, a.y)).toBeGreaterThanOrEqual(0);
            expect(a.x + a.width).toBeLessThanOrEqual(area.width);
            expect(a.y + a.height).toBeLessThanOrEqual(area.height);
            for (const b of boxes.slice(i + 1)) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(44);
        }
        expect(area.width - boxes[0]!.x - boxes[0]!.width).toBeLessThan(40);
    });

    it("八扇都是最高的、开着右岛：一列错开不下就另起一列，后浮出来的不压住前面哪一扇的头", () => {
        for (const over of [{area: {width: 1046, height: 856}}, {area: {width: 1046, height: 676}}, {area: {width: 630, height: 724}}]) {
            const boxes = cascade(8, {fit: null, ...over});
            for (const [i, a] of boxes.entries()) {
                expect(a.x + a.width).toBeLessThanOrEqual(over.area.width);
                expect(a.y + a.height).toBeLessThanOrEqual(over.area.height);
                for (const b of boxes.slice(i + 1)) expect(overlap(boxOf({...a, height: 44}), boxOf(b)), `${JSON.stringify(over.area)} 第 ${String(i + 1)} 扇`).toBe(false);
            }
        }
    });

    it("画布窄、还要让开正在写的那一行：两列搭着一点边时照样摆开，每扇的头至少露出四分之三", () => {
        const boxes = cascade(8, {fit: 420, area: {width: 750, height: 676}, clear: {top: 150, bottom: 180}});
        for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) if (overlap(boxOf({...a, height: 44}), boxOf(b))) {
            const shared = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
            expect(shared / a.width, `第 ${String(i + 1)} 扇`).toBeLessThanOrEqual(0.25);
        }
    });

    it("光标在中间、一段放不下几扇错开的时候，也不盖住前一扇的头", () => {
        const boxes = cascade(3, {clear: {top: 150, bottom: 180}});
        for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(44);
    });

    it("正在写的那一行在哪都不压住", () => {
        for (let top = 40; top < 816; top += 20) for (const fit of [180, 420, null]) {
            const [box] = cascade(1, {clear: {top, bottom: top + 30}, fit});
            expect(box!.y < top + 30 && box!.y + box!.height > top, String(top)).toBe(false);
            expect(box!.height).toBeGreaterThanOrEqual(180);
        }
    });

    it("展开的搭子占着右边：停到它上面或左边，不压它，也不压那一行", () => {
        for (const companion of [{x: 638, y: 198, width: 400, height: 640}, {x: 638, y: 470, width: 400, height: 368}, {x: 638, y: 56, width: 400, height: 400}]) for (const clear of [null, {top: 420, bottom: 450}]) {
            const [box] = cascade(1, {avoid: [companion], clear});
            expect(overlap(boxOf(box!), boxOf(companion))).toBe(false);
            if (clear !== null) expect(box!.y < clear.bottom && box!.y + box!.height > clear.top).toBe(false);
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
