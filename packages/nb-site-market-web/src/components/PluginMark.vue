<script setup lang="ts">
/** 插件的字标：一个字加一块由插件 id 决定的底色，不引用外站图片（`catalog/plugin-mark.ts`）。 */
import {computed} from "vue";

import {markHue, markLetter} from "../catalog/plugin-mark";

const props = withDefaults(
    defineProps<{
        readonly id: string;
        readonly displayName?: string | null;
        readonly size?: "sm" | "md" | "lg";
    }>(),
    {displayName: null, size: "md"},
);

const letter = computed(() => markLetter(props.id, props.displayName));
const hue = computed(() => markHue(props.id));
</script>

<template>
    <span class="market-mark" :class="`market-mark--${size}`" :style="{'--market-mark-hue': String(hue)}" aria-hidden="true" data-market-mark>{{ letter }}</span>
</template>

<style scoped>
/* 底色与字色都由色相与主题的纸面、文字色混出来，明暗两态里对比都够。 */
.market-mark {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    border: var(--border-w) solid color-mix(in srgb, hsl(var(--market-mark-hue) 50% 50%) 28%, var(--divider));
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, hsl(var(--market-mark-hue) 60% 55%) 20%, var(--page-surface));
    color: color-mix(in srgb, hsl(var(--market-mark-hue) 55% 38%) 62%, var(--text-main));
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
    line-height: 1;
    user-select: none;
}

.market-mark--sm {
    width: 32px;
    height: 32px;
    font-size: var(--text-md);
}

.market-mark--md {
    width: 44px;
    height: 44px;
    font-size: var(--text-xl);
}

.market-mark--lg {
    width: 72px;
    height: 72px;
    border-radius: var(--radius-dialog);
    font-size: 32px;
}
</style>
