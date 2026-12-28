/**
 * 工作台场景与模式切换的 GPU 合成层动画编排（w00076 / t16）：
 *
 * 1. 屏蔽 `NestedGrid` 在切景/切模式期间的 470ms 几何重排：让新布局一步 0ms 到位，彻底消除
 *    同有侧栏切换（写作 ↔ 设定 ↔ 编排）时左栏从 0px 重长的 bug，以及有↔无侧栏切换时每帧改宽引发的百次 Layout 风暴；
 * 2. 按 `nbook.workbench/sceneTransition` 设置（6 档，默认 `drawer`）在首绘前通过纯 GPU 合成属性
 *    （`opacity` / `transform` / `clipPath`）播放切景动效，可随时打断、不残留内联 transform；
 * 3. 系统开启 `prefers-reduced-motion: reduce` 时自动回退为 `none`（无动画直切）。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {SceneTransitionMode} from "../../shared/contracts";
import type {WorkbenchMode} from "../../shared/scenes";

export type SidebarTransitionKind = "same" | "open" | "close" | "none";

export interface SceneTransitionSpec {
    readonly mode: SceneTransitionMode;
    readonly durationMs: number;
    readonly easing: string;
    readonly sidebarKeyframes: readonly Keyframe[];
    readonly mainKeyframes: readonly Keyframe[];
    /** 仅 `drawer` 无→有侧栏时把侧栏外框卡片与内容整体按锁宽抽屉推出。 */
    readonly animateSidebarFrame: boolean;
}

const EASE_FADE = "cubic-bezier(0.2, 0, 0, 1)";
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const EASE_SPRING = "cubic-bezier(0.2, 0.9, 0.28, 1)";

/** 纯函数计算本次切景的 GPU 合成关键帧参数，便于单元测试与文档核对。 */
export function resolveSceneTransitionSpec(
    mode: SceneTransitionMode,
    direction: 1 | -1,
    sidebarKind: SidebarTransitionKind,
): SceneTransitionSpec | null {
    if (mode === "none") return null;

    if (mode === "crossfade") {
        return {
            mode,
            durationMs: 120,
            easing: EASE_FADE,
            sidebarKeyframes: [{opacity: 0}, {opacity: 1}],
            mainKeyframes: [{opacity: 0}, {opacity: 1}],
            animateSidebarFrame: false,
        };
    }

    if (mode === "drawer") {
        if (sidebarKind === "open") {
            // 无→有侧栏：内部已一步锁定真实宽（零文字压扁），抽屉贴右缘从左边界平滑滑出；主区轻推衔接。
            return {
                mode,
                durationMs: 220,
                easing: EASE_SPRING,
                sidebarKeyframes: [
                    {transform: "translateX(-100%)", clipPath: "inset(0 0 0 100%)", opacity: 0.25},
                    {transform: "translateX(0)", clipPath: "inset(0 0 0 0%)", opacity: 1},
                ],
                mainKeyframes: [
                    {transform: "translateX(-12px)", opacity: 0.7},
                    {transform: "translateX(0)", opacity: 1},
                ],
                animateSidebarFrame: true,
            };
        }
        if (sidebarKind === "close") {
            return {
                mode,
                durationMs: 180,
                easing: EASE_SPRING,
                sidebarKeyframes: [],
                mainKeyframes: [
                    {transform: "translateX(12px)", opacity: 0.7},
                    {transform: "translateX(0)", opacity: 1},
                ],
                animateSidebarFrame: false,
            };
        }
        // 同有侧栏或均无侧栏：外框 0px 绝对静止，120ms 纯净静淡。
        return {
            mode,
            durationMs: 120,
            easing: EASE_FADE,
            sidebarKeyframes: [{opacity: 0}, {opacity: 1}],
            mainKeyframes: [{opacity: 0}, {opacity: 1}],
            animateSidebarFrame: false,
        };
    }

    if (mode === "page-lift") {
        return {
            mode,
            durationMs: 170,
            easing: EASE_OUT,
            sidebarKeyframes: [
                {opacity: 0, transform: "translateY(8px)"},
                {opacity: 1, transform: "translateY(0)"},
            ],
            mainKeyframes: [
                {opacity: 0, transform: "translateY(6px)"},
                {opacity: 1, transform: "translateY(0)"},
            ],
            animateSidebarFrame: false,
        };
    }

    if (mode === "slide") {
        const dx = direction * 12;
        return {
            mode,
            durationMs: 180,
            easing: EASE_OUT,
            sidebarKeyframes: [
                {opacity: 0, transform: `translateX(${String(dx)}px)`},
                {opacity: 1, transform: "translateX(0)"},
            ],
            mainKeyframes: [
                {opacity: 0, transform: `translateX(${String(dx)}px)`},
                {opacity: 1, transform: "translateX(0)"},
            ],
            animateSidebarFrame: false,
        };
    }

    // focus（书签聚焦 · 160ms）：外框锁死，内容 0.988 -> 1 极克制微聚焦淡入。
    return {
        mode: "focus",
        durationMs: 160,
        easing: EASE_OUT,
        sidebarKeyframes: [
            {opacity: 0, transform: "scale(0.988)"},
            {opacity: 1, transform: "scale(1)"},
        ],
        mainKeyframes: [
            {opacity: 0, transform: "scale(0.988)"},
            {opacity: 1, transform: "scale(1)"},
        ],
        animateSidebarFrame: false,
    };
}

