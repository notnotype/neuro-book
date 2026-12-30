/**
 * 思考星空漫出底部的那一层：垫在整张浮层的字下面，和滑杆背后的仪器（三套场景）共用一个时钟、同一颗主星。
 *
 * 逐级递进：关与低什么都不画；中只有主星上方一抹微光；高的边上有几枚细星；极高起星尘沿四缘慢慢走；最高档全开，落位时一道发丝光波从
 * 主星荡过整张浮层。缺省华丽的都收在滑杆底座与窄窄的四缘，列表的字底下最后统一再擦淡一遍（`paintHush`），三套画都不用各自躲字；
 * 用户打开“华丽漫溢”（`lush`）时星云漫过整张浮层、不擦淡。两种只差 `SPREADS` 里的数，何时画、何时停都一样。
 */

import {TAU, clamp, css, lerp, mask, mix, mod, ramp, seeded, tiledNoise} from "./math";
import type {Ink} from "./math";
import type {SkyScene} from "./clock";
import {readSkyInks} from "./palette";
import type {SkyInks} from "./palette";
import {addStops, circle, keptSheet, levelCurve, sheet} from "./surface";
import type {Context, SkyLayout} from "./surface";
import type {ComposerThinkingStyle} from "../../../types";

type Name = "paper" | "gold" | "light" | "dust" | "deep" | "silk" | "warm" | "accent";
type Inks = SkyInks<Name>;
const TOKENS: Readonly<Record<ComposerThinkingStyle, Readonly<Record<Name, string>>>> = {
    armillary: {paper: "--sky-paper", gold: "--sky-armillary-gold", light: "--sky-armillary-hot", dust: "--sky-armillary-ink", deep: "--sky-armillary-nebula-4", silk: "--sky-armillary-nebula-1", warm: "--sky-armillary-nebula-3", accent: "--sky-armillary-red"},
    "star-river": {paper: "--sky-paper", gold: "--sky-river-gold", light: "--sky-river-bright", dust: "--sky-river-dust", deep: "--sky-river-silk-2", silk: "--sky-river-silk-1", warm: "--sky-river-silk-3", accent: "--sky-river-red"},
    eclipse: {paper: "--sky-paper", gold: "--sky-eclipse-gold", light: "--sky-eclipse-glint", dust: "--sky-eclipse-dust", deep: "--sky-eclipse-ember", silk: "--sky-eclipse-aura", warm: "--sky-eclipse-corona-inner", accent: "--sky-eclipse-red"},
};

/** 画面由档名决定：每样东西写明从第几级长出来。关与低都是 0，整层不画。 */
const STAGE = {off: 0, minimal: 0, low: 0, medium: 2, high: 3, xhigh: 4, max: 5} as const;

/** 浮层的尺寸，与控件左上角在浮层里的位置。 */
export type AuraLayout = SkyLayout & {readonly panelWidth: number; readonly panelHeight: number; readonly left: number; readonly top: number; readonly corner: number};

/** 滑轨在控件里的高度：三套仪器差不到一像素。 */
const RAIL = 15;
const WAVE_LIFE = 2.1;
/** 星轨聚能的能量先沿轨道冲过来再炸开，光波跟着晚。 */
const WAVE_DELAY: Readonly<Record<ComposerThinkingStyle, number>> = {armillary: 0, "star-river": 0.24, eclipse: 0.05};

/** 漫出多少：`side` 是两侧星云的宽，`rise` 是贴底那张的高，`base` 是中间的底。 */
type Spread = {readonly base: number; readonly side: number; readonly rise: number; readonly lift: number; readonly horizon: number; readonly dust: readonly [number, number, number]; readonly motes: readonly [number, number]; readonly quiet: number; readonly hush: boolean};
const TIDY: Spread = {base: 0.06, side: 26, rise: 44, lift: 10, horizon: 18, dust: [14, 12, 8], motes: [50, 84], quiet: 18, hush: true};
const LUSH: Spread = {base: 0.16, side: 52, rise: 92, lift: 22, horizon: 52, dust: [18, 46, 30], motes: [70, 120], quiet: 38, hush: false};

type Star = {readonly x: number; readonly y: number; readonly radius: number; readonly need: number; readonly phase: number; readonly four: boolean; readonly gold: boolean};
type Mote = {readonly at: number; readonly inset: number; readonly radius: number; readonly pace: number; readonly phase: number; readonly need: number};
type Wave = {readonly radius: number; readonly alpha: number; readonly squash: number};

