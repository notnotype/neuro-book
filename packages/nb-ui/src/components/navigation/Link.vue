<script setup lang="ts">
/**
 * @deprecated 新页面直接用原生 `<a>` / `RouterLink` + L1 `--accent-text` 令牌与 Tailwind `hover:underline`。旧调用方暂保持兼容。
 */
import {computed} from "vue";
import type {AnchorHTMLAttributes, ButtonHTMLAttributes, Component} from "vue";
import {Primitive} from "reka-ui";
import {focusRingClass} from "../controls/focus-ring";
import type {FocusRingStyle} from "../controls/focus-ring";
import type {Tone} from "../shared-types";

export type LinkTone = Extract<Tone, "accent"> | "inherit";
export type LinkUnderline = "hover" | "always";

const props = withDefaults(defineProps<{
    tone?: LinkTone;
    underline?: LinkUnderline;
    focusRing?: FocusRingStyle;
    /** 渲染成什么元素或组件，缺省 `a`；路由链接传 `RouterLink`，不跳转的动作传 `button`。 */
    as?: string | Component;
    // 链接与按钮的属性只在类型上收下，运行时经 attribute 透传给根；每一段交叉类型都要带 `@vue-ignore`，否则它们会变成真 prop、不再透传。
} & /* @vue-ignore */ AnchorHTMLAttributes & /* @vue-ignore */ ButtonHTMLAttributes & /* @vue-ignore */ {to?: unknown; exactActiveClass?: string}>(), {
    tone: "accent",
    underline: "hover",
    focusRing: "outer",
    as: "a",
});

/* reka 的 Primitive 在类型上只认 `as`、`asChild`，其余 attribute 靠运行时透传；按 Component 用它。 */
const ElementRoot: Component = Primitive;

const isButton = computed(() => props.as === "button");
</script>

<template>
    <ElementRoot
        :as="props.as"
        :type="isButton ? 'button' : undefined"
        class="rounded-[var(--radius-inline)] outline-none"
        :class="[
            focusRingClass(props.focusRing),
            props.tone === 'accent' ? 'text-[var(--accent-text)]' : 'text-inherit',
            props.underline === 'always' ? 'underline decoration-1 underline-offset-[3px] hover:decoration-2 disabled:hover:decoration-1' : 'no-underline hover:underline disabled:hover:no-underline',
            isButton ? 'cursor-pointer appearance-none border-0 bg-transparent p-0 [font:inherit] disabled:cursor-default disabled:opacity-50' : '',
        ]"
    >
        <slot />
    </ElementRoot>
</template>
