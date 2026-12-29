<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {
    ARTIFACT_VIEWPORTS,
    LAB_FULLSCREEN_VIEWPORTS,
    LAB_MAX_CANVAS_WIDTH,
    clampLabCanvasWidth,
    computeLabFullscreenScale,
    formatLabFullscreenDims,
    matchLabFullscreenPreset,
    parseLabFullscreenInitialViewport,
    stageFrameStyle,
    type ArtifactViewport,
    type LabFullscreenPreset,
} from "../host/artifact-stage.js";
import {useBackLayer} from "../host/back-layers.js";

export type {ArtifactViewport};

/**
 * 产物的原页画布（t15 抽出，t25 升级舞台工具条与全屏预览层，t27 升级贴边无框与全屏子页标注）：
 * - 产物页传 `toolbar=false`、`framed=false`，由单条顶栏受控驱动 `viewport`、`fullscreen`；
 * - 速览面板（TaskPage）保留内置轻量工具条；
 * - 主沙箱 iframe 保持原地挂载，全屏切换不重载；
 * - 响应宿主传入的 `fullscreenSubpage`，弹出同产物子页全屏交互预览层，并允许在子页内直接标注。
 * 契约见同名 .md。
 */
const props = withDefaults(
    defineProps<{
        src: string;
        title: string;
        note?: string | null;
        toolbar?: boolean;
        framed?: boolean;
        annotateMode?: boolean;
        canAnnotate?: boolean;
        annotationCount?: number;
        fullscreenSubpage?: {url: string; title: string; page: string; kind?: "subpage" | "lab"; openExternalUrl?: string} | null;
    }>(),
    {
        note: null,
        toolbar: true,
        framed: true,
        annotateMode: false,
        canAnnotate: false,
        annotationCount: 0,
        fullscreenSubpage: null,
    },
);

const viewport = defineModel<ArtifactViewport>("viewport", {default: "auto"});
const fullscreen = defineModel<boolean>("fullscreen", {default: false});

const emit = defineEmits<{
    "toggle-annotate": [viaKeyboard: boolean];
    "close-fullscreen-subpage": [];
}>();

const frame = ref<HTMLIFrameElement | null>(null);
const subpageFrame = ref<HTMLIFrameElement | null>(null);
const subpageViewport = ref<ArtifactViewport>("auto");

// 全屏 Lab 舞台可调宽度画布（t30 Phase 3：满宽 / 1440 / 1280 / 1024 / 700 / 390 + 窄窗等比适配 + 自由拖宽）
const labStageArea = ref<HTMLElement | null>(null);
const labCanvasEl = ref<HTMLElement | null>(null);
const labPreset = ref<LabFullscreenPreset | "custom">("auto");
const labCustomWidth = ref<number | null>(null);
const labDragging = ref(false);
const labAreaSize = ref<{width: number; height: number}>({width: 0, height: 0});
const labMeasuredDims = ref<{width: number; height: number}>({width: 0, height: 0});
let cleanupLabDrag: (() => void) | null = null;
let labAreaObserver: ResizeObserver | null = null;

const VIEWPORTS = ARTIFACT_VIEWPORTS;
const LAB_VIEWPORTS = LAB_FULLSCREEN_VIEWPORTS;
const showBar = computed(() => props.toolbar || Boolean(props.note));
const isLabFullscreen = computed(() => props.fullscreenSubpage?.kind === "lab");
const labScale = computed(() => computeLabFullscreenScale(labCustomWidth.value, labAreaSize.value.width));
const labIsScaled = computed(() => labScale.value < 0.995);
const labDimsText = computed(() => formatLabFullscreenDims(labMeasuredDims.value.width, labMeasuredDims.value.height, labScale.value));
const labBubbleText = computed(() => {
    const {width, height} = labMeasuredDims.value;
    if (width <= 0 || height <= 0) return "";
    if (labIsScaled.value) return `${width} × ${height} px (${Math.max(1, Math.round(labScale.value * 100))}%)`;
    return `${width} × ${height} px`;
});

function parseLabEmbedId(url: string): string {
    try {
        return new URL(url).searchParams.get("embedId") ?? "";
    } catch {
        return "";
    }
}

function syncLabStageDims(): void {
    const areaEl = labStageArea.value;
    if (areaEl) {
        const areaRect = areaEl.getBoundingClientRect();
        labAreaSize.value = {width: Math.round(areaRect.width), height: Math.round(areaRect.height)};
    }
    const el = labCanvasEl.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scale = labScale.value;
    const logicalHeight = scale < 0.995 && rect.height > 0 ? Math.round(rect.height / scale) : Math.round(rect.height);
    labMeasuredDims.value = {
        width: labCustomWidth.value ?? Math.round(rect.width),
        height: logicalHeight,
    };
}

