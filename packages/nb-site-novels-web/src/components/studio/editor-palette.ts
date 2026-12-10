/**
 * 色板：文字颜色与高亮底色各六枚，取主题变量在当下主题里的实际色，换成 6 位十六进制再交给编辑器。
 *
 * 为什么要采样：`nb-markdown-core` 的 `onlyColor` 只认字面色值（十六进制、`rgb()` 一类），不认 `var(--...)` 与 `color-mix()`；
 * 站点源码又不能写字面色（`tests/design-guards.test.ts`），颜色要随主题。所以运行时让浏览器算出主题色，再读成十六进制。
 * 写进文稿的是采样那一刻的字面色，之后换主题不会跟着变；这是 `onlyColor` 的限制，不是这里能解决的。
 *
 * 采样分两步：量取（探针节点加 `getComputedStyle`）与换算（`cssColorToHex`，纯函数）。浏览器对 `color-mix()` 的计算值写成
 * `color(srgb r g b)`，对普通色写成 `rgb()`，这两种直接换算；别的写法（`oklch()` 等）才退到 1×1 画布读像素。
 */

import type {NovelsTextKey} from "../../text";
import type {PaletteSwatch} from "./editor-tools-model";

const HASH = String.fromCharCode(35);

function toHexByte(channel: number): string {
    return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0");
}

function toHex(red: number, green: number, blue: number): string {
    return `${HASH}${toHexByte(red)}${toHexByte(green)}${toHexByte(blue)}`;
}

/** `50%` 或 `0.5`：按 `scale`（百分数对应的满值）取数。 */
function channelValue(token: string, scale: number): number | null {
    const number = Number.parseFloat(token);
    if (Number.isNaN(number)) return null;
    return token.endsWith("%") ? (number / 100) * scale : number;
}

/**
 * 把浏览器给出的计算色换成 6 位十六进制（小写）；认不出的写法返回 null，由调用方退到画布。透明度被丢掉：色板里的色都不透明。
 * 认 `rgb()`、`rgba()`（逗号或空格分隔，可带 `/ 透明度`）与 `color(srgb r g b)`（分量为 0 到 1）。
 */
export function cssColorToHex(resolved: string): string | null {
    const text = resolved.trim().toLowerCase();
    const rgb = /^rgba?\(([^)]+)\)$/u.exec(text);
    if (rgb !== null) {
        const parts = rgb[1]!.split(/[\s,/]+/u).filter((part) => part !== "");
        const channels = parts.slice(0, 3).map((part) => channelValue(part, 255));
        if (channels.length === 3 && channels.every((value): value is number => value !== null)) return toHex(channels[0]!, channels[1]!, channels[2]!);
        return null;
    }
    const srgb = /^color\(\s*srgb\s+([^)]+)\)$/u.exec(text);
    if (srgb !== null) {
        const parts = srgb[1]!.split(/[\s/]+/u).filter((part) => part !== "");
        const channels = parts.slice(0, 3).map((part) => channelValue(part, 1));
        if (channels.length === 3 && channels.every((value): value is number => value !== null)) return toHex(channels[0]! * 255, channels[1]! * 255, channels[2]! * 255);
        return null;
    }
    return null;
}

/** 画布读像素：只给 `cssColorToHex` 认不出的写法用；没有 2D 画布（或不是颜色）时为 null。 */
function sampleWithCanvas(resolved: string): string | null {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", {willReadFrequently: true});
    if (context === null) return null;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = resolved;
    context.fillRect(0, 0, 1, 1);
    const data = context.getImageData(0, 0, 1, 1).data;
    return toHex(data[0] ?? 0, data[1] ?? 0, data[2] ?? 0);
}

/**
 * 在 `host` 里挂一个看不见的探针节点，让浏览器按它所在位置的主题变量算出 `cssExpr` 的颜色，换成十六进制。
 * 表达式写错（浏览器不认）或读不出时为 null：探针的 `color` 设不上时会继承宿主的字色，所以先核对设上了没有。
 */
export function sampleCssColorToHex(host: HTMLElement, cssExpr: string): string | null {
    const probe = document.createElement("span");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.color = cssExpr;
    // 浏览器不认这个表达式时 `style.color` 保持空：不能读继承来的字色当作结果。
    if (probe.style.color === "") return null;
    host.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    if (resolved === "") return null;
    return cssColorToHex(resolved) ?? sampleWithCanvas(resolved);
}

interface SwatchSpec {
    readonly id: string;
    readonly labelKey: NovelsTextKey;
    readonly expr: string;
}

const TEXT_SPECS: readonly SwatchSpec[] = [
    {id: "muted", labelKey: "studio.editor.tools.palette.muted", expr: "var(--text-muted)"},
    {id: "accent", labelKey: "studio.editor.tools.palette.accent", expr: "var(--accent-text)"},
    {id: "info", labelKey: "studio.editor.tools.palette.info", expr: "color-mix(in srgb, var(--status-info) 78%, var(--page-ink))"},
    {id: "success", labelKey: "studio.editor.tools.palette.success", expr: "color-mix(in srgb, var(--status-success) 76%, var(--page-ink))"},
    {id: "warning", labelKey: "studio.editor.tools.palette.warning", expr: "color-mix(in srgb, var(--status-warning) 80%, var(--page-ink))"},
    {id: "danger", labelKey: "studio.editor.tools.palette.danger", expr: "color-mix(in srgb, var(--status-danger) 82%, var(--page-ink))"},
];

const HIGHLIGHT_SPECS: readonly SwatchSpec[] = [
    {id: "paper", labelKey: "studio.editor.tools.palette.hlPaper", expr: "color-mix(in srgb, var(--text-main) 10%, var(--page-surface))"},
    {id: "warning", labelKey: "studio.editor.tools.palette.hlWarning", expr: "color-mix(in srgb, var(--status-warning) 26%, var(--page-surface))"},
    {id: "success", labelKey: "studio.editor.tools.palette.hlSuccess", expr: "color-mix(in srgb, var(--status-success) 22%, var(--page-surface))"},
    {id: "info", labelKey: "studio.editor.tools.palette.hlInfo", expr: "color-mix(in srgb, var(--status-info) 22%, var(--page-surface))"},
    {id: "accent", labelKey: "studio.editor.tools.palette.hlAccent", expr: "color-mix(in srgb, var(--accent-main) 20%, var(--page-surface))"},
    {id: "danger", labelKey: "studio.editor.tools.palette.hlDanger", expr: "color-mix(in srgb, var(--status-danger) 20%, var(--page-surface))"},
];

export interface ThemePalettes {
    readonly text: PaletteSwatch[];
    readonly highlight: PaletteSwatch[];
}

/** 采样两组色板；采不出的那一枚略过（色板短一枚，不整组失败）。 */
export function resolveThemePalettes(host: HTMLElement, sample: (host: HTMLElement, cssExpr: string) => string | null = sampleCssColorToHex): ThemePalettes {
    const collect = (specs: readonly SwatchSpec[]): PaletteSwatch[] => {
        const swatches: PaletteSwatch[] = [];
        for (const spec of specs) {
            const value = sample(host, spec.expr);
            if (value !== null) swatches.push({id: spec.id, labelKey: spec.labelKey, value});
        }
        return swatches;
    };
    return {text: collect(TEXT_SPECS), highlight: collect(HIGHLIGHT_SPECS)};
}
