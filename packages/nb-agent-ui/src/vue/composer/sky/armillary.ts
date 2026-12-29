/**
 * 星渊天仪（缺省）：一张静默的星图，一重重立起来的天仪，和它背后流动的星河。
 *
 * 画面由档名决定，不由第几格决定：每样东西都写明从第几“级”长出来（`STAGE`），所以同一个“高”在四档和六档里一样强。
 * 数值照评审定稿（w00074 t03 的 `r12-star/f2.html`）。
 */

import {TAU, clamp, css, lerp, mask, mix, mod, ramp, seeded, tiledNoise} from "./math";
import type {Ink} from "./math";
import type {SkyInput, SkyScene} from "./clock";
import {readSkyInks} from "./palette";
import type {SkyInks} from "./palette";
import {addStops, circle, homeX, keptSheet, levelCurve, sheet} from "./surface";
import type {Context, SkyBounds, SkyLayout, Stop} from "./surface";

const TOKENS = {
    paper: "--sky-paper",
    ink: "--sky-armillary-ink",
    gold: "--sky-armillary-gold",
    hot: "--sky-armillary-hot",
    red: "--sky-armillary-red",
    core: "--sky-armillary-core",
    pip: "--sky-armillary-pip",
    giltDeep: "--sky-armillary-gilt-deep",
    giltShine: "--sky-armillary-gilt-shine",
    nebula1: "--sky-armillary-nebula-1",
    nebula2: "--sky-armillary-nebula-2",
    nebula3: "--sky-armillary-nebula-3",
    nebula4: "--sky-armillary-nebula-4",
} as const;
type Inks = SkyInks<keyof typeof TOKENS>;

/** 滑轨所在的高度；画布四周比控件多出的部分：下面盖满底边，上面伸进列表底下，竖芒与光波不被裁平。 */
const Y = 15;
const PAD_X = 11;
const PAD_TOP = 84;
const HEIGHT = 170;

const STAGE = {off: 0, minimal: 0.6, low: 1, medium: 2, high: 3, xhigh: 4, max: 5} as const;
/** 准星“咔哒”一下的轻重。 */
const WEIGHT = {off: 0, minimal: 0.12, low: 0.2, medium: 0.5, high: 0.85, xhigh: 1, max: 1} as const;

/** 主环与光波在同一个面上：波是从环上荡出去的。 */
const TILT = 1.24;
const ROLL = -0.2;
const SQUASH = Math.cos(TILT);

const NEBULA_WIDTH = 420;
const NEBULA_HEIGHT = 56;
/** 贴图比画面密一半，云丝才细。 */
const NEBULA_DENSITY = 1.5;

/** 光波几道、一道活多久、余韵多久之后算停稳（秒）。 */
const WAVE_COUNT = 3;
const WAVE_LIFE = 1.75;
const RING_OUT = 2.2;

type Hoop = {readonly x: number; readonly y: number; readonly radius: number; readonly ax: number; readonly ay: number; readonly bx: number; readonly by: number; readonly az: number; readonly bz: number; readonly near: number};
type Star = {readonly layer: 0 | 1 | 2; readonly x: number; readonly y: number; readonly need: number; readonly wait: number; readonly radius: number; readonly gold: boolean; readonly twinkle: number};
type Wave = {readonly radius: number; readonly alpha: number; readonly order: number};

/** 一条横着的星云带，中间有断续的暗尘带；斜度在贴的时候再加。 */
function paintNebula(inks: Inks): HTMLCanvasElement {
    const width = NEBULA_WIDTH * NEBULA_DENSITY;
    const height = NEBULA_HEIGHT * NEBULA_DENSITY;
    return sheet(width, height, (context) => {
        const image = context.createImageData(width, height);
        const noise = tiledNoise(seeded(77));
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
                const nx = (x / width) * 9;
                const ny = (y / height) * 2.2;
                const warp = noise(nx, ny + 9, 9, 3) - 0.5;
                const body = noise(nx + warp * 1.6, ny + warp * 2, 9, 6);
                const across = (y / height - 0.5) * 2 + warp * 0.55;
                const veil = Math.exp(-across * across * 4.2);
                const lane = 1 - 0.75 * Math.exp(-(((across + 0.05 + (body - 0.5) * 0.9) / 0.13) ** 2)) * ramp(noise(nx, ny + 21, 9, 2), 0.35, 0.6);
                const density = veil * ramp(body, 0.3, 0.74) * lane;
                const hue = noise(nx + 3, ny + 31, 9, 3);
                const color = hue > 0.56 ? mix(inks.nebula1, inks.nebula3, ramp(hue, 0.56, 0.8) * 0.8) : mix(inks.nebula1, hue < 0.42 ? inks.nebula4 : inks.nebula2, ramp(0.54 - hue, 0, 0.2));
                const offset = (y * width + x) * 4;
                image.data[offset] = color[0];
                image.data[offset + 1] = color[1];
                image.data[offset + 2] = color[2];
                image.data[offset + 3] = 255 * clamp(density * (inks.dark ? 0.86 : 0.7), 0, 1);
            }
        }
        context.putImageData(image, 0, 0);
    });
}

/** 星河里的微尘：几百粒针尖大的星，贴一张图就够。 */
function paintDust(inks: Inks, ratio: number): HTMLCanvasElement {
    return sheet(NEBULA_WIDTH * ratio, NEBULA_HEIGHT * ratio, (context) => {
        const random = seeded(4021);
        context.scale(ratio, ratio);
        for (let index = 0; index < 520; index += 1) {
            const x = random() * NEBULA_WIDTH;
            const y = NEBULA_HEIGHT / 2 + (random() + random() + random() - 1.5) * NEBULA_HEIGHT * 0.42;
            const kind = random();
            context.fillStyle = css(kind > 0.72 ? inks.hot : inks.ink, (inks.dark ? 0.85 : 0.72) * (0.25 + 0.75 * random()));
            circle(context, x, y, 0.22 + 0.34 * kind * kind);
            context.fill();
        }
    });
}

