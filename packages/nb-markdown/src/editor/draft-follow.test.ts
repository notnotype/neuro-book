import {describe, expect, it} from "bun:test";

import {followDraft} from "./draft-follow";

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
