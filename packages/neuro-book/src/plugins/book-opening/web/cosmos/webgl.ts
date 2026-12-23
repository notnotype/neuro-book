/**
 * WebGL2 的那一层：星尘、碎金环与星球。顶点数据建好后不再改，每帧只写 uniform，运行中不分配内存。建不起来（没有 WebGL2、着色器编译失败）
 * 时返回 null，由二维画法接手；上下文丢失时调 `onLost`，恢复不了就一直用二维。
 */

import {PLANET_FRAGMENT, PLANET_VERTEX, RING_FRAGMENT, RING_VERTEX, STAR_FRAGMENT, STAR_VERTEX} from "./shaders";
import {focal, NARROW} from "./scene";
import type {Camera} from "./scene";

const STARS = 28_000;
const RING = 6_400;
/** 星尘平铺的一块有多大；与顶点着色器里的 `span` 一致。 */
const SPAN = {width: 2150, height: 1450} as const;

export interface GlFrame {
    readonly width: number;
    readonly height: number;
    readonly ratio: number;
    /** 0 到 1：慢的机器少画些星尘。 */
    readonly density: number;
}

export interface GlLayer {
    draw(camera: Camera, frame: GlFrame): void;
    dispose(): void;
}

/** 固定种子：每次打开看到的是同一片天。 */
export function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 4_294_967_296;
    };
}

function starData(): {readonly base: Float32Array; readonly orbit: Float32Array} {
    const random = seededRandom(20_261_223);
    const spread = (): number => (random() + random() + random() - 1.5) * 0.94;
    const base = new Float32Array(STARS * 4);
    const orbit = new Float32Array(STARS * 4);
    for (let index = 0; index < STARS; index += 1) {
        const pick = random();
        // 0 散在天上，1 沿着星河，2 平时在星河附近、题名时聚成星核。
        const band = pick < 0.47 ? 1 : pick < 0.76 ? 0 : 2;
        const along = (random() - 0.5) * (band === 2 ? 1850 : SPAN.width);
        let x = along;
        let y = 0;
        let depth = 0;
        let size = 0;
        if (band === 1) {
            const width = (64 + Math.abs(Math.cos(along * 0.0022)) * 128) * (0.38 + random() * 0.92);
            x += spread() * 46;
            y = -along * 0.34 + Math.sin(along * 0.0035) * 142 + spread() * width;
            depth = 0.42 + random() * 0.58;
            size = random() < 0.11 ? 3.1 + random() * 3.1 : 1.35 + random() * 2;
        } else if (band === 0) {
            y = (random() - 0.5) * SPAN.height;
            depth = 0.18 + random() * 0.82;
            size = random() < 0.08 ? 2.6 + random() * 2.8 : 1.15 + random() * 1.85;
        } else {
            x += spread() * 140;
            y = -along * 0.32 + Math.sin(along * 0.0038) * 120 + spread() * 130;
            depth = 0.5 + random() * 0.5;
            size = 1.55 + random() * 2.6;
        }
        base.set([x, y, depth, size], index * 4);
        orbit.set([band === 2 ? random() ** 0.68 : random(), random() * Math.PI * 2, band, random()], index * 4);
    }
    return {base, orbit};
}

function ringData(): Float32Array {
    const random = seededRandom(20_261_224);
    const spread = (): number => (random() + random() + random() - 1.5) * 0.94;
    const data = new Float32Array(RING * 4);
    for (let index = 0; index < RING; index += 1) {
        const radius = random() < 0.55 ? 1.28 + random() * 0.31 : 1.65 + random() * 0.32;
        data.set([radius, random() * Math.PI * 2, spread() * 0.036, random()], index * 4);
    }
    return data;
}

