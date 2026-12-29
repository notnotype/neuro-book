/**
 * 从主题变量读画布的颜色。画布不认 `var()`，所以在这里解析成数值；变量名单与两档取值在 nb-ui（`nbThemeSkyTokens`、
 * `tokens.css` 的“思考星空”）。
 */

import {luminance} from "./math";
import type {Ink} from "./math";

export type SkyInks<Name extends string> = Readonly<Record<Name, Ink>> & {
    /** 底是暗的：光用叠加画；亮底上叠加会变白，照常盖上去。按底色自己的亮度判，自定义配色也成立。 */
    readonly dark: boolean;
};

const NOTHING: Ink = [0, 0, 0, 0];

/** 认 `#rgb`、`#rrggbb`、`rgb()`、`rgba()` 与 `color(srgb …)`；别的写法返回 null。 */
export function parseInk(text: string): Ink | null {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(text)?.[1];
    if (hex !== undefined) {
        const full = hex.length === 3 ? Array.from(hex, (digit) => digit + digit).join("") : hex;
        return [Number.parseInt(full.slice(0, 2), 16), Number.parseInt(full.slice(2, 4), 16), Number.parseInt(full.slice(4, 6), 16), 1];
    }
    const call = /^(rgba?|color)\((?:srgb\s+)?([^()]+)\)$/iu.exec(text);
    if (call === null) return null;
    const parts = call[2]!.split(/[\s,/]+/u).filter((part) => part !== "").map((part) => (part.endsWith("%") ? Number.parseFloat(part) / 100 : Number.parseFloat(part)));
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
    const scale = call[1]!.toLowerCase() === "color" ? 255 : 1;
    return [Math.round(parts[0]! * scale), Math.round(parts[1]! * scale), Math.round(parts[2]! * scale), parts[3] ?? 1];
}

/**
 * 读一组 `--sky-*`。主题可能把变量写成 `color-mix()` 这类要浏览器算的值：直接解析不了时，借一个不显示的元素的 `color`
 * 让浏览器算成数值。变量没有声明时当成透明，不画那一笔。
 */
export function readSkyInks<Name extends string>(host: Element, names: Readonly<Record<Name, string>>): SkyInks<Name> {
    const styles = getComputedStyle(host);
    let probe: HTMLElement | null = null;
    const read = (token: string): Ink => {
        const text = styles.getPropertyValue(token).trim();
        if (text === "") return NOTHING;
        const direct = parseInk(text);
        if (direct !== null) return direct;
        if (probe === null) {
            probe = document.createElement("span");
            probe.hidden = true;
            host.append(probe);
        }
        probe.style.color = `var(${token})`;
        return parseInk(getComputedStyle(probe).color) ?? NOTHING;
    };
    const inks = Object.fromEntries(Object.entries<string>(names).map(([name, token]) => [name, read(token)])) as Record<Name, Ink>;
    const dark = luminance(read("--sky-paper")) < 0.2;
    (probe as HTMLElement | null)?.remove();
    return {...inks, dark};
}
