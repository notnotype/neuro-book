<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed, mergeProps, nextTick, ref} from "vue";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {moveRoving, rovingMove} from "../../utils/roving";

import {useFieldContext} from "../form/field-context";
import type {ControlSize, Tone} from "../shared-types";

defineOptions({inheritAttrs: false});

/**
 * 分段选择器：一道浅槽，选中的是放在槽里的一张纸（w00066 t17 定稿，原来是实心强调色的滑块）。
 *
 * 视觉与动效规范：
 * 1. 底座：`.nb-ui-trough`（styles.css），圆角 var(--radius-control)，槽边是 1 描边加 2 内边距；
 * 2. 指示块：`.nb-ui-trough-paper` 的纸，字用正文色，按 var(--motion-move) 与 var(--ease-layout) 滑到选中段；
 *    纸的圆角从槽推出 max(2px, 槽圆角 − 2px − 描边)，四角与槽同心；
 * 3. 分隔线：未选中项之间有 1px 竖线，在选中项两侧淡出；
 * 9. 焦点：环画在整道槽外（隔一道缝的实线，`.nb-ui-focus-ring-offset-within`）；方向键即选中，焦点所在就是那张纸。
 *    只读时方向键只移焦点、纸不动，焦点所在的段另画一圈内嵌焦点线。
 * 4. 无障碍与键盘：支持标准 WAI-ARIA RadioGroup 模式与 ArrowLeft/ArrowRight/Home/End 键盘巡检。
 * 5. 在表单里（三项以内、没有说明的单选）照表单控件的统一合同：名字来自 `Field` 的组形态，停用、只读、出错同其它控件
 *    （docs/specs/ui/forms.md 输出 26–28）。
 * 6. `variant="raised"`：浅轨道，当前档是浮起的面板色（`--bg-panel` 加 `--elevation-raised`），字用强调色，不铺满蓝；
 *    用于有序档位这类“不是在换模式”的选择。不支持 `wrap` 与 `count`，两者同时给时忽略 raised。
 * 8. `variant="keys"`：分开的等宽按键，铺满一行，键与键之间留空，没有底座与滑块；每个键自己画框，选中的描强调色、
 *    加一层很淡的强调色底、字用强调色。用于 1 到 5 分这类等距刻度（w00053 t04 的问卷评分）。不支持 `wrap`，同时给时忽略 keys。
 * 7. `inherited`：当前值只是“跟随”来的、不是用户明确选的：当前项只画强调色细框，语义不变（`aria-checked` 仍为真，
 *    由调用方用 `describedby` 说明）；点它或用方向键选中它仍然发出 `update:modelValue`，调用方借此把它钉成明确选择。
 */

export type SegmentedControlValue = string | number | boolean | null;
export type SegmentedControlSize = Extract<ControlSize, "xs" | "sm" | "md" | "touch">;
/** `pill`：极简胶囊/顶导场景切换条（浅托盘 + 浮起胶囊指示块 + 正文字色，不被锁死成高饱和实蓝框）。 */
export type SegmentedControlVariant = "solid" | "raised" | "keys" | "pill";
export type SegmentedControlIndicatorTone = Extract<Tone, "danger" | "warning" | "info" | "accent">;
export type SegmentedControlIndicator = {
    readonly tone?: SegmentedControlIndicatorTone;
    /** 读屏与悬停可见的提醒说明，避免只靠颜色传达状态。 */
    readonly label: string;
};

export type SegmentedControlOption = {
    count?: number | string;
    disabled?: boolean;
    iconClass?: string;
    indicator?: SegmentedControlIndicator;
    label?: string;
    testId?: string;
    title?: string;
    value: SegmentedControlValue;
};

