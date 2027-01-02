/** 选区菜单与改写框摆在哪（docs/specs/workbench/markdown-editing.md 输出 7、docs/specs/workbench/inline-ai.md 输出 3）。 */
import {describe, expect, it} from "bun:test";

import {CARD_MAX_WIDTH, cardRoom, cardSide, cardSpan, cardTop, clearOf, DOCK_EDGE, dockClear, dockRoom, dockSpan, dockTop, EDGE, inSight, outOfSight, placeMenu, placePill, rowsToShow, scrollForCard, scrollForCaret, scrollToShow} from "./place";
import type {Anchor, Area} from "./place";

const area: Area = {width: 1100, height: 780};
const column = {left: 280, width: 568};
const menu = {width: 480, height: 36};
const line = (top: number, left = 280): Anchor => ({left, top, bottom: top + 24});

describe("选区菜单", () => {
    it("贴在选区上面；顶上放不下就到下面，两种都不盖住选中的字", () => {
        const above = placeMenu(line(300), area, menu);
        expect(above).toEqual({left: 272, top: 256, side: "above"});
        const below = placeMenu(line(20), area, menu);
        expect(below.side).toBe("below");
        expect(below.top).toBeGreaterThan(44);
    });

    it("靠左右边缘时收在稿面里；选区把整个稿面占满时仍看得见", () => {
        expect(placeMenu(line(300, 0), area, menu).left).toBe(EDGE);
        expect(placeMenu(line(300, 1080), area, menu).left).toBe(area.width - menu.width - EDGE);
        const {top} = placeMenu({left: 280, top: -2000, bottom: 5000}, area, menu);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(top + menu.height).toBeLessThan(area.height);
    });
});

describe("行下的小字", () => {
    it("自己那一行下面的、上一行下面的都让开；隔着一行的、没画出来的不算", () => {
        const rows = {top: 300, bottom: 325};
        expect(clearOf(rows, [{top: 323, bottom: 338}])).toEqual({top: 300, bottom: 338});
        expect(clearOf(rows, [{top: 289, bottom: 304}])).toEqual({top: 289, bottom: 325});
        expect(clearOf(rows, [{top: 357, bottom: 372}, {top: 255, bottom: 270}, {top: 320, bottom: 320}])).toEqual(rows);
    });
});

describe("改写框", () => {
    it("缺省在选区下面；近底时翻到上面，长高时底边不动、往上长", () => {
        expect(cardSide(line(300), area)).toBe("below");
        expect(cardTop(line(300), area, "below", 44)).toBe(cardTop(line(300), area, "below", 200));
        const low = line(700);
        expect(cardSide(low, area)).toBe("above");
        expect(cardTop(low, area, "above", 44) + 44).toBe(cardTop(low, area, "above", 200) + 200);
        expect(cardTop(low, area, "above", 200) + 200).toBeLessThan(low.top);
    });

    it("高不过选区到边缘的距离，长稿在里面滚，不盖住选中的字", () => {
        const low = line(700);
        const height = cardRoom(low, area, "above");
        expect(cardTop(low, area, "above", height)).toBeGreaterThanOrEqual(0);
        expect(cardTop(low, area, "above", height) + height).toBeLessThan(low.top);
    });

    it("比版心两边各宽一点；窄编辑区里收在稿面里，版心很宽时不跟着拉长、跟着选中的字", () => {
        expect(cardSpan(line(300), column, area)).toEqual({left: 268, width: 592});
        const narrow: Area = {width: 340, height: 700};
        expect(cardSpan(line(300, 48), {left: 48, width: 244}, narrow)).toEqual({left: 36, width: 268});
        const wide = cardSpan(line(300, 900), {left: 20, width: 1800}, {width: 1840, height: 780});
        expect(wide.width).toBeLessThan(700);
        expect(Math.abs(wide.left - 900)).toBeLessThan(40);
    });

    it("上下有一边放得下就不滚稿面；都放不下、或选区不在眼前，滚到放得下为止", () => {
        expect(scrollForCard(line(300), area)).toBe(0);
        expect(scrollForCard(line(740), area)).toBe(0);
        const moved = (anchor: Anchor, within: Area): Anchor => {
            const by = scrollForCard(anchor, within);
            return {left: anchor.left, top: anchor.top - by, bottom: anchor.bottom - by};
        };
        for (const anchor of [{left: 280, top: 20, bottom: 770}, line(-900), line(2400)]) {
            const at = moved(anchor, area);
            expect(at.bottom).toBeGreaterThan(0);
            expect(cardRoom(at, area, "below")).toBeGreaterThanOrEqual(200);
        }
    });
});

describe("滚开、写到框下面", () => {
    it("那一段还露着时框停在稿面里；一点都看不见才算滚出去了", () => {
        for (const top of [-10, 300, 740]) {
            expect(outOfSight(line(top), area)).toBe(false);
            for (const side of ["above", "below"] as const) {
                const at = cardTop(line(top), area, side, 44);
                expect(at).toBeGreaterThanOrEqual(0);
                expect(at + 44).toBeLessThanOrEqual(area.height);
            }
        }
        expect(outOfSight(line(-40), area)).toBe(true);
        expect(outOfSight(line(area.height + 5), area)).toBe(true);
    });

    it("正在写的一行被框或底边挡住多少就滚多少，滚完正好露出来；看得见时不滚", () => {
        expect(scrollForCaret(300, area, "below", 44)).toBe(0);
        const by = scrollForCaret(770, area, "below", 44);
        expect(by).toBeGreaterThan(0);
        const bottom = 770 - by;
        expect(cardTop({left: 0, top: bottom - 24, bottom}, area, "below", 44)).toBeGreaterThanOrEqual(bottom);
        expect(scrollForCaret(770, area, "above", 44)).toBeLessThan(by);
    });
});

