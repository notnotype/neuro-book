<script setup lang="ts">
/**
 * 星海（同名 .md）：两层画布加上压在星上的按钮。画布只管画，能点、能聚焦、读屏念得到的都是页面元素；位置每帧由引擎给，直接写进样式，
 * 不经响应式：几十颗星每帧各走一遍渲染会掉帧。
 */
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {createCosmos} from "../cosmos/engine";
import type {Cosmos} from "../cosmos/engine";
import type {CosmosScene} from "../cosmos/scene";
import type {SkyStar} from "../opening";
import {MAJOR_SIZE} from "../seeds/genres";
import {useReducedMotion} from "../use-page";

defineOptions({name: "CosmosStage"});

const props = defineProps<{
    scene: Omit<CosmosScene, "stars" | "hovered">;
    stars: ReadonlyArray<SkyStar & {readonly glow: number}>;
    /** 能拖、能点星；只在寻星那一幕为真。 */
    interactive: boolean;
    label: string;
}>();
const emit = defineEmits<{
    /** 镜头已经推到这颗星跟前。 */
    pick: [star: SkyStar];
    /** 作者移动镜头后停在了这里（星海坐标）。 */
    rest: [x: number, y: number];
}>();

/** 手指或鼠标挪过这么远才算拖动，不到就还是点击。 */
const DRAG_THRESHOLD = 4;
const PAN_STEP = 110;

const root = ref<HTMLElement | null>(null);
const deep = ref<HTMLCanvasElement | null>(null);
const ink = ref<HTMLCanvasElement | null>(null);
const layer = ref<HTMLElement | null>(null);
const reduced = useReducedMotion();
const hovered = ref<string | null>(null);
const approaching = ref<string | null>(null);
const dragging = ref(false);
const near = ref(false);

let cosmos: Cosmos | null = null;
let observer: ResizeObserver | null = null;
let size = {width: 0, height: 0};
const buttons = new Map<string, HTMLElement>();

const full = computed<CosmosScene>(() => ({...props.scene, selected: approaching.value ?? props.scene.selected, hovered: hovered.value, stars: props.stars.map(({id, x, y, size: magnitude, glow}) => ({id, x, y, size: magnitude, glow}))}));
const hoveredStar = computed(() => (hovered.value === null ? null : props.stars.find((star) => star.id === hovered.value) ?? null));

function hold(id: string, element: unknown): void {
    if (element instanceof HTMLElement) buttons.set(id, element);
    else buttons.delete(id);
}

