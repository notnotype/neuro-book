<script setup lang="ts">
import {computed} from "vue";
import {THEME_COLOR_PATTERN} from "@notnotype/nb-site-novels-contract/constants";

const props = withDefaults(
    defineProps<{
        readonly title: string;
        readonly authorName: string;
        readonly coverUrl: string | null;
        readonly themeColor: string | null;
        readonly size?: "sm" | "md" | "lg";
    }>(),
    {size: "md"},
);

const accentStripStyle = computed(() => {
    if (props.themeColor && THEME_COLOR_PATTERN.test(props.themeColor)) {
        return {backgroundColor: props.themeColor};
    }
    return undefined;
});
</script>

<template>
    <div class="work-cover" :class="`work-cover--${size}`">
        <img
            v-if="coverUrl"
            :src="coverUrl"
            :alt="`${title} 封面`"
            class="work-cover__img"
            loading="lazy"
        >
        <div v-else class="work-cover__paper" aria-hidden="true">
            <span class="work-cover__spine" :style="accentStripStyle" />
            <span class="work-cover__title">{{ title }}</span>
            <span class="work-cover__author">{{ authorName }}</span>
        </div>
    </div>
</template>

<style scoped>
.work-cover {
    position: relative;
    aspect-ratio: 2 / 3;
    border-radius: 4px;
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    flex-shrink: 0;
}

.work-cover--sm {
    width: 64px;
}

.work-cover--md {
    width: 96px;
}

.work-cover--lg {
    width: 152px;
}

.work-cover__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.work-cover__paper {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 12px 10px 10px 16px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: var(--bg-panel);
}

.work-cover__spine {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 5px;
    background: var(--accent-primary);
}

.work-cover__title {
    font-family: var(--font-serif, Georgia, serif);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.work-cover__author {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
