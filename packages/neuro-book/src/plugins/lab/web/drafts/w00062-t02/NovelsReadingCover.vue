<script setup lang="ts">
/**
 * 素纸精装护封占位组件。
 * 延续线上作品封面的留白与内墨框气质，全部颜色与圆角取自主题 CSS 变量。
 */
withDefaults(
    defineProps<{
        readonly title: string;
        readonly authorName: string;
        readonly subtitle?: string;
        readonly size?: "md" | "lg";
    }>(),
    {
        subtitle: "",
        size: "lg",
    },
);
</script>

<template>
    <div
        class="nr-cover select-none"
        :class="`nr-cover--${size}`"
        role="img"
        :aria-label="`${title} 封面，作者 ${authorName}`"
    >
        <div class="nr-cover__frame">
            <div class="nr-cover__head">
                <span class="nr-cover__title">{{ title }}</span>
                <span v-if="subtitle" class="nr-cover__subtitle">{{ subtitle }}</span>
            </div>
            <span class="nr-cover__rule" aria-hidden="true" />
            <span class="nr-cover__author">{{ authorName }}</span>
        </div>
    </div>
</template>

<style scoped>
.nr-cover {
    box-sizing: border-box;
    flex: none;
    background-color: var(--bg-subtle);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-control);
    box-shadow: var(--shell-card-shadow);
    color: var(--page-ink);
}

.nr-cover--lg {
    width: 160px;
    height: 236px;
    padding: 12px;
}

.nr-cover--md {
    width: 128px;
    height: 190px;
    padding: 10px;
}

.nr-cover__frame {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 100%;
    height: 100%;
    padding: 16px 14px;
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-control);
    background-color: var(--page-surface);
}

.nr-cover__head {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.nr-cover__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.3;
    letter-spacing: 0.04em;
    color: var(--page-ink);
}

.nr-cover--md .nr-cover__title {
    font-size: var(--text-lg);
}

.nr-cover__subtitle {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 1.4;
    color: var(--text-muted);
}

.nr-cover__rule {
    width: 24px;
    height: var(--border-w);
    background-color: var(--page-rule);
}

.nr-cover__author {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 1.4;
    color: var(--text-secondary);
}

@container ns-shell (max-width: 720px) {
    .nr-cover--lg {
        width: 104px;
        height: 154px;
        padding: 7px;
    }

    .nr-cover--lg .nr-cover__frame {
        padding: 10px 9px;
    }

    .nr-cover--lg .nr-cover__title {
        font-size: var(--text-lg);
    }
}
</style>
