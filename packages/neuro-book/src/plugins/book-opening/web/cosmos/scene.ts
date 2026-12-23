/** 画布要画的东西与镜头的状态：界面给 `CosmosScene`，引擎把镜头往它平滑推过去。纯数据与纯函数，不碰 DOM。 */

import type {Biome, Tone} from "../seeds/genres";

export interface SceneStar {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly size: number;
    /** 选了口吻时，合拍的星更亮、别的暗下去；没选时全是 1。 */
    readonly glow: number;
}

export interface CosmosScene {
    /** 0 寻星、1 题名、2 世界、3 人物；手填时停在 0。 */
    readonly act: number;
    /** 手填：只留星尘作底，不画可点的星与星球。 */
    readonly quiet: boolean;
    readonly dark: boolean;
    readonly stars: readonly SceneStar[];
    readonly hovered: string | null;
    readonly selected: string | null;
    readonly genes: {readonly rebirth: boolean; readonly crossing: boolean; readonly system: boolean; readonly infinite: boolean; readonly twin: boolean};
    readonly tone: Tone | null;
    readonly biome: Biome;
    /** 每条规矩一道绕星球的轨道。 */
    readonly rules: readonly string[];
    readonly litRule: string | null;
    readonly bonds: readonly SceneBond[];
}

/** 两位人物之间的弧：端点是席位上那枚星纹的圆心，画布坐标。 */
export interface SceneBond {
    readonly from: Point;
    readonly to: Point;
    /** 两人之间还隔着别的席位：弧从下面绕，不穿过中间那位的字。 */
    readonly under: boolean;
    readonly lit: boolean;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

export const EMPTY_SCENE: CosmosScene = {
    act: 0, quiet: false, dark: false, stars: [], hovered: null, selected: null,
    genes: {rebirth: false, crossing: false, system: false, infinite: false, twin: false}, tone: null,
    biome: "cloud-isles", rules: [], litRule: null, bonds: [],
};

export interface Camera {
    x: number;
    y: number;
    zoom: number;
    targetX: number;
    targetY: number;
    targetZoom: number;
    /** 松手后的滑行速度。 */
    driftX: number;
    driftY: number;
    act: number;
    horizon: number;
    planet: number;
    dark: number;
    /** 重生、穿越、系统、无限流、双主角。 */
    readonly genes: [number, number, number, number, number];
    readonly tint: [number, number, number, number];
    biomeFrom: number;
    biomeTo: number;
    biomeMix: number;
    slow: number;
    orbit: number;
    orbitSpeed: number;
    spin: number;
}

export const newCamera = (): Camera => ({
    x: 0, y: 0, zoom: 1, targetX: 0, targetY: 0, targetZoom: 1, driftX: 0, driftY: 0,
    act: 0, horizon: 0, planet: 0, dark: 0, genes: [0, 0, 0, 0, 0], tint: [0.7, 0.5, 0.3, 0],
    biomeFrom: 0, biomeTo: 0, biomeMix: 1, slow: 0, orbit: 0, orbitSpeed: 0.42, spin: 0,
});

export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 2.2;
/** 走近一颗星时推到的倍数：比手动能放到的更近，看得出是走进去了。 */
export const CLOSE_ZOOM = 3.1;
/** 窄到这个宽度以下，画面按上下分：星球在上，面板在下。 */
export const NARROW = 860;

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 与帧率无关的趋近：同样的一秒，30 帧与 144 帧走到同一处。 */
export const approach = (current: number, target: number, rate: number, dt: number): number => current + (target - current) * (1 - Math.exp(-rate * dt));

/** 星核、星球与地平线的中心。 */
export function focal(camera: Camera, width: number, height: number): {readonly x: number; readonly y: number; readonly radius: number} {
    const narrow = width <= NARROW;
    const near = narrow ? 74 : Math.min(150, width * 0.1);
    const far = Math.max(width * 1.18, 1100);
    return {
        x: mix(width * (narrow ? 0.5 : 0.33), width * 0.5, camera.horizon),
        y: mix(height * (narrow ? 0.2 : 0.42), height * (narrow ? 0.9 : 0.83) + far, camera.horizon),
        radius: mix(near, far, camera.horizon),
    };
}

export const project = (camera: Camera, width: number, height: number, x: number, y: number): {readonly x: number; readonly y: number} => ({
    x: width / 2 + (x - camera.x) * camera.zoom,
    y: height / 2 + (y - camera.y) * camera.zoom,
});

/** 弧（三次贝塞尔）的两个控制点与正中间那一点：画布照它画弧，人物那一幕照它摆关系的字，两边对得上。 */
export function bondCurve(from: Point, to: Point, under: boolean): {readonly first: Point; readonly second: Point; readonly middle: Point} {
    const span = Math.hypot(to.x - from.x, to.y - from.y);
    // 从下面绕的先竖直落下去再横过来：席位的字在星纹右边，斜着走会从字上穿过。
    const lift = Math.min(73, span * 0.16);
    const reach = under ? 0 : (to.x - from.x) / 3;
    const first = {x: from.x + reach, y: under ? from.y + 270 : from.y + (to.y - from.y) / 3 - lift};
    const second = {x: to.x - reach, y: under ? to.y + 270 : to.y - (to.y - from.y) / 3 - lift};
    const middle = (axis: "x" | "y"): number => (from[axis] + 3 * first[axis] + 3 * second[axis] + to[axis]) / 8;
    return {first, second, middle: {x: middle("x"), y: middle("y")}};
}