const card = ref<HTMLElement | null>(null);
function follow(place: (x: number, y: number) => {readonly x: number; readonly y: number}, zoom: number, act: number): void {
    if (layer.value === null || act > 0.8) return;
    near.value = zoom > 1.45;
    for (const star of props.stars) {
        const element = buttons.get(star.id);
        if (element === undefined) continue;
        const {x, y} = place(star.x, star.y);
        const inside = x > -60 && x < size.width + 60 && y > -60 && y < size.height + 60;
        // 画面外的星藏起来：Tab 不会落到看不见的按钮上。
        element.style.visibility = inside ? "visible" : "hidden";
        if (inside) element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    const star = hoveredStar.value;
    if (card.value === null || star === null) return;
    const {x, y} = place(star.x, star.y);
    const half = card.value.offsetWidth / 2 + 12;
    const below = y + 58 + card.value.offsetHeight < size.height;
    card.value.style.transform = `translate3d(${Math.min(size.width - half, Math.max(half, x)).toFixed(1)}px, ${(below ? y + 50 : y - 30 - card.value.offsetHeight).toFixed(1)}px, 0)`;
}

onMounted(() => {
    if (root.value === null || deep.value === null || ink.value === null) return;
    cosmos = createCosmos({
        deep: deep.value,
        ink: ink.value,
        reduced: reduced.value,
        onFrame: follow,
        onRest: (x, y) => emit("rest", x, y),
    });
    root.value.dataset.cosmosLayer = cosmos.solid ? "webgl" : "canvas";
    cosmos.setScene(full.value);
    const measure = (): void => {
        size = {width: root.value?.clientWidth ?? 0, height: root.value?.clientHeight ?? 0};
        cosmos?.resize(size.width, size.height);
    };
    measure();
    observer = new ResizeObserver(measure);
    observer.observe(root.value);
});
onBeforeUnmount(() => {
    observer?.disconnect();
    cosmos?.dispose();
    cosmos = null;
});
watch(full, (scene) => cosmos?.setScene(scene));
watch(reduced, (value) => cosmos?.setReduced(value));
watch(() => props.interactive, (interactive) => {
    if (interactive) approaching.value = null;
    else hovered.value = null;
});

function approachStar(star: SkyStar): void {
    if (!props.interactive || cosmos === null) return;
    approaching.value = star.id;
    hovered.value = null;
    cosmos.flyTo(star.x, star.y, () => {
        approaching.value = null;
        emit("pick", star);
    });
}

// 拖动、双指缩放、滚轮与键盘

const pointers = new Map<number, {x: number; y: number}>();
let start = {x: 0, y: 0};
let speed = {x: 0, y: 0};
let movedAt = 0;
let suppressClick = false;

function onDown(event: PointerEvent): void {
    if (!props.interactive || (event.pointerType === "mouse" && event.button !== 0)) return;
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (pointers.size === 1) {
        start = {x: event.clientX, y: event.clientY};
        speed = {x: 0, y: 0};
        suppressClick = false;
    }
}
function onMove(event: PointerEvent): void {
    const previous = pointers.get(event.pointerId);
    if (previous === undefined || cosmos === null) return;
    const point = {x: event.clientX, y: event.clientY};
    if (pointers.size === 2) {
        const other = [...pointers].find(([id]) => id !== event.pointerId)![1];
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(point.x - other.x, point.y - other.y);
        const box = root.value!.getBoundingClientRect();
        if (before > 0) cosmos.zoomAt(after / before, (point.x + other.x) / 2 - box.left, (point.y + other.y) / 2 - box.top);
        suppressClick = true;
        pointers.set(event.pointerId, point);
        return;
    }
    if (!dragging.value) {
        if (Math.hypot(point.x - start.x, point.y - start.y) < DRAG_THRESHOLD) return;
        dragging.value = true;
        suppressClick = true;
        hovered.value = null;
        cosmos.hold();
        // 过了门槛才捕获：按下就捕获的话，落在星上的点击会变成落在画布上。
        root.value?.setPointerCapture(event.pointerId);
    }
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    speed = {x: speed.x * 0.4 + dx * 0.6, y: speed.y * 0.4 + dy * 0.6};
    movedAt = event.timeStamp;
    cosmos.panBy(dx, dy);
    pointers.set(event.pointerId, point);
}
function onUp(event: PointerEvent): void {
    if (!pointers.delete(event.pointerId) || !dragging.value || pointers.size > 0) return;
    dragging.value = false;
    // 停了一会儿才松手：不滑。
    const still = event.timeStamp - movedAt > 80;
    cosmos?.release(still ? 0 : speed.x, still ? 0 : speed.y);
}
function onClickCapture(event: MouseEvent): void {
    if (!suppressClick) return;
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
}
function onWheel(event: WheelEvent): void {
    if (!props.interactive || root.value === null) return;
    event.preventDefault();
    const box = root.value.getBoundingClientRect();
    cosmos?.zoomAt(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.03 : 0.0014)), event.clientX - box.left, event.clientY - box.top);
}
function zoom(factor: number): void {
    cosmos?.zoomAt(factor, size.width / 2, size.height / 2);
}
function onKey(event: KeyboardEvent): void {
    if (!props.interactive || event.ctrlKey || event.metaKey || event.altKey) return;
    const pan = {ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]}[event.key];
    if (pan !== undefined) cosmos?.panBy(pan[0]! * PAN_STEP, pan[1]! * PAN_STEP);
    else if (event.key === "+" || event.key === "=") zoom(1.25);
    else if (event.key === "-") zoom(0.8);
    else if (event.key === "0") cosmos?.recenter();
    else return;
    event.preventDefault();
}

