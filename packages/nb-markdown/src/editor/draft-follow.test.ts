import {describe, expect, it} from "bun:test";

import {cutDraft, followDraft} from "./draft-follow";

const ORIGINAL = "星瑾没去碰那张卡。她看着蛋糕上的字，看了很久。";
/** 画出来的样子：走过的原文、`+`新写的字`+`、还没走到的原文。 */
const drawn = (draft: string): string => {
    const {at, fresh} = followDraft(ORIGINAL, draft);
    return `${ORIGINAL.slice(0, at)}+${fresh}+${ORIGINAL.slice(at)}`;
};

describe("稿来到一半时对着原文的哪里", () => {
    it("与原文相同的字一路走过去，不算新写的", () => {
        expect(drawn("星瑾没去碰")).toBe("星瑾没去碰++那张卡。她看着蛋糕上的字，看了很久。");
    });
    it("岔开以后新字就在岔开处出来，后面的原文先不动", () => {
        expect(drawn("星瑾没去碰那张卡，指尖停")).toBe("星瑾没去碰那张卡+，指尖停+。她看着蛋糕上的字，看了很久。");
    });
    it("回到原文上连着四个字才算接上；凑够之前先压着不画", () => {
        expect(followDraft(ORIGINAL, "星瑾没去碰那张卡，停了停。她看").shown).toBe("星瑾没去碰那张卡，停了停".length);
        expect(drawn("星瑾没去碰那张卡，停了停。她看着")).toBe("星瑾没去碰那张卡。她看着++蛋糕上的字，看了很久。");
    });
    it("稿跳过一截原文：接上以后走到那一截后面", () => {
        expect(drawn("星瑾没去碰那张卡。看了很久")).toBe("星瑾没去碰那张卡。她看着蛋糕上的字，看了很久++。");
    });
    it("整句重写：新字全在原处，原文一直留在后面", () => {
        expect(drawn("卡就搁在那儿")).toBe("+卡就搁在那儿+" + ORIGINAL);
    });
});

describe("停在半截的稿接回原文", () => {
    /** 稿：没变的一截、换过的一截（原文、新写的）依次排。 */
    const PIECES: ReadonlyArray<string | readonly [string, string]> = ["星瑾没去碰那张卡", ["", "，指尖在桌沿上停了一下"], "。她看着蛋糕上的字，", ["看了很久", "一笔一画地读过去"], "。奶油塌了一角，", ["灯灭了", "窗外起了风"], "，没有人说话。"];
    const original = PIECES.map((piece) => (typeof piece === "string" ? piece : piece[0])).join("");
    const draft = PIECES.map((piece) => (typeof piece === "string" ? piece : piece[1])).join("");

    it("停在哪一个字上都不把字写两遍，也不丢没写到的原文", () => {
        let start = 0;
        let from = 0;
        for (const piece of PIECES) {
            const [old, fresh] = typeof piece === "string" ? [piece, piece] : piece;
            for (let length = 1; length <= fresh.length; length += 1) {
                const written = draft.slice(0, start + length);
                const {read, at} = cutDraft(original, written);
                const got = written.slice(0, read) + original.slice(at);
                // 停在新写的字上：被换掉的那一截还没写到头，原样留着。末尾一两个字后面的原文里也有时，分不清是不是走回去了，去掉它们。
                const held = [0, 1, 2].map((less) => written.slice(0, written.length - less) + original.slice(from));
                if (typeof piece !== "string") expect(held).toContain(got);
                // 停在没变的字上，就从那个字接着走原文；刚走回来一两个字时还认不准，当成停在它前面。
                else if (length > 2 || start === 0) expect(got).toBe(written + original.slice(from + length));
                else {
                    const before = PIECES[PIECES.indexOf(piece) - 1]!;
                    expect([written + original.slice(from + length), written.slice(0, -length) + original.slice(from - before[0]!.length)]).toContain(got);
                }
            }
            start += fresh.length;
            from += old.length;
        }
    });

    it("新写的话碰巧用了后面才有的四个字：中间那一大截原文不丢", () => {
        const long = `他没动。${"雨一直下，水顺着檐角往下淌。".repeat(4)}灯灭了一盏。`;
        expect(cutDraft(long, "他没动，只看见灯灭了一")).toEqual({read: "他没动，只看见".length, at: 3});
    });
});
