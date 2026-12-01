<script setup lang="ts">
import {computed, provide, ref} from "vue";
import {
    CheckboxGroupRoot,
} from "reka-ui";
import Checkbox from "./Checkbox.vue";
import {NB_CHOICE_GROUP_INVALID_KEY, NB_FIELD_CONTEXT_KEY, useFieldContext} from "./field-context";

/** 外观：同 `RadioGroup` 的 `RadioGroupVariant`；`tile` 是整块可点的选项框。 */
export type CheckboxGroupVariant = "plain" | "tile";

export interface CheckboxOption {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
}

const props = withDefaults(defineProps<{
    modelValue?: string[];
    defaultValue?: string[];
    options?: CheckboxOption[];
    orientation?: "horizontal" | "vertical";
    disabled?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，交互不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 外观；默认 "plain"。 */
    variant?: CheckboxGroupVariant;
    /** `tile` 下排几列；默认 1。别的外观下不起作用。 */
    columns?: 1 | 2;
}>(), {
    modelValue: undefined,
    defaultValue: () => [],
    options: () => [],
    orientation: "vertical",
    disabled: false,
    invalid: false,
    readonly: false,
    variant: "plain",
    columns: 1,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string[]): void;
}>();

/**
 * 字段的上下文只用在组根：名字、说明与出错都标在组上。组里的复选框看不到它，否则每个都拿到字段的 id、各自标红
 * （docs/specs/ui/forms.md 输出 27）。
 */
const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
provide(NB_FIELD_CONTEXT_KEY, null);
const tile = computed(() => props.variant === "tile");
// 选项框出错时只在组上写 aria-invalid，不把每个方框描红：由调用方把题干标成出错（w00053 t04 决定 8）。
provide(NB_CHOICE_GROUP_INVALID_KEY, computed(() => isInvalid.value && !tile.value));
const rootLayout = computed(() => {
    if (tile.value) return props.columns === 2 ? "grid grid-cols-2 gap-1.5" : "flex flex-col gap-1.5";
    return props.orientation === "horizontal" ? "flex flex-row flex-wrap items-center gap-3" : "flex flex-col gap-3";
});

/** 没给 `modelValue` 时选中的值记在这里（初值是 `defaultValue`），勾第二项不会丢掉第一项。 */
const internal = ref<string[]>([...props.defaultValue]);
const selected = computed(() => props.modelValue ?? internal.value);

function isChecked(val: string): boolean {
    return selected.value.includes(val);
}

/** 只读时组里的复选框自己拦下点击，不会走到这里。 */
function handleToggle(val: string, checked: boolean): void {
    const current = [...selected.value];
    const idx = current.indexOf(val);
    if (checked && idx === -1) {
        current.push(val);
    } else if (!checked && idx !== -1) {
        current.splice(idx, 1);
    }
    internal.value = current;
    emit("update:modelValue", current);
}
</script>

<template>
    <CheckboxGroupRoot
        :model-value="selected"
        :disabled="props.disabled"
        :orientation="tile ? (props.columns === 2 ? undefined : 'vertical') : props.orientation"
        role="group"
        v-bind="{id: field?.inputId.value}"
        :aria-labelledby="field?.labelId.value"
        :aria-describedby="field?.ariaDescribedby.value"
        :aria-invalid="isInvalid ? 'true' : undefined"
        class="select-none"
        :class="rootLayout"
        @update:model-value="(val) => emit('update:modelValue', val as string[])"
    >
        <div
            v-for="opt in props.options"
            :key="opt.value"
            class="flex items-start gap-2"
        >
            <!-- 选项框：勾选框的根就是 label，样式加在它上面，点框里任何地方都切换。 -->
            <Checkbox
                :class="tile ? 'nb-checkbox-tile' : undefined"
                :data-checked="tile && isChecked(opt.value) ? '' : undefined"
                :data-disabled="tile && (props.disabled || opt.disabled) ? '' : undefined"
                :model-value="isChecked(opt.value)"
                :label="opt.label"
                :description="opt.description"
                :disabled="props.disabled || opt.disabled"
                :readonly="props.readonly"
                @update:model-value="handleToggle(opt.value, $event)"
            />
        </div>
    </CheckboxGroupRoot>
</template>

<style scoped>
/* 同 RadioGroup 的 `.nb-radio-tile`：整块可点，选中描强调色、加一层很淡的强调色底。 */
.nb-checkbox-tile {
    box-sizing: border-box;
    display: flex;
    flex: 1;
    align-items: center;
    min-height: 38px;
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-menu);
    background: var(--bg-panel);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.nb-checkbox-tile:hover:not([data-checked], [data-disabled]) {
    background: var(--bg-hover);
}

.nb-checkbox-tile[data-checked] {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
}
</style>
