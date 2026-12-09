<script setup lang="ts">
export type DescriptionItem = {label: string; value: string; empty?: boolean};

const props = withDefaults(defineProps<{
    items: DescriptionItem[];
    columns?: 1 | 2;
    labelWidth?: string;
}>(), {
    columns: 1,
    labelWidth: "",
});
</script>

<template>
    <!-- 根是容器查询的容器：清单按自己所在容器的宽判断一列还是两列，不按视口。 -->
    <div class="nb-description-list">
        <dl class="nb-description-list__grid" :data-columns="props.columns" :style="props.labelWidth === '' ? undefined : {'--nb-description-label-width': props.labelWidth}">
            <template v-for="item in props.items" :key="item.label">
                <dt class="nb-description-list__key">{{ item.label }}</dt>
                <dd class="nb-description-list__value" :data-empty="item.empty === true ? '' : undefined">{{ item.value }}</dd>
            </template>
        </dl>
    </div>
</template>

<style scoped>
.nb-description-list {
    min-width: 0;
    container-type: inline-size;
}

/* 一列：键与值两个轨道；两列：键、值、键、值。键轨道宽按最长的键、至多占一行的 40%（两列时 30%），几行的键自然对齐成一列。 */
.nb-description-list__grid {
    display: grid;
    grid-template-columns: var(--nb-description-label-width, fit-content(40%)) minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-4) var(--space-5);
    margin: 0;
}

.nb-description-list__grid[data-columns="2"] {
    grid-template-columns:
        var(--nb-description-label-width, fit-content(30%)) minmax(0, 1fr)
        var(--nb-description-label-width, fit-content(30%)) minmax(0, 1fr);
    column-gap: var(--space-5);
}

@container (max-width: 359px) {
    .nb-description-list__grid[data-columns="2"] {
        grid-template-columns: var(--nb-description-label-width, fit-content(40%)) minmax(0, 1fr);
    }
}

.nb-description-list__key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* 值可选中复制：外层可能是 select-none（窗口、卡片），原文要能拷。 */
.nb-description-list__value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
    white-space: pre-wrap;
}

.nb-description-list__value[data-empty] {
    color: var(--text-muted);
}
</style>
