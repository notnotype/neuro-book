<script setup lang="ts">
import type {ButtonHTMLAttributes} from "vue";
import {computed, inject, mergeProps, ref, useAttrs, watch} from "vue";
import {
    SelectContent,
    SelectItem,
    SelectItemText,
    SelectPortal,
    SelectRoot,
    SelectTrigger,
    SelectValue,
    SelectViewport,
} from "reka-ui";
import MenuRow from "./MenuRow.vue";
import PopupScrollbar from "./PopupScrollbar.vue";
import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {usePopupScroll} from "../../composables/usePopupScroll";
import {cn} from "../../utils/cn";
import {elementOf} from "../../utils/element-of";
import {useFieldContext} from "../form/field-context";
import type {ControlSize, Tone} from "../shared-types";

/**
 * 下拉选择。弹出层基于 reka 的 Select 原语：键盘漫游、选中、打开时滚到选中项都由 reka 负责。
 *
 * - 选项是弹出列表共用的一行（`.nb-ui-menu-item`）：一档行高与字号，选中只画左侧勾选列的勾、底色不变；
 * - 滚动由 `usePopupScroll` 给出：截在第 9 项中间、顶底渐隐、悬浮滑块，可滚动时视口右侧给滑块让位；
 * - 外框按 reka 给的可用高度夹紧；与触发器相距 7px，避开触发器聚焦时的光圈；
 * - 浮层的材质只来自 `.nb-ui-popover-surface` 与 `.nb-ui-menu-surface` 两个类，这里只绑层级与宽度。
 */

export type SelectSize = Extract<ControlSize, "sm" | "md" | "touch">;
export type SelectDirection = "auto" | "up" | "down";
/** `inline`：没有外框与底，嵌进别的字段外框里（“之后 ▾ 某一拍”）。 */
export type SelectVariant = "field" | "inline";

/**
 * 值为 `""` 的选项（“不限”“未退役”）交给 reka 时用的占位值：reka 的 `SelectItem` 拒绝空串，因为空串在它那里是“清除选择、显示占位”。
 * 带库名前缀、业务值不会撞上；选项值恰好等于它时 reka 看到的是两个同值选项，所以遇到就在控制台报错。
 */
const EMPTY_VALUE = "__nb-ui:empty__";

/** 色点的颜色：语调映射到主题的状态色，调用方不传色类。 */
const DOT_CLASS: Readonly<Record<Tone, string>> = {
    neutral: "bg-[var(--text-muted)]",
    accent: "bg-[var(--accent-main)]",
    info: "bg-[var(--status-info)]",
    success: "bg-[var(--status-success)]",
    warning: "bg-[var(--status-warning)]",
    danger: "bg-[var(--status-danger)]",
};

export type SelectOption = {
    label: string;
    value: string;
    /** 次行说明文字，富选项场景使用 */
    description?: string;
    /** i-lucide-* 图标类；与 `tone` 同时给时画色点 */
    iconClass?: string;
    /** 在前导列画一个这个语调的色点（例如连接状态），颜色取主题的状态色；与 `iconClass` 同时给时色点优先 */
    tone?: Tone;
    disabled?: boolean;
};

