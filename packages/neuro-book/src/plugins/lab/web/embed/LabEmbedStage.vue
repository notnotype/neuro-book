<script setup lang="ts">
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onErrorCaptured,
    onMounted,
    provide,
    ref,
    shallowRef,
    toRaw,
    useId,
    watch,
    type Component,
} from "vue";
import {provideTeleportTarget} from "@notnotype/nb-ui/composables";

import {deriveDisplayMode, type LabDisplayMode} from "../component-index-model";
import {draftFixtures} from "../drafts";
import {findLabFixture, labFixtures} from "../fixtures";
import {describeNode} from "../inspect";
import {installLabDebugApi} from "../lab-debug";
import {LAB_CONTROLS_REGISTER, LAB_DATA_SINK, LAB_EVENT_SINK, LAB_INPUT_SINK} from "../lab-event-sink";
import type {LabSceneInput} from "../lab-subject";
import {
    LAB_DEFAULT_COLORWAY,
    LAB_DEFAULT_THEME,
    applyLabTheme,
    clearLabTheme,
    labColorwayMeta,
    labThemes,
} from "../lab-theme";
import {parseLabViewport} from "../lab-url";
import {LAB_DEFAULT_BACKDROP, labBackdrops} from "../stage-backdrops";
import {createLabHighlightOverlay} from "./highlight-overlay";
import type {LabEmbedCommand, LabEmbedErrorKind, LabEmbedEvent, LabEmbedProbeNode} from "./protocol";

/**
 * Lab 裸舞台嵌入视图（`/lab?embed=1`）：
 * - 放在 `plugins/lab/web/embed/` 下，避免被 `component-index.ts` 误扫为待测组件；
 * - 跳过 `bootWindowUi`、工作台与 4218 RPC，仅按 URL 动态加载当前目标单个 fixture；
 * - 首帧同步写入主题与配色（零偏好读取遮罩闪烁），支持父帧 `nb-lab:set-state` 无刷新切换；
 * - 观测舞台内容、居中浮层落点（`data-lab-overlay-root`）与 `document.body` 下活跃 Reka Popper，
 *   通过 `nb-lab:resize` 实时托底避免下拉/弹窗被 iframe 底边裁切。
 */

const props = defineProps<{
    /** 可选初始查询串（单测注入用；缺省取 `window.location.search`）。 */
    initialSearch?: string;
}>();

const CONTAINED_OVERLAY_MIN_HEIGHT = 560;
const FILL_DEFAULT_HEIGHT = 560;
const MAX_EMBED_HEIGHT = 2400;
const MONOTONIC_GROWTH_LIMIT = 6;
const POPPER_BOTTOM_MARGIN = 16;
const POPPER_SELECTOR = '[data-reka-popper-content-wrapper], [role="dialog"], [role="menu"], [role="listbox"]';

const validThemeIds = new Set(labThemes.map((theme) => theme.manifest.id));
const validBackdropIds = new Set(labBackdrops.map((item) => item.id));

function resolveColorway(raw: string | null | undefined, fallback: string): string {
    if (!raw) return fallback;
    if (raw === "light" || raw === "dark") {
        const matched = Object.entries(labColorwayMeta).find(([, meta]) => meta.appearance === raw)?.[0];
        return matched ?? fallback;
    }
    return raw in labColorwayMeta ? raw : fallback;
}

function resolveTheme(raw: string | null | undefined, fallback: string): string {
    return raw && validThemeIds.has(raw) ? raw : fallback;
}

function resolveBackdrop(raw: string | null | undefined, fallback: string): string {
    return raw && validBackdropIds.has(raw) ? raw : fallback;
}

function readInitialParams(): URLSearchParams {
    const search = props.initialSearch ?? (typeof window === "undefined" ? "" : window.location.search);
    return new URLSearchParams(search);
}

