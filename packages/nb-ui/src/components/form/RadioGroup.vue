<script setup lang="ts">
import {
    RadioGroupIndicator,
    RadioGroupItem,
    RadioGroupRoot,
} from "reka-ui";
import {computed, ref} from "vue";

import {useFieldContext} from "./field-context";
import type {ControlSize} from "../shared-types";

export interface RadioOption {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
}

export type RadioGroupSize = Extract<ControlSize, "sm" | "md">;

/**
 * 外观：`plain` 是圆钮加文字的竖排或横排；`tile` 是整块可点的选项框（w00053 t04 的问卷作答）：圆钮 18px（与勾选框的方框同大）、
 * 文字 `text-sm`，选中描强调色、加一层很淡的强调色底。`tile` 下 `columns` 选一列还是两列，`orientation` 不起作用。
 */
export type RadioGroupVariant = "plain" | "tile";

const props = withDefaults(defineProps<{
    modelValue?: string;
    defaultValue?: string;
    name?: string;
    disabled?: boolean;
    required?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，交互不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    orientation?: "horizontal" | "vertical";
    size?: RadioGroupSize;
    options?: RadioOption[];
    /** 外观；默认 "plain"。 */
    variant?: RadioGroupVariant;
    /** `tile` 下排几列；默认 1。别的外观下不起作用。 */
    columns?: 1 | 2;
}>(), {
    modelValue: undefined,
    defaultValue: undefined,
    name: undefined,
    disabled: false,
    required: false,
    invalid: false,
    readonly: false,
    orientation: "vertical",
    size: "md",
    options: () => [],
    variant: "plain",
    columns: 1,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
}>();

/** 组的名字来自字段的标签（`Field` 的组形态，docs/specs/ui/forms.md 输出 27）。 */
const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);

/**
 * 始终受控：reka 在 setup 时就定受控与否，之后不再变，只读与可编辑之间切换时靠传不传值来切受控会让选中停住。没给
 * `modelValue` 时值记在这里（初值是 `defaultValue`）；只读时不采纳变化、不发出去。
 */
const internal = ref(props.defaultValue ?? "");
const current = computed(() => props.modelValue ?? internal.value);
/** 只读时方向键仍在选项间移动焦点，选中不动。 */
const tile = computed(() => props.variant === "tile");
/**
 * 两列的选项框不设方向：reka 的漫游焦点在没设方向时上下左右四个键都按 DOM 顺序线性移动；设了竖排时左右键被忽略，
 * 两列里就只能上下走。线性顺序是先行后列（第一行左、右，第二行左……），同名 .md 写明。
 */
const rootOrientation = computed(() => (tile.value ? (props.columns === 2 ? undefined : "vertical") : props.orientation));
const rootLayout = computed(() => {
    if (tile.value) return props.columns === 2 ? "grid grid-cols-2 gap-1.5" : "flex flex-col gap-1.5";
    return props.orientation === "horizontal" ? "flex flex-row flex-wrap gap-4" : "flex flex-col gap-2.5";
});

function handleUpdate(value: unknown): void {
    if (props.readonly) return;
    internal.value = (value ?? "") as string;
    emit("update:modelValue", internal.value);
}
</script>

<template>
    <RadioGroupRoot
        :model-value="current"
        :default-value="props.defaultValue"
        :name="props.name"
        :disabled="props.disabled"
        :required="props.required || field?.required.value === true"
        :orientation="rootOrientation"
        v-bind="{id: field?.inputId.value}"
        :aria-labelledby="field?.labelId.value"
        :aria-describedby="field?.ariaDescribedby.value"
        :aria-invalid="isInvalid ? 'true' : undefined"
        :aria-readonly="props.readonly || undefined"
        :class="rootLayout"
        @update:model-value="handleUpdate"
    >
        <template v-if="props.options.length > 0">
            <label
                v-for="option in props.options"
                :key="option.value"
                class="group flex items-start gap-2.5 select-none leading-snug"
                :class="[
                    (props.disabled || option.disabled) ? 'cursor-not-allowed opacity-45' : props.readonly ? 'cursor-default' : 'cursor-pointer',
                    tile ? 'nb-radio-tile text-[length:var(--text-sm)]' : props.size === 'sm' ? 'text-[length:var(--text-xs)]' : 'text-[length:var(--text-sm)]',
                ]"
                :data-checked="tile && option.value === current ? '' : undefined"
                :data-disabled="tile && (props.disabled || option.disabled) ? '' : undefined"
            >
                <!-- 字号与行高写在 label 上，圆钮的 1lh 就是标签第一行的行高；上外边距让它落在第一行的竖直中线上，有说明时也不往下偏。 -->
                <RadioGroupItem
                    :value="option.value"
                    :disabled="option.disabled"
                    class="nb-ui-focus-ring relative flex shrink-0 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--text-main)_20%,transparent)] bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] transition-[background-color,border-color,transform,box-shadow] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] disabled:cursor-not-allowed disabled:active:transform-none focus-visible:border-[var(--focus-outline)] data-[state=checked]:border-[var(--accent-main)] data-[state=checked]:focus-visible:border-[var(--focus-outline)] data-[state=checked]:bg-[var(--accent-main)]"
                    :class="[
                        tile ? 'h-[18px] w-[18px] mt-[calc((1lh-18px)/2)]' : props.size === 'sm' ? 'h-4 w-4 mt-[calc((1lh-16px)/2)]' : 'h-5 w-5 mt-[calc((1lh-20px)/2)]',
                        // 选项框出错时只写 aria-invalid，不描红圆钮：由调用方把题干标成出错（w00053 t04 决定 8）。
                        isInvalid && !tile ? '!border-[color:var(--status-danger)]' : '',
                        // 只读不画成可点：悬停不描边、按下不缩。
                        props.readonly ? '' : 'hover:border-[var(--accent-main)] group-not-disabled:active:scale-[0.92]',
                    ]"
                >
                    <RadioGroupIndicator
                        class="flex items-center justify-center transition-transform motion-reduce:transition-none [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                    >
                        <span
                            class="block rounded-full bg-[var(--text-inverse)] shadow-sm"
                            :class="props.size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2'"
                        />
                    </RadioGroupIndicator>
                </RadioGroupItem>

                <div class="min-w-0 flex-1">
                    <span
                        class="block font-medium text-[var(--text-main)] transition-colors"
                    >{{ option.label }}</span>
                    <span
                        v-if="option.description"
                        class="block text-[var(--text-muted)] leading-tight mt-0.5"
                        :class="props.size === 'sm' ? 'text-[length:var(--text-2xs)]' : 'text-[length:var(--text-xs)]'"
                    >{{ option.description }}</span>
                </div>
            </label>
        </template>
        <template v-else>
            <slot />
        </template>
    </RadioGroupRoot>
</template>

<style scoped>
/* 选项框（`variant="tile"`）：整块可点，选中描强调色、加一层很淡的强调色底（强调色只表“选中”）。 */
.nb-radio-tile {
    box-sizing: border-box;
    align-items: center;
    min-height: 38px;
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-menu);
    background: var(--bg-panel);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.nb-radio-tile:hover:not([data-checked], [data-disabled]) {
    background: var(--bg-hover);
}

.nb-radio-tile[data-checked] {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
}
</style>