function syncLabFullscreenVp(width: number | null): void {
    const sub = props.fullscreenSubpage;
    const win = subpageFrame.value?.contentWindow;
    if (!sub || sub.kind !== "lab" || !win) return;
    win.postMessage({
        type: "nb-lab:set-state",
        embedId: parseLabEmbedId(sub.url),
        vp: width === null ? "free" : `${width}x0`,
    }, "*");
}

function pickLabPreset(id: LabFullscreenPreset): void {
    const spec = LAB_VIEWPORTS.find((entry) => entry.id === id);
    if (!spec) return;
    labPreset.value = id;
    labCustomWidth.value = spec.width;
    syncLabFullscreenVp(spec.width);
    requestAnimationFrame(syncLabStageDims);
}

function resetLabFullscreenWidth(): void {
    pickLabPreset("auto");
}

function startLabWidthDrag(event: MouseEvent): void {
    if (event.button !== 0 || !isLabFullscreen.value) return;
    event.preventDefault();
    cleanupLabDrag?.();
    const areaRect = labStageArea.value?.getBoundingClientRect();
    const canvasRect = labCanvasEl.value?.getBoundingClientRect();
    const startX = event.clientX;
    const startScale = labScale.value > 0 ? labScale.value : 1;
    const maxUnscaledWidth = Math.max(320, Math.round((areaRect?.width ?? window.innerWidth) - 32));
    const maxWidth = startScale < 0.995 ? LAB_MAX_CANVAS_WIDTH : maxUnscaledWidth;
    const startWidth = labCustomWidth.value ?? Math.round(canvasRect?.width ?? maxUnscaledWidth);
    labDragging.value = true;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const onMove = (moveEvent: MouseEvent) => {
        const nextWidth = clampLabCanvasWidth(startWidth + ((moveEvent.clientX - startX) * 2) / startScale, maxWidth);
        labCustomWidth.value = nextWidth;
        labPreset.value = matchLabFullscreenPreset(nextWidth);
        const curScale = computeLabFullscreenScale(nextWidth, labAreaSize.value.width);
        const rawHeight = canvasRect?.height ?? labMeasuredDims.value.height;
        const logicalHeight = curScale < 0.995 && rawHeight > 0 ? Math.round(rawHeight / curScale) : Math.round(rawHeight);
        labMeasuredDims.value = {width: nextWidth, height: logicalHeight};
    };

    const finish = () => {
        if (!labDragging.value) return;
        labDragging.value = false;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", finish);
        window.removeEventListener("blur", finish);
        cleanupLabDrag = null;
        syncLabFullscreenVp(labCustomWidth.value);
        syncLabStageDims();
    };

    cleanupLabDrag = finish;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", finish);
    window.addEventListener("blur", finish);
}

const labCanvasStyle = computed<Record<string, string>>((): Record<string, string> => {
    if (labCustomWidth.value === null) return {width: "100%"};
    if (labIsScaled.value) {
        const visualW = Math.floor(labCustomWidth.value * labScale.value);
        return {width: `${visualW}px`, boxSizing: "content-box"};
    }
    return {width: `${labCustomWidth.value}px`, maxWidth: "100%", boxSizing: "content-box"};
});

const labIframeStyle = computed<Record<string, string> | undefined>(() => {
    if (!labIsScaled.value || labCustomWidth.value === null) return undefined;
    const scale = labScale.value;
    const availH = Math.max(320, labAreaSize.value.height - 34);
    const logicalH = Math.round(availH / scale);
    return {
        width: `${labCustomWidth.value}px`,
        height: `${logicalH}px`,
        maxWidth: "none",
        flex: "none",
        transform: `scale(${scale})`,
        transformOrigin: "0 0",
    };
});

watch(labStageArea, (el) => {
    labAreaObserver?.disconnect();
    labAreaObserver = null;
    if (el && typeof ResizeObserver === "function") {
        labAreaObserver = new ResizeObserver(syncLabStageDims);
        labAreaObserver.observe(el);
        syncLabStageDims();
    }
});

watch(() => props.fullscreenSubpage, (subpage) => {
    cleanupLabDrag?.();
    if (subpage) {
        subpageViewport.value = "auto";
        if (subpage.kind === "lab") {
            const initial = parseLabFullscreenInitialViewport(subpage.url);
            labPreset.value = initial.preset;
            labCustomWidth.value = initial.width;
        } else {
            labPreset.value = "auto";
            labCustomWidth.value = null;
        }
        requestAnimationFrame(syncLabStageDims);
    }
});