const initialParams = readInitialParams();
const embedId = ref(initialParams.get("embedId") ?? "");
const componentName = ref(initialParams.get("c") ?? initialParams.get("component") ?? "");
const requestedScene = ref(initialParams.get("s") ?? initialParams.get("scene") ?? "");
const viewportParam = ref(initialParams.get("vp") ?? "free");
const themeId = ref(resolveTheme(initialParams.get("theme"), LAB_DEFAULT_THEME));
const colorwayId = ref(resolveColorway(initialParams.get("cw"), LAB_DEFAULT_COLORWAY));
const backdrop = ref(resolveBackdrop(initialParams.get("bg"), LAB_DEFAULT_BACKDROP));

// 首帧同步应用主题，不等待任何异步存储，避免白屏/亮暗闪烁。
applyLabTheme(themeId.value, colorwayId.value, {immediate: true});

const overlayId = useId();
// 居中类浮层（ModalDialog / AlertDialog / Drawer）传送到舞台内层，遮罩铺满画布。
provideTeleportTarget(`[data-lab-overlay-root="${overlayId}"]`, {contained: true});

const rootRef = ref<HTMLElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const overlayRootRef = ref<HTMLElement | null>(null);
const overlayReady = ref(false);
const hasContainedOverlay = ref(false);
const highlightOverlay = createLabHighlightOverlay({
    getStageRoot: () => stageRef.value,
    getOverlayRoot: () => overlayRootRef.value,
});

const fixtureComponent = shallowRef<Component | null>(null);
const fixtureLoading = ref(false);
const loadError = ref<{kind: LabEmbedErrorKind; message: string} | null>(null);
const runtimeError = ref<string | null>(null);
const sceneInput = ref<LabSceneInput | undefined>(undefined);
const reloadNonce = ref(0);

const fixture = computed(() => (componentName.value ? findLabFixture(componentName.value) : null));
const displayMode = ref<LabDisplayMode>(
    fixture.value?.draft?.displayMode ?? (componentName.value ? deriveDisplayMode(componentName.value) : "tight"),
);

const activeSceneId = computed(() => {
    const scenes = fixture.value?.scenes ?? [];
    if (scenes.length === 0) return "";
    if (requestedScene.value && scenes.some((item) => item.id === requestedScene.value)) {
        return requestedScene.value;
    }
    return scenes[0]!.id;
});

const activeScene = computed(() => fixture.value?.scenes.find((item) => item.id === activeSceneId.value) ?? null);
const parsedViewport = computed(() => parseLabViewport(viewportParam.value) ?? {width: 0, height: 0});
const fillDefaultHeight = computed(() => Math.max(FILL_DEFAULT_HEIGHT, fixture.value?.defaultHeight ?? 0));

const canvasStyle = computed<Record<string, string>>(() => {
    const style: Record<string, string> = {};
    const {width, height} = parsedViewport.value;
    if (width > 0) {
        style.width = `${width}px`;
        style.maxWidth = "100%";
        style.marginInline = "auto";
    } else {
        style.width = "100%";
    }
    if (hasContainedOverlay.value) {
        const target = Math.max(height, CONTAINED_OVERLAY_MIN_HEIGHT);
        style.minHeight = `${target}px`;
        if (displayMode.value === "fill") style.height = `${target}px`;
    } else if (height > 0) {
        style.minHeight = `${height}px`;
        if (displayMode.value === "fill") style.height = `${height}px`;
    } else if (displayMode.value === "fill") {
        style.minHeight = `${fillDefaultHeight.value}px`;
        style.height = `${fillDefaultHeight.value}px`;
    }
    return style;
});

function postToParent(event: LabEmbedEvent): void {
    if (typeof window === "undefined" || window.parent === window) return;
    window.parent.postMessage(event, "*");
}

function snapshot(value: unknown): unknown {
    try {
        return structuredClone(toRaw(value));
    } catch {
        try {
            return JSON.parse(JSON.stringify(value));
        } catch {
            return String(value);
        }
    }
}

provide(LAB_EVENT_SINK, () => undefined);
provide(LAB_DATA_SINK, () => undefined);
provide(LAB_CONTROLS_REGISTER, () => undefined);
provide(LAB_INPUT_SINK, (layer, key, value) => {
    sceneInput.value = {
        ...sceneInput.value,
        [layer]: {...sceneInput.value?.[layer], [key]: snapshot(value)},
    };
});

