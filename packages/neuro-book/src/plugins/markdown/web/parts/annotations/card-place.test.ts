import {describe, expect, it} from "bun:test";

import {onTheWay, placeCard} from "./card-place";
import type {Box, CardScene} from "./card-place";

const box = (left: number, top: number, width: number, height: number): Box => ({left, top, right: left + width, bottom: top + height});
const CARD = {width: 276, height: 140};
const scene = (patch: Partial<CardScene> = {}): CardScene => {
    const word = box(500, 300, 34, 30);
    return {area: box(0, 0, 1200, 800), column: box(300, 0, 600, 800), first: word, last: word, caret: null, ...patch};
};
const overlaps = (y: number, line: Box): boolean => y < line.bottom && y + CARD.height > line.top;

describe("小卡片放哪", () => {
    it("挨着词：在下面，让开这个词", () => {
        expect(placeCard(scene(), CARD, "beside")).toEqual({x: 490, y: 337, side: "below"});
    });

    it("贴着底边时翻到上面，从注音顶上让开", () => {
        const word = box(500, 700, 34, 40);
        expect(placeCard(scene({first: word, last: word}), CARD, "beside")).toEqual({x: 490, y: 553, side: "above"});
    });

    it("词折成两行：下面从第二行的开头算，上面从第一行算", () => {
        const first = box(880, 300, 17, 30);
        const last = box(300, 333, 17, 30);
        expect(placeCard(scene({first, last}), CARD, "beside")).toEqual({x: 290, y: 370, side: "below"});
    });

    it("稿纸两侧：与词同高；那一侧放不下就回到词旁边", () => {
        expect(placeCard(scene(), CARD, "right")).toEqual({x: 914, y: 290, side: "right"});
        expect(placeCard(scene(), CARD, "left")).toEqual({x: 10, y: 290, side: "left"});
        const narrow = {area: box(0, 0, 700, 800), column: box(50, 0, 600, 800)};
        for (const side of ["left", "right"] as const) expect(placeCard(scene(narrow), CARD, side)?.side).toBe("below");
    });

    it("稿纸一侧的空白刚够时收小留白，不去盖正文；再少一点才回到词旁边", () => {
        const at = (free: number) => placeCard(scene({area: box(0, 0, 900 + free, 800)}), CARD, "right");
        expect(at(288)).toEqual({x: 908, y: 290, side: "right"});
        expect(at(287)?.side).toBe("right");
        expect(at(286)?.side).toBe("below");
    });

    it("正在写的那一行无论在词的上面、下面还是同一行，都不被盖住", () => {
        for (const top of [150, 233, 267, 300, 333, 366, 400, 470]) {
            const caret = box(400, top, 2, 30);
            const placed = placeCard(scene({caret}), CARD, "beside");
            expect(placed).not.toBeNull();
            expect(overlaps(placed!.y, caret)).toBe(false);
            expect(overlaps(placed!.y, scene().first)).toBe(false);
        }
    });

    it("下面隔着正在写的那一行、上面又放不下：越过那一行就停，不再往远处让", () => {
        // 小字在头一行下面、光标在它下面第二行：上面只剩 67 像素，下面先碰到光标行。
        const word = {...box(703, 151, 119, 25), bottom: 187};
        const caret = box(800, 212, 2, 25);
        expect(placeCard(scene({area: box(280, 84, 1150, 806), first: word, last: word, caret}), {width: 276, height: 82}, "beside")).toEqual({x: 693, y: caret.bottom + 7, side: "below"});
    });

    it("哪里都不行时不出：不挡正在写的那一行，也不出范围", () => {
        const word = box(500, 100, 34, 30);
        expect(placeCard(scene({area: box(0, 0, 1200, 300), first: word, last: word, caret: box(400, 200, 2, 30)}), CARD, "beside")).toBeNull();
        expect(placeCard(scene({area: box(0, 0, 1200, 150)}), CARD, "right")).toBeNull();
    });

    it("去稿纸一侧的路上算在路上，往别处走不算", () => {
        const word = box(500, 300, 34, 30);
        const card = box(914, 290, 276, 140);
        expect(onTheWay({x: 700, y: 330}, word, card)).toBe(true);
        expect(onTheWay({x: 700, y: 500}, word, card)).toBe(false);
        expect(onTheWay({x: 400, y: 310}, word, card)).toBe(false);
    });
});
