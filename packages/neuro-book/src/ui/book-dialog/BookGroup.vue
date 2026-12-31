<script setup lang="ts">
/** 书籍信息窗口里的一组（同名 .md）：小标题与右边的说明、操作，下面一张纸卡，里面一行一项。 */
defineOptions({name: "BookGroup"});

withDefaults(defineProps<{
    title?: string;
    /** 标题右边的一句说明。 */
    note?: string;
    /** 内容自己画版面：不套纸卡。 */
    bare?: boolean;
}>(), {title: "", note: "", bare: false});

defineSlots<{
    default(): unknown;
    /** 标题右边的操作。 */
    actions?(): unknown;
}>();
</script>

<template>
    <section class="book-group">
        <header v-if="title !== '' || note !== '' || $slots.actions !== undefined" class="book-group__head">
            <h3 class="book-group__title">{{ title }}</h3>
            <span v-if="note !== ''" class="book-group__note">{{ note }}</span>
            <slot name="actions" />
        </header>
        <slot v-if="bare" />
        <div v-else class="book-group__card"><slot /></div>
    </section>
</template>

<style scoped>
.book-group + .book-group {
    margin-top: 16px;
}

.book-group:first-child {
    margin-top: 2px;
}

.book-group__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 0 4px 6px;
}

.book-group__title {
    margin: 0;
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: var(--weight-strong);
    line-height: 1.5;
    user-select: none;
}

.book-group__note {
    color: var(--text-muted);
    font-size: 12px;
}

.book-group__card {
    border-radius: 11px;
    background: var(--bg-panel);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 6.5%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 4%, transparent);
}

:root[data-nb-appearance="dark"] .book-group__card {
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 9.5%, transparent),
        0 1px 2px rgb(0 0 0 / 0.22);
}
</style>