watch([themeId, colorwayId], ([nextTheme, nextColorway]) => {
    applyLabTheme(nextTheme, nextColorway, {immediate: true});
    highlightOverlay.syncAppearance();
});

let loadToken = 0;
let lastReportedResize = "";
let lastReportedRequiredHeight = 0;
let monotonicGrowthStreak = 0;
let measureFrame: number | null = null;
let lastOpenOverlay = false;

function resetGrowthBreaker(): void {
    monotonicGrowthStreak = 0;
    lastReportedRequiredHeight = 0;
    lastReportedResize = "";
}

async function loadFixtureComponent(): Promise<void> {
    const token = ++loadToken;
    runtimeError.value = null;
    loadError.value = null;
    fixtureComponent.value = null;

    if (!componentName.value) {
        loadError.value = {kind: "not-found", message: "缺少目标组件名（URL 参数 c）"};
        postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "not-found", message: loadError.value.message});
        return;
    }

    const foundFixture = fixture.value;
    if (!foundFixture || foundFixture.scenes.length === 0) {
        // 仅在找不到 fixture 时按需懒加载完整组件索引，给精确的 not-found / blocked / no-fixture 诊断，
        // 正常场景完全避免加载 300+ 个 eager Markdown 组件文档。
        const {findLabComponent} = await import("../component-index");
        if (token !== loadToken) return;
        const foundEntry = findLabComponent(componentName.value);
        if (!foundEntry) {
            const message = `Lab 索引里找不到组件「${componentName.value}」`;
            loadError.value = {kind: "not-found", message};
            postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "not-found", message});
            return;
        }
        if (!foundEntry.mountable) {
            const message = foundEntry.blockedReason || `组件「${foundEntry.name}」因能力标签约束不能在 Lab 独立挂载`;
            loadError.value = {kind: "blocked", message};
            postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "blocked", message});
            return;
        }
        const message = `组件「${foundEntry.name}」尚未登记可用的 Lab 场景`;
        loadError.value = {kind: "no-fixture", message};
        postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "no-fixture", message});
        return;
    }

    displayMode.value = foundFixture.draft?.displayMode ?? deriveDisplayMode(componentName.value);
    resetGrowthBreaker();

    fixtureLoading.value = true;
    try {
        const loaded = await foundFixture.load();
        if (token !== loadToken) return;
        fixtureComponent.value = loaded;
        sceneInput.value = structuredClone(activeScene.value?.input);
    } catch (error) {
        if (token !== loadToken) return;
        const message = error instanceof Error ? error.message : String(error);
        loadError.value = {kind: "load-failed", message};
        postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "load-failed", message});
    } finally {
        if (token === loadToken) {
            fixtureLoading.value = false;
        }
    }

    if (token === loadToken && fixtureComponent.value !== null) {
        await nextTick();
        notifyReady();
        scheduleMeasure();
    }
}

watch(componentName, () => {
    void loadFixtureComponent();
}, {immediate: true});

watch([activeSceneId, reloadNonce], () => {
    runtimeError.value = null;
    sceneInput.value = structuredClone(activeScene.value?.input);
    if (fixtureComponent.value !== null) {
        void nextTick(() => {
            notifyReady();
            scheduleMeasure();
            highlightOverlay.reapply();
        });
    }
});

onErrorCaptured((error) => {
    const message = error instanceof Error ? error.message : String(error);
    runtimeError.value = message;
    postToParent({type: "nb-lab:error", embedId: embedId.value, kind: "runtime-error", message});
    scheduleMeasure();
    return false;
});

function isVisibleElement(el: HTMLElement): boolean {
    if (el.hidden || el.getAttribute("aria-hidden") === "true" || el.getAttribute("data-state") === "closed") return false;
    const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
    if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}

function isFullViewportFixedOverlay(el: HTMLElement): boolean {
    if (typeof window === "undefined" || typeof getComputedStyle !== "function") return false;
    const vh = window.innerHeight;
    if (!(vh > 0)) return false;
    const style = getComputedStyle(el);
    if (style.position !== "fixed") return false;
    const rect = el.getBoundingClientRect();
    return rect.height >= vh - 2;
}