// 自带工具条的全屏（速览面板）在这里登记返回键；受控用法的全屏与子页预览由宿主登记。
useBackLayer(() => fullscreen.value, () => (fullscreen.value = false));

function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (props.fullscreenSubpage) {
        if (props.annotateMode) return;
        event.preventDefault();
        emit("close-fullscreen-subpage");
        return;
    }
    if (props.annotateMode) return;
    if (fullscreen.value) {
        event.preventDefault();
        fullscreen.value = false;
    }
}

function onWindowMessage(event: MessageEvent): void {
    if (!props.fullscreenSubpage || props.fullscreenSubpage.kind !== "lab") return;
    if (event.source !== subpageFrame.value?.contentWindow) return;
    const data = event.data as {type?: unknown} | null;
    if (data && typeof data === "object" && data.type === "nb-lab:escape") {
        emit("close-fullscreen-subpage");
    }
}

onMounted(() => {
    window.addEventListener("keydown", onWindowKeydown);
    window.addEventListener("message", onWindowMessage);
});
onBeforeUnmount(() => {
    cleanupLabDrag?.();
    labAreaObserver?.disconnect();
    labAreaObserver = null;
    window.removeEventListener("keydown", onWindowKeydown);
    window.removeEventListener("message", onWindowMessage);
});

const frameStyle = stageFrameStyle;

/** iframe 的窗口：产物页拿它和页面里的答题控件、标注层与 `window.nbdev` SDK 对话，只收它发来的消息。 */
defineExpose({
    contentWindow: (): Window | null => frame.value?.contentWindow ?? null,
    subpageContentWindow: (): Window | null => subpageFrame.value?.contentWindow ?? null,
    focusFrame: (): void => {
        if (props.fullscreenSubpage && subpageFrame.value) subpageFrame.value.focus();
        else frame.value?.focus();
    },
});
</script>

