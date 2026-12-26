<script setup lang="ts">
/**
 * IDE 模式全书剧情准全屏沉浸大画布浮层（同名 .md）：
 * 直接挂载真实 `StoryBeatNet` 与 `StoryBeatArrange`，共用窗口级 `PlotBeatsSharedStore`，
 * 不打乱底层正文编辑器标签与分屏布局，支持秒切三视图、移至标签页、右分屏对照与 Esc 无痛退回光标。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {Splitter, type SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {Button, IconButton, SegmentedControl, type SegmentedControlOption, type SegmentedControlValue} from "@notnotype/nb-ui/components";
import {useOpenOverlay} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";
import {NB_MODAL_POPOVER_Z_INDEX, NB_POPOVER_Z_INDEX, NB_Z_INDEX} from "@notnotype/nb-ui/theme";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotCanvasMode, PlotCanvasOverlayController} from "../../beats/canvas-overlay";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatArrange from "./StoryBeatArrange.vue";
import StoryBeatNet from "./StoryBeatNet.vue";

defineOptions({name: "PlotCanvasOverlay"});

const props = defineProps<{
    reads: CanonReads;
    beatsStore: PlotBeatsSharedStore;
    controller: PlotCanvasOverlayController;
    /** 移至常规编辑器标签页（单视图开单页，双视图对照走原生双分屏）。 */
    onMoveToTab: (mode: PlotCanvasMode) => void;
    /** 在当前正文右侧分屏打开当前视图。 */
    onOpenSplitRight: (mode: PlotCanvasMode) => void;
}>();

// 浮层内部打开的下拉、气泡与浮窗必须压在浮层自身之上，遵守 nb-ui 叠放层级协议。
provide(NB_POPOVER_Z_INDEX, NB_MODAL_POPOVER_Z_INDEX);

const text = usePlotText();
const port = useText();

const dialogRef = ref<HTMLElement | null>(null);
const headLeftRef = ref<HTMLElement | null>(null);
const headRightRef = ref<HTMLElement | null>(null);
const fusedStartPad = ref(232);
const fusedEndPad = ref(108);
/** 壳宽不足 760px（如窄屏 / 390px）时退出单层悬浮融合，避免左右浮层挤压子视图顶栏。 */
const shellWide = ref(true);

const isOpen = computed(() => props.controller.open.value);
useOpenOverlay(() => isOpen.value);
const mode = computed(() => props.controller.mode.value);
const hasBanner = computed(() => props.beatsStore.error.value !== null || readonlyReason.value !== null);
/** 快照就绪、无提示横幅、壳宽足够且处于单视图时，把浮层模式切换与动作以零卸载悬浮层融合进子视图的 44px 顶栏，避免双层 86px 顶栏同时保持切换焦点稳定。 */
const fusedSingleHead = computed(
    () => shellWide.value && props.reads.connection.value !== "no-project" && props.beatsStore.snapshot.value !== null && mode.value !== "dual" && !hasBanner.value,
);

const shellStyle = computed(() => (
    fusedSingleHead.value
        ? {
            "--pco-head-start-pad": `${fusedStartPad.value}px`,
            "--pco-head-end-pad": `${fusedEndPad.value}px`,
        }
        : undefined
));

let headObserver: ResizeObserver | null = null;
function measureFusedHead(): void {
    const shellW = dialogRef.value?.clientWidth ?? 0;
    if (shellW > 0) shellWide.value = shellW >= 760;
    const leftW = headLeftRef.value?.offsetWidth ?? 0;
    const rightW = headRightRef.value?.offsetWidth ?? 0;
    if (leftW > 0) fusedStartPad.value = Math.ceil(leftW) + 24;
    if (rightW > 0) fusedEndPad.value = Math.ceil(rightW) + 24;
}
watch([isOpen, fusedSingleHead], () => {
    if (!isOpen.value) return;
    void nextTick(() => {
        measureFusedHead();
        headObserver?.disconnect();
        if (typeof ResizeObserver === "function") {
            headObserver = new ResizeObserver(measureFusedHead);
            if (dialogRef.value) headObserver.observe(dialogRef.value);
            if (headLeftRef.value) headObserver.observe(headLeftRef.value);
            if (headRightRef.value) headObserver.observe(headRightRef.value);
        }
    });
});

const modeOptions = computed<SegmentedControlOption[]>(() => [
    {value: "causal-net", label: text("overlay.modeCausalNet")},
    {value: "arrange", label: text("overlay.modeArrange")},
    {value: "dual", label: text("overlay.modeDual")},
]);

const dualPanels = computed<SplitterPanelConfig[]>(() => [
    {id: "causal-net", label: text("overlay.modeCausalNet"), sizing: "weight", minSizePx: 320, defaultSizePx: 600},
    {id: "arrange", label: text("overlay.modeArrange"), sizing: "weight", minSizePx: 320, defaultSizePx: 600},
]);