function clampEmbedHeight(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(MAX_EMBED_HEIGHT, Math.ceil(value));
}

function computeHeights(): {contentHeight: number; hasOpenOverlay: boolean; requiredHeight: number} {
    const stageEl = stageRef.value;
    const rootEl = rootRef.value;
    const overlayEl = overlayRootRef.value;

    const stageRect = stageEl?.getBoundingClientRect();
    const measuredStage = stageEl
        ? Math.max(stageEl.scrollHeight, Math.ceil(stageRect?.height ?? 0))
        : Math.ceil(rootEl?.scrollHeight ?? 0);
    const paddingY = rootEl && typeof getComputedStyle === "function"
        ? (Number.parseFloat(getComputedStyle(rootEl).paddingTop) || 0) + (Number.parseFloat(getComputedStyle(rootEl).paddingBottom) || 0)
        : 0;
    const explicitHeight = parsedViewport.value.height;
    const baseFloor = explicitHeight > 0 ? explicitHeight : (displayMode.value === "fill" ? fillDefaultHeight.value : 0);
    const contentHeight = clampEmbedHeight(Math.max(Math.ceil(measuredStage + paddingY), baseFloor));

    let requiredHeight = contentHeight;
    let hasOpenOverlay = false;

    const containedNow = Boolean(overlayEl && overlayEl.childElementCount > 0);
    if (hasContainedOverlay.value !== containedNow) {
        hasContainedOverlay.value = containedNow;
    }
    if (overlayEl && containedNow) {
        hasOpenOverlay = true;
        requiredHeight = Math.max(requiredHeight, CONTAINED_OVERLAY_MIN_HEIGHT);
        for (const child of overlayEl.querySelectorAll<HTMLElement>("*")) {
            if (!isVisibleElement(child)) continue;
            if (isFullViewportFixedOverlay(child)) {
                requiredHeight = Math.max(requiredHeight, CONTAINED_OVERLAY_MIN_HEIGHT);
                continue;
            }
            const bottom = clampEmbedHeight(child.getBoundingClientRect().bottom + POPPER_BOTTOM_MARGIN);
            if (bottom > requiredHeight) requiredHeight = bottom;
        }
    }

    if (typeof document !== "undefined" && document.body) {
        for (const el of document.body.querySelectorAll<HTMLElement>(POPPER_SELECTOR)) {
            if (stageEl?.contains(el)) continue;
            if (!isVisibleElement(el)) continue;
            hasOpenOverlay = true;
            if (isFullViewportFixedOverlay(el)) {
                requiredHeight = Math.max(requiredHeight, CONTAINED_OVERLAY_MIN_HEIGHT);
                continue;
            }
            const bottom = clampEmbedHeight(el.getBoundingClientRect().bottom + POPPER_BOTTOM_MARGIN);
            if (bottom > requiredHeight) requiredHeight = bottom;
        }
    }

    return {contentHeight, hasOpenOverlay, requiredHeight: clampEmbedHeight(requiredHeight)};
}

function reportResizeNow(): void {
    measureFrame = null;
    const metrics = computeHeights();
    lastOpenOverlay = metrics.hasOpenOverlay;
    if (lastReportedRequiredHeight > 0 && metrics.requiredHeight > lastReportedRequiredHeight) {
        const vh = typeof window === "undefined" ? 0 : window.innerHeight;
        // 若高度紧贴视口并持续小幅单调递增（典型 100vh / fixed inset-0 反馈环），连续 6 次后熔断。
        if (vh > 0 && Math.abs(metrics.requiredHeight - vh) <= 64) {
            monotonicGrowthStreak += 1;
            if (monotonicGrowthStreak >= MONOTONIC_GROWTH_LIMIT) return;
        } else {
            monotonicGrowthStreak = 0;
        }
    } else if (metrics.requiredHeight < lastReportedRequiredHeight) {
        monotonicGrowthStreak = 0;
    }
    const key = `${metrics.contentHeight}:${metrics.hasOpenOverlay ? 1 : 0}:${metrics.requiredHeight}`;
    if (key === lastReportedResize) return;
    lastReportedResize = key;
    lastReportedRequiredHeight = metrics.requiredHeight;
    postToParent({
        type: "nb-lab:resize",
        embedId: embedId.value,
        contentHeight: metrics.contentHeight,
        hasOpenOverlay: metrics.hasOpenOverlay,
        requiredHeight: metrics.requiredHeight,
    });
}

