/** 选区菜单与改写框摆在哪（docs/specs/workbench/markdown-editing.md 输出 7、docs/specs/workbench/inline-ai.md 输出 3）。 */
import {describe, expect, it} from "bun:test";

import {cardRoom, cardSide, cardSpan, cardTop, clearOf, dockClear, dockRoom, dockSpan, dockTop, EDGE, outOfSight, placeMenu, scrollForCard, scrollForCaret, scrollToShow} from "./place";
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

    it("正在写的一行滚到框的上面", () => {
        const by = scrollForCaret(770, area, "docked", height);
        expect(770 - by).toBeLessThanOrEqual(dockTop(area, height));
        expect(scrollForCaret(300, area, "docked", height)).toBe(0);
    });

    it("换到一处：看得全就不动，差几行就滚到刚好看全，在外面的滚到眼前，太高的从头看起", () => {
        const after = ({top, bottom}: Pick<Anchor, "top" | "bottom">) => {
            const by = scrollToShow({left: 280, top, bottom}, free);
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