const initialWorld = computed(() => props.controller.worldId.value || props.reads.line.value || MAIN_LINE);

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return text("overlay.offlineReadonly");
    return null;
});

const isReadonly = computed(() => readonlyReason.value !== null);

watch(
    isOpen,
    (opened) => {
        if (!opened) return;
        if (props.reads.connection.value !== "no-project") {
            void props.beatsStore.ensureLoaded();
        }
        void nextTick(() => {
            // 打开后将键盘焦点迎入浮层容器，使 Esc 可立即生效而不落在底下正文编辑器里。
            dialogRef.value?.focus({preventScroll: true});
        });
    },
    {immediate: true},
);

watch(
    () => props.reads.connection.value,
    (conn) => {
        if (isOpen.value && conn === "online" && props.beatsStore.snapshot.value === null) {
            void props.beatsStore.ensureLoaded();
        }
    },
);

function isEditableElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    return target.closest("[contenteditable='true']") !== null;
}

function isVisiblePopup(el: Element): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (el.hidden || el.getAttribute("aria-hidden") === "true" || el.getAttribute("data-state") === "closed") return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
}

function hasHigherPopupOpen(): boolean {
    if (typeof document === "undefined") return false;
    // 浮层内部的行内新建/改名、编辑视角窗口、菜单或命令面板处于打开状态时，Esc 交由它们优先处理。
    const selectors = [
        "[data-ba-pov-win]",
        "[data-bn-typing]",
        "[data-ba-rename]",
        "[role='menu']",
        "[data-nb-quick-pick]",
        "[role='alertdialog']",
    ];
    for (const sel of selectors) {
        const nodes = document.querySelectorAll(sel);
        for (const node of nodes) {
            if (isVisiblePopup(node)) return true;
        }
    }
    const dialogs = document.querySelectorAll("[role='dialog']");
    for (const el of dialogs) {
        if (el === dialogRef.value || el.contains(dialogRef.value)) continue;
        if (!props.beatsStore.editWindow.value.open && el.closest("[data-bn-edit]") !== null) continue;
        if (isVisiblePopup(el)) return true;
    }
    return false;
}

function onWindowKeydown(ev: KeyboardEvent): void {
    if (!isOpen.value) return;
    if (ev.key !== "Escape" || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.defaultPrevented) return;
    if (isEditableElement(ev.target) || isEditableElement(document.activeElement)) return;
    if (props.beatsStore.editWindow.value.open) {
        ev.preventDefault();
        props.beatsStore.closeBeatEditor();
        return;
    }
    if (hasHigherPopupOpen()) return;
    ev.preventDefault();
    props.controller.closeOverlay({restoreFocus: true});
}

onMounted(() => {
    window.addEventListener("keydown", onWindowKeydown);
});

onBeforeUnmount(() => {
    window.removeEventListener("keydown", onWindowKeydown);
    headObserver?.disconnect();
});

function handleScrimClick(): void {
    if (props.beatsStore.editWindow.value.open) {
        props.beatsStore.closeBeatEditor();
        return;
    }
    if (hasHigherPopupOpen()) return;
    props.controller.closeOverlay({restoreFocus: true});
}

function handleModeChange(next: SegmentedControlValue): void {
    if (next === "causal-net" || next === "arrange" || next === "dual") {
        props.controller.setMode(next);
    }
}

function handleMoveToTab(): void {
    const current = mode.value;
    props.controller.closeOverlay({restoreFocus: false});
    props.onMoveToTab(current);
}

function handleSplitRight(): void {
    const current = mode.value;
    props.controller.closeOverlay({restoreFocus: false});
    props.onOpenSplitRight(current);
}

function handleClose(): void {
    props.controller.closeOverlay({restoreFocus: true});
}

function handleNetOpenArrange(chapterId?: string): void {
    if (chapterId) props.beatsStore.requestChapterJump(chapterId);
    if (mode.value !== "dual") props.controller.setMode("arrange");
}

function handleArrangeOpenNet(beatId: string | null): void {
    if (beatId) props.beatsStore.requestBeatJump(beatId);
    if (mode.value !== "dual") props.controller.setMode("causal-net");
}
</script>