/** 四芒星的轮廓；`waist` 是腰的粗细，越小光刃越细。 */
function star4(context: Context, x: number, y: number, radius: number, waist = 0.2): void {
    const w = radius * waist;
    context.beginPath();
    context.moveTo(x, y - radius);
    context.quadraticCurveTo(x + w, y - w, x + radius, y);
    context.quadraticCurveTo(x + w, y + w, x, y + radius);
    context.quadraticCurveTo(x - w, y + w, x - radius, y);
    context.quadraticCurveTo(x - w, y - w, x, y - radius);
    context.closePath();
}

/** 一道衍射光芒：根部有宽度，很快收细，尖端淡出。 */
function ray(context: Context, x: number, y: number, angle: number, length: number, width: number, from: Ink, to: Ink, alpha: number): void {
    if (alpha < 0.01 || length < 1) return;
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.fillStyle = addStops(context.createLinearGradient(0, 0, length, 0), [[0, css(from, alpha)], [0.3, css(mix(from, to, 0.6), alpha * 0.72)], [0.7, css(to, alpha * 0.26)], [1, css(to, 0)]]);
    context.beginPath();
    context.moveTo(0, -width);
    context.quadraticCurveTo(length * 0.14, -width * 0.3, length, 0);
    context.quadraticCurveTo(length * 0.14, width * 0.3, 0, width);
    context.closePath();
    context.fill();
    context.restore();
}

/** 横椭圆的光晕：竖向最多 22 像素，碰到天空的上下沿之前就已经淡尽。 */
function glow(context: Context, x: number, y: number, radius: number, ink: Ink, alpha: number): void {
    if (alpha < 0.004) return;
    context.save();
    context.translate(x, y);
    context.scale(1, Math.min(1, 22 / radius));
    context.fillStyle = addStops(context.createRadialGradient(0, 0, 0, 0, 0, radius), [[0, css(ink, alpha)], [0.2, css(ink, alpha * 0.58)], [0.5, css(ink, alpha * 0.19)], [0.78, css(ink, alpha * 0.04)], [1, css(ink, 0)]]);
    context.fillRect(-radius, -radius, radius * 2, radius * 2);
    context.restore();
}

/** 一道真的三维圆环投到纸上：`lean` 倒下多少，`turn` 绕竖轴转到哪，`roll` 在纸面上歪多少。 */
function hoop(x: number, y: number, radius: number, lean: number, turn: number, roll: number): Hoop {
    const cl = Math.cos(lean);
    const sl = Math.sin(lean);
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const az = -st;
    const bz = sl * ct;
    return {x, y, radius, ax: ct * cr, ay: ct * sr, bx: sl * st * cr - cl * sr, by: sl * st * sr + cl * cr, az, bz, near: Math.atan2(bz, az)};
}
function hoopArc(context: Context, ring: Hoop, from: number, to: number, width: number, style: string | CanvasGradient, alpha: number): void {
    if (alpha < 0.01) return;
    context.globalAlpha = Math.min(1, alpha);
    context.strokeStyle = style;
    context.lineWidth = width;
    context.beginPath();
    // 只在变形里走笔，描边在变形外，线才处处一样细。
    context.save();
    context.transform(ring.ax, ring.ay, ring.bx, ring.by, ring.x, ring.y);
    context.arc(0, 0, ring.radius, from, to);
    context.restore();
    context.stroke();
    context.globalAlpha = 1;
}
/** 鎏金：受光的一段亮，两侧沉下去，细线才有金属感。 */
function gilt(context: Context, inks: Inks, ring: Hoop): CanvasGradient {
    const face = css(inks.dark ? inks.hot : inks.gold);
    return addStops(context.createLinearGradient(ring.x - ring.radius, ring.y - ring.radius * 0.3, ring.x + ring.radius, ring.y + ring.radius * 0.3), [[0, css(inks.giltDeep)], [0.3, face], [0.52, css(inks.giltShine)], [0.72, face], [1, css(inks.giltDeep)]]);
}
/** 环的远半圈与近半圈分开画，星夹在中间，前后关系才对。 */
const hoopBack = (context: Context, inks: Inks, ring: Hoop, width: number, alpha: number): void => hoopArc(context, ring, ring.near + Math.PI / 2, ring.near + Math.PI * 1.5, width * 0.75, css(inks.gold), alpha * 0.5);
const hoopFront = (context: Context, inks: Inks, ring: Hoop, width: number, alpha: number): void => hoopArc(context, ring, ring.near - Math.PI / 2, ring.near + Math.PI / 2, width, gilt(context, inks, ring), alpha);
/** 环上的度分刻线，像浑仪的铜圈。 */
function hoopMarks(context: Context, inks: Inks, ring: Hoop, count: number, length: number, alpha: number): void {
    if (alpha < 0.02) return;
    context.strokeStyle = css(inks.gold, alpha);
    context.lineWidth = 0.55;
    context.beginPath();
    for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * TAU;
        const inner = 1 - (index % 6 === 0 ? length * 1.9 : length) / ring.radius;
        const co = Math.cos(angle);
        const si = Math.sin(angle);
        if (ring.az * co + ring.bz * si < -0.05) continue;
        const dx = (ring.ax * co + ring.bx * si) * ring.radius;
        const dy = (ring.ay * co + ring.by * si) * ring.radius;
        context.moveTo(ring.x + dx, ring.y + dy);
        context.lineTo(ring.x + dx * inner, ring.y + dy * inner);
    }
    context.stroke();
}
/** 沿环走的一粒流光，尾巴渐细；`front` 只画在前面或后面的那一段。 */
function comet(context: Context, inks: Inks, ring: Hoop, head: number, tail: number, size: number, alpha: number, front: boolean): void {
    if (alpha < 0.02) return;
    const parts = 8;
    const color = css(inks.dark ? inks.core : inks.red);
    for (let index = 0; index < parts; index += 1) {
        const angle = head - (tail * index) / parts;
        const depth = ring.az * Math.cos(angle) + ring.bz * Math.sin(angle);
        if (depth >= 0 !== front) continue;
        hoopArc(context, ring, angle - tail / parts - 0.02, angle, lerp(size, 0.4, index / parts), color, alpha * (1 - index / parts) ** 1.7 * (front ? 1 : 0.35));
    }
}