export function createGlLayer(canvas: HTMLCanvasElement, onLost: () => void): GlLayer | null {
    const gl = canvas.getContext("webgl2", {alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true});
    if (gl === null) return null;

    function program(vertex: string, fragment: string): {readonly use: WebGLProgram; readonly at: (name: string) => WebGLUniformLocation | null} | null {
        const linked = gl!.createProgram();
        for (const [type, source] of [[gl!.VERTEX_SHADER, vertex], [gl!.FRAGMENT_SHADER, fragment]] as const) {
            const shader = gl!.createShader(type);
            if (shader === null) return null;
            gl!.shaderSource(shader, source);
            gl!.compileShader(shader);
            gl!.attachShader(linked, shader);
            // 挂上以后就可以标记删除：程序删掉时它跟着走。
            gl!.deleteShader(shader);
        }
        gl!.linkProgram(linked);
        if (gl!.getProgramParameter(linked, gl!.LINK_STATUS) !== true) return null;
        const places = new Map<string, WebGLUniformLocation | null>();
        return {use: linked, at: (name) => {
            if (!places.has(name)) places.set(name, gl!.getUniformLocation(linked, name));
            return places.get(name) ?? null;
        }};
    }
    const star = program(STAR_VERTEX, STAR_FRAGMENT);
    const ring = program(RING_VERTEX, RING_FRAGMENT);
    const planet = program(PLANET_VERTEX, PLANET_FRAGMENT);
    if (star === null || ring === null || planet === null) return null;

    const buffers: WebGLBuffer[] = [];
    function vertexArray(...attributes: ReadonlyArray<{readonly data: Float32Array; readonly size: number}>): WebGLVertexArrayObject {
        const array = gl!.createVertexArray();
        gl!.bindVertexArray(array);
        for (const [index, {data, size}] of attributes.entries()) {
            const buffer = gl!.createBuffer();
            buffers.push(buffer);
            gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
            gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
            gl!.enableVertexAttribArray(index);
            gl!.vertexAttribPointer(index, size, gl!.FLOAT, false, 0, 0);
        }
        gl!.bindVertexArray(null);
        return array;
    }
    const {base, orbit} = starData();
    const starArray = vertexArray({data: base, size: 4}, {data: orbit, size: 4});
    const ringArray = vertexArray({data: ringData(), size: 4});
    const planetArray = vertexArray({data: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), size: 2});

    const lost = (event: Event): void => {
        event.preventDefault();
        onLost();
    };
    canvas.addEventListener("webglcontextlost", lost);

    return {
        draw: (camera, {width, height, ratio, density}) => {
            const center = focal(camera, width, height);
            const narrow = width <= NARROW ? 1 : 0;
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

            gl.useProgram(star.use);
            gl.bindVertexArray(starArray);
            gl.uniform2f(star.at("uRes"), width, height);
            gl.uniform2f(star.at("uPan"), camera.x, camera.y);
            gl.uniform1f(star.at("uZoom"), camera.zoom);
            gl.uniform1f(star.at("uPhaseSlow"), camera.slow);
            gl.uniform1f(star.at("uPhaseOrbit"), camera.orbit);
            gl.uniform1f(star.at("uAct"), camera.act);
            gl.uniform1f(star.at("uHorizon"), camera.horizon);
            gl.uniform1f(star.at("uPlanetMix"), camera.planet);
            gl.uniform1f(star.at("uThemeMix"), camera.dark);
            gl.uniform1f(star.at("uDpr"), ratio);
            gl.uniform1f(star.at("uMobile"), narrow);
            gl.uniform2f(star.at("uFocalCenter"), center.x, center.y);
            gl.uniform4f(star.at("uGeneA"), camera.genes[0], camera.genes[1], camera.genes[2], camera.genes[3]);
            gl.uniform1f(star.at("uGeneBinary"), camera.genes[4]);
            gl.uniform4f(star.at("uTint"), camera.tint[0], camera.tint[1], camera.tint[2], camera.tint[3]);
            gl.drawArrays(gl.POINTS, 0, Math.round(STARS * density));

            if (camera.planet <= 0.01) return;
            const drawRing = (pass: -1 | 1): void => {
                gl.useProgram(ring.use);
                gl.bindVertexArray(ringArray);
                gl.uniform2f(ring.at("uRes"), width, height);
                gl.uniform2f(ring.at("uPlanetCenter"), center.x, center.y);
                gl.uniform1f(ring.at("uPlanetR"), center.radius);
                gl.uniform1f(ring.at("uTilt"), -0.24);
                gl.uniform1f(ring.at("uPhaseOrbit"), camera.orbit);
                gl.uniform1f(ring.at("uHorizon"), camera.horizon);
                gl.uniform1f(ring.at("uPass"), pass);
                gl.uniform1f(ring.at("uAlpha"), camera.planet);
                gl.uniform1f(ring.at("uThemeMix"), camera.dark);
                gl.uniform1f(ring.at("uDpr"), ratio);
                gl.drawArrays(gl.POINTS, 0, Math.round(RING * density));
            };
            drawRing(-1);
            gl.useProgram(planet.use);
            gl.bindVertexArray(planetArray);
            gl.uniform2f(planet.at("uRes"), width, height);
            gl.uniform2f(planet.at("uPlanetCenter"), center.x, center.y);
            gl.uniform1f(planet.at("uPlanetR"), center.radius);
            gl.uniform1f(planet.at("uPhaseSpin"), camera.spin);
            gl.uniform1f(planet.at("uAlpha"), camera.planet);
            gl.uniform1f(planet.at("uHorizon"), camera.horizon);
            gl.uniform1f(planet.at("uThemeMix"), camera.dark);
            gl.uniform1f(planet.at("uBiomePrev"), camera.biomeFrom);
            gl.uniform1f(planet.at("uBiomeNext"), camera.biomeTo);
            gl.uniform1f(planet.at("uBiomeMix"), camera.biomeMix);
            // 只画星球占到的那一块：片元着色器一个像素要算十几次噪声，整屏跑一遍是白费。
            const reach = center.radius * 1.16;
            const left = Math.max(0, Math.floor((center.x - reach) * ratio));
            const right = Math.min(canvas.width, Math.ceil((center.x + reach) * ratio));
            const top = Math.max(0, Math.floor((center.y - reach) * ratio));
            const bottom = Math.min(canvas.height, Math.ceil((center.y + reach) * ratio));
            if (right > left && bottom > top) {
                gl.enable(gl.SCISSOR_TEST);
                gl.scissor(left, canvas.height - bottom, right - left, bottom - top);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                gl.disable(gl.SCISSOR_TEST);
            }
            drawRing(1);
        },
        dispose: () => {
            canvas.removeEventListener("webglcontextlost", lost);
            for (const buffer of buffers) gl.deleteBuffer(buffer);
            for (const array of [starArray, ringArray, planetArray]) gl.deleteVertexArray(array);
            for (const {use} of [star, ring, planet]) gl.deleteProgram(use);
            // 浏览器同时留着的上下文有上限；开书关掉就还回去，不等垃圾回收。
            gl.getExtension("WEBGL_lose_context")?.loseContext();
        },
    };
}
