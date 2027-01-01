<script setup lang="ts">
import {computed, useAttrs} from "vue";
import {useUiText} from "../../text-port";
import {useFieldContext} from "./field-context";
import type {ControlSize} from "../shared-types";

export type NumberInputSize = Extract<ControlSize, "sm" | "md">;
type StepDirection = "down" | "up";

const props = withDefaults(defineProps<{
    modelValue?: string;
    id?: string;
    name?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 微调按钮的读屏名称，按显示语言覆盖。 */
    incrementLabel?: string;
    decrementLabel?: string;
    required?: boolean;
    autofocus?: boolean;
    min?: string;
    max?: string;
    step?: string;
    /** 值为空（或不是数字）时按加、减从这个数起；缺省从 `min`（加）或 `max`（减）起。 */
    stepFrom?: string;
    size?: NumberInputSize;
    title?: string;
    /** 值到 `max` 时框里显示的字（例如“铺满”），不改 `modelValue`。 */
    maxText?: string;
}>(), {
    modelValue: "",
    id: "",
    name: "",
    placeholder: "",
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    autofocus: false,
    min: undefined,
    max: undefined,
    size: "md",
    step: "1",
    stepFrom: undefined,
    title: undefined,
    maxText: undefined,
});

const emit = defineEmits<{
    (e: "submit"): void;
    (e: "update:modelValue", value: string): void;
}>();

defineOptions({inheritAttrs: false});

const field = useFieldContext();
const attrs = useAttrs();
/** 读屏属性（`aria-*`、`role`）落在中间的输入上，写在外层读屏读不到；其余（class、data-*、监听）落在槽上。 */
const splitAttrs = computed(() => {
    const aria: Record<string, unknown> = {};
    const root: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) (key.startsWith("aria-") || key === "role" ? aria : root)[key] = value;
    return {aria, root};
});
const text = useUiText();
const incrementText = computed(() => props.incrementLabel ?? text("numberInput.increase"));
const decrementText = computed(() => props.decrementLabel ?? text("numberInput.decrease"));
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
/*
 * 左右是减与加，中间是槽里那张纸上的数字（w00066 t17 定稿，原来是右边上下两个小箭头）：仍能直接打字、用上下键。
 * 槽高取控件高度档，纸与两颗按钮都比槽矮 2×(描边 + 2px 内边距)，圆角从槽推出。
 */
const controlSizeClass = computed(() => props.size === "sm" ? "nb-ui-control-h-sm text-[length:var(--text-xs)]" : "nb-ui-control-h-md text-[length:var(--text-sm)]");
const innerSizeClass = computed(() => props.size === "sm"
    ? "h-[calc(var(--control-h-sm)-4px-var(--border-w)*2)]"
    : "h-[calc(var(--control-h-md)-4px-var(--border-w)*2)]");
const stepButtonSizeClass = computed(() => props.size === "sm"
    ? "w-[calc(var(--control-h-sm)-4px-var(--border-w)*2)]"
    : "w-[calc(var(--control-h-md)-4px-var(--border-w)*2)]");
const innerRadius = "rounded-[max(2px,calc(var(--radius-control)-2px-var(--border-w)))]";
const stepButtonClass = "flex shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[color-mix(in_srgb,var(--text-main)_10%,transparent)] hover:text-[var(--text-main)] not-disabled:active:scale-[0.93] not-disabled:active:bg-[color-mix(in_srgb,var(--text-main)_16%,transparent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:active:transform-none cursor-pointer transition-[background-color,color,transform] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]";
const shownValue = computed(() => {
    if (props.maxText === undefined) return props.modelValue;
    const max = maxNumber();
    return max !== null && Number.parseFloat(props.modelValue) >= max ? props.maxText : props.modelValue;
});
const stepAmount = computed(() => {
    const parsed = Number.parseFloat(props.step || "1");
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
});

/** 写入用户输入，保留中间态如空字符串、负号和小数点。 */
function updateValue(value: string): void {
    emit("update:modelValue", value);
}

