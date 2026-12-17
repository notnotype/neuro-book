<script setup lang="ts">
// 通用紧凑图标按钮
import {computed, mergeProps} from "vue";
import type {ButtonHTMLAttributes, Component} from "vue";
import {Primitive} from "reka-ui";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {focusRingClass} from "./focus-ring";
import type {FocusRingStyle} from "./focus-ring";
import type {ControlSize} from "../shared-types";

defineOptions({inheritAttrs: false});

export type IconButtonVariant = "default" | "danger" | "accent" | "secondary" | "primary";
export type IconButtonSize = Extract<ControlSize, "2xs" | "xs" | "sm" | "md" | "lg" | "touch">;

const props = withDefaults(defineProps<{
    title?: string;
    ariaLabel?: string;
    variant?: IconButtonVariant;
    size?: IconButtonSize;
    disabled?: boolean;
    iconClass?: string;
    focusRing?: FocusRingStyle;
    /** 渲染成什么元素或组件，缺省 `button`；写 `a` 或 `RouterLink` 得到按钮外观的链接。 */
    as?: string | Component;
    // `to` 等链接属性只在类型上收下，运行时经 attribute 透传给根；每一段交叉类型都要带 `@vue-ignore`，否则它们会变成真 prop、不再透传。
} & /* @vue-ignore */ ButtonHTMLAttributes & /* @vue-ignore */ {to?: unknown; href?: string; target?: string; rel?: string; exactActiveClass?: string}>(), {
    title: "",
    ariaLabel: "",
    variant: "default",
    size: "md",
    disabled: false,
    iconClass: "",
    focusRing: "outer",
    as: "button",
});

/*
 * reka 的 Primitive 在类型上只认 `as`、`asChild`，`type`、`disabled`、`aria-*` 这类 attribute 是靠运行时透传给渲染出的元素的；
 * 按 Component 用它，免得每个 attribute 都要在类型上绕一道。
 */
const ElementRoot: Component = Primitive;

/* 非原生 button 的禁用与禁点同 Button：aria-disabled、移出 Tab 顺序、捕获阶段截断 click（为什么只在禁用时挂也见 Button）。 */
const isNative = computed(() => props.as === "button");

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

function onInactiveClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
}

/*
 * 尺寸与材质消费主题 token。`sm`、`md` 的边长取 --control-h-sm、--control-h-md：和同档的 Button、Select 放在一行时同高
 * （开发者 2026-12-09 定，原来定值时 nbook 下差 2px，调用方要拿 Button 自己拼正方形）。`2xs`、`xs`、`lg` 仍是定值：
 * 它们放在定宽的竖条与定高的头部里（活动栏 48px 宽，lg 的 38px 两侧各留 5px 给焦点光环），随主题长高会被裁。
 * 零 Layout Shift，禁用态禁止任何缩放。
 */
function sizeClass(): string {
    if (props.size === "2xs") {
        // 标题行里的展开标记：14px 方框、12px 图标，整行可点时它只是状态的落点，不占标题前的空间。
        return "h-[14px] w-[14px] text-[length:9.6px] rounded-[4px]";
    }
    if (props.size === "xs") {
        // 一行 32px 的头部里的图标按钮：四周各留 4px，外扩光晕不被头部所在的面板裁掉。
        return "h-[24px] w-[24px] text-xs rounded-[var(--radius-button-sm)]";
    }
    if (props.size === "sm") {
        return "h-[var(--control-h-sm)] w-[var(--control-h-sm)] text-xs rounded-[var(--radius-button-sm)]";
    }
    if (props.size === "touch") {
        // 手指的约束：定值 44×44，不随主题密度变；圆角同 lg。
        return "h-[44px] w-[44px] text-base rounded-[var(--radius-button-lg)]";
    }
    if (props.size === "lg") {
        return "h-[38px] w-[38px] text-base rounded-[var(--radius-button-lg)]";
    }
    return "h-[var(--control-h-md)] w-[var(--control-h-md)] text-sm rounded-[var(--radius-button-md)]";
}

/* 每个变体自己写禁用时的悬停底色：禁用态悬停保持常态的样子，常态有底的（secondary、primary）不能一律退成透明。 */
function variantClass(): string {
    // 禁用的主按钮同 Button：换成次按钮的禁用样子。
    if (props.disabled && props.variant === "primary") {
        return "bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] text-[var(--text-main)]";
    }
    if (props.variant === "primary") {
        // 同 Button 的主按钮：窄处只剩图标的主操作（例如只有加号的“新建”）用它。
        return "bg-[var(--accent-main)] text-[var(--text-inverse)] shadow-[0_1px_2px_color-mix(in_srgb,var(--accent-main)_25%,transparent)] hover:bg-[color-mix(in_srgb,var(--accent-main)_86%,var(--text-main))] hover:shadow-[0_2.5px_8px_color-mix(in_srgb,var(--accent-main)_40%,transparent)] active:shadow-[0_1px_2px_color-mix(in_srgb,var(--accent-main)_20%,transparent)]";
    }
    if (props.variant === "danger") {
        return "text-[var(--text-muted)] hover:bg-[color-mix(in_srgb,var(--status-danger)_16%,transparent)] hover:text-[var(--status-danger)] active:bg-[color-mix(in_srgb,var(--status-danger)_24%,transparent)] disabled:hover:bg-transparent";
    }
    if (props.variant === "accent") {
        return "text-[var(--accent-text)] hover:bg-[color-mix(in_srgb,var(--accent-main)_16%,transparent)] hover:text-[var(--accent-main)] active:bg-[color-mix(in_srgb,var(--accent-main)_24%,transparent)] disabled:hover:bg-transparent";
    }
    if (props.variant === "secondary") {
        return "bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] text-[var(--text-main)] hover:bg-[color-mix(in_srgb,var(--text-main)_18%,transparent)] active:bg-[color-mix(in_srgb,var(--text-main)_24%,transparent)] disabled:hover:bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)]";
    }
    return "text-[var(--text-secondary)] hover:bg-[color-mix(in_srgb,var(--text-main)_15%,transparent)] hover:text-[var(--text-main)] active:bg-[color-mix(in_srgb,var(--text-main)_24%,transparent)] disabled:hover:bg-transparent";
}

function iconButtonClass(extraClass: unknown): string {
    return cn(
        "inline-flex shrink-0 items-center justify-center border-[length:var(--border-w)] border-transparent box-border no-underline transition-[background-color,color,transform,box-shadow] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] not-disabled:active:scale-[0.93] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:transform-none aria-disabled:pointer-events-none aria-disabled:opacity-40 cursor-pointer",
        focusRingClass(props.focusRing),
        sizeClass(),
        variantClass(),
        extraClass as ClassValue,
    );
}

function rootAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
    return mergeProps(
        {
            type: isNative.value ? "button" : undefined,
            title: props.title,
            "aria-label": props.ariaLabel || props.title,
            disabled: isNative.value ? props.disabled : undefined,
            "aria-disabled": !isNative.value && props.disabled ? "true" : undefined,
            tabindex: !isNative.value && props.disabled ? -1 : undefined,
            onClickCapture: !isNative.value && props.disabled ? onInactiveClick : undefined,
        },
        omitClass(attrs),
    );
}
</script>

<template>
    <ElementRoot
        :as="props.as"
        v-bind="rootAttrs($attrs)"
        :class="iconButtonClass($attrs.class)"
    >
        <span v-if="props.iconClass" :class="props.iconClass" class="h-[1.25em] w-[1.25em] shrink-0" aria-hidden="true" />
        <slot />
    </ElementRoot>
</template>