<template>
    <Teleport to="body">
        <Transition name="pco-fade">
            <div
                v-if="isOpen"
                class="pco-scrim"
                :style="{zIndex: NB_Z_INDEX.dialog}"
                data-plot-canvas-overlay
                @pointerdown.self="handleScrimClick"
            >
                <section
                    ref="dialogRef"
                    class="pco-shell"
                    :class="{'is-fused-head': fusedSingleHead}"
                    :style="shellStyle"
                    role="dialog"
                    aria-modal="true"
                    :aria-label="text('overlay.title')"
                    tabindex="-1"
                    :data-plot-canvas-mode="mode"
                >
                    <header
                        class="pco-head"
                        :class="{'is-dual': mode === 'dual', 'is-fused': fusedSingleHead}"
                        :data-plot-canvas-head="fusedSingleHead ? undefined : ''"
                    >
                        <div ref="headLeftRef" class="pco-head-left">
                            <span v-if="!fusedSingleHead" class="pco-title">
                                <span class="i-lucide-network pco-title-ico" aria-hidden="true" />
                                <span>{{ text("overlay.title") }}</span>
                            </span>
                            <SegmentedControl
                                :model-value="mode"
                                :options="modeOptions"
                                size="xs"
                                variant="pill"
                                :aria-label="text('overlay.modeSwitch')"
                                data-plot-canvas-modes
                                @update:model-value="handleModeChange"
                            />
                        </div>
                        <div ref="headRightRef" class="pco-head-right">
                            <template v-if="fusedSingleHead">
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-panel-top"
                                    :aria-label="text('overlay.moveToTab')"
                                    :title="text('overlay.moveToTab')"
                                    data-plot-canvas-to-tab
                                    @click="handleMoveToTab"
                                />
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-columns-2"
                                    :aria-label="text('overlay.splitRight')"
                                    :title="text('overlay.splitRight')"
                                    data-plot-canvas-split-right
                                    @click="handleSplitRight"
                                />
                            </template>
                            <template v-else>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    icon-class="i-lucide-panel-top"
                                    data-plot-canvas-to-tab
                                    @click="handleMoveToTab"
                                >
                                    {{ text("overlay.moveToTab") }}
                                </Button>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    icon-class="i-lucide-columns-2"
                                    data-plot-canvas-split-right
                                    @click="handleSplitRight"
                                >
                                    {{ text("overlay.splitRight") }}
                                </Button>
                            </template>
                            <IconButton
                                size="xs"
                                icon-class="i-lucide-x"
                                :aria-label="text('overlay.close')"
                                :title="text('overlay.closeHint')"
                                data-plot-canvas-close
                                @click="handleClose"
                            />
                        </div>
                    </header>

                    <div class="pco-body" data-plot-canvas-body>
                        <div v-if="props.reads.connection.value === 'no-project'" class="pco-center">
                            <p class="pco-muted">{{ text("page.unbound") }}</p>
                        </div>

                        <div v-else-if="props.beatsStore.snapshot.value === null && props.beatsStore.error.value !== null" class="pco-center">
                            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
                        </div>

                        <div v-else-if="props.beatsStore.snapshot.value === null" class="pco-center">
                            <p role="status" aria-busy="true" class="pco-muted">{{ text("page.loading") }}</p>
                        </div>

                        <template v-else>
                            <div v-if="props.beatsStore.error.value !== null || readonlyReason !== null" class="pco-banner" role="status">
                                <span class="i-lucide-info pco-banner-ico" aria-hidden="true" />
                                <span class="pco-banner-text">
                                    {{ props.beatsStore.error.value !== null ? text("overlay.staleSnapshot") : readonlyReason }}
                                </span>
                                <Button v-if="props.beatsStore.error.value !== null" size="xs" variant="secondary" @click="props.beatsStore.retry()">
                                    {{ text("page.retry") }}
                                </Button>
                            </div>

                            <div v-if="mode === 'causal-net'" class="pco-stage" data-plot-canvas-stage="causal-net">
                                <StoryBeatNet
                                    :store="props.beatsStore"
                                    :initial-world="initialWorld"
                                    :initial-direction="props.controller.netDirection.value"
                                    :readonly="isReadonly"
                                    :readonly-reason="readonlyReason"
                                    :embedded="fusedSingleHead"
                                    @update:world="(w) => (props.controller.worldId.value = w)"
                                    @update:direction="(d) => (props.controller.netDirection.value = d)"
                                    @open-arrange="handleNetOpenArrange"
                                />
                            </div>

                            <div v-else-if="mode === 'arrange'" class="pco-stage" data-plot-canvas-stage="arrange">
                                <StoryBeatArrange
                                    :store="props.beatsStore"
                                    :initial-direction="props.controller.arrangeDirection.value"
                                    :initial-layout="props.controller.arrangeLayout.value"
                                    :initial-side-open="props.controller.arrangeSideOpen.value"
                                    :readonly="isReadonly"
                                    :readonly-reason="readonlyReason"
                                    :embedded="fusedSingleHead"
                                    @update:direction="(d) => (props.controller.arrangeDirection.value = d)"
                                    @update:layout="(l) => (props.controller.arrangeLayout.value = l)"
                                    @update:side-open="(open) => (props.controller.arrangeSideOpen.value = open)"
                                    @open-causal-net="handleArrangeOpenNet"
                                />
                            </div>

                            <div v-else class="pco-stage pco-stage--dual" data-plot-canvas-stage="dual">
                                <Splitter direction="horizontal" :panels="dualPanels" :sash-sizes="[1]" class="pco-splitter">
                                    <template #panel-causal-net>
                                        <div class="pco-pane" data-plot-canvas-pane="causal-net">
                                            <StoryBeatNet
                                                :store="props.beatsStore"
                                                :initial-world="initialWorld"
                                                :initial-direction="props.controller.netDirection.value"
                                                :readonly="isReadonly"
                                                :readonly-reason="readonlyReason"
                                                compact-head
                                                @update:world="(w) => (props.controller.worldId.value = w)"
                                                @update:direction="(d) => (props.controller.netDirection.value = d)"
                                                @open-arrange="handleNetOpenArrange"
                                            />
                                        </div>
                                    </template>
                                    <template #panel-arrange>
                                        <div class="pco-pane" data-plot-canvas-pane="arrange">
                                            <StoryBeatArrange
                                                :store="props.beatsStore"
                                                :initial-direction="props.controller.arrangeDirection.value"
                                                :initial-layout="props.controller.arrangeLayout.value"
                                                :initial-side-open="false"
                                                :readonly="isReadonly"
                                                :readonly-reason="readonlyReason"
                                                compact-head
                                                @update:direction="(d) => (props.controller.arrangeDirection.value = d)"
                                                @update:layout="(l) => (props.controller.arrangeLayout.value = l)"
                                                @open-causal-net="handleArrangeOpenNet"
                                            />
                                        </div>
                                    </template>
                                </Splitter>
                            </div>
                        </template>
                    </div>
                </section>
            </div>
        </Transition>
    </Teleport>