const props = withDefaults(defineProps<{
    modelValue?: string;
    options: SelectOption[];
    id?: string;
    name?: string;
    placeholder?: string;
    size?: SelectSize;
    dropdownDirection?: SelectDirection;
    disabled?: boolean;
    required?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 `aria-readonly`，交互不改值（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    hideCheckmark?: boolean;
    /** 触发器的宽（数字按 px）；不给就撑满父容器。 */
    width?: string | number;
    /** 外观；`inline` 忽略 `size`，`invalid` 只写 `aria-invalid`、外观由外层字段负责，`readonly` 只去掉箭头。 */
    variant?: SelectVariant;
} & /* @vue-ignore */ ButtonHTMLAttributes>(), {
    modelValue: "",
    id: "",
    name: "",
    placeholder: "",
    size: "md",
    dropdownDirection: "auto",
    disabled: false,
    required: false,
    invalid: false,
    readonly: false,
    hideCheckmark: false,
    variant: "field",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
    (e: "focus", event: FocusEvent): void;
}>();

const field = useFieldContext();
const controlId = computed(() => props.id || field?.inputId.value || undefined);
const isRequired = computed(() => props.required || field?.required.value === true);
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
const isInline = computed(() => props.variant === "inline");
const isSmall = computed(() => props.size === "sm");
const isTouch = computed(() => props.size === "touch");
const controlSizeClass = computed(() => {
    if (isTouch.value) return "h-[44px] px-3.5 text-[length:max(16px,var(--text-lg))]";
    return isSmall.value
        ? "nb-ui-control-h-sm px-[calc(var(--control-px)*0.75)] text-[length:var(--text-xs)]"
        : "nb-ui-control-h-md nb-ui-control-px text-[length:var(--text-sm)]";
});

// 行内样式压过 `w-full`。调用方的作用域样式带不到触发器上（见下），所以宽度要有属性入口。
const widthStyle = computed(() => (props.width === undefined ? undefined : {width: typeof props.width === "number" ? `${String(props.width)}px` : props.width}));

/*
 * SelectRoot 之上是 reka 的 PopperRoot（只 renderSlot，不产生元素），其下并列着触发器与
 * 浮层两个根节点。多根组件不会自动继承 class 与其他属性，Vue 会**静默丢弃**它们——
 * 调用方传的宽度、aria-label 全部落空。所以这里关掉自动继承，显式转发到触发器。
 *
 * 父组件的作用域属性（`data-v-*`）同样带不到触发器上：`<style scoped>` 里按这个 class 写的规则匹配不到它。
 *
 * class 单独走 cn()：触发器自带 w-full，与调用方传的宽度是同特指度的两条规则，
 * 拼接的话谁生效取决于 Tailwind 输出这两条规则的先后，与 class 属性里的先后无关。
 */
defineOptions({inheritAttrs: false});
const attrs = useAttrs();
const forwardedAttrs = computed(() => {
    const {class: _class, ...rest} = attrs;
    return rest;
});
const INLINE_TRIGGER_CLASS = "group/select-trigger nb-ui-focus-ring inline-flex h-6 max-w-full items-center gap-1 rounded-[max(var(--radius-inline),calc(var(--radius-control)-2px))] border-0 bg-transparent px-1.5 text-[length:inherit] font-medium text-[var(--text-main)] outline-none select-none cursor-pointer transition-colors [transition-duration:var(--motion-fast)] hover:bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] data-[state=open]:bg-[color-mix(in_srgb,var(--text-main)_12%,transparent)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent";
const triggerClass = computed(() => isInline.value ? cn(INLINE_TRIGGER_CLASS, props.readonly ? "!cursor-default hover:bg-transparent" : "", attrs.class as string | undefined) : cn(
    "group/select-trigger nb-ui-control flex w-full items-center justify-between gap-1.5 rounded-[var(--radius-control)] border bg-[var(--control-surface)] text-[var(--text-main)] outline-none disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer select-none font-medium",
    controlSizeClass.value,
    isInvalid.value ? "nb-ui-control-invalid" : "",
    // 只读是锁着的样子：虚线边、底色比字段下沉一点、字退一档、不画下拉箭头，也不给它留位置（文字可以用到右边的内边距）；
    // 光标与悬停都不变。仍可聚焦（docs/specs/ui/forms.md 输出 28）。
    props.readonly ? "!cursor-default border-dashed bg-[color-mix(in_srgb,var(--text-main)_5%,var(--control-surface))] text-[var(--text-secondary)]" : "",
    attrs.class as string | undefined,
));
const popperSide = computed(() => {
    if (props.dropdownDirection === "up") return "top" as const;
    if (props.dropdownDirection === "down") return "bottom" as const;
    return undefined;
});
const allowSideFlip = computed(() => props.dropdownDirection === "auto");

/** 有一项值为 `""` 时才走占位值那一路；没有时行为与原来完全相同。 */
const hasEmptyOption = computed(() => props.options.some((option) => option.value === ""));
watch(() => props.options, (options) => {
    if (options.some((option) => option.value === EMPTY_VALUE)) console.warn(`[nb-ui/Select] 选项值「${EMPTY_VALUE}」是库保留的，请换一个值。`);
}, {immediate: true});
const toRootValue = (value: string): string => (value === "" && hasEmptyOption.value ? EMPTY_VALUE : value);

const selectedOption = computed(() => props.options.find((option) => option.value === props.modelValue));
const selectedLabel = computed(() => selectedOption.value?.label ?? "");
/**
 * 左侧一列，勾与图标共用（Task 决定 8）：选中项画勾，其它项画自己的图标或状态点。要画勾或有一项带图标时每行都留这一列，
 * 名称左边对齐。
 */
const leadColumn = computed(() => !props.hideCheckmark || props.options.some((option) => option.tone !== undefined || option.iconClass));

function showsCheck(option: SelectOption): boolean {
    return !props.hideCheckmark && option.value === props.modelValue;
}

function handleUpdate(value: unknown): void {
    // 只读时开合被 `handleOpen` 拒掉了，但上游在关着的触发器上按字母键会直接选中下一项（与原生 select 一样），不经过开合。
    if (props.readonly) return;
    emit("update:modelValue", typeof value === "string" && value !== EMPTY_VALUE ? value : "");
}

const {zIndex} = usePopoverLayer();
// 触控档的选项行同样要能用手指点：行高与字号只在这张列表上改菜单变量。
// 行内外观的触发器只有几十像素宽，列表不夹成这么窄：至少 10rem。
const popoverStyle = computed(() => ({
    zIndex,
    width: isInline.value ? "max(var(--reka-select-trigger-width), 10rem)" : "var(--reka-select-trigger-width)",
    minWidth: isInline.value ? "max(var(--reka-select-trigger-width), 10rem)" : "var(--reka-select-trigger-width)",
    ...(isTouch.value ? {"--menu-item-h": "44px", "--menu-item-font": "max(16px, var(--text-lg))"} : {}),
}));

/** 滚动只接 reka 的 `SelectViewport`：打开时由 reka 滚到选中项，这里不重置滚动位置。 */
const scroll = usePopupScroll();

/**
 * 浮层开合由这里持有、始终受控：reka 在 setup 时就按 `open` 是不是 undefined 定受控与否，之后不再变，只读挂载、再改成
 * 可编辑时若靠传 undefined 切回非受控，浮层就再也打不开。只读时打开请求不采纳；变成只读时关掉已开的浮层。
 */
const open = ref(false);
function handleOpen(value: boolean): void {
    open.value = value && !props.readonly;
}
watch(() => props.readonly, (readonly) => {
    if (readonly) open.value = false;
});

/** 只读时 reka 在按下时阻止默认行为，鼠标点触发器不会聚焦；这里补上（输出 28：只读可以聚焦）。 */
function handleTriggerPointerdown(event: PointerEvent): void {
    if (props.readonly) (event.currentTarget as HTMLElement).focus();
}

const triggerRef = ref<HTMLElement | null>(null);
function setTriggerRef(element: unknown): void {
    triggerRef.value = elementOf(element);
}

/**
 * 收起后把焦点还给触发器，但不用 reka 的还法：这里等一个宏任务，焦点还丢着（在 body 上或随列表一起没了）才还。选完、按 Escape 收起都回到触发器，键盘用户接着往下走；在浮动窗口里时，窗口的
 * Escape 也才认得焦点在它里面。点外面收起、焦点已经落到别的元素上的不抢。
 */
function handleCloseAutoFocus(event: Event): void {
    event.preventDefault();
    setTimeout(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || !active.isConnected) triggerRef.value?.focus({preventScroll: true});
    }, 0);
}
</script>

