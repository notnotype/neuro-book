import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {nbDesignTokens, nbElevationTokens, nbMotionTokens, nbRadiusTokens, nbReservedTokens, nbThemeDiffTokens, nbThemeSkyTokens, nbThemeSurfaceTokens, nbThemeTokens} from "./tokens";
import {nbColorwayVarKeys} from "../colorway/colorway-contract";

/**
 * 设计 token 层 + 主题层基线的兜底。
 *
 * 值的事实源是 src/tokens.css 与 src/theme.css（后者是与 Tailwind 主题键同名的那批，声明在 @theme static 里），
 * 名单在 theme/tokens.ts。两边任一侧漏改都会在这里失败。
 */

function readTokensCss(): string {
    return readFileSync(join(import.meta.dirname, "..", "tokens.css"), "utf-8");
}

/** theme.css 与 tokens.css 的合并文本：名单里的 token 落在两个文件中的哪一个，由它是否属于 Tailwind 主题命名空间决定。 */
function readDeclarationSources(): string {
    return `${readFileSync(join(import.meta.dirname, "..", "theme.css"), "utf-8")}\n${readTokensCss()}`;
}

describe("nb-ui design tokens", () => {
    it("declares every registered token in theme.css or tokens.css", () => {
        const css = readDeclarationSources();
        const missing = nbReservedTokens.filter((token) => !css.includes(`${token}:`));

        expect(missing, `theme.css 与 tokens.css 里缺少这些 token 的声明: ${missing.join(", ")}`).toEqual([]);
    });

    it("registers the menu radius as a design token with a baseline fallback", () => {
        expect(nbRadiusTokens).toContain("--radius-menu");
        expect(readTokensCss()).toContain("--radius-menu: var(--radius-panel)");
    });

    it("registers the tooltip radius as a design token that follows the control radius by default", () => {
        expect(nbRadiusTokens).toContain("--radius-tooltip");
        expect(readTokensCss()).toContain("--radius-tooltip: var(--radius-control)");
    });

    it("registers the button radii and the inline radius with a 3px baseline", () => {
        expect(nbRadiusTokens).toEqual(expect.arrayContaining(["--radius-button-sm", "--radius-button-md", "--radius-button-lg", "--radius-inline"]));
        expect(readTokensCss()).toContain("--radius-inline: 3px");
    });

    it("registers the tag radius, derived from the control radius with the inline radius as the floor", () => {
        expect(nbRadiusTokens).toContain("--radius-tag");
        expect(readTokensCss()).toContain("--radius-tag: max(var(--radius-inline), calc(var(--radius-control) - 1px))");
    });

    it("registers the compact dialog radius as a theme token that falls back to the dialog radius", () => {
        expect(nbThemeTokens).toContain("--radius-dialog-compact");
        expect(readTokensCss()).toContain("--radius-dialog-compact: var(--radius-dialog)");
    });

    it("registers the floating window radius as a theme token that falls back to the dialog radius", () => {
        expect(nbThemeTokens).toContain("--radius-window");
        expect(readTokensCss()).toContain("--radius-window: var(--radius-dialog)");
    });

    /*
     * 「一个主题都没装」是受支持的状态，所以主题层基线必须落在裸 :root 上，
     * 不能只在 :root[data-nb-theme] 下成立——否则零主题时角色映射全空，界面直接塌。
     */
    it("declares the theme-layer baseline outside any [data-nb-theme] block", () => {
        // 注释里提到这个选择器是允许的（正是用来解释主题怎么压过基线），只看真实选择器
        const withoutComments = readDeclarationSources().replaceAll(/\/\*[\s\S]*?\*\//g, "");
        const rootBlock = withoutComments.split("[data-nb-theme")[0] ?? "";
        const missing = nbThemeTokens.filter((token) => !rootBlock.includes(`${token}:`));

        expect(missing, `这些主题层变量没有裸 :root 默认值: ${missing.join(", ")}`).toEqual([]);
        expect(withoutComments, "theme.css 与 tokens.css 是库的基线，不该按具体主题分档——那是主题包自己 vars.css 的事").not.toContain(
            "[data-nb-theme",
        );
    });

    it("keeps tokens out of the per-colorway colour contract", () => {
        // 排版/间距/圆角/动效与主题层基线都不随配色变化，混进配色契约会让每套配色重复声明一遍
        const overlap = nbReservedTokens.filter((token) => (nbColorwayVarKeys as readonly string[]).includes(token));

        expect(overlap, `这些 token 不该同时出现在配色契约里: ${overlap.join(", ")}`).toEqual([]);
    });

    it("keeps the design-token and theme-layer registries disjoint", () => {
        const overlap = nbDesignTokens.filter((token) => (nbThemeTokens as readonly string[]).includes(token));

        expect(overlap, `这些变量在两张登记表里各出现了一次: ${overlap.join(", ")}`).toEqual([]);
    });

    it("derives elevation from the themed shadow colour, not fixed rgba", () => {
        // 阴影必须走 --shadow-color，否则换主题时阴影不跟着变
        const css = readTokensCss();
        const elevationLines = css
            .split(/\r?\n/)
            .filter((line) => /--elevation-(popover|dialog):/.test(line));

        expect(elevationLines).toHaveLength(2);
        for (const line of elevationLines) {
            expect(line, `${line.trim()} 没有引用 --shadow-color`).toContain("var(--shadow-color");
        }
    });

    it("减弱动效时有位移的时长归零，颜色与透明度用的几档留着（design-language.md 第六节）", () => {
        const css = readTokensCss();
        const reducedBlock = css.slice(css.indexOf("@media (prefers-reduced-motion"));

        for (const token of ["--motion-fast", "--motion-base", "--motion-reveal-in", "--motion-reveal-hold", "--motion-reveal-out"]) {
            expect(reducedBlock, `${token} 是给颜色与透明度的，减弱动效时不归零`).not.toContain(`${token}:`);
        }
        for (const token of ["--motion-enter", "--motion-move", "--motion-layout", "--motion-dialog", "--motion-dialog-leave"]) {
            // !important 是必需的：这一段是 :root（0,1,0），任意主题都写在 :root[data-nb-theme]（0,2,0）里，
            // 特异性天然更低；主题又来自第三方、选择器还能再往上加，靠特异性或顺序都没有稳赢的写法。
            expect(reducedBlock, `${token} 未在 reduced-motion 下归零并压过主题`).toContain(`${token}: 0ms !important`);
        }
    });

    it("思考星空的颜色亮暗各一套：写了的都登记，亮色那一套只有暗亮相同的几个不重写", () => {
        const css = readTokensCss().replaceAll(/\/\*[\s\S]*?\*\//gu, "");
        const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, selector = "", body = ""]) => ({selector, names: [...body.matchAll(/(--sky-[a-z0-9-]+):/gu)].map(([, name = ""]) => name)})).filter((block) => block.names.length > 0);
        const light = blocks.filter((block) => block.selector.includes("light"));
        const base = blocks.filter((block) => !block.selector.includes("light"));

        expect(base.flatMap((block) => block.names).sort()).toEqual([...nbThemeSkyTokens].sort());
        const inLight = new Set(light.flatMap((block) => block.names));
        expect([...inLight].filter((name) => !(nbThemeSkyTokens as readonly string[]).includes(name))).toEqual([]);
        expect(nbThemeSkyTokens.filter((name) => !inLight.has(name)).sort()).toEqual(["--sky-eclipse-flash-core", "--sky-paper"]);
    });

    it("时长的大小顺序：基线和每个主题都是 fast < base < move < enter < layout（design-language.md 第七节）", () => {
        const base = readTokensCss().slice(0, readTokensCss().indexOf("prefers-reduced-motion"));
        const value = (css: string, token: string): number | null => {
            const match = new RegExp(`${token}:\\s*(\\d+)ms`, "u").exec(css);
            return match === null ? null : Number(match[1]);
        };
        const baseline = (token: string): number => value(base, token) as number;
        for (const theme of ["", "aurora", "editorial", "macos", "nbook"]) {
            const css = theme === "" ? base : readFileSync(join(import.meta.dirname, "..", "..", "themes", theme, "vars.css"), "utf-8");
            const of = (token: string): number => value(css, token) ?? baseline(token);
            const order = [of("--motion-fast"), of("--motion-base"), of("--motion-move"), of("--motion-enter"), of("--motion-layout")];
            expect(order, theme).toEqual([...order].sort((left, right) => left - right));
            expect(new Set(order).size, theme).toBe(order.length);
        }
    });

    it("declares tokens only at :root, never per theme host", () => {
        // applyColorway 会给每个主题宿主加 .nb-ui-colorway，而 html 与 body 都是宿主。
        // 一旦 tokens.css 也按宿主声明，body 就会把 html 上的覆盖遮住，换肤层直接失效，
        // 且现象是「变量改了但元素没变」。2026-08-10 实测踩过这个坑，这条守住它。
        // 只看选择器：注释里提到这个 class 名是允许的（正是用来解释为什么不能用）。
        const withoutComments = readTokensCss().replaceAll(/\/\*[\s\S]*?\*\//g, "");

        expect(withoutComments, "tokens.css 不得按 .nb-ui-colorway 宿主重复声明 token，否则根级覆盖会被遮住").not.toContain(
            ".nb-ui-colorway",
        );
    });

    it("registers L1 optical surface, float shadow, spring easing and diff semantic tokens with styles.css utilities", () => {
        expect(nbMotionTokens).toContain("--ease-spring");
        expect(nbElevationTokens).toEqual(expect.arrayContaining(["--shadow-float", "--shadow-float-dragging"]));
        expect(nbThemeSurfaceTokens).toEqual(expect.arrayContaining([
            "--glass-bg",
            "--glass-bg-subtle",
            "--glass-blur",
            "--glass-border",
            "--glass-rim",
            "--glass-sheen",
            "--paper-surface",
            "--paper-shadow",
        ]));
        expect(nbThemeDiffTokens).toEqual(expect.arrayContaining([
            "--diff-del-bg",
            "--diff-del-mark",
            "--diff-add-bg",
            "--diff-add-mark",
        ]));
        const tokensCss = readTokensCss();
        expect(tokensCss).toContain("--ease-spring: cubic-bezier(0.22, 1, 0.36, 1)");
        const stylesCss = readFileSync(join(import.meta.dirname, "..", "styles.css"), "utf-8");
        for (const cls of [".nb-surface-glass-elevated", ".nb-surface-glass-subtle", ".nb-surface-paper", ".nb-focus-ring"]) {
            expect(stylesCss, `styles.css 缺少 L1 表面类 ${cls}`).toContain(cls);
        }
    });
});
