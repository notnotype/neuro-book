/** 三套画共用的画布工具：尺寸、离屏贴图与四芒星的轮廓。 */

import {clamp, lerp} from "./math";

/** 控件的尺寸，都按布局尺寸量（浮层入场时在缩放，屏幕上量到的偏小，星会对不准档名）。 */
export type SkyLayout = {
    /** 控件的宽（画布比它大一圈，大多少由各套画自己定）。 */
    readonly width: number;
    /** 第一档的中心与每档的宽。 */
    readonly start: number;
    readonly column: number;
    readonly levels: readonly string[];
    /** 默认档的序号；不知道默认是哪一档时为 -1，不画空心星。 */
    readonly home: number;
    /** 屏幕像素比，1 到 3。 */
    readonly ratio: number;
};

/** 画布相对控件左上角的位置与大小。 */
export type SkyBounds = {readonly left: number; readonly top: number; readonly width: number; readonly height: number};

export type Context = CanvasRenderingContext2D;

export type Stop = readonly [offset: number, color: string];

export function addStops(gradient: CanvasGradient, stops: readonly Stop[]): CanvasGradient {
    for (const [offset, color] of stops) gradient.addColorStop(clamp(offset, 0, 1), color);
    return gradient;
}

/** 离屏画布：不变的东西（星云、日冕、光斑）只画一次，之后逐帧贴图。 */
export function sheet(width: number, height: number, paint?: (context: Context) => void): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const context = canvas.getContext("2d");
    if (context !== null) paint?.(context);
    return canvas;
}

/** 云丝这类要逐像素算的贴图，两次打开浮层之间留着。颜色与像素比写在键里，换了主题自然另算；只留最近几张。 */
const kept = new Map<string, HTMLCanvasElement>();
const KEPT_SHEETS = 10;
export function keptSheet(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
    const canvas = kept.get(key) ?? make();
    kept.delete(key);
    kept.set(key, canvas);
    const oldest = kept.size > KEPT_SHEETS ? kept.keys().next().value : undefined;
    if (oldest !== undefined) kept.delete(oldest);
    return canvas;
}

/** 按档名查每一档的数值，档与档之间线性过渡；不认识的档名按中档算。 */
export function levelCurve(levels: readonly string[], values: Readonly<Record<string, number>>): {at(position: number): number} {
    const list = levels.map((level) => values[level] ?? values.medium ?? 0);
    return {
        at(position) {
            const place = clamp(position, 0, list.length - 1);
            const index = Math.min(Math.max(0, list.length - 2), Math.floor(place));
            return lerp(list[index] ?? 0, list[index + 1] ?? list[index] ?? 0, place - index);
        },
    };
}

/** 空心星所在的横坐标；没有默认档时放到画布外很远处，离它远近的判断照样成立。 */
export const homeX = (home: number, xAt: (place: number) => number): number => (home < 0 ? -9999 : xAt(home));

export function circle(context: Context, x: number, y: number, radius: number): void {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
}
