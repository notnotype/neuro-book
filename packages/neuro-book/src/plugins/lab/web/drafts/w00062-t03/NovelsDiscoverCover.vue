<script setup lang="ts">
/**
 * 2:3 书籍护封占位与图片展示组件。
 * 延续 `packages/nb-site-novels-web/src/components/WorkCover.vue` 的内外墨框画法，
 * 全部颜色、圆角与细线消费 nb-ui 主题变量；图片加载失败自动回退为素纸护封。
 */
import {computed, ref, watch} from "vue";

const props = withDefaults(
    defineProps<{
        readonly title: string;
        readonly authorName: string;
        readonly coverUrl: string | null;
        readonly themeColor?: string | null;
        readonly size?: "sm" | "md";
    }>(),
    {
        themeColor: null,
        size: "md",
    },
);

const imageFailed = ref(false);

watch(
    () => props.coverUrl,
    () => {
        imageFailed.value = false;
    },
);

const showImage = computed(() => props.coverUrl !== null && props.coverUrl !== "" && !imageFailed.value);
</script>

<template>
    <div
        class="nd-cover select-none"
        :class="`nd-cover--${props.size}`"
        :data-cover-kind="showImage ? 'image' : 'paper'"
    >
        <img
            v-if="showImage"
            :src="props.coverUrl ?? ''"
            :alt="`${props.title} 封面`"
            class="nd-cover__img"
            loading="lazy"
            @error="imageFailed = true"
        >
        <div v-else class="nd-cover__paper" aria-hidden="true">
            <div class="nd-cover__frame">
                <span class="nd-cover__title">{{ props.title || "未命名作品" }}</span>
                <span class="nd-cover__rule" />
                <span class="nd-cover__author">{{ props.authorName }}</span>
            </div>
        </div>
    </div>
</template>

<style scoped>
.nd-cover {
    position: relative;
    box-sizing: border-box;
    flex: none;
    overflow: hidden;
    border-radius: calc(var(--radius-control) - var(--space-1));
    background-color: var(--bg-subtle);
    box-shadow: var(--shell-card-shadow);
}

/* 叠一道极淡的内描边与左侧书脊压痕，让有图封面与素纸护封共享同一纸面边界。 */
.nd-cover::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow:
        inset 0 0 0 var(--border-w) color-mix(in srgb, var(--page-ink) 14%, transparent),
        inset 3px 0 0 color-mix(in srgb, var(--page-ink) 8%, transparent);
    pointer-events: none;
}

.nd-cover--sm {
    width: 48px;
    height: 72px;
}

.nd-cover--md {
    width: 100px;
    height: 150px;
}

.nd-cover__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.nd-cover__paper {
    box-sizing: border-box;
    display: flex;
    width: 100%;
    height: 100%;
    padding: 7px;
    background-color: var(--bg-subtle);
}

.nd-cover--sm .nd-cover__paper {
    padding: 4px;
}

.nd-cover__frame {
    box-sizing: border-box;
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    padding: 9px 7px 7px;
    border: var(--border-w) solid var(--page-rule);
    background-color: var(--page-surface);
}

.nd-cover--sm .nd-cover__frame {
    padding: 4px 3px;
}

.nd-cover__title {
    display: -webkit-box;
    overflow: hidden;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 16px;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
}

.nd-cover--sm .nd-cover__title {
    font-size: var(--text-2xs);
    line-height: 13px;
    -webkit-line-clamp: 2;
}

.nd-cover__rule {
    width: 18px;
    height: var(--border-w);
    margin-top: 8px;
    background-color: var(--page-rule);
}

.nd-cover--sm .nd-cover__rule {
    width: 10px;
    margin-top: 4px;
}

.nd-cover__author {
    margin-top: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    line-height: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-cover--sm .nd-cover__author {
    display: none;
}

@container ns-shell (max-width: 720px) {
    .nd-cover--sm {
        width: 44px;
        height: 66px;
    }

    .nd-cover--md {
        width: 88px;
        height: 132px;
    }

    .nd-cover--md .nd-cover__paper {
        padding: 6px;
    }

    .nd-cover--md .nd-cover__frame {
        padding: 7px 6px 6px;
    }
}
</style>
