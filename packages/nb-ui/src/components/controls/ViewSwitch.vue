<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed, mergeProps, nextTick, ref} from "vue";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {moveRoving, rovingMove} from "../../utils/roving";

import {useFieldContext} from "../form/field-context";
import type {ControlSize} from "../shared-types";
import {focusRingClass} from "./focus-ring";
import type {FocusRingStyle} from "./focus-ring";

defineOptions({inheritAttrs: false});

/**
 * 换看法切换器（同名 .md，w00076 t15 定稿）：无底槽，选项直接排开，选中的一项单独浮起为亮纸片（`.nb-ui-plate`）。
 *
 * - 零跳动：标签用 `.nb-ui-bold-stable` 预占粗体宽度，计数用 `tabular-nums` 并按组内最大位数预留最小宽度，边框始终占位；
 * - 键盘与无障碍：WAI-ARIA RadioGroup（ArrowLeft/ArrowRight/ArrowUp/ArrowDown/Home/End），只读时仅移焦点不改值。
 */

export type ViewSwitchValue = string | number | boolean | null;
export type ViewSwitchSize = Extract<ControlSize, "xs" | "sm" | "md" | "touch">;

export type ViewSwitchOption = {
    value: ViewSwitchValue;
    label?: string;
    iconClass?: string;
    count?: number | string;
    disabled?: boolean;
    title?: string;
    testId?: string;
};

const props = withDefaults(defineProps<{
    modelValue?: ViewSwitchValue;
    options: readonly ViewSwitchOption[];
    ariaLabel?: string;
    size?: ViewSwitchSize;
    fullWidth?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    describedby?: string;
    focusRing?: FocusRingStyle;
    itemClass?: string;
    activeItemClass?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    modelValue: undefined,
    ariaLabel: "",
    size: "sm",
    fullWidth: false,
    disabled: false,
    readonly: false,
    describedby: "",
    focusRing: "outer",
    itemClass: "",
    activeItemClass: "",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: ViewSwitchValue): void;
}>();

const rootRef = ref<HTMLDivElement | null>(null);
const field = useFieldContext();

function optionDisabled(option: ViewSwitchOption): boolean {
    return props.disabled || option.disabled === true;
}

function optionKey(option: ViewSwitchOption): string {
    return `${typeof option.value}:${String(option.value)}`;
}

function isSelected(option: ViewSwitchOption): boolean {
    return option.value === props.modelValue;
}

const describedby = computed(() => [field?.ariaDescribedby.value, props.describedby].filter((id) => id !== undefined && id !== "").join(" ") || undefined);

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
            "aria-readonly": props.readonly || undefined,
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

/** 有数字计数时预留同量级最小宽度（至少 2ch），数字在 0–99 之间变化时不牵动相邻项。 */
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
    const gap = props.size === "xs" || props.size === "sm" ? "gap-[var(--space-1)]" : "gap-[var(--space-2)]";
    return cn(
        "relative max-w-full items-center select-none box-border",
        props.fullWidth ? "grid w-full grid-flow-col auto-cols-[minmax(0,1fr)]" : "inline-flex flex-nowrap",
        gap,
        props.disabled ? "opacity-45" : "",
        extraClass as ClassValue,
    );
}

function sizeClass(option: ViewSwitchOption): string {
    const hasText = Boolean(option.label) || option.count !== undefined;
    if (props.size === "touch") {
        return hasText
            ? "h-[44px] px-3.5 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-md)]"
            : "h-[44px] px-3 rounded-[var(--radius-button-md)] text-[length:var(--text-md)]";
    }
    if (props.size === "md") {
        return hasText
            ? "h-[var(--control-h-md)] px-3 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-sm)]"
            : "h-[var(--control-h-md)] px-2.5 rounded-[var(--radius-button-md)] text-[length:var(--text-sm)]";
    }
    if (props.size === "xs") {
        return hasText
            ? "h-[24px] px-2 gap-1 rounded-[var(--radius-control)] text-[length:var(--text-xs)]"
            : "h-[24px] px-1.5 rounded-[var(--radius-control)] text-[length:var(--text-xs)]";
    }
    return hasText
        ? "h-[var(--control-h-sm)] px-2.5 gap-1.5 rounded-[var(--radius-control)] text-[length:var(--text-xs)]"
        : "h-[var(--control-h-sm)] px-2 rounded-[var(--radius-control)] text-[length:var(--text-xs)]";
}

function optionButtonClass(option: ViewSwitchOption): string {
    const selected = isSelected(option);
    return cn(
        focusRingClass(props.focusRing),
        "group relative inline-flex min-w-0 shrink items-center justify-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent",
        "transition-[background-color,border-color,color,box-shadow,transform,opacity,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]",
        sizeClass(option),
        selected
            ? "nb-ui-plate text-[var(--text-main)] [font-weight:var(--weight-strong)]"
            : props.readonly
                ? "text-[var(--text-secondary)] [font-weight:var(--weight-medium)]"
                : "text-[var(--text-secondary)] [font-weight:var(--weight-medium)] hover:bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)] hover:text-[var(--text-main)]",
        option.disabled === true && !props.disabled ? "opacity-35" : "",
        props.readonly ? "cursor-default" : "cursor-pointer not-disabled:active:scale-[0.975]",
        "disabled:cursor-not-allowed disabled:hover:bg-transparent",
        props.itemClass,
        selected ? props.activeItemClass : "",
    );
}

function iconSizeClass(): string {
    if (props.size === "xs") return "size-3.5";
    return "size-4";
}

function selectOption(option: ViewSwitchOption): void {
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
                        iconSizeClass(),
                        isSelected(option)
                            ? 'text-[var(--accent-main)]'
                            : props.readonly
                                ? 'text-[var(--text-muted)]'
                                : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]',
                    ]"
                    class="shrink-0 transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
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
