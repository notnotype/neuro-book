<script setup lang="ts">
import {onBeforeUnmount, ref} from "vue";
import {Tooltip} from "@notnotype/nb-ui/components";
import {NAV_COLLAPSE_BELOW, NAV_WIDTH_MIN} from "../host/nav.js";

const props = defineProps<{width: number; max: number; defaultWidth: number}>();
const emit = defineEmits<{
    resize: [width: number];
    commit: [width: number];
    dragging: [active: boolean];
    /** 拖到很窄再松手：用户要的是收起，宽度偏好不动。 */
    collapse: [];
}>();

/** 一次拖拽的起点；`last` 是最近一次发出的宽度，没动过就是 null，松手时不写偏好。 */
let drag: {pointerId: number; x: number; width: number; last: number | null; collapsing: boolean} | null = null;
const active = ref(false);
const collapsing = ref(false);

const clamp = (width: number) => Math.round(Math.min(props.max, Math.max(NAV_WIDTH_MIN, width)));

function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget as HTMLElement;
    // 拦掉缺省行为免得拖动时选中文字；代价是浏览器不再自动给焦点，要自己给。
    event.preventDefault();
    handle.focus({preventScroll: true});
    handle.setPointerCapture(event.pointerId);
    drag = {pointerId: event.pointerId, x: event.clientX, width: props.width, last: null, collapsing: false};
    active.value = true;
    emit("dragging", true);
}

function onPointerMove(event: PointerEvent): void {
    if (drag?.pointerId !== event.pointerId) return;
    const wanted = drag.width + event.clientX - drag.x;
    drag.collapsing = wanted < NAV_COLLAPSE_BELOW;
    collapsing.value = drag.collapsing;
    const next = clamp(wanted);
    if (next === (drag.last ?? drag.width)) return;
    drag.last = next;
    emit("resize", next);
}

function endDrag(): void {
    if (!drag) return;
    const {last, width, collapsing: collapse} = drag;
    drag = null;
    active.value = false;
    collapsing.value = false;
    if (collapse) {
        // 先把画面还原成拖之前的宽度：下次展开仍是用户原来选的那个宽度。
        emit("resize", width);
        emit("dragging", false);
        emit("collapse");
        return;
    }
    if (last !== null) emit("commit", last);
    emit("dragging", false);
}

// 拖到一半侧栏被快捷键收起时把手直接卸载，收不到 pointerup。
onBeforeUnmount(endDrag);

function onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 48 : 16;
    const next = {
        ArrowLeft: props.width - step,
        ArrowRight: props.width + step,
        Home: NAV_WIDTH_MIN,
        End: props.max,
        Enter: props.defaultWidth,
        "0": props.defaultWidth,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    emit("commit", clamp(next));
}
</script>

<template>
    <Tooltip text="拖动调宽 · 双击复位" side="right" :disabled="active">
        <div
            class="nbdev-sidebar-resizer"
            role="separator"
            tabindex="0"
            aria-orientation="vertical"
            aria-label="调整左侧导航浮岛宽度"
            :aria-valuemin="NAV_WIDTH_MIN"
            :aria-valuemax="max"
            :aria-valuenow="width"
            :data-dragging="active || undefined"
            :data-collapsing="collapsing || undefined"
            data-shell="resize-nav"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="endDrag"
            @pointercancel="endDrag"
            @lostpointercapture="endDrag"
            @dblclick="emit('commit', clamp(defaultWidth))"
            @keydown="onKeydown"
        />
    </Tooltip>
</template>

<style scoped>
/* 盖在浮岛与主浮岛之间 8px 的缝上，两侧各多 1px 命中。 */
.nbdev-sidebar-resizer {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(100% - 1px);
    width: 10px;
    cursor: col-resize;
    touch-action: none;
    outline: none;
}
.nbdev-sidebar-resizer::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 4px;
    width: 2px;
    height: 36px;
    border-radius: 1px;
    background: color-mix(in srgb, var(--accent-main) 45%, var(--divider));
    opacity: 0;
    transform: translateY(-50%);
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-sidebar-resizer:hover::after {
    opacity: 1;
}
.nbdev-sidebar-resizer:focus-visible::after,
.nbdev-sidebar-resizer[data-dragging]::after {
    background: var(--accent-main);
    opacity: 1;
}
.nbdev-sidebar-resizer[data-collapsing]::after {
    background: var(--text-muted);
}
</style>