function scheduleMeasure(): void {
    if (measureFrame !== null) return;
    if (typeof requestAnimationFrame === "function") {
        measureFrame = requestAnimationFrame(reportResizeNow);
    } else {
        reportResizeNow();
    }
}

function notifyReady(): void {
    const foundFixture = fixture.value;
    if (!foundFixture) return;
    const {requiredHeight} = computeHeights();
    postToParent({
        type: "nb-lab:ready",
        embedId: embedId.value,
        component: componentName.value,
        scene: activeSceneId.value,
        scenes: foundFixture.scenes.map(({id, label}) => ({id, label})),
        displayMode: displayMode.value,
        height: requiredHeight,
    });
}

function nearestHtmlElement(el: Element | null): HTMLElement | null {
    let cur: Element | null = el;
    while (cur !== null) {
        if (cur instanceof HTMLElement) return cur;
        cur = cur.parentElement;
    }
    return null;
}

function probeElementAt(x: number, y: number): LabEmbedProbeNode | null {
    if (typeof document === "undefined" || typeof document.elementFromPoint !== "function") return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const hit = nearestHtmlElement(document.elementFromPoint(x, y));
    if (hit === null) return null;
    if (hit.closest("[data-lab-embed-error], [data-lab-embed-loading]")) return null;
    const inStage = stageRef.value !== null && stageRef.value.contains(hit) && hit !== stageRef.value;
    const inOverlay = overlayRootRef.value !== null && overlayRootRef.value.contains(hit) && hit !== overlayRootRef.value;
    const inPopper = hit.closest(POPPER_SELECTOR) !== null;
    if (!inStage && !inOverlay && !inPopper) return null;
    const rect = hit.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const info = describeNode(hit);
    return {
        componentName: info.componentName,
        ...(info.hostComponentName ? {hostComponentName: info.hostComponentName} : {}),
        selector: info.selector,
        tag: info.tag,
        ...(info.text ? {text: info.text} : {}),
        rect: {
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
        },
    };
}

