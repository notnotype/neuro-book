/**
 * 方言块里作者写的文字颜色（`data-color`）的校验与按纸面调整。纯函数，不碰 DOM，由 `ReaderBlockHtml.vue` 调用。
 *
 * 作者按自己屏幕的纸面选色，读者的纸面可以是浅也可以是深：同一个 sienna 在浅纸上够清楚，在深纸上对比度只有 2.57。
 * 所以每个颜色出两个值，各自在对应纸面上保证 WCAG AA 的正文对比度；两个值怎样挑，由组件交给 CSS 的 `light-dark()`。
 *
 * 接受的写法与 `@notnotype/nb-markdown-core` 的 `isColor` 对齐（十六进制、`rgb()`、`hsl()`、CSS 颜色名），
 * 但本包的渲染层不许依赖它，所以名字表与解析在这里自带一份；两边的差异：
 * `transparent` 在这里算无效（透明的字读不到），`rgb()` 与 `hsl()` 的透明度被忽略（调整后的值一律不透明）。
 */

export interface Rgb {
    readonly r: number;
    readonly g: number;
    readonly b: number;
}

/** 正文对比度下限，WCAG AA。 */
export const MIN_TEXT_CONTRAST = 4.5;

/**
 * 校验用的两张标称纸面：站点主题 nbook 的稿面（`--page-surface` 取 `--bg-panel`）在浅色与深色下的色值。
 * 别的配色的纸面与它们略有出入时对比度会在 4.5 上下浮动，所以这里是“按标称纸面保证”，不是对任意纸面的保证。
 */
export const PAPER_LIGHT: Rgb = {r: 0xff, g: 0xfc, b: 0xf5};
export const PAPER_DARK: Rgb = {r: 0x2d, g: 0x29, b: 0x25};

/** CSS Color 4 的颜色名，值是不带 `#` 的十六进制；与 nb-markdown-core 的白名单同一批名字（不含 `transparent`）。 */
const NAMED_COLORS = new Map<string, string>(
    [
        "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4",
        "black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887",
        "cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc",
        "crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9",
        "darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00",
        "darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b",
        "darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493",
        "deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0",
        "forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080",
        "green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082",
        "ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd",
        "lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3",
        "lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa",
        "lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0",
        "lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa",
        "mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee",
        "mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa",
        "mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23",
        "orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee",
        "palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6",
        "purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513",
        "salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb",
        "slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c",
        "teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff",
        "whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32",
    ]
        .join(" ")
        .split(" ")
        .map((entry) => entry.split(":") as [string, string]),
);

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu;
const PERCENT = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?%$/iu;
const HUE = /^([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)(deg|grad|rad|turn)?$/iu;
const FUNCTION = /^(rgba?|hsla?)\(\s*([^()]*?)\s*\)$/iu;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 把 `rgb()` 的一个通道写法读成 0 到 255：数字按字面，百分数按 255 折算，`none` 当 0；写法不对返回 null。 */
function readChannel(token: string): number | null {
    if (token.toLowerCase() === "none") return 0;
    if (NUMBER.test(token)) return clamp(Number(token), 0, 255);
    if (PERCENT.test(token)) return clamp((Number.parseFloat(token) / 100) * 255, 0, 255);
    return null;
}

function readFraction(token: string): number | null {
    if (token.toLowerCase() === "none") return 0;
    if (PERCENT.test(token)) return clamp(Number.parseFloat(token) / 100, 0, 1);
    if (NUMBER.test(token)) return clamp(Number(token) / 100, 0, 1);
    return null;
}

/** 色相折成 0 到 360 度；单位缺省是度。 */
function readHue(token: string): number | null {
    if (token.toLowerCase() === "none") return 0;
    const match = HUE.exec(token);
    if (match === null) return null;
    const value = Number(match[1]);
    const unit = (match[2] ?? "deg").toLowerCase();
    const degrees = unit === "grad" ? value * 0.9 : unit === "rad" ? (value * 180) / Math.PI : unit === "turn" ? value * 360 : value;
    return ((degrees % 360) + 360) % 360;
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const sector = hue / 60;
    const x = chroma * (1 - Math.abs((sector % 2) - 1));
    const [r1, g1, b1] =
        sector < 1 ? [chroma, x, 0] : sector < 2 ? [x, chroma, 0] : sector < 3 ? [0, chroma, x] : sector < 4 ? [0, x, chroma] : sector < 5 ? [x, 0, chroma] : [chroma, 0, x];
    const offset = lightness - chroma / 2;
    return {r: (r1! + offset) * 255, g: (g1! + offset) * 255, b: (b1! + offset) * 255};
}

function rgbToHsl({r, g, b}: Rgb): {h: number; s: number; l: number} {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const delta = max - min;
    if (delta === 0) return {h: 0, s: 0, l};
    const s = delta / (1 - Math.abs(2 * l - 1));
    const h = max === rn ? ((gn - bn) / delta) % 6 : max === gn ? (bn - rn) / delta + 2 : (rn - gn) / delta + 4;
    return {h: ((h * 60) % 360 + 360) % 360, s, l};
}

/** 解析一个颜色值；不是合法写法（含 `var()`、`url()`、`transparent`）返回 null。透明度被忽略。 */
export function parseCssColor(value: string): Rgb | null {
    const text = value.trim();
    if (text === "") return null;
    if (text.startsWith("#")) {
        const digits = text.slice(1);
        if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(digits)) return null;
        const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join("") : digits;
        return {r: Number.parseInt(full.slice(0, 2), 16), g: Number.parseInt(full.slice(2, 4), 16), b: Number.parseInt(full.slice(4, 6), 16)};
    }
    const fn = FUNCTION.exec(text);
    if (fn !== null) {
        // 逗号写法与空格写法（可带 `/ 透明度`）都收；拆开后个数必须是三个颜色分量加至多一个透明度。
        const tokens = fn[2]!.split(/\s*[,/]\s*|\s+/u).filter((token) => token !== "");
        if (tokens.length < 3 || tokens.length > 4) return null;
        if (tokens.length === 4 && readFraction(tokens[3]!) === null && readChannel(tokens[3]!) === null) return null;
        if (fn[1]!.toLowerCase().startsWith("rgb")) {
            const channels = tokens.slice(0, 3).map(readChannel);
            return channels.includes(null) ? null : {r: channels[0]!, g: channels[1]!, b: channels[2]!};
        }
        const hue = readHue(tokens[0]!);
        const saturation = readFraction(tokens[1]!);
        const lightness = readFraction(tokens[2]!);
        return hue === null || saturation === null || lightness === null ? null : hslToRgb(hue, saturation, lightness);
    }
    const named = NAMED_COLORS.get(text.toLowerCase());
    if (named === undefined) return null;
    return {r: Number.parseInt(named.slice(0, 2), 16), g: Number.parseInt(named.slice(2, 4), 16), b: Number.parseInt(named.slice(4, 6), 16)};
}

