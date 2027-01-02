<script setup lang="ts">
import type {ButtonHTMLAttributes} from "vue";
import {
    SwitchRoot,
    SwitchThumb,
} from "reka-ui";
import {computed, ref, useId} from "vue";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";

import {useFieldContext} from "../form/field-context";
import type {ControlSize} from "../shared-types";

export type SwitchSize = Extract<ControlSize, "sm" | "md" | "lg"> | "compact";

const props = withDefaults(defineProps<{
    modelValue?: boolean;
    defaultValue?: boolean;
    disabled?: boolean;
    size?: SwitchSize;
    name?: string;
    ariaLabel?: string;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，交互不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 开关旁的文字；给了时根是 `<label>`，点文字也切换，文字就是开关的可访问名称。 */
    label?: string;
    /** 文字在开关前（`start`，“暗拍 ◯”）还是后（`end`，同 `Checkbox`）；缺省 `end`。 */
    labelPosition?: "start" | "end";
    /** 文字的颜色：`main` 正文色；`secondary` 次要色，和旁边的小标签同一档（同 `Checkbox`）。 */
    labelTone?: "main" | "secondary";
    /** 文字下的一行说明（同 `Checkbox` 的 `description`，同一组样式令牌）；没有 `label` 时不起作用。经 `aria-describedby` 并入开关的描述。 */
    description?: string;
} & /* @vue-ignore */ ButtonHTMLAttributes>(), {
    modelValue: undefined,
    defaultValue: false,
    disabled: false,
    size: "md",
    name: undefined,
    // 没有缺省名称：缺省的“开关”会盖过字段标签。名字来自 `Field` 的标签（经上下文的 id 与 `<label for>`）或调用方。
    ariaLabel: undefined,
    invalid: false,
    readonly: false,
    label: "",
    labelPosition: "end",
    labelTone: "main",
    description: "",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: boolean): void;
}>();

const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);

/**
 * 始终受控：reka 在 setup 时就定受控与否，之后不再变，只读与可编辑之间切换时靠传不传值来切受控会让选中停住。没给
 * `modelValue` 时值记在这里（初值是 `defaultValue`）；只读时不采纳变化、不发出去。
 */
const internal = ref(props.defaultValue);
const current = computed(() => props.modelValue ?? internal.value);
function handleUpdate(value: boolean): void {
    if (props.readonly) return;
    internal.value = value;
    emit("update:modelValue", value);
}

/*
 * 有文字时根是 `<label>`，透传属性落在它上面（同 `Checkbox`）；没有文字时根是开关本身，同原来。两个分支各画一个开关，
 * 绑定都在 `switchBindings` 里，只写一份。
 */
defineOptions({inheritAttrs: false});

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

const hasLabel = computed(() => props.label !== "");
/*
 * 名字经 `aria-labelledby` 指向文字：开关是 `<button role="switch">`，`<label>` 包着它时各家读屏取不取 label 的文字不一致。
 * 调用方给了 `ariaLabel` 时以它为准；在 `Field` 里时字段标签经 `<label for>` 命名，不给 `label` 就不加。
 */
const textId = `nb-switch-${useId()}`;
const descriptionId = `nb-switch-desc-${useId()}`;
const hasDescription = computed(() => hasLabel.value && props.description !== "");
/** 调用方给的 `aria-describedby`（没有 `label` 时属性落在开关上，下面的绑定会盖掉它，所以并进来）在最前，字段上下文的描述（错误与提示）次之，自己的说明在后。 */
function describedBy(attrs: Record<string, unknown>): string | undefined {
    const given = hasLabel.value ? undefined : (attrs["aria-describedby"] as string | undefined);
    const ids = [given, field?.ariaDescribedby.value, hasDescription.value ? descriptionId : undefined].filter(Boolean);
    return ids.length > 0 ? ids.join(" ") : undefined;
}
function switchBindings(attrs: Record<string, unknown>): Record<string, unknown> {
    return {
        ...(hasLabel.value ? {} : omitClass(attrs)),
        modelValue: current.value,
        defaultValue: props.defaultValue,
        disabled: props.disabled,
        name: props.name,
        id: field?.inputId.value,
        "aria-label": props.ariaLabel,
        "aria-labelledby": hasLabel.value && props.ariaLabel === undefined ? textId : undefined,
        "aria-describedby": describedBy(attrs),
        "aria-invalid": isInvalid.value ? ("true" as const) : undefined,
        "aria-readonly": props.readonly ? (true as const) : undefined,
    };
}