/** 同色、亮度相近的一批形状攒成一条路径一次填完：一百多颗微星只剩十来次填充。 */
function batch(context: Context): {path(ink: Ink, alpha: number): Path2D | null; flush(): void} {
    const lots = new Map<string, Path2D>();
    return {
        path(ink, alpha) {
            const step = Math.min(10, Math.round(alpha * 10));
            if (step < 1) return null;
            const key = css(ink, step / 10);
            const lot = lots.get(key) ?? new Path2D();
            lots.set(key, lot);
            return lot;
        },
        flush() {
            for (const [style, path] of lots) {
                context.fillStyle = style;
                context.fill(path);
            }
        },
    };
}

function strewStars(span: number): Star[] {
    const random = seeded(1301);
    const stars: Star[] = [];
    const strew = (count: number, layer: 0 | 1 | 2, need: number, small: number, large: number, spread: number): void => {
        for (let placed = 0, tries = 0; placed < count && tries < 4000; tries += 1) {
            const x = random() * span;
            const y = Y - (x / span - 0.5) * 20 + (random() + random() - 1) * spread;
            // 亮星之间留出距离，不挤成双；离开细轨，不和刻点混。
            if (y < -5 || y > 28 || Math.abs(y - Y) < (layer === 0 ? 1.6 : 3.4)) continue;
            const gap = [3, 9, 30][layer]!;
            if (stars.some((star) => star.layer >= layer && Math.hypot(star.x - x, star.y - y) < gap)) continue;
            stars.push({layer, x, y, need, wait: random() * 0.42, radius: lerp(small, large, random() ** 1.6), gold: random() > (layer === 2 ? 0.55 : 0.78), twinkle: random() * TAU});
            placed += 1;
        }
    };
    strew(5, 2, 2, 2.6, 3.3, 24);
    strew(11, 1, 2, 0.75, 1.05, 24);
    strew(8, 0, 2, 0.45, 0.6, 24);
    strew(2, 2, 3, 3, 3.6, 24);
    strew(16, 1, 3, 0.65, 1.05, 22);
    strew(34, 0, 3, 0.35, 0.6, 18);
    strew(2, 2, 4, 3.6, 4.2, 26);
    strew(18, 1, 4, 0.7, 1.15, 26);
    strew(40, 0, 4, 0.35, 0.65, 24);
    strew(1, 2, 5, 4.2, 4.6, 26);
    strew(14, 1, 5, 0.8, 1.3, 26);
    strew(40, 0, 5, 0.35, 0.7, 26);
    return stars;
}

export const armillaryBounds = (layout: SkyLayout): SkyBounds => ({left: -PAD_X, top: -PAD_TOP, width: layout.width + PAD_X * 2, height: HEIGHT});

