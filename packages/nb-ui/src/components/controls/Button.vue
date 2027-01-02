<script setup lang="ts">
import {computed, mergeProps} from "vue";
import type {ButtonHTMLAttributes, Component} from "vue";
import {Primitive} from "reka-ui";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {focusRingClass} from "./focus-ring";
import type {FocusRingStyle} from "./focus-ring";
import type {ControlSize} from "../shared-types";

defineOptions({inheritAttrs: false});

export type ButtonVariant = "primary" | "secondary" | "subtle" | "danger" | "ghost" | "accent" | "danger-ghost" | "paper";
export type ButtonSize = Extract<ControlSize, "xs" | "sm" | "md" | "lg" | "touch">;

const props = withDefaults(defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    block?: boolean;
    disabled?: boolean;
    loading?: boolean;
    iconClass?: string;
    /** 按钮末尾的按键提示（例如 `↵`），画成跟着按钮字色的键帽；不进可访问名。默认不给。 */
    kbd?: string;
    type?: "button" | "submit" | "reset";
    focusRing?: FocusRingStyle;
    /** 渲染成什么元素或组件，缺省 `button`；写 `a` 或 `RouterLink` 得到按钮外观的链接。 */
    as?: string | Component;
    // `to` 等链接属性只在类型上收下，运行时经 attribute 透传给根；每一段交叉类型都要带 `@vue-ignore`，否则它们会变成真 prop、不再透传。
} & /* @vue-ignore */ ButtonHTMLAttributes & /* @vue-ignore */ {to?: unknown; href?: string; target?: string; rel?: string; exactActiveClass?: string}>(), {
    // 缺省是次按钮：一块区域至多一个主按钮，主按钮要写明（设计语言“分组与层次”第 3 条）。
    variant: "secondary",
    size: "md",
    block: false,
    disabled: false,
    loading: false,
    iconClass: "",
    kbd: undefined,
    type: "button",
    focusRing: "outer",
    as: "button",
});

/*
 * reka 的 Primitive 在类型上只认 `as`、`asChild`，`type`、`disabled`、`aria-*` 这类 attribute 是靠运行时透传给渲染出的元素的；
 * 按 Component 用它，免得每个 attribute 都要在类型上绕一道。
 */
const ElementRoot: Component = Primitive;

/*
 * 根元素不是原生 button 时（链接）：没有 type 与 disabled 可写，禁用靠 aria-disabled、移出 Tab 顺序与禁点表达；
 * 库不依赖 router，调用方把 `RouterLink` 传给 `as`，`to`、`href`、`target` 经 attribute 透传。
 */
const isNative = computed(() => props.as === "button");
const inactive = computed(() => props.disabled || props.loading);

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

/**
 * 禁用的链接不可点：pointer-events 拦住鼠标，这里再拦键盘与程序触发的 click。
 * 用捕获阶段并截断同元素上后挂的监听：`RouterLink` 的导航监听挂在同一个 `<a>` 上，不截断它照样跳转。
 * 只在禁用的链接上挂这个监听：同一元素上有两个 Vue 监听时，与挂载同一毫秒的点击到不了调用方后挂的那个（Vue 按时间戳忽略）。
 */
function onInactiveClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
}

/*
 * 尺寸与材质：
 * - sm / md / lg 取主题的控件高度与 xs / sm / md 字号，圆角按尺寸取 --radius-button-*
 * - 次按钮是 8% 的浅底，悬停加深到 18%；主按钮与危险按钮是强调色与状态色的实底
 * - 投影全部取 --button-*-shadow 令牌（tokens.css），主题或下游写成 none 就是扁平按钮
 */
function sizeClass(): string {
    // touch 是定值 44px：手指的约束，不是密度偏好，不取主题的控件高度；字号、间距与圆角同 lg。
    if (props.size === "touch") {
        return "h-[44px] px-4.5 text-[length:var(--text-md)] gap-2 rounded-[var(--radius-button-lg)]";
    }
    // xs 是定值 24px，同 IconButton、ViewSwitch 的 xs：放在列表行、分区标题行里的小操作，不随主题的控件高度变。
    if (props.size === "xs") {
        return "h-[24px] px-2 text-[length:var(--text-xs)] gap-1 rounded-[var(--radius-button-sm)]";
    }
    if (props.size === "sm") {
        return "h-[var(--control-h-sm)] px-2.5 text-[length:var(--text-xs)] gap-1 rounded-[var(--radius-button-sm)]";
    }
    if (props.size === "lg") {
        return "h-[var(--control-h-lg)] px-4.5 text-[length:var(--text-md)] gap-2 rounded-[var(--radius-button-lg)]";
    }
    return "h-[var(--control-h-md)] px-3.5 text-[length:var(--text-sm)] gap-1.5 rounded-[var(--radius-button-md)]";
}

/*
 * 禁用的主按钮与危险按钮换成次按钮的禁用样子：实色淡到 40% 还像能点。加载中的不换，进行中要看得出是哪一颗。
 * 整支换掉类串，不在原串后追加覆盖类：同类工具类谁生效看生成顺序，不看类名顺序。
 */