/** 文字列（标题加可选的说明）；禁用时整列降透明度。开关在行里竖直居中，两行时就对着整列居中。 */
const textColumnClass = computed(() => ["inline-flex flex-col", props.disabled ? "opacity-40" : ""]);

function labelRootClass(extraClass: unknown): string {
    return cn(
        "inline-flex items-center gap-[var(--space-4)] select-none",
        props.labelTone === "secondary" ? "text-[var(--text-secondary)]" : "text-[var(--text-main)]",
        props.size === "sm" ? "text-[length:var(--text-xs)]" : "text-[length:var(--text-sm)]",
        props.disabled ? "cursor-not-allowed" : props.readonly ? "cursor-default" : "cursor-pointer",
        extraClass as ClassValue,
    );
}

/*
 * 纯圆胶囊外槽加纯圆的白纸球（w00066 t17 定稿）：md 是 44×24、球 18，槽边是 1 的透明描边加 2 的内边距，
 * 球离槽边 3，滑行距离 = 宽 − 2×3 − 球径。sm、lg 按同一条式子各收放一档。
 * 透明描边只在出错时描红；焦点是隔一道缝的实线外环，不改描边色。
 */
const geometry = computed(() => {
    if (props.size === "sm") return {track: "h-[18px] w-8", thumb: "h-3 w-3 data-[state=checked]:translate-x-[14px]"};
    // 弹层里一行一个的那种：36×21、球 17，球离槽边 2（描边算在内）。
    if (props.size === "compact") return {track: "h-[21px] w-9 p-px bg-[color-mix(in_srgb,var(--text-main)_24%,transparent)]", thumb: "h-[17px] w-[17px] data-[state=checked]:translate-x-[15px]"};
    if (props.size === "lg") return {track: "h-7 w-[52px]", thumb: "h-[22px] w-[22px] data-[state=checked]:translate-x-6"};
    return {track: "h-6 w-11", thumb: "h-[18px] w-[18px] data-[state=checked]:translate-x-5"};
});

function trackClass(extraClass: unknown): string {
    return cn(
        "nb-ui-focus-ring-offset relative inline-flex shrink-0 items-center rounded-[var(--radius-pill)] border border-transparent p-[2px] transition-[background-color,outline-color,opacity] [transition-duration:var(--motion-base)] [transition-timing-function:var(--ease-layout)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 bg-[color-mix(in_srgb,var(--text-main)_16%,transparent)] data-[state=checked]:bg-[var(--accent-main)]",
        geometry.value.track,
        // 出错时借那 1px 透明边框描红，尺寸不变。
        isInvalid.value ? "!border-[color:var(--status-danger)]" : "",
        // 只读不画成可点。
        props.readonly ? "!cursor-default" : "",
        hasLabel.value ? "" : (extraClass as ClassValue),
    );
}

/* 球取 --control-knob：反色在暗色里是近黑，会陷进强调色的槽里。 */
const thumbClass = computed(() => [
    "pointer-events-none block rounded-full bg-[var(--control-knob)] shadow-[0_1px_2px_color-mix(in_srgb,var(--shadow-color)_28%,transparent),0_0_0_0.5px_color-mix(in_srgb,var(--shadow-color)_12%,transparent)] transition-transform [transition-duration:var(--motion-move)] [transition-timing-function:var(--ease-layout)] will-change-transform translate-x-0",
    geometry.value.thumb,
]);
</script>

<template>
    <label
        v-if="hasLabel"
        v-bind="omitClass($attrs)"
        :class="labelRootClass($attrs.class)"
    >
        <span v-if="props.labelPosition === 'start'" :class="textColumnClass">
            <span :id="textId">{{ props.label }}</span>
            <span v-if="hasDescription" :id="descriptionId" class="text-xs text-[var(--text-muted)] mt-0.5">{{ props.description }}</span>
        </span>
        <SwitchRoot v-bind="switchBindings($attrs)" :class="trackClass($attrs.class)" @update:model-value="handleUpdate">
            <SwitchThumb :class="thumbClass" />
        </SwitchRoot>
        <span v-if="props.labelPosition === 'end'" :class="textColumnClass">
            <span :id="textId">{{ props.label }}</span>
            <span v-if="hasDescription" :id="descriptionId" class="text-xs text-[var(--text-muted)] mt-0.5">{{ props.description }}</span>
        </span>
    </label>
    <SwitchRoot v-else v-bind="switchBindings($attrs)" :class="trackClass($attrs.class)" @update:model-value="handleUpdate">
        <SwitchThumb :class="thumbClass" />
    </SwitchRoot>
</template>