export interface UseSceneTransitionOptions {
    readonly surfaceRoot: () => HTMLElement | null;
    readonly mode: () => WorkbenchMode | undefined;
    readonly sceneId: () => string | null;
    readonly sceneOrder: () => ReadonlyArray<string>;
    readonly sidebarVisible: () => boolean;
    readonly preference: () => SceneTransitionMode;
    /** 同步切换表面上的网格过渡屏蔽，确保早于 NestedGrid 的 pre-flush watcher 生效。 */
    readonly onSuppressChange?: (suppressed: boolean) => void;
}

export interface SceneTransitionState {
    /** 生效的切景动画档位（系统开启减少动效时自动回退 `"none"`）。 */
    readonly effectiveMode: ComputedRef<SceneTransitionMode>;
    /** 系统是否开启 `prefers-reduced-motion: reduce`。 */
    readonly reducedMotion: Readonly<Ref<boolean>>;
    /** 场景/模式切换瞬间屏蔽 `NestedGrid` 470ms 几何过渡，让布局一步到位无 0px 重长与百次重排。 */
    readonly suppressGridMotion: Readonly<Ref<boolean>>;
    /** 当前是否正在播放切景合成层动画（用于可观测数据属性与测试）。 */
    readonly active: Readonly<Ref<boolean>>;
    /** 最近一次切换的方向。 */
    readonly lastDirection: Readonly<Ref<"forward" | "backward">>;
    /** 最近一次切换的侧栏变化形态。 */
    readonly lastSidebarKind: Readonly<Ref<SidebarTransitionKind>>;
}