<template>
    <section
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        :class="[
            showBar ? 'gap-1' : undefined,
            fullscreen ? 'nbdev-stage-fullscreen fixed inset-0 z-40' : undefined,
            fullscreen && framed ? 'p-3' : undefined,
        ]"
        :data-stage-fullscreen="fullscreen ? 'true' : undefined"
    >
        <div
            v-if="showBar"
            class="nbdev-stage-bar flex shrink-0 flex-wrap items-center justify-between gap-2 border-[var(--divider)] px-2.5 py-1"
            :class="framed ? 'rounded-[var(--radius-control)] border' : 'border-b'"
        >
            <div class="flex min-w-0 flex-wrap items-center gap-2">
                <p v-if="note" class="nbdev-note flex items-center gap-1.5">
                    <span class="i-lucide-info size-3.5 shrink-0" aria-hidden="true" />{{ note }}
                </p>
            </div>
            <div v-if="toolbar" class="ml-auto flex flex-wrap items-center gap-1.5">
                <div class="nbdev-stage-group inline-flex items-center rounded-[var(--radius-control)] border border-[var(--divider)] p-0.5" role="group" aria-label="视口模拟">
                    <button
                        v-for="item in VIEWPORTS"
                        :key="item.id"
                        type="button"
                        class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-[var(--text-xs)]"
                        :class="viewport === item.id ? 'nbdev-stage-btn-active' : undefined"
                        :aria-pressed="viewport === item.id"
                        :data-stage-viewport="item.id"
                        @click="viewport = item.id"
                    >
                        <span :class="[item.icon, 'size-3.5']" aria-hidden="true" />
                        <span>{{ item.label }}</span>
                    </button>
                </div>
                <button
                    type="button"
                    class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1 text-[var(--text-xs)]"
                    :class="fullscreen ? 'nbdev-stage-btn-active' : undefined"
                    :aria-pressed="fullscreen"
                    data-stage-action="fullscreen"
                    @click="fullscreen = !fullscreen"
                >
                    <span :class="[fullscreen ? 'i-lucide-minimize-2' : 'i-lucide-expand', 'size-3.5']" aria-hidden="true" />
                    <span>{{ fullscreen ? "退出全屏" : "全屏画布" }}</span>
                </button>
            </div>
        </div>

        <div
            class="relative flex min-h-0 flex-1 overflow-x-auto"
            :class="[
                framed ? 'rounded-[var(--radius-panel)] border border-[var(--divider)]' : undefined,
                viewport === 'auto' ? undefined : 'nbdev-stage-tray justify-center p-3',
            ]"
            :data-stage-viewport-current="viewport"
        >
            <div
                class="relative flex min-h-0 flex-col"
                :class="viewport === 'auto' ? 'w-full flex-1' : 'h-full shrink-0'"
                :style="viewport === 'auto' ? undefined : {width: `${viewport}px`}"
            >
                <!-- 产物页按亮色画、多半没有自己的底色：iframe 定死亮色并垫白底，理由见同名 .md。 -->
                <!-- 换产物时换一个 iframe 元素：改原元素的 `src` 会在浏览器历史里记一条，返回键先退回上一块板子。 -->
                <iframe
                    :key="src"
                    ref="frame"
                    :src="src"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    referrerpolicy="no-referrer"
                    class="min-h-0 flex-1 border-0"
                    :class="viewport === 'auto' ? 'w-full' : 'rounded-[var(--radius-control)] shadow-sm'"
                    :style="frameStyle(viewport)"
                    :title="title"
                />
            </div>
        </div>

        <!-- `window.nbdev.stage.openFullscreen` 触发的同产物子页全屏预览层。 -->
        <div
            v-if="fullscreenSubpage"
            class="nbdev-stage-fullscreen fixed inset-0 z-40 flex flex-col"
            role="dialog"
            aria-modal="true"
            :aria-label="fullscreenSubpage.title"
            data-stage-subpage-modal="true"
        >
            <header class="nbdev-stage-bar flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] px-3">
                <h2 class="nbdev-card-title min-w-0 flex-1 truncate">{{ fullscreenSubpage.title }}</h2>
                <div class="flex shrink-0 items-center gap-1.5">
                    <Button
                        v-if="canAnnotate && fullscreenSubpage.kind !== 'lab'"
                        size="sm"
                        :variant="annotateMode ? 'primary' : 'ghost'"
                        icon-class="i-lucide-highlighter"
                        :aria-pressed="annotateMode"
                        data-stage-action="subpage-annotate"
                        @click="(e: MouseEvent) => emit('toggle-annotate', e.detail === 0)"
                    >
                        标注<template v-if="annotationCount > 0"> <span class="nbdev-num">{{ annotationCount }}</span></template>
                    </Button>
                    <a
                        v-if="fullscreenSubpage.kind === 'lab' && fullscreenSubpage.openExternalUrl"
                        :href="fullscreenSubpage.openExternalUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1 text-[var(--text-xs)] no-underline"
                        data-stage-action="open-lab-external"
                    >
                        <span>在 Lab 打开</span>
                        <span class="i-lucide-external-link size-3.5" aria-hidden="true" />
                    </a>
                    <div v-if="isLabFullscreen" class="hidden items-center gap-0.5 sm:inline-flex" role="group" aria-label="全屏画布宽度预设">
                        <button
                            v-for="item in LAB_VIEWPORTS"
                            :key="item.id"
                            type="button"
                            class="nbdev-stage-btn inline-flex items-center rounded-[var(--radius-control)] px-2 py-1 text-[var(--text-xs)]"
                            :class="labPreset === item.id ? 'nbdev-stage-btn-active' : undefined"
                            :aria-pressed="labPreset === item.id"
                            :title="item.title"
                            :data-stage-lab-preset="item.id"
                            @click="pickLabPreset(item.id)"
                        >
                            <span>{{ item.label }}</span>
                        </button>
                        <span
                            v-if="labDimsText"
                            class="nbdev-stage-dims px-1.5 text-[var(--text-xs)] tabular-nums"
                            data-stage-lab-dims="true"
                        >{{ labDimsText }}</span>
                        <button
                            v-if="labCustomWidth !== null"
                            type="button"
                            class="nbdev-stage-btn inline-flex items-center rounded-[var(--radius-control)] px-2 py-1 text-[var(--text-xs)]"
                            data-stage-lab-reset="true"
                            @click="resetLabFullscreenWidth"
                        >
                            复原
                        </button>
                    </div>
                    <div v-else class="nbdev-stage-group hidden items-center rounded-[var(--radius-control)] border border-[var(--divider)] p-0.5 sm:inline-flex" role="group" aria-label="预览视口">
                        <button
                            v-for="item in VIEWPORTS"
                            :key="item.id"
                            type="button"
                            class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-[var(--text-xs)]"
                            :class="subpageViewport === item.id ? 'nbdev-stage-btn-active' : undefined"
                            :aria-pressed="subpageViewport === item.id"
                            @click="subpageViewport = item.id"
                        >
                            <span :class="[item.icon, 'size-3.5']" aria-hidden="true" />
                            <span>{{ item.label }}</span>
                        </button>
                    </div>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-x" data-stage-action="close-subpage" @click="emit('close-fullscreen-subpage')">关闭 (Esc)</Button>
                </div>
            </header>
            <div
                v-if="isLabFullscreen"
                ref="labStageArea"
                class="relative flex min-h-0 flex-1 overflow-x-auto"
                :class="labCustomWidth === null ? undefined : 'nbdev-stage-tray justify-center p-4'"
            >
                <div
                    ref="labCanvasEl"
                    class="nbdev-fs-canvas relative flex h-full min-h-0 flex-col"
                    :class="[
                        labCustomWidth === null ? 'flex-1' : 'shrink-0 rounded-[var(--radius-control)] border border-[var(--divider)] shadow-sm',
                        labDragging ? 'nbdev-fs-canvas--dragging' : undefined,
                    ]"
                    :data-stage-lab-scaled="labIsScaled ? 'true' : 'false'"
                    :style="labCanvasStyle"
                >
                    <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
                        <iframe
                            :key="fullscreenSubpage.url"
                            ref="subpageFrame"
                            :src="fullscreenSubpage.url"
                            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                            referrerpolicy="no-referrer"
                            class="min-h-0 border-0 bg-transparent"
                            :class="[labIsScaled ? undefined : 'w-full flex-1', labDragging ? 'pointer-events-none' : undefined]"
                            :style="labIframeStyle"
                            :title="fullscreenSubpage.title"
                            @load="syncLabStageDims"
                        />
                    </div>
                    <div
                        class="nbdev-fs-handle-e"
                        role="separator"
                        aria-label="拖拽调整全屏画布宽度"
                        title="拖拽调整宽度（双击复原）"
                        data-stage-lab-resize="e"
                        @mousedown="startLabWidthDrag"
                        @dblclick.prevent="resetLabFullscreenWidth"
                    />
                    <div v-if="labDragging" class="nbdev-fs-size-bubble" data-stage-lab-size-bubble="true">
                        {{ labBubbleText }}
                    </div>
                </div>
            </div>
            <div
                v-else
                class="relative flex min-h-0 flex-1 overflow-x-auto"
                :class="subpageViewport === 'auto' ? undefined : 'nbdev-stage-tray justify-center p-3'"
            >
                <iframe
                    :key="fullscreenSubpage.url"
                    ref="subpageFrame"
                    :src="fullscreenSubpage.url"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    referrerpolicy="no-referrer"
                    class="min-h-0 border-0"
                    :class="subpageViewport === 'auto' ? 'w-full flex-1' : 'h-full shrink-0 rounded-[var(--radius-control)] shadow-sm'"
                    :style="frameStyle(subpageViewport)"
                    :title="fullscreenSubpage.title"
                />
            </div>
        </div>
    </section>
