/** 把思考星空接到真实页面上：画布的尺寸、动画帧、页面可见性、减弱动效与换主题。画什么见各套场景，何时画见 `clock.ts`。 */

import {onBeforeUnmount, watch} from "vue";

import {armillaryBounds, createArmillary} from "./armillary";
import {createSkyClock} from "./clock";
import type {SkyClock, SkyInput, SkyScene} from "./clock";
import {createEclipse, eclipseBounds} from "./eclipse";
import {clamp} from "./math";
import {createRiver, riverBounds} from "./star-river";
import type {Context, SkyBounds, SkyLayout} from "./surface";
import type {ComposerThinkingStyle} from "../../../types";

type Painter = {readonly bounds: (layout: SkyLayout) => SkyBounds; readonly create: (context: Context, host: Element, layout: SkyLayout) => SkyScene};
const PAINTERS: Readonly<Record<ComposerThinkingStyle, Painter>> = {
    armillary: {bounds: armillaryBounds, create: createArmillary},
    "star-river": {bounds: riverBounds, create: createRiver},
    eclipse: {bounds: eclipseBounds, create: createEclipse},
};

/** 拿不到画布时（测试环境、画布被禁用）用的空场景：换档、拖动、落位照走，只是不画。 */
function blankScene(): SkyScene {
    let position = 0;
    const follow = (input: SkyInput): boolean => {
        position = input.target;
        return false;
    };
    return {rest: follow, advance: (_seconds, input) => follow(input), position: () => position, land: () => undefined, draw: () => undefined};
}

export type ThinkingSkyOptions = {
    readonly root: () => HTMLElement | null;
    readonly canvas: () => HTMLCanvasElement | null;
    /** 档名那一排：档位的横坐标从它量。 */
    readonly stops: () => HTMLElement | null;
    readonly style: () => ComposerThinkingStyle;
    readonly levels: () => readonly string[];
    readonly home: () => number;
    readonly index: () => number;
    readonly own: () => boolean;
    /** 浮层开着；关上的那一刻就停，不等退场动画。 */
    readonly active: () => boolean;
};

export type ThinkingSky = {
    settle(index: number, own: boolean, wave: boolean): void;
    drag(position: number): void;
    release(index: number): void;
};

/**
 * 画布上带三个给测试与性能检查读的属性：`data-sky-style`、`data-sky-running`（动画循环开着）、`data-sky-waves`（发过几次光波）。
 * 它们直接写在元素上，不经响应式：每次起停都触发一次组件更新不值得。
 */
export function useThinkingSky(options: ThinkingSkyOptions): ThinkingSky {
    let clock: SkyClock | null = null;
    let wavesBefore = 0;
    let motion: MediaQueryList | null = null;
    const cleanups: (() => void)[] = [];

    function report(): void {
        const canvas = options.canvas();
        if (canvas === null) return;
        canvas.dataset.skyStyle = options.style();
        canvas.dataset.skyRunning = String(clock?.running() ?? false);
        canvas.dataset.skyWaves = String(wavesBefore + (clock?.waves() ?? 0));
    }
    function stop(): void {
        clock?.stop();
        wavesBefore += clock?.waves() ?? 0;
        clock = null;
    }

    /** 尺寸、档位、样式或主题变了：场景里存着按它们算好的贴图，整个重建，停在现在这一档，不播入场。 */
    function build(): void {
        stop();
        const canvas = options.canvas();
        const root = options.root();
        const stops = options.stops();
        const levels = options.levels();
        if (canvas !== null && root !== null && stops !== null && levels.length > 0 && options.active()) {
            const column = stops.clientWidth / levels.length;
            const layout: SkyLayout = {width: root.clientWidth, start: stops.offsetLeft + column / 2, column, levels, home: options.home(), ratio: clamp(window.devicePixelRatio || 1, 1, 3)};
            const painter = PAINTERS[options.style()];
            const bounds = painter.bounds(layout);
            canvas.width = Math.round(bounds.width * layout.ratio);
            canvas.height = Math.round(bounds.height * layout.ratio);
            Object.assign(canvas.style, {left: `${String(bounds.left)}px`, top: `${String(bounds.top)}px`, width: `${String(bounds.width)}px`, height: `${String(bounds.height)}px`});
            const context = column > 0 ? canvas.getContext("2d") : null;
            clock = createSkyClock({
                scene: context === null ? blankScene() : painter.create(context, root, layout),
                levels,
                index: options.index(),
                own: options.own(),
                request: (callback) => requestAnimationFrame((now) => {
                    callback(now);
                    report();
                }),
                // 直接交函数本身时会以选项对象为 `this` 调用，浏览器报 Illegal invocation。
                cancel: (handle) => cancelAnimationFrame(handle),
                now: () => performance.now(),
                visible: () => document.visibilityState === "visible",
                reduced: () => motion?.matches ?? false,
            });
        }
        report();
    }
    const refresh = (): void => {
        clock?.refresh();
        report();
    };

    /** 挂上之后接一遍外面的信号；`root` 换了元素时重接。 */
    watch(options.root, (root) => {
        for (const cleanup of cleanups.splice(0)) cleanup();
        if (root === null) {
            stop();
            return;
        }
        motion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
        motion?.addEventListener("change", refresh);
        document.addEventListener("visibilitychange", refresh);
        let width = root.clientWidth;
        const resized = new ResizeObserver(() => {
            if (root.clientWidth === width) return;
            width = root.clientWidth;
            build();
        });
        resized.observe(root);
        const themed = new MutationObserver(build);
        themed.observe(document.documentElement, {attributes: true, attributeFilter: ["data-nb-appearance", "data-nb-theme", "style"]});
        cleanups.push(() => motion?.removeEventListener("change", refresh), () => document.removeEventListener("visibilitychange", refresh), () => resized.disconnect(), () => themed.disconnect());
        build();
    }, {flush: "post", immediate: true});
    watch([options.style, options.active, options.home, () => options.levels().join(" ")], build, {flush: "post"});
    onBeforeUnmount(() => {
        for (const cleanup of cleanups.splice(0)) cleanup();
        stop();
    });

    return {
        settle(index, own, wave) {
            clock?.settle(index, own, wave);
            report();
        },
        drag(position) {
            clock?.drag(position);
            report();
        },
        release(index) {
            clock?.release(index);
            report();
        },
    };
}
