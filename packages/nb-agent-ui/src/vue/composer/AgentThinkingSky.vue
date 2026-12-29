<script setup lang="ts">
import {computed, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {THINKING_LEVEL_KEYS, THINKING_SHORT_KEYS} from "../../composer-actions";
import type {ComposerThinkingStyle} from "../../types";
import {useAgentText} from "../host";
import {useThinkingSky} from "./sky/use-thinking-sky";

/** 思考档的滑杆，背后是一片随档位变化的星空（行为见同名 `.md`）。受控：拨了只发事件，值由宿主给回来。 */
const props = withDefaults(defineProps<{
    /** 能选的档，从低到高（能关时第一项是 `off`）。 */
    levels: readonly string[];
    value: string | null;
    /** 默认是哪一档：自己改过之后，那里留一颗空心星；不知道时为 null。 */
    home?: string | null;
    /** 现在这一档是跟随来的，不是自己选的。 */
    inherited?: boolean;
    skyStyle?: ComposerThinkingStyle;
    /** 高档的星辉漫过整张浮层；缺省收在滑杆底座与四缘，列表的字更清楚。 */
    lush?: boolean;
    /** 所在的浮层开着；关上就停掉动画。 */
    active?: boolean;
    /** 垫在整张浮层下面的画布（它的父元素就是浮层）：给了，高档的星辰会漫出滑杆。 */
    aura?: HTMLCanvasElement | null;
    describedby?: string;
}>(), {
    home: null,
    inherited: false,
    skyStyle: "armillary",
    lush: false,
    active: true,
    aura: null,
    describedby: undefined,
});

const emit = defineEmits<{
    (e: "select", level: string): void;
}>();
defineSlots<{
    /** 右侧的一小格：跟随谁，或“还原”。 */
    default?: () => unknown;
}>();

const {t} = useAgentText();
const label = (level: string, keys: Record<string, Parameters<typeof t>[0]>): string => {
    const key = keys[level];
    return key === undefined ? level : t(key);
};

const root = useTemplateRef<HTMLElement>("root");
const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const stops = useTemplateRef<HTMLElement>("stops");

const given = computed(() => {
    const at = props.levels.indexOf(props.value ?? props.home ?? "medium");
    return Math.max(0, at);
});
/** 正拖到哪一档：字跟着手走，松手才由宿主的值接管。 */
const dragged = ref<number | null>(null);
const index = computed(() => dragged.value ?? given.value);
/** 没有指定档位（交给服务商）：星停在默认档或中档的位置，但不把哪一档的字标成选中。 */
const unset = computed(() => props.value === null && dragged.value === null);
const own = computed(() => !props.inherited && !unset.value);
const valueText = computed(() => {
    const level = props.levels[index.value];
    return unset.value || level === undefined ? t("composer.model.effortProviderDefault") : label(level, THINKING_LEVEL_KEYS);
});

const sky = useThinkingSky({
    root: () => root.value,
    canvas: () => canvas.value,
    aura: () => props.aura,
    stops: () => stops.value,
    style: () => props.skyStyle,
    lush: () => props.lush,
    levels: () => props.levels,
    home: () => (props.home === null ? -1 : props.levels.indexOf(props.home)),
    index: () => index.value,
    own: () => own.value,
    active: () => props.active,
});

/**
 * 刚才是用户拨的：宿主回来的值到最高档时才发光波。会话里别处改的、保存失败退回来的都不算；“还原”是用户点的，
 * 由调用方经 `celebrate` 说明。
 */
let byUser = false;
function choose(next: number): void {
    const to = Math.max(0, Math.min(props.levels.length - 1, next));
    const level = props.levels[to];
    if (level === undefined) return;
    forgetAnswer();
    byUser = to !== given.value;
    // 跟随来的当前档再选一次也要发：钉成自己选的。
    emit("select", level);
}
watch([given, own], ([next, isOwn]) => {
    forgetAnswer();
    sky.settle(next, isOwn, byUser);
    byUser = false;
}, {flush: "post"});
/** 点了“还原”之后等宿主回写的上限，和选档的一样长：写失败时什么都没变，这一下就作废，不留给之后别处的改动。 */
const ANSWER_MS = 1500;
let answerTimer: ReturnType<typeof setTimeout> | null = null;
function forgetAnswer(): void {
    if (answerTimer !== null) clearTimeout(answerTimer);
    answerTimer = null;
}
onBeforeUnmount(forgetAnswer);
defineExpose({
    /** 接下来那次换档是用户要的（例如点了“还原”）；宿主一直不改就作废。 */
    celebrate(): void {
        forgetAnswer();
        byUser = true;
        answerTimer = setTimeout(() => {
            answerTimer = null;
            byUser = false;
        }, ANSWER_MS);
    },
});

// ─── 指针：按下就换到那一档，移动超过 3 像素才算拖 ─────────────────────────

const DRAG_THRESHOLD = 3;
let press: {readonly id: number; readonly x: number; moved: boolean} | null = null;
/** 指针对着第几档，带小数：0 是第一档的正中。 */
function placeAt(event: PointerEvent): number {
    const box = stops.value?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return index.value;
    return ((event.clientX - box.left) / box.width) * props.levels.length - 0.5;
}
const nearest = (place: number): number => Math.max(0, Math.min(props.levels.length - 1, Math.round(place)));
/** 焦点是指针给的：不画键盘焦点框，免得盖在星空上（键盘打开的浮层里点一下，浏览器照样算 `:focus-visible`）。按了键就画。 */
const pointed = ref(false);
function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || press !== null) return;
    press = {id: event.pointerId, x: event.clientX, moved: false};
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    pointed.value = true;
    (event.currentTarget as HTMLElement).focus({preventScroll: true});
    // 左边的“思考”两个字也在滑杆里，按在那里不换档。
    if (placeAt(event) >= -0.5) choose(nearest(placeAt(event)));
}
function onPointerMove(event: PointerEvent): void {
    if (press === null || press.id !== event.pointerId) return;
    if (!press.moved && Math.abs(event.clientX - press.x) < DRAG_THRESHOLD) return;
    press.moved = true;
    const place = placeAt(event);
    sky.drag(place);
    const to = nearest(place);
    if (to === index.value) return;
    dragged.value = to;
    choose(to);
}
function endPress(event: PointerEvent): void {
    if (press === null || press.id !== event.pointerId) return;
    const {moved} = press;
    press = null;
    if (!moved) return;
    sky.release(index.value);
    dragged.value = null;
}
onBeforeUnmount(() => {
    press = null;
});

