<script setup lang="ts">
/**
 * 纸面：背景、边线、阴影与内边距。三种形态共用一份样式：滚动是整章长纸，单页是一张定高的纸，对开是并排两叶的宽纸。
 * 手机上纸面铺满、去边线与圆角，内边距沿安全区。内容的排版（正文、章扉）不在这里。
 */
defineProps<{
    readonly variant: "scroll" | "single" | "spread";
    readonly isMobile: boolean;
}>();
</script>

<template>
    <article class="nbr-paper" :class="[`nbr-paper--${variant}`, {'nbr-paper--mobile': isMobile}]" data-reader-paper data-reader-prose-surface>
        <slot />
    </article>
</template>

<style scoped>
.nbr-paper {
    box-sizing: border-box;
    width: min(var(--nbr-paper-w), 100%);
    background-color: var(--page-surface);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    color: var(--page-ink);
    /* 按包含块宽度动态扣留水平内边距，桌面并栏抽屉开合过渡的每一帧都不挤压正文列宽。 */
    padding: 56px clamp(8px, calc((100% - var(--nbr-measure) - var(--border-w) * 2) / 2), 48px) 64px;
}

.nbr-paper--single {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 38px clamp(8px, calc((100% - var(--nbr-measure) - var(--border-w) * 2) / 2), 48px) 24px;
    overflow: hidden;
}

.nbr-paper--spread {
    display: flex;
    width: min(1260px, 100%);
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 0;
    overflow: hidden;
}

.nbr-paper--mobile {
    width: 100%;
    border: 0;
    border-radius: 0;
    box-shadow: none;
}

.nbr-paper--mobile.nbr-paper--scroll {
    padding: calc(26px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(52px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
}

.nbr-paper--mobile.nbr-paper--single {
    height: 100%;
    max-height: none;
    padding: calc(26px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
}
</style>