/** 星云：低的一张只贴着底部往上化开；高的一张沿两侧与顶边漫上去，中间让给字。低分辨率画，放大后正好是柔的。 */
function paintVeil(inks: Inks, width: number, height: number, rail: number, tall: boolean, spread: Spread): HTMLCanvasElement {
    const scale = 1 / 3;
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    return sheet(w, h, (context) => {
        const image = context.createImageData(w, h);
        const noise = tiledNoise(seeded(tall ? 211 : 97));
        for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
                const px = x / scale;
                const py = y / scale;
                const nx = px / 74;
                const ny = py / 58;
                const warp = noise(nx, ny + 9, 64, 3) - 0.5;
                const body = noise(nx + warp * 1.5, ny + warp * 1.9, 64, 5);
                const up = rail - py;
                let share: number;
                if (tall) {
                    const side = Math.min(px, width - px) + warp * 34;
                    share = clamp(spread.base + (1 - spread.base) * Math.exp(-((Math.max(0, side) / spread.side) ** 2)) + 0.12 * Math.exp(-((py / 46) ** 2)), 0, 1) * ramp(up, -34, 40);
                } else share = Math.exp(-((Math.max(0, up + warp * 60) / spread.rise) ** 1.7)) * ramp(up, -44, 6);
                // 山脊噪声拧出细丝：只有团块的话，亮底上看着像水渍。
                const thread = (1 - Math.abs(noise(nx * 1.7 + warp * 2.6, ny * 2.1 + 17, 64, 3) * 2 - 1)) ** 5;
                const density = share * (inks.dark ? 0.72 * ramp(body, 0.32, 0.8) + 0.4 * thread * ramp(body, 0.28, 0.6) : 0.5 * ramp(body, 0.24, 0.9) + 0.3 * thread * ramp(body, 0.3, 0.66));
                const hue = noise(nx + 3, ny + 31, 64, 2);
                const ink = hue > 0.54 ? mix(inks.silk, inks.warm, ramp(hue, 0.54, 0.76) * 0.7) : mix(inks.silk, inks.deep, ramp(0.46 - hue, 0, 0.2) * (inks.dark ? 0.6 : 0));
                const offset = (y * w + x) * 4;
                for (const channel of [0, 1, 2] as const) image.data[offset + channel] = ink[channel];
                image.data[offset + 3] = 255 * clamp(density, 0, 1);
            }
        }
        context.putImageData(image, 0, 0);
    });
}

/** 列表的下沿离控件顶边多远：浮层底舱的上内边距。 */
const FOOT_PAD = 12;
/** 擦淡列表底下那一片的蒙版：两侧各留一条窄边，底部在滑杆底座上方化开。 */
function paintHush(width: number, height: number, floor: number): HTMLCanvasElement {
    return sheet(width, height, (context) => {
        context.fillStyle = addStops(context.createLinearGradient(0, 0, width, 0), [[4 / width, mask(0)], [14 / width, mask(1)], [1 - 14 / width, mask(1)], [1 - 4 / width, mask(0)]]);
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = "destination-in";
        context.fillStyle = addStops(context.createLinearGradient(0, 0, 0, height), [[0, mask(0)], [4 / height, mask(1)], [floor / height, mask(1)], [(floor + 16) / height, mask(0)]]);
        context.fillRect(0, 0, width, height);
    });
}

/** 四芒星：腰细，尖端自己收得住。 */
function star4(context: Context, x: number, y: number, radius: number): void {
    const w = radius * 0.16;
    context.moveTo(x, y - radius * 1.15);
    context.quadraticCurveTo(x + w, y - w, x + radius, y);
    context.quadraticCurveTo(x + w, y + w, x, y + radius * 1.15);
    context.quadraticCurveTo(x - w, y + w, x - radius, y);
    context.quadraticCurveTo(x - w, y - w, x, y - radius * 1.15);
}

