/**
 * 日冕望渊：关与低是一枚珐琅小表盘；中档表盘的圈倒下来成一道金环；高、极高依次立起第二、三道环，星河铺开、日冕初起；
 * 最高档月轮掩过主星，轮缘只剩一点强光，是日全食的“钻石环”。
 *
 * 星河、日冕、光刃都在创建时画成贴图，逐帧只挪动、旋转、调透明度。数值照评审定稿（w00074 t03 的 `r12-star/f3.html`）。
 */

import {TAU, clamp, css, lerp, mask, mod, ramp, seeded} from "./math";
import type {Ink} from "./math";
import type {SkyInput, SkyScene} from "./clock";
import {readSkyInks} from "./palette";
import type {SkyInks} from "./palette";
import {addStops, circle, keptSheet, levelCurve, sheet} from "./surface";
import type {Context, SkyBounds, SkyLayout, Stop} from "./surface";

const TOKENS = {
    ink: "--sky-eclipse-ink",
    star: "--sky-eclipse-star",
    dust: "--sky-eclipse-dust",
    gold: "--sky-eclipse-gold",
    deep: "--sky-eclipse-deep",
    glint: "--sky-eclipse-glint",
    own: "--sky-eclipse-own",
    red: "--sky-eclipse-red",
    ember: "--sky-eclipse-ember",
    aura: "--sky-eclipse-aura",
    rail: "--sky-eclipse-rail",
    tick: "--sky-eclipse-tick",
    idle: "--sky-eclipse-idle",
    hoop: "--sky-eclipse-hoop",
    pip: "--sky-eclipse-pip",
    coronaInner: "--sky-eclipse-corona-inner",
    coronaOuter: "--sky-eclipse-corona-outer",
    disc: "--sky-eclipse-disc",
    flash: "--sky-eclipse-flash",
    flashCore: "--sky-eclipse-flash-core",
    dial1: "--sky-eclipse-dial-1",
    dial2: "--sky-eclipse-dial-2",
    dial3: "--sky-eclipse-dial-3",
    dialShadow: "--sky-eclipse-dial-shadow",
    moon1: "--sky-eclipse-moon-1",
    moon2: "--sky-eclipse-moon-2",
    moon3: "--sky-eclipse-moon-3",
} as const;
type Inks = SkyInks<keyof typeof TOKENS>;

/** 画布的高与滑轨在画布里的高度；画布比控件四周多出 `PAD_X`、`PAD_TOP`，其中 `RISE` 是伸进列表底下的那一截。 */
const RISE = 62;
/** 星河贴图的高，贴在 `RISE` 处；再往上只有日冕、竖芒与光波，都是自己收尽的。 */
const BAND = 61;
const H = BAND + RISE;
const CY = 23 + RISE;
const PAD_X = 11;
const PAD_TOP = 8 + RISE;

const POWER = {off: 0, minimal: 0.1, low: 0.18, medium: 0.4, high: 0.62, xhigh: 0.82, max: 1} as const;

const CORONA_WIDTH = 190;
const CORONA_HEIGHT = 92;
/** 光波活多久（秒），与它在纸面上压扁的程度。 */
const WAVE_LIFE = 1.5;
const WAVE_SQUASH = 0.225;

type Hoop = {readonly x: number; readonly y: number; readonly radius: number; readonly ax: number; readonly ay: number; readonly bx: number; readonly by: number; readonly az: number; readonly bz: number; readonly near: number};
type Wave = {age: number; strength: number};
type Stamps = {readonly glint: HTMLCanvasElement; readonly aura: HTMLCanvasElement; readonly red: HTMLCanvasElement; readonly own: HTMLCanvasElement};

/** 一团光的图章：逐帧贴图，比逐帧建渐变便宜。 */
const glowStamp = (ink: Ink): HTMLCanvasElement => sheet(64, 64, (context) => {
    context.fillStyle = addStops(context.createRadialGradient(32, 32, 0, 32, 32, 32), ([[0, 1], [0.12, 0.72], [0.3, 0.32], [0.6, 0.08], [1, 0]] as const).map(([offset, alpha]): Stop => [offset, css(ink, alpha)]));
    context.fillRect(0, 0, 64, 64);
});

function glow(context: Context, stamp: HTMLCanvasElement, x: number, y: number, rx: number, ry: number, alpha: number): void {
    if (alpha < 0.004) return;
    context.globalAlpha = Math.min(1, alpha);
    context.drawImage(stamp, x - rx, y - ry, rx * 2, ry * 2);
}

