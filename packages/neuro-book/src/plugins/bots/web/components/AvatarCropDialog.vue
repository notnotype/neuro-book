<script setup lang="ts">
/** “调整头像”对话框（同名 .md）：方形取景区、圆形取景框，拖动与方向键平移、滑块缩放；几何在 `avatar-crop.ts`。 */
import {ModalDialog, Slider} from "@notnotype/nb-ui/components";
import {computed, shallowRef, watch} from "vue";

import {CROP_STAGE, CROP_VIEWFINDER, AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN, displayedSize, initialView, panBy, zoomTo} from "../avatar-crop";
import type {CropView, ImageSize} from "../avatar-crop";
import {useBotsPageText} from "../text";

const props = defineProps<{
    open: boolean;
    /** 要裁的图：给 `<img>` 的地址与原图尺寸；关着时可以是 null。 */
    source: (ImageSize & {readonly url: string}) | null;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "use", view: CropView): void;
    (event: "closed"): void;
}>();

const t = useBotsPageText();
/** 方向键一次移动的像素；按住 Shift 时大步。 */
const KEY_STEP = 8;
const KEY_STEP_LARGE = 32;

const view = shallowRef<CropView>(initialView());
// 换了一张图：回到居中、1 倍。
watch(() => props.source, () => {
    view.value = initialView();
});

const imageStyle = computed(() => {
    const source = props.source;
    if (source === null) return {};
    const shown = displayedSize(source, CROP_VIEWFINDER, view.value.zoom);
    const left = (CROP_STAGE - shown.width) / 2 + view.value.x;
    const top = (CROP_STAGE - shown.height) / 2 + view.value.y;
    return {width: `${shown.width}px`, height: `${shown.height}px`, transform: `translate(${left}px, ${top}px)`};
});

function pan(dx: number, dy: number): void {
    if (props.source !== null) view.value = panBy(props.source, CROP_VIEWFINDER, view.value, dx, dy);
}

function onZoom(value: number | number[]): void {
    const zoom = Array.isArray(value) ? value[0] : value;
    if (props.source !== null && zoom !== undefined) view.value = zoomTo(props.source, CROP_VIEWFINDER, view.value, zoom);
}

/**
 * 拖动：按下时记下指针的位置与当时的位置，之后每次移动都从“按下时的位置 + 指针总位移”算、再夹紧，松开或取消时结束。不按每次的增量
 * 累加：夹紧会丢掉越界的那一段，累加时往回拖就从越界处起算，图片离开按下的那一点。
 */
let dragging: {readonly pointer: number; readonly x: number; readonly y: number; readonly from: CropView} | null = null;

function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    dragging = {pointer: event.pointerId, x: event.clientX, y: event.clientY, from: view.value};
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    event.preventDefault();
}

function onPointerMove(event: PointerEvent): void {
    if (dragging === null || event.pointerId !== dragging.pointer || props.source === null) return;
    view.value = panBy(props.source, CROP_VIEWFINDER, dragging.from, event.clientX - dragging.x, event.clientY - dragging.y);
}

function onPointerEnd(event: PointerEvent): void {
    if (dragging?.pointer === event.pointerId) dragging = null;
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};

function onKeydown(event: KeyboardEvent): void {
    const arrow = ARROWS[event.key];
    if (arrow === undefined) return;
    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    pan(arrow[0] * step, arrow[1] * step);
}
</script>

<template>
    <!-- 挡页面：阻断，换头像裁完才能回到设置页，取景拖到一半不该被点外面丢掉。取消与 Esc 本来就是放弃取景（bots.md 输出 16），所以不再问一次：dirty 写 false -->
    <ModalDialog
        :open="open"
        size="sm"
        :title="t('crop.title')"
        :close-on-overlay="false"
        :dirty="false"
        show-cancel
        :confirm-label="t('crop.use')"
        initial-focus="[data-avatar-crop-stage]"
        @update:open="(value: boolean) => emit('update:open', value)"
        @confirm="emit('use', view)"
        @closed="emit('closed')"
    >
        <div class="avatar-crop" data-avatar-crop>
            <div
                class="avatar-crop__stage nb-ui-focus-ring"
                tabindex="0"
                role="group"
                :aria-roledescription="t('crop.stageRole')"
                :aria-label="t('crop.stage')"
                :style="{width: `${CROP_STAGE}px`, height: `${CROP_STAGE}px`}"
                data-avatar-crop-stage
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerEnd"
                @pointercancel="onPointerEnd"
                @keydown="onKeydown"
            >
                <img v-if="source !== null" class="avatar-crop__image" :src="source.url" alt="" draggable="false" :style="imageStyle" data-avatar-crop-image />
                <span class="avatar-crop__mask" :style="{'--avatar-crop-radius': `${CROP_VIEWFINDER / 2}px`}" aria-hidden="true" />
            </div>
            <div class="avatar-crop__zoom">
                <span class="i-lucide-zoom-out" aria-hidden="true" />
                <Slider :model-value="view.zoom" :min="AVATAR_ZOOM_MIN" :max="AVATAR_ZOOM_MAX" :step="0.05" :aria-label="t('crop.zoom')" data-avatar-crop-zoom @update:model-value="onZoom" />
                <span class="i-lucide-zoom-in" aria-hidden="true" />
            </div>
        </div>
    </ModalDialog>
</template>

<style scoped>
.avatar-crop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
}

.avatar-crop__stage {
    position: relative;
    flex: none;
    overflow: hidden;
    border-radius: var(--radius-control);
    background: var(--bg-hover);
    cursor: grab;
    touch-action: none;
}

.avatar-crop__stage:active {
    cursor: grabbing;
}

.avatar-crop__image {
    position: absolute;
    top: 0;
    left: 0;
    max-width: none;
    user-select: none;
    pointer-events: none;
}

/* 圆外压暗：铺满取景台的径向渐变，圆里透明、保持原色，圆周一条细线；用面色派生，明暗两态都对。 */
.avatar-crop__mask {
    position: absolute;
    inset: 0;
    background: radial-gradient(
        circle at center,
        transparent calc(var(--avatar-crop-radius) - 0.5px),
        color-mix(in srgb, var(--text-main) 40%, transparent) var(--avatar-crop-radius),
        color-mix(in srgb, var(--text-main) 40%, transparent) calc(var(--avatar-crop-radius) + 0.5px),
        color-mix(in srgb, var(--bg-main) 62%, transparent) calc(var(--avatar-crop-radius) + 1px)
    );
    pointer-events: none;
}

.avatar-crop__zoom {
    display: flex;
    width: 240px;
    max-width: 100%;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
}

.avatar-crop__zoom > :deep(*:nth-child(2)) {
    flex: 1 1 0;
}
</style>
