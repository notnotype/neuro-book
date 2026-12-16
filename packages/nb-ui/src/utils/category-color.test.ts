import {describe, expect, it} from "vitest";

import {CATEGORY_TEXT_MIX, categoryColorTokens} from "./category-color";

/** nbook 亮暗两态的面板底与正文色（`themes/nbook/vars.css`）。 */
const THEMES = {
    light: {panel: "#fffcf5", text: "#1f1c17"},
    dark: {panel: "#2d2925", text: "#efe9df"},
} as const;

/** 视角色板的八个深色（oklch 0.5 上下，转成 sRGB）与几个常见的浅色分类色。 */
const SWATCHES = ["#2a68a8", "#077952", "#9f6202", "#79519a", "#ad4d3c", "#007984", "#60752f", "#9f4b73"];
const COMMON = ["#f5c542", "#a3e635", "#7bd88f", "#ff8fb1", "#ff9f0a", "#3b82f6", "#ef4444", "#22d3ee"];

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16)) as unknown as Rgb;
const mix = (a: Rgb, b: Rgb, share: number): Rgb => [0, 1, 2].map((index) => a[index]! * share + b[index]! * (1 - share)) as unknown as Rgb;
function luminance(color: Rgb): number {
    const [r, g, b] = color.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (high + 0.05) / (low + 0.05);
}

describe("分类色的配方", () => {
    it.each(Object.entries(THEMES))("柔光外观的字对底：色板与常见分类色在 %s 主题里都不低于 4.5:1", (_name, theme) => {
        const panel = rgb(theme.panel);
        const text = rgb(theme.text);
        for (const hex of [...SWATCHES, ...COMMON]) {
            const color = rgb(hex);
            const ratio = contrast(mix(color, text, CATEGORY_TEXT_MIX / 100), mix(color, panel, 0.12));
            expect(ratio, hex).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("给出字色、底、悬停底、描边与实心底", () => {
        const tokens = categoryColorTokens("#9f6202");
        expect(tokens.solid).toBe("#9f6202");
        expect(tokens.fg).toContain("#9f6202 45%");
        expect(tokens.bg).toContain("12%");
        expect(tokens.bgHover).toContain("20%");
        expect(tokens.border).toContain("30%");
    });
});
