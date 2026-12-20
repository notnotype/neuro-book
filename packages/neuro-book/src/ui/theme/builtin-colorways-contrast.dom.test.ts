/**
 * 内置配色的对比度（nb-ui 设计语言“五、颜色角色”的“对比度”，WCAG 2.2 AA）。放在 dom 测试里：主题包的入口带着 CSS 与 DOM 类型，
 * 只有前端的 Vite 配置收得下。
 */
import {describe, expect, it} from "vitest";
import macosTheme from "@notnotype/nb-ui/themes/macos";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";

import {BUILTIN_THEME_CONTRIBUTIONS} from "nbook/plugins/workbench/shared/themes";

import {composite, contrast, parseColor} from "./color";
import type {Rgba} from "./color";
import {checkContrast} from "./contrast-checks";

type Colors = Readonly<Record<string, string | undefined>>;
const PACKS: Readonly<Record<string, Readonly<Record<string, Colors>>>> = {nbook: nbookTheme.colorways ?? {}, macos: macosTheme.colorways ?? {}};

// 用主题编辑器同一段计算，内置配色和用户自己的配色按同一把尺子量。主题包自带的与工作台声明的（声明里没写的取主题包缺省的，同 `productTheme`）都量。
const BUILTIN: ReadonlyArray<readonly [string, Colors]> = [
    ...Object.values(PACKS).flatMap((colorways) => Object.entries(colorways)),
    ...BUILTIN_THEME_CONTRIBUTIONS.flatMap(({id, declaration}) => (["light", "dark"] as const).flatMap((appearance): Array<readonly [string, Colors]> => {
        const look: {readonly colors?: Colors} = declaration[appearance];
        return look.colors === undefined ? [] : [[`${id} ${appearance}`, {...PACKS[declaration.base]?.[`${declaration.base}-${appearance}`], ...look.colors}]];
    })),
];

const solid = (colors: Readonly<Record<string, string | undefined>>, name: string): Rgba => {
    const value = colors[name];
    const color = value === undefined ? null : parseColor(value);
    if (color === null) throw new Error(`${name} 读不懂：${String(value)}`);
    return color;
};

describe("内置配色的对比度", () => {
    it("主题包自带的四种与工作台声明的每一套都在", () => {
        expect(BUILTIN.map(([id]) => id).sort()).toEqual([
            "eye-green dark", "eye-green light", "eye-sepia dark", "eye-sepia light", "macos-dark", "macos-light", "moon-gray dark", "moon-gray light",
            "nbook dark", "nbook light", "nbook-dark", "nbook-light", "xiang dark", "xiang light",
        ]);
    });

    for (const [id, colors] of BUILTIN) {
        it(`${id}：文字类变量对它们落的每个底都不低于 4.5`, () => {
            const failing = checkContrast(colors)
                .filter((check) => check.ok !== true)
                .map((check) => `${check.key} 对 ${String(check.against)} 只有 ${check.ratio?.toFixed(2) ?? "（读不懂）"}`);
            expect(failing).toEqual([]);
        });

        it(`${id}：焦点外框对面板不低于 3`, () => {
            // 两套主题的 vars.css 都写：`--control-outline: color-mix(in srgb, var(--text-main) 16%, transparent)`，
            // `--focus-outline: color-mix(in srgb, var(--accent-main) 80%, var(--control-outline))`。color-mix 按预乘 alpha 混，
            // 结果再叠在面板上。主题改了这两行，这里跟着改。
            const panel = solid(colors, "--bg-panel");
            const accent = solid(colors, "--accent-main");
            const text = solid(colors, "--text-main");
            const outlineAlpha = 0.16;
            const alpha = 0.8 + 0.2 * outlineAlpha;
            const channel = (a: number, t: number) => (0.8 * a + 0.2 * outlineAlpha * t) / alpha;
            const focusOutline = {r: channel(accent.r, text.r), g: channel(accent.g, text.g), b: channel(accent.b, text.b), a: alpha};
            expect(contrast(composite(focusOutline, panel), panel)).toBeGreaterThanOrEqual(3);
        });
    }
});