/** 四芒星的轮廓：`tall` 上下芒长，`wide` 左右芒长，`waist` 腰的粗细（0.5 是菱形）。 */
function starPath(context: Context, x: number, y: number, tall: number, wide: number, waist: number): void {
    const p = tall * waist;
    const q = wide * waist;
    context.moveTo(x, y - tall);
    context.quadraticCurveTo(x + q, y - p, x + wide, y);
    context.quadraticCurveTo(x + q, y + p, x, y + tall);
    context.quadraticCurveTo(x - q, y + p, x - wide, y);
    context.quadraticCurveTo(x - q, y - p, x, y - tall);
}
function star(context: Context, x: number, y: number, tall: number, wide: number, waist: number, ink: Ink, alpha = 1): void {
    context.globalAlpha = clamp(alpha, 0, 1);
    context.fillStyle = css(ink);
    context.beginPath();
    starPath(context, x, y, tall, wide, waist);
    context.fill();
}

/** 三维圆环投到纸上：`lean` 倒下多少，`turn` 绕竖轴转到哪，`roll` 在纸面上歪多少。近的半圈与远的半圈分开画，前后才对。 */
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
function hoopArc(context: Context, ring: Hoop, from: number, to: number): void {
    context.save();
    context.transform(ring.ax, ring.ay, ring.bx, ring.by, ring.x, ring.y);
    context.moveTo(Math.cos(from) * ring.radius, Math.sin(from) * ring.radius);
    context.arc(0, 0, ring.radius, from, to);
    context.restore();
}
function strokeArc(context: Context, ring: Hoop, from: number, to: number, width: number, style: string | CanvasGradient, alpha: number): void {
    if (alpha < 0.01) return;
    context.globalAlpha = Math.min(1, alpha);
    context.strokeStyle = style;
    context.lineWidth = width;
    context.beginPath();
    hoopArc(context, ring, from, to);
    context.stroke();
}
const depthAt = (ring: Hoop, angle: number): number => ring.az * Math.cos(angle) + ring.bz * Math.sin(angle);

type Sheets = {readonly silk: HTMLCanvasElement; readonly dust: HTMLCanvasElement; readonly coronas: readonly HTMLCanvasElement[]; readonly blade: HTMLCanvasElement; readonly spike: HTMLCanvasElement; readonly dial: HTMLCanvasElement; readonly moon: HTMLCanvasElement};