describe("停在底部", () => {
    const height = 120;
    const free = dockClear(area, height);

    it("放在版心正中、整个在稿面里，长高时底边不动，上面总留出一截正文", () => {
        const {left, width} = dockSpan(column, area);
        expect(left + width / 2).toBe(column.left + column.width / 2);
        const wide = dockSpan({left: 20, width: 1800}, {width: 1840, height: 780});
        expect(wide.left + wide.width / 2).toBe(920);
        expect(dockTop(area, 44) + 44).toBe(dockTop(area, 300) + 300);
        expect(dockTop(area, 44) + 44).toBeLessThan(area.height);
        expect(dockTop(area, dockRoom(area))).toBeGreaterThan(200);
    });

    it("宽稿面延展至 CARD_MAX_WIDTH 对齐版心，中窄稿面左右对称居中、不再为右下角偏左挤压", () => {
        // 1440px 桌面的编辑区宽约 1140、版心宽约 580：轻舱延展至 680px 并左右完全对称居中
        const desktop = dockSpan({left: 280, width: 580}, {width: 1140, height: 780});
        expect(desktop.width).toBe(CARD_MAX_WIDTH);
        expect(desktop.left + desktop.width / 2).toBe(280 + 580 / 2);
        expect(desktop.left).toBe(1140 - desktop.left - desktop.width);

        // 左右双栏打开的中窄编辑区（580–650px）与 520px/340px 窄屏：左右各留 DOCK_EDGE（14px）完全对称居中
        for (const width of [340, 476, 520, 580, 616, 650]) {
            const span = dockSpan({left: 48, width: width - 96}, {width, height: 780});
            const rightGap = width - span.left - span.width;
            expect(span.left).toBe(DOCK_EDGE);
            expect(rightGap).toBe(DOCK_EDGE);
            expect(span.width).toBe(width - DOCK_EDGE * 2);
            expect(span.left + span.width / 2).toBe(width / 2);
        }
    });

    it("正在写的一行滚到框的上面", () => {
        const by = scrollForCaret(770, area, "docked", height);
        expect(770 - by).toBeLessThanOrEqual(dockTop(area, height));
        expect(scrollForCaret(300, area, "docked", height)).toBe(0);
    });

    it("换到一处：看得全就不动，差几行就滚到刚好看全，在外面的滚到眼前，太高的从头看起", () => {
        const after = ({top, bottom}: Pick<Anchor, "top" | "bottom">) => {
            const by = scrollToShow({top, bottom}, free);
            return {top: top - by, bottom: bottom - by};
        };
        expect(after({top: 200, bottom: 260})).toEqual({top: 200, bottom: 260});
        expect(after({top: free.height - 40, bottom: free.height + 30}).bottom).toBe(free.height);
        for (const top of [-900, 2400]) {
            const at = after({top, bottom: top + 60});
            expect(at.top).toBeGreaterThanOrEqual(EDGE);
            expect(at.bottom).toBeLessThanOrEqual(free.height);
        }
        expect(after({top: 1500, bottom: 1500 + free.height * 2}).top).toBe(EDGE);
    });
});

describe("“也说说这几个字”的小按钮", () => {
    const size = {width: 130, height: 34};
    const clear = (at: {top: number}, card: {top: number; bottom: number}, row: Anchor): void => {
        expect(at.top + size.height <= card.top || at.top >= card.bottom).toBe(true);
        expect(at.top + size.height <= row.top || at.top >= row.bottom).toBe(true);
        expect(at.top).toBeGreaterThanOrEqual(0);
        expect(at.top + size.height).toBeLessThanOrEqual(area.height);
    };

    it("选在框的上面一行、下面一行、贴着稿面顶边，都不压框、不压选中的字", () => {
        const card = {top: 300, bottom: 344};
        for (const top of [270, 350, 380]) clear(placePill(line(top), area, size, card), card, line(top));
        const high = {top: 40, bottom: 84};
        clear(placePill(line(6), area, size, high), high, line(6));
    });

    it("离框远时与选区菜单同一个位置", () => {
        const {left, top} = placeMenu(line(500), area, size);
        expect(placePill(line(500), area, size, {top: 100, bottom: 144})).toEqual({left, top});
        expect(placePill(line(500), area, size, null)).toEqual({left, top});
    });
});

describe("收、退之前看不看得见", () => {
    const row = (top: number) => ({top, bottom: top + 20});

    it("有一行露着就算；露出不到半行、整行在框后面都不算，框上下两截各算各的", () => {
        const gaps = [{top: 0, bottom: 300}, {top: 400, bottom: 500}];
        for (const [top, seen] of [[0, true], [-8, true], [-9, false], [288, true], [289, false], [340, false], [388, false], [392, true], [488, true], [489, false]] as const) expect(inSight([row(top)], gaps), String(top)).toBe(seen);
        expect(inSight([row(-300), row(340), row(200)], gaps)).toBe(true);
        expect(inSight([], gaps)).toBe(false);
    });

    it("滚回来给看整个一处；一处太长放不下时给看改动", () => {
        const changes = [row(900), row(940)];
        expect(rowsToShow({top: 880, bottom: 1000}, changes, 400)).toEqual({top: 880, bottom: 1000});
        expect(rowsToShow({top: 0, bottom: 1000}, changes, 400)).toEqual({top: 900, bottom: 960});
        expect(rowsToShow({top: 0, bottom: 1000}, [], 400)).toEqual({top: 0, bottom: 1000});
    });
});
