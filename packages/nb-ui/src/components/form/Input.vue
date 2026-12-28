<script setup lang="ts">
import type {InputHTMLAttributes} from "vue";
import {computed, mergeProps, useSlots} from "vue";
import {useUiText} from "../../text-port";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {useFieldContext} from "./field-context";
import type {ControlSize} from "../shared-types";

export type InputType = "text" | "search" | "password" | "number";
export type InputSize = Extract<ControlSize, "sm" | "md" | "touch">;
/** `bare`：放在已有外框的容器里原地编辑，没有字段的外框；`inline`：平时像正文、聚焦才是字段（同名 .md 的“布局”）。 */
export type InputVariant = "default" | "bare" | "inline";

const props = withDefaults(defineProps<{
    modelValue?: string;
    id?: string;
    name?: string;
    type?: InputType;
    placeholder?: string;
    size?: InputSize;
    variant?: InputVariant;
    disabled?: boolean;
    readonly?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 清空按钮的读屏名称，按显示语言覆盖。 */
    clearLabel?: string;
    required?: boolean;
    autofocus?: boolean;
    autocomplete?: string;
    iconClass?: string;
    clearable?: boolean;
    inputmode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
    minlength?: number;
    maxlength?: number;
    step?: string;
    min?: string;
    max?: string;
} & /* @vue-ignore */ InputHTMLAttributes>(), {
    modelValue: "",
    id: "",
    name: "",
    type: "text",
    placeholder: "",
    size: "md",
    variant: "default",
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    autofocus: false,
    autocomplete: "",
    iconClass: "",
    clearable: false,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
    (e: "focus", event: FocusEvent): void;
    (e: "clear"): void;
}>();

const field = useFieldContext();
const text = useUiText();
const slots = useSlots();
const clearText = computed(() => props.clearLabel ?? text("input.clear"));
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);

const isSmall = computed(() => props.size === "sm");
const isBare = computed(() => props.variant === "bare");
const hasTrailing = computed(() => Boolean(slots.trailing));
// `bare` 不要左右内边距：留白由外面的容器给。`inline` 的字号与行高从容器继承，高度随行高，不按 `size`。
// 带 `#trailing` 框尾操作时收紧右内边距，让内嵌按钮贴着框尾同心落位，左内边距仍与其他输入框严格对齐。
const controlSizeClass = computed(() => {
    if (props.variant === "inline") return "";
    if (props.size === "touch") return isBare.value ? "h-[44px] text-[length:max(16px,var(--text-lg))]" : hasTrailing.value ? "h-[44px] pl-3.5 pr-[var(--space-2)] text-[length:max(16px,var(--text-lg))]" : "h-[44px] px-3.5 text-[length:max(16px,var(--text-lg))]";
    if (isSmall.value) return isBare.value ? "nb-ui-control-h-sm text-[length:var(--text-xs)]" : hasTrailing.value ? "nb-ui-control-h-sm pl-[calc(var(--control-px)*0.75)] pr-[var(--space-1)] text-[length:var(--text-xs)]" : "nb-ui-control-h-sm px-[calc(var(--control-px)*0.75)] text-[length:var(--text-xs)]";
    return isBare.value ? "nb-ui-control-h-md text-[length:var(--text-sm)]" : hasTrailing.value ? "nb-ui-control-h-md pl-[var(--control-px)] pr-[var(--space-2)] text-[length:var(--text-sm)]" : "nb-ui-control-h-md nb-ui-control-px text-[length:var(--text-sm)]";
});
// 字段的外框：`nb-ui-control` 带边框色、内阴影与聚焦光晕（styles.css 的表单控件状态基座）；`bare` 一样都不要。
const frameClass = computed(() => {
    if (isBare.value) return "bg-transparent";
    if (props.variant === "inline") return ["nb-ui-control-inline", isInvalid.value ? "nb-ui-control-invalid" : ""];
    return ["nb-ui-control rounded-[var(--radius-control)] border bg-[var(--control-surface)]", isInvalid.value ? "nb-ui-control-invalid" : ""];
});

// `inline` 的宽度补上两侧借出的留白（styles.css 的 `--nb-control-inline-width`），写在行内样式上，调用方的宽度类盖不掉。
const widthClass = computed(() => (props.variant === "inline" ? "" : "w-full"));
const widthStyle = computed(() => (props.variant === "inline" ? {width: "var(--nb-control-inline-width)"} : undefined));

