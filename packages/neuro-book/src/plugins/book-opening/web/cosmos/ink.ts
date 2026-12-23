/**
 * 星海的二维那一层：星云、浑仪刻度、题材星、星核、规矩的轨道与人物之间的弧，都画在三维层上面。没有三维层时星尘与星球也由这里画，
 * 四幕照样完整。只画图，不写字：名字、标签与按钮都是页面元素，读屏与键盘用得到，也不会糊。
 */

import {BIOMES} from "../seeds/genres";
import {BIOME_INK, DAY, NIGHT} from "./palette";
import type {Ink} from "./palette";
import {bondCurve, focal, mix, NARROW, project} from "./scene";
import type {Camera, CosmosScene, Point} from "./scene";
import {seededRandom} from "./webgl";

type Ctx = CanvasRenderingContext2D;

const FULL = Math.PI * 2;
const clear = "rgba(0, 0, 0, 0)";
const rgba = (color: readonly [number, number, number], alpha: number): string => `rgba(${String(color[0])}, ${String(color[1])}, ${String(color[2])}, ${alpha.toFixed(3)})`;

/** 一颗四芒星：白天是带尖角的墨点，夜里是带光晕的亮点。 */
function glyph(ctx: Ctx, x: number, y: number, size: number, color: string, core: string, alpha: number, dark: boolean): void {
    if (size <= 0.05 || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    const reach = size * (dark ? 3.8 : 2.7);
    const halo = ctx.createRadialGradient(x, y, 0, x, y, reach);
    if (dark) {
        halo.addColorStop(0, core);
        halo.addColorStop(0.24, color);
        halo.addColorStop(0.62, clear);
    } else {
        halo.addColorStop(0, "rgba(255, 251, 240, 0.92)");
        halo.addColorStop(0.38, "rgba(202, 152, 74, 0.25)");
        halo.addColorStop(1, "rgba(202, 152, 74, 0)");
    }
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, reach, 0, FULL);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (!dark) {
        const arm = size * 1.62;
        const waist = size * 0.1;
        ctx.beginPath();
        ctx.moveTo(x, y - arm);
        ctx.quadraticCurveTo(x + waist, y - waist, x + arm, y);
        ctx.quadraticCurveTo(x + waist, y + waist, x, y + arm);
        ctx.quadraticCurveTo(x - waist, y + waist, x - arm, y);
        ctx.quadraticCurveTo(x - waist, y - waist, x, y - arm);
        ctx.fill();
    }
    ctx.globalAlpha = alpha * (dark ? 0.84 : 0.58);
    ctx.lineWidth = 0.9;
    const spike = size * (dark ? 2.6 : 2.3);
    ctx.beginPath();
    ctx.moveTo(x - spike, y);
    ctx.lineTo(x + spike, y);
    ctx.moveTo(x, y - spike);
    ctx.lineTo(x, y + spike);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.4, size * 0.42), 0, FULL);
    ctx.fill();
    ctx.restore();
}

interface Mote {
    readonly x: number;
    readonly y: number;
    readonly depth: number;
    readonly size: number;
    readonly angle: number;
    readonly radius: number;
    /** 会聚成星核的那一部分。 */
    readonly core: boolean;
    readonly warm: boolean;
}

function motes(): Mote[] {
    const random = seededRandom(7);
    return Array.from({length: 900}, () => {
        const band = random() < 0.6;
        const x = (random() - 0.5) * 2000;
        const y = band ? -x * 0.34 + Math.sin(x * 0.0035) * 142 + (random() + random() - 1) * 170 : (random() - 0.5) * 1300;
        return {x, y, depth: 0.25 + random() * 0.75, size: 0.5 + random() * 1.1, angle: random() * FULL, radius: random() ** 0.68, core: random() < 0.34, warm: random() > 0.5};
    });
}

export interface InkLayer {
    /** `solid` 为真时三维层不在，星尘与星球也由这里画。 */
    draw(camera: Camera, scene: CosmosScene, view: {readonly width: number; readonly height: number; readonly ratio: number; readonly solid: boolean; readonly born: ReadonlyMap<string, number>}): void;
}