function onKeydown(event: KeyboardEvent): void {
    pointed.value = false;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const last = props.levels.length - 1;
    const to = {ArrowRight: index.value + 1, ArrowUp: index.value + 1, ArrowLeft: index.value - 1, ArrowDown: index.value - 1, Home: 0, End: last}[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = Math.max(0, Math.min(last, to));
    if (next !== index.value) choose(next);
}
</script>

<template>
    <div ref="root" class="acv-thinking-sky" :class="[`is-${props.skyStyle}`, {'is-custom': own, 'is-lush': props.lush}]">
        <canvas ref="canvas" class="acv-thinking-sky__canvas" aria-hidden="true" />
        <div
            class="acv-thinking-sky__slider"
            :class="{'is-pointed': pointed}"
            role="slider"
            tabindex="0"
            :aria-label="t('composer.model.thinking')"
            aria-valuemin="0"
            :aria-valuemax="props.levels.length - 1"
            :aria-valuenow="index"
            :aria-valuetext="valueText"
            :aria-describedby="props.describedby"
            data-model-picker-thinking
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="endPress"
            @pointercancel="endPress"
            @lostpointercapture="endPress"
            @keydown="onKeydown"
            @blur="pointed = false"
        >
            <span class="acv-thinking-sky__label" aria-hidden="true">{{ t("composer.model.thinking") }}</span>
            <div ref="stops" class="acv-thinking-sky__stops" aria-hidden="true">
                <span v-for="(level, at) in props.levels" :key="level" class="acv-thinking-sky__stop" :class="{'is-active': at === index && !unset}" :title="label(level, THINKING_LEVEL_KEYS)" :data-thinking-level="level">
                    <span class="acv-thinking-sky__name" :data-label="label(level, THINKING_SHORT_KEYS)">{{ label(level, THINKING_SHORT_KEYS) }}</span>
                </span>
            </div>
        </div>
        <div class="acv-thinking-sky__meta"><slot /></div>
    </div>
</template>

<style scoped>
.acv-thinking-sky {
    --thinking-left: 36px;
    --thinking-right: 60px;

    position: relative;
    height: 46px;
    font-size: var(--text-xs);
    user-select: none;
}

/*
 * 画布垫在字下面、不占位置；它比控件大，光可以往上伸。伸进列表的那一截收到几乎没有：滚到底的那一行就贴在控件上方，字要看得清。
 * `--sky-rise` 是画布顶边到控件顶边的距离，由画布定尺寸时写上；控件上方 12px 起就是列表。
 */
.acv-thinking-sky__canvas {
    --sky-rise: 0px;

    position: absolute;
    mask-image: linear-gradient(to bottom, transparent calc(var(--sky-rise) - 26px), color-mix(in srgb, var(--text-main) 14%, transparent) calc(var(--sky-rise) - 12px), var(--text-main) var(--sky-rise));
    max-width: none;
    pointer-events: none;
}

.acv-thinking-sky.is-lush .acv-thinking-sky__canvas {
    mask-image: none;
}

.acv-thinking-sky__slider {
    position: absolute;
    inset: 0 var(--thinking-right) 0 0;
    border-radius: var(--radius-button-md);
    cursor: grab;
    touch-action: none;
}

.acv-thinking-sky__slider:active {
    cursor: grabbing;
}

.acv-thinking-sky__slider:focus-visible:not(.is-pointed) {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
}

.acv-thinking-sky__label {
    position: absolute;
    bottom: 0;
    left: 2px;
    color: var(--text-muted);
    line-height: 16px;
}

.acv-thinking-sky__stops {
    position: absolute;
    inset: 0 0 0 var(--thinking-left);
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
}

/* 每一档的整列都是热区，字只占底下一行。 */
.acv-thinking-sky__stop {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    color: var(--text-muted);
    line-height: 16px;
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

.acv-thinking-sky__stop:hover,
.acv-thinking-sky__stop.is-active {
    color: var(--text-main);
}

/* 先占好加粗后的宽度，选中变粗时字框不动。 */
.acv-thinking-sky__name {
    display: grid;
    justify-items: center;
}

.acv-thinking-sky__name::after {
    height: 0;
    overflow: hidden;
    content: attr(data-label);
    font-weight: var(--weight-strong);
    visibility: hidden;
}

.acv-thinking-sky__stop.is-active {
    font-weight: var(--weight-strong);
}

.acv-thinking-sky.is-custom .acv-thinking-sky__stop.is-active {
    color: var(--sky-text);
}

.acv-thinking-sky.is-custom.is-eclipse .acv-thinking-sky__stop.is-active {
    color: var(--sky-text-eclipse);
}

/* 光会从字底下经过：用底色描一圈，字始终看得清。 */
.acv-thinking-sky :is(.acv-thinking-sky__label, .acv-thinking-sky__stop, .acv-thinking-sky__meta) {
    text-shadow: 0 0 2px var(--sky-paper), 0 0 3px var(--sky-paper), 0 0 5px var(--sky-paper);
}

.acv-thinking-sky__meta {
    position: absolute;
    right: 0;
    bottom: -4px;
    display: flex;
    width: var(--thinking-right);
    height: 24px;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    color: var(--text-muted);
    white-space: nowrap;
}

@container (max-width: 340px) {
    .acv-thinking-sky {
        --thinking-left: 30px;
        --thinking-right: 52px;
    }
}
</style>
