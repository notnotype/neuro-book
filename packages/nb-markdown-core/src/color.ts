/**
 * CSS Color 4 颜色值白名单校验（docs/specs/workspace/markdown-dialect.md 输出 15）：
 * `text-marks` 词法与编辑器 HTML 粘贴解析、官方站发布净化共用同一份判断，拒绝 `var()`、`url()`、`calc()` 等引用。
 */

/** CSS 的颜色名（CSS Color 4）。 */
const NAMED_COLORS = new Set(
    (
        "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse " +
        "chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta " +
        "darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
        "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
        "greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral " +
        "lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
        "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple " +
        "mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite " +
        "navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink " +
        "plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue " +
        "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen " +
        "transparent"
    ).split(" "),
);

const NUMBER = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[-+]?\\d+)?";
const PERCENT = `${NUMBER}%`;
const NUMBER_OR_PERCENT = `(?:${NUMBER}%?|none)`;
const HUE = `(?:${NUMBER}(?:deg|grad|rad|turn)?|none)`;
const ALPHA = NUMBER_OR_PERCENT;
/**
 * `rgb()`/`rgba()` 与 `hsl()`/`hsla()` 的参数：逗号写法三个或四个，空格写法三个、可带 `/ 透明度`（CSS Color 4）。`var()`、
 * `calc()` 这类引用与参数个数不对的都不是。
 */
const RGB = new RegExp(`^rgba?\\(\\s*(?:${NUMBER_OR_PERCENT}\\s*,\\s*${NUMBER_OR_PERCENT}\\s*,\\s*${NUMBER_OR_PERCENT}(?:\\s*,\\s*${ALPHA})?|${NUMBER_OR_PERCENT}\\s+${NUMBER_OR_PERCENT}\\s+${NUMBER_OR_PERCENT}(?:\\s*\\/\\s*${ALPHA})?)\\s*\\)$`, "iu");
const HSL = new RegExp(`^hsla?\\(\\s*(?:${HUE}\\s*,\\s*${PERCENT}\\s*,\\s*${PERCENT}(?:\\s*,\\s*${ALPHA})?|${HUE}\\s+${NUMBER_OR_PERCENT}\\s+${NUMBER_OR_PERCENT}(?:\\s*\\/\\s*${ALPHA})?)\\s*\\)$`, "iu");

/** 合法的颜色值（输出 15）：`#` 十六进制、`rgb()`、`hsl()`（含带透明度的写法）与颜色名；不能是 `var()`、`url()` 这类引用。 */
export function isColor(value: string): boolean {
    const color = value.trim();
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(color)) return true;
    if (RGB.test(color) || HSL.test(color)) return true;
    return NAMED_COLORS.has(color.toLowerCase());
}

/** `style` 属性里只有一条 `属性: 颜色`（可带结尾的分号）时返回颜色，否则为 null。 */
export function onlyColor(style: string | undefined, property: string): string | null {
    if (style === undefined) return null;
    const trimmed = style.trim();
    const body = trimmed.endsWith(";") ? trimmed.slice(0, -1).trimEnd() : trimmed;
    if (body.includes(";")) return null;
    const colon = body.indexOf(":");
    if (colon === -1) return null;
    if (body.slice(0, colon).trimEnd().toLowerCase() !== property.toLowerCase()) return null;
    const value = body.slice(colon + 1).trimStart();
    return value.length > 0 && isColor(value) ? value : null;
}
