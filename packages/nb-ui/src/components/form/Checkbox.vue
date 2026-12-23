<script setup lang="ts">
import type {LabelHTMLAttributes} from "vue";
import {computed, inject, nextTick, ref, useSlots} from "vue";
import {NB_CHOICE_GROUP_INVALID_KEY, useFieldContext} from "./field-context";

/**
 * 复选框。
 *
 * 视觉特征：
 * 1. 形态：md 是 18px 方框、圆角 5px；sm 是 15px、圆角 4px，字 `--text-xs`（放在紧凑的行里，例如窗口的拖动条）；
 * 2. 未选中态：0.5px 微边框 + 内阴影凹槽底座；
 * 3. 选中态：纯正 Apple 渐变蓝底（var(--accent-main)）+ 纯白反色加粗对勾 [✓]，支持半选 [-]（Indeterminate）；
 * 4. 触觉动效：按压 active:scale-[0.92] 物理微回弹。
 */

const props = withDefaults(defineProps<{
    modelValue?: boolean | "indeterminate";
    indeterminate?: boolean;
    label?: string;
    description?: string;
    /** 只画方框（没有 label、description 与默认插槽）时给原生框的可访问名称；放在 Field 里时名字来自字段标签，不用给。 */
    ariaLabel?: string;
    id?: string;
    name?: string;
    disabled?: boolean;
    required?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，交互不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 尺寸：`md` 18px 方框、`--text-sm` 的字；`sm` 15px 方框、`--text-xs` 的字。 */
    size?: "sm" | "md";
    /** 文字的颜色：`main` 正文色；`secondary` 次要色，和旁边的小标签同一档（例如窗口拖动条里的“日常”）。 */
    labelTone?: "main" | "secondary";
} & /* @vue-ignore */ LabelHTMLAttributes>(), {
    modelValue: undefined,
    indeterminate: false,
    label: "",
    description: "",
    ariaLabel: undefined,
    id: "",
    name: "",
    disabled: false,
    required: false,
    invalid: false,
    readonly: false,
    size: "md",
    labelTone: "main",
});

const isSmall = computed(() => props.size === "sm");

const emit = defineEmits<{
    (e: "update:modelValue", value: boolean): void;
    (e: "focus", event: FocusEvent): void;
}>();

const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
/** 在出错的复选组里：只描红，不写 aria-invalid（出错写在组上）。 */
const groupInvalid = inject(NB_CHOICE_GROUP_INVALID_KEY, null);
const showsInvalid = computed(() => isInvalid.value || groupInvalid?.value === true);
/** 没给 `modelValue` 时勾选记在这里，原生框与发出的值一致。 */
const internal = ref(false);
const current = computed(() => props.modelValue ?? internal.value);
const isIndeterminate = computed(() => props.indeterminate || current.value === "indeterminate");
const isChecked = computed(() => current.value === true && !isIndeterminate.value);
const slots = useSlots();
/** 没有文字时只画方框：不留文字列，方框也不按文字行高下移。插槽有没有不是响应式的，每次渲染现取，不放进 computed。 */
function hasText(): boolean {
    return Boolean(props.label || props.description || slots.default);
}

/** 原生复选框没有只读：拦下点击（空格也经点击），值与勾选都不变。 */
function handleClick(event: MouseEvent): void {
    if (props.readonly) event.preventDefault();
}

function handleChange(event: Event): void {
    if (props.disabled) return;
    const target = event.target as HTMLInputElement;
    internal.value = target.checked;
    emit("update:modelValue", target.checked);
    // 受控而调用方没有采纳这次变化时，原生框已经翻了，Vue 的 `:checked` 没变不会重写：等调用方更新后按当前值摆回去。
    void nextTick(() => {
        target.checked = isChecked.value;
    });
}
</script>

