<script setup lang="ts">
/** 自动保存画成一条线（同名 .md）：前面是打字，虚线是停手，圆点是存好；停手以后存时圆点能左右拖。 */
import {computed, shallowRef} from "vue";

import {useEditorText} from "../../text";

defineOptions({name: "AutoSaveBeat"});

export type AutoSaveMode = "off" | "afterDelay" | "onFocusChange" | "onWindowChange";

const props = defineProps<{
    mode: AutoSaveMode;
    /** 停手多久以后存，毫秒。 */
    delay: number;
    disabled: boolean;
}>();
const emit = defineEmits<{(event: "update:delay", delay: number): void}>();

const text = useEditorText();

const KEYS = [18, 30, 12, 38, 24, 34, 16, 28, 42, 20, 32, 14, 36, 26, 18, 40, 22, 30, 16, 34, 24, 38, 20, 28];
const TYPED = 250;
const PER_SECOND = 44;
/** 线上能拖的一段；设置本身允许 0.1 秒到 10 分钟，线外的值圆点停在两头，精确的数在下面那一行填。 */
const MIN = 500;
const MAX = 5000;
const STEP = 500;

const draft = shallowRef<number | null>(null);
const shown = computed(() => draft.value ?? props.delay);
const clamp = (value: number): number => Math.min(Math.max(value, MIN), MAX);
const end = computed(() => (props.mode === "afterDelay" ? TYPED + 22 + clamp(shown.value) / 1000 * PER_SECOND : TYPED + 190));
const EVENTS = {
    off: "i-lucide-save",
    onFocusChange: "i-lucide-arrow-right-left",
    onWindowChange: "i-lucide-app-window",
} as const;
const seconds = computed(() => String(Math.round(shown.value / 100) / 10));

function grab(event: PointerEvent): void {
    const knob = event.currentTarget;
    if (props.disabled || !(knob instanceof HTMLElement) || event.button !== 0) return;
    const from = clamp(props.delay);
    knob.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent): void => {
        draft.value = clamp(Math.round((from + (next.clientX - event.clientX) / PER_SECOND * 1000) / STEP) * STEP);
    };
    const done = (finished: Event): void => {
        knob.removeEventListener("pointermove", move);
        knob.removeEventListener("pointerup", done);
        knob.removeEventListener("pointercancel", done);
        const value = draft.value;
        draft.value = null;
        if (finished.type === "pointerup" && value !== null && value !== props.delay) emit("update:delay", value);
    };
    knob.addEventListener("pointermove", move);
    knob.addEventListener("pointerup", done);
    knob.addEventListener("pointercancel", done);
}

function nudge(event: KeyboardEvent): void {
    const step = {ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP}[event.key];
    if (props.disabled || step === undefined) return;
    event.preventDefault();
    const value = clamp(props.delay + step);
    if (value !== props.delay) emit("update:delay", value);
}
</script>

<template>
    <div class="auto-save-beat" :data-mode="mode" data-auto-save-beat>
        <svg class="auto-save-beat__line" :key="mode" height="64" aria-hidden="true">
            <rect v-for="(height, index) in KEYS" :key="index" class="auto-save-beat__key" :x="index * 10" :y="32 - height / 2" width="3.5" :height="height" rx="1.75" :style="{animationDelay: `${String(index * 12)}ms`}" />
            <line class="auto-save-beat__gap" y1="32" y2="32" :x1="TYPED" :x2="end - 24" />
        </svg>
        <span v-if="mode !== 'afterDelay'" class="auto-save-beat__event" aria-hidden="true"><i :class="EVENTS[mode]"></i>{{ text(`settingsPages.nbook.editor.beat.${mode}`) }}</span>
        <div
            v-if="mode === 'afterDelay'"
            class="auto-save-beat__saved nb-ui-focus-ring"
            role="slider"
            :tabindex="disabled ? -1 : 0"
            :aria-label="text('settings.autoSaveDelay.title')"
            :aria-valuemin="MIN"
            :aria-valuemax="MAX"
            :aria-valuenow="clamp(shown)"
            :aria-valuetext="text('settingsPages.nbook.editor.beat.afterDelay', {seconds})"
            :aria-disabled="disabled ? 'true' : undefined"
            :data-held="draft === null ? undefined : ''"
            :style="{left: `${String(24 + end)}px`}"
            data-auto-save-knob
            @pointerdown="grab"
            @keydown="nudge"
        ><b><i class="i-lucide-check"></i></b>{{ text("settingsPages.nbook.editor.beat.afterDelay", {seconds}) }}</div>
        <div v-else class="auto-save-beat__saved" :style="{left: `${String(24 + end)}px`}"><b><i class="i-lucide-check"></i></b>{{ text("settingsPages.nbook.editor.beat.saved") }}</div>
    </div>
</template>

<style scoped>
.auto-save-beat {
    position: relative;
    height: 92px;
    overflow: clip;
    user-select: none;
}

.auto-save-beat__line {
    position: absolute;
    top: 14px;
    left: 24px;
    width: calc(100% - 24px);
    overflow: visible;
}

.auto-save-beat__key {
    fill: color-mix(in srgb, var(--text-main) 62%, transparent);
    transform-origin: 0 32px;
    animation: auto-save-beat-key var(--motion-move) both var(--ease-layout);
}

@keyframes auto-save-beat-key {
    from {
        scale: 1 0;
    }
}

.auto-save-beat__gap {
    stroke: color-mix(in srgb, var(--text-main) 30%, transparent);
    stroke-width: 2;
    stroke-dasharray: 1 7;
    stroke-linecap: round;
}

.auto-save-beat__event {
    position: absolute;
    top: 33px;
    left: 354px;
    display: flex;
    height: 26px;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text-main) 7%, var(--panel-surface));
    font-size: 13px;
    white-space: nowrap;
    translate: -50% 0;
}

.auto-save-beat__event i {
    width: 14px;
    height: 14px;
}

.auto-save-beat__saved {
    position: absolute;
    top: 30px;
    display: flex;
    height: 32px;
    align-items: center;
    gap: 8px;
    padding-right: 10px;
    border-radius: var(--radius-control);
    font-size: var(--text-sm);
    white-space: nowrap;
    touch-action: none;
    transition: left var(--motion-move) var(--ease-layout);
    translate: -16px 0;
}

.auto-save-beat__saved[role="slider"]:not([aria-disabled]) {
    cursor: ew-resize;
}

.auto-save-beat__saved[data-held] {
    transition: none;
}

.auto-save-beat__saved b {
    display: grid;
    width: 32px;
    height: 32px;
    place-items: center;
    border-radius: var(--radius-control);
    background: var(--accent-main);
    color: var(--text-inverse);
    transition: scale var(--motion-fast) var(--ease-layout);
}

.auto-save-beat__saved[role="slider"]:not([aria-disabled]):hover b {
    scale: 1.08;
}

.auto-save-beat__saved i {
    width: 16px;
    height: 16px;
}
</style>
