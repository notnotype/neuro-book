/**
 * 方言块颜色的校验与按纸面调整：读者在浅、深纸面上都要能读清作者写的颜色（对比度不低于 4.5），
 * 同时不放过不合法的写法。
 */

import {describe, expect, it} from "vitest";

import {contrastRatio, mapBlockColor, MIN_TEXT_CONTRAST, PAPER_DARK, PAPER_LIGHT, parseCssColor} from "./block-colors";

describe("parseCssColor", () => {
    it("读十六进制、rgb()、hsl() 与颜色名，写法不对的返回 null", () => {
        expect(parseCssColor("#a0522d")).toEqual({r: 160, g: 82, b: 45});
        expect(parseCssColor("#ABC")).toEqual({r: 170, g: 187, b: 204});
        expect(parseCssColor("rgb(160, 82, 45)")).toEqual({r: 160, g: 82, b: 45});
        expect(parseCssColor("rgb(160 82 45 / 50%)")).toEqual({r: 160, g: 82, b: 45});
        expect(parseCssColor("sienna")).toEqual({r: 160, g: 82, b: 45});
        expect(parseCssColor("SIENNA")).toEqual({r: 160, g: 82, b: 45});
        const hsl = parseCssColor("hsl(120, 100%, 25%)")!;
        expect([hsl.r, hsl.g, hsl.b].map(Math.round)).toEqual([0, 128, 0]);
        for (const bad of ["", "var(--x)", "url(x)", "transparent", "#12", "#12345", "rgb(1, 2)", "rgb(1, 2, 3, 4, 5)", "rgb(a, b, c)", "calc(1)", "notacolor", "red; background: blue"]) {
            expect(parseCssColor(bad)).toBeNull();
        }
    });
});

describe("mapBlockColor", () => {
    // 深纸面上读不清的 sienna 是这套映射要修的原问题（计划里记的 2.57）。
    it("sienna 在深纸面上原本只有约 2.57，映射后两张纸面都不低于 4.5", () => {
        const sienna = parseCssColor("sienna")!;
        expect(contrastRatio(sienna, PAPER_DARK)).toBeLessThan(3);
        const pair = mapBlockColor("sienna")!;
        expect(contrastRatio(parseCssColor(pair.light)!, PAPER_LIGHT)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        expect(contrastRatio(parseCssColor(pair.dark)!, PAPER_DARK)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        // 浅纸面上原本就清楚，保持作者写的值。
        expect(pair.light).toBe("#a0522d");
        expect(pair.dark).not.toBe("#a0522d");
    });

    it("一批常见颜色：任何写法在两张纸面上都不低于 4.5，且不改变已经清楚的颜色", () => {
        const samples = ["red", "yellow", "white", "black", "navy", "gold", "#00f", "hotpink", "rgb(30, 30, 30)", "hsl(200 80% 50%)", "lightgray", "darkred", "#0000ff", "limegreen"];
        for (const sample of samples) {
            const pair = mapBlockColor(sample)!;
            expect(contrastRatio(parseCssColor(pair.light)!, PAPER_LIGHT)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
            expect(contrastRatio(parseCssColor(pair.dark)!, PAPER_DARK)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        }
        // 原本清楚的一侧不动；读不清的一侧只提亮或压暗到刚好够，不是直接换成纯黑纯白。
        expect(mapBlockColor("black")!.light).toBe("#000000");
        expect(mapBlockColor("black")!.dark).not.toBe("#ffffff");
        expect(mapBlockColor("white")!.dark).toBe("#ffffff");
        expect(mapBlockColor("white")!.light).not.toBe("#ffffff");
    });

    it("调整保持色相：偏红的颜色调整后仍然偏红", () => {
        const pair = mapBlockColor("#c04040")!;
        const dark = parseCssColor(pair.dark)!;
        expect(dark.r).toBeGreaterThan(dark.g);
        expect(dark.r).toBeGreaterThan(dark.b);
    });

    it("不合法的颜色返回 null", () => {
        expect(mapBlockColor("var(--accent-main)")).toBeNull();
        expect(mapBlockColor("transparent")).toBeNull();
        expect(mapBlockColor("")).toBeNull();
    });
});