</template>

<style scoped>
.nbdev-stage-fullscreen {
    background: var(--bg-main);
}
.nbdev-stage-bar {
    background: var(--toolbar-surface, var(--bg-main));
}
.nbdev-stage-group {
    background: var(--bg-panel);
}
.nbdev-stage-btn {
    color: var(--text-secondary);
    cursor: pointer;
    transition: background-color var(--motion-fast) ease, color var(--motion-fast) ease;
}
.nbdev-stage-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.nbdev-stage-btn-active {
    background: var(--accent-bg);
    color: var(--accent-text, var(--accent-main));
    font-weight: 500;
}
.nbdev-stage-tray {
    background: var(--bg-subtle);
}
.nbdev-stage-dims {
    color: var(--text-muted);
}
.nbdev-fs-canvas {
    transition: width 160ms ease;
}
.nbdev-fs-canvas--dragging {
    transition: none;
}
.nbdev-fs-handle-e {
    position: absolute;
    top: 16px;
    bottom: 16px;
    right: -6px;
    width: 12px;
    cursor: ew-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 5;
}
.nbdev-fs-handle-e::after {
    content: "";
    width: 3px;
    height: 36px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-muted) 42%, transparent);
    transition: background-color 100ms ease, height 100ms ease;
}
.nbdev-fs-handle-e:hover::after,
.nbdev-fs-canvas--dragging .nbdev-fs-handle-e::after {
    height: 52px;
    background: var(--accent-main);
}
.nbdev-fs-size-bubble {
    position: absolute;
    right: 14px;
    bottom: 14px;
    z-index: 8;
    pointer-events: none;
    padding: 3px 9px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--text-main) 88%, transparent);
    color: var(--bg-main);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: 500;
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-fs-canvas { transition: none; }
}
</style>
