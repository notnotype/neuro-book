<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed} from "vue";

import {useUiText} from "../../text-port";
import {
    SliderRange,
    SliderRoot,
    SliderThumb,
    SliderTrack,
} from "reka-ui";
import type {ControlSize} from "../shared-types";

export type SliderSize = Extract<ControlSize, "sm" | "md" | "lg">;

const props = withDefaults(defineProps<{
    modelValue?: number | number[];
    defaultValue?: number | number[];
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    orientation?: "horizontal" | "vertical";
    size?: SliderSize;
    name?: string;
    ariaLabel?: string;
    /**
     * 画在轨道下方的刻度点（取值，落在 min 到 max 之外的不画），缺省不画。最常见的是给一个缺省值，
     * 让人拖走以后还看得出原来在哪（w00066 t17 定稿的“缺省刻度点”）。只是标记，不吸附、不改步长。
     */
    marks?: number[];
} & /* @vue-ignore */ HTMLAttributes>(), {
    modelValue: undefined,
    defaultValue: () => [0],
    min: 0,
    max: 100,
    step: 1,
    disabled: false,
    orientation: "horizontal",
    size: "md",
    name: undefined,
    ariaLabel: undefined,
    marks: () => [],
});

const text = useUiText();

const emit = defineEmits<{
    (e: "update:modelValue", value: number | number[]): void;
    (e: "valueCommit", value: number | number[]): void;
}>();

// 统一将单数值/数组归一化为 Reka UI 接受的 number[] 结构
const normalizedValue = computed(() => {
    if (props.modelValue === undefined) return undefined;
    return Array.isArray(props.modelValue) ? props.modelValue : [props.modelValue];
});

const normalizedDefaultValue = computed(() => {
    return Array.isArray(props.defaultValue) ? props.defaultValue : [props.defaultValue];
});

function handleUpdate(val: number[] | undefined) {
    if (!val) return;
    // 如果外部传入的是单个 number，则解包单值；否则派发数组
    if (typeof props.modelValue === "number" || (props.modelValue === undefined && !Array.isArray(props.defaultValue))) {
        emit("update:modelValue", val[0] ?? 0);
    } else {
        emit("update:modelValue", val);
    }
}

function handleValueCommit(val: number[]) {
    if (typeof props.modelValue === "number" || (props.modelValue === undefined && !Array.isArray(props.defaultValue))) {
        emit("valueCommit", val[0] ?? 0);
    } else {
        emit("valueCommit", val);
    }
}

/*
 * 尺寸：细轨道加一颗竖着的圆角纸钮（w00066 t17 定稿，原来是圆钮）。钮沿轨道方向窄、垂直方向高，
 * 纵向滑块把钮横过来。钮的长宽同时决定刻度点的位置（见 markStyle），改这里要一起改 KNOB。
 */
const KNOB = {sm: {along: 10, across: 18}, md: {along: 12, across: 22}, lg: {along: 14, across: 26}} as const;

const trackSizeClass = computed(() => {
    if (props.orientation === "vertical") {
        if (props.size === "sm") return "w-[2px] h-full";
        if (props.size === "lg") return "w-1 h-full";
        return "w-[3px] h-full";
    }
    if (props.size === "sm") return "h-[2px] w-full";
    if (props.size === "lg") return "h-1 w-full";
    return "h-[3px] w-full";
});

const thumbStyle = computed(() => {
    const knob = KNOB[props.size];
    const vertical = props.orientation === "vertical";
    return {
        width: `${vertical ? knob.across : knob.along}px`,
        height: `${vertical ? knob.along : knob.across}px`,
        borderRadius: `${knob.along / 2}px`,
    };
});

const visibleMarks = computed(() => props.marks.filter((mark) => mark >= props.min && mark <= props.max && props.max > props.min));

/**
 * 刻度点与钮的中心对齐：reka 把钮收在轨道两端以内，钮中心在 p% 处再挪 半钮宽 ×(1 − p/50)
 * （reka-ui `Slider/utils` 的 getThumbInBoundsOffset），点按同一条式子摆。纵向从下往上数。
 */
function markStyle(mark: number): Record<string, string> {
    const percent = ((mark - props.min) / (props.max - props.min)) * 100;
    const half = KNOB[props.size].along / 2;
    const position = `calc(${percent}% + ${half * (1 - percent / 50)}px)`;
    return props.orientation === "vertical" ? {bottom: position} : {left: position};
}

// Thumb 数量推导
const thumbCount = computed(() => {
    if (Array.isArray(props.modelValue)) return props.modelValue.length;
    if (Array.isArray(props.defaultValue)) return props.defaultValue.length;
    return 1;
});
</script>

<template>
    <SliderRoot
        :model-value="normalizedValue"
        :default-value="normalizedDefaultValue"
        :min="props.min"
        :max="props.max"
        :step="props.step"
        :disabled="props.disabled"
        :orientation="props.orientation"
        :name="props.name"
        class="relative flex items-center select-none touch-none cursor-pointer data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45"
        :class="[
            props.orientation === 'vertical' ? 'flex-col h-full min-h-[100px] w-7 justify-center' : 'w-full min-w-[80px] h-7',
        ]"
        @update:model-value="handleUpdate"
        @value-commit="handleValueCommit"
    >
        <!-- 轨道底槽 -->
        <SliderTrack
            class="relative grow rounded-[var(--radius-pill)] bg-[color-mix(in_srgb,var(--text-main)_16%,transparent)] overflow-hidden"
            :class="trackSizeClass"
        >
            <!-- 激活范围高亮条 -->
            <!-- reka 只给范围条写起止位置，横向的高度、纵向的宽度要自己撑满轨道，否则条是 0 像素 -->
            <SliderRange
                class="absolute rounded-[var(--radius-pill)] bg-[var(--accent-main)]"
                :class="props.orientation === 'vertical' ? 'w-full' : 'h-full'"
            />
        </SliderTrack>

        <!-- 刻度点：在轨道外侧（横向在下、纵向在右），钮压不住它；装饰性的，读屏不读。 -->
        <span
            v-for="mark in visibleMarks"
            :key="mark"
            class="pointer-events-none absolute h-[3px] w-[3px] rounded-full bg-[var(--text-muted)]"
            :class="props.orientation === 'vertical' ? 'left-[calc(50%+6px)] translate-y-1/2' : 'top-[calc(50%+6px)] -translate-x-1/2'"
            :style="markStyle(mark)"
            aria-hidden="true"
            data-slider-mark
        />
        <!-- 纸钮：悬停与拖动时描边换强调色；焦点是隔一道缝的实线外环。按下不缩放：钮跟着指针走，缩放读成抖动。 -->
        <SliderThumb
            v-for="index in thumbCount"
            :key="index"
            :aria-label="props.ariaLabel || text('slider.thumb', {index})"
            class="nb-ui-focus-ring-offset block box-border border-[length:var(--border-w)] border-[color-mix(in_srgb,var(--text-main)_24%,transparent)] bg-[var(--control-knob)] shadow-[0_1px_2px_color-mix(in_srgb,var(--shadow-color)_22%,transparent)] transition-[border-color,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] hover:border-[var(--accent-main)] active:border-[var(--accent-main)] focus-visible:border-[var(--accent-main)] data-[disabled]:hover:border-[color-mix(in_srgb,var(--text-main)_24%,transparent)] data-[disabled]:cursor-not-allowed"
            :style="thumbStyle"
        />
    </SliderRoot>
</template>