const props = withDefaults(defineProps<{
    modelValue: SegmentedControlValue;
    options: SegmentedControlOption[];
    ariaLabel?: string;
    size?: SegmentedControlSize;
    wrap?: boolean;
    fullWidth?: boolean;
    /** 整组停用。 */
    disabled?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，方向键只移动焦点，点击与方向键都不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 必填：写 `aria-required`；与 `Field` 上下文的必填取或。 */
    required?: boolean;
    /** 外观：`solid` 是浅槽里的纸；`raised` 见组件头第 6 条；`keys` 见第 8 条；`pill` 为极简胶囊切换条。 */
    variant?: SegmentedControlVariant;
    /** 当前值是跟随来的、不是明确选的：只画细框（组件头第 7 条）。 */
    inherited?: boolean;
    /** 补充说明的元素 id（空格分隔），与 `Field` 上下文的说明拼在一起写进 `aria-describedby`。 */
    describedby?: string;
    /** 滑动指示块的外观覆盖类（经 `cn()` 合并，可覆盖圆角、底色与投影）。 */
    indicatorClass?: string;
    /** 选项按钮的通用外观覆盖类（经 `cn()` 合并）。 */
    itemClass?: string;
    /** 选中项按钮的外观覆盖类（经 `cn()` 合并，可替换默认的高饱和蓝底/反色字）。 */
    activeItemClass?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    ariaLabel: "",
    size: "sm",
    wrap: false,
    fullWidth: false,
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    variant: "solid",
    inherited: false,
    describedby: "",
    indicatorClass: "",
    itemClass: "",
    activeItemClass: "",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: SegmentedControlValue): void;
}>();

const rootRef = ref<HTMLDivElement | null>(null);

/** 组的名字来自字段的标签（`Field` 的组形态，docs/specs/ui/forms.md 输出 27）。 */
const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);

function optionDisabled(option: SegmentedControlOption): boolean {
    return props.disabled || option.disabled === true;
}

function optionKey(option: SegmentedControlOption): string {
    return `${typeof option.value}:${String(option.value)}`;
}

function isSelected(option: SegmentedControlOption): boolean {
    return option.value === props.modelValue;
}

/** raised 没有 `wrap` 的画法（换行时各段自己画选中底），也不画计数徽章：遇到就退回 solid。 */
const raised = computed(() => props.variant === "raised" && !props.wrap && !props.options.some((option) => option.count !== undefined));
/** pill：极简胶囊外观；换行时各段自己画浮起胶囊底。 */
const pill = computed(() => props.variant === "pill");
/** keys 没有 `wrap` 的画法：遇到就退回 solid。 */
const keys = computed(() => props.variant === "keys" && !props.wrap);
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
            "aria-invalid": isInvalid.value ? "true" : undefined,
            "aria-readonly": props.readonly || undefined,
            "aria-required": props.required || field?.required.value === true || undefined,
            "aria-disabled": props.disabled || undefined,
        },
        omitClass(attrs),
    );
}

const selectedIndex = computed(() => props.options.findIndex((opt) => opt.value === props.modelValue));

const enabledOptions = computed(() => props.options.filter((opt) => !optionDisabled(opt)));

/**
 * 键盘进入组时停在哪一项：启用的选中项；当前值不对应任何一项（例如 Lab 手动拖出的画布尺寸），或对应的是停用项（表单里
 * “已不存在”的当前值）时停在第一个启用项，否则整组没有 Tab 停靠点，键盘进不来。整组停用时没有停靠点。
 */
const tabStopKey = computed(() => {
    const selected = props.options[selectedIndex.value];
    const option = selected !== undefined && !optionDisabled(selected) ? selected : enabledOptions.value[0];
    return option === undefined ? null : optionKey(option);
});

/**
 * 段宽规则：各段等宽，宽度随内容时取最宽一段的自然宽度。指示块按「内容宽 ÷ 段数」定宽、按整段平移，
 * 只有段段等宽它才对得上。
 *
 * 不用 flex 等分：`flex: 1 1 0%` 的组宽度随内容时是各段自然宽度之和，再平分给每段，最长的那段必然放不下被截断。
 * 网格的 `1fr` 列在组宽度随内容时取各段里最大的自然宽度，给了宽度（`fullWidth` 或宿主定宽）时平分那个宽度；
 * 列的下限写 0：宽度不够时各段一起收窄、截断标签，组不撑出父级。
 * 指示块是绝对定位，不占网格单元；网格里绝对定位子元素的静态位置在内边距外沿（flex 里在内容框），所以它的
 * `left` 显式写成与内边距相同的 2px。`wrap` 要换行，网格做不到，仍用 flex：各段按自己标签的宽度排（`flex-auto`，
 * 放不下就整段换到下一行，不收窄截断），没有滑动指示块，选中项自己画同样的实底。
 */
