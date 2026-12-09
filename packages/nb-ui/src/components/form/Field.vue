<script setup lang="ts">
import {computed, provide, useId, useSlots} from "vue";
import {NB_FIELD_CONTEXT_KEY} from "./field-context";

const props = withDefaults(defineProps<{
    label?: string;
    description?: string;
    error?: string;
    for?: string;
    required?: boolean;
    /**
     * 组形态：根是 `div`，标签是带 id 的元素，不是 `<label for>`。给单选组、复选组这类由几个控件组成的字段用，它们读
     * 上下文的 `labelId` 写 `aria-labelledby`；`<label>` 里放一组单选，读屏读不出组名。
     */
    group?: boolean;
    /** 标签的分量：`md` 14px 主文字色；`sm` 12px 次要色，标签与控件靠得更近（表单密、值比标签重要时）。 */
    size?: "sm" | "md";
    /** `stack` 标签在控件上面；`inline` 标签在控件左边、与控件的第一行文字同一条基线。 */
    layout?: "stack" | "inline";
    /** `inline` 时标签那一列的宽（CSS 长度）：几行字段给同一个宽，控件就左对齐成一列；不给时按标签自己的宽。 */
    labelWidth?: string;
    /** 标签只给读屏（控件旁没有可见的标签）：控件仍有名字，`required` 照常传给控件，只是不画可见的标签与必填星。给了它 `layout="inline"` 与 `label-extra` 不起作用，字段按标签在上的结构排。 */
    hideLabel?: boolean;
}>(), {
    label: "",
    description: "",
    error: "",
    for: "",
    required: false,
    group: false,
    size: "md",
    layout: "stack",
    labelWidth: "",
    hideLabel: false,
});

const slots = useSlots();
/**
 * 标签行右侧有操作（`label-extra`）时，根不能再是 `<label>`：控件的读屏名字取自整个 `<label>` 的文字，操作的字会拼进去
 * （“设定变化 添加变化”）。这时根是 `div`，标签自己是 `<label for>`，操作放在它旁边。
 */
const inline = computed(() => props.layout === "inline" && !props.hideLabel);
// 标签在左时一行里放不下标签、控件之外的第三样，`label-extra` 只在标签在上时画。
const hasLabelExtra = computed(() => Boolean(props.label) && slots["label-extra"] !== undefined && !inline.value && !props.hideLabel);
const rootTag = computed(() => (props.group || hasLabelExtra.value ? "div" : "label"));

const generatedId = useId();
const inputId = computed(() => props.for || `nb-field-${generatedId}`);
const labelId = computed(() => props.label ? `${inputId.value}-label` : undefined);
const descriptionId = computed(() => props.description ? `${inputId.value}-description` : undefined);
const errorId = computed(() => props.error ? `${inputId.value}-error` : undefined);
const ariaDescribedby = computed(() => [errorId.value, descriptionId.value].filter(Boolean).join(" ") || undefined);
const invalid = computed(() => Boolean(props.error));

const labelClass = computed(() => (props.hideLabel ? "sr-only" : props.size === "sm"
    ? "text-[length:var(--text-xs)] [font-weight:var(--weight-medium)] text-[var(--text-secondary)]"
    : "text-[length:var(--text-sm)] [font-weight:var(--weight-medium)] text-[var(--text-main)]"));
/*
 * 标签在左：两列网格，按第一条基线对齐。单行控件里标签与控件的字同一行；会折行的控件（标签输入、一排胶囊）标签停在第一行，
 * 不跟着整块居中往下掉。控件与描述包在第二列的一格里，插槽给几个节点都不会跑进标签那一列。
 */
const rootClass = computed(() => {
    if (inline.value) return "grid items-baseline gap-x-[var(--space-4)]";
    return props.size === "sm" ? "block space-y-1" : "block space-y-1.5";
});
const rootStyle = computed(() => (inline.value ? {gridTemplateColumns: `${props.labelWidth || "max-content"} minmax(0, 1fr)`} : undefined));

provide(NB_FIELD_CONTEXT_KEY, {
    inputId,
    labelId,
    descriptionId,
    errorId,
    ariaDescribedby,
    required: computed(() => props.required),
    invalid,
});
</script>

<template>
    <component :is="rootTag" :class="rootClass" :style="rootStyle" :for="rootTag === 'label' ? inputId : undefined" :data-nb-field-group="props.group ? '' : undefined">
        <!-- 操作那一格只有一行字高、竖向不裁：放一颗小按钮标签行也不变高，同一行的几个字段照样对齐。 -->
        <span v-if="hasLabelExtra" class="flex items-center justify-between gap-[var(--space-2)]">
            <component :is="props.group ? 'span' : 'label'" :id="labelId" :for="props.group ? undefined : inputId" class="block min-w-0" :class="labelClass">
                {{ props.label }}<span v-if="props.required" class="ml-1 text-[var(--status-danger)]">*</span>
            </component>
            <span class="flex h-[1lh] shrink-0 items-center text-[length:var(--text-sm)]" data-nb-field-label-extra><slot name="label-extra" /></span>
        </span>
        <span v-else-if="props.label" :id="labelId" class="block" :class="labelClass">
            {{ props.label }}<span v-if="props.required && !props.hideLabel" class="ml-1 text-[var(--status-danger)]">*</span>
        </span>
        <!--
            错误不在字段下插一行字（会让表单重排）：控件标红，原因只给读屏；看得见的原因由宿主写在固定位置（ui-development-spec 的“表单与无障碍”）。
            这个元素放在插槽之前：`space-y-1.5` 给除最后一个之外的子元素加下边距，放在插槽之后时控件不再是最后一个，下面多出 6px，
            整个表单跟着下移。它是绝对定位的（`sr-only`），自己的边距不占版面。
        -->
        <span v-if="props.error" :id="errorId" class="sr-only">{{ props.error }}</span>
        <div v-if="inline" class="col-start-2 min-w-0 space-y-1">
            <slot :input-id="inputId" :description-id="descriptionId" :error-id="errorId" :aria-describedby="ariaDescribedby" :invalid="invalid" />
            <span v-if="props.description" :id="descriptionId" class="block text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ props.description }}</span>
        </div>
        <template v-else>
            <slot :input-id="inputId" :description-id="descriptionId" :error-id="errorId" :aria-describedby="ariaDescribedby" :invalid="invalid" />
            <span v-if="props.description" :id="descriptionId" class="block text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ props.description }}</span>
        </template>
    </component>
</template>
