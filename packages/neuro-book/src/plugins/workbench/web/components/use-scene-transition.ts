/**
 * 工作台场景与模式切换的 GPU 合成层动画编排（w00076 / t16）：
 *
 * 1. 屏蔽 `NestedGrid` 在切景/切模式期间的 470ms 几何重排（经 `:gesturing` 零 Style Recalc 接管）：
 *    让新布局一步 0ms 到位，彻底消除同有侧栏切换时左栏 0px 重长 bug 与有↔无侧栏时的百次 Layout 风暴；
 * 2. 两段式启动避免“首帧闪终态回跳”和“首帧大绘制吞掉动画时钟”：
 *    在 Vue `nextTick`（首绘之前）立即创建带 `fill: "backwards"` 的 Web Animation 并 `pause()` 锁定在第 0 帧起点；
 *    等首帧 Layout/Paint 完成后的下一帧 `requestAnimationFrame` 再重置 `currentTime = 0` 并 `play()`，
 *    让用户肉眼完整看到从 0% 到 100% 的丝滑曲线；
 * 3. 在切景前后记录主区水平坐标差 `deltaX`，让 `drawer` 档在有↔无侧栏或 `写作 ↔ IDE` 时主区平滑跟位舒展而非硬跳；
 * 4. 系统开启 `prefers-reduced-motion: reduce` 时自动回退为 `none`（无动画直切）。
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

/** `drawer` 模式下主区平滑跟位时的最大水平位移夹取（px），避免大屏跨页平移过远产生眩晕，又彻底消除硬跳感。 */
const DRAWER_MAIN_SHIFT_MAX_PX = 140;

const VALID_MODES: ReadonlySet<string> = new Set<SceneTransitionMode>(["crossfade", "slide", "drawer", "focus", "none"]);

/** 归一化场景切换动画档位：历史或非法值（如已下线的 `"page-lift"`）安全回退为默认 `"crossfade"`。 */
export function normalizeSceneTransitionMode(value: unknown): SceneTransitionMode {
    return typeof value === "string" && VALID_MODES.has(value) ? (value as SceneTransitionMode) : "crossfade";
}