const segmentLayoutClass = computed(() => {
    // keys 总是铺满一行、键与键之间留空；没有底座，键自己画框。
    if (keys.value) return ["grid w-full grid-flow-col auto-cols-[minmax(0,1fr)] gap-2"];
    if (props.wrap) {
        return [props.fullWidth ? "flex w-full" : "inline-flex", "flex-wrap gap-[2px]"];
    }
    return [props.fullWidth ? "grid w-full" : "inline-grid", "grid-flow-col auto-cols-[minmax(0,1fr)]"];
});

/** 滑块：solid 是槽里的纸；raised / pill 是浮起的面板色；跟随来的（inherited）退成强调色细框；可经 `indicatorClass` 覆写。 */
const resolvedIndicatorClass = computed(() => {
    const base = "absolute top-[2px] bottom-[2px] left-[2px] pointer-events-none transition-[transform,width,background-color,color,box-shadow] [transition-duration:var(--motion-move)] [transition-timing-function:var(--ease-layout)] will-change-transform";
    const radius = pill.value ? "rounded-[var(--radius-pill)]" : segmentRadius;
    const tone = props.inherited
        ? "bg-transparent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-main)_55%,transparent)]"
        : raised.value || pill.value
            ? "bg-[var(--bg-panel)] shadow-[var(--elevation-raised)]"
            : "nb-ui-trough-paper";
    return cn(base, radius, tone, props.indicatorClass);
});

/** 段与纸的圆角：从槽的圆角减去 2px 内边距与描边，与槽同心（设计语言“同心圆角”）。 */
const segmentRadius = "rounded-[max(2px,calc(var(--radius-control)-2px-var(--border-w)))]";

/** 根容器外观：经 `cn()` 合并调用方 `class`，允许覆盖圆角、内边距、背景与描边。 */
function rootClass(extraClass: unknown): string {
    return cn(
        "relative max-w-full items-stretch select-none box-border",
        keys.value ? "" : "nb-ui-focus-ring-offset-within transition-[outline-color,opacity] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]",
        keys.value ? "" : pill.value ? "rounded-[var(--radius-pill)] border-[length:var(--border-w)] p-[2px]" : "rounded-[var(--radius-control)] border-[length:var(--border-w)] p-[2px]",
        keys.value
            ? ""
            : raised.value
                ? "border-transparent bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)]"
                : pill.value
                    ? "border-[color-mix(in_srgb,var(--border-color)_70%,transparent)] bg-[color-mix(in_srgb,var(--text-main)_5%,transparent)]"
                    : "nb-ui-trough",
        segmentLayoutClass.value,
        isInvalid.value ? "!border-[color:var(--status-danger)]" : "",
        props.disabled ? "opacity-45" : "",
        extraClass as ClassValue,
    );
}

/** 选中项的字色：纸上与 pill 用正文色；浮起的与跟随来的细框里是强调色。 */
function selectedTextClass(): string[] {
    if (props.inherited) return ["text-[var(--accent-text)]"];
    if (keys.value) return ["text-[var(--accent-text)] font-semibold border-[var(--accent-main)] bg-[color-mix(in_srgb,var(--accent-main)_10%,var(--bg-panel))]"];
    if (pill.value) return ["text-[var(--text-main)]", props.wrap ? "bg-[var(--bg-panel)] shadow-[var(--elevation-raised)]" : ""];
    if (raised.value) return ["text-[var(--accent-text)]"];
    return ["text-[var(--text-main)]", props.wrap ? "nb-ui-trough-paper" : ""];
}

