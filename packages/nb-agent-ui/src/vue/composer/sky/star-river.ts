/**
 * 星轨聚能：滑过的那段轨道变成一股股弧流，灌进停在当前档的星核；背后是一条慢慢流的星河。关、低、中三档还是一只素净的小表。
 *
 * 画面由档名对应的气场（`GRANDEUR`）决定。数值照评审定稿（w00074 t03 的 `r12-star/f1.html`）。
 */

import {TAU, clamp, css, lerp, mask, mod, ramp, scatter, seeded, tiledNoise} from "./math";
import type {Ink} from "./math";
import type {SkyInput, SkyScene} from "./clock";
import {readSkyInks} from "./palette";
import type {SkyInks} from "./palette";
import {addStops, circle, homeX, keptSheet, levelCurve, sheet} from "./surface";
import type {Context, SkyBounds, SkyLayout, Stop} from "./surface";

const TOKENS = {
    dim: "--sky-river-dim",
    ink: "--sky-river-ink",
    gold: "--sky-river-gold",
    hot: "--sky-river-hot",
    bright: "--sky-river-bright",
    red: "--sky-river-red",
    star: "--sky-river-star",
    starSoft: "--sky-river-star-soft",
    dust: "--sky-river-dust",
    silk1: "--sky-river-silk-1",
    silk2: "--sky-river-silk-2",
    silk3: "--sky-river-silk-3",
    glow1: "--sky-river-glow-1",
    glow2: "--sky-river-glow-2",
    glow3: "--sky-river-glow-3",
    glow4: "--sky-river-glow-4",
    ember1: "--sky-river-ember-1",
    ember2: "--sky-river-ember-2",
    ember3: "--sky-river-ember-3",
} as const;
type Inks = SkyInks<keyof typeof TOKENS>;

/** 控件的高与滑轨所在的高度。 */
const BODY = 46;
const CY = 15.5;
/** 画布比控件大出的部分：下面铺到底舱边缘，上面漫进列表底下并渐隐。 */
const PAD = {x: 11, top: 78, bottom: 42} as const;

const GRANDEUR = {off: 0, minimal: 0.07, low: 0.14, medium: 0.42, high: 1, xhigh: 1.3, max: 1.5} as const;

const RIVER_WIDTH = 420;
const RIVER_HEIGHT = 60;
const RIVER_SLOPE = -0.05;

/** 光波：能量先沿轨道冲过来，再在星核炸开，所以晚 0.24 秒。 */
const WAVE_DELAY = 0.24;
const WAVE_POWER = 1.5;
const WAVE_LAYERS = 3;
const WAVE_REACH = 192;
const WAVE_LIFE = 1.325;
const WAVE_SQUASH = 0.3;
const WAVE_ROLL = -0.05;

type FixedStar = {readonly place: number; readonly y: number; readonly radius: number; readonly need: number; readonly twinkle: number; readonly gem: boolean; readonly gold: boolean; readonly drift: number};
type Spark = {x: number; y: number; vx: number; vy: number; age: number; readonly life: number; readonly radius: number; readonly red: boolean; readonly star: boolean};
type Front = {readonly x: number; readonly radius: number; readonly alpha: number};
type Plane = (angle: number) => readonly [number, number, number];
type RingLook = {readonly radius: number; readonly at: Plane; readonly ink: Ink; readonly alpha: number; readonly width: number; readonly head: number; readonly tail: number; readonly tip: Ink};

/** 固定的亮星：`need` 是它亮起来需要的气场。低档那几颗是手摆的，沿着日后星河的斜度，先把河道点出来。 */
const FIXED_STARS: readonly FixedStar[] = [
    ...([[0.04, 21, 0.5, 0.1], [0.115, 8, 0.75, 0.1], [0.2, 23, 0.45, 0.12], [0.31, 5, 0.5, 0.1], [0.385, 22, 0.6, 0.12], [0.47, 3, 0.45, 0.12], [0.555, 8, 0.85, 0.1], [0.64, 23, 0.5, 0.12], [0.735, 2, 0.6, 0.1], [0.81, 21, 0.45, 0.12], [0.9, 5, 0.7, 0.1]] as const)
        .map(([place, y, radius, need], index): FixedStar => ({place, y, radius, need, twinkle: index * 2.3, gem: index === 6 || index === 1, gold: index % 3 === 0, drift: 0})),
    ...Array.from({length: 46}, (_, index): FixedStar => {
        const place = scatter(index, 21);
        const need = index < 12 ? 0.3 + 0.01 * index : index < 28 ? 0.6 + 0.02 * (index - 12) : 1.05 + 0.02 * (index - 28);
        return {place, y: clamp(CY - (place - 0.5) * 16 + (scatter(index, 22) + scatter(index, 23) - 1) * 26, -9, 27), radius: 0.4 + 0.5 * scatter(index, 24), need, twinkle: scatter(index, 25) * TAU, gem: index > 11 && index % 4 === 0, gold: scatter(index, 26) > 0.45, drift: 1.6 + 2 * scatter(index, 27)};
    }),
];

const glowSheet = (stops: readonly Stop[]): HTMLCanvasElement => sheet(128, 128, (context) => {
    context.fillStyle = addStops(context.createRadialGradient(64, 64, 0, 64, 64, 64), stops);
    context.fillRect(0, 0, 128, 128);
});

