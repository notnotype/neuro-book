<script setup lang="ts">
import {
    ToggleGroupItem,
    ToggleGroupRoot,
} from "reka-ui";
import type {AcceptableValue} from "reka-ui";

import {useFieldContext} from "../form/field-context";
import type {ControlSize} from "../shared-types";

export interface ToggleGroupOption {
    value: string;
    label?: string;
    iconClass?: string;
    title?: string;
    disabled?: boolean;
    /** `chips` 外观里这一项的分类色（CSS 颜色，例如剧情线的颜色）；缺省用强调色。 */
    color?: string;
}

export type ToggleGroupSize = Extract<ControlSize, "sm" | "md" | "lg">;
/** `segmented` 是一条分段底座里的紧凑按钮（格式按钮）；`chips` 是一排分开的胶囊，每项带自己的颜色，放不下就换行（剧情线这类多选分类）。 */
export type ToggleGroupVariant = "segmented" | "chips";

/**
 * 只做多选（可叠加的开关，例如格式按钮）：“几个里选一个”用 SegmentedControl，那边始终有一个选中项，
 * 不会像上游单选模式那样再点一次就清空。
 */
const props = withDefaults(defineProps<{
    modelValue?: string[];
    defaultValue?: string[];
    disabled?: boolean;
    size?: ToggleGroupSize;
    orientation?: "horizontal" | "vertical";
    options?: ToggleGroupOption[];
    variant?: ToggleGroupVariant;
}>(), {
    modelValue: undefined,
    defaultValue: undefined,
    disabled: false,
    size: "md",
    orientation: "horizontal",
    options: () => [],
    variant: "segmented",
});

// 放在 Field 的组形态里时，组的名字是字段标签、说明经 aria-describedby 关联（同 RadioGroup、CheckboxGroup）。
const field = useFieldContext();

const emit = defineEmits<{
    (e: "update:modelValue", value: string[]): void;
}>();

// 上游的事件类型是单选与多选共用的联合；本组件固定多选，运行时总是数组，项目值也都是字符串。
function onUpdate(value: AcceptableValue | AcceptableValue[]): void {
    emit("update:modelValue", Array.isArray(value) ? value.map(String) : []);
}

const chips = (): boolean => props.variant === "chips";

function rootClass(): string[] {
    if (chips()) return ["flex flex-wrap items-center gap-[var(--space-3)] select-none"];
    return [
        "inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--text-main)_10%,transparent)] bg-[color-mix(in_srgb,var(--text-main)_4%,transparent)] p-0.5 select-none",
        props.orientation === "vertical" ? "flex-col" : "flex-row",
    ];
}

/*
 * 胶囊：没选时中性的细边、次要色的字、一个空心圆点；选了换成这一项自己的颜色：12% 的底、40% 的边、字取颜色与正文色的混合（浅色的分类色
 * 直接当字色在亮底上读不清）、实心圆点。颜色经行内的 `--nb-chip-color` 给，类名里只写一次式子。
 */
const CHIP_CLASS = "nb-ui-focus-ring inline-flex items-center rounded-full border-[length:var(--border-w)] border-[color-mix(in_srgb,var(--text-main)_14%,transparent)] text-[var(--text-secondary)] transition-[background-color,border-color,color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] hover:bg-[color-mix(in_srgb,var(--text-main)_5%,transparent)] hover:text-[var(--text-main)] data-[state=on]:border-[color-mix(in_srgb,var(--nb-chip-color)_40%,transparent)] data-[state=on]:bg-[color-mix(in_srgb,var(--nb-chip-color)_12%,transparent)] data-[state=on]:text-[color-mix(in_srgb,var(--nb-chip-color)_62%,var(--text-main))] data-[state=on]:[font-weight:var(--weight-medium)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40";
const CHIP_DOT_CLASS = "h-2 w-2 shrink-0 rounded-full border-[1.5px] border-[var(--nb-chip-color)] bg-transparent transition-colors [transition-duration:var(--motion-fast)] group-data-[state=on]:bg-[var(--nb-chip-color)]";
const chipStyle = (option: ToggleGroupOption): Record<string, string> => ({"--nb-chip-color": option.color ?? "var(--accent-main)"});

function chipSizeClass(): string {
    if (props.size === "sm") return "h-6 px-2.5 text-[length:var(--text-xs)] gap-1.5";
    if (props.size === "lg") return "h-8 px-3.5 text-[length:var(--text-md)] gap-2";
    return "h-7 px-3 text-[length:var(--text-sm)] gap-1.5";
}

function sizeClass(): string {
    if (props.size === "sm") return "h-6 px-2 text-[length:var(--text-xs)] min-w-[24px] gap-1";
    if (props.size === "lg") return "h-8 px-3 text-[length:var(--text-md)] min-w-[32px] gap-2";
    return "h-7 px-2.5 text-[length:var(--text-sm)] min-w-[28px] gap-1.5";
}
</script>

<template>
    <ToggleGroupRoot
        :model-value="props.modelValue"
        :default-value="props.defaultValue"
        type="multiple"
        :disabled="props.disabled"
        :orientation="props.orientation"
        :aria-labelledby="field?.labelId.value"
        :aria-describedby="field?.ariaDescribedby.value"
        :class="rootClass()"
        @update:model-value="onUpdate"
    >
        <template v-if="props.options.length > 0 && chips()">
            <ToggleGroupItem
                v-for="opt in props.options"
                :key="opt.value"
                :value="opt.value"
                :disabled="opt.disabled"
                v-bind="{title: opt.title || opt.label}"
                class="group"
                :class="[CHIP_CLASS, chipSizeClass()]"
                :style="chipStyle(opt)"
            >
                <span :class="CHIP_DOT_CLASS" aria-hidden="true"></span>
                <span v-if="opt.label">{{ opt.label }}</span>
            </ToggleGroupItem>
        </template>
        <template v-else-if="props.options.length > 0">
            <ToggleGroupItem
                v-for="opt in props.options"
                :key="opt.value"
                :value="opt.value"
                :disabled="opt.disabled"
                v-bind="{title: opt.title || opt.label}"
                class="nb-ui-focus-ring inline-flex items-center justify-center rounded-[calc(var(--radius-control)-2px)] font-medium text-[var(--text-secondary)] transition-[background-color,color,transform,box-shadow] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] not-disabled:active:scale-[0.96] hover:bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] hover:text-[var(--text-main)] data-[state=on]:bg-[var(--bg-panel)] data-[state=on]:text-[var(--accent-main)] data-[state=on]:shadow-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 disabled:active:transform-none"
                :class="sizeClass()"
            >
                <span v-if="opt.iconClass" :class="opt.iconClass" class="h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none" aria-hidden="true"></span>
                <span v-if="opt.label">{{ opt.label }}</span>
            </ToggleGroupItem>
        </template>
        <template v-else>
            <slot />
        </template>
    </ToggleGroupRoot>
</template>