/** 所有不变的贴图。`span` 是星河贴图的宽，左右首尾相接。 */
function paintSheets(inks: Inks, stamps: Stamps, span: number, ratio: number): Sheets {
    const density = Math.max(2, ratio);
    const course = (x: number): number => 25 - 7 * Math.sin((x / span) * TAU + 0.6) - 3 * Math.sin((x / span) * TAU * 2 + 2);
    /** 档名在下面一行，画到那里就淡下去；上边慢慢化进纸里。 */
    const fadeEdge = (context: Context): void => {
        context.globalCompositeOperation = "destination-in";
        context.globalAlpha = 1;
        context.fillStyle = addStops(context.createLinearGradient(0, 0, 0, BAND), ([[0, 0], [17 / BAND, 1], [36 / BAND, 1], [42 / BAND, 0.36], [53 / BAND, 0.24], [1, 0]] as const).map(([offset, alpha]): Stop => [offset, mask(alpha)]));
        context.fillRect(0, 0, span, BAND);
    };
    /** 越过边缘的部分在另一头再画一次。 */
    const wrap = (x: number, half: number, draw: (x: number) => void): void => {
        for (const shift of [-span, 0, span]) if (x + shift > -half && x + shift < span + half) draw(x + shift);
    };
    const blade = sheet(512, 16, (context) => {
        context.fillStyle = addStops(context.createLinearGradient(0, 0, 512, 0), ([[0, 0], [0.25, 0.28], [0.5, 1], [0.75, 0.28], [1, 0]] as const).map(([offset, alpha]): Stop => [offset, css(inks.glint, alpha)]));
        context.beginPath();
        starPath(context, 256, 8, 7, 256, 0.07);
        context.fill();
    });
    return {
        // 远处一层：晕染与绢丝。
        silk: sheet(span * density, BAND * density, (context) => {
            const random = seeded(31);
            context.scale(density, density);
            for (let index = 0; index < 40; index += 1) {
                const x = random() * span;
                const radius = 16 + random() * 30;
                const y = course(x) + (random() - 0.5) * 11;
                const alpha = (inks.dark ? 0.1 : 0.12) * (0.45 + random() * 0.75) * (index % 6 === 0 ? 0.75 : 1);
                wrap(x, radius * 2, (px) => glow(context, index % 6 === 0 && inks.dark ? stamps.red : stamps.aura, px, y, radius * 2, radius * 0.5, alpha));
            }
            context.lineWidth = 0.55;
            for (let index = 0; index < 26; index += 1) {
                const offset = (index / 25 - 0.5) * 25;
                const turns = 1 + Math.floor(random() * 3);
                const phase = random() * TAU;
                const sway = 1.5 + random() * 3.2;
                const at = random() * span;
                const half = span * (0.22 + random() * 0.24);
                const y = (x: number): number => course(x) + offset * (0.72 + 0.4 * Math.sin((x / span) * TAU * 2 + 1.2)) + Math.sin((x / span) * TAU * turns + phase) * sway;
                const ink = index % 7 === 0 ? inks.ember : index % 3 === 0 ? inks.glint : inks.gold;
                const alpha = (inks.dark ? 0.42 : 0.5) * (0.4 + (1 - Math.abs(offset) / 13) * 0.6);
                wrap(at, half, (cx) => {
                    context.globalAlpha = 1;
                    context.strokeStyle = addStops(context.createLinearGradient(cx - half, 0, cx + half, 0), [[0, css(ink, 0)], [0.5, css(ink, alpha)], [1, css(ink, 0)]]);
                    context.beginPath();
                    for (let x = cx - half; x <= cx + half; x += 5) context.lineTo(x, y(x));
                    context.stroke();
                });
            }
            fadeEdge(context);
        }),
        // 近一层：星尘。只用实色的小粒子，不用半透明的灰。
        dust: sheet(span * density, BAND * density, (context) => {
            const random = seeded(58);
            context.scale(density, density);
            for (let index = 0; index < span * 1.05; index += 1) {
                const x = random() * span;
                const spread = index % 4 === 0 ? 44 : 17;
                const y = course(x) + (random() + random() - 1) * spread;
                const radius = 0.22 + random() ** 5 * 0.62;
                context.globalAlpha = 0.55 + random() * 0.45;
                context.fillStyle = css(index % 17 === 0 ? inks.red : index % 5 < 3 ? inks.gold : inks.dust);
                wrap(x, 1, (px) => {
                    circle(context, px, y, radius);
                    context.fill();
                });
            }
            fadeEdge(context);
        }),
        // 日冕：两极短、赤道长的细丝。两张叠着反向轻摆，看起来就在明灭。
        coronas: [inks.coronaInner, inks.coronaOuter].map((ink, order) => sheet(CORONA_WIDTH * density, CORONA_HEIGHT * density, (context) => {
            const random = seeded(order === 0 ? 3 : 71);
            context.scale(density, density);
            context.translate(CORONA_WIDTH / 2, CORONA_HEIGHT / 2);
            const stops = inks.dark ? ([[0, 0.8], [0.18, 0.52], [0.45, 0.2], [1, 0]] as const) : ([[0, 0.62], [0.12, 0.5], [0.45, 0.24], [1, 0]] as const);
            context.fillStyle = addStops(context.createRadialGradient(0, 0, 8, 0, 0, 80), stops.map(([offset, alpha]): Stop => [offset, css(ink, alpha)]));
            for (let index = 0; index < 104; index += 1) {
                const angle = (index / 104) * TAU + (random() - 0.5) * 0.06;
                const equator = Math.abs(Math.cos(angle)) ** 4;
                const length = 13 + random() * 9 + equator * (18 + random() * 52);
                const width = 0.26 + random() * 0.34;
                const bend = (random() - 0.5) * 0.09 - Math.sin(angle * 2) * 0.05;
                const co = Math.cos(angle);
                const si = Math.sin(angle);
                const ex = Math.cos(angle + bend) * length;
                const ey = Math.sin(angle + bend) * length * 0.94;
                const mx = co * length * 0.55;
                const my = si * length * 0.55;
                context.beginPath();
                context.moveTo(co * 7 - si * width, si * 7 + co * width);
                context.quadraticCurveTo(mx - si * width * 0.6, my + co * width * 0.6, ex, ey);
                context.quadraticCurveTo(mx + si * width * 0.6, my - co * width * 0.6, co * 7 + si * width, si * 7 - co * width);
                context.fill();
            }
        })),
        blade,
        spike: sheet(16, 512, (context) => {
            context.translate(16, 0);
            context.rotate(Math.PI / 2);
            context.drawImage(blade, 0, 0);
        }),
        // 珐琅表盘：微微鼓起、左上受光、底下一点影子。
        dial: sheet(120, 120, (context) => {
            context.scale(4, 4);
            context.translate(15, 15);
            context.shadowColor = css(inks.dialShadow);
            context.shadowBlur = 9;
            context.shadowOffsetY = 4;
            context.fillStyle = addStops(context.createRadialGradient(-3, -3.6, 0.5, 0, 0, 10.5), [[0, css(inks.dial1)], [0.55, css(inks.dial2)], [1, css(inks.dial3)]]);
            circle(context, 0, 0, 10);
            context.fill();
        }),
        // 月轮：不是纯黑，亮色是带赤的浓墨，暗色比夜深一层。
        moon: sheet(96, 96, (context) => {
            context.scale(4, 4);
            context.translate(12, 12);
            context.fillStyle = addStops(context.createRadialGradient(3, -3, 1, 0, 0, 11), [[0, css(inks.moon1)], [0.6, css(inks.moon2)], [1, css(inks.moon3)]]);
            circle(context, 0, 0, 11);
            context.fill();
        }),
    };
}

export const eclipseBounds = (layout: SkyLayout): SkyBounds => ({left: -PAD_X, top: -PAD_TOP, width: layout.width + PAD_X * 2, height: H});