/** 星河的贴图：一层绢一样的星云，一层几百粒针尖大的星尘，一层同样位置、更亮的星尘（光波扫过时换上）。 */
function paintRiver(inks: Inks, ratio: number): {readonly silk: HTMLCanvasElement; readonly dust: HTMLCanvasElement; readonly spark: HTMLCanvasElement} {
    const w = RIVER_WIDTH;
    const h = RIVER_HEIGHT;
    const dense = new Float32Array(w * h);
    const silk = sheet(w, h, (context) => {
        const image = context.createImageData(w, h);
        let cell = 0;
        const noise = tiledNoise(() => scatter(cell++, 7));
        for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
                const nx = (x / w) * 8;
                const ny = (y / h) * 2.4;
                const warp = noise(nx, ny + 9, 8, 3) - 0.5;
                const across = (y / h - 0.5) * 2 + warp * 0.6;
                const body = noise(nx + warp * 1.6, ny + warp * 2, 8, 4);
                // 山脊噪声拧出一缕缕细丝，中央一道断续的暗隙；没有这两样就只是一团雾。
                const ridge = (1 - Math.abs(noise(nx * 2 + warp * 3, ny * 2.4 + 31, 16, 3) * 2 - 1)) ** 7;
                const rift = 1 - 0.7 * Math.exp(-(((across + (body - 0.5) * 0.9) / 0.12) ** 2)) * ramp(noise(nx, ny + 21, 8, 2), 0.35, 0.6);
                const density = Math.exp(-across * across * 4.6) * (0.62 * ramp(body, 0.3, 0.76) + 0.5 * ridge * ramp(body, 0.25, 0.6)) * rift;
                const hue = noise(nx + 3, ny + 41, 8, 2);
                const warm = ramp(hue, 0.3, 0.55);
                const rose = ramp(hue, 0.58, 0.78) * 0.7;
                const offset = (y * w + x) * 4;
                dense[y * w + x] = density;
                for (const channel of [0, 1, 2] as const) image.data[offset + channel] = lerp(lerp(inks.silk1[channel], inks.silk2[channel], warm), inks.silk3[channel], rose);
                image.data[offset + 3] = 255 * clamp(density * (inks.dark ? 0.8 : 0.66), 0, 1);
            }
        }
        context.putImageData(image, 0, 0);
    });
    // 星尘的疏密跟着星云走，看起来是同一条河，不是烟雾上撒胡椒。
    const grains: {x: number; y: number; radius: number; kind: number; alpha: number}[] = [];
    for (let index = 0; index < 6000 && grains.length < 760; index += 1) {
        const x = scatter(index, 11) * w;
        const y = h / 2 + (scatter(index, 12) + scatter(index, 13) + scatter(index, 14) - 1.5) * h * 0.4;
        if (scatter(index, 15) > 0.16 + 1.5 * (dense[Math.floor(clamp(y, 0, h - 1)) * w + Math.floor(x)] ?? 0)) continue;
        grains.push({x, y, radius: 0.17 + 0.36 * scatter(index, 16) ** 3, kind: scatter(index, 17), alpha: 0.3 + 0.7 * scatter(index, 18)});
    }
    const grainSheet = (draw: (context: Context, grain: (typeof grains)[number]) => void): HTMLCanvasElement => sheet(w * ratio, h * ratio, (context) => {
        context.scale(ratio, ratio);
        for (const grain of grains) draw(context, grain);
    });
    return {
        silk,
        dust: grainSheet((context, grain) => {
            context.fillStyle = css(grain.kind < 0.07 ? inks.red : grain.kind < 0.6 ? inks.gold : inks.dust, (inks.dark ? 0.9 : 0.78) * grain.alpha);
            circle(context, grain.x, grain.y, grain.radius);
            context.fill();
        }),
        spark: grainSheet((context, grain) => {
            context.fillStyle = css(inks.dark ? inks.hot : inks.bright);
            circle(context, grain.x, grain.y, grain.radius * 1.3 + 0.06);
            context.fill();
        }),
    };
}

/** 环面：镜头俯视 `pitch`，再在画面里斜 `roll`。返回某个角度上的点（单位圆），第三项是深度。 */
function plane(pitch: number, roll: number): Plane {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    return (angle) => {
        const p = Math.cos(angle);
        const q = Math.sin(angle);
        return [p * cr - q * sp * sr, p * sr + q * sp * cr, q * cp];
    };
}

export const riverBounds = (layout: SkyLayout): SkyBounds => ({left: -PAD.x, top: -PAD.top, width: layout.width + PAD.x * 2, height: BODY + PAD.top + PAD.bottom});