defineExpose({approach: approachStar, zoom, recenter: () => cosmos?.recenter()});
</script>

<template>
    <div
        ref="root"
        class="stage nb-ui-focus-ring-inset"
        :class="{interactive, dragging}"
        role="group"
        :tabindex="interactive ? 0 : -1"
        :aria-label="label"
        data-cosmos
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @click.capture="onClickCapture"
        @wheel="onWheel"
        @keydown="onKey"
    >
        <canvas ref="deep" class="canvas" aria-hidden="true"></canvas>
        <canvas ref="ink" class="canvas" aria-hidden="true"></canvas>
        <div v-show="interactive" ref="layer" class="layer" :class="{near, leaving: approaching !== null}">
            <button
                v-for="star in stars"
                :key="star.id"
                :ref="(element) => hold(star.id, element)"
                type="button"
                class="star"
                :class="{major: star.size >= MAJOR_SIZE, dim: star.glow < 0.5, lit: hovered === star.id}"
                :data-star="star.id"
                :data-star-kind="star.kind"
                :aria-label="star.genreName === '' ? star.title : `${star.title} · ${star.genreName}`"
                @pointerenter="hovered = $event.pointerType === 'mouse' && !dragging ? star.id : hovered"
                @pointerleave="hovered = null"
                @focus="hovered = ($event.currentTarget as HTMLElement).matches(':focus-visible') ? star.id : hovered"
                @blur="hovered = null"
                @click="approachStar(star)"
            >
                <span class="point"></span>
                <span class="name">{{ star.title }}</span>
            </button>
            <div v-if="hoveredStar !== null" ref="card" class="card nb-surface-glass-elevated" aria-hidden="true">
                <p class="card-genre">{{ hoveredStar.genreName }}</p>
                <p class="card-seed">{{ hoveredStar.seed }}</p>
            </div>
        </div>
    </div>
</template>

<style scoped>
.stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
}

.stage.interactive {
    cursor: grab;
}

.stage.dragging {
    cursor: grabbing;
}

.canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}

.layer {
    position: absolute;
    inset: 0;
    transition: opacity var(--motion-base) var(--ease-spring);
}

.layer.leaving {
    opacity: 0;
}

/* 中心落在星心上，位置由引擎每帧写；命中区就是按钮自己，读屏与自动化量得到它的大小。 */
.star {
    position: absolute;
    top: 0;
    left: 0;
    width: 40px;
    height: 40px;
    margin: -20px 0 0 -20px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-main);
    cursor: pointer;
    outline: none;
    visibility: hidden;
}

.point {
    position: absolute;
    inset: 0;
    border-radius: 50%;
}

.star:focus-visible .point {
    box-shadow: 0 0 0 2px var(--accent-main);
}

.name {
    position: absolute;
    top: 34px;
    left: 50%;
    transform: translateX(-50%);
    padding: 2px 6px;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 20px;
    white-space: nowrap;
    opacity: 0;
    /* 星名压在星尘上：同底色的软边把字托出来，不另画底板。 */
    text-shadow: 0 0 3px var(--bg-main), 0 0 6px var(--bg-main), 0 0 10px var(--bg-main), 0 0 14px var(--bg-main);
    transition: opacity var(--motion-base) var(--ease-spring);
}

.major .name {
    font-size: var(--text-md);
    opacity: 0.94;
}

.near .name {
    opacity: 0.88;
}

.dim .name {
    opacity: 0;
}

.star.lit .name {
    opacity: 1;
}

.card {
    position: absolute;
    top: 0;
    left: 0;
    width: 256px;
    margin-left: -128px;
    padding: var(--space-5) var(--space-6);
    border-radius: var(--radius-panel);
    pointer-events: none;
    animation: card-in var(--motion-fast) var(--ease-spring);
}

.card-genre {
    margin: 0 0 var(--space-2);
    color: var(--accent-text);
    font-size: var(--text-xs);
}

.card-seed {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.7;
}

@keyframes card-in {
    from {
        opacity: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .card {
        animation: none;
    }

    .layer,
    .name {
        transition: none;
    }
}
</style>