function onParentMessage(event: MessageEvent): void {
    if (typeof window !== "undefined" && window.parent !== window && event.source !== window.parent) return;
    const data = event.data as LabEmbedCommand | null;
    if (typeof data !== "object" || data === null) return;

    if (data.type === "nb-lab:clear-highlight") {
        if (embedId.value !== "" && typeof data.embedId === "string" && data.embedId !== "" && data.embedId !== embedId.value) return;
        highlightOverlay.clear();
        return;
    }

    if (data.type === "nb-lab:highlight") {
        if (embedId.value !== "" && typeof data.embedId === "string" && data.embedId !== "" && data.embedId !== embedId.value) return;
        const matchedCount = highlightOverlay.highlight({
            selector: data.selector,
            label: data.label,
            pinned: data.pinned,
            scrollIntoView: data.scrollIntoView,
            scale: data.scale,
        });
        if (data.selector !== null && data.selector.trim() !== "") {
            postToParent({
                type: "nb-lab:highlight-result",
                embedId: embedId.value,
                ...(typeof data.requestId === "string" ? {requestId: data.requestId} : {}),
                matchedCount,
            });
        }
        return;
    }

    if (embedId.value !== "" && data.embedId !== embedId.value) return;

    if (data.type === "nb-lab:set-state") {
        resetGrowthBreaker();
        if (typeof data.theme === "string") themeId.value = resolveTheme(data.theme, themeId.value);
        if (typeof data.cw === "string") colorwayId.value = resolveColorway(data.cw, colorwayId.value);
        if (typeof data.vp === "string") viewportParam.value = data.vp;
        if (typeof data.backdrop === "string") backdrop.value = resolveBackdrop(data.backdrop, backdrop.value);
        if (typeof data.scene === "string" && fixture.value?.scenes.some((item) => item.id === data.scene)) {
            requestedScene.value = data.scene;
        }
        void nextTick(scheduleMeasure);
        return;
    }

    if (data.type === "nb-lab:reload") {
        reloadNonce.value += 1;
        if (loadError.value !== null) {
            void loadFixtureComponent();
        }
        return;
    }

    if (data.type === "nb-lab:probe") {
        const node = probeElementAt(data.x, data.y);
        postToParent({type: "nb-lab:probe-result", embedId: embedId.value, node});
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const {hasOpenOverlay} = computeHeights();
    if (hasOpenOverlay || lastOpenOverlay) return;
    postToParent({type: "nb-lab:escape", embedId: embedId.value});
}

let resizeObserver: ResizeObserver | null = null;
let overlayObserver: MutationObserver | null = null;
let bodyObserver: MutationObserver | null = null;
let uninstallDebugApi: (() => void) | null = null;

onMounted(() => {
    overlayReady.value = true;
    window.addEventListener("message", onParentMessage);
    window.addEventListener("keydown", onKeydown);

    uninstallDebugApi = installLabDebugApi({
        state: () => ({
            component: componentName.value,
            scene: activeSceneId.value,
            ready: !fixtureLoading.value && fixtureComponent.value !== null && loadError.value === null && runtimeError.value === null,
            loadError: loadError.value?.message ?? runtimeError.value ?? "",
            canvas: parsedViewport.value,
            themeId: themeId.value,
            colorwayId: colorwayId.value,
        }),
        components: () => labFixtures.map((f) => f.component),
        scenes: (comp) => (findLabFixture(comp ?? componentName.value)?.scenes ?? []).map(({id, label}) => ({id, label})),
        drafts: () => draftFixtures.map((f) => f.component),
    });

    if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => scheduleMeasure());
        if (stageRef.value) resizeObserver.observe(stageRef.value);
        if (rootRef.value) resizeObserver.observe(rootRef.value);
        if (overlayRootRef.value) resizeObserver.observe(overlayRootRef.value);
    }

    if (typeof MutationObserver !== "undefined") {
        if (overlayRootRef.value) {
            overlayObserver = new MutationObserver(() => scheduleMeasure());
            overlayObserver.observe(overlayRootRef.value, {childList: true, subtree: true, attributes: true});
        }
        if (document.body) {
            bodyObserver = new MutationObserver(() => scheduleMeasure());
            bodyObserver.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["style", "data-state", "hidden", "class"],
            });
        }
    }

    scheduleMeasure();
});

onBeforeUnmount(() => {
    if (measureFrame !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(measureFrame);
        measureFrame = null;
    }
    window.removeEventListener("message", onParentMessage);
    window.removeEventListener("keydown", onKeydown);
    resizeObserver?.disconnect();
    overlayObserver?.disconnect();
    bodyObserver?.disconnect();
    highlightOverlay.destroy();
    uninstallDebugApi?.();
    clearLabTheme();
});
</script>

<template>
    <div
        ref="rootRef"
        class="nb-lab-embed-root"
        :class="`nb-lab-embed-bg--${backdrop}`"
        data-lab-embed-stage="true"
        :data-lab-component="componentName"
        :data-lab-scene="activeSceneId"
    >
        <div
            class="nb-lab-embed-canvas relative"
            data-lab-canvas
            :class="`nb-lab-embed-canvas--${displayMode}`"
            :style="canvasStyle"
        >
            <div ref="stageRef" class="nb-lab-embed-content" data-lab-stage>
                <div v-if="loadError !== null || runtimeError !== null" class="nb-lab-embed-error" role="alert" data-lab-embed-error>
                    <p class="nb-lab-embed-error__title">
                        {{ loadError !== null ? "组件无法挂载" : "组件运行出错" }}
                    </p>
                    <p class="nb-lab-embed-error__message">
                        {{ loadError?.message ?? runtimeError }}
                    </p>
                </div>
                <div v-else-if="fixtureLoading" class="nb-lab-embed-loading" role="status" data-lab-embed-loading>
                    正在加载场景…
                </div>
                <component
                    :is="fixtureComponent"
                    v-else-if="overlayReady && fixtureComponent !== null"
                    :key="`${componentName}:${activeSceneId}:${reloadNonce}`"
                    :scene="activeSceneId"
                    :input="sceneInput"
                />
            </div>

            <div ref="overlayRootRef" class="nb-lab-embed-overlay" :data-lab-overlay-root="overlayId"></div>
        </div>
    </div>
