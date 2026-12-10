<script setup lang="ts">
/**
 * 书架与阅读历史的一行：封面、书名与副行、（书架才有的）状态、相对时间、行尾操作，定宽列让几行的各列左右对齐、同一节里行等高。
 * 点哪里都进 `to`：书名链接的 `::after` 铺满整行，行尾操作抬到它上面，所以点“移出”不会同时跳页。
 */
import type {RouteLocationRaw} from "vue-router";

import WorkCover from "../../components/WorkCover.vue";

const props = defineProps<{
    to: RouteLocationRaw;
    title: string;
    /** 副行：作者与进度等，放不下时省略。 */
    sub: string;
    date: string;
    cover: {readonly title: string; readonly authorName: string; readonly coverUrl: string | null; readonly themeColor: string | null};
    /** 有状态列（书架）；没有时那一列不占位。 */
    badgeColumn?: boolean;
    /** 行尾操作进行中：整行淡一档，操作自己的忙碌态由插槽里的按钮画。 */
    busy?: boolean;
}>();
</script>

<template>
    <article class="me-row" :class="{'me-row--badge': props.badgeColumn, 'me-row--busy': props.busy}" data-me-row>
        <WorkCover :title="props.cover.title" :author-name="props.cover.authorName" :cover-url="props.cover.coverUrl" :theme-color="props.cover.themeColor" size="xs" aria-hidden="true" />
        <div class="me-row__main">
            <RouterLink :to="props.to" class="me-row__title nb-ui-focus-ring" data-me-row-link>{{ props.title }}</RouterLink>
            <span class="me-row__sub">{{ props.sub }}</span>
        </div>
        <div v-if="props.badgeColumn" class="me-row__badge">
            <slot name="badge" />
        </div>
        <span class="me-row__date tabular-nums">{{ props.date }}</span>
        <div class="me-row__action">
            <slot name="action" />
        </div>
    </article>
</template>

<style scoped>
.me-row {
    position: relative;
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) 88px 72px;
    align-items: center;
    gap: 20px;
    height: 100px;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.me-row--badge {
    grid-template-columns: 48px minmax(0, 1fr) 72px 88px 72px;
}

.me-row + .me-row {
    border-top: var(--border-w) solid var(--divider);
}

.me-row--busy {
    opacity: 0.6;
}

.me-row__main {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 5px;
    min-width: 0;
}

.me-row__title {
    max-width: 100%;
    overflow: hidden;
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    text-decoration: none;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

/* 铺满整行的点击面：行内别的可点元素（行尾操作）抬到它上面。 */
.me-row__title::after {
    content: "";
    position: absolute;
    inset: 0;
}

.me-row__title:hover {
    color: var(--accent-text);
}

.me-row__sub {
    max-width: 100%;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.me-row__badge {
    display: flex;
    align-items: center;
}

.me-row__date {
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
    white-space: nowrap;
}

.me-row__action {
    position: relative;
    z-index: 1;
    display: flex;
    justify-content: flex-end;
    margin-right: -10px;
}

/* 行列表的宽度不够时先收掉状态与时间，保住书名与行尾操作。 */
@container me-list (max-width: 560px) {
    .me-row,
    .me-row--badge {
        grid-template-columns: 48px minmax(0, 1fr) auto;
        gap: 14px;
        height: 96px;
    }

    .me-row__badge,
    .me-row__date {
        display: none;
    }
}
</style>
