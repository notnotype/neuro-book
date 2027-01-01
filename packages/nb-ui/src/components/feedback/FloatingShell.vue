<script setup lang="ts">
/**
 * 轻量、无风格偏见的浮层交互壳（同名 .md）：
 * 承接 FA-1 轻浮窗（float）、FA-2 右缘悬浮呼吸抽屉（dock）与收起态扩展位（collapsed / nb-pet）。
 * 不接管内部排版与业务状态，外观默认消费 L1 `.nb-surface-glass-elevated`，所有样式均可通过 `class`（`cn()`）覆盖。
 */
import type {CSSProperties, HTMLAttributes} from "vue";
import {computed, onBeforeUnmount, onMounted, provide, readonly, ref, watch} from "vue";
import {useUiText} from "../../text-port";
import {NB_POPOVER_Z_INDEX, NB_Z_INDEX} from "../../theme/z-index";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";

export type FloatingShellMode = "float" | "dock" | "collapsed";
export type FloatingShellPosition = {x: number; y: number};
export type FloatingShellCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

defineOptions({name: "FloatingShell", inheritAttrs: false});

const props = withDefaults(defineProps<{
    /** 受控三态模式（支持 v-model:mode）；默认 "float"。 */
    mode?: FloatingShellMode;
    /** float 模式下的受控左上角坐标；不传或 null 时由组件内部管理。 */
    position?: FloatingShellPosition | null;
    /** float 模式宽度（px 数字或 CSS 长度）；默认 372。 */
    width?: number | string;
    /** float 模式高度（px 数字或 CSS 长度）；默认不设，由内容或 class 决定。 */
    height?: number | string;
    /** dock 模式宽度（px）；默认 372。 */
    dockWidth?: number;
    /** dock 模式距视口上/右/下边缘的呼吸边距（px）；默认 14。 */
    dockInset?: number;
    /** 宿主顶部固定栏让位高度（px），同时用于 float 顶部钳制与 dock 顶距；默认 0。 */
    topInset?: number;
    /** 宿主底部固定栏让位高度（px），同时用于 float 底部钳制、dock 底距与 bottom-* collapsed 停靠位；默认 0。 */
    bottomInset?: number;
    /** float 拖拽与视口缩放时的边缘安全边距（px）；默认 12。 */
    viewportMargin?: number;
    /** float 未拖拽时的初始右距（px）；默认 22。 */
    floatRight?: number;
    /** float 未拖拽时的初始底距（px）；默认 18。 */
    floatBottom?: number;
    /** collapsed 态停靠角；默认 "bottom-right"。 */
    collapsedCorner?: FloatingShellCorner;
    /** collapsed 态距角落两边的间距（px）；默认 18。 */
    collapsedOffset?: number;
    /** 是否允许在 float 模式下拖拽；默认 true。 */
    draggable?: boolean;
    /** 壳体区域的可访问名称（aria-label）。 */
    label?: string;
    /** 默认收起胶囊的展开文案/读屏名；缺省取 nb-ui 语言目录。 */
    expandLabel?: string;
    /** #header 包裹容器的附加 class（经 cn() 合并）。 */
    headerClass?: string;
    /** #collapsed 锚点容器的附加 class（经 cn() 合并）。 */
    collapsedClass?: string;
    /** 覆盖默认叠放层级；缺省取 NB_Z_INDEX.sidePanel。 */
    zIndex?: number;
} & /* @vue-ignore */ HTMLAttributes>(), {
    mode: "float",
    position: undefined,
    width: 372,
    height: undefined,
    dockWidth: 372,
    dockInset: 14,
    topInset: 0,
    bottomInset: 0,
    viewportMargin: 12,
    floatRight: 22,
    floatBottom: 18,
    collapsedCorner: "bottom-right",
    collapsedOffset: 18,
    draggable: true,
    label: "",
    expandLabel: undefined,
    headerClass: "",
    collapsedClass: "",
    zIndex: undefined,
});