function variantClass(): string {
    if (props.disabled && !props.loading && (props.variant === "primary" || props.variant === "danger")) {
        return "bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] border-[color-mix(in_srgb,var(--text-main)_12%,transparent)] text-[var(--text-main)]";
    }
    if (props.variant === "secondary") {
        return "bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)] text-[var(--text-main)] hover:bg-[color-mix(in_srgb,var(--text-main)_18%,transparent)] hover:shadow-[var(--button-secondary-shadow-hover)] active:bg-[color-mix(in_srgb,var(--text-main)_24%,transparent)] disabled:hover:bg-[color-mix(in_srgb,var(--text-main)_8%,transparent)]";
    }
    if (props.variant === "subtle") {
        return "bg-[color-mix(in_srgb,var(--text-main)_5%,transparent)] text-[var(--text-secondary)] hover:bg-[color-mix(in_srgb,var(--text-main)_14%,transparent)] hover:text-[var(--text-main)]";
    }
    if (props.variant === "danger") {
        return "bg-[var(--status-danger)] text-[var(--text-inverse)] hover:bg-[color-mix(in_srgb,var(--status-danger)_86%,var(--text-main))] hover:shadow-[var(--button-danger-shadow-hover)] disabled:hover:bg-[var(--status-danger)]";
    }
    if (props.variant === "accent") {
        // 强调色的文字按钮，同 IconButton 的 accent：列表末尾的“+ 关联未回收伏笔”这类附带操作。禁用时悬停不铺底。
        return "bg-transparent text-[var(--accent-text)] hover:bg-[color-mix(in_srgb,var(--accent-main)_12%,transparent)] hover:text-[var(--accent-main)] active:bg-[color-mix(in_srgb,var(--accent-main)_20%,transparent)] disabled:hover:bg-transparent";
    }
    if (props.variant === "danger-ghost") {
        // 透明底的危险操作：评论治理里的“删除”“下架”这类行内操作。字色同 Badge 的 danger，往正文色混一截：
        // 状态色直接当字色在浅底上不到 4.5:1，混了以后亮暗两态都够。禁用时悬停不铺底。
        return "bg-transparent text-[color-mix(in_srgb,var(--status-danger)_65%,var(--text-main))] hover:bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] active:bg-[color-mix(in_srgb,var(--status-danger)_20%,transparent)] disabled:hover:bg-transparent";
    }
    if (props.variant === "paper") {
        // 纸面底加细描边：窗口与卡片里和文字并排的次要操作。描边半透明，底只铺到描边里面（bg-clip-padding），描边才和后面的底色相混。
        // sm 的圆角取中号那一档：带描边的小按钮圆角小了显得方。
        const radius = props.size === "sm" ? " rounded-[var(--radius-button-md)]" : "";
        return `bg-[var(--bg-panel)] bg-clip-padding border-[color-mix(in_srgb,var(--text-main)_12%,transparent)] text-[var(--text-main)] shadow-[0_1px_2px_color-mix(in_srgb,var(--shadow-color)_6%,transparent)] hover:bg-[var(--bg-hover)] active:bg-[color-mix(in_srgb,var(--text-main)_6%,var(--bg-hover))] disabled:hover:bg-[var(--bg-panel)]${radius}`;
    }
    if (props.variant === "ghost") {
        return "bg-transparent text-[var(--text-secondary)] hover:bg-[color-mix(in_srgb,var(--text-main)_10%,transparent)] hover:text-[var(--text-main)]";
    }
    return "bg-[var(--accent-main)] text-[var(--text-inverse)] shadow-[var(--button-primary-shadow)] hover:bg-[color-mix(in_srgb,var(--accent-main)_86%,var(--text-main))] hover:shadow-[var(--button-primary-shadow-hover)] active:shadow-[var(--button-primary-shadow-active)] disabled:hover:bg-[var(--accent-main)]";
}

function buttonClass(extraClass: unknown): string {
    return cn(
        "inline-flex items-center justify-center font-medium whitespace-nowrap no-underline select-none box-border border border-transparent cursor-pointer transition-[background-color,box-shadow,color,transform,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] not-disabled:active:scale-[0.975] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none disabled:active:transform-none aria-disabled:pointer-events-none aria-disabled:opacity-40",
        focusRingClass(props.focusRing),
        sizeClass(),
        props.block ? "w-full" : "",
        variantClass(),
        extraClass as ClassValue,
    );
}

function rootAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
    return mergeProps(
        {
            type: isNative.value ? props.type : undefined,
            disabled: isNative.value ? inactive.value : undefined,
            "aria-disabled": !isNative.value && inactive.value ? "true" : undefined,
            tabindex: !isNative.value && inactive.value ? -1 : undefined,
            "aria-busy": props.loading || undefined,
            onClickCapture: !isNative.value && inactive.value ? onInactiveClick : undefined,
        },
        omitClass(attrs),
    );
}
</script>

<template>
    <ElementRoot
        :as="props.as"
        v-bind="rootAttrs($attrs)"
        :class="buttonClass($attrs.class)"
    >
        <span v-if="props.loading" class="i-lucide-loader-2 h-[1.15em] w-[1.15em] animate-spin shrink-0"></span>
        <span v-else-if="props.iconClass" :class="props.iconClass" class="h-[1.15em] w-[1.15em] shrink-0" aria-hidden="true"></span>
        <slot />
        <!-- 提示的是快捷键，按钮的名字仍是文字：键帽放进 aria-hidden，读屏与按文字找按钮的测试都不受影响。 -->
        <span v-if="props.kbd" class="inline-flex shrink-0" aria-hidden="true" data-button-kbd>
            <kbd class="nb-ui-kbd nb-ui-kbd--ui nb-ui-kbd--inherit" :class="props.size === 'lg' || props.size === 'touch' ? '' : 'nb-ui-kbd--sm'">{{ props.kbd }}</kbd>
        </span>
    </ElementRoot>
</template>
