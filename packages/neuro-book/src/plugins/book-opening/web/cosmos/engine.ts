/**
 * 星海的引擎：每帧把镜头往场景要的地方推一点，再让三维层与二维层各画一遍。界面只调下面这几个动作，不直接碰画布。
 *
 * 慢的机器：连着一批帧都超时就降一档（分辨率与星尘数一起降），只降不升，免得在两档之间来回跳。没有 WebGL2、或上下文丢了，由二维层画
 * 全部。减弱动效时镜头直接到位、相位停住，只在有变化时画一帧。页面隐藏时浏览器自己停掉动画帧。
 */

import {BIOMES} from "../seeds/genres";
import {createInkLayer} from "./ink";
import {TONE_TINT} from "./palette";
import {approach, CLOSE_ZOOM, EMPTY_SCENE, MAX_ZOOM, MIN_ZOOM, newCamera, project} from "./scene";
import type {CosmosScene, Point} from "./scene";
import {createGlLayer} from "./webgl";

/** 每一档的像素密度上限与星尘比例。 */
const LEVELS = [{ratio: 2, density: 1}, {ratio: 1.5, density: 0.75}, {ratio: 1, density: 0.5}, {ratio: 0.75, density: 0.32}] as const;
/** 一帧超过这么久算慢（60 帧的机器偶尔丢一帧不算）；连着这么多帧慢就降一档。 */
const SLOW_FRAME_MS = 26;
const SLOW_FRAMES = 40;
/** 推近一颗星要走的时间：到时才换幕。 */
const FLIGHT_MS = 460;

export interface CosmosOptions {
    readonly deep: HTMLCanvasElement;
    readonly ink: HTMLCanvasElement;
    readonly reduced: boolean;
    /** 每画完一帧：界面据此摆放压在星上的按钮。 */
    readonly onFrame: (place: (x: number, y: number) => Point, zoom: number, act: number) => void;
    /** 移动镜头后停稳了：停在哪里（星海坐标）。 */
    readonly onRest: (x: number, y: number) => void;
}

export interface Cosmos {
    setScene(scene: CosmosScene): void;
    setReduced(reduced: boolean): void;
    resize(width: number, height: number): void;
    /** 按住：停下滑行。 */
    hold(): void;
    /** 屏幕像素。 */
    panBy(dx: number, dy: number): void;
    /** 松手，带着这个速度（像素每帧）滑出去。 */
    release(dx: number, dy: number): void;
    zoomAt(factor: number, x: number, y: number): void;
    recenter(): void;
    /** 推近一颗星；到了以后调 `done`。中途再推别的星，前一次的 `done` 不再调。 */
    flyTo(x: number, y: number, done: () => void): void;
    /** 有没有三维层；测试与截图用它确认走的是哪条路。 */
    readonly solid: boolean;
    dispose(): void;
}