function optionButtonClass(option: SegmentedControlOption): string {
    const selected = isSelected(option);
    return cn(
        keys.value ? "nb-ui-focus-ring-offset" : props.readonly ? "nb-ui-focus-ring-inset" : "outline-none",
        "relative z-10 inline-flex min-w-0 items-center justify-center gap-1.5 [font-weight:var(--weight-medium)] transition-[color,transform,opacity,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] disabled:cursor-not-allowed disabled:hover:bg-transparent",
        pill.value ? "rounded-[var(--radius-pill)]" : segmentRadius,
        props.wrap ? "flex-auto" : "",
        keys.value
            ? `${props.size === "touch" ? "h-[44px] " : "h-10 "}px-2 text-[length:var(--text-md)] tabular-nums border-[length:var(--border-w)] border-[var(--divider)] bg-[var(--bg-panel)] !rounded-[var(--radius-menu)] ![transition-property:color,background-color,border-color,transform]`
            : props.size === "touch"
                ? "h-[calc(44px-4px-var(--border-w)*2)] px-3 text-[length:var(--text-md)] after:absolute after:inset-x-0 after:-inset-y-[calc(2px+var(--border-w))]"
                : props.size === "md"
                    ? (option.label ? "h-[calc(var(--control-h-md)-4px-var(--border-w)*2)] px-3.5 text-[length:var(--text-sm)]" : "h-[calc(var(--control-h-md)-4px-var(--border-w)*2)] px-2.5 text-[length:var(--text-sm)]")
                : props.size === "xs"
                    ? (option.label ? "h-[calc(24px-4px-var(--border-w)*2)] px-2 text-[length:var(--text-xs)]" : "h-[calc(24px-4px-var(--border-w)*2)] px-1.5 text-[length:var(--text-xs)]")
                    : (option.label ? "h-[calc(var(--control-h-sm)-4px-var(--border-w)*2)] px-3 text-xs" : "h-[calc(var(--control-h-sm)-4px-var(--border-w)*2)] px-2 text-xs"),
        selected
            ? selectedTextClass()
            : keys.value
                ? (props.readonly ? "text-[var(--text-main)]" : "text-[var(--text-main)] hover:bg-[var(--bg-hover)]")
                : props.readonly ? "text-[var(--text-secondary)]" : "text-[var(--text-secondary)] hover:text-[var(--text-main)]",
        // 整组停用时只在根上降一次透明度（同单选组的 45%），各项不再各自变淡：两层叠起来选中块上的字读不出来。
        option.disabled === true && !props.disabled ? "opacity-35" : "",
        // 只读不画成可点：悬停不变色、按下不缩。
        props.readonly ? "cursor-default" : "cursor-pointer not-disabled:active:scale-[0.96]",
        props.itemClass,
        selected ? props.activeItemClass : "",
    );
}

function optionAriaLabel(option: SegmentedControlOption): string | undefined {
    const base = option.title || option.label || "";
    const note = option.indicator?.label.trim() ?? "";
    if (base === "" && note === "") return undefined;
    if (note === "") return base;
    return base === "" ? note : `${base}, ${note}`;
}

function optionTitle(option: SegmentedControlOption): string | undefined {
    const base = option.title || option.label || "";
    const note = option.indicator?.label.trim() ?? "";
    if (base === "" && note === "") return undefined;
    if (note === "") return base;
    return base === "" ? note : `${base} — ${note}`;
}

function indicatorDotClass(tone: SegmentedControlIndicatorTone = "danger"): string {
    switch (tone) {
        case "warning":
            return "bg-[var(--status-warning)]";
        case "info":
            return "bg-[var(--status-info)]";
        case "accent":
            return "bg-[var(--accent-main)]";
        default:
            return "bg-[var(--status-danger)]";
    }
}

function selectOption(option: SegmentedControlOption): void {
    if (optionDisabled(option) || props.readonly) {
        return;
    }
    emit("update:modelValue", option.value);
}