export function createInkLayer(canvas: HTMLCanvasElement): InkLayer | null {
    const context = canvas.getContext("2d");
    if (context === null) return null;
    const ctx = context;
    const dust = motes();
    const ringDust = Array.from({length: 420}, (_, index) => ({radius: 1.28 + ((index * 0.618) % 1) * 0.66, angle: (index * 2.399) % FULL, size: 0.5 + (index % 5) * 0.16}));

    let width = 0;
    let height = 0;

    function nebula(camera: Camera, dark: boolean): void {
        ctx.save();
        ctx.translate(width / 2 - camera.x * 0.12 * camera.zoom, height / 2 - camera.y * 0.12 * camera.zoom - camera.horizon * 80);
        ctx.rotate(-0.32);
        const clouds = [
            {x: -0.24, y: 26, w: 0.48, h: 0.25, color: dark ? "rgba(136, 118, 134, 0.1)" : "rgba(196, 154, 84, 0.11)"},
            {x: 0, y: -8, w: 0.56, h: 0.28, color: dark ? "rgba(194, 152, 92, 0.1)" : "rgba(186, 144, 78, 0.12)"},
            {x: 0.26, y: -24, w: 0.46, h: 0.24, color: dark ? "rgba(150, 128, 116, 0.09)" : "rgba(142, 128, 112, 0.08)"},
        ];
        for (const cloud of clouds) {
            const reach = width * cloud.w;
            ctx.save();
            ctx.translate(width * cloud.x, cloud.y);
            ctx.scale(1, (height * cloud.h) / reach);
            const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
            fill.addColorStop(0, cloud.color);
            fill.addColorStop(0.55, dark ? "rgba(140, 120, 130, 0.025)" : "rgba(190, 152, 92, 0.03)");
            fill.addColorStop(1, clear);
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.arc(0, 0, reach, 0, FULL);
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();
    }

    /** 浑仪：一圈刻度，随时间极慢地转，给镜头一个参照。 */
    function armillary(camera: Camera, dark: boolean): void {
        const alpha = 1 - camera.horizon * 0.82;
        const radius = Math.min(width, height) * 0.42;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.strokeStyle = dark ? "rgba(221, 183, 120, 0.085)" : "rgba(128, 96, 50, 0.105)";
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, radius, 0, FULL);
        for (let index = 0; index < 72; index += 1) {
            const angle = (index / 72) * FULL + camera.slow * 0.015;
            const length = index % 18 === 0 ? 10 : index % 6 === 0 ? 5 : 2.5;
            ctx.moveTo(width / 2 + Math.cos(angle) * radius, height / 2 + Math.sin(angle) * radius);
            ctx.lineTo(width / 2 + Math.cos(angle) * (radius + length), height / 2 + Math.sin(angle) * (radius + length));
        }
        ctx.stroke();
        ctx.restore();
    }

    function sky(camera: Camera, scene: CosmosScene, ink: Ink, alpha: number, born: ReadonlyMap<string, number>): void {
        if (alpha <= 0.01) return;
        const places = scene.stars.map((star) => project(camera, width, height, star.x, star.y));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = `rgba(${ink.line}, 0.13)`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        // 每颗星连到最近的前一颗：看着像星座，又不会织成网。
        for (let index = 1; index < places.length; index += 1) {
            let nearest = -1;
            let best = 190;
            for (let other = 0; other < index; other += 1) {
                const distance = Math.hypot(scene.stars[index]!.x - scene.stars[other]!.x, scene.stars[index]!.y - scene.stars[other]!.y);
                if (distance < best) {
                    best = distance;
                    nearest = other;
                }
            }
            if (nearest === -1) continue;
            ctx.moveTo(places[index]!.x, places[index]!.y);
            ctx.lineTo(places[nearest]!.x, places[nearest]!.y);
        }
        ctx.stroke();
        for (const [index, star] of scene.stars.entries()) {
            const {x, y} = places[index]!;
            if (x < -70 || x > width + 70 || y < -70 || y > height + 70) continue;
            const lit = scene.hovered === star.id || scene.selected === star.id;
            const grown = born.get(star.id) ?? 1;
            const pulse = 1 + 0.08 * Math.sin(camera.slow * 2.1 + star.x * 0.03);
            const size = (4.1 * star.size + (lit ? 2.1 : 0)) * pulse * grown * (0.8 + 0.2 * star.glow) * Math.min(1.5, Math.sqrt(camera.zoom));
            if (lit) {
                ctx.strokeStyle = `rgba(${ink.line}, 0.5)`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(x, y, size * 3, 0, FULL);
                ctx.stroke();
            }
            glyph(ctx, x, y, size, ink.stars[index % ink.stars.length]!, ink.core, alpha * 0.94 * (lit ? 1 : 0.28 + 0.72 * star.glow), scene.dark);
        }
        ctx.restore();
    }

    /** 题名那一幕：一部书的星核。机制换它外面的轨道，双主角时核心分成两颗互相绕。 */
    function nucleus(camera: Camera, scene: CosmosScene, ink: Ink, alpha: number): void {
        if (alpha <= 0.01) return;
        const {x, y} = focal(camera, width, height);
        const base = width <= NARROW ? 42 : 74;
        const breathe = 1 + 0.045 * Math.sin(camera.slow * 1.9);
        const [, crossing, system, infinite, twin] = camera.genes;
        const gold = scene.dark ? "#E8C584" : "#9B6A2A";
        ctx.save();
        ctx.translate(x, y);
        ctx.globalAlpha = alpha;
        const halo = ctx.createRadialGradient(0, 0, base * 0.06, 0, 0, base * 2.4 * breathe);
        halo.addColorStop(0, scene.dark ? "rgba(255, 249, 236, 0.56)" : "rgba(255, 252, 245, 0.9)");
        halo.addColorStop(0.28, scene.dark ? "rgba(224, 182, 118, 0.3)" : "rgba(182, 134, 62, 0.24)");
        halo.addColorStop(0.66, scene.dark ? "rgba(204, 132, 116, 0.09)" : "rgba(168, 96, 74, 0.07)");
        halo.addColorStop(1, clear);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, base * 2.4 * breathe, 0, FULL);
        ctx.fill();
        for (const [index, color] of [gold, ink.rose, ink.silver].entries()) {
            const rx = base * (1.16 + index * 0.36);
            const ry = base * (0.42 + index * 0.16 + infinite * 0.12);
            ctx.save();
            ctx.rotate(-0.32 + index * 0.42 + crossing * 0.45);
            ctx.globalAlpha = alpha * (scene.dark ? 0.56 : 0.48);
            ctx.strokeStyle = color;
            ctx.lineWidth = index === 0 ? 1.3 : 0.9;
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, FULL);
            ctx.stroke();
            const angle = camera.orbit * (index % 2 === 0 ? 0.88 : -0.72) + index * 2.1;
            glyph(ctx, Math.cos(angle) * rx, Math.sin(angle) * ry, 2.9, gold, ink.core, alpha * 0.9, scene.dark);
            ctx.restore();
        }
        if (system > 0.08) {
            ctx.globalAlpha = alpha * system * 0.72;
            ctx.strokeStyle = gold;
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let index = 0; index < 24; index += 1) {
                const angle = (index / 24) * FULL + camera.orbit * 0.18;
                const inner = base * 1.65;
                const outer = inner + (index % 3 === 0 ? 9 : 4);
                ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
                ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
            }
            ctx.stroke();
        }
        if (twin > 0.08) {
            const apart = (width <= NARROW ? 30 : 48) * twin;
            const angle = camera.orbit * 0.72;
            glyph(ctx, Math.cos(angle) * apart, Math.sin(angle) * apart * 0.54, 8.2, ink.rose, "#FFF9F0", alpha * twin, scene.dark);
            glyph(ctx, -Math.cos(angle) * apart, -Math.sin(angle) * apart * 0.54, 7.6, ink.silver, "#FBFAFF", alpha * twin, scene.dark);
        }
        glyph(ctx, 0, 0, 9.2 * breathe, gold, ink.core, alpha * (1 - twin), scene.dark);
        ctx.restore();
    }

    /** 每条规矩一道绕球的轨道。先画后半圈（挖掉球的圆盘），再画前半圈。 */
    function orbits(camera: Camera, scene: CosmosScene, ink: Ink, half: "back" | "front", born: ReadonlyMap<string, number>): void {
        const alpha = camera.planet;
        if (alpha <= 0.01 || (half === "front" && camera.horizon > 0.8)) return;
        const {x, y, radius} = focal(camera, width, height);
        const [start, end] = half === "back" ? [Math.PI, FULL] : [0, Math.PI];
        const depth = half === "back" ? 0.68 : 1;
        ctx.save();
        if (half === "back" && camera.horizon < 0.85) {
            ctx.beginPath();
            ctx.rect(0, 0, width, height);
            ctx.arc(x, y, radius * 0.996, 0, FULL, true);
            ctx.clip("evenodd");
        }
        ctx.translate(x, y);
        for (const [index, rule] of scene.rules.entries()) {
            const grown = born.get(`rule:${rule}`) ?? 1;
            const lit = scene.litRule === rule;
            const spread = 1.5 + (index % 4) * 0.15 + Math.floor(index / 4) * 0.07;
            const tilt = (index % 2 === 0 ? -0.52 : 0.46) * (1 - (index % 4) * 0.12) * (1 - camera.horizon * 0.74);
            const rx = radius * mix(spread, 1.055 + index * 0.022, camera.horizon) * (0.68 + 0.32 * grown);
            const ry = rx * (0.29 + (index % 4) * 0.028 + camera.horizon * 0.69);
            const color = index % 2 === 0 ? ink.gold : ink.pearl;
            ctx.save();
            ctx.rotate(tilt);
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, start, end);
            ctx.strokeStyle = rgba(color, alpha * grown * depth * (lit ? 0.94 : scene.dark ? 0.44 : 0.52) * (1 - camera.horizon * 0.45));
            ctx.lineWidth = lit ? 2.6 : 1.05;
            ctx.stroke();
            const angle = camera.orbit * (0.5 + (index % 3) * 0.16) + index * 2.05;
            if (camera.horizon < 0.65 && Math.sin(angle) >= 0 === (half === "front")) {
                glyph(ctx, Math.cos(angle) * rx, Math.sin(angle) * ry, lit ? 4.6 : 2.8, rgba(color, 1), ink.core, alpha * grown, scene.dark);
            }
            ctx.restore();
        }
        ctx.restore();
    }

    function bonds(camera: Camera, scene: CosmosScene, ink: Ink, alpha: number): void {
        if (alpha <= 0.02) return;
        for (const [index, bond] of scene.bonds.entries()) {
            const {first, second} = bondCurve(bond.from, bond.to, bond.under);
            const strength = alpha * (bond.lit ? 0.52 : 0.16);
            ctx.strokeStyle = rgba(ink.gold, strength);
            ctx.lineWidth = bond.lit ? 1.15 : 0.8;
            ctx.beginPath();
            ctx.moveTo(bond.from.x, bond.from.y);
            ctx.bezierCurveTo(first.x, first.y, second.x, second.y, bond.to.x, bond.to.y);
            ctx.stroke();
            const at = (camera.orbit * 0.12 + index * 0.33) % 1;
            const along = (axis: "x" | "y"): number => (1 - at) ** 3 * bond.from[axis] + 3 * (1 - at) ** 2 * at * first[axis] + 3 * (1 - at) * at ** 2 * second[axis] + at ** 3 * bond.to[axis];
            const mote: Point = {x: along("x"), y: along("y")};
            glyph(ctx, mote.x, mote.y, 2.2, rgba(ink.gold, 1), ink.core, strength * 1.5, scene.dark);
        }
    }

    /** 没有三维层时的星尘。 */
    function dustField(camera: Camera, dark: boolean): void {
        const {x, y} = focal(camera, width, height);
        const gather = Math.min(1, camera.act) * (1 - camera.planet);
        const reach = width <= NARROW ? 85 : 150;
        const wrap = (value: number, span: number): number => ((value % span) + span * 1.5) % span - span / 2;
        for (const mote of dust) {
            const parallax = 0.3 + mote.depth * 0.7;
            let px = width / 2 + wrap(mote.x - camera.x * parallax, 2000) * (1 + (camera.zoom - 1) * 0.5);
            let py = height / 2 + wrap(mote.y - camera.y * parallax, 1300) * (1 + (camera.zoom - 1) * 0.5) - camera.horizon * 90 * mote.depth;
            if (mote.core && gather > 0.02) {
                const angle = mote.angle + camera.orbit * (0.65 + (1 - mote.radius) * 0.9);
                px = mix(px, x + Math.cos(angle) * (22 + mote.radius * reach), gather);
                py = mix(py, y + Math.sin(angle) * (22 + mote.radius * reach) * 0.62, gather);
            }
            if (px < -4 || px > width + 4 || py < -4 || py > height + 4) continue;
            ctx.globalAlpha = (dark ? 0.82 : 0.64) * (0.45 + 0.55 * mote.depth);
            ctx.fillStyle = dark ? (mote.warm ? "#ECC886" : "#F0E8DC") : mote.warm ? "#A67630" : "#806444";
            ctx.beginPath();
            ctx.arc(px, py, mote.size, 0, FULL);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function ringField(camera: Camera, dark: boolean, half: "back" | "front"): void {
        const {x, y, radius} = focal(camera, width, height);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.24 * (1 - camera.horizon * 0.72));
        ctx.globalAlpha = camera.planet * (half === "back" ? 0.5 : 0.7);
        ctx.fillStyle = dark ? "#F0D090" : "#A47430";
        for (const grain of ringDust) {
            const angle = grain.angle + camera.orbit * 0.4;
            if (Math.sin(angle) >= 0 !== (half === "front")) continue;
            const rx = radius * mix(grain.radius, 1.06, camera.horizon);
            ctx.beginPath();
            ctx.arc(Math.cos(angle) * rx, Math.sin(angle) * rx * mix(0.3, 0.985, camera.horizon), grain.size, 0, FULL);
            ctx.fill();
        }
        ctx.restore();
    }

    function globe(camera: Camera): void {
        const {x, y, radius} = focal(camera, width, height);
        const ink = BIOME_INK[BIOMES[camera.biomeTo] ?? "cloud-isles"];
        ctx.save();
        ctx.globalAlpha = camera.planet;
        const air = ctx.createRadialGradient(x, y, radius * 0.94, x, y, radius * 1.18);
        air.addColorStop(0, `rgba(${ink.rim}, 0.36)`);
        air.addColorStop(1, `rgba(${ink.rim}, 0)`);
        ctx.fillStyle = air;
        ctx.beginPath();
        ctx.arc(x, y, radius * 1.18, 0, FULL);
        ctx.fill();
        const body = ctx.createRadialGradient(x - radius * 0.32, y - radius * 0.36, radius * 0.12, x, y, radius);
        body.addColorStop(0, ink.light);
        body.addColorStop(0.55, ink.land);
        body.addColorStop(1, ink.deep);
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, FULL);
        ctx.fill();
        ctx.restore();
    }

    return {
        draw: (camera, scene, view) => {
            width = view.width;
            height = view.height;
            const ink = scene.dark ? NIGHT : DAY;
            ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
            ctx.clearRect(0, 0, width, height);
            nebula(camera, scene.dark);
            if (view.solid) dustField(camera, scene.dark);
            if (scene.quiet) return;
            armillary(camera, scene.dark);
            sky(camera, scene, ink, Math.max(0, 1 - camera.act * 1.35), view.born);
            nucleus(camera, scene, ink, Math.max(0, 1 - Math.abs(camera.act - 1) * 1.45));
            if (view.solid && camera.planet > 0.02) ringField(camera, scene.dark, "back");
            orbits(camera, scene, ink, "back", view.born);
            if (view.solid && camera.planet > 0.02) {
                globe(camera);
                if (camera.horizon < 0.8) ringField(camera, scene.dark, "front");
            }
            orbits(camera, scene, ink, "front", view.born);
            bonds(camera, scene, ink, Math.max(0, (camera.act - 2.25) / 0.75));
        },
    };
}
