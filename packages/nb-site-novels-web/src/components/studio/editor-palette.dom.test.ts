/**
 * 色板取样（`docs/specs/site/novels.md` 输出 26b）：主题变量采成 6 位十六进制，`onlyColor` 只认字面色值。
 * 换算、取样与整组采样分开测：整组采样用注入的取样函数，真实取样用 happy-dom 里能解析的 `var()`。
 */
import {afterEach, describe, expect, it} from "vitest";

import {cssColorToHex, resolveThemePalettes, sampleCssColorToHex} from "./editor-palette";

afterEach(() => {
    document.documentElement.removeAttribute("style");
    document.body.replaceChildren();
});

describe("cssColorToHex", () => {
    it.each([
        ["rgb(10, 20, 30)", "0a141e"],
        ["rgba(10, 20, 30, 0.5)", "0a141e"],
        ["rgb(10 20 30 / 40%)", "0a141e"],
        ["rgb(100% 0% 50%)", "ff0080"],
        ["color(srgb 1 0 0.5)", "ff0080"],
        ["  RGB(255, 255, 255) ", "ffffff"],
    ])("把 %s 换成 6 位十六进制", (resolved, digits) => {
        expect(cssColorToHex(resolved)).toBe(String.fromCharCode(35) + digits);
    });

    it.each(["", "red", "oklch(0.5 0.1 200)", "rgb(10, 20)", "rgb(a, b, c)"])("认不出的写法 %j 返回 null", (resolved) => {
        expect(cssColorToHex(resolved)).toBeNull();
    });
});

describe("sampleCssColorToHex", () => {
    it("按所在位置的主题变量算出十六进制", () => {
        document.documentElement.style.setProperty("--text-muted", "rgb(10, 20, 30)");
        const host = document.createElement("div");
        document.body.append(host);
        expect(sampleCssColorToHex(host, "var(--text-muted)")).toBe(String.fromCharCode(35) + "0a141e");
    });

    it("浏览器不认的表达式返回 null，不读继承来的字色", () => {
        const host = document.createElement("div");
        host.style.color = "rgb(1, 2, 3)";
        document.body.append(host);
        expect(sampleCssColorToHex(host, "not-a-color(")).toBeNull();
    });

    it("取样后不留探针节点", () => {
        document.documentElement.style.setProperty("--text-muted", "rgb(10, 20, 30)");
        const host = document.createElement("div");
        document.body.append(host);
        sampleCssColorToHex(host, "var(--text-muted)");
        expect(host.childElementCount).toBe(0);
    });
});

describe("resolveThemePalettes", () => {
    it("两组各六枚，每枚都是 6 位十六进制", () => {
        const host = document.createElement("div");
        let count = 0;
        const palettes = resolveThemePalettes(host, () => {
            count += 1;
            return String.fromCharCode(35) + count.toString(16).padStart(6, "0");
        });
        expect(palettes.text).toHaveLength(6);
        expect(palettes.highlight).toHaveLength(6);
        for (const swatch of [...palettes.text, ...palettes.highlight]) expect(swatch.value).toMatch(/^#[0-9a-f]{6}$/u);
    });

    it("采不出的那一枚略过，不整组失败", () => {
        const host = document.createElement("div");
        const palettes = resolveThemePalettes(host, (_host, expr) => (expr.startsWith("color-mix") ? null : String.fromCharCode(35) + "123456"));
        expect(palettes.text.map((swatch) => swatch.id)).toEqual(["muted", "accent"]);
        expect(palettes.highlight).toEqual([]);
    });
});