/** 亮星只落在四缘和底部上方的空处：左右各让出一条窄边，行里的字碰不到。 */
function strewStars(width: number, rail: number, spread: Spread): Star[] {
    const random = seeded(5209);
    const stars: Star[] = [];
    const put = (count: number, need: number, small: number, large: number, place: () => readonly [number, number], four: boolean): void => {
        for (let placed = 0, tries = 0; placed < count && tries < 900; tries += 1) {
            const [x, y] = place();
            const gap = four ? 30 : 9;
            if (stars.some((star) => Math.hypot(star.x - x, star.y - y) < (star.four || four ? gap : 7))) continue;
            stars.push({x, y, need, radius: lerp(small, large, random() ** 1.5), phase: random() * TAU, four, gold: random() > 0.35});
            placed += 1;
        }
    };
    const margin = (from: number, to: number) => (): readonly [number, number] => [random() < 0.5 ? lerp(3.5, 9, random()) : width - lerp(3.5, 9, random()), lerp(from, to, random())];
    const horizon = (rise: number) => (): readonly [number, number] => [lerp(10, width - 10, random()), rail - spread.lift - random() * rise];
    const anywhere = (): readonly [number, number] => [lerp(6, width - 6, random()), lerp(8, rail - 40, random())];
    put(4, 2, 0.45, 0.7, horizon(10), false);
    put(5, 3, 2.4, 3.6, horizon(12), true);
    put(4, 3, 1.9, 2.8, margin(rail * 0.45, rail - 40), true);
    put(spread.dust[0], 3, 0.4, 0.8, horizon(spread.horizon), false);
    put(8, 4, 2, 3.4, margin(56, rail - 40), true);
    put(spread.dust[1], 4, 0.35, 0.7, anywhere, false);
    put(4, 5, 2.6, 4, margin(50, rail - 40), true);
    put(spread.dust[2], 5, 0.35, 0.75, anywhere, false);
    return stars;
}

/** 沿浮层四缘走一圈的路：给出走了多少（0 到 1）与离边多远，交回坐标。 */
function rimPath(width: number, height: number): {readonly length: number; at(share: number, inset: number): readonly [number, number]} {
    const length = 2 * (width + height);
    return {
        length,
        at(share, inset) {
            const w = width - inset * 2;
            const h = height - inset * 2;
            // 转角处按椭圆角走，粒子不拐直角弯。
            const angle = share * TAU;
            const co = Math.cos(angle);
            const si = Math.sin(angle);
            const power = 0.24;
            return [width / 2 + (w / 2) * Math.sign(co) * Math.abs(co) ** power, height / 2 + (h / 2) * Math.sign(si) * Math.abs(si) ** power];
        },
    };
}

export type SkyAura = {
    rest(position: number): void;
    /** 还没跟上主星、或光波还在走时返回 true。 */
    advance(seconds: number, position: number): boolean;
    land(index: number): void;
    draw(): void;
};