/** 键盘无障碍：支持左右方向键、Home/End 快速切换并同步聚焦 */
function handleKeydown(event: KeyboardEvent): void {
    const enabled = enabledOptions.value;
    if (enabled.length <= 1) return;
    const move = rovingMove(event.key, "both");
    if (move === null) return;
    event.preventDefault();

    // 只读时选中不动，方向键从焦点所在的项走；没有起点时，向后从第一项开始、向前从最后一项开始（moveRoving 的起点规则）。
    const focusedValue = (document.activeElement as HTMLElement | null)?.dataset?.value;
    const from = props.readonly
        ? enabled.findIndex((opt) => String(opt.value) === focusedValue)
        : enabled.findIndex((opt) => opt.value === props.modelValue);
    const targetOpt = enabled[moveRoving(enabled, from, move)];
    if (targetOpt) {
        if (!props.readonly) selectOption(targetOpt);
        void nextTick(() => {
            const buttons = Array.from(rootRef.value?.querySelectorAll<HTMLButtonElement>("button[role='radio']") ?? []);
            const targetBtn = buttons.find((btn) => btn.dataset.value === String(targetOpt.value));
            targetBtn?.focus();
        });
    }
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
        <!-- 舒缓平滑滑动背景指示块（单选且选项固定等分时连续 GPU 硬件滑动） -->
        <div
            v-if="selectedIndex >= 0 && !props.wrap && !keys"
            :class="resolvedIndicatorClass"
            data-segmented-indicator
            :style="{
                width: `calc((100% - 4px) / ${props.options.length})`,
                transform: `translateX(calc(${selectedIndex} * 100%))`,
            }"
        ></div>

        <!-- 选项按钮列表 -->
        <!-- 整组的高度对齐同档控件：sm 是 --control-h-sm，md 是 --control-h-md（与输入框、按钮并排），xs 是 24px（同 IconButton 的 xs），touch 是 44px。段高等于它减去根的 2px 内边距与上下边框。 -->
        <button
            v-for="(option, idx) in props.options"
            :key="optionKey(option)"
            type="button"
            role="radio"
            :data-value="String(option.value)"
            :aria-checked="isSelected(option)"
            :tabindex="optionKey(option) === tabStopKey ? 0 : -1"
            :disabled="optionDisabled(option)"
            :aria-label="optionAriaLabel(option)"
            :title="optionTitle(option)"
            :data-testid="option.testId"
            :class="optionButtonClass(option)"
            @click="selectOption(option)"
        >
            <!-- 前缀：调用方给了 option-prefix 就由它画（色块、头像、图片），否则退回 iconClass 的图标。插槽内容不进可访问名称（名称取 title 或 label），要装饰性写 aria-hidden。 -->
            <slot name="option-prefix" :option="option" :selected="isSelected(option)">
                <span
                    v-if="option.iconClass"
                    :class="option.iconClass"
                    class="h-3.5 w-3.5 shrink-0 opacity-90 transition-transform motion-reduce:transition-none [transition-duration:var(--motion-fast)]"
                    aria-hidden="true"
                />
            </slot>
            <span v-if="option.label" class="truncate">{{ option.label }}</span>
            <span
                v-if="option.indicator !== undefined"
                class="h-[6px] w-[6px] shrink-0 rounded-full"
                :class="indicatorDotClass(option.indicator.tone)"
                :data-tone="option.indicator.tone ?? 'danger'"
                data-segmented-indicator-dot
                aria-hidden="true"
            />
            <span
                v-if="option.count !== undefined"
                class="ml-0.5 rounded-full px-1.5 py-[0.05rem] text-[length:var(--text-2xs)] font-mono leading-none bg-[color-mix(in_srgb,var(--text-main)_12%,transparent)] text-[var(--text-secondary)]"
            >
                {{ option.count }}
            </span>

            <!-- 智能竖向分隔线：在未选中相邻项之间优雅显隐 -->
            <!-- 换行、浮起、胶囊与按键外观时不画 -->
            <span
                v-if="idx < props.options.length - 1 && !props.wrap && !raised && !keys && !pill"
                class="absolute right-0 top-1.5 bottom-1.5 w-[1px] bg-[color-mix(in_srgb,var(--text-main)_14%,transparent)] pointer-events-none transition-opacity [transition-duration:var(--motion-fast)]"
                :class="isSelected(option) || idx === selectedIndex - 1 ? 'opacity-0' : 'opacity-100'"
            />
        </button>
    </div>
</template>