export function createEclipse(context: Context, host: Element, layout: SkyLayout): SkyScene {
    const {column, levels, ratio} = layout;
    const inks = readSkyInks(host, TOKENS);
    const count = levels.length;
    const W = layout.width + PAD_X * 2;
    const x0 = layout.start + PAD_X;
    const x1 = x0 + column * (count - 1);
    /** 右侧文字从这里开始，亮星与整幅画到这里淡下去。 */
    const slot = x1 + column / 2;
    const power = levelCurve(levels, POWER);
    const span = Math.max(420, Math.ceil(W * 1.25));
    const stamps: Stamps = {glint: glowStamp(inks.glint), aura: glowStamp(inks.aura), red: glowStamp(inks.red), own: glowStamp(inks.own)};
    const key = `${String(span)} ${String(ratio)} ${JSON.stringify(inks)}`;
    let painted: Sheets | null = null;
    const paint = (): Sheets => (painted ??= paintSheets(inks, stamps, span, ratio));
    const silk = keptSheet(`eclipse-silk ${key}`, () => paint().silk);
    const dust = keptSheet(`eclipse-dust ${key}`, () => paint().dust);
    const {coronas, blade, spike, dial, moon} = paint();

    const per = column >= 42 ? 6 : 4;
    const ticks = Array.from({length: (count - 1) * per}, (_, index) => index).filter((index) => index % per !== 0).map((index) => x0 + (index / per) * column);
    const random = seeded(12);
    const bright = Array.from({length: 11}, (_, index) => {
        const x = ((index + 0.2 + random() * 0.6) / 11) * span;
        return {x, y: RISE + (index % 2 === 0 ? 5 + random() * 8 : 32 + random() * 4), radius: 2.1 + random() * 1.7, phase: random() * TAU, rate: 0.5 + random() * 0.7, gold: index % 3 !== 1};
    });
    const motes = Array.from({length: 12}, (_, index) => ({x: (index + random() * 0.5) * 12.5, y: (index % 2 === 1 ? 1 : -1) * (9 + random() * 8), radius: 0.42 + random() * 0.4, star: index % 4 === 1, phase: random() * TAU}));
    const taperShare = 16 / (x1 - x0 + 32);
    const taper = addStops(context.createLinearGradient(x0 - 16, 0, x1 + 16, 0), [[0, css(inks.rail, 0)], [taperShare, css(inks.rail)], [1 - taperShare, css(inks.rail)], [1, css(inks.rail, 0)]]);
    /** 整幅画从右侧文字底下淡过去，左右两端与上下化开，经过档名时让字先看清。 */
    const veil = sheet(W * 2, H * 2, (target) => {
        target.scale(2, 2);
        target.fillStyle = addStops(target.createLinearGradient(0, 0, W, 0), ([[0, 0], [12 / W, 1], [(slot - 2) / W, 1], [(slot + 12) / W, 0.32], [1 - 12 / W, 0.3], [1, 0]] as const).map(([offset, alpha]): Stop => [offset, mask(alpha)]));
        target.fillRect(0, 0, W, H);
        target.globalCompositeOperation = "destination-in";
        target.fillStyle = addStops(target.createLinearGradient(0, 0, 0, H), ([[0, 0], [30, 0.8], [RISE, 1], [RISE + 40, 1], [RISE + 47, 0.5], [RISE + 54, 0.32], [H, 0]] as const).map(([y, alpha]): Stop => [y / H, mask(alpha)]));
        target.fillRect(0, 0, W, H);
    });

    let position = 0;
    /** 气势与它的速度：上行是冲过一点再收住的弹簧，下行直接退潮。 */
    let force = 0;
    let speed = 0;
    let own = false;
    /** 环与星的相位，和星河流过的路程（像素）；停下时不走，再转时不跳。 */
    let spin = 2.2;
    let flow = 40;
    /** 光波给星海的推力。 */
    let push = 0;
    let wave: Wave | null = null;

    const flash = (): number => (wave === null ? 0 : wave.strength * Math.exp(-wave.age / 0.13));
    const lead = (): Ink => (own ? inks.own : inks.ink);
    const waveFront = (life: number): number => 12 + (1 - (1 - life) ** 2.6) * W * 0.84;

    function gilt(ring: Hoop): CanvasGradient {
        return addStops(context.createLinearGradient(ring.x - ring.radius, ring.y, ring.x + ring.radius, ring.y), [[0, css(inks.deep)], [0.3, css(inks.gold)], [0.55, css(inks.glint)], [0.75, css(inks.gold)], [1, css(inks.deep)]]);
    }
    const ringBack = (ring: Hoop, width: number, alpha: number): void => strokeArc(context, ring, ring.near + Math.PI / 2, ring.near + Math.PI * 1.5, width * 0.7, css(inks.gold), alpha * 0.5);
    const ringFront = (ring: Hoop, width: number, alpha: number): void => {
        if (alpha >= 0.01) strokeArc(context, ring, ring.near - Math.PI / 2, ring.near + Math.PI / 2, width, gilt(ring), alpha);
    };
    /** 沿环走的一粒光，后面拖着渐细的尾巴。 */
    function comet(ring: Hoop, head: number, tail: number, size: number, alpha: number): void {
        if (alpha < 0.02) return;
        const parts = 7;
        for (let index = 0; index < parts; index += 1) {
            const from = head - (tail * (index + 1)) / parts;
            strokeArc(context, ring, from, head - (tail * index) / parts + 0.02, size * (1 - index / parts) + 0.3, css(inks.glint), alpha * (1 - index / parts) ** 1.4 * (depthAt(ring, from) > 0 ? 1 : 0.4));
        }
        const co = Math.cos(head);
        const si = Math.sin(head);
        const hx = ring.x + (ring.ax * co + ring.bx * si) * ring.radius;
        const hy = ring.y + (ring.ay * co + ring.by * si) * ring.radius;
        const near = depthAt(ring, head) > 0 ? 1 : 0.45;
        glow(context, stamps.glint, hx, hy, size * 4.2, size * 4.2, alpha * 0.8 * near);
        star(context, hx, hy, size * 1.7, size * 1.7, 0.2, inks.glint, alpha * near);
    }
    function blades(image: HTMLCanvasElement, x: number, y: number, wide: number, tall: number, alpha: number): void {
        if (wide <= 1 || tall <= 1 || alpha <= 0.01) return;
        context.globalAlpha = Math.min(1, alpha);
        context.drawImage(image, x - wide, y - tall, wide * 2, tall * 2);
    }

    function drawBack(x: number, middle: number, high: number, very: number, top: number, spark: number): void {
        const lean = (x / W - 0.5) * 16;
        const strip = (image: HTMLCanvasElement, shift: number, alpha: number): void => {
            if (alpha < 0.01) return;
            context.globalAlpha = Math.min(1, alpha);
            for (let px = -mod(shift, span); px < W; px += span) context.drawImage(image, px, RISE, span, BAND);
        };
        strip(silk, flow * 0.75 + lean, high * 0.72 + very * 0.14 + top * 0.14 + spark * 0.15);
        strip(dust, flow * 1.25 + lean * 2, high * 0.78 + very * 0.12 + top * 0.1);
        // 主星周围的暖光。
        glow(context, stamps.aura, x, CY, lerp(18, 62, high) + 30 * very + 26 * top, lerp(12, 25, high) + 5 * very + 3 * top, middle * 0.13 + high * 0.2 + very * 0.14 + top * 0.1 + spark * 0.25);
        glow(context, stamps.red, x, CY, 70 + 40 * top, 26 + 6 * top, very * (inks.dark ? 0.26 : 0.1) + top * (inks.dark ? 0.16 : 0.12));
        // “中”：几粒微星从环边静静流过。
        const few = middle * (1 - high);
        if (few > 0.02) {
            for (const mote of motes) {
                const dx = mod(mote.x - flow * 0.9, 150) - 75;
                const alpha = few * ramp(75 - Math.abs(dx), 0, 34) * ramp(Math.hypot(dx, mote.y * 1.7), 17, 26);
                if (alpha < 0.02) continue;
                const radius = mote.radius * (0.8 + 0.2 * Math.sin(spin * 0.9 + mote.phase));
                const y = CY + mote.y * 0.62;
                if (mote.star) star(context, x + dx, y, radius * 3.6 * alpha, radius * 3.1 * alpha, 0.13, inks.gold);
                else {
                    context.globalAlpha = alpha;
                    context.fillStyle = css(inks.gold);
                    circle(context, x + dx, y, radius);
                    context.fill();
                }
            }
        }
        // 亮星：明暗用大小表示，颜色始终是实的，亮底上才不会发灰。
        if (high <= 0.02) return;
        for (const item of bright) {
            const px = mod(item.x - flow * 1.6 - lean * 3, span);
            if (px > W + 8) continue;
            const near = 31 + 6 * top;
            const shown = high * ramp(Math.hypot(px - x, (item.y - CY) * 1.6), near, near + 12) * ramp(px, 0, 14) * ramp(slot - 4 - px, 0, 14);
            if (shown < 0.03) continue;
            const radius = item.radius * shown * (0.78 + 0.22 * Math.sin(spin * item.rate + item.phase)) * (0.9 + very * 0.15 + top * 0.25);
            glow(context, stamps.glint, px, item.y, radius * 2.8, radius * 2.8, inks.dark ? 0.42 : 0.3);
            star(context, px, item.y, radius * 1.3, radius * 1.08, 0.11, item.gold ? inks.gold : inks.star);
        }
    }

    /** 光波：两束各十圈发丝。前沿最亮，后面每一圈更细更淡，间距随着往外荡慢慢放开。 */
    function drawWave(x: number): void {
        if (wave === null) return;
        const life = wave.age / WAVE_LIFE;
        for (const pack of [0, 1]) {
            const share = (life - pack * 0.17) / (1 - pack * 0.17);
            if (share <= 0 || share >= 1) continue;
            const out = 1 - (1 - share) ** 2.6;
            const front = waveFront(share);
            const gap = 2.2 + out * 6;
            for (let index = 0; index < 10; index += 1) {
                const radius = front - index * gap;
                const alpha = (1 - share) ** 1.5 * 0.83 ** index * (inks.dark ? 0.68 : 0.82) * wave.strength * ramp(share, 0, 1 / 9) * (pack === 1 ? 0.6 : 1);
                if (radius < 11 || alpha < 0.012) break;
                context.globalAlpha = alpha;
                context.strokeStyle = css(index % 4 === 3 ? inks.ember : index % 2 === 1 ? inks.gold : inks.glint);
                context.lineWidth = Math.max(0.32, 0.62 - index * 0.04);
                context.beginPath();
                context.ellipse(x, CY, radius, radius * WAVE_SQUASH, -0.05, 0, TAU);
                context.stroke();
            }
            // 前沿上几粒碎光。
            context.fillStyle = css(inks.glint);
            context.globalAlpha = (1 - share) ** 1.3 * 0.85 * wave.strength * ramp(share, 0, 1 / 7);
            context.beginPath();
            for (let index = 0; index < 18; index += 1) {
                const angle = index * 2.399 + pack;
                const radius = front * (0.97 + 0.05 * Math.sin(index * 5.1));
                const px = x + Math.cos(angle) * radius;
                const py = CY + Math.sin(angle) * radius * WAVE_SQUASH - Math.cos(angle) * radius * 0.05;
                const size = 0.35 + 0.45 * Math.abs(Math.sin(index * 1.7 + wave.age * 9));
                context.moveTo(px + size, py);
                context.arc(px, py, size, 0, TAU);
            }
            context.fill();
        }
    }

    /** 滑轨：一根两头化开的发丝线，细分刻像表圈；靠近主星的刻度略高，光波经过时跟着起伏。 */
    function drawRail(x: number, clear: number, high: number): void {
        const front = wave === null ? -99 : waveFront(wave.age / WAVE_LIFE);
        const kick = wave === null ? 0 : wave.strength * 4 * (1 - wave.age / WAVE_LIFE);
        const a = clamp(x - clear, x0 - 16, x1 + 16);
        const b = clamp(x + clear, x0 - 16, x1 + 16);
        const line = (from: number, to: number, style: string | CanvasGradient): void => {
            if (to <= from) return;
            context.strokeStyle = style;
            context.beginPath();
            context.moveTo(from, CY);
            context.lineTo(to, CY);
            context.stroke();
        };
        context.lineWidth = 0.9;
        context.globalAlpha = 1 - high * 0.45;
        line(x0 - 16, Math.min(a, x0), taper);
        line(x0, a, css(inks.gold));
        line(b, x1 + 16, taper);
        for (const past of [true, false]) {
            context.beginPath();
            for (const tick of ticks) {
                const distance = Math.abs(tick - x);
                if (tick < x !== past || distance < clear + 2) continue;
                const height = 1.15 + 1.5 * Math.exp(-(distance - clear) / 15) + kick * Math.exp(-(((distance - front) / 11) ** 2));
                context.moveTo(tick, CY - height);
                context.lineTo(tick, CY + height);
            }
            context.lineWidth = 0.7;
            context.strokeStyle = css(past ? inks.gold : inks.rail);
            context.globalAlpha = (past ? 0.62 : 1) * (1 - high * 0.55);
            context.stroke();
        }
        for (let index = 0; index < count; index += 1) {
            const px = x0 + index * column;
            const shown = ramp(Math.abs(px - x) - clear - 1, 0, 5);
            if (shown <= 0.01) continue;
            // 默认档自己改过之后留一颗空心星，别的档是实心的小菱。
            if (own && index === layout.home) {
                context.globalAlpha = shown;
                context.strokeStyle = css(inks.gold);
                context.lineWidth = 1;
                context.beginPath();
                starPath(context, px, CY, 5.2, 4.6, 0.22);
                context.stroke();
            } else star(context, px, CY, 2.3 * shown, 1.9 * shown, 0.5, px < x ? inks.gold : inks.tick);
        }
    }

    /** 日全食：先亮出日轮，月轮从右上滑进来，正好盖满时轮缘迸出一点光。 */
    function drawEclipse(x: number, top: number, spark: number): void {
        if (top <= 0.01) return;
        const radius = 9.2 * ramp(top, 0, 0.4) + spark * 0.6;
        const slide = 1 - ramp(top, 0.12, 0.86);
        const gem = ramp(top, 0.7, 1);
        const gx = x + Math.cos(-0.72) * (radius + 0.3);
        const gy = CY + Math.sin(-0.72) * (radius + 0.3);
        const beat = 1 + 0.06 * Math.sin(spin * 1.3);
        // 光刃在月轮之后，不切断它的轮廓。
        blades(blade, gx, gy, (96 * beat + spark * 70) * gem, 2.6 + spark * 1.2, gem);
        blades(spike, gx, gy, 2.4, (22 + spark * 6) * gem, gem);
        context.globalAlpha = ramp(top, 0, 0.3);
        context.fillStyle = css(inks.disc);
        circle(context, x, CY, radius + 0.75);
        context.fill();
        context.save();
        circle(context, x, CY, radius);
        context.clip();
        context.globalAlpha = 1;
        const size = ((radius + 0.15) * 12) / 11;
        context.drawImage(moon, x + slide * radius * 2.1 - size, CY - slide * radius * 0.9 - size, size * 2, size * 2);
        context.restore();
        // 贴着轮缘的赤色色球。
        context.globalAlpha = top * 0.85;
        context.strokeStyle = css(inks.red);
        context.lineWidth = 0.9;
        context.beginPath();
        context.arc(x, CY, radius + 0.2, 2.2, 4.1);
        context.stroke();
        if (gem <= 0.01) return;
        const halo = 9 * beat + spark * 10;
        glow(context, stamps.glint, gx, gy, halo, halo, gem * (inks.dark ? 0.9 : 0.8));
        const point = 5.6 * gem * beat + spark * 3;
        star(context, gx, gy, point, point, 0.13, inks.flash);
        star(context, gx, gy, 2 * gem, 2 * gem, 0.3, inks.flashCore);
    }

    function drawFront(x: number, strength: number, middle: number, high: number, very: number, top: number, spark: number): void {
        const base = ramp(strength, 0.02, 0.18);
        drawWave(x);
        // 三道环：第一道由表盘的圈倒下来，第二、三道是同一个球面上反向转的两圈；日食时两圈收住翻转，只在月轮外侧轻轻摆。
        const radius0 = lerp(6.9, 8.3, base) + 8.7 * middle + 5 * high + 4 * very + 6 * top + spark * 1.5;
        const radius1 = 13.6 + 1.4 * high + very + 2.2 * top + spark;
        const half = (angle: number): number => angle - Math.PI * Math.round(angle / Math.PI);
        const sway = Math.sin(spin * 0.4);
        const ring0 = hoop(x, CY, radius0, 1.28 * middle, 0, -0.2 * middle);
        const ring1 = hoop(x, CY, radius1, 0.14, lerp(half(0.5 + spin * 0.42), 0.36 + sway * 0.24, top), -0.2);
        const ring2 = hoop(x, CY, radius1 + 1.5 * top, lerp(1, 0.7, top), lerp(half(0.7 - spin * 0.33), -0.4 + sway * 0.2, top), 0.55);
        drawRail(x, lerp(radius0, radius0 + 3, middle), high);
        const face = 1 - middle;
        if (face > 0.01) {
            context.globalAlpha = face;
            const size = radius0 * 1.5;
            context.drawImage(dial, x - size, CY - size, size * 2, size * 2);
        }
        const crown = very * 0.42 + top * 0.58;
        if (crown > 0.01) {
            for (const [order, corona] of coronas.entries()) {
                const scale = (0.62 + 0.38 * crown) * (1 + 0.035 * Math.sin(spin * (0.7 + order * 0.35) + order * 2) + spark * 0.16);
                context.save();
                context.translate(x, CY);
                context.rotate(-0.12 + Math.sin(spin * 0.23 + order * 1.9) * 0.05 * (order === 0 ? 1 : -1));
                context.scale(scale, scale);
                context.globalAlpha = Math.min(1, crown * (order === 0 ? 0.8 : 0.95) + spark * 0.15);
                context.drawImage(corona, -CORONA_WIDTH / 2, -CORONA_HEIGHT / 2, CORONA_WIDTH, CORONA_HEIGHT);
                context.restore();
            }
        }
        ringBack(ring2, 1.1, very);
        ringBack(ring1, 1.15, high);
        ringBack(ring0, 1.3, middle);

        // 月轮掩上来以后，星形让位给日轮。
        const open = 1 - ramp(top, 0.25, 0.85);
        blades(blade, x, CY, 34 * high + 72 * very + spark * 40, 2.6, (high * 0.55 + very * 0.45) * open);
        blades(spike, x, CY, 2.2, 13 * high + 10 * very + spark * 6, (high * 0.5 + very * 0.5) * open);
        if (open > 0.01) {
            const radius = lerp(2.2, 4.5, base) + 2.4 * middle + 2.7 * high + 2 * very + spark * 2.4;
            const lit = ramp(strength, 0.3, 0.7);
            glow(context, inks.dark ? stamps.own : stamps.glint, x, CY, radius * 2.3, radius * 2.3, lit * (inks.dark ? 0.6 : 0.4) * open);
            if (base < 0.6) {
                // “关”：一粒空心小菱，合着的样子。
                context.globalAlpha = 0.9;
                context.lineWidth = 0.9;
                context.strokeStyle = css(own ? inks.own : inks.idle);
                context.beginPath();
                starPath(context, x, CY, radius, radius * 0.86, 0.5);
                context.stroke();
            } else star(context, x, CY, radius, radius * 0.88, lerp(0.2, 0.115, middle), lead(), open);
            if (lit > 0.2) star(context, x, CY, radius * (inks.dark ? 0.4 : 0.26), radius * (inks.dark ? 0.34 : 0.22), 0.16, inks.pip, lit * open);
        }
        drawEclipse(x, top, spark);

        ringFront(ring2, 1.15, very);
        ringFront(ring1, 1.2, high);
        // 表盘的圈：关是素色细线，低是一圈温润的金；倒下来以后只画近处半圈。
        if (face > 0.01) {
            strokeArc(context, ring0, 0, TAU, lerp(0.9, 1.25, base), base < 0.5 ? css(inks.hoop) : gilt(ring0), face);
            if (base > 0.5) {
                context.globalAlpha = face * (base - 0.5) * 0.7;
                context.lineWidth = 0.5;
                context.strokeStyle = css(inks.gold);
                circle(context, x, CY, radius0 - 2);
                context.stroke();
                context.globalAlpha = Math.min(1, face * (base - 0.5) * 2);
                context.fillStyle = css(inks.glint);
                circle(context, x, CY - radius0, 1.15);
                context.fill();
            }
        }
        ringFront(ring0, lerp(1.25, 1.75, high), middle);
        // 环上的度分刻线。
        const marks = very * 0.35 + top * 0.15;
        if (marks > 0.02) {
            context.setLineDash([0.7, 2.9]);
            strokeArc(context, ring0, ring0.near - Math.PI / 2, ring0.near + Math.PI / 2, 3.4, css(inks.gold), marks);
            context.setLineDash([]);
        }
        comet(ring0, spin * 0.95, lerp(0.8, 1.9, high), lerp(0.75, 1.35, high), middle * lerp(0.8, 1, high));
        comet(ring1, 2 - spin * 0.8, 1.4, 1, high * 0.85);
        comet(ring2, 4 + spin * 0.7, 1.5, 1, very * 0.85);
    }

    return {
        rest(input) {
            position = clamp(input.target, 0, count - 1);
            force = power.at(position);
            speed = 0;
            own = input.own;
            push = 0;
            wave = null;
        },
        advance(seconds, input: SkyInput) {
            own = input.own;
            const target = clamp(input.target, 0, count - 1);
            position += (target - position) * (1 - Math.exp(-seconds / (input.dragging ? 0.012 : 0.055)));
            if (Math.abs(target - position) < 0.002) position = target;
            const goal = power.at(position);
            if (goal >= force - 0.004 || speed > 0.02) {
                const pull = input.dragging ? 420 : 150;
                const damp = input.dragging ? 34 : 14;
                for (let step = 0; step < 3; step += 1) {
                    speed += ((goal - force) * pull - speed * damp) * (seconds / 3);
                    force += speed * (seconds / 3);
                }
            } else {
                force += (goal - force) * (1 - Math.exp(-seconds / 0.07));
                speed = 0;
            }
            if (Math.abs(goal - force) < 0.002 && Math.abs(speed) < 0.01) {
                force = goal;
                speed = 0;
            }
            if (wave !== null) {
                wave.age += seconds;
                // 往低档退时光波跟着气势一起熄，不留在素淡的画面上。
                if (power.at(target) < 0.3) {
                    wave.strength *= Math.exp(-seconds / 0.05);
                    push *= Math.exp(-seconds / 0.05);
                }
                if (wave.age >= WAVE_LIFE || wave.strength < 0.02) wave = null;
            }
            push *= Math.exp(-seconds / 0.2);
            if (push < 0.004) push = 0;
            spin += seconds * (0.5 + ramp(force, 0.4, 0.82) * 0.75 + ramp(force, 0.84, 1) * 0.45 + push * 5);
            flow += seconds * (3 + ramp(force, 0.4, 0.82) * 6 + ramp(force, 0.82, 1) * 5 + push * 70);
            return position !== target || force !== goal || wave !== null || push > 0;
        },
        position: () => position,
        land(_index, celebrate) {
            if (!celebrate) return;
            wave = {age: 0, strength: 1};
            push = 1;
        },
        draw() {
            const x = x0 + position * column;
            const strength = clamp(force, 0, 1.12);
            const middle = ramp(strength, 0.2, 0.4);
            const high = ramp(strength, 0.42, 0.62);
            const very = ramp(strength, 0.64, 0.82);
            const top = ramp(strength, 0.84, 1);
            const spark = flash();
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.globalCompositeOperation = "source-over";
            context.globalAlpha = 1;
            context.clearRect(0, 0, W, H);
            drawBack(x, middle, high, very, top, spark);
            drawFront(x, strength, middle, high, very, top, spark);
            context.globalCompositeOperation = "destination-in";
            context.globalAlpha = 1;
            context.drawImage(veil, 0, 0, W, H);
            context.globalCompositeOperation = "source-over";
        },
    };
}