export function createArmillary(context: Context, host: Element, layout: SkyLayout): SkyScene {
    const {width: W, start: x0, column, levels, home, ratio} = layout;
    const inks = readSkyInks(host, TOKENS);
    const count = levels.length;
    const x1 = x0 + column * (count - 1);
    const span = W + 60;
    const stage = levelCurve(levels, STAGE);
    const weight = levelCurve(levels, WEIGHT);
    const palette = JSON.stringify(inks);
    const nebula = keptSheet(`armillary-nebula ${palette}`, () => paintNebula(inks));
    const dust = keptSheet(`armillary-dust ${String(ratio)} ${palette}`, () => paintDust(inks, ratio));
    const stars = strewStars(span);
    const river = sheet(context.canvas.width, context.canvas.height);
    /** 波峰扫亮星河时用的底片。 */
    const crest = sheet(context.canvas.width, context.canvas.height);
    /** 上一帧的星河这一帧接着用（停稳时隔帧重画）。 */
    let riverKept = false;

    let position = 0;
    let velocity = 0;
    /** 背景比主星慢半拍，移动时有纵深。 */
    let late = 0;
    let home01 = 0;
    let own = false;
    /** 画面的时间：停下时不走，再转时不跳。 */
    let time = 3.1;
    /** 上一次落位：准星收紧一下；`wave` 是在最高档落的，这时才有光波与随它而来的亮光。 */
    let lock: {readonly at: number; readonly x: number; readonly weight: number; readonly wave: boolean} | null = null;

    const xAt = (place: number): number => x0 + column * place;

    /** 把横带斜着、循环地铺满整条天空。 */
    function band(target: Context, image: HTMLCanvasElement, {alpha, shift = 0, slope = -0.055, thick = 1, y = Y}: {alpha: number; shift?: number; slope?: number; thick?: number; y?: number}): void {
        if (alpha < 0.004) return;
        target.save();
        target.globalAlpha = clamp(alpha, 0, 1);
        target.transform(1, slope, 0, 1, 0, y - slope * W * 0.5);
        const height = NEBULA_HEIGHT * thick;
        for (let x = -PAD_X - mod(shift, NEBULA_WIDTH); x < W + PAD_X; x += NEBULA_WIDTH) target.drawImage(image, x, -height / 2, NEBULA_WIDTH, height);
        target.restore();
    }
    /** 只留下蒙版盖住的部分。 */
    function keep(target: Context, gradient: CanvasGradient): void {
        target.globalCompositeOperation = "destination-in";
        target.fillStyle = gradient;
        target.fillRect(-PAD_X, -PAD_TOP, W + PAD_X * 2, HEIGHT);
        target.globalCompositeOperation = "source-over";
    }
    function place(target: Context): void {
        target.setTransform(ratio, 0, 0, ratio, PAD_X * ratio, PAD_TOP * ratio);
    }
    function wipe(target: Context): void {
        target.setTransform(1, 0, 0, 1, 0, 0);
        target.globalCompositeOperation = "source-over";
        target.globalAlpha = 1;
        target.clearRect(0, 0, target.canvas.width, target.canvas.height);
        place(target);
    }
    function stamp(image: HTMLCanvasElement): void {
        context.save();
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.drawImage(image, 0, 0);
        context.restore();
    }

    /**
     * 落在最高档的光波：每道波是一束发丝，最前一根最亮，后面的按涟漪的疏密渐隐，底下垫两层极淡的柔光。
     */
    function liveWaves(): Wave[] {
        if (lock === null || !lock.wave) return [];
        const since = time - lock.at;
        return Array.from({length: WAVE_COUNT}, (_, order) => order).flatMap((order) => {
            const age = (since - order * 0.17) / WAVE_LIFE;
            if (age <= 0 || age >= 1) return [];
            return [{radius: lerp(12, 330 * (1 - order * 0.12), 1 - (1 - age) ** 2.6), alpha: (1 - age) ** 1.35 * ramp(age, 0, 0.06) * (1 - order * 0.2), order}];
        });
    }
    /** 一点在光波那个面上离圆心多远。 */
    function reach(dx: number, dy: number): number {
        const co = Math.cos(ROLL);
        const si = Math.sin(ROLL);
        return Math.hypot(dx * co + dy * si, (dy * co - dx * si) / SQUASH);
    }
    function drawWaves(waves: readonly Wave[]): void {
        if (lock === null) return;
        const center = lock.x;
        for (const wave of waves) {
            // 在档名那一带自己让淡，字始终清楚。
            const paint = (ink: Ink, alpha: number): CanvasGradient => addStops(context.createLinearGradient(0, -PAD_TOP, 0, HEIGHT - PAD_TOP), ([[-PAD_TOP, 0], [-30, 0.7], [6, 1], [22, 1], [32, 0.34], [50, 0.3], [HEIGHT - PAD_TOP, 0]] as const).map(([y, share]): Stop => [(y + PAD_TOP) / HEIGHT, css(ink, alpha * share)]));
            const line = (radius: number, width: number, style: CanvasGradient): void => {
                if (radius < 9) return;
                context.strokeStyle = style;
                context.lineWidth = width;
                context.beginPath();
                context.ellipse(center, Y, radius, radius * SQUASH, ROLL, 0, TAU);
                context.stroke();
            };
            line(wave.radius - 3, 13, paint(inks.hot, wave.alpha * 0.05));
            line(wave.radius - 1, 5, paint(inks.hot, wave.alpha * 0.1));
            const colors = inks.dark ? [mix(inks.core, inks.hot, 0.35), inks.hot, inks.gold] : [wave.order === 1 ? mix(inks.red, inks.gold, 0.35) : inks.hot, inks.gold, inks.gold];
            for (let index = 12; index >= 0; index -= 1) {
                const back = index * lerp(1.5, 2.5, wave.radius / 200) + index * index * 0.05;
                const swell = index === 0 ? 0.95 : 0.55 * Math.exp(-index / 4.4) * (0.62 + 0.38 * Math.cos(index * 1.5));
                line(wave.radius - back, index === 0 ? 0.85 : 0.5, paint(colors[Math.min(2, index)]!, wave.alpha * swell));
            }
            // 波峰上嵌着的一圈小芒星，明灭错开。
            const co = Math.cos(ROLL);
            const si = Math.sin(ROLL);
            for (let index = 0; index < 26; index += 1) {
                const angle = (index / 26) * TAU + wave.order * 0.4 + time * 0.16;
                const ex = Math.cos(angle) * wave.radius;
                const ey = Math.sin(angle) * wave.radius * SQUASH;
                const py = Y + ex * si + ey * co;
                const blink = 0.45 + 0.55 * Math.sin(index * 2.4 + time * 9);
                const alpha = wave.alpha * blink * (py > 28 ? 0.3 : 1);
                if (alpha < 0.03) continue;
                star4(context, center + ex * co - ey * si, py, 1.6 + 1.5 * blink, 0.18);
                context.fillStyle = css(inks.dark ? inks.core : inks.hot, alpha);
                context.fill();
            }
        }
    }

    /** 默认档的空心小星，只在自己改过时出现。 */
    function homeStar(fill: number): void {
        if (home01 < 0.01 || home < 0) return;
        const away = ramp(Math.abs(home - position) * column, 6, 14);
        star4(context, xAt(home), Y, 4.4);
        context.fillStyle = css(inks.paper, home01 * away * fill);
        context.fill();
        context.strokeStyle = css(inks.gold, home01 * away);
        context.lineWidth = 1;
        context.stroke();
    }

    /**
     * 星图：赤道是滑轨，黄道是一道金色点线，格点是坐标，右边一枚天琴座。低三档靠它撑住画面；星河一亮它就退到后面去，只留滑轨。
     */
    function chart(x: number, grown: (level: number) => number, gap: number): void {
        const hx = homeX(home, xAt);
        const a = x0 - 20;
        const b = x1 + 20;
        const quiet = 1 - grown(3);
        const lift = lerp(0.72, 1, grown(1));
        const fade = (gradient: CanvasGradient, ink: Ink, alpha: number): CanvasGradient => addStops(gradient, [[0, css(ink, 0)], [0.07, css(ink, alpha)], [0.93, css(ink, alpha)], [1, css(ink, 0)]]);
        if (quiet > 0.01) {
            // 黄道：一个周期的正弦，和赤道在两处相交。
            const ecliptic = (px: number): number => Y - Math.sin(((px - W * 0.1) / W) * TAU) * 9.5;
            context.strokeStyle = fade(context.createLinearGradient(0, 0, W, 0), inks.gold, (inks.dark ? 0.62 : 0.7) * quiet * lift);
            context.lineWidth = 0.9;
            context.setLineDash([0.1, 3.1]);
            context.lineCap = "round";
            // 让开准星和默认档的空心星。
            context.save();
            context.beginPath();
            context.rect(-PAD_X, -PAD_TOP, W + PAD_X * 2, HEIGHT);
            context.moveTo(x + gap + 3, Y);
            context.arc(x, Y, gap + 3, 0, TAU, true);
            if (home01 > 0.5 && Math.abs(hx - x) > 24) {
                context.moveTo(hx + 7, Y);
                context.arc(hx, Y, 7, 0, TAU, true);
            }
            context.clip();
            context.beginPath();
            context.moveTo(0, ecliptic(0));
            for (let px = 4; px <= W; px += 4) context.lineTo(px, ecliptic(px));
            context.stroke();
            context.restore();
            context.setLineDash([]);
            context.lineCap = "butt";
            // 格点：每半档一个小十字。
            context.strokeStyle = css(inks.ink, (inks.dark ? 0.26 : 0.28) * quiet * lift);
            context.lineWidth = 0.6;
            context.beginPath();
            for (let px = x0 - column / 2; px < x1 + column; px += column) {
                for (const py of [Y - 11.5, Y + 11.5]) {
                    if (Math.abs(py - ecliptic(px)) < 3 || px > W - 4) continue;
                    context.moveTo(px - 1.6, py);
                    context.lineTo(px + 1.6, py);
                    context.moveTo(px, py - 1.6);
                    context.lineTo(px, py + 1.6);
                }
            }
            context.stroke();
            // 天琴座：织女在上，下面挂一个平行四边形；落在右侧文字的上方，不和档名抢。
            const alpha = quiet * lift;
            const ox = W - 33;
            const oy = 1.5;
            const lyra = [[0, 0, 2.6], [6.5, 5, 0.75], [-1.5, 8, 0.8], [3.4, 20.5, 1.05], [11, 17.2, 1]] as const;
            context.strokeStyle = css(inks.ink, 0.3 * alpha);
            context.lineWidth = 0.6;
            context.beginPath();
            for (const [from, to] of [[0, 1], [0, 2], [1, 2], [2, 3], [3, 4], [4, 1]] as const) {
                const [ax, ay] = lyra[from];
                const [bx, by] = lyra[to];
                const cut = 1.9 / Math.hypot(bx - ax, by - ay);
                context.moveTo(ox + lerp(ax, bx, cut), oy + lerp(ay, by, cut));
                context.lineTo(ox + lerp(bx, ax, cut), oy + lerp(by, ay, cut));
            }
            context.stroke();
            lyra.forEach(([dx, dy, radius], index) => {
                context.fillStyle = css(index === 0 ? inks.gold : inks.ink, (index === 0 ? 0.95 : 0.62) * alpha);
                if (index === 0) star4(context, ox, oy, 3.4);
                else circle(context, ox + dx, oy + dy, radius);
                context.fill();
            });
            // 图上另几颗散星。
            for (const [fx, py, radius] of [[0.035, 6, 0.8], [0.085, 23, 0.6], [0.29, 3, 0.75], [0.405, 24.5, 0.85], [0.52, 1.5, 0.6], [0.655, 25.5, 0.75], [0.76, 4, 0.8]] as const) {
                context.fillStyle = css(inks.ink, 0.5 * alpha * ramp(Math.hypot(fx * W - x, py - Y), 14, 20));
                circle(context, fx * W, py, radius);
                context.fill();
            }
        }
        // 滑轨：没走到的是墨，走过的渐渐烫成金；从默认档的空心星处断开。
        const hole = home01 * 6.4 * ramp(Math.abs(hx - x), 8, 16);
        const segment = (from: number, to: number, height: number): void => {
            if (to > from) context.fillRect(from, Y - height / 2, to - from, height);
        };
        const cut = (from: number, to: number, style: CanvasGradient, height: number): void => {
            context.fillStyle = style;
            if (hole < 0.5 || hx + hole < from || hx - hole > to) segment(from, to, height);
            else {
                segment(from, hx - hole, height);
                segment(hx + hole, to, height);
            }
        };
        const ink = fade(context.createLinearGradient(a, 0, b, 0), inks.ink, lerp(0.34, 0.24, grown(3)));
        cut(a, x - gap, ink, 0.8);
        cut(x + gap, b, ink, 0.8);
        if (grown(1) > 0.01 && x - gap > x0) cut(x0, x - gap, addStops(context.createLinearGradient(x0, 0, Math.max(x0 + 1, x), 0), [[0, css(inks.gold, 0.35 * grown(1))], [1, css(inks.hot, grown(1))]]), 1);
        // 刻点：每档一颗小菱星，档间四道极短的分度。
        for (let index = 0; index < count; index += 1) {
            const px = xAt(index);
            const clear = ramp(Math.abs(px - x), gap - 1, gap + 4);
            const past = px < x;
            if (index < count - 1) {
                for (let part = 1; part < 5; part += 1) {
                    const qx = px + (column * part) / 5;
                    const visible = ramp(Math.abs(qx - x), gap, gap + 4) * (hole > 1 && Math.abs(qx - hx) < 7 ? 0 : 1);
                    context.fillStyle = css(inks.ink, 0.3 * visible * lerp(1, 0.4, grown(3)));
                    context.fillRect(qx - 0.3, Y - 1.7, 0.6, 3.4);
                }
            }
            if (hole > 1 && index === home) continue;
            star4(context, px, Y, past ? 2.9 : 2.6, 0.34);
            context.fillStyle = css(past ? inks.gold : inks.ink, clear * (past ? 0.95 : 0.62));
            context.fill();
        }
    }

    /** 准星的“咔哒”：找焦时略张，锁上那一刻收过头一点再弹稳。档位越低越轻。 */
    function click(target: number): number {
        const hunt = 1 + Math.min(1, Math.abs(target - position)) * 0.2;
        if (lock === null) return hunt;
        const since = time - lock.at;
        return hunt - Math.exp(-since * 9) * Math.cos(since * 26) * lerp(0.05, 0.24, lock.weight);
    }

    let goal = 0;

    return {
        rest(input) {
            goal = Math.round(input.target);
            position = goal;
            late = goal;
            velocity = 0;
            lock = null;
            own = input.own;
            home01 = own ? 1 : 0;
            riverKept = false;
        },
        advance(seconds, input: SkyInput) {
            goal = input.target;
            own = input.own;
            if (input.dragging) {
                const before = position;
                position += (goal - position) * (1 - Math.exp(-seconds / 0.022));
                if (seconds > 0) velocity = lerp(velocity, (position - before) / seconds, 0.35);
            } else {
                // 略欠阻尼的弹簧：松手轻轻过头再回来。
                for (let left = seconds; left > 0; left -= 0.008) {
                    const step = Math.min(left, 0.008);
                    velocity += ((goal - position) * 420 - velocity * 31) * step;
                    position += velocity * step;
                }
            }
            late += (position - late) * (1 - Math.exp(-seconds / 0.075));
            const shown = own ? 1 : 0;
            home01 += (shown - home01) * (1 - Math.exp(-seconds / 0.06));
            time += seconds;
            const ringing = lock !== null && time - lock.at < (lock.wave ? RING_OUT : 0.5);
            return ringing || Math.abs(goal - position) > 0.0015 || Math.abs(velocity) > 0.02 || Math.abs(late - position) > 0.003 || Math.abs(shown - home01) > 0.01;
        },
        position: () => position,
        land(index, wave) {
            lock = {at: time, x: xAt(index), weight: weight.at(index), wave};
        },
        draw(seconds) {
            wipe(context);
            const x = xAt(position);
            const level = stage.at(position);
            const lateLevel = stage.at(late);
            const grown = (step: number): number => ramp(lateLevel, step - 1, step);
            const now = (step: number): number => ramp(level, step - 1, step);
            const pan = late / Math.max(1, count - 1) - 0.5;
            const breathe = Math.sin((time * TAU) / 4.6);
            const waves = liveWaves();
            const surge = lock !== null && lock.wave ? Math.exp(-(time - lock.at) * 2.8) : 0;

            // 星河：中档只在天仪身边透出一点，高档铺开，最高贯通并叠上一层更快的前景流。
            const flood = 0.2 * grown(2) + 0.56 * grown(3) + 0.16 * grown(4) + 0.08 * grown(5);
            const flow = time * (3 * grown(2) + 4 * grown(3) + 2 * grown(4) + 3 * grown(5));
            const drift = 280 + pan * 46 + flow;
            const wide = lerp(0.6, 0.78, grown(3)) + 0.12 * grown(4) + 0.18 * grown(5);
            const dustBand = {shift: pan * 30 + flow * 1.35, thick: wide * 0.96};
            if (flood > 0.01) {
                // 停稳后每秒只漂十几像素，隔帧更新就够；拖动和光波里逐帧。
                const calm = seconds > 0 && waves.length === 0 && Math.abs(late - position) < 0.004;
                riverKept = calm && !riverKept;
                const layer = river.getContext("2d");
                if (!riverKept && layer !== null) {
                    wipe(layer);
                    band(layer, nebula, {alpha: flood, shift: drift, thick: wide});
                    band(layer, nebula, {alpha: 0.5 * grown(5), shift: 190 + drift * 1.7, thick: 0.55, slope: -0.075, y: Y - 1});
                    band(layer, dust, {alpha: 0.85 * grown(3) + 0.15 * grown(4), ...dustBand});
                    // 从准星向两边打开的光幕：档位不够时只照亮身边。
                    const open = Math.max(40, lerp(56, W * 1.8, 0.42 * grown(3) + 0.58 * grown(4)));
                    keep(layer, addStops(layer.createLinearGradient(x - open, 0, x + open, 0), [[0, mask(0)], [0.28, mask(0.75)], [0.5, mask(1)], [0.72, mask(0.75)], [1, mask(0)]]));
                }
                stamp(river);
            }
            const light: GlobalCompositeOperation = inks.dark ? "lighter" : "source-over";
            context.globalCompositeOperation = light;
            glow(context, x, Y, 20 + 30 * grown(2) + 26 * grown(3) + 24 * grown(4) + 34 * grown(5), inks.hot, (0.14 * grown(2) + 0.24 * grown(3) + 0.1 * grown(4) + 0.1 * grown(5)) * (inks.dark ? 1.15 : 1) * (1 + breathe * 0.1 + surge * 0.4));

            // 波峰扫过，星河里的微尘跟着亮一道。
            const front = waves[0];
            const film = front === undefined ? null : crest.getContext("2d");
            if (front !== undefined && film !== null && lock !== null) {
                wipe(film);
                band(film, dust, {alpha: 1, ...dustBand});
                band(film, nebula, {alpha: 0.5, shift: drift, thick: wide});
                const ring = addStops(film.createRadialGradient(0, 0, Math.max(0, front.radius - 30), 0, 0, front.radius + 5), [[0, mask(0)], [0.72, mask(front.alpha * 0.95)], [1, mask(0)]]);
                film.globalCompositeOperation = "destination-in";
                film.save();
                film.translate(lock.x, Y);
                film.rotate(ROLL);
                film.scale(1, SQUASH);
                film.fillStyle = ring;
                film.fillRect(-900, -900, 1800, 1800);
                film.restore();
                stamp(crest);
            }

            // 三层星域。
            const hx = homeX(home, xAt);
            const open = 0.3 * grown(2) + 0.7 * grown(3);
            const lot = batch(context);
            const gleam = (alpha: number, px: number, py: number, rx: number, ry: number): void => {
                const path = lot.path(inks.hot, alpha);
                if (path === null) return;
                // 小星的十字细芒：四个极瘦的尖，自己就收得住，不用渐变。
                const w = 0.3;
                path.moveTo(px - rx, py);
                path.lineTo(px - w, py - w);
                path.lineTo(px, py - ry);
                path.lineTo(px + w, py - w);
                path.lineTo(px + rx, py);
                path.lineTo(px + w, py + w);
                path.lineTo(px, py + ry);
                path.lineTo(px - w, py + w);
                path.closePath();
            };
            for (const star of stars) {
                const focus = ramp(lateLevel, star.need - 0.95 + star.wait, star.need - 0.45 + star.wait);
                if (focus <= 0) continue;
                const px = mod(star.x - pan * [10, 28, 60][star.layer]! - time * [0.9, 1.9, 3.2][star.layer]! * open, span) - 30;
                const dx = px - x;
                const dy = star.y - Y;
                const rim = 15 + 7 * grown(3);
                const clear = ramp(Math.hypot(dx, dy * 1.4), rim, rim + 7) * (own ? ramp(Math.hypot(px - hx, dy), 6, 11) : 1) * lerp(ramp(Math.min(px, W - px), 3, 10), 1, grown(3));
                if (clear <= 0) continue;
                let lit = 0;
                for (const wave of waves) lit = Math.max(lit, wave.alpha * Math.exp(-(((reach(px - (lock?.x ?? x), dy) - wave.radius) / 11) ** 2)));
                const twinkle = 1 + 0.2 * open * Math.sin(time * 1.6 + star.twinkle);
                if (focus < 1 && star.layer > 0) {
                    // 失焦时是一小团柔光，边亮边收成锐点。
                    const soft = lerp(star.layer === 2 ? 7 : 4, star.radius, focus);
                    context.fillStyle = addStops(context.createRadialGradient(px, star.y, 0, px, star.y, soft), [[0, css(inks.hot, 1.7 * focus * (1 - focus) * clear)], [1, css(inks.hot, 0)]]);
                    circle(context, px, star.y, soft);
                    context.fill();
                }
                const ink = star.gold || lit > 0.25 ? inks.hot : inks.ink;
                const alpha = ramp(focus, 0.45, 1) * clear * [0.6, 0.78, 0.95][star.layer]!;
                if (star.layer === 2) {
                    const radius = star.radius * twinkle * (1 + lit * 0.7);
                    context.fillStyle = css(ink, alpha);
                    star4(context, px, star.y, radius, 0.17);
                    context.fill();
                    if (grown(3) > 0.01) gleam(alpha * (0.4 * grown(3) + lit * 0.5), px, star.y, radius * 3.4, radius * 2);
                } else {
                    const radius = star.radius * (1 + lit * 0.9);
                    const path = lot.path(ink, alpha * (0.88 + lit));
                    path?.moveTo(px + radius, star.y);
                    path?.arc(px, star.y, radius, 0, TAU);
                }
                if (lit > 0.3 && star.layer === 1) gleam(lit * 0.8, px, star.y, 7 * lit, 5 * lit);
            }
            lot.flush();
            // 天空在档名上方淡出。
            keep(context, addStops(context.createLinearGradient(0, 25, 0, 35), [[0, mask(1)], [1, mask(0)]]));

            // 天仪的几重环：低档只有正对着人的一圈；中档它侧倾成金环，外面留一圈细球廓；往上再立一重、两重。
            const kick = click(goal);
            const bob = grown(2) * Math.sin(time * 0.5) * 0.05;
            const inner = (4.6 + 3.6 * now(1) + 6.8 * now(2) + 3.6 * now(3) + 1.6 * now(4) + 1.4 * now(5)) * kick;
            const main = hoop(x, Y, inner, TILT * now(2) + bob, 0, ROLL * now(2));
            const shell = (8.2 + 2.6 * now(2) + 2 * now(3) + 0.8 * now(4)) * kick;
            const second = hoop(x, Y, shell, 1.02, 0.7 - time * 0.34, 0.66);
            const third = hoop(x, Y, shell * 0.96, 0.62, 2.1 + time * 0.42, -0.9);
            const outer = hoop(x, Y, inner + 9 * kick, TILT + 0.08, 0, ROLL + 0.05);
            chart(x, grown, lerp(lerp(6.4, 10, now(1)), inner * 0.99 + 2, now(2)));
            // 星河亮起来后让空心星透光，不留一个黑洞。
            homeStar(1 - 0.75 * grown(3));
            context.globalCompositeOperation = light;
            drawWaves(waves);
            context.globalCompositeOperation = "source-over";

            hoopBack(context, inks, outer, 0.9, now(5));
            comet(context, inks, outer, 2.4 + time * 0.8, 2.2, 1.6, now(5), false);
            hoopBack(context, inks, third, 0.9, now(4));
            hoopBack(context, inks, second, 1, now(3));
            hoopBack(context, inks, main, 1.4, now(2));
            comet(context, inks, main, time * 1.25, 1.5, 1.7, now(2), false);

            // 主星与光芒：跟随默认是墨（暗色暖白），自己改过是金；到高档，亮色烧成赤星，暗色亮成白热。
            const lead = mix(own ? inks.gold : inks.ink, inks.core, now(3));
            const beat = 1 + breathe * 0.05 * grown(2) + surge * 0.12;
            context.globalCompositeOperation = light;
            // 十字芒：横的沿滑轨铺开，朝上的一道伸进列表底下，朝下的收短，不划过档名。
            const arm = (20 * now(2) + 54 * now(3) + 44 * now(4) + 66 * now(5)) * (1 + breathe * 0.06 + surge * 0.5);
            const down = 9 * now(2) + 5 * now(3) + 2 * now(4);
            const up = (9 * now(2) + 17 * now(3) + 18 * now(4) + 24 * now(5)) * (1 + breathe * 0.06 + surge * 0.4);
            const girth = 0.6 * now(2) + 0.5 * now(3) + 0.4 * now(4) + 0.5 * now(5);
            for (let index = 0; index < 4; index += 1) ray(context, x, Y, (index * Math.PI) / 2, index % 2 === 0 ? arm : index === 1 ? down : up, girth, inks.dark ? inks.core : inks.red, inks.hot, 0.45 * now(2) + 0.5 * now(3));
            for (let index = 0; index < 4; index += 1) ray(context, x, Y, Math.PI / 4 + (index * Math.PI) / 2, (13 * now(4) + 9 * now(5)) * beat, 0.8 + 0.4 * now(5), inks.hot, inks.gold, 0.8 * now(4));
            if (now(5) > 0.01) {
                for (let index = 0; index < 12; index += 1) {
                    const angle = time * 0.08 + ((index + 0.5) / 12) * TAU;
                    ray(context, x, Y, angle, (17 + (index % 3) * 5) * beat * (1 + 0.8 * Math.abs(Math.cos(angle)) ** 6), 0.45, inks.hot, inks.gold, 0.55 * now(5));
                }
            }
            context.globalCompositeOperation = "source-over";
            if (now(1) < 1) {
                circle(context, x, Y, 1.5);
                context.fillStyle = css(lead, 0.8 * (1 - now(1)));
                context.fill();
            }
            if (now(1) > 0) {
                star4(context, x, Y, (4.6 * now(1) + 1.2 * now(2) + 1.4 * now(3) + 0.7 * now(4) + 0.8 * now(5)) * beat);
                context.fillStyle = css(lead, now(1));
                context.fill();
                if (now(3) > 0.01) {
                    circle(context, x, Y, 1.1 * now(3) + 0.3 * now(5));
                    context.fillStyle = css(inks.pip, now(3));
                    context.fill();
                }
            }

            // 前半圈压在星前面。
            const face = 1 - now(2);
            if (face > 0.01) {
                // 关与低：正对着人的一圈，低档添上四个方位的短刻。
                hoopArc(context, main, 0, TAU, lerp(0.8, 1, now(1)), css(mix(inks.ink, own ? inks.gold : inks.ink, now(1))), face * lerp(0.5, 0.78, now(1)));
                context.strokeStyle = css(inks.gold, face * now(1));
                context.lineWidth = 0.9;
                context.beginPath();
                for (let index = 0; index < 4; index += 1) {
                    const co = Math.cos((index * Math.PI) / 2);
                    const si = Math.sin((index * Math.PI) / 2);
                    context.moveTo(x + co * (inner - 1.6), Y + si * (inner - 1.6));
                    context.lineTo(x + co * (inner + 2.4), Y + si * (inner + 2.4));
                }
                context.stroke();
            }
            hoopArc(context, hoop(x, Y, shell, 0, 0, 0), 0, TAU, 0.7, css(inks.gold), now(2) * lerp(0.6, 0.45, now(3)));
            hoopFront(context, inks, third, 1, now(4));
            hoopFront(context, inks, second, 1.15, now(3));
            hoopFront(context, inks, main, lerp(1.2, 1.6, now(3)), now(2));
            hoopMarks(context, inks, main, 48, 1.9, now(3) * 0.75);
            comet(context, inks, main, time * 1.25, 1.5, 1.7, now(2), true);
            comet(context, inks, second, 2 - time * 0.9, 1.3, 1.3, now(3) * 0.8, true);
            hoopFront(context, inks, outer, 1, now(5));
            hoopMarks(context, inks, outer, 72, 1.7, now(5) * 0.7);
            comet(context, inks, outer, 2.4 + time * 0.8, 2.2, 1.6, now(5), true);
        },
    };
}