<template>
    <SelectRoot
        :model-value="toRootValue(props.modelValue)"
        :disabled="props.disabled"
        :name="hasEmptyOption ? undefined : props.name || undefined"
        :required="isRequired"
        :open="open"
        @update:open="handleOpen"
        @update:model-value="handleUpdate"
    >
        <!-- 有空值选项时 reka 的隐藏 select 会提交占位值，所以 name 不交给它，由这里提交真实的值。 -->
        <input v-if="hasEmptyOption && props.name" type="hidden" :name="props.name" :value="props.modelValue" :disabled="props.disabled">
        <SelectTrigger
            :ref="setTriggerRef"
            v-bind="mergeProps(forwardedAttrs, {id: controlId, onFocus: (event: FocusEvent) => emit('focus', event), onPointerdown: handleTriggerPointerdown})"
            :aria-describedby="field?.ariaDescribedby.value"
            :aria-invalid="isInvalid || undefined"
            :aria-readonly="props.readonly || undefined"
            :class="triggerClass"
            :style="widthStyle"
        >
            <span class="flex min-w-0 items-center gap-1.5" :class="props.readonly || isInline ? '' : 'pr-1'">
                <slot name="leading" :selected="selectedOption">
                    <span v-if="selectedOption?.tone !== undefined" class="h-1.5 w-1.5 shrink-0 rounded-full shadow-sm" :class="DOT_CLASS[selectedOption.tone]" aria-hidden="true"></span>
                    <span v-else-if="selectedOption?.iconClass" class="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" :class="selectedOption.iconClass" aria-hidden="true"></span>
                </slot>
                <SelectValue class="min-w-0 truncate text-left" :placeholder="props.placeholder">{{ selectedLabel || props.placeholder }}</SelectValue>
            </span>
            <!-- 打开态 `data-state` 在触发器上，箭头按触发器的命名 group 转，不受外层同样带 data-state 的元素影响。只读时不画。 -->
            <span
                v-if="!props.readonly"
                class="i-lucide-chevron-down shrink-0 text-[var(--text-muted)] transition-transform [transition-duration:var(--motion-move)] [transition-timing-function:var(--ease-layout)] group-data-[state=open]/select-trigger:rotate-180"
                :class="isInline ? 'h-3 w-3' : isSmall ? 'h-3.5 w-3.5' : 'h-4 w-4'"
                aria-hidden="true"
            ></span>
        </SelectTrigger>

        <SelectPortal>
            <SelectContent
                position="popper"
                :side="popperSide"
                :side-flip="allowSideFlip"
                :avoid-collisions="allowSideFlip"
                :side-offset="7"
                :body-lock="false"
                :disable-outside-pointer-events="false"
                :style="popoverStyle"
                class="nb-ui-popover-surface nb-ui-menu-surface nb-ui-popover-motion relative flex max-h-[var(--reka-popper-available-height)] flex-col overflow-hidden"
                @close-auto-focus="handleCloseAutoFocus"
            >
                <SelectViewport
                    :ref="scroll.setViewport"
                    class="nb-ui-popover-scroll w-full"
                    :class="scroll.fadeClass.value"
                    :style="scroll.viewportStyle.value"
                    v-bind="{onScroll: scroll.onScroll}"
                >
                    <SelectItem
                        v-for="option in props.options"
                        :key="option.value"
                        :value="toRootValue(option.value)"
                        :data-value="option.value"
                        :disabled="option.disabled"
                        class="nb-ui-menu-item"
                    >
                        <MenuRow :lead-column="leadColumn" :checked="showsCheck(option)" :icon="option.tone !== undefined ? undefined : option.iconClass" muted-icon :hint="option.description">
                            <template #lead><span v-if="option.tone !== undefined && !showsCheck(option)" class="h-1.5 w-1.5 rounded-full shadow-sm" :class="DOT_CLASS[option.tone]"></span></template>
                            <!-- 名称格必须是 reka 的 SelectItemText：它在 SelectItem 里登记文字，首字母跳转靠这个。 -->
                            <template #label><SelectItemText class="nb-ui-menu-item__label">{{ option.label }}</SelectItemText></template>
                        </MenuRow>
                    </SelectItem>
                </SelectViewport>

                <PopupScrollbar :scroll="scroll" />
            </SelectContent>
        </SelectPortal>
    </SelectRoot>
</template>
