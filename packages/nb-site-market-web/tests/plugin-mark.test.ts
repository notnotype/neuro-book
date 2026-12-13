import {describe, expect, it} from "bun:test";

import {markHue, markLetter} from "../src/catalog/plugin-mark";

describe("插件字标", () => {
    it("字取显示名的第一个字：汉字、拉丁字母、代理对都按一个字取", () => {
        expect(markLetter("acme.outline", "大纲卡片")).toBe("大");
        expect(markLetter("acme.outline", "Outline")).toBe("O");
        expect(markLetter("acme.fire", "𠮷野家")).toBe("𠮷");
    });

    it("没有显示名时取 id 里点之后的第一个字母，大写；取不到时用问号", () => {
        expect(markLetter("acme.outline", null)).toBe("O");
        expect(markLetter("acme.outline", "  ")).toBe("O");
        expect(markLetter("acme.-x", undefined)).toBe("X");
        expect(markLetter("acme.---", null)).toBe("?");
    });

    it("色相只由 id 决定，落在 0 到 359，不同的 id 不会全撞成一个色", () => {
        expect(markHue("acme.outline")).toBe(markHue("acme.outline"));
        const hues = new Set(["acme.outline", "muer.persona", "linyu.ink", "qingyou.epub", "acme.wordgoal"].map(markHue));
        for (const hue of hues) expect(hue >= 0 && hue < 360).toBe(true);
        expect(hues.size).toBeGreaterThan(2);
    });
});