const emit = defineEmits<{
    (e: "update:mode", value: FloatingShellMode): void;
    (e: "update:position", value: FloatingShellPosition): void;
    (e: "update:dockedWidth", value: number): void;
    (e: "drag-start", value: FloatingShellPosition): void;
    (e: "drag-end", value: FloatingShellPosition): void;
}>();

const text = useUiText();
const expandText = computed(() => props.expandLabel ?? text("floatingShell.expand"));

const effectiveZIndex = computed(() => props.zIndex ?? NB_Z_INDEX.sidePanel);
// 壳内局部浮层（Select / DropdownMenu / Popover）始终叠在壳体之上。
provide(NB_POPOVER_Z_INDEX, Math.max(NB_Z_INDEX.popover, (props.zIndex ?? NB_Z_INDEX.sidePanel) + 1));

function omitClassAndStyle(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && key !== "style" && value !== undefined) rest[key] = value;
    }
    return rest;
}

const shellRef = ref<HTMLElement | null>(null);
const dragging = ref(false);
const internalPosition = ref<FloatingShellPosition | null>(null);

const activePosition = computed<FloatingShellPosition | null>(() =>
    props.position !== undefined ? props.position : internalPosition.value,
);

/** 宿主用于右缘 0 遮挡让位的占用宽度：dock 时为面板宽加两侧呼吸边距，其余模式为 0。 */
const dockedWidth = computed(() => (props.mode === "dock" ? Math.max(0, props.dockWidth) + Math.max(0, props.dockInset) * 2 : 0));

watch(dockedWidth, (value) => {
    emit("update:dockedWidth", value);
}, {immediate: true});

function toCssLength(value: number | string | undefined): string | undefined {
    if (value === undefined) return undefined;
    return typeof value === "number" ? `${String(value)}px` : value;
}

function viewportBounds(): {width: number; height: number} {
    if (typeof window === "undefined") return {width: 1280, height: 800};
    return {width: window.innerWidth, height: window.innerHeight};
}

function measureShell(fallbackWidth?: number, fallbackHeight?: number): {width: number; height: number} {
    const el = shellRef.value;
    const rect = el?.getBoundingClientRect();
    const numericWidth = typeof props.width === "number" ? props.width : 372;
    const numericHeight = typeof props.height === "number" ? props.height : 420;
    const width = (rect && rect.width > 0 ? rect.width : el?.offsetWidth) || fallbackWidth || numericWidth;
    const height = (rect && rect.height > 0 ? rect.height : el?.offsetHeight) || fallbackHeight || numericHeight;
    return {width, height};
}

function clampCoords(rawX: number, rawY: number, width: number, height: number): FloatingShellPosition {
    const vp = viewportBounds();
    const margin = Math.max(0, props.viewportMargin);
    const minTop = Math.max(margin, props.topInset + margin);
    const bottomReserve = Math.max(margin, props.bottomInset + margin);
    const maxX = Math.max(margin, vp.width - width - margin);
    const maxY = Math.max(minTop, vp.height - height - bottomReserve);
    return {
        x: Math.round(Math.min(Math.max(margin, rawX), maxX)),
        y: Math.round(Math.min(Math.max(minTop, rawY), maxY)),
    };
}

function commitPosition(next: FloatingShellPosition): void {
    internalPosition.value = next;
    emit("update:position", next);
}

function clampPosition(): void {
    if (props.mode !== "float" || activePosition.value === null) return;
    const {width, height} = measureShell();
    const clamped = clampCoords(activePosition.value.x, activePosition.value.y, width, height);
    if (clamped.x !== activePosition.value.x || clamped.y !== activePosition.value.y) {
        commitPosition(clamped);
    }
}

function resetPosition(): void {
    internalPosition.value = null;
}

function setMode(next: FloatingShellMode): void {
    emit("update:mode", next);
}

function expandFromCollapsed(target: "float" | "dock" = "float"): void {
    emit("update:mode", target);
}

const INTERACTIVE_SELECTOR = "button, input, textarea, select, a, [role='button'], [data-interactive], [data-no-drag]";

let dragCleanup: (() => void) | null = null;

