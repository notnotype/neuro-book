<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed, mergeProps, nextTick, ref} from "vue";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {moveRoving, rovingMove} from "../../utils/roving";

import {focusRingClass} from "../controls/focus-ring";
import type {FocusRingStyle} from "../controls/focus-ring";
import type {ControlSize} from "../shared-types";
import {useFieldContext} from "./field-context";

defineOptions({inheritAttrs: false});

/**
 * 表单定值独立小块选择（同名 .md，w00076 t15 定稿，对照 `options.html` 方案甲 `.a-form-group` / `.a-form-plate`）：
 * - 无统一底槽，每项是分开的独立块；未选中轻退浅底细框（`.nb-ui-choice-idle`），选中浮起亮纸并带强调色描边（`.nb-ui-plate-lift`）；
 * - 满足 `docs/specs/ui/forms.md` 输出 26–28 的表单控件统一合同（`Field` 组形态、可选 `modelValue`、只读、禁用、出错）。
 */

export type ChoiceGroupValue = string | number | boolean | null;
export type ChoiceGroupSize = Extract<ControlSize, "sm" | "md" | "touch">;

export type ChoiceGroupOption = {
    value: ChoiceGroupValue;
    label?: string;
    iconClass?: string;
    count?: number | string;
    disabled?: boolean;
    title?: string;
    testId?: string;
};

const props = withDefaults(defineProps<{
    modelValue?: ChoiceGroupValue;
    options: readonly ChoiceGroupOption[];
    ariaLabel?: string;
    size?: ChoiceGroupSize;
    fullWidth?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    invalid?: boolean;
    required?: boolean;
    describedby?: string;
    focusRing?: FocusRingStyle;
    itemClass?: string;
    activeItemClass?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    modelValue: undefined,
    ariaLabel: "",
    size: "md",
    fullWidth: false,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    describedby: "",
    focusRing: "outer",
    itemClass: "",
    activeItemClass: "",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: ChoiceGroupValue): void;
}>();

const rootRef = ref<HTMLDivElement | null>(null);
const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
const describedby = computed(() => [field?.ariaDescribedby.value, props.describedby].filter((id) => id !== undefined && id !== "").join(" ") || undefined);

function optionDisabled(option: ChoiceGroupOption): boolean {
    return props.disabled || option.disabled === true;
}

function optionKey(option: ChoiceGroupOption): string {
    return `${typeof option.value}:${String(option.value)}`;
}

function isSelected(option: ChoiceGroupOption): boolean {
    return option.value === props.modelValue;
}

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

function rootAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
    return mergeProps(
        {
            id: field?.inputId.value,
            "aria-label": props.ariaLabel || undefined,
            "aria-labelledby": field?.labelId.value,
            "aria-describedby": describedby.value,
            "aria-invalid": isInvalid.value ? "true" : undefined,
            "aria-readonly": props.readonly || undefined,
            "aria-required": props.required || field?.required.value === true || undefined,
            "aria-disabled": props.disabled || undefined,
        },
        omitClass(attrs),
    );
}

const enabledOptions = computed(() => props.options.filter((opt) => !optionDisabled(opt)));

const tabStopKey = computed(() => {
    const selected = props.options.find((opt) => isSelected(opt));
    const option = selected !== undefined && !optionDisabled(selected) ? selected : enabledOptions.value[0];
    return option === undefined ? null : optionKey(option);
});

const countMinWidth = computed(() => {
    let maxDigits = 0;
    for (const option of props.options) {
        if (typeof option.count === "number") {
            maxDigits = Math.max(maxDigits, String(option.count).length);
        }
    }
    return maxDigits > 0 ? `${String(Math.max(2, maxDigits))}ch` : undefined;
});

function rootClass(extraClass: unknown): string {
    return cn(
        "relative max-w-full items-center gap-1.5 select-none box-border",
        props.fullWidth ? "grid w-full grid-flow-col auto-cols-[minmax(0,1fr)]" : "inline-flex flex-wrap",
        props.disabled ? "opacity-45" : "",
        extraClass as ClassValue,
    );
}

