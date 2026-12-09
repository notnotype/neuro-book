<script setup lang="ts">
/**
 * 管理面板一页的标题行：与账号各节同一个 `PageHeader`（字号与位置一致，与侧栏品牌行齐平），页名后面接这一页的控件（插槽，靠右的
 * 自己用弹性空白推）。
 */

import {PageHeader} from "@notnotype/nb-site-shell/shell";

defineProps<{title: string}>();
</script>

<template>
    <PageHeader class="admin-head" :title="title">
        <template v-if="$slots.default" #meta>
            <div class="admin-head__controls">
                <slot />
            </div>
        </template>
    </PageHeader>
</template>

<style scoped>
.admin-head {
    flex: none;
}

/* 这里放的是控件与徽标，不是 `meta` 缺省的小字说明：字号与颜色按页面正文。 */
.admin-head__controls {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-main);
    font-size: var(--text-sm);
}
</style>