export function createAura(context: Context, host: Element, layout: AuraLayout, style: ComposerThinkingStyle, lush = false): SkyAura {
    const spread = lush ? LUSH : TIDY;
    const {panelWidth: W, panelHeight: H, ratio} = layout;
    const inks = readSkyInks(host, TOKENS[style]);
    const Y = layout.top + RAIL;
    const stage = levelCurve(layout.levels, STAGE);
    const xAt = (place: number): number => layout.left + layout.start + layout.column * place;
    const key = `${style} ${String(W)} ${String(H)} ${String(Y)} ${JSON.stringify(inks)}`;
    const veil = (tall: boolean): HTMLCanvasElement => keptSheet(`aura ${String(tall)} ${String(lush)} ${key}`, () => paintVeil(inks, W, H, Y, tall, spread));
    const hush = !spread.hush ? null : keptSheet(`hush ${String(W)} ${String(H)} ${String(Y)}`, () => paintHush(W, H, layout.top - FOOT_PAD));
    const stars = strewStars(W, Y, spread);
    const rim = rimPath(W, H);
    const random = seeded(887);
    const motes = Array.from({length: spread.motes[1]}, (_, index): Mote => ({at: random(), inset: 3 + (random() + random()) * 8, radius: 0.32 + random() ** 3 * 0.75, pace: 0.7 + random() * 0.6, phase: random() * TAU, need: index < spread.motes[0] ? 4 : 5}));
    const light: GlobalCompositeOperation = inks.dark ? "lighter" : "source-over";
    /** 亮色靠颜料，暗色靠光：同一笔在两边要的浓淡不同。 */
    const tone = (onLight: number, onDark: number): number => (inks.dark ? onDark : onLight);

    /** 会走动的亮星经过字底下时自己隐去：只在两侧窄边与底部上方的空处亮。 */
    const quiet = (x: number, y: number): number => Math.max(ramp(Math.abs(x - W / 2), W / 2 - 18, W / 2 - 10), ramp(y, Y - spread.quiet - 8, Y - spread.quiet));

    let position = 0;
    let time = 3.1;
    let wave: {age: number; readonly x: number} | null = null;

    function waveNow(): Wave | null {
        if (wave === null || wave.age <= 0) return null;
        const life = clamp(wave.age / WAVE_LIFE, 0, 1);
        const out = 1 - (1 - life) ** 2.1;
        return {radius: lerp(14, Math.hypot(W, Y) * 1.02, out), alpha: ramp(life, 0, 0.08) * (1 - life) ** 1.25, squash: lerp(0.34, 0.96, ramp(out, 0, 0.6))};
    }

    /** 从主星往上渐淡的笔色；滑轨以下不画，档名那一行始终干净。 */
    function rising(ink: Ink, alpha: number, reach: number): CanvasGradient {
        return addStops(context.createLinearGradient(0, Y + 5, 0, Y - reach), [[0, css(ink, 0)], [Math.min(0.2, 22 / reach), css(ink, alpha)], [0.55, css(ink, alpha * 0.62)], [1, css(ink, alpha * 0.16)]]);
    }

    /** 星渊天仪：一重重立起来的天球大圈，带度分刻；每圈有一粒星沿着它走。 */
    function armillary(x: number, grown: (step: number) => number): void {
        const hoops = [[74, 0.56, -0.2, 3, 0.05], [138, 0.66, -0.3, 4, -0.034], [222, 0.74, -0.16, 4, 0.024], [326, 0.86, -0.3, 5, -0.018]] as const;
        for (const [radius, squash, roll, need, speed] of hoops) {
            const alpha = grown(need) * tone(0.34, 0.34);
            if (alpha < 0.01) continue;
            context.strokeStyle = rising(inks.gold, alpha, radius);
            context.lineWidth = 0.75;
            context.beginPath();
            context.ellipse(x, Y, radius, radius * squash, roll, 0, TAU);
            context.stroke();
            context.lineWidth = 0.5;
            context.beginPath();
            context.ellipse(x, Y, radius - 4.5, (radius - 4.5) * squash, roll, 0, TAU);
            context.stroke();
            const co = Math.cos(roll);
            const si = Math.sin(roll);
            const at = (angle: number, r: number): readonly [number, number] => {
                const dx = Math.cos(angle) * r;
                const dy = Math.sin(angle) * r * squash;
                return [x + dx * co - dy * si, Y + dx * si + dy * co];
            };
            const count = Math.round(radius / 1.6);
            context.lineWidth = 0.6;
            context.beginPath();
            for (let index = 0; index < count; index += 1) {
                const angle = (index / count) * TAU + time * speed;
                const [ax, ay] = at(angle, radius);
                if (ay > Y - 8) continue;
                const [bx, by] = at(angle, radius - (index % 6 === 0 ? 4.5 : 2.2));
                context.moveTo(ax, ay);
                context.lineTo(bx, by);
            }
            context.stroke();
            const [sx, sy] = at(-Math.PI / 2 + Math.sin(time * speed * 2 + need) * 1.1, radius);
            if (sy < Y - 10) {
                context.fillStyle = css(inks.light, grown(need) * quiet(sx, sy) * tone(0.85, 0.9));
                context.beginPath();
                star4(context, sx, sy, 2.6);
                context.fill();
            }
        }
        // 子午圈：竖着的一道细椭圆，把几重横圈串成一个球。
        const meridian = grown(4) * tone(0.22, 0.24);
        if (meridian < 0.01) return;
        context.strokeStyle = rising(inks.gold, meridian, 260);
        context.lineWidth = 0.6;
        for (const turn of [0.34, -0.5]) {
            context.beginPath();
            context.ellipse(x, Y, 232 * Math.abs(Math.sin(turn + time * 0.02)), 246, 0.18, 0, TAU);
            context.stroke();
        }
    }

    /** 星轨聚能：弧流从星核分成两股，贴着两侧往上流，光在丝线上一段一段地走。 */
    function river(x: number, grown: (step: number) => number): void {
        for (let index = 0; index < 12; index += 1) {
            const side = index % 2 === 0 ? -1 : 1;
            const order = Math.floor(index / 2);
            const need = order < 2 ? 3 : order < 5 ? 4 : 5;
            const alpha = grown(need) * (1 - order * 0.09);
            if (alpha < 0.01) continue;
            const edge = side < 0 ? 2.5 + order * 2.6 : W - 2.5 - order * 2.6;
            const reach = need === 3 ? Y * 0.5 : Y - 6 - order * 9;
            const line = new Path2D();
            for (let step = 0; step <= 64; step += 1) {
                const t = step / 64;
                const sway = Math.sin(t * 7 + order * 1.1 - time * 0.55) * (1.6 + order * 0.5) * ramp(t, 0.05, 0.4);
                const px = lerp(x, edge, 1 - (1 - t) ** (6.4 - order * 0.15)) + sway;
                // 先贴着滑轨走，离开最后一行字的下沿之前已经到了边上，再立起来往上。
                const py = Y - 3 - order * 2.2 * ramp(t, 0, 0.3) - reach * t ** (3 + order * 0.08);
                if (step === 0) line.moveTo(px, py);
                else line.lineTo(px, py);
            }
            const ink = order === 2 ? inks.accent : order % 2 === 0 ? inks.gold : inks.light;
            context.strokeStyle = rising(ink, alpha * tone(0.36, 0.34), reach + 20);
            context.lineWidth = 0.7;
            context.stroke(line);
            context.strokeStyle = rising(inks.light, alpha * tone(0.95, 0.9), reach + 60);
            context.lineWidth = 1;
            context.lineCap = "round";
            context.setLineDash([16, 210 + order * 26]);
            context.lineDashOffset = -time * (26 + order * 3) - order * 71 - index * 40;
            context.stroke(line);
            context.setLineDash([]);
            context.lineCap = "butt";
        }
    }

    /** 日冕望渊：日食时天上的晕圈，正圆、极细；主星身边一蓬日冕的细丝。 */
    function eclipse(x: number, grown: (step: number) => number): void {
        // 近处一蓬细丝，两极短、赤道长，停在最后一行字之前。
        const near = grown(3);
        if (near > 0.01) {
            const reach = 46 + 14 * grown(4) + 18 * grown(5);
            context.strokeStyle = addStops(context.createRadialGradient(x, Y, 14, x, Y, reach * 1.9), [[0, css(inks.gold, 0)], [0.1, css(inks.gold, tone(0.5, 0.5) * near)], [0.5, css(inks.warm, tone(0.22, 0.26) * near)], [1, css(inks.warm, 0)]]);
            context.lineWidth = 0.55;
            context.beginPath();
            const count = 84;
            for (let index = 0; index < count; index += 1) {
                const angle = -Math.PI * ((index + 0.5) / count) + Math.sin(index * 7.7) * 0.03 + Math.sin(time * 0.16 + index * 1.7) * 0.01;
                const co = Math.cos(angle);
                const length = reach * (0.45 + 0.35 * Math.abs(Math.sin(index * 2.63)) + co * co * co * co * 1.1);
                const bend = co * 5;
                context.moveTo(x + co * 16, Y + Math.sin(angle) * 16);
                context.quadraticCurveTo(x + co * length * 0.6, Y + Math.sin(angle) * length * 0.6 - Math.abs(bend), x + co * length, Y + Math.sin(angle) * length);
            }
            context.stroke();
        }
        for (const [index, [radius, need]] of ([[62, 3], [112, 4], [206, 4], [324, 5]] as const).entries()) {
            const alpha = grown(need);
            if (alpha < 0.01) continue;
            context.strokeStyle = rising(index === 1 ? inks.accent : inks.gold, alpha * tone(0.38, 0.36), radius);
            context.lineWidth = 0.75;
            context.beginPath();
            context.arc(x, Y, radius, -Math.PI, 0);
            context.stroke();
            // 幻日：晕圈上两粒对着的亮点，缓缓摆动。
            for (const side of [-1, 1]) {
                const angle = -Math.PI / 2 + side * (0.72 + 0.1 * Math.sin(time * 0.3 + index));
                const sx = x + Math.cos(angle) * radius;
                const sy = Y + Math.sin(angle) * radius;
                context.fillStyle = css(inks.light, alpha * quiet(sx, sy) * tone(0.8, 0.85));
                context.beginPath();
                star4(context, sx, sy, 2.3);
                context.fill();
            }
        }
    }
    const figure = {armillary, "star-river": river, eclipse}[style];

    /** 边框内侧的一线光：最亮处总在离主星最近的边上，极高起另有一段绕着四缘走。 */
    function drawRim(x: number, high: number, very: number, spark: number): void {
        if (high < 0.01) return;
        const round = (inset: number): void => {
            context.beginPath();
            context.roundRect(inset, inset, W - inset * 2, H - inset * 2, Math.max(0, layout.corner - inset));
        };
        const near = addStops(context.createRadialGradient(x, H, 10, x, H, lerp(230, H * 1.05, very)), [[0, css(inks.gold, tone(0.6, 0.6) * high)], [0.5, css(inks.gold, tone(0.2, 0.2) * high)], [1, css(inks.gold, 0)]]);
        context.strokeStyle = near;
        context.lineWidth = 1;
        round(0.5);
        context.stroke();
        if (very < 0.01) return;
        const turn = mod(time * 0.11, 1) * TAU;
        const running = addStops(context.createConicGradient(turn, W / 2, H / 2), [[0, css(inks.light, 0)], [0.74, css(inks.light, 0)], [0.97, css(inks.light, tone(0.95, 0.85) * very)], [0.985, css(inks.light, tone(0.95, 0.85) * very)], [1, css(inks.light, 0)]]);
        context.strokeStyle = running;
        context.lineWidth = 1.2 + spark;
        round(0.6);
        context.stroke();
    }

    /** 发丝光波：贴着天仪时是扁的，越往上越立起来，最后像一道穹顶掠过去。 */
    function drawWave(x: number, now: Wave): void {
        const line = (radius: number, width: number, ink: Ink, alpha: number): void => {
            if (radius < 12 || alpha < 0.004) return;
            context.strokeStyle = rising(ink, alpha, Math.max(60, radius * now.squash));
            context.lineWidth = width;
            context.beginPath();
            context.ellipse(x, Y, radius, radius * now.squash, -0.08 * (1 - now.squash), 0, TAU);
            context.stroke();
        };
        line(now.radius - 6, 26, inks.light, now.alpha * tone(0.05, 0.05));
        line(now.radius - 3, 9, inks.light, now.alpha * tone(0.09, 0.08));
        for (let index = 6; index >= 0; index -= 1) {
            const back = index * lerp(1.8, 5.5, now.radius / 500) + index * index * 0.25;
            line(now.radius - back, index === 0 ? 1.1 : 0.55, index === 3 ? inks.accent : index % 2 === 0 ? inks.light : inks.gold, now.alpha * (index === 0 ? 1 : 0.62 * Math.exp(-index / 3)));
        }
    }

    return {
        rest(next) {
            position = next;
            wave = null;
        },
        advance(seconds, next) {
            position += (next - position) * (1 - Math.exp(-seconds / 0.14));
            if (Math.abs(next - position) < 0.004) position = next;
            time += seconds;
            if (wave !== null) {
                wave.age += seconds;
                // 中途退到低档：光波跟着收，不留在素净的纸面上。
                if (wave.age >= WAVE_LIFE || stage.at(next) < 2) wave = null;
            }
            return position !== next || wave !== null;
        },
        land(index) {
            wave = {age: -WAVE_DELAY[style], x: xAt(index)};
        },
        draw() {
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.globalCompositeOperation = "source-over";
            context.globalAlpha = 1;
            context.clearRect(0, 0, context.canvas.width, context.canvas.height);
            const level = stage.at(position);
            if (level < 0.02) return;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            const x = xAt(position);
            const grown = (step: number): number => ramp(level, step - 1, step);
            const front = waveNow();
            const spark = front?.alpha ?? 0;
            const breathe = 1 + 0.06 * Math.sin((time * TAU) / 6.5);
            const middle = ramp(level, 0.6, 2);

            // 星云：左右轻轻摆，贴图两边各多出一截，摆动时不露边。
            context.globalCompositeOperation = light;
            const sway = Math.sin(time * 0.13) * 7;
            const cloud = (tall: boolean, alpha: number, shift: number): void => {
                if (alpha < 0.004) return;
                context.globalAlpha = Math.min(1, alpha);
                context.drawImage(veil(tall), shift - 10, 0, W + 20, H);
                context.globalAlpha = 1;
            };
            cloud(false, (0.1 * middle + tone(0.17, 0.13) * grown(3) + tone(0.03, 0.06) * grown(4) + tone(0.02, 0.05) * grown(5)) * breathe, sway);
            cloud(true, (tone(0.05, 0.05) * grown(3) + tone(0.13, 0.13) * grown(4) + tone(0.05, 0.07) * grown(5)) * breathe, -sway);

            // 主星上方的暖光，向上化进纸里。
            const reach = 60 + 40 * grown(3) + 40 * grown(4) + 60 * grown(5);
            const warmth = tone(0.1, 0.09) * middle + tone(0.07, 0.06) * grown(3) + 0.03 * grown(5) + 0.1 * spark;
            context.save();
            context.translate(x, Y);
            context.scale(1.5, 1);
            context.fillStyle = addStops(context.createRadialGradient(0, 0, 0, 0, 0, reach), [[0, css(inks.light, warmth)], [0.35, css(inks.light, warmth * 0.5)], [0.7, css(inks.light, warmth * 0.12)], [1, css(inks.light, 0)]]);
            context.fillRect(-reach, -reach, reach * 2, reach * 2);
            context.restore();

            figure(x, grown);

            // 星：离光波近的跟着亮一下。
            for (const star of stars) {
                const shown = ramp(level, star.need - 0.8, star.need);
                if (shown < 0.02) continue;
                let lit = 0;
                if (front !== null) lit = front.alpha * Math.exp(-(((Math.hypot(star.x - x, (star.y - Y) / front.squash) - front.radius) / 26) ** 2));
                const twinkle = 0.78 + 0.22 * Math.sin(time * 0.9 + star.phase);
                context.fillStyle = css(star.gold ? inks.light : inks.dust, shown * (star.four ? tone(0.88, 0.9) : tone(0.42, 0.5)) * twinkle + lit);
                context.beginPath();
                if (star.four) star4(context, star.x, star.y, star.radius * (0.85 + 0.25 * twinkle + lit * 0.8));
                else circle(context, star.x, star.y, star.radius * (1 + lit));
                context.fill();
            }

            // 沿四缘走的微尘。
            if (grown(4) > 0.01) {
                for (const mote of motes) {
                    const shown = grown(mote.need);
                    if (shown < 0.02) continue;
                    const [mx, my] = rim.at(mod(mote.at + (time * mote.pace * 7) / rim.length, 1), mote.inset + Math.sin(time * 0.5 + mote.phase) * 1.6);
                    context.fillStyle = css(mote.radius > 0.7 ? inks.light : inks.gold, shown * tone(0.72, 0.75) * (0.55 + 0.45 * Math.sin(time * 1.1 + mote.phase)));
                    circle(context, mx, my, mote.radius);
                    context.fill();
                }
            }
            // 列表底下擦淡；光波荡过的那两秒放开一点，过去就收回来。
            if (hush !== null) {
                context.globalCompositeOperation = "destination-out";
                context.globalAlpha = 0.88 - 0.4 * spark;
                context.drawImage(hush, 0, 0, W, H);
                context.globalAlpha = 1;
                context.globalCompositeOperation = light;
            }
            drawRim(x, grown(3), grown(4), spark);
            if (front !== null && wave !== null) drawWave(wave.x, front);

            // 档名那一带：把底下的光收淡，字先看清。
            context.globalCompositeOperation = "destination-out";
            context.fillStyle = addStops(context.createLinearGradient(0, Y + 4, 0, H), [[0, mask(0)], [0.25, mask(0.6)], [0.62, mask(0.6)], [1, mask(0)]]);
            context.fillRect(2, Y + 4, W - 4, H - Y - 5);
            context.globalCompositeOperation = "source-over";
        },
    };
}

/** 把整层气场接在一套仪器后面：时钟只认识一个场景，何时动、何时停、何时发光波都只有一份。 */
export function withAura(scene: SkyScene, aura: SkyAura): SkyScene {
    return {
        rest(input) {
            scene.rest(input);
            aura.rest(scene.position());
        },
        advance(seconds, input) {
            const moving = scene.advance(seconds, input);
            return aura.advance(seconds, scene.position()) || moving;
        },
        position: () => scene.position(),
        land(index, wave) {
            scene.land(index, wave);
            if (wave) aura.land(index);
        },
        draw(seconds) {
            scene.draw(seconds);
            aura.draw();
        },
    };
}