/** 纯函数计算本次切景的 GPU 合成关键帧参数，便于单元测试与逐帧核对。 */
export function resolveSceneTransitionSpec(
    mode: SceneTransitionMode,
    direction: 1 | -1,
    sidebarKind: SidebarTransitionKind,
    mainDeltaX = 0,
): SceneTransitionSpec | null {
    const normalized = normalizeSceneTransitionMode(mode);
    if (normalized === "none") return null;

    if (normalized === "crossfade") {
        return {
            mode: "crossfade",
            durationMs: 200,
            easing: EASE_FADE,
            sidebarKeyframes: [{opacity: 0}, {opacity: 1}],
            mainKeyframes: [{opacity: 0}, {opacity: 1}],
            animateSidebarFrame: false,
        };
    }

    if (normalized === "drawer") {
        const clampedShift = Math.abs(mainDeltaX) > 2
            ? Math.round(Math.sign(mainDeltaX) * Math.min(Math.abs(mainDeltaX), DRAWER_MAIN_SHIFT_MAX_PX))
            : 0;

        if (sidebarKind === "open") {
            // 无→有侧栏：侧栏锁宽平滑推出，主区从原位顺势跟进让位，彻底消除 0ms 硬跳。
            const shift = clampedShift !== 0 ? clampedShift : -96;
            return {
                mode: "drawer",
                durationMs: 260,
                easing: EASE_SPRING,
                sidebarKeyframes: [
                    {transform: "translateX(-100%)", clipPath: "inset(0 0 0 100%)", opacity: 0.25},
                    {transform: "translateX(0)", clipPath: "inset(0 0 0 0%)", opacity: 1},
                ],
                mainKeyframes: [
                    {transform: `translateX(${String(shift)}px)`, opacity: 0.4},
                    {transform: "translateX(0)", opacity: 1},
                ],
                animateSidebarFrame: true,
            };
        }
        if (sidebarKind === "close") {
            // 有→无侧栏：主区从原位平滑向左侧舒展填满，避免瞬间左跳 275px。
            const shift = clampedShift !== 0 ? clampedShift : 96;
            return {
                mode: "drawer",
                durationMs: 260,
                easing: EASE_SPRING,
                sidebarKeyframes: [],
                mainKeyframes: [
                    {transform: `translateX(${String(shift)}px)`, opacity: 0.4},
                    {transform: "translateX(0)", opacity: 1},
                ],
                animateSidebarFrame: false,
            };
        }
        // 同有侧栏（或均无侧栏）：外框 0.00px 绝对静止；写作↔IDE 若伴随活动栏位移动（如 57px），主区同步平滑跟位。
        return {
            mode: "drawer",
            durationMs: 200,
            easing: clampedShift !== 0 ? EASE_SPRING : EASE_FADE,
            sidebarKeyframes: [{opacity: 0}, {opacity: 1}],
            mainKeyframes: clampedShift !== 0
                ? [{transform: `translateX(${String(clampedShift)}px)`, opacity: 0.45}, {transform: "translateX(0)", opacity: 1}]
                : [{opacity: 0}, {opacity: 1}],
            animateSidebarFrame: false,
        };
    }

    if (normalized === "slide") {
        const dx = direction * 28;
        return {
            mode: "slide",
            durationMs: 240,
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

    // focus（书签聚焦 · 220ms）：外框锁死，内容从 scale(0.972) + opacity 0 清晰光学对焦落回 1。
    return {
        mode: "focus",
        durationMs: 220,
        easing: EASE_OUT,
        sidebarKeyframes: [
            {opacity: 0, transform: "scale(0.972)"},
            {opacity: 1, transform: "scale(1)"},
        ],
        mainKeyframes: [
            {opacity: 0, transform: "scale(0.972)"},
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

function readVisibleMainLeft(root: HTMLElement | null): number | null {
    if (root === null) return null;
    const el = root.querySelector<HTMLElement>('.nb-grid-content:not([inert]) [data-surface-content-region="main"]');
    if (el === null) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 ? rect.left : null;
}

export function useSceneTransition(options: UseSceneTransitionOptions): SceneTransitionState {
    const reducedMotion = ref(readReducedMotion());
    const effectiveMode = computed<SceneTransitionMode>(() => (reducedMotion.value ? "none" : normalizeSceneTransitionMode(options.preference())));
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
    let startFrame = 0;
    let activeTimer: ReturnType<typeof setTimeout> | null = null;

    function cancelRunning(): void {
        if (startFrame) {
            cancelAnimationFrame(startFrame);
            startFrame = 0;
        }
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
        // 等两帧确保切景后首帧与次帧附带尺寸更新都一步到位，之后恢复 NestedGrid 正常手工收展过渡。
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

    /**
     * 先按 `fill: "backwards"` 创建并立刻 `pause()` 锁定第 0 帧起点（绝不先闪终态）；
     * 返回本批动画，待首帧渲染完成后在 rAF 里统一把 `currentTime` 归零并 `play()`，防止首帧大耗时吃掉动画进度。
     */
    function stagePaused(elements: ReadonlyArray<HTMLElement>, keyframes: readonly Keyframe[], duration: number, easing: string): Animation[] {
        if (keyframes.length === 0) return [];
        const batch: Animation[] = [];
        for (const el of elements) {
            if (typeof el.animate !== "function") continue;
            const animation = el.animate([...keyframes], {duration, easing, fill: "backwards"});
            if (typeof animation.pause === "function") animation.pause();
            running.push(animation);
            batch.push(animation);
        }
        return batch;
    }

    let prevKey = `${options.mode() ?? "ide"}:${options.sceneId() ?? ""}`;
    let prevIndex = orderIndex(options.mode(), options.sceneId());
    let prevSidebar = options.sidebarVisible();

    // 必须用 flush: "sync"：在 NestedGrid 的 pre-flush watcher 之前屏蔽网格几何过渡，并捕获切景前主区左缘与侧栏状态。
    watch(
        () => `${options.mode() ?? "ide"}:${options.sceneId() ?? ""}`,
        (nextKey) => {
            const nextIndex = orderIndex(options.mode(), options.sceneId());
            if (nextKey === prevKey) {
                prevSidebar = options.sidebarVisible();
                return;
            }
            const direction: 1 | -1 = nextIndex >= prevIndex ? 1 : -1;
            const hadSidebar = prevSidebar;
            const beforeMainLeft = effectiveMode.value === "drawer" ? readVisibleMainLeft(options.surfaceRoot()) : null;

            prevKey = nextKey;
            prevIndex = nextIndex;
            lastDirection.value = direction === 1 ? "forward" : "backward";

            // 所有 5 档模式（含 crossfade/drawer/none）在切景瞬间都让 NestedGrid 0ms 一步到位，
            // 彻底消灭同有侧栏 0px 重长与动画帧内百次 Layout。
            setSuppressed(true);
            cancelRunning();

            const currentSeq = (seq += 1);
            const currentMode = effectiveMode.value;

            void nextTick(() => {
                if (currentSeq !== seq) return;
                // 新场景的侧栏投影在渲染更新后已就绪，此时读取 `sidebarVisible()` 才是新场景的真实状态。
                const hasSidebar = options.sidebarVisible();
                prevSidebar = hasSidebar;
                const sidebarKind: SidebarTransitionKind = hadSidebar && hasSidebar
                    ? "same"
                    : !hadSidebar && hasSidebar
                        ? "open"
                        : hadSidebar && !hasSidebar
                            ? "close"
                            : "none";
                lastSidebarKind.value = sidebarKind;

                releaseSuppress();
                if (currentMode === "none") return;

                const root = options.surfaceRoot();
                if (root === null) return;

                const afterMainLeft = currentMode === "drawer" ? readVisibleMainLeft(root) : null;
                const mainDeltaX = beforeMainLeft !== null && afterMainLeft !== null ? beforeMainLeft - afterMainLeft : 0;
                const spec = resolveSceneTransitionSpec(currentMode, direction, sidebarKind, mainDeltaX);
                if (spec === null) return;

                const sidebarTargets = spec.animateSidebarFrame
                    ? [...root.querySelectorAll<HTMLElement>('[data-surface-region="sidebar"]:not([inert])')]
                    : [...root.querySelectorAll<HTMLElement>('.nb-grid-content:not([inert]) [data-surface-content-region="sidebar"]')];
                const mainTargets = [
                    ...root.querySelectorAll<HTMLElement>('.nb-grid-content:not([inert]) [data-surface-content-region="main"]'),
                ];

                const staged = [
                    ...stagePaused(sidebarTargets, spec.sidebarKeyframes, spec.durationMs, spec.easing),
                    ...stagePaused(mainTargets, spec.mainKeyframes, spec.durationMs, spec.easing),
                ];

                if (staged.length === 0) return;

                active.value = true;
                const beginPlayback = (): void => {
                    if (currentSeq !== seq) return;
                    startFrame = 0;
                    for (const animation of staged) {
                        try {
                            animation.currentTime = 0;
                            if (typeof animation.play === "function") animation.play();
                        } catch {
                            // 节点已卸载时忽略。
                        }
                    }
                    activeTimer = setTimeout(() => {
                        if (currentSeq !== seq) return;
                        activeTimer = null;
                        running.length = 0;
                        active.value = false;
                    }, spec.durationMs + 40);
                };

                if (typeof requestAnimationFrame === "function") {
                    startFrame = requestAnimationFrame(beginPlayback);
                } else {
                    beginPlayback();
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