export function createRiver(context: Context, host: Element, layout: SkyLayout): SkyScene {
    const {column, levels, ratio} = layout;
    const inks = readSkyInks(host, TOKENS);
    const count = levels.length;
    /** 横坐标从档位区的左缘算起；`edge` 是画布的左缘，`W` 是画布的宽。 */
    const origin = layout.start - column / 2;
    const edge = -PAD.x - origin;
    const W = layout.width + PAD.x * 2;
    const x0 = column / 2;
    const x1 = column * (count - 0.5);
    const hx = homeX(layout.home, (place) => column * (place + 0.5));
    const grandeur = levelCurve(levels, GRANDEUR);
    /** 气场在两档之间平滑过渡，不是直线。 */
    const grandeurAt = (place: number): number => {
        const low = Math.floor(clamp(place, 0, count - 1));
        return grandeur.at(low + ramp(place - low, 0, 1));
    };
    const palette = JSON.stringify(inks);
    let sheets: ReturnType<typeof paintRiver> | null = null;
    const riverSheets = (): NonNullable<typeof sheets> => {
        if (sheets !== null) return sheets;
        let made: ReturnType<typeof paintRiver> | null = null;
        const paint = (): ReturnType<typeof paintRiver> => (made ??= paintRiver(inks, ratio));
        const key = `${String(ratio)} ${palette}`;
        sheets = {silk: keptSheet(`river-silk ${key}`, () => paint().silk), dust: keptSheet(`river-dust ${key}`, () => paint().dust), spark: keptSheet(`river-spark ${key}`, () => paint().spark)};
        return sheets;
    };
    const goldGlow = glowSheet(inks.dark
        ? [[0, css(inks.glow1, 0.9)], [0.1, css(inks.glow2, 0.5)], [0.3, css(inks.glow3, 0.22)], [0.6, css(inks.glow4, 0.07)], [1, css(inks.glow4, 0)]]
        : [[0, css(inks.glow1, 0.9)], [0.14, css(inks.glow2, 0.6)], [0.34, css(inks.glow3, 0.32)], [0.62, css(inks.glow4, 0.1)], [1, css(inks.glow4, 0)]]);
    const redGlow = glowSheet(inks.dark
        ? [[0, css(inks.ember1, 0.5)], [0.28, css(inks.ember2, 0.24)], [0.6, css(inks.ember3, 0.075)], [1, css(inks.ember3, 0)]]
        : [[0, css(inks.ember1, 0.34)], [0.3, css(inks.ember2, 0.17)], [0.6, css(inks.ember3, 0.055)], [1, css(inks.ember3, 0)]]);
    /** 亮的那一笔：暗底上用最亮的金，亮底上用烫金。 */
    const lit = inks.dark ? inks.bright : inks.gold;
    const light: GlobalCompositeOperation = inks.dark ? "lighter" : "source-over";
    const random = seeded(4177);

    let position = 0;
    let velocity = 0;
    let own = false;
    let time = 3.1;
    /** 拖着走时弧流蓄起来的劲。 */
    let charge = 0;
    /** 光波：`age` 为负时能量还在沿轨道冲过来。 */
    let wave: {age: number; readonly x: number} | null = null;
    let sparks: Spark[] = [];
    /** 上一帧的波前：亮星与星尘按它亮一下。 */
    let fronts: Front[] = [];

    /** 光波的余韵：炸开那一刻最强，很快衰减。 */
    const after = (rate: number): number => (wave !== null && wave.age > 0 ? WAVE_POWER * Math.exp(-wave.age * rate) : 0);

    function glow(image: HTMLCanvasElement, x: number, y: number, rx: number, alpha: number, ry = rx): void {
        if (alpha < 0.01) return;
        context.globalAlpha = Math.min(1, alpha);
        context.drawImage(image, x - rx, y - ry, rx * 2, ry * 2);
    }
    function dot(x: number, y: number, radius: number, ink: Ink, alpha = 1): void {
        if (alpha < 0.01 || radius < 0.1) return;
        context.globalAlpha = Math.min(1, alpha);
        context.fillStyle = css(ink);
        circle(context, x, y, radius);
        context.fill();
    }
    /** 四芒星；`waist` 越小光刃越细，`rx`、`ry` 不同就是拉长的光。 */
    function star(x: number, y: number, rx: number, ry: number, waist: number, ink: Ink, alpha = 1, outline = false): void {
        if (alpha < 0.01) return;
        context.globalAlpha = Math.min(1, alpha);
        context.beginPath();
        context.moveTo(x, y - ry);
        context.quadraticCurveTo(x + waist, y - waist, x + rx, y);
        context.quadraticCurveTo(x + waist, y + waist, x, y + ry);
        context.quadraticCurveTo(x - waist, y + waist, x - rx, y);
        context.quadraticCurveTo(x - waist, y - waist, x, y - ry);
        context.closePath();
        if (outline) {
            context.strokeStyle = css(ink);
            context.lineWidth = 1;
            context.stroke();
        } else {
            context.fillStyle = css(ink);
            context.fill();
        }
    }
    /** 一圈针一样的细芒。 */
    function rays(x: number, count: number, inner: number, length: (index: number) => number, turn: number, width: number, ink: Ink, alpha: number): void {
        if (alpha < 0.01) return;
        context.globalAlpha = Math.min(1, alpha);
        context.fillStyle = css(ink);
        context.beginPath();
        for (let index = 0; index < count; index += 1) {
            const angle = turn + (index * TAU) / count;
            const co = Math.cos(angle);
            const si = Math.sin(angle);
            const outer = inner + length(index);
            context.moveTo(x + co * inner - si * width, CY + si * inner + co * width);
            context.lineTo(x + co * outer, CY + si * outer);
            context.lineTo(x + co * inner + si * width, CY + si * inner - co * width);
        }
        context.fill();
    }
    /** 光芒：根部有宽度，尖端真正淡尽。 */
    function beam(x: number, length: number, angle: number, width: number, near: Ink, far: Ink, alpha: number): void {
        if (alpha < 0.02 || length < 2) return;
        context.save();
        context.translate(x, CY);
        context.rotate(angle);
        context.globalAlpha = Math.min(1, alpha);
        context.fillStyle = addStops(context.createLinearGradient(0, 0, length, 0), [[0, css(near)], [0.32, css(far)], [1, css(far, 0)]]);
        context.beginPath();
        context.moveTo(0, -width);
        context.quadraticCurveTo(length * 0.16, -width * 0.28, length, 0);
        context.quadraticCurveTo(length * 0.16, width * 0.28, 0, width);
        context.fill();
        context.restore();
    }
    function cross(x: number, wide: number, tall: number, width: number, alpha: number, turn = 0, up = tall): void {
        for (let index = 0; index < 4; index += 1) beam(x, index % 2 === 0 ? wide : index === 1 ? tall : up, turn + (index * Math.PI) / 2, width, inks.dark ? inks.hot : inks.red, inks.bright, alpha);
    }
    /** “赤星之节”：断成四段的环。 */
    function knot(x: number, radius: number, turn: number, width: number, ink: Ink, alpha: number, open: number): void {
        if (alpha < 0.01) return;
        context.strokeStyle = css(ink);
        context.lineWidth = width;
        context.globalAlpha = Math.min(1, alpha);
        context.beginPath();
        for (let index = 0; index < 4; index += 1) {
            const from = turn + (index * Math.PI) / 2;
            context.moveTo(x + Math.cos(from + open) * radius, CY + Math.sin(from + open) * radius);
            context.arc(x, CY, radius, from + open, from + Math.PI / 2 - open);
        }
        context.stroke();
    }
    /** 一道环的前半或后半（星与星核夹在两半中间），加一颗沿环走的光点。越靠近镜头越亮越粗。 */
    function ring(x: number, look: RingLook, scale: number, front: boolean): void {
        if (look.alpha < 0.01) return;
        const parts = 60;
        const radius = look.radius * scale;
        const points = Array.from({length: parts + 1}, (_, index) => {
            const [px, py, depth] = look.at((index * TAU) / parts);
            return [x + px * radius, CY + py * radius, depth] as const;
        });
        context.strokeStyle = css(look.ink);
        for (let slice = 0; slice < 3; slice += 1) {
            const low = front ? slice / 3 : -(slice + 1) / 3;
            context.beginPath();
            // 相邻的几段接着画，不断笔，否则线上会露出一块块接缝。
            let on = false;
            for (let index = 0; index < parts; index += 1) {
                const from = points[index]!;
                const to = points[index + 1]!;
                const depth = (from[2] + to[2]) / 2;
                const hit = depth >= low && depth < low + 1 / 3 + 1e-6;
                if (hit && !on) context.moveTo(from[0], from[1]);
                if (hit) context.lineTo(to[0], to[1]);
                on = hit;
            }
            context.globalAlpha = Math.min(1, look.alpha * (front ? 0.72 + slice * 0.14 : 0.46 - slice * 0.1));
            context.lineWidth = look.width * (front ? 1 + slice * 0.12 : 0.8);
            context.stroke();
        }
        context.strokeStyle = css(look.tip);
        context.lineCap = "round";
        for (let index = 0; index < 14; index += 1) {
            const to = look.at(look.head - (look.tail * index) / 14);
            const from = look.at(look.head - (look.tail * (index + 1)) / 14);
            if (to[2] + from[2] >= 0 !== front) continue;
            const near = 1 - index / 14;
            context.globalAlpha = Math.min(1, look.alpha * near * near * (front ? 1 : 0.5));
            context.lineWidth = look.width * (0.8 + near * (inks.dark ? 1.3 : 0.65));
            context.beginPath();
            context.moveTo(x + from[0] * radius, CY + from[1] * radius);
            context.lineTo(x + to[0] * radius, CY + to[1] * radius);
            context.stroke();
        }
        context.lineCap = "butt";
        const head = look.at(look.head);
        if (head[2] >= 0 !== front) return;
        if (inks.dark) glow(goldGlow, x + head[0] * radius, CY + head[1] * radius, 6, look.alpha * 0.8);
        dot(x + head[0] * radius, CY + head[1] * radius, look.width * (inks.dark ? 1.35 : 1.15), look.tip, look.alpha);
    }

    /** 把横带斜着铺满底舱，向右流，和弧流灌进星核是同一个方向。 */
    function band(image: HTMLCanvasElement, alpha: number, shift: number, thick: number, y = CY): void {
        if (alpha < 0.01) return;
        context.save();
        context.globalAlpha = Math.min(1, alpha);
        context.transform(1, RIVER_SLOPE, 0, 1, 0, y - RIVER_SLOPE * W * 0.5);
        for (let x = edge - RIVER_WIDTH + mod(shift, RIVER_WIDTH); x < W; x += RIVER_WIDTH) {
            if (x + RIVER_WIDTH > edge) context.drawImage(image, x, (-RIVER_HEIGHT * thick) / 2, RIVER_WIDTH, RIVER_HEIGHT * thick);
        }
        context.restore();
    }
    /** 用渐变擦去已经画上的东西；`shares` 是 [位置, 保留多少]。用 `destination-out`：`destination-in` 会连矩形以外的也清掉。 */
    function keep(gradient: CanvasGradient, shares: readonly (readonly [number, number])[], top: number = -PAD.top): void {
        const before = context.globalCompositeOperation;
        context.globalCompositeOperation = "destination-out";
        context.globalAlpha = 1;
        context.fillStyle = addStops(gradient, shares.map(([offset, share]): Stop => [offset, mask(1 - share)]));
        context.fillRect(edge, top, W, BODY + PAD.bottom - top);
        context.globalCompositeOperation = before;
    }

    /** 星纹：三层，每层是五根发丝线，前沿最亮，后面越来越密越来越淡，像表盘上的机刻纹；波前上带着细星屑。 */
    function drawWave(): Front[] {
        if (wave === null || wave.age <= 0) return [];
        const made: Front[] = [];
        for (let layer = 0; layer < WAVE_LAYERS; layer += 1) {
            const life = (wave.age - layer * 0.15) / WAVE_LIFE;
            if (life <= 0 || life >= 1) continue;
            const spread = 1 - (1 - life) ** 2.7;
            const radius = lerp(8, WAVE_REACH * (1 - layer * 0.1), spread);
            const alpha = (1 - life) ** 1.35 * Math.min(1, life * 14) * (1 - layer * 0.24);
            made.push({x: wave.x, radius, alpha});
            const ink = layer === 1 ? inks.red : lit;
            context.save();
            context.translate(wave.x, CY);
            context.rotate(WAVE_ROLL);
            context.strokeStyle = addStops(context.createLinearGradient(-radius, 0, radius, 0), [[0, css(ink)], [0.14, css(ink, 0.75)], [0.5, css(ink, 0.28)], [0.86, css(ink, 0.75)], [1, css(ink)]]);
            for (const [index, [share, width]] of ([[1, 0.75], [0.56, 0.55], [0.36, 0.45], [0.22, 0.4], [0.12, 0.4]] as const).entries()) {
                const r = radius - index * (1.5 + 3.4 * spread) * (1 - index * 0.07);
                if (r < 5) break;
                context.globalAlpha = alpha * share;
                context.lineWidth = width;
                context.beginPath();
                context.ellipse(0, 0, r, r * WAVE_SQUASH, 0, 0, TAU);
                context.stroke();
            }
            for (let index = 0; index < 30; index += 1) {
                const angle = ((index + scatter(index, 31 + layer)) / 30) * TAU;
                const r = radius + (scatter(index, 33 + layer) - 0.7) * 7;
                const twinkle = 0.5 + 0.5 * Math.sin(wave.age * 16 + index * 1.9);
                dot(Math.cos(angle) * r, Math.sin(angle) * r * WAVE_SQUASH, 0.3 + 0.45 * scatter(index, 35), inks.dark ? inks.hot : inks.bright, alpha * (0.35 + 0.65 * twinkle));
            }
            context.restore();
        }
        return made;
    }

    /** 关、低、中的那只“表”：收尖的发丝轨、分刻、菱形时标，和带金弧的小表圈。气场上来后让位给弧流与星核。 */
    function dial(x: number, power: number, low: number, middle: number, high: number, away: number, lead: Ink): void {
        const gap = lerp(9.6, 12.4, middle) * (1 - high) + 15 * high;
        const over = 15;
        const line = (from: number, to: number, style: CanvasGradient, alpha: number, width: number): void => {
            if (to - from <= 0.5) return;
            context.globalAlpha = alpha;
            context.strokeStyle = style;
            context.lineWidth = width;
            context.beginPath();
            context.moveTo(from, CY);
            context.lineTo(to, CY);
            context.stroke();
        };
        /** 从默认档的空心星处断开。 */
        const cut = (from: number, to: number, style: CanvasGradient, alpha: number, width: number): void => {
            const hole = 8 * away;
            if (hole < 1 || hx + hole < from || hx - hole > to) line(from, to, style, alpha, width);
            else {
                line(from, hx - hole, style, alpha, width);
                line(hx + hole, to, style, alpha, width);
            }
        };
        const taper = (ink: Ink): CanvasGradient => {
            const share = over / (x1 - x0 + over * 2);
            return addStops(context.createLinearGradient(x0 - over, 0, x1 + over, 0), [[0, css(ink, 0)], [share, css(ink)], [1 - share, css(ink)], [1, css(ink, 0)]]);
        };
        cut(x + gap, x1 + over, taper(inks.dim), 0.62, 0.75);
        cut(x0 - over, x - gap, taper(inks.dim), 0.62 * (1 - low) * ramp(x - x0, 8, 24), 0.75);
        cut(x0 - over, x - gap, taper(inks.gold), low * ramp(x - x0, 8, 24) * (1 - 0.45 * middle) * (1 - 0.35 * high), 0.9);
        const per = column > 40 ? 6 : 4;
        for (let index = 1; index < (count - 1) * per; index += 1) {
            const tx = x0 + (index * column) / per;
            if (index % per === 0 || Math.abs(tx - x) < gap + 1 || Math.abs(tx - hx) < 9 * away) continue;
            const past = tx < x;
            context.globalAlpha = (past ? lerp(0.42, 0.8, low) : 0.5) * (1 - 0.75 * high);
            context.strokeStyle = css(past && low > 0.5 ? inks.gold : inks.dim);
            context.lineWidth = 0.6;
            context.beginPath();
            context.moveTo(tx, CY + 2.2);
            context.lineTo(tx, CY + (index % per === per / 2 ? 5 : 3.8));
            context.stroke();
        }
        for (let index = 0; index < count; index += 1) {
            if (index === layout.home) continue;
            const ix = column * (index + 0.5);
            const past = ix < x;
            star(ix, CY, 1.5, 3.9, 0.95, past && low > 0.5 ? inks.gold : inks.dim, ramp(Math.abs(ix - x), gap, gap + 6) * (1 - 0.45 * high) * (past ? 1 : 0.85));
        }
        const shown = 1 - high;
        if (shown < 0.01) return;
        glow(goldGlow, x, CY, 17 + 7 * middle, (0.13 * low + 0.12 * middle) * shown, 15 + 5 * middle);
        context.strokeStyle = css(inks.dim);
        context.lineWidth = 0.75;
        context.globalAlpha = lerp(0.8, 0.6, low) * shown;
        circle(context, x, CY, 7.4);
        context.stroke();
        context.lineWidth = 0.6;
        context.beginPath();
        for (let index = 0; index < 12; index += 1) {
            const angle = (index * TAU) / 12;
            const inner = index % 3 === 0 ? 5.5 : 6.2;
            context.moveTo(x + Math.cos(angle) * inner, CY + Math.sin(angle) * inner);
            context.lineTo(x + Math.cos(angle) * 7.1, CY + Math.sin(angle) * 7.1);
        }
        context.globalAlpha = lerp(0.5, 0.65, low) * shown;
        context.stroke();
        // 金弧像动力储存：低是一小段，中过半。
        if (low > 0.02) {
            const sweep = TAU * (0.2 * low + 0.38 * middle);
            context.lineCap = "round";
            context.lineWidth = 1.25;
            context.strokeStyle = css(lit);
            context.globalAlpha = low * shown;
            context.beginPath();
            context.arc(x, CY, 7.4, -Math.PI / 2, -Math.PI / 2 + sweep);
            context.stroke();
            context.lineCap = "butt";
            dot(x + Math.cos(sweep - Math.PI / 2) * 7.4, CY + Math.sin(sweep - Math.PI / 2) * 7.4, 1.25, inks.dark ? inks.hot : inks.gold, low * shown);
        }
        dot(x, CY, 1.35, power < 0.07 ? inks.dim : lead, (1 - ramp(low, 0.3, 0.8)) * shown);
        star(x, CY, 3.7 + 0.8 * middle, 4.1 + middle, 0.72, lead, ramp(low, 0.3, 0.9) * shown);
        // 中档在表圈外再起一圈细齿，慢慢转。
        if (middle > 0.02) {
            context.globalAlpha = 0.75 * middle * shown;
            context.strokeStyle = css(inks.gold);
            context.lineWidth = 0.6;
            context.beginPath();
            for (let index = 0; index < 36; index += 1) {
                const angle = (index * TAU) / 36 + time * 0.16;
                const outer = index % 6 === 0 ? 12.4 : 11.3;
                context.moveTo(x + Math.cos(angle) * 10.2, CY + Math.sin(angle) * 10.2);
                context.lineTo(x + Math.cos(angle) * outer, CY + Math.sin(angle) * outer);
            }
            context.stroke();
        }
    }

    /** 九股弧，档位越高开得越多；每股按亮度分成七条路径，弧的明暗才有纵深又不用逐段描。 */
    function strands(end: number, middle: number, high: number, very: number, peak: number, pop: number): void {
        const span = end - x0;
        if (span < 6 || middle < 0.01) return;
        const amplitude = (6 * middle + 3.8 * high + 1.8 * very + 1.8 * peak) * (1 + pop * 0.2);
        const steps = Math.max(10, Math.round(span / 2.8));
        const shape = (share: number): number => share ** 0.75 * Math.max(0, 1 - share) ** 0.5 * 1.75;
        const looks: readonly (readonly [Ink, number, number])[] = [
            [inks.gold, middle, 1],
            [inks.dark ? inks.hot : inks.ink, middle * 0.7, 0.7],
            [inks.gold, middle * 0.6 + high * 0.4, 0.8],
            [inks.red, high, 1],
            [inks.bright, ramp(high, 0.5, 1), 0.75],
            [inks.gold, very, 0.7],
            [inks.red, very, 0.8],
            [inks.bright, peak, 0.6],
            [inks.gold, peak, 0.6],
        ];
        /** 炸开之前，一段亮光沿轨道冲向星核。 */
        const surge = wave !== null && wave.age < 0.05 ? clamp(1 + wave.age / WAVE_DELAY, 0, 1) : -1;
        for (const [strand, [ink, shown, thin]] of looks.entries()) {
            if (shown < 0.01) continue;
            const phase = strand * 0.9 + (strand % 2) * Math.PI;
            const length = 58 + strand * 9;
            const buckets: number[][] = Array.from({length: 7}, () => []);
            const whole = new Path2D();
            let px = 0;
            let py = 0;
            for (let index = 0; index <= steps; index += 1) {
                const share = index / steps;
                const x = x0 + share * span;
                const angle = (x / length) * TAU - time * (2.2 + strand * 0.15) + phase;
                const y = CY + Math.sin(angle) * amplitude * shape(share) * (0.7 + 0.3 * Math.sin(strand * 2.3));
                if (index === 0) whole.moveTo(x, y);
                else {
                    whole.lineTo(x, y);
                    let bright = (0.25 + 0.75 * (0.5 + 0.5 * Math.cos(angle))) * (0.2 + 0.8 * share);
                    if (surge >= 0) bright += 1.1 * Math.exp(-(((share - surge) / 0.13) ** 2));
                    buckets[clamp(Math.floor(bright * 7), 0, 6)]!.push(px, py, x, y);
                }
                px = x;
                py = y;
            }
            context.strokeStyle = css(ink);
            if (high > 0.02 && strand < 5) {
                context.globalAlpha = shown * (inks.dark ? 0.1 : 0.05) * high;
                context.lineWidth = 4;
                context.stroke(whole);
            }
            for (const [step, list] of buckets.entries()) {
                if (list.length === 0) continue;
                context.beginPath();
                for (let index = 0; index < list.length; index += 4) {
                    if (index === 0 || list[index] !== list[index - 2]) context.moveTo(list[index]!, list[index + 1]!);
                    context.lineTo(list[index + 2]!, list[index + 3]!);
                }
                context.globalAlpha = Math.min(1, shown * (0.14 + 0.143 * step));
                context.lineWidth = (0.5 + 0.11 * step) * thin;
                context.stroke();
            }
        }
        // 被吸进星核的细屑，越近拖得越长。
        const motes = Math.round((34 * high + 18 * very + 20 * peak) * clamp(span / 200, 0.3, 1.1));
        for (let index = 0; index < motes; index += 1) {
            const run = (scatter(index) + time * (0.18 + scatter(index, 1) * 0.2 + 0.12 * charge)) % 1;
            const share = run * run * 0.96 + 0.03;
            const x = x0 + share * span;
            const y = CY + (scatter(index, 2) - 0.5) * 1.6 * amplitude * shape(share);
            const length = 0.5 + run * run * 7 * high;
            context.globalAlpha = Math.sin(run * Math.PI) ** 0.7 * (0.3 + 0.6 * run) * high * (inks.dark ? 0.75 : 0.8);
            context.strokeStyle = css(index % 6 === 0 ? inks.red : inks.dark ? inks.hot : inks.gold);
            context.lineWidth = 0.3 + scatter(index, 3) * 0.32;
            context.beginPath();
            context.moveTo(x - length, y + (y - CY) * 0.03 * length);
            context.lineTo(x, y);
            context.stroke();
        }
    }

    /** 星核：高是双层赤星之节，极高长出十字衍射和第一道环，最高再叠两道反向的细环。 */
    function core(x: number, high: number, very: number, peak: number, pop: number, lead: Ink): void {
        if (high < 0.01) return;
        glow(goldGlow, x, CY, 27 + 9 * very + 10 * peak, (inks.dark ? 0.32 : 0.42) * high + 0.05 * very + 0.03 * peak + pop * 0.28, 22 + 5 * peak);
        const puff = 1 + pop * 0.05;
        const rings: readonly RingLook[] = [
            {radius: 25 + 3 * peak, at: plane(0.36, -0.22), ink: lit, alpha: very * 0.9, width: 0.55, head: time * 0.9, tail: 1.5, tip: inks.hot},
            {radius: 35, at: plane(0.3, 0.2), ink: lit, alpha: peak * 0.8, width: 0.5, head: 2 - time * 0.7, tail: 1.3, tip: inks.hot},
            {radius: 43, at: plane(0.24, -0.06), ink: inks.red, alpha: peak * 0.75, width: 0.5, head: 4 + time * 0.55, tail: 1.1, tip: inks.red},
        ];
        for (const look of rings) ring(x, look, puff, false);
        rays(x, 48, 6.5, (index) => (2.5 + scatter(index) * 7 + (index % 4 === 0 ? 5 : 0) * (0.7 + 0.3 * Math.sin(time * 3 + index))) * high * (1 + 0.35 * very + 0.35 * peak) + pop * 7, time * 0.1, 0.26, lit, high * 0.75);
        const breathe = 1 + 0.05 * Math.sin(time * 1.5);
        cross(x, (26 * high + 34 * very + 56 * peak) * breathe + pop * 46, (11 * high + 7 * very + 5 * peak) * breathe + pop * 6, (inks.dark ? 0.8 : 1.05) + 0.25 * peak, high * (inks.dark ? 0.8 : 0.92), 0, (20 * high + 18 * very + 24 * peak) * breathe + pop * 14);
        const slant = 9 * high + 8 * very + 4 * peak;
        cross(x, slant, slant, 0.65, 0.4 * high + 0.4 * very, Math.PI / 4);
        knot(x, 8 + pop * 1.6, time * 0.5, 0.9, inks.gold, high, 0.26);
        knot(x, 15.4 + pop * 3, time * 0.38 + 0.3, 0.8, lit, very, 0.12);
        // 赤节盖在光上画：夜里若跟着叠加，会被星核的光冲成白的。
        context.globalCompositeOperation = "source-over";
        knot(x, 11.6 + pop * 2.4, -time * 0.7 + 0.6, 1.2, inks.red, high, 0.3);
        context.globalCompositeOperation = light;
        const radius = 5 + 0.7 * very + 0.8 * peak + pop * 1.6;
        star(x, CY, radius, radius * 1.08, radius * 0.19, lead, high);
        for (const look of rings) ring(x, look, puff, true);
    }

    function spawn(x: number, y: number, amount: number, speed: number, life: number): void {
        for (let index = 0; index < amount && sparks.length < 90; index += 1) {
            const angle = random() * TAU;
            const pace = speed * (0.3 + random() * 0.9);
            sparks.push({x, y, vx: Math.cos(angle) * pace, vy: Math.sin(angle) * pace * 0.42, age: 0, life: life * (0.5 + random() * 0.7), radius: (0.6 + random() * 1.1) * 0.6, red: random() < 0.22, star: random() < 0.3});
        }
    }

    return {
        rest(input) {
            position = clamp(Math.round(input.target), 0, count - 1);
            velocity = 0;
            own = input.own;
            charge = 0;
            wave = null;
            sparks = [];
            fronts = [];
        },
        advance(seconds, input: SkyInput) {
            own = input.own;
            // 临界阻尼的弹簧：拖动时紧跟指针，松手时滑进整档，不过头。
            const step = Math.min(seconds, 0.034);
            const pull = input.dragging ? 62 : 17;
            const before = position;
            const target = clamp(input.target, 0, count - 1);
            const offset = position - target;
            const drive = velocity + pull * offset;
            const decay = Math.exp(-pull * step);
            position = clamp(target + (offset + drive * step) * decay, 0, count - 1);
            velocity = (velocity - pull * drive * step) * decay;
            const there = Math.abs(position - target) < 0.0015 && Math.abs(velocity) < 0.02;
            if (there) {
                position = target;
                velocity = 0;
            }
            const power = grandeurAt(position);
            charge += ((input.dragging && power > 0.6 ? 1 : 0) - charge) * (1 - Math.exp(-step * 6));
            if (charge < 0.01) charge = 0;
            time += step * lerp(0.45, 1, ramp(power, 0.42, 1)) * (1 + 0.35 * ramp(power, 1, 1.5) + charge * 0.9 + after(4) * 1.6);
            if (wave !== null) {
                const early = wave.age <= 0;
                wave.age += seconds;
                if (early && wave.age > 0) spawn(wave.x, CY, 49, 225, 0.8);
                if (wave.age > 1.75) wave = null;
            }
            if (input.dragging && power > 0.5 && Math.abs(position - before) * column > 0.8) spawn(column * (before + 0.5), CY + (random() - 0.5) * 14, 1, 26, 0.6);
            const drag = Math.exp(-step * 2.6);
            for (const spark of sparks) {
                spark.age += step;
                spark.x += spark.vx * step;
                spark.y += spark.vy * step;
                spark.vx *= drag;
                spark.vy *= drag;
            }
            sparks = sparks.filter((spark) => spark.age < spark.life);
            return !there || wave !== null || sparks.length > 0;
        },
        position: () => position,
        land(index, celebrate) {
            if (celebrate) wave = {age: -WAVE_DELAY, x: column * (index + 0.5)};
        },
        draw() {
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.globalCompositeOperation = "source-over";
            context.clearRect(0, 0, context.canvas.width, context.canvas.height);
            context.setTransform(ratio, 0, 0, ratio, -edge * ratio, PAD.top * ratio);
            context.globalCompositeOperation = light;

            const x = column * (position + 0.5);
            const power = grandeurAt(position);
            const pop = Math.min(1.3, after(5.2));
            const low = ramp(power, 0, 0.14);
            const middle = ramp(power, 0.14, 0.42);
            const high = ramp(power, 0.46, 1);
            const very = ramp(power, 1, 1.3);
            const peak = ramp(power, 1.3, 1.5);
            const away = ramp(Math.abs(x - hx), 11, 20);
            /** 跟随默认是墨星（夜里象牙），自己改过是金星。 */
            const lead = own ? lit : inks.star;

            // 先画星河，才能单独把它往文字那边收淡。
            if (middle > 0.01) {
                const flow = time * 7;
                const open = 0.5 * middle + 0.26 * high + 0.14 * very + 0.1 * peak;
                const thick = 0.72 + 0.2 * high + 0.16 * peak;
                const {silk, dust, spark} = riverSheets();
                band(silk, open * (0.62 + 0.38 * high), flow, thick);
                band(dust, open * 0.55 * high, flow * 1.7 + 190, thick * 0.8, CY - 3);
                band(dust, Math.min(1, open * 1.25), flow, thick);
                for (const front of fronts) {
                    // 波前扫过的那一窄圈里，星尘换成亮的一版。
                    const outer = front.radius + 3;
                    const inner = Math.max(0.1, front.radius - 24);
                    context.save();
                    context.beginPath();
                    context.ellipse(front.x, CY, outer, outer * WAVE_SQUASH, WAVE_ROLL, 0, TAU);
                    context.ellipse(front.x, CY, inner, inner * WAVE_SQUASH, WAVE_ROLL, 0, TAU);
                    context.clip("evenodd");
                    band(spark, front.alpha * 0.9, flow, thick);
                    context.restore();
                }
                // 中档只照亮星的近旁，越往高开得越宽。
                if (high < 1) {
                    const reach = lerp(130, W, high);
                    const shoulder = lerp(0.72, 1, high);
                    keep(context.createLinearGradient(x - reach, 0, x + reach, 0), [[0, high], [0.25, shoulder], [0.5, 1], [0.75, shoulder], [1, high]]);
                }
                keep(context.createLinearGradient(0, 24, 0, 40 + 6 * peak), [[0, 1], [0.5, 0.42], [1, 0]], 24);
            }

            // 亮星：低档就有，静止；中档以上跟着河慢慢漂。
            for (const fixed of FIXED_STARS) {
                const shown = ramp(power, fixed.need - 0.08, fixed.need);
                if (shown < 0.01) continue;
                const sx = edge + (fixed.drift === 0 ? fixed.place * W : (fixed.place * W + time * fixed.drift) % W);
                const clear = ramp(Math.hypot(sx - x, fixed.y - CY), 11, 18) * ramp(Math.hypot(sx - hx, fixed.y - CY), 6, 11);
                let flash = 0;
                for (const front of fronts) flash = Math.max(flash, front.alpha * Math.exp(-(((Math.hypot(sx - front.x, (fixed.y - CY) / WAVE_SQUASH) - front.radius) / 13) ** 2)));
                const twinkle = 1 + 0.3 * middle * Math.sin(time * 1.6 + fixed.twinkle);
                const alpha = shown * clear * (0.62 + 0.3 * high + flash);
                const ink = fixed.gold || flash > 0.25 ? lit : inks.starSoft;
                const radius = fixed.radius * (1 - 0.12 * high) * (1 + flash * 0.7);
                if (fixed.gem) star(sx, fixed.y, radius * 3.4 * twinkle, radius * 4 * twinkle, radius * 0.42, ink, alpha);
                else dot(sx, fixed.y, radius * twinkle, ink, alpha);
            }

            dial(x, power, low, middle, high, away, lead);

            glow(redGlow, x, CY, 42 + 26 * very + 14 * peak, (0.24 * high + 0.14 * very + 0.12 * peak) * (1 + pop * 0.5), 26 + 6 * peak);
            const run = x - x0;
            if (run > 8 && high > 0.02) glow(goldGlow, x - run * 0.22, CY, run * 0.5, 0.2 * high + 0.1 * very + 0.08 * peak, 11 + 4 * peak);
            strands(x - lerp(9.5, 3, high), middle, high, very, peak, pop);
            // 默认档的空心星（自己改过才有）：先在光里擦出一小圈净地再落笔，弧流像是绕着它走。
            if (away > 0.01) {
                context.globalCompositeOperation = "destination-out";
                context.globalAlpha = away * 0.94 * middle;
                context.fillStyle = addStops(context.createRadialGradient(hx, CY, 4.5, hx, CY, 11), [[0, mask(1)], [1, mask(0)]]);
                context.fillRect(hx - 11, CY - 11, 22, 22);
                context.globalCompositeOperation = light;
                star(hx, CY, 5.4, 6, 1.15, inks.gold, away, true);
                dot(hx, CY, 0.7, inks.gold, away);
            }

            core(x, high, very, peak, pop, lead);
            fronts = drawWave();
            for (const spark of sparks) {
                const left = 1 - spark.age / spark.life;
                const ink = spark.red ? inks.red : lit;
                if (spark.star) star(spark.x, spark.y, spark.radius * 3.2 * left, spark.radius * 3.2 * left, spark.radius * 0.35, ink, left);
                else dot(spark.x, spark.y, spark.radius * (0.5 + 0.5 * left), ink, left);
            }

            // 漫进列表的那一段往上渐隐，不出现硬边。
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.globalCompositeOperation = "destination-out";
            context.globalAlpha = 1;
            context.fillStyle = addStops(context.createLinearGradient(0, 0, 0, 52), [[0, mask(1)], [0.3, mask(0.8)], [1, mask(0)]]);
            context.fillRect(0, 0, W, 52);
            context.globalCompositeOperation = "source-over";
        },
    };
}