</template>

<style scoped>
.pco-scrim {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
    background: var(--overlay-bg);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
}

.pco-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(92vw, 1760px);
    height: min(88vh, 1040px);
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: var(--border-w) solid var(--glass-border);
    border-radius: var(--radius-dialog);
    background: var(--bg-main);
    color: var(--text-main);
    box-shadow: var(--elevation-dialog);
    outline: none;
}

.pco-head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    height: 42px;
    padding-inline: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--shell-tool-surface, var(--bg-panel));
}

.pco-head.is-dual {
    height: 38px;
}

.pco-head.is-fused {
    position: absolute;
    inset-block-start: 0;
    inset-inline: 0;
    height: 44px;
    padding-inline: 12px;
    border-bottom: none;
    background: transparent;
    pointer-events: none;
    z-index: 20;
}

.pco-head.is-fused .pco-head-left,
.pco-head.is-fused .pco-head-right {
    pointer-events: auto;
}

.pco-head.is-fused .pco-head-right {
    gap: 2px;
}

.pco-head-left,
.pco-head-right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.pco-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
}

.pco-title-ico {
    width: 15px;
    height: 15px;
    color: var(--accent-main);
    flex: none;
}

.pco-body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.pco-center {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-6);
}

.pco-muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.pco-banner {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    padding: 6px 12px;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.pco-banner-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--status-warning);
}

.pco-banner-text {
    flex: 1 1 auto;
    min-width: 0;
}

.pco-stage {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.pco-splitter {
    width: 100%;
    height: 100%;
}

.pco-pane {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.pco-fade-enter-active {
    transition: opacity var(--motion-dialog) var(--ease-layout);
}

.pco-fade-leave-active {
    transition: opacity var(--motion-dialog-leave) var(--ease-dialog-leave);
}

.pco-fade-enter-active .pco-shell {
    transition: transform var(--motion-dialog) var(--ease-layout), opacity var(--motion-dialog) var(--ease-layout);
}

.pco-fade-leave-active .pco-shell {
    transition: transform var(--motion-dialog-leave) var(--ease-dialog-leave), opacity var(--motion-dialog-leave) var(--ease-dialog-leave);
}

.pco-fade-enter-from,
.pco-fade-leave-to {
    opacity: 0;
}

.pco-fade-enter-from .pco-shell,
.pco-fade-leave-to .pco-shell {
    opacity: 0;
    transform: scale(0.985);
}

@media (max-width: 560px) {
    .pco-head {
        gap: var(--space-1);
        padding-inline: var(--space-2);
    }

    .pco-title {
        display: none;
    }
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .pco-scrim {
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .pco-fade-enter-active,
    .pco-fade-leave-active,
    .pco-fade-enter-active .pco-shell,
    .pco-fade-leave-active .pco-shell {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .pco-fade-enter-from .pco-shell,
    .pco-fade-leave-to .pco-shell {
        transform: none;
    }
}
</style>
