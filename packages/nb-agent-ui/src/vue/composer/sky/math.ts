/** 三套思考星空共用的数学与颜料：插值、固定种子的随机数、颜色。纯函数，不碰 DOM。 */

export const TAU = Math.PI * 2;

export const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
export const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** `value` 从 `from` 走到 `to` 时，从 0 平滑升到 1。 */
export const ramp = (value: number, from: number, to: number): number => smooth(clamp((value - from) / (to - from), 0, 1));
/** 结果总是非负的取余：横向循环的贴图用。 */
export const mod = (value: number, size: number): number => ((value % size) + size) % size;

/** 固定种子的随机数序列：同一片星空每次打开都一样，减弱动效时的静帧也一样。 */
export function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

/** 按序号取的固定随机数：不用记住序列走到哪里。 */
export function scatter(index: number, salt = 0): number {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

/** 红、绿、蓝（0 到 255）与不透明度（0 到 1）。 */
export type Ink = readonly [red: number, green: number, blue: number, alpha: number];

export const mix = (from: Ink, to: Ink, t: number): Ink => [Math.round(lerp(from[0], to[0], t)), Math.round(lerp(from[1], to[1], t)), Math.round(lerp(from[2], to[2], t)), lerp(from[3], to[3], t)];

/** 颜色写成画布认的文字；`alpha` 再乘在颜色自己的不透明度上。 */
export const css = (ink: Ink, alpha = 1): string => `rgba(${String(ink[0])},${String(ink[1])},${String(ink[2])},${clamp(alpha * ink[3], 0, 1).toFixed(3)})`;

/**
 * 蒙版用的不透明度：合成方式是 `destination-in`、`destination-out` 时画布只看不透明度，颜色不会出现在画面上，所以这里的黑
 * 不是一种外观颜色，不进主题变量。
 */
export const mask = (alpha: number): string => `rgba(0,0,0,${clamp(alpha, 0, 1).toFixed(3)})`;

/** 相对亮度（WCAG）：判底色是暗还是亮。 */
export function luminance(ink: Ink): number {
    const channel = (value: number): number => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(ink[0]) + 0.7152 * channel(ink[1]) + 0.0722 * channel(ink[2]);
}

/** 横向能首尾相接的分形噪声：`period` 是横向一圈的格数，`octaves` 是叠几层。 */
export function tiledNoise(random: () => number): (x: number, y: number, period: number, octaves: number) => number {
    const grid = Float32Array.from({length: 256 * 64}, random);
    const at = (x: number, y: number, period: number): number => {
        const column = Math.floor(x);
        const row = Math.floor(y);
        const fx = smooth(x - column);
        const fy = smooth(y - row);
        const cell = (i: number, j: number): number => grid[mod(i, period) + mod(j, 64) * 256]!;
        return lerp(lerp(cell(column, row), cell(column + 1, row), fx), lerp(cell(column, row + 1), cell(column + 1, row + 1), fx), fy);
    };
    return (x, y, period, octaves) => {
        let value = 0;
        let amplitude = 0.5;
        let sum = 0;
        for (let octave = 0, frequency = 1; octave < octaves; octave += 1, frequency *= 2) {
            value += at(x * frequency, y * frequency + octave * 7.3, period * frequency) * amplitude;
            sum += amplitude;
            amplitude *= 0.55;
        }
        return value / sum;
    };
}