function onShellPointerDown(event: PointerEvent): void {
    if (!props.draggable || props.mode !== "float" || event.button !== 0) return;
    const shell = shellRef.value;
    if (shell === null || !(event.target instanceof Element)) return;

    const handle = event.target.closest("[data-floating-drag-handle]");
    if (handle === null || !shell.contains(handle)) return;

    const interactive = event.target.closest(INTERACTIVE_SELECTOR);
    if (interactive !== null && handle.contains(interactive)) return;

    dragCleanup?.();

    const rect = shell.getBoundingClientRect();
    const fallbackSize = measureShell();
    const boxWidth = rect.width > 0 ? rect.width : fallbackSize.width;
    const boxHeight = rect.height > 0 ? rect.height : fallbackSize.height;
    const startLeft = activePosition.value?.x ?? rect.left;
    const startTop = activePosition.value?.y ?? rect.top;
    const offsetX = event.clientX - startLeft;
    const offsetY = event.clientY - startTop;
    const pointerId = event.pointerId;

    dragging.value = true;
    const initialClamped = clampCoords(startLeft, startTop, boxWidth, boxHeight);
    commitPosition(initialClamped);
    emit("drag-start", initialClamped);

    try {
        (handle as HTMLElement).setPointerCapture?.(pointerId);
    } catch {
        // 测试或不支持的指针环境忽略
    }

    const onMove = (moveEvent: PointerEvent): void => {
        if (moveEvent.pointerId !== pointerId) return;
        const next = clampCoords(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY, boxWidth, boxHeight);
        commitPosition(next);
    };

    const finish = (endEvent: PointerEvent): void => {
        if (endEvent.pointerId !== pointerId) return;
        const finalPos = activePosition.value ?? initialClamped;
        cleanup();
        emit("drag-end", finalPos);
    };

    const cleanup = (): void => {
        try {
            if ((handle as HTMLElement).hasPointerCapture?.(pointerId)) {
                (handle as HTMLElement).releasePointerCapture(pointerId);
            }
        } catch {
            // 已释放
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        dragging.value = false;
        dragCleanup = null;
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    dragCleanup = cleanup;
}

watch(() => props.mode, (nextMode) => {
    if (nextMode !== "float" && dragCleanup !== null) {
        dragCleanup();
    }
    if (nextMode === "float") {
        clampPosition();
    }
});

// 恢复来的位置可能是在更大的窗口里存的：挂上时与宿主换位置或底栏让位时都收回视口里。
watch([() => props.position, () => props.bottomInset], clampPosition, {flush: "post"});

onMounted(() => {
    window.addEventListener("resize", clampPosition);
    clampPosition();
});

onBeforeUnmount(() => {
    dragCleanup?.();
    if (typeof window !== "undefined") {
        window.removeEventListener("resize", clampPosition);
    }
});

const shellStyle = computed<CSSProperties>(() => {
    const base: CSSProperties = {
        zIndex: effectiveZIndex.value,
    };

    if (props.mode === "dock") {
        const inset = Math.max(0, props.dockInset);
        const top = Math.max(0, props.topInset) + inset;
        const bottom = Math.max(0, props.bottomInset) + inset;
        const dockW = Math.max(0, props.dockWidth);
        return {
            ...base,
            top: `${String(top)}px`,
            right: `${String(inset)}px`,
            bottom: `${String(bottom)}px`,
            left: "auto",
            width: `min(${String(dockW)}px, calc(100% - ${String(inset * 2)}px))`,
            height: `calc(100% - ${String(top + bottom)}px)`,
        };
    }

    const margin = Math.max(0, props.viewportMargin);
    const widthValue = toCssLength(props.width);
    const heightValue = toCssLength(props.height);
    const pos = activePosition.value;
    // 百分比按固定定位的包含块算（平时就是视口）；没拖过时右边留的是 `floatRight`，不是安全边距，左边才不会贴边。
    const sides = margin + (pos === null ? Math.max(margin, props.floatRight) : margin);
    const floatBottom = Math.max(0, props.bottomInset) + Math.max(0, props.floatBottom);

    return {
        ...base,
        ...(widthValue ? {width: `min(${widthValue}, calc(100% - ${String(sides)}px))`} : {}),
        ...(heightValue ? {height: heightValue} : {}),
        ...(pos !== null
            ? {left: `${String(pos.x)}px`, top: `${String(pos.y)}px`, right: "auto", bottom: "auto"}
            : {right: `${String(Math.max(0, props.floatRight))}px`, bottom: `${String(floatBottom)}px`, left: "auto", top: "auto"}),
    };
});

const collapsedStyle = computed<CSSProperties>(() => {
    const offset = `${String(Math.max(0, props.collapsedOffset))}px`;
    const topOffset = `${String(Math.max(0, props.topInset) + Math.max(0, props.collapsedOffset))}px`;
    const bottomOffset = `${String(Math.max(0, props.bottomInset) + Math.max(0, props.collapsedOffset))}px`;
    const base: CSSProperties = {zIndex: effectiveZIndex.value};
    switch (props.collapsedCorner) {
        case "bottom-left":
            return {...base, left: offset, bottom: bottomOffset};
        case "top-right":
            return {...base, right: offset, top: topOffset};
        case "top-left":
            return {...base, left: offset, top: topOffset};
        default:
            return {...base, right: offset, bottom: bottomOffset};
    }
});

function shellClass(extraClass: unknown): string {
    return cn(
        "nb-floating-shell nb-surface-glass-elevated fixed flex flex-col overflow-hidden rounded-[var(--radius-window)] text-[var(--text-main)] origin-bottom-right",
        props.mode === "collapsed" ? "pointer-events-none opacity-0 scale-[0.72] translate-x-7 translate-y-9" : "opacity-100",
        extraClass as ClassValue,
    );
}

const mergedHeaderClass = computed(() =>
    cn(
        "shrink-0 select-none",
        props.mode === "float" && props.draggable ? (dragging.value ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
        props.headerClass,
    ),
);

const mergedCollapsedClass = computed(() =>
    cn(
        "nb-floating-shell-collapsed fixed",
        props.collapsedClass,
    ),
);

defineExpose({
    dockedWidth,
    dragging: readonly(dragging),
    position: readonly(activePosition),
    clampPosition,
    resetPosition,
    setMode,
});
</script>

<template>
    <aside
        v-bind="omitClassAndStyle($attrs)"
        ref="shellRef"
        :aria-label="props.label || undefined"
        :aria-hidden="props.mode === 'collapsed' ? 'true' : undefined"
        :inert="props.mode === 'collapsed' || undefined"
        :class="shellClass($attrs.class)"
        :style="[shellStyle, $attrs.style as CSSProperties]"
        data-floating-shell
        :data-mode="props.mode"
        :data-dragging="dragging ? 'true' : 'false'"
        @pointerdown="onShellPointerDown"
    >
        <div
            v-if="$slots.header"
            :class="mergedHeaderClass"
            data-floating-drag-handle
            data-floating-shell-header
        >
            <slot name="header" :mode="props.mode" :dragging="dragging" :set-mode="setMode" />
        </div>
        <slot :mode="props.mode" :dragging="dragging" :set-mode="setMode" />
    </aside>

    <div
        v-if="props.mode === 'collapsed'"
        :class="mergedCollapsedClass"
        :style="collapsedStyle"
        data-floating-shell-collapsed
        :data-corner="props.collapsedCorner"
    >
        <slot name="collapsed" :mode="props.mode" :expand="expandFromCollapsed" :set-mode="setMode">
            <button
                type="button"
                class="nb-surface-glass-elevated nb-focus-ring inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3.5 py-2 text-[length:var(--text-xs)] [font-weight:var(--weight-medium)] text-[var(--text-main)] cursor-pointer select-none"
                :aria-label="props.label || expandText"
                data-floating-shell-expand
                @click="expandFromCollapsed('float')"
            >
                <span class="i-lucide-sparkles h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                <span>{{ props.label || expandText }}</span>
            </button>
        </slot>
    </div>
</template>