/** 根据 step / min / max 执行一次上下步进。 */
function stepValueBy(direction: StepDirection): void {
    if (props.disabled || props.readonly) return;
    const current = Number.parseFloat(props.modelValue);
    const from = Number.parseFloat(props.stepFrom ?? "");
    const fallback = Number.isFinite(from) ? from : direction === "up" ? minNumber() ?? 0 : maxNumber() ?? 0;
    const base = Number.isFinite(current) ? current : fallback;
    const delta = direction === "up" ? stepAmount.value : -stepAmount.value;
    emit("update:modelValue", formatSteppedNumber(clampNumber(base + delta)));
}

/** Enter 提交、方向键步进，与步进按钮共用同一套逻辑。 */
function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
        event.preventDefault();
        emit("submit");
        return;
    }
    if (event.key === "ArrowUp") {
        event.preventDefault();
        stepValueBy("up");
        return;
    }
    if (event.key === "ArrowDown") {
        event.preventDefault();
        stepValueBy("down");
    }
}

/** 限制数字在 min / max 范围内。 */
function clampNumber(value: number): number {
    const min = minNumber();
    const max = maxNumber();
    if (min !== null && value < min) return min;
    if (max !== null && value > max) return max;
    return value;
}

/** 格式化步进后的数字，避免 0.1 + 0.2 一类浮点尾巴暴露到 UI。 */
function formatSteppedNumber(value: number): string {
    const decimals = decimalPlaces(props.step || "1");
    return decimals > 0 ? Number(value.toFixed(decimals)).toString() : Math.trunc(value).toString();
}

/** 解析 min。 */
function minNumber(): number | null {
    const parsed = Number.parseFloat(props.min ?? "");
    return Number.isFinite(parsed) ? parsed : null;
}

/** 解析 max。 */
function maxNumber(): number | null {
    const parsed = Number.parseFloat(props.max ?? "");
    return Number.isFinite(parsed) ? parsed : null;
}

/** 读取小数位数，用于步进后输出。 */
function decimalPlaces(value: string): number {
    const [, decimal = ""] = value.split(".");
    return decimal.length;
}
</script>

<template>
    <div
        v-bind="splitAttrs.root"
        class="nb-ui-trough nb-ui-focus-ring-offset-within flex w-full min-w-0 items-center gap-[2px] p-[2px] text-[var(--text-main)] transition-[outline-color,border-color,box-shadow,background-color,opacity] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
        :class="[controlSizeClass, isInvalid ? 'nb-ui-control-invalid' : '', props.disabled ? 'cursor-default opacity-50' : props.readonly ? 'cursor-default' : '']"
        :title="props.title"
    >
        <!-- 步进按钮不进 Tab 顺序：键盘用上下键步进，两颗按钮是给指针的。原生 spinner 的样式任何 CSS 都够不着，所以自己画。 -->
        <button
            type="button"
            :aria-label="decrementText"
            :title="decrementText"
            tabindex="-1"
            :class="[stepButtonClass, innerSizeClass, stepButtonSizeClass, innerRadius]"
            :disabled="props.disabled || props.readonly"
            @click="stepValueBy('down')"
        >
            <span class="i-lucide-minus h-3.5 w-3.5" aria-hidden="true"></span>
        </button>
        <input
            v-bind="splitAttrs.aria"
            :value="shownValue"
            :id="props.id || field?.inputId.value || undefined"
            :name="props.name || undefined"
            type="text"
            inputmode="decimal"
            :placeholder="props.placeholder"
            :disabled="props.disabled"
            :readonly="props.readonly"
            :required="props.required || field?.required.value"
            :autofocus="props.autofocus"
            :aria-describedby="field?.ariaDescribedby.value"
            :aria-invalid="isInvalid || undefined"
            class="nb-ui-trough-paper min-w-0 flex-1 px-1 text-center tabular-nums [font-weight:var(--weight-medium)] text-[inherit] text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)] placeholder:[font-weight:normal]"
            :class="[innerSizeClass, innerRadius]"
            @input="updateValue(($event.target as HTMLInputElement).value)"
            @keydown="handleKeydown"
        >
        <button
            type="button"
            :aria-label="incrementText"
            :title="incrementText"
            tabindex="-1"
            :class="[stepButtonClass, innerSizeClass, stepButtonSizeClass, innerRadius]"
            :disabled="props.disabled || props.readonly"
            @click="stepValueBy('up')"
        >
            <span class="i-lucide-plus h-3.5 w-3.5" aria-hidden="true"></span>
        </button>
    </div>
</template>