function readReducedMotion(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useSceneTransition(options: UseSceneTransitionOptions): SceneTransitionState {
    const reducedMotion = ref(readReducedMotion());
    const effectiveMode = computed<SceneTransitionMode>(() => (reducedMotion.value ? "none" : options.preference()));
    const suppressGridMotion = ref(false);
    const active = ref(false);
    const lastDirection = shallowRef<"forward" | "backward">("forward");
    const lastSidebarKind = shallowRef<SidebarTransitionKind>("none");

    let media: MediaQueryList | null = null;
    const onMediaChange = (event: MediaQueryListEvent): void => {
        reducedMotion.value = event.matches;
    };
    onMounted(() => {
        if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
            media = window.matchMedia("(prefers-reduced-motion: reduce)");
            reducedMotion.value = media.matches;
            media.addEventListener?.("change", onMediaChange);
        }
    });

    const running: Animation[] = [];
    let seq = 0;
    let releaseFrame = 0;
    let activeTimer: ReturnType<typeof setTimeout> | null = null;

    function cancelRunning(): void {
        for (const animation of running.splice(0)) {
            try {
                animation.cancel();
            } catch {
                // 节点已卸载时忽略。
            }
        }
        if (activeTimer !== null) {
            clearTimeout(activeTimer);
            activeTimer = null;
        }
        active.value = false;
    }

    function setSuppressed(next: boolean): void {
        suppressGridMotion.value = next;
        options.onSuppressChange?.(next);
    }

    function releaseSuppress(): void {
        if (releaseFrame) {
            cancelAnimationFrame(releaseFrame);
            releaseFrame = 0;
        }
        if (typeof requestAnimationFrame !== "function") {
            setSuppressed(false);
            return;
        }
        // 等两帧确保切景后首帧与次帧附带尺寸更新（如编辑器头高测量）都一步到位，之后恢复 NestedGrid 正常手工收展过渡。
        releaseFrame = requestAnimationFrame(() => {
            releaseFrame = requestAnimationFrame(() => {
                releaseFrame = 0;
                setSuppressed(false);
            });
        });
    }

    function orderIndex(mode: WorkbenchMode | undefined, sceneId: string | null): number {
        const list = options.sceneOrder();
        if (mode === "ide") return list.length;
        if (sceneId === null) return 0;
        const idx = list.indexOf(sceneId);
        return idx === -1 ? 0 : idx;
    }

    function playOn(elements: ReadonlyArray<HTMLElement>, keyframes: readonly Keyframe[], duration: number, easing: string): void {
        if (keyframes.length === 0) return;
        for (const el of elements) {
            if (typeof el.animate !== "function") continue;
            const animation = el.animate([...keyframes], {duration, easing});
            running.push(animation);
        }
    }

    let prevKey = `${options.mode() ?? "ide"}:${options.sceneId() ?? ""}`;
    let prevIndex = orderIndex(options.mode(), options.sceneId());
    let prevSidebar = options.sidebarVisible();

    // 必须用 flush: "sync"：在 NestedGrid 的 layers watcher 运行 motion.update() 之前先把 suppressGridMotion 打开。
    watch(
        () => `${options.mode() ?? "ide"}:${options.sceneId() ?? ""}`,
        (nextKey) => {
            const nextIndex = orderIndex(options.mode(), options.sceneId());
            const nextSidebar = options.sidebarVisible();
            if (nextKey === prevKey) {
                prevSidebar = nextSidebar;
                return;
            }
            const direction: 1 | -1 = nextIndex >= prevIndex ? 1 : -1;
            const sidebarKind: SidebarTransitionKind = prevSidebar && nextSidebar
                ? "same"
                : !prevSidebar && nextSidebar
                    ? "open"
                    : prevSidebar && !nextSidebar
                        ? "close"
                        : "none";

            prevKey = nextKey;
            prevIndex = nextIndex;
            prevSidebar = nextSidebar;

            lastDirection.value = direction === 1 ? "forward" : "backward";
            lastSidebarKind.value = sidebarKind;

            // 所有 6 档模式（含 drawer/crossfade/none）在切景瞬间都让 NestedGrid 0ms 一步到位，
            // 彻底消灭同有侧栏 0px 重长与动画帧内百次 Layout。
            setSuppressed(true);
            cancelRunning();

            const currentSeq = (seq += 1);
            const spec = resolveSceneTransitionSpec(effectiveMode.value, direction, sidebarKind);

            void nextTick(() => {
                if (currentSeq !== seq) return;
                releaseSuppress();
                if (spec === null) return;

                const root = options.surfaceRoot();
                if (root === null) return;

                const sidebarTargets = spec.animateSidebarFrame
                    ? [...root.querySelectorAll<HTMLElement>('[data-surface-region="sidebar"]:not([inert])')]
                    : [...root.querySelectorAll<HTMLElement>('.nb-grid-content:not([inert]) [data-surface-content-region="sidebar"]')];
                const mainTargets = [
                    ...root.querySelectorAll<HTMLElement>('.nb-grid-content:not([inert]) [data-surface-content-region="main"]'),
                ];

                playOn(sidebarTargets, spec.sidebarKeyframes, spec.durationMs, spec.easing);
                playOn(mainTargets, spec.mainKeyframes, spec.durationMs, spec.easing);

                if (running.length > 0 || spec.durationMs > 0) {
                    active.value = true;
                    activeTimer = setTimeout(() => {
                        if (currentSeq !== seq) return;
                        activeTimer = null;
                        running.length = 0;
                        active.value = false;
                    }, spec.durationMs + 20);
                }
            });
        },
        {flush: "sync"},
    );

    // 侧栏由用户手工开关时同步更新基线，确保下次切景准确判定 hadSidebar。
    watch(
        () => options.sidebarVisible(),
        (visible) => {
            if (!suppressGridMotion.value) prevSidebar = visible;
        },
        {flush: "post"},
    );

    onBeforeUnmount(() => {
        media?.removeEventListener?.("change", onMediaChange);
        cancelRunning();
        if (releaseFrame) {
            cancelAnimationFrame(releaseFrame);
            releaseFrame = 0;
        }
        if (suppressGridMotion.value) setSuppressed(false);
    });

    return {
        effectiveMode,
        reducedMotion,
        suppressGridMotion,
        active,
        lastDirection,
        lastSidebarKind,
    };
}