function sizeClass(option: ChoiceGroupOption): string {
    const hasText = Boolean(option.label) || option.count !== undefined;
    if (props.size === "touch") {
        return hasText
            ? "h-[44px] px-3.5 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-md)]"
            : "h-[44px] px-3 rounded-[var(--radius-button-md)] text-[length:var(--text-md)]";
    }
    if (props.size === "sm") {
        return hasText
            ? "h-[var(--control-h-sm)] px-2.5 gap-1.5 rounded-[var(--radius-control)] text-[length:var(--text-xs)]"
            : "h-[var(--control-h-sm)] px-2 rounded-[var(--radius-control)] text-[length:var(--text-xs)]";
    }
    return hasText
        ? "h-[var(--control-h-md)] px-3 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-sm)]"
        : "h-[var(--control-h-md)] px-2.5 rounded-[var(--radius-button-md)] text-[length:var(--text-sm)]";
}

function optionButtonClass(option: ChoiceGroupOption): string {
    const selected = isSelected(option);
    return cn(
        focusRingClass(props.focusRing),
        "group relative inline-flex min-w-0 items-center justify-center whitespace-nowrap box-border border-[length:var(--border-w)]",
        "transition-[background-color,border-color,color,box-shadow,transform,opacity,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]",
        sizeClass(option),
        selected
            ? "nb-ui-plate-lift text-[var(--text-main)] [font-weight:var(--weight-strong)]"
            : "nb-ui-choice-idle text-[var(--text-secondary)] [font-weight:var(--weight-medium)]",
        !selected && !props.readonly ? "hover:text-[var(--text-main)]" : "",
        isInvalid.value ? "!border-[color:var(--status-danger)]" : "",
        option.disabled === true && !props.disabled ? "opacity-35" : "",
        props.readonly ? "cursor-default" : "cursor-pointer not-disabled:active:scale-[0.975]",
        "disabled:cursor-not-allowed",
        props.itemClass,
        selected ? props.activeItemClass : "",
    );
}

function selectOption(option: ChoiceGroupOption): void {
    if (optionDisabled(option) || props.readonly) return;
    emit("update:modelValue", option.value);
}

function handleKeydown(event: KeyboardEvent): void {
    const enabled = enabledOptions.value;
    if (enabled.length <= 1) return;
    const move = rovingMove(event.key, "both");
    if (move === null) return;
    event.preventDefault();

    const focusedKey = (document.activeElement as HTMLElement | null)?.dataset?.optionKey;
    const from = props.readonly
        ? enabled.findIndex((opt) => optionKey(opt) === focusedKey)
        : enabled.findIndex((opt) => isSelected(opt));
    const targetOpt = enabled[moveRoving(enabled, from, move)];
    if (targetOpt === undefined) return;
    if (!props.readonly) selectOption(targetOpt);
    const key = optionKey(targetOpt);
    void nextTick(() => {
        const buttons = Array.from(rootRef.value?.querySelectorAll<HTMLButtonElement>("button[role='radio']") ?? []);
        buttons.find((btn) => btn.dataset.optionKey === key)?.focus();
    });
}
</script>

<template>
    <div
        ref="rootRef"
        role="radiogroup"
        v-bind="rootAttrs($attrs)"
        :class="rootClass($attrs.class)"
        @keydown="handleKeydown"
    >
        <button
            v-for="option in props.options"
            :key="optionKey(option)"
            type="button"
            role="radio"
            :data-option-key="optionKey(option)"
            :data-value="String(option.value)"
            :aria-checked="isSelected(option)"
            :aria-readonly="props.readonly ? 'true' : undefined"
            :tabindex="optionKey(option) === tabStopKey ? 0 : -1"
            :disabled="optionDisabled(option)"
            :aria-label="option.title || option.label || undefined"
            :title="option.title || option.label"
            :data-testid="option.testId"
            :class="optionButtonClass(option)"
            @click="selectOption(option)"
        >
            <slot name="option-prefix" :option="option" :selected="isSelected(option)">
                <span
                    v-if="option.iconClass"
                    :class="[
                        option.iconClass,
                        isSelected(option)
                            ? 'text-[var(--accent-main)]'
                            : props.readonly
                                ? 'text-[var(--text-muted)]'
                                : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]',
                    ]"
                    class="size-4 shrink-0 transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                    aria-hidden="true"
                />
            </slot>
            <span v-if="option.label" class="nb-ui-bold-stable" :data-label="option.label">
                <span>{{ option.label }}</span>
            </span>
            <span
                v-if="option.count !== undefined"
                class="shrink-0 text-left font-mono tabular-nums leading-none [font-weight:var(--weight-medium)] text-[length:var(--text-2xs)] transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                :class="isSelected(option) ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'"
                :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
            >
                {{ option.count }}
            </span>
        </button>
    </div>
</template>