// prefix 与裸 input 两个分支共享同一份属性绑定，排除组件层 size prop 避免原生 HTMLInputElement size 属性类型冲突
const inputAttrs = computed(() => ({
    value: props.modelValue,
    id: props.id || field?.inputId.value || undefined,
    name: props.name || undefined,
    type: props.type,
    placeholder: props.placeholder,
    disabled: props.disabled,
    readonly: props.readonly,
    required: props.required || field?.required.value,
    autofocus: props.autofocus,
    autocomplete: props.autocomplete || undefined,
    inputmode: props.inputmode,
    minlength: props.minlength,
    maxlength: props.maxlength,
    step: props.step,
    min: props.min,
    max: props.max,
    "aria-describedby": field?.ariaDescribedby.value,
    "aria-invalid": isInvalid.value || undefined,
}));

/*
 * 透传属性分两处落：读屏属性（`aria-*`、`role`）落在输入框上——装饰过的输入框（图标、清除按钮、前后缀）根是外层控件，
 * 名字写在外层上读屏读不到；其余（class、style、`data-*`、监听）落在外层控件上，宿主的选择器与尺寸测量按外层写。
 * 没有装饰时输入框自己就是根，全部落在它上面。
 */
defineOptions({inheritAttrs: false});

function splitAttrs(attrs: Record<string, unknown>): {
    aria: Record<string, unknown>;
    root: Record<string, unknown>;
    bare: Record<string, unknown>;
} {
    const aria: Record<string, unknown> = {};
    const root: Record<string, unknown> = {};
    const bare: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key === "class" || value === undefined) continue;
        bare[key] = value;
        (key.startsWith("aria-") || key === "role" ? aria : root)[key] = value;
    }
    return {aria, root, bare};
}

function wrapperClass(extraClass: unknown): string {
    return cn(
        "flex items-center gap-[var(--space-2)] text-[var(--text-main)] focus-within:outline-none",
        controlSizeClass.value,
        frameClass.value,
        widthClass.value,
        extraClass as ClassValue,
    );
}

function standaloneClass(extraClass: unknown): string {
    return cn(
        "nb-ui-native-input text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)] disabled:cursor-not-allowed disabled:opacity-60",
        controlSizeClass.value,
        frameClass.value,
        widthClass.value,
        extraClass as ClassValue,
    );
}

function handleClear(): void {
    emit("update:modelValue", "");
    emit("clear");
}
</script>

<template>
    <div
        v-if="$slots.prefix || $slots.suffix || $slots.trailing || props.iconClass || props.clearable"
        v-bind="splitAttrs($attrs).root"
        :class="wrapperClass($attrs.class)"
        :style="widthStyle"
    >
        <span v-if="props.iconClass" :class="props.iconClass" class="h-4 w-4 shrink-0 text-[var(--text-muted)] flex items-center justify-center self-center" aria-hidden="true" />
        <div v-if="$slots.prefix" class="inline-flex items-center self-center shrink-0 leading-none">
            <slot name="prefix"></slot>
        </div>
        <input
            v-bind="mergeProps(inputAttrs, splitAttrs($attrs).aria)"
            class="nb-ui-native-input min-w-0 flex-1 h-full bg-transparent text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)] disabled:cursor-not-allowed disabled:opacity-60"
            @focus="emit('focus', $event)"
            @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
        >
        <!-- 触控档的清空按钮点按区是 44px：图标用蒙版画在元素自身上，撑大元素会撑大图标，所以另包一层。 -->
        <button
            v-if="props.size === 'touch' && props.clearable && props.modelValue && !props.disabled && !props.readonly"
            type="button"
            :class="{'-mr-3.5': !isBare && !$slots.suffix && !$slots.trailing}"
            class="nb-ui-focus-ring-inset flex h-full w-[44px] shrink-0 cursor-pointer items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
            :aria-label="clearText"
            @click="handleClear"
        >
            <span class="i-lucide-x h-4 w-4" aria-hidden="true"></span>
        </button>
        <button
            v-else-if="props.clearable && props.modelValue && !props.disabled && !props.readonly"
            type="button"
            class="i-lucide-x h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer flex items-center justify-center self-center transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
            :aria-label="clearText"
            @click="handleClear"
        />
        <div v-if="$slots.suffix" class="inline-flex items-center self-center shrink-0 leading-none">
            <slot name="suffix"></slot>
        </div>
        <div v-if="$slots.trailing" class="inline-flex h-full items-center gap-[var(--space-1)] shrink-0 leading-none" data-input-trailing>
            <slot name="trailing"></slot>
        </div>
    </div>
    <input
        v-else
        v-bind="mergeProps(inputAttrs, splitAttrs($attrs).bare)"
        :class="standaloneClass($attrs.class)"
        :style="widthStyle"
        @focus="emit('focus', $event)"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    >
</template>