export function createCosmos(options: CosmosOptions): Cosmos {
    const camera = newCamera();
    const born = new Map<string, number>();
    let scene = EMPTY_SCENE;
    let first = true;
    let reduced = options.reduced;
    let width = 0;
    let height = 0;
    let level = 0;
    let slowFrames = 0;
    let held = false;
    /** 镜头被作者移动过、还没报告停稳。 */
    let moved = false;
    let flight: {left: number; readonly done: () => void} | null = null;
    let request = 0;
    let last = 0;
    let disposed = false;

    let deep = createGlLayer(options.deep, () => {
        // 上下文没了：以后都由二维层画，不等恢复。
        deep = null;
        options.deep.style.visibility = "hidden";
        wake();
    });
    const ink = createInkLayer(options.ink);

    const place = (x: number, y: number): Point => project(camera, width, height, x, y);

    function size(): void {
        const ratio = Math.min(globalThis.devicePixelRatio || 1, LEVELS[level]!.ratio);
        for (const canvas of [options.deep, options.ink]) {
            // 二维层的线条细，降到一倍以下会断；它也不是慢的那一层。
            const scale = canvas === options.ink ? Math.max(1, ratio) : ratio;
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
        }
    }

    function advance(dt: number): void {
        const instant = reduced || first;
        const toward = (current: number, target: number, rate: number): number => (instant ? target : approach(current, target, rate, dt));
        if (!held && (camera.driftX !== 0 || camera.driftY !== 0)) {
            camera.targetX += camera.driftX * dt * 60;
            camera.targetY += camera.driftY * dt * 60;
            const drag = 0.91 ** (dt * 60);
            camera.driftX *= drag;
            camera.driftY *= drag;
            if (reduced || Math.hypot(camera.driftX, camera.driftY) < 0.06) camera.driftX = camera.driftY = 0;
        }
        const pace = flight === null ? 9.3 : 8.5;
        camera.x = toward(camera.x, camera.targetX, pace);
        camera.y = toward(camera.y, camera.targetY, pace);
        camera.zoom = toward(camera.zoom, camera.targetZoom, pace);
        const act = scene.quiet ? 0 : scene.act;
        camera.act = toward(camera.act, act, 6.2);
        camera.horizon = toward(camera.horizon, act === 3 ? 1 : 0, 5.1);
        camera.planet = toward(camera.planet, act >= 2 ? 1 : 0, 5.6);
        camera.dark = toward(camera.dark, scene.dark ? 1 : 0, 8.7);
        const {rebirth, crossing, system, infinite, twin} = scene.genes;
        for (const [index, on] of [rebirth, crossing, system, infinite, twin].entries()) camera.genes[index] = toward(camera.genes[index]!, on ? 1 : 0, 7);
        if (scene.tone !== null) {
            const tint = TONE_TINT[scene.tone];
            const color = scene.dark ? tint.night : tint.day;
            for (let index = 0; index < 3; index += 1) camera.tint[index] = toward(camera.tint[index]!, color[index]!, 8);
        }
        camera.tint[3] = toward(camera.tint[3], scene.tone === null ? 0 : TONE_TINT[scene.tone].strength, 8);
        camera.biomeMix = instant ? 1 : Math.min(1, camera.biomeMix + dt * 2.2);
        for (const [id, value] of born) {
            const next = instant ? 1 : Math.min(1, value + dt * 2.4);
            if (next >= 1) born.delete(id);
            else born.set(id, next);
        }
        if (!reduced) {
            camera.orbitSpeed = approach(camera.orbitSpeed, act === 1 ? 0.58 : 0.38, 4, dt);
            camera.slow += dt * 0.42;
            camera.orbit += dt * camera.orbitSpeed;
            camera.spin += dt * 0.12;
        }
        first = false;
    }

    function paint(): void {
        const ratio = options.deep.width / Math.max(1, width);
        deep?.draw(camera, {width, height, ratio, density: LEVELS[level]!.density});
        ink?.draw(camera, scene, {width, height, ratio: options.ink.width / Math.max(1, width), solid: deep === null, born});
        options.onFrame(place, camera.zoom, camera.act);
    }

    function measure(elapsed: number): void {
        slowFrames = elapsed > SLOW_FRAME_MS ? slowFrames + 1 : Math.max(0, slowFrames - 2);
        if (slowFrames < SLOW_FRAMES || level === LEVELS.length - 1) return;
        slowFrames = 0;
        level += 1;
        size();
    }

    function frame(now: number): void {
        request = 0;
        if (disposed) return;
        const elapsed = last === 0 ? 16 : now - last;
        last = now;
        // 页面从后台回来时隔了很久：按一帧算，画面接着走，不跳。
        const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
        if (width > 0 && height > 0) {
            if (elapsed < 1000) measure(elapsed);
            advance(dt);
            paint();
            settle(elapsed);
        }
        if (!reduced) wake();
    }

    function settle(elapsed: number): void {
        if (flight !== null) {
            flight.left -= elapsed;
            if (flight.left <= 0 || reduced) {
                const {done} = flight;
                flight = null;
                done();
            }
            return;
        }
        if (!moved || held || camera.driftX !== 0 || camera.driftY !== 0 || Math.hypot(camera.x - camera.targetX, camera.y - camera.targetY) > 1) return;
        moved = false;
        options.onRest(camera.targetX, camera.targetY);
    }

    function wake(): void {
        if (disposed || request !== 0) return;
        if (reduced) last = 0;
        request = globalThis.requestAnimationFrame(frame);
    }

    return {
        setScene: (next) => {
            if (!first) {
                const known = new Set(scene.stars.map((star) => star.id));
                for (const star of next.stars) if (known.size > 0 && !known.has(star.id)) born.set(star.id, 0);
                const laws = new Set(scene.rules);
                for (const rule of next.rules) if (!laws.has(rule)) born.set(`rule:${rule}`, 0);
            }
            const biome = Math.max(0, BIOMES.indexOf(next.biome));
            if (biome !== camera.biomeTo) {
                camera.biomeFrom = camera.biomeMix > 0.5 ? camera.biomeTo : camera.biomeFrom;
                camera.biomeTo = biome;
                camera.biomeMix = first ? 1 : 0;
            }
            // 走进书里以后镜头放平：星核与星球有自己的位置，不跟着星海的倍数。
            if (next.act !== scene.act || next.quiet !== scene.quiet) camera.targetZoom = 1;
            scene = next;
            wake();
        },
        setReduced: (next) => {
            reduced = next;
            wake();
        },
        resize: (nextWidth, nextHeight) => {
            if (nextWidth === width && nextHeight === height) return;
            width = nextWidth;
            height = nextHeight;
            size();
            wake();
        },
        hold: () => {
            held = true;
            flight = null;
            camera.driftX = camera.driftY = 0;
        },
        panBy: (dx, dy) => {
            camera.targetX -= dx / camera.zoom;
            camera.targetY -= dy / camera.zoom;
            moved = true;
            wake();
        },
        release: (dx, dy) => {
            held = false;
            camera.driftX = reduced ? 0 : -dx / camera.zoom;
            camera.driftY = reduced ? 0 : -dy / camera.zoom;
            wake();
        },
        zoomAt: (factor, x, y) => {
            const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.targetZoom * factor));
            // 指针底下的那一点不动。
            const keep = 1 / camera.targetZoom - 1 / zoom;
            camera.targetX += (x - width / 2) * keep;
            camera.targetY += (y - height / 2) * keep;
            camera.targetZoom = zoom;
            wake();
        },
        recenter: () => {
            camera.driftX = camera.driftY = 0;
            camera.targetX = camera.targetY = 0;
            camera.targetZoom = 1;
            wake();
        },
        flyTo: (x, y, done) => {
            camera.driftX = camera.driftY = 0;
            camera.targetX = x;
            camera.targetY = y;
            camera.targetZoom = CLOSE_ZOOM;
            moved = false;
            flight = {left: FLIGHT_MS, done};
            wake();
        },
        get solid() {
            return deep !== null;
        },
        dispose: () => {
            disposed = true;
            if (request !== 0) globalThis.cancelAnimationFrame(request);
            deep?.dispose();
        },
    };
}
