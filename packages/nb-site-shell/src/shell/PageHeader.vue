<script setup lang="ts">
import type {HTMLAttributes} from "vue";

const props = defineProps<{title: string; titleId?: string; titleAttrs?: Readonly<Record<string, string>>} & /* @vue-ignore */ HTMLAttributes>();
</script>

<template>
    <header class="nb-site-page-header">
        <div v-if="$slots.leading" class="nb-site-page-header__leading">
            <slot name="leading" />
        </div>
        <h1 v-bind="props.titleAttrs" :id="props.titleId" class="nb-site-page-header__title">{{ props.title }}</h1>
        <div v-if="$slots.meta" class="nb-site-page-header__meta">
            <slot name="meta" />
        </div>
        <div v-if="$slots.actions" class="nb-site-page-header__actions">
            <slot name="actions" />
        </div>
    </header>
</template>

<style scoped>
.nb-site-page-header {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: var(--control-h-md);
}

.nb-site-page-header__leading {
    display: flex;
    flex: none;
    align-items: center;
}

/* 标题可能是用户起的名字：放不下时自己截断，不顶开两边的内容。 */
.nb-site-page-header__title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    user-select: none;
}

/* 不缩到放不下自己内容的宽度：长标题要让它截断，而不是让这里的控件叠到右边去。 */
.nb-site-page-header__meta {
    flex: 1;
    min-width: min-content;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nb-site-page-header__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
}
</style>
