<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed} from "vue";
import type {ControlSize} from "../shared-types";
import {categoryColorTokens, isCategoryColor} from "../../utils/category-color";

/**
 * 可移除的芯片：整枚是一个 `<button>`，点哪里都发出 `remove`（同名 .md）。
 *
 * 为什么不是 Badge 加 IconButton：× 只是个图标，单独的小按钮目标太小（12px），整枚做按钮才达到“指针目标不小于 24×24”；
 * 也不复用 `TagInput` 里的标签：那是输入框的内部零件，增删和键盘归输入框管。
 * 不可移除时画成 `<span>`：没有交互的东西不画成按钮，读屏不会把一枚固定条件念成“按钮”。
 */

export type ChipSize = Extract<ControlSize, "xs" | "sm">;
export type ChipTone = "neutral" | "accent";
export type ChipShape = "rect" | "pill";

const props = withDefaults(defineProps<{
    removable?: boolean;
    removeLabel?: string;
    size?: ChipSize;
    tone?: ChipTone;
    /** 分类色：任意 CSS 颜色，与 `tone` 互斥，同时给时它优先。 */
    color?: string;
    /** 形状：rect 是小圆角，pill 是全圆。 */
    shape?: ChipShape;
} & /* @vue-ignore */ HTMLAttributes>(), {
    removable: false,
    removeLabel: undefined,
    size: "sm",
    tone: "neutral",
    color: undefined,
    shape: "rect",
});

const colorStyle = computed(() => {
    if (!isCategoryColor(props.color)) return undefined;
    const tokens = categoryColorTokens(props.color);
    return {"--nb-ui-chip-fg": tokens.fg, "--nb-ui-chip-bg": tokens.bg, "--nb-ui-chip-bg-hover": tokens.bgHover, "--nb-ui-chip-border": tokens.border};
});

const emit = defineEmits<{
    (e: "remove"): void;
}>();

const sizeClass = computed(() => (props.size === "xs"
    ? "h-6 px-2 text-[length:var(--text-xs)]"
    : "h-[var(--control-h-sm)] px-2.5 text-[length:var(--text-sm)]"));
const closeClass = computed(() => (props.size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"));
</script>

<template>
    <component
        :is="props.removable ? 'button' : 'span'"
        :type="props.removable ? 'button' : undefined"
        :aria-label="props.removable ? props.removeLabel : undefined"
        class="nb-ui-chip box-border inline-flex max-w-full shrink-0 items-center gap-[var(--space-2)] whitespace-nowrap border-[length:var(--border-w)] [font-weight:var(--weight-medium)] select-none transition-[background-color,color,border-color,transform] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
        :class="[
            `nb-ui-chip--${props.tone}`,
            props.shape === 'pill' ? 'rounded-full' : 'rounded-[var(--radius-tag)]',
            sizeClass,
            props.removable ? 'nb-ui-focus-ring cursor-pointer motion-safe:active:scale-[0.97]' : '',
        ]"
        :style="colorStyle"
        @click="props.removable ? emit('remove') : undefined"
    >
        <span class="min-w-0 truncate"><slot /></span>
        <span
            v-if="props.removable"
            class="nb-ui-chip__close i-lucide-x shrink-0 transition-opacity [transition-duration:var(--motion-fast)]"
            :class="closeClass"
            aria-hidden="true"
        ></span>
    </component>
</template>

<style scoped>
.nb-ui-chip--neutral {
    --nb-ui-chip-fg: var(--text-main);
    --nb-ui-chip-bg: color-mix(in srgb, var(--text-main) 8%, transparent);
    --nb-ui-chip-bg-hover: color-mix(in srgb, var(--text-main) 14%, transparent);
    --nb-ui-chip-border: var(--border-color);
}

/* 字色同 Badge：强调色直接当小字的字色在浅底上不到 4.5:1，往正文色混一截。 */
.nb-ui-chip--accent {
    --nb-ui-chip-fg: color-mix(in srgb, var(--accent-main) 65%, var(--text-main));
    --nb-ui-chip-bg: color-mix(in srgb, var(--accent-main) 12%, transparent);
    --nb-ui-chip-bg-hover: color-mix(in srgb, var(--accent-main) 20%, transparent);
    --nb-ui-chip-border: color-mix(in srgb, var(--accent-main) 30%, transparent);
}

.nb-ui-chip {
    border-color: var(--nb-ui-chip-border);
    background-color: var(--nb-ui-chip-bg);
    color: var(--nb-ui-chip-fg);
}

button.nb-ui-chip:hover {
    background-color: var(--nb-ui-chip-bg-hover);
}

.nb-ui-chip__close {
    opacity: 0.6;
}

button.nb-ui-chip:hover .nb-ui-chip__close,
button.nb-ui-chip:focus-visible .nb-ui-chip__close {
    opacity: 1;
}
</style>