<template>
    <label
        class="group relative inline-flex items-start select-none transition-opacity"
        :class="[props.labelTone === 'secondary' ? 'text-[var(--text-secondary)]' : 'text-[var(--text-main)]', isSmall ? 'gap-2 text-[length:var(--text-xs)]' : 'gap-2.5 text-[length:var(--text-sm)]', props.disabled ? 'cursor-not-allowed opacity-40' : props.readonly ? 'cursor-default' : 'cursor-pointer']"
    >
        <!-- relative：sr-only（绝对定位）的 input 以 label 为包含块。否则包含块落到外层，外层的滚动不带着 input 走，
             聚焦它时浏览器会去滚外面 overflow: hidden 的容器，把内容推出视野（见同名 .md 的“布局”）。 -->
        <input
            type="checkbox"
            :id="props.id || field?.inputId.value || undefined"
            :name="props.name || undefined"
            :checked="isChecked"
            :disabled="props.disabled"
            :required="props.required || field?.required.value"
            :aria-checked="isIndeterminate ? 'mixed' : (isChecked ? 'true' : 'false')"
            :aria-label="props.ariaLabel"
            :aria-describedby="field?.ariaDescribedby.value"
            :aria-invalid="isInvalid || undefined"
            :aria-readonly="props.readonly || undefined"
            class="peer sr-only"
            @focus="emit('focus', $event)"
            @click="handleClick"
            @change="handleChange"
        >
        <!-- 上外边距让方框落在标签第一行的竖直中线上（1lh 是继承来的行高）；行高比方框矮时是负的，方框上下各探出一点，照样居中。方框要与 input 同级，peer-focus-visible 才画得出焦点环。 -->
        <span
            class="inline-flex shrink-0 items-center justify-center border-[1.5px] [outline:var(--focus-outline-width)_solid_transparent] [outline-offset:var(--focus-outline-offset)] transition-[background-color,border-color,color,outline-color,transform] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] not-disabled:group-active:scale-[0.92] forced-colors:[outline-style:none] forced-colors:peer-focus-visible:[outline-style:solid]"
            :class="[
                isSmall ? 'h-[15px] w-[15px] rounded-[5px]' : 'h-[18px] w-[18px] rounded-[6px]',
                hasText() ? (isSmall ? 'mt-[calc((1lh-15px)/2)]' : 'mt-[calc((1lh-18px)/2)]') : '',
                (isChecked || isIndeterminate)
                    ? 'border-[var(--accent-main)] bg-[var(--accent-main)] text-[var(--text-inverse)]'
                    : 'border-[color-mix(in_srgb,var(--text-main)_26%,transparent)] bg-[var(--bg-panel)] text-transparent group-hover:border-[color-mix(in_srgb,var(--text-main)_40%,transparent)]',
                // 焦点是隔一道缝的实线外环（同 Button），不改方框的边色；出错时环与边都是危险色。
                showsInvalid
                    ? '!border-[color:var(--status-danger)] peer-focus-visible:[outline-color:var(--status-danger)]'
                    : 'peer-focus-visible:[outline-color:var(--focus-outline)]',
            ]"
        >
            <!-- 勾与横线画在同一个 12×12 的画布里，画布与方框的几何中心重合（w00066 t17 定稿：偏差 0）；字色随方框的 text-[var(--text-inverse)]。 -->
            <svg v-if="isIndeterminate" viewBox="0 0 12 12" fill="none" class="block shrink-0 pointer-events-none" :class="isSmall ? 'h-2.5 w-2.5' : 'h-3 w-3'" aria-hidden="true">
                <path d="M3 6H9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
            <svg v-else-if="isChecked" viewBox="0 0 12 12" fill="none" class="block shrink-0 pointer-events-none" :class="isSmall ? 'h-2.5 w-2.5' : 'h-3 w-3'" aria-hidden="true">
                <path d="M2.5 6.2L5 8.7L9.5 3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        </span>
        <!-- min-w-0：调用方把整个复选框放进窄格里时，插槽里的长名字能截断，不撑出去。 -->
        <span v-if="hasText()" class="inline-flex min-w-0 flex-col">
            <slot>{{ props.label }}</slot>
            <span v-if="props.description" class="text-xs text-[var(--text-muted)] mt-0.5">{{ props.description }}</span>
        </span>
    </label>
</template>