</template>

<style scoped>
.nb-lab-embed-root {
    min-height: 100%;
    width: 100%;
    box-sizing: border-box;
    padding: var(--space-4);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    letter-spacing: var(--tracking-ui);
    line-height: var(--leading-ui);
}

.nb-lab-embed-canvas {
    min-width: 0;
    box-sizing: border-box;
}

.nb-lab-embed-canvas--fill {
    display: flex;
    flex-direction: column;
}

.nb-lab-embed-canvas--fill > .nb-lab-embed-content {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    height: 100%;
}

.nb-lab-embed-content {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
}

.nb-lab-embed-overlay {
    position: absolute;
    inset: 0;
    z-index: 20;
    pointer-events: none;
    container-type: size;
    contain: layout;
}

.nb-lab-embed-overlay > :deep(*) {
    pointer-events: auto;
}

.nb-lab-embed-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 120px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nb-lab-embed-error {
    padding: var(--space-4);
    border: var(--border-w) solid color-mix(in srgb, var(--status-danger) 35%, var(--divider));
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-danger) 7%, var(--bg-panel));
    color: var(--text-main);
}

.nb-lab-embed-error__title {
    margin: 0 0 var(--space-1);
    font-weight: 600;
    color: var(--status-danger);
}

.nb-lab-embed-error__message {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* ——— 舞台底材质 ——— */

.nb-lab-embed-bg--panel {
    background: var(--panel-surface, var(--bg-panel));
}

.nb-lab-embed-bg--page {
    background: var(--bg-main);
}

.nb-lab-embed-bg--none {
    background: transparent;
}

.nb-lab-embed-bg--theme {
    background-color: var(--bg-main);
    background-image: var(--window-backdrop, none);
    background-size: cover;
    background-position: center;
}

.nb-lab-embed-bg--checker {
    background-color: var(--bg-main);
    background-image:
        linear-gradient(45deg, color-mix(in srgb, var(--text-main) 10%, transparent) 25%, transparent 25%),
        linear-gradient(-45deg, color-mix(in srgb, var(--text-main) 10%, transparent) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, color-mix(in srgb, var(--text-main) 10%, transparent) 75%),
        linear-gradient(-45deg, transparent 75%, color-mix(in srgb, var(--text-main) 10%, transparent) 75%);
    background-size: 16px 16px;
    background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.nb-lab-embed-bg--grid {
    background-color: var(--panel-surface, var(--bg-panel));
    background-image: radial-gradient(color-mix(in srgb, var(--text-main) 14%, transparent) 1.2px, transparent 1.2px);
    background-size: 18px 18px;
}

.nb-lab-embed-bg--mesh {
    background-color: var(--panel-surface, var(--bg-panel));
    background-image:
        radial-gradient(at 10% 20%, color-mix(in srgb, var(--accent-main) 32%, transparent) 0, transparent 50%),
        radial-gradient(at 85% 15%, color-mix(in srgb, var(--status-info) 35%, transparent) 0, transparent 50%),
        radial-gradient(at 50% 85%, color-mix(in srgb, var(--status-warning) 28%, transparent) 0, transparent 50%),
        radial-gradient(at 90% 85%, color-mix(in srgb, var(--accent-main) 30%, transparent) 0, transparent 50%);
}

.nb-lab-embed-bg--light {
    background: #ffffff;
}

.nb-lab-embed-bg--dark {
    background: #000000;
}
</style>