function relativeLuminance({r, g, b}: Rgb): number {
    const linear = (channel: number): number => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2.x 的对比度，1 到 21。 */
export function contrastRatio(a: Rgb, b: Rgb): number {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function roundChannels({r, g, b}: Rgb): Rgb {
    return {r: Math.round(clamp(r, 0, 255)), g: Math.round(clamp(g, 0, 255)), b: Math.round(clamp(b, 0, 255))};
}

/** 把 RGB 取整、夹到合法范围，写成 `#rrggbb`。 */
export function toHex(color: Rgb): string {
    const {r, g, b} = roundChannels(color);
    return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * 在纸面上读不清（对比度低于下限）的颜色，保持色相与饱和度，只沿亮度方向挪到刚好够的位置：
 * 浅纸往暗挪，深纸往亮挪。已经够清楚的原样返回。两个端点（纯黑、纯白）对任一纸面都满足下限，所以总找得到。
 * 固定色相与饱和度时 HSL 的亮度与相对亮度同向变化，所以可以二分。
 */
export function readableOn(color: Rgb, paper: Rgb, minContrast: number = MIN_TEXT_CONTRAST): Rgb {
    if (contrastRatio(color, paper) >= minContrast) return color;
    const {h, s, l} = rgbToHsl(color);
    const towardDark = relativeLuminance(paper) > 0.5;
    // good 一端总满足下限，bad 一端不满足；每轮取中点，把 good 逼近边界。
    // 比较与返回都用取整后的颜色：最后写出的是 8 位通道，取整前刚好够的值取整后可能差一点点。
    const at = (lightness: number): Rgb => roundChannels(hslToRgb(h, s, lightness));
    let good = towardDark ? 0 : 1;
    let bad = l;
    for (let step = 0; step < 24; step += 1) {
        const middle = (good + bad) / 2;
        if (contrastRatio(at(middle), paper) >= minContrast) good = middle;
        else bad = middle;
    }
    return at(good);
}

export interface BlockColorPair {
    /** 浅纸面上用的 `#rrggbb`。 */
    readonly light: string;
    /** 深纸面上用的 `#rrggbb`。 */
    readonly dark: string;
}

/** 作者写的颜色映射成浅、深两个纸面各一个可读的值；不是合法颜色返回 null（调用方不上色，文字用正文色）。 */
export function mapBlockColor(raw: string): BlockColorPair | null {
    const color = parseCssColor(raw);
    if (color === null) return null;
    return {light: toHex(readableOn(color, PAPER_LIGHT)), dark: toHex(readableOn(color, PAPER_DARK))};
}
